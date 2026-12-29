# 달버디

귀갓길에 한국어 음성으로 대화하고, 동행 전후의 마음 변화를 설문으로 기록하는 웹 MVP입니다.

## 로컬 실행

Python 3.11 이상이 필요합니다. 로컬 실행에는 추가 패키지가 필요 없습니다.

```powershell
python server.py
```

- 참여자 화면 [http://localhost:8000](http://localhost:8000)
- 운영자 대시보드 [http://localhost:8000/admin](http://localhost:8000/admin)

키가 없으면 데모로 시작합니다. 데모는 준비된 응답을 이용하며, 브라우저와 운영체제의 한국어 음성 지원에 따라 마이크나 음성 재생을 쓸 수 있습니다. 텍스트 입력으로도 체험할 수 있습니다.

## 실시간 AI 연결

OpenAI Realtime 모델에 접근 가능한 프로젝트 API 키를 서버 환경 변수에 설정하고 실행합니다. 브라우저에 마이크 권한을 허용한 뒤 동행을 시작하세요.

```powershell
$env:OPENAI_API_KEY = '<OpenAI 프로젝트 API 키>'
python server.py
```

기본 모델은 `gpt-realtime-2.1-mini`입니다. `OPENAI_REALTIME_MODEL`로 변경할 수 있습니다. 첫 인사와 주제 질문은 AI가 시작하고, 대화가 잠시 멈추면 대화 주제를 한 번 제안합니다. 한 번의 동행은 최대 20분입니다. 화면을 켜둔 상태에서 이용하세요. [OpenAI WebRTC 연결 문서](https://developers.openai.com/api/docs/guides/realtime-webrtc)

## 파일럿 설문

- 출발 전과 도착 후에 같은 5점 척도로 불안감을 응답합니다. CSV의 `anxiety_reduction`은 출발 전 점수에서 도착 후 점수를 뺀 값입니다.
- 도착 후에 동행감, 정서적 교감, 귀갓길 만족도, 재이용 의향, 평소 불안 완화 행동의 대체 가능성을 각 5점 척도로 기록합니다.
- 제출한 응답은 `data/surveys.sqlite3`에 저장됩니다. 참여자는 같은 브라우저에서 자신의 제출 기록을 볼 수 있습니다. 운영자는 `/admin`에서 모드별 집계를 보고 해당 응답을 CSV로 내려받을 수 있습니다.
- 음성이나 대화 자막은 달버디 서버에 저장하지 않습니다. 실시간 모드에서 대화 처리는 OpenAI Realtime API가 담당합니다.

## 배포

### 주변 안심벨

메인 화면 하단의 ‘현재 위치로 찾기’는 사용자가 버튼을 누른 뒤 브라우저 위치 권한을 요청합니다. 인앱 거리 계산은 브라우저 안에서 수행합니다. ‘지도에서 주변 안심벨 검색’을 열면 지도 서비스에 현재 위치를 약 100m 단위로 반올림한 지도 중심 좌표가 전달됩니다. 위치 권한 없이도 생활안전지도에서 지역을 검색할 수 있습니다.

사이트 안에서 공공데이터 기반의 안심벨 목록을 표시하려면 위경도 열이 있는 CSV를 내려받아 변환하세요. 데이터가 준비되면 반경 1.5km에서 가까운 순으로 다섯 곳을 표시합니다. CSV는 UTF-8 또는 CP949를 지원합니다. [전국안전비상벨위치표준데이터](https://www.data.go.kr/data/15028206/standard.do)

```powershell
python prepare_safety_bells.py '<다운로드한 CSV 경로>'
```

생성된 `public/assets/safety-bells.json.gz`를 포함해서 배포하면 됩니다.

### Docker 호스팅

Docker 지원 호스팅에 이 디렉터리를 배포하고 HTTPS 공개 주소를 연결합니다. SQLite 파일이 유지되도록 `/data`에 영구 디스크를 마운트하고 앱 인스턴스를 한 개로 설정합니다. 환경 변수는 호스팅의 비밀 설정으로 전달합니다.

| 변수 | 설정 |
| --- | --- |
| `PUBLIC_ORIGIN` | 참여자가 접속하는 `https://` 주소. 경로 없이 입력합니다. |
| `ADMIN_ACCESS_CODE` | 운영자 암호. 사용자 이름은 `admin`입니다. |
| `PILOT_ACCESS_CODE` | 참여자 암호. 사용자 이름은 `pilot`입니다. 외부에 실시간 음성 모드를 열 때 설정합니다. |
| `OPENAI_API_KEY` | 실시간 AI 음성에 사용하는 서버용 키. 생략하면 데모로 동작합니다. |
| `SURVEY_DB` | SQLite 경로. 컨테이너 기본값은 `/data/surveys.sqlite3`입니다. |
| `PORT` | 서비스 포트. 기본값은 `8000`입니다. |

운영자 암호가 없는 경우 `/admin`은 기본 로컬 실행에서만 열립니다. 배포 시에는 `PUBLIC_ORIGIN`과 운영자 암호를 설정하세요.
