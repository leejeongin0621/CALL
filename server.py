"""DalBuddy's static site, Realtime signaling, and pilot survey storage."""

import base64
import csv
import hashlib
import hmac
import io
import json
import logging
import mimetypes
import os
import re
import sqlite3
import uuid
from contextlib import closing
from datetime import datetime, timezone
from http import HTTPStatus
from http.cookies import SimpleCookie
from pathlib import Path
from socketserver import ThreadingMixIn
from urllib.error import HTTPError
from urllib.parse import parse_qs
from urllib.request import Request, urlopen
from wsgiref.simple_server import WSGIServer, make_server

from dal_prompt import INSTRUCTIONS, TOPICS, character_instructions

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / 'public'
HOST = os.getenv('HOST', '127.0.0.1')
PORT = int(os.getenv('PORT', '8000'))
PUBLIC_ORIGIN = os.getenv('PUBLIC_ORIGIN', '').rstrip('/')
DB = Path(os.getenv('SURVEY_DB', str(ROOT / 'data' / 'surveys.sqlite3')))
API_KEY = os.getenv('OPENAI_API_KEY', '').strip()
MODEL = os.getenv('OPENAI_REALTIME_MODEL', 'gpt-realtime-2.1-mini')
PILOT_PASSWORD = os.getenv('PILOT_ACCESS_CODE', '')
ADMIN_PASSWORD = os.getenv('ADMIN_ACCESS_CODE', '')
LOOPBACK = {'localhost', '127.0.0.1', '::1'}
SCORES = ('before', 'after', 'togetherness', 'empathy', 'satisfaction', 'reuse', 'substitution')
HABITS = {'', 'call', 'media', 'route', 'other', 'none'}
FIELDS = ('id', 'timestamp', 'mode', 'topic', 'duration', 'habit', *SCORES)
WALK_FIELDS = ('id', 'started_at', 'last_seen', 'status', 'mode', 'topic', 'before', 'habit', 'planned_minutes', 'survey_submitted')


def connect_db():
    connection = sqlite3.connect(DB, timeout=8)
    connection.row_factory = sqlite3.Row
    return connection


def init_db():
    DB.parent.mkdir(parents=True, exist_ok=True)
    with closing(connect_db()) as conn, conn:
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('''CREATE TABLE IF NOT EXISTS surveys (
            id TEXT PRIMARY KEY, participant TEXT NOT NULL, timestamp TEXT NOT NULL,
            mode TEXT NOT NULL, topic TEXT NOT NULL, duration INTEGER NOT NULL, habit TEXT NOT NULL,
            before INTEGER NOT NULL, after INTEGER NOT NULL, togetherness INTEGER NOT NULL,
            empathy INTEGER NOT NULL, satisfaction INTEGER NOT NULL, reuse INTEGER NOT NULL,
            substitution INTEGER NOT NULL)''')
        conn.execute('CREATE INDEX IF NOT EXISTS surveys_participant ON surveys (participant, timestamp)')
        conn.execute('''CREATE TABLE IF NOT EXISTS walks (
            id TEXT PRIMARY KEY, participant TEXT NOT NULL, started_at INTEGER NOT NULL,
            last_seen INTEGER NOT NULL, status TEXT NOT NULL, mode TEXT NOT NULL, topic TEXT NOT NULL,
            before INTEGER NOT NULL, habit TEXT NOT NULL, planned_minutes INTEGER NOT NULL)''')


class ApiError(Exception):
    def __init__(self, status, message):
        self.status = status
        self.message = message


def send(start, status, body, content_type, headers=()):
    start(f'{status} {HTTPStatus(status).phrase}', [
        ('Content-Type', content_type), ('Content-Length', str(len(body))),
        ('Cache-Control', 'no-store'), ('X-Content-Type-Options', 'nosniff'),
        ('Referrer-Policy', 'same-origin'), ('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(self)'),
        ('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
        *headers,
    ])
    return [body]


def reply(start, data, status=200, headers=()):
    return send(start, status, json.dumps(data, ensure_ascii=False).encode(), 'application/json; charset=utf-8', headers)


def valid_uuid(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}', value) is not None


def participant(environ):
    jar = SimpleCookie()
    jar.load(environ.get('HTTP_COOKIE', ''))
    value = jar['dalbuddy'].value if 'dalbuddy' in jar else None
    if valid_uuid(value):
        return value, ()
    value = str(uuid.uuid4())
    secure = '; Secure' if PUBLIC_ORIGIN.startswith('https://') else ''
    return value, [('Set-Cookie', f'dalbuddy={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000{secure}')]


def authorized(environ, username, password):
    if not password:
        return False
    expected = base64.b64encode(f'{username}:{password}'.encode()).decode()
    return hmac.compare_digest(environ.get('HTTP_AUTHORIZATION', '').encode('latin-1'), f'Basic {expected}'.encode())


def require_auth(start, realm):
    return send(start, 401, '접속하려면 사용자 이름과 암호를 입력하세요.'.encode(), 'text/plain; charset=utf-8',
                [('WWW-Authenticate', f'Basic realm="DalBuddy {realm}", charset="UTF-8"')])


def local_request(environ):
    host = environ.get('HTTP_HOST', '')
    return (not PUBLIC_ORIGIN and environ.get('REMOTE_ADDR') in LOOPBACK
            and re.fullmatch(r'(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?', host))


def read_body(environ, size, content_type):
    expected = PUBLIC_ORIGIN or f"http://{environ.get('HTTP_HOST', '')}"
    if environ.get('HTTP_ORIGIN') != expected or (not PUBLIC_ORIGIN and not local_request(environ)):
        raise ApiError(403, '이 사이트에서 보낸 요청만 허용됩니다.')
    if environ.get('CONTENT_TYPE', '').split(';')[0].strip() != content_type:
        raise ApiError(415, '지원하지 않는 요청 형식입니다.')
    length = int(environ.get('CONTENT_LENGTH') or 0)
    if not 0 < length <= size:
        raise ApiError(400, '요청 크기를 확인해 주세요.')
    return environ['wsgi.input'].read(length)


def save_survey(environ, visitor):
    data = json.loads(read_body(environ, 4096, 'application/json'))
    if not isinstance(data, dict) or not valid_uuid(data.get('id')):
        raise ApiError(400, '설문 정보를 확인해 주세요.')
    if any(type(data.get(key)) is not int or not 1 <= data[key] <= 5 for key in SCORES):
        raise ApiError(400, '모든 문항에 1~5점으로 응답해 주세요.')
    if (data.get('mode') not in ('demo', 'live') or data.get('topic') not in tuple(TOPICS)
            or data.get('habit') not in tuple(HABITS) or type(data.get('duration')) is not int
            or not 0 <= data['duration'] <= 7200):
        raise ApiError(400, '동행 세션을 확인해 주세요.')
    data['timestamp'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
    with closing(connect_db()) as conn, conn:
        conn.execute('INSERT INTO surveys VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
                     (data['id'], visitor, *(data[name] for name in FIELDS[1:])))
        row = conn.execute('SELECT * FROM surveys WHERE id = ? AND participant = ?', (data['id'], visitor)).fetchone()
    if row is None:
        raise ApiError(409, '이 동행 기록을 저장할 수 없습니다.')
    return {name: row[name] for name in FIELDS}


def read_surveys(visitor=None, mode=None):
    with closing(connect_db()) as conn:
        rows = conn.execute(f"SELECT {', '.join(FIELDS)} FROM surveys "
                            'WHERE (? IS NULL OR participant = ?) AND (? IS NULL OR mode = ?) '
                            'ORDER BY timestamp DESC, rowid DESC', (visitor, visitor, mode, mode)).fetchall()
    return [dict(row) for row in rows]


def update_walk(environ, visitor):
    data = json.loads(read_body(environ, 4096, 'application/json'))
    if not isinstance(data, dict) or not valid_uuid(data.get('id')):
        raise ApiError(400, '동행 정보를 확인해 주세요.')
    status, mode = data.get('status'), data.get('mode')
    if status not in ('open', 'arrived', 'interrupted') or mode not in ('demo', 'live'):
        raise ApiError(400, '동행 상태를 확인해 주세요.')
    topic, before, habit, planned = (data.get(key) for key in ('topic', 'before', 'habit', 'planned_minutes'))
    if (topic not in tuple(TOPICS) or type(before) is not int or not 1 <= before <= 5
            or habit not in tuple(HABITS) or type(planned) is not int or not 1 <= planned <= 60):
        raise ApiError(400, '출발 전 응답을 확인해 주세요.')
    now = int(datetime.now(timezone.utc).timestamp())
    with closing(connect_db()) as conn, conn:
        conn.execute('''INSERT INTO walks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen, status = excluded.status, mode = excluded.mode
            WHERE walks.participant = excluded.participant AND walks.status = 'open' ''',
                     (data['id'], visitor, now, now, status, mode, topic, before, habit, planned))


def read_walks(mode=None):
    now = int(datetime.now(timezone.utc).timestamp())
    with closing(connect_db()) as conn:
        rows = conn.execute('''SELECT walks.id, started_at, last_seen,
            CASE WHEN walks.status = 'open' AND last_seen < ? THEN 'stale' ELSE walks.status END AS status,
            walks.mode, walks.topic, walks.before, walks.habit, planned_minutes, surveys.id IS NOT NULL AS survey_submitted
            FROM walks LEFT JOIN surveys ON walks.id = surveys.id AND walks.participant = surveys.participant
            WHERE (? IS NULL OR walks.mode = ?) ORDER BY started_at DESC''', (now - 120, mode, mode)).fetchall()
    return [{**dict(row), **{key: datetime.fromtimestamp(row[key], timezone.utc).isoformat(timespec='seconds')
                            for key in ('started_at', 'last_seen')}} for row in rows]


def create_call(environ, visitor):
    if not API_KEY:
        raise ApiError(503, '실시간 음성에 필요한 API 키가 설정되지 않았습니다.')
    if not PILOT_PASSWORD and not local_request(environ):
        raise ApiError(403, '외부에서 AI 음성을 이용하려면 체험용 암호가 필요합니다.')
    sdp = read_body(environ, 65536, 'application/sdp')
    query = parse_qs(environ.get('QUERY_STRING', ''))
    topic = query.get('topic', ['day'])[0]
    if not sdp.startswith(b'v=0') or topic not in TOPICS:
        raise ApiError(400, '음성 연결 요청을 확인해 주세요.')
    settings = {
        'type': 'realtime', 'model': MODEL, 'output_modalities': ['audio'],
        'instructions': f'{INSTRUCTIONS}\n첫 대화 주제: {TOPICS[topic]}{character_instructions(query)}',
        'audio': {
            'input': {'noise_reduction': {'type': 'near_field'},
                      'transcription': {'model': 'gpt-transcribe', 'languages': ['ko']},
                      'turn_detection': {'type': 'semantic_vad', 'eagerness': 'medium', 'create_response': False,
                                         'interrupt_response': True}},
            'output': {'voice': 'cedar' if query.get('voice') == ['cedar'] else 'marin'},
        },
    }
    boundary = uuid.uuid4().hex
    body = b''.join(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode()
                    + value + b'\r\n' for name, value in [('sdp', sdp), ('session', json.dumps(settings).encode())])
    request = Request('https://api.openai.com/v1/realtime/calls', body + f'--{boundary}--\r\n'.encode(), {
        'Content-Type': f'multipart/form-data; boundary={boundary}', 'Authorization': f'Bearer {API_KEY}',
        'OpenAI-Safety-Identifier': hashlib.sha256(visitor.encode()).hexdigest(),
    })
    try:
        with urlopen(request, timeout=22) as upstream:
            return upstream.read(65536)
    except HTTPError as error:
        logging.warning('OpenAI Realtime returned HTTP %s', error.code)
        raise ApiError(502, 'AI 음성 연결에 실패했습니다. 서버의 API 키와 모델 접근 권한을 확인해 주세요.') from error
    except OSError as error:
        raise ApiError(502, 'AI 음성 서버에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.') from error


def application(environ, start):
    path, method = environ['PATH_INFO'], environ['REQUEST_METHOD']
    try:
        if path == '/health':
            return reply(start, {'ok': True})

        is_admin = path == '/admin' or path.startswith('/admin/')
        admin_access = authorized(environ, 'admin', ADMIN_PASSWORD)
        if is_admin and not (admin_access or (local_request(environ) and not ADMIN_PASSWORD)):
            if not ADMIN_PASSWORD:
                raise ApiError(404, '운영자 페이지를 사용할 수 없습니다.')
            return require_auth(start, 'Admin')
        if not is_admin and PILOT_PASSWORD and not (admin_access or authorized(environ, 'pilot', PILOT_PASSWORD)):
            return require_auth(start, 'Pilot')

        if method == 'GET' and path == '/api/config':
            _, headers = participant(environ)
            enabled = bool(API_KEY and (PILOT_PASSWORD or local_request(environ)))
            return reply(start, {'live': enabled}, headers=headers)
        if method == 'GET' and path == '/api/safety-bells':
            dataset = PUBLIC / 'assets' / 'safety-bells.json.gz'
            if not dataset.is_file():
                return reply(start, {'bells': None})
            return send(start, 200, dataset.read_bytes(), 'application/json; charset=utf-8', [('Content-Encoding', 'gzip')])
        if method == 'POST' and path == '/api/walk':
            visitor, headers = participant(environ)
            if headers:
                return reply(start, {'error': '브라우저 쿠키를 허용한 다음 다시 시도해 주세요.'}, 409, headers)
            update_walk(environ, visitor)
            return reply(start, {'ok': True})
        if path == '/api/surveys':
            visitor, headers = participant(environ)
            if method == 'GET':
                return reply(start, {'surveys': read_surveys(visitor)}, headers=headers)
            if method == 'POST':
                if headers:
                    return reply(start, {'error': '브라우저 쿠키를 허용한 다음 다시 제출해 주세요.'}, 409, headers)
                return reply(start, {'survey': save_survey(environ, visitor)}, 201)
        if method == 'POST' and path == '/api/realtime':
            visitor, headers = participant(environ)
            return send(start, 200, create_call(environ, visitor), 'application/sdp', headers)

        if method == 'GET' and path in ('/admin/data', '/admin/export.csv', '/admin/walks.csv'):
            mode = parse_qs(environ.get('QUERY_STRING', '')).get('mode', [None])[0]
            mode = mode if mode in ('demo', 'live') else None
            if path == '/admin/walks.csv':
                stream = io.StringIO(newline='')
                writer = csv.DictWriter(stream, fieldnames=WALK_FIELDS)
                writer.writeheader()
                writer.writerows(read_walks(mode))
                return send(start, 200, stream.getvalue().encode('utf-8-sig'), 'text/csv; charset=utf-8',
                            [('Content-Disposition', 'attachment; filename="dalbuddy-walks.csv"')])
            surveys = read_surveys(mode=mode)
            if path.endswith('.csv'):
                stream = io.StringIO(newline='')
                writer = csv.DictWriter(stream, fieldnames=(*FIELDS, 'anxiety_reduction'))
                writer.writeheader()
                writer.writerows({**row, 'anxiety_reduction': row['before'] - row['after']} for row in surveys)
                return send(start, 200, stream.getvalue().encode('utf-8-sig'), 'text/csv; charset=utf-8',
                            [('Content-Disposition', 'attachment; filename="dalbuddy-surveys.csv"')])
            walks = read_walks(mode)
            return reply(start, {'surveys': surveys, 'walkCounts': {
                'started': len(walks), 'interrupted': sum(row['status'] == 'interrupted' for row in walks),
                'stale': sum(row['status'] == 'stale' for row in walks),
                'submitted': sum(row['survey_submitted'] for row in walks),
            }})

        if method == 'GET':
            route = {'/': 'index.html', '/records': 'index.html', '/admin': 'admin.html', '/admin/': 'admin.html'}.get(path)
            file = (PUBLIC / (route or path.lstrip('/'))).resolve()
            if file.is_relative_to(PUBLIC) and file.is_file() and (route or file.name not in {'index.html', 'admin.html'}):
                media = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
                if file.suffix == '.js':
                    media = 'text/javascript'
                return send(start, 200, file.read_bytes(), media + ('; charset=utf-8' if media.startswith('text/') else ''))
        raise ApiError(404, '페이지를 찾을 수 없습니다.')
    except ApiError as error:
        return reply(start, {'error': error.message}, error.status)
    except (ValueError, TypeError):
        return reply(start, {'error': '올바른 요청 형식이 아닙니다.'}, 400)
    except sqlite3.Error:
        logging.exception('Survey database operation failed')
        return reply(start, {'error': '설문 저장소에 연결할 수 없습니다. 잠시 뒤 다시 시도해 주세요.'}, 503)


class ThreadedServer(ThreadingMixIn, WSGIServer):
    daemon_threads = True


if API_KEY and (PUBLIC_ORIGIN or HOST not in LOOPBACK) and (not PILOT_PASSWORD or not PUBLIC_ORIGIN.startswith('https://')):
    raise RuntimeError('A deployed Realtime pilot needs an HTTPS PUBLIC_ORIGIN and PILOT_ACCESS_CODE.')
init_db()

if __name__ == '__main__':
    with make_server(HOST, PORT, application, server_class=ThreadedServer) as server:
        print(f'DalBuddy is running at http://{HOST}:{PORT}', flush=True)
        server.serve_forever()
