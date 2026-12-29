// DalBuddy의 Netlify 함수. server.py와 같은 API를 제공합니다.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getDatabase } from '@netlify/database';
import { walkStore, scores, surveyFields, walkFields } from '../lib/walk-store.mjs';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MODES = ['demo', 'live'];
const TOPICS = ['day', 'light', 'calm', 'route'];
const HABITS = ['', 'call', 'media', 'route', 'other', 'none'];
const SECURITY = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=(self)',
  'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const send = (status, body, type, headers = {}) =>
  new Response(body, { status, headers: { ...SECURITY, 'Content-Type': type, ...headers } });
const json = (data, status = 200, headers) => send(status, JSON.stringify(data), 'application/json; charset=utf-8', headers);
const file = name => readFile(path.join(process.cwd(), name));

function authorized(request, user, password) {
  if (!password) return false;
  const expected = Buffer.from(`Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`);
  const given = Buffer.from(request.headers.get('authorization') || '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function participant(request) {
  const found = (request.headers.get('cookie') || '').match(/(?:^|;\s*)dalbuddy=([^;]+)/)?.[1];
  if (UUID.test(found || '')) return { visitor: found, cookie: {} };
  const visitor = randomUUID();
  return { visitor, cookie: { 'Set-Cookie': `dalbuddy=${visitor}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000` } };
}

async function readBody(request, url, limit, type) {
  if (request.headers.get('origin') !== url.origin) throw new ApiError(403, '이 사이트에서 보낸 요청만 허용됩니다.');
  if ((request.headers.get('content-type') || '').split(';')[0].trim() !== type) throw new ApiError(415, '지원하지 않는 요청 형식입니다.');
  const body = await request.text();
  if (!body || Buffer.byteLength(body) > limit) throw new ApiError(400, '요청 크기를 확인해 주세요.');
  return body;
}

async function readJson(request, url) {
  const body = await readBody(request, url, 4096, 'application/json');
  let data;
  try { data = JSON.parse(body); } catch { throw new ApiError(400, '올바른 요청 형식이 아닙니다.'); }
  if (!data || !UUID.test(data.id || '')) throw new ApiError(400, '동행 정보를 확인해 주세요.');
  return data;
}

const score = value => Number.isInteger(value) && value >= 1 && value <= 5;
const validSession = data => MODES.includes(data.mode) && TOPICS.includes(data.topic) && HABITS.includes(data.habit);

function csv(rows, fields, name) {
  const cell = value => {
    const text = value instanceof Date ? value.toISOString() : String(value ?? '');
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const lines = [fields, ...rows.map(row => fields.map(field => row[field]))].map(line => line.map(cell).join(','));
  return send(200, `\ufeff${lines.join('\r\n')}\r\n`, 'text/csv; charset=utf-8',
    { 'Content-Disposition': `attachment; filename="${name}"` });
}

async function createCall(request, url, visitor, env) {
  if (!env.OPENAI_API_KEY || !env.PILOT_ACCESS_CODE) throw new ApiError(503, '실시간 음성이 설정되지 않았습니다.');
  const sdp = await readBody(request, url, 65536, 'application/sdp');
  const topic = url.searchParams.get('topic') || 'day';
  if (!sdp.startsWith('v=0') || !TOPICS.includes(topic)) throw new ApiError(400, '음성 연결 요청을 확인해 주세요.');
  const prompt = JSON.parse(await file('dal_prompt.json'));
  const character = Object.entries(prompt.character_options).map(([field, choices]) => {
    const selected = url.searchParams.get(field);
    return Object.hasOwn(choices, selected) ? choices[selected] : Object.values(choices)[0];
  });
  const form = new FormData();
  form.set('sdp', sdp);
  form.set('session', JSON.stringify({
    type: 'realtime',
    model: env.OPENAI_REALTIME_MODEL || 'gpt-realtime-2.1-mini',
    output_modalities: ['audio'],
    instructions: `${prompt.instructions.join('\n')}\n첫 대화 주제: ${prompt.topics[topic]}\n캐릭터 설정을 일반 대화 예시의 말투보다 우선 적용한다. 안전 규칙은 계속 지킨다.\n${character.join('\n')}`,
    audio: {
      input: {
        noise_reduction: { type: 'near_field' },
        transcription: { model: 'gpt-transcribe', languages: ['ko'] },
        turn_detection: { type: 'semantic_vad', eagerness: 'medium', create_response: false, interrupt_response: true },
      },
      output: { voice: url.searchParams.get('voice') === 'cedar' ? 'cedar' : 'marin' },
    },
  }));
  const upstream = await fetch('https://api.openai.com/v1/realtime/calls', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'OpenAI-Safety-Identifier': createHash('sha256').update(visitor).digest('hex'),
    },
    body: form,
    signal: AbortSignal.timeout(22000),
  }).catch(() => { throw new ApiError(502, 'AI 음성 서버에 연결할 수 없습니다.'); });
  if (!upstream.ok) {
    console.warn('OpenAI Realtime returned HTTP', upstream.status);
    throw new ApiError(502, 'AI 음성 연결에 실패했습니다. API 키와 모델 접근 권한을 확인해 주세요.');
  }
  return upstream.text();
}

export function createHandler(env, openStore) {
  return async request => {
    const url = new URL(request.url);
    // 리다이렉트 전 주소와 함수 주소, 어느 쪽이 들어와도 같은 경로로 맞춥니다.
    let route = url.pathname.replace(/^\/\.netlify\/functions\/dalbuddy/, '') || '/';
    if (route === '/home' || route === '/index.html') route = '/';
    if (route === '/admin/' || route === '/admin.html') route = '/admin';
    const method = request.method === 'HEAD' ? 'GET' : request.method;

    try {
      if (route === '/health') return json({ ok: true });

      const isAdmin = route === '/admin' || route.startsWith('/admin/');
      const admin = authorized(request, 'admin', env.ADMIN_ACCESS_CODE);
      const required = (isAdmin && env.ADMIN_ACCESS_CODE && !admin)
        || (!isAdmin && env.PILOT_ACCESS_CODE && !admin && !authorized(request, 'pilot', env.PILOT_ACCESS_CODE));
      if (required) {
        return send(401, '접속하려면 사용자 이름과 암호를 입력하세요.', 'text/plain; charset=utf-8',
          { 'WWW-Authenticate': `Basic realm="DalBuddy ${isAdmin ? 'Admin' : 'Pilot'}", charset="UTF-8"` });
      }

      if (method === 'GET' && ['/', '/records', '/admin'].includes(route)) {
        return send(200, await file(route === '/admin' ? 'public/admin.html' : 'public/index.html'), 'text/html; charset=utf-8');
      }

      const store = openStore();

      if (method === 'GET' && route === '/api/config') {
        const live = Boolean(env.OPENAI_API_KEY && env.PILOT_ACCESS_CODE);
        return json({ live, storage: Boolean(store) }, 200, participant(request).cookie);
      }
      if (method === 'GET' && route === '/api/safety-bells') {
        const data = await file('public/assets/safety-bells.json.gz').catch(() => null);
        return data ? send(200, data, 'application/json; charset=utf-8', { 'Content-Encoding': 'gzip' }) : json({ bells: null });
      }
      if (method === 'POST' && route === '/api/realtime') {
        const { visitor, cookie } = participant(request);
        return send(200, await createCall(request, url, visitor, env), 'application/sdp', cookie);
      }

      if (route === '/api/walk' && method === 'POST') {
        const { visitor, cookie } = participant(request);
        if (cookie['Set-Cookie']) return json({ error: '브라우저 쿠키를 허용한 다음 다시 시도해 주세요.' }, 409, cookie);
        if (!store) throw new ApiError(503, '기록 저장소가 연결되지 않았습니다.');
        const data = await readJson(request, url);
        if (!['open', 'arrived', 'interrupted'].includes(data.status) || !validSession(data) || !score(data.before)
            || !Number.isInteger(data.planned_minutes) || data.planned_minutes < 1 || data.planned_minutes > 60) {
          throw new ApiError(400, '동행 정보를 확인해 주세요.');
        }
        await store.updateWalk(visitor, data);
        return json({ ok: true });
      }

      if (route === '/api/surveys' && (method === 'GET' || method === 'POST')) {
        const { visitor, cookie } = participant(request);
        if (!store) throw new ApiError(503, '기록 저장소가 연결되지 않았습니다.');
        if (method === 'GET') return json({ surveys: await store.readSurveys(visitor, null) }, 200, cookie);
        if (cookie['Set-Cookie']) return json({ error: '브라우저 쿠키를 허용한 다음 다시 제출해 주세요.' }, 409, cookie);
        const data = await readJson(request, url);
        if (!scores.every(key => score(data[key])) || !validSession(data)
            || !Number.isInteger(data.duration) || data.duration < 0 || data.duration > 7200) {
          throw new ApiError(400, '설문 응답을 확인해 주세요.');
        }
        const survey = await store.saveSurvey(visitor, data);
        if (!survey) throw new ApiError(409, '이 동행 기록을 저장할 수 없습니다.');
        return json({ survey }, 201);
      }

      if (method === 'GET' && ['/admin/data', '/admin/export.csv', '/admin/walks.csv'].includes(route)) {
        // 운영자 암호가 없으면 어떤 기록도 내보내지 않습니다.
        if (!store || !env.ADMIN_ACCESS_CODE) {
          if (route === '/admin/data') return json({ surveys: [], storage: false });
          throw new ApiError(404, '운영자 기능이 설정되지 않았습니다.');
        }
        const mode = MODES.includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : null;
        if (route === '/admin/walks.csv') return csv(await store.readWalks(mode), walkFields, 'dalbuddy-walks.csv');
        const surveys = await store.readSurveys(null, mode);
        if (route === '/admin/export.csv') {
          return csv(surveys.map(row => ({ ...row, anxiety_reduction: row.before - row.after })),
            [...surveyFields, 'anxiety_reduction'], 'dalbuddy-surveys.csv');
        }
        return json({ surveys, walkCounts: await store.countWalks(mode) });
      }

      throw new ApiError(404, '페이지를 찾을 수 없습니다.');
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: '서버에서 요청을 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.' }, 503);
    }
  };
}

let cached;
function openStore() {
  if (!process.env.NETLIFY_DB_URL) return null;
  cached ??= walkStore(getDatabase().sql);
  return cached;
}

export default createHandler(process.env, openStore);
