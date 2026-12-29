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

기본 모델은 `gpt-realtime-2.1-mini`입니다. `OPENAI_REALTIME_MODEL`로 변경할 수 있습니다. 달이의 성격과 대화 예시는 [캐릭터 설정서](DALI_CONVERSATION.md)에 정리했습니다. 화면을 켜둔 상태에서 이용하세요. [OpenAI WebRTC 연결 문서](https://developers.openai.com/api/docs/guides/realtime-webrtc)

- ‘내 캐릭터 만들기’에서 이름, 성격, 캐릭터 성별, 나이대 분위기, 음색, 존댓말·반말, 어투를 고르고 같은 브라우저에서 불러옵니다. 이름은 화면에 표시하고, 음색과 나머지 대화 설정을 AI 세션에 적용합니다.
- 대화 모드는 한두 문장씩 주고받습니다. 이야기 모드는 2분 이상을 목표로 질문 없이 이야기를 이어갑니다. 침묵 모드는 평소에는 말을 쉬고 긴급 도움만 유지합니다. 통화 중 메뉴에서 바꾸거나 “이야기 모드”, “침묵 모드”, “대화 모드”라고 말할 수 있습니다.
- 데모는 준비된 이야기를 브라우저 음성으로 읽습니다. 데모가 읽는 동안에는 ‘이야기 멈추기’ 버튼이나 텍스트를 이용하세요. 실시간 모드는 발화가 시작되면 이야기를 멈춥니다.
- ‘시간·도착 안내’는 출발 전에 입력한 시간의 경과만 알려줍니다. 실제 경로, CCTV 및 조도 안내에는 위치와 시설 데이터가 필요합니다.
- 출발 전에 고른 시간이 지나면 달이가 도착 여부를 물어봅니다. 음성 연결은 20분 단위이며, 종료 약 1분 전에 안내하고 종료 시 화면에서 이어갈 수 있습니다.
- 실시간 모드는 사용자 음성을 전사한 뒤 위험 표현을 검사합니다. 인식 누락이나 오탐이 있을 수 있습니다. 통화 중에는 ‘도착했어요’ 옆의 ‘112 전화’를 직접 누를 수 있습니다. [경찰청 112 신고 안내](https://www.police.go.kr/user/bbs/BD_selectBbs.do?q_bbsCode=1007&q_bbscttSn=20250613093203002)
- ‘달이와 이야기하기’에서 긴급 암호 문장을 저장할 수 있습니다. 통화 중 등록한 문장만 따로 입력하거나 마이크로 말하면 조용히 대화를 멈추고 112 연락 확인이 열립니다. 112 전화 링크를 직접 누르면 기기의 전화 앱이 열립니다. 텍스트로 일치한 암호는 대화 자막이나 AI 요청에 추가하지 않습니다. 실시간에서 말한 음성은 전사 방식에 따라 OpenAI에서 처리됩니다.
- 배경 실행이나 화면 잠금 상태에서 음성 안내는 제한될 수 있습니다.

## 파일럿 설문

- 출발 전과 도착 후에 같은 5점 척도로 불안감을 응답합니다. CSV의 `anxiety_reduction`은 출발 전 점수에서 도착 후 점수를 뺀 값입니다.
- 도착 후에 동행감, 정서적 교감, 귀갓길 만족도, 재이용 의향, 평소 불안 완화 행동의 대체 가능성을 각 5점 척도로 기록합니다.
- 제출한 응답은 `data/surveys.sqlite3`에 저장됩니다. 참여자는 같은 브라우저에서 자신의 제출 기록을 볼 수 있습니다. 운영자는 `/admin`에서 모드별 집계를 보고 해당 응답을 CSV로 내려받을 수 있습니다.
- 출발 전 점수는 동행 시작 시 따로 저장합니다. 운영자 화면에서 중단과 2분 이상 접속 신호가 없는 동행을 확인할 수 있습니다. ‘동행 시작·중단 CSV’에는 설문 제출 여부도 포함됩니다.
- 음성이나 대화 자막은 달버디 서버에 저장하지 않습니다. 실시간 모드에서 대화 처리는 OpenAI Realtime API가 담당합니다.

## 배포

### Netlify 웹 화면

Netlify 프로젝트의 Production branch를 `main`으로 연결하면 `leejeongin0621/CALL`의 해당 브랜치에 push할 때 자동으로 빌드됩니다. 저장소 루트의 `netlify.toml`이 `public`을 게시 폴더로 지정하고 `/records`와 `/admin`을 해당 화면에 연결합니다. 프로젝트 주소는 [moonbuddy.netlify.app](https://moonbuddy.netlify.app)입니다.

환경 변수를 추가하기 전에는 브라우저 데모, 긴급 도움, 설문 화면을 체험할 수 있습니다. 기록과 운영자 화면에는 서버 연결이 필요하다는 안내가 표시됩니다.

#### 설문·운영자 기능과 실시간 AI 연결

1. 아래 Docker 호스팅 안내를 따라 같은 버전의 서버를 HTTPS로 배포합니다. 서버의 `PUBLIC_ORIGIN`은 `https://moonbuddy.netlify.app`로 설정합니다. SQLite 파일이 유지되도록 영구 디스크를 연결합니다.
2. Netlify의 환경 변수에서 Production 빌드에 `DALBUDDY_BACKEND_URL`을 설정합니다. 값은 Docker 서버의 HTTPS 주소입니다. 예를 들어 `https://dalbuddy-api.example.com`입니다. 경로나 API 키를 포함하지 않습니다.
3. 다음 빌드에서 Netlify가 API와 운영자 경로를 Docker 서버에 연결합니다. 운영자 및 참여자 암호와 `OPENAI_API_KEY`는 Docker 서버 환경 변수에 설정합니다. 참여자 주소에서 동행과 설문 제출을 실행한 뒤 운영자 화면과 CSV에서 저장 결과를 확인합니다.

`DALBUDDY_BACKEND_URL`을 바꾼 뒤에는 새 배포가 필요합니다. [Netlify 파일 기반 설정](https://docs.netlify.com/build/configure-builds/file-based-configuration/) · [Netlify 프록시 라우팅](https://docs.netlify.com/manage/routing/redirects/rewrites-proxies/)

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
