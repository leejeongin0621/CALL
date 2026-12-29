import { api, element, formatDate, formatTime, measures, modeLabels, topicLabels } from './shared.js';
import { DemoVoice, RealtimeVoice } from './voice.js';
import { isUrgent, playNotice, primeNoticeAudio, requestsQuiet } from './urgent.js';
import { deliveryLabels, modeCommand, setupCompanions } from './companions.js';
import { setupEmergencyPassphrase } from './emergency-passphrase.js';

const $ = selector => document.querySelector(selector);
const beforeForm = $('#before-form');
const afterForm = $('#after-form');
const callDialog = $('#call-dialog');
const messageForm = $('#message-form');
const messages = $('#messages');
const audio = $('#remote-audio');
const callActions = $('#call-actions');
const deliveryControl = $('#call-delivery');
const stopStoryButton = $('#stop-story');
const companionSettings = setupCompanions();
const endButton = $('#end-call');
const emergencyButton = $('#emergency-call');
const emergencyPassphrase = setupEmergencyPassphrase();
const reportPanel = $('#report-confirmation');
const reportStatus = $('#report-status');
const confirmReport = $('#confirm-report');
const fallbackButton = $('#demo-fallback');
const resumeButton = $('#resume-call');
const maxSeconds = 20 * 60;
const maxWalkSeconds = 120 * 60;
const draftKey = 'dalbuddy-survey-draft';
const walkKey = 'dalbuddy-active-walk';
const states = {
  connecting: '음성 연결 중이에요…', listening: '편하게 말씀해 주세요.', hearing: '듣고 있어요…',
  speaking: '달이가 말하고 있어요…', thinking: '달이가 답변을 준비하고 있어요…',
  idle: '마이크를 켜거나 텍스트로 이야기해 보세요.', failed: '실시간 음성을 연결하지 못했어요.',
  disconnected: '음성 대화가 종료됐어요.',
  quiet: '말없이 동행 중이에요.',
};

let topic = 'day';
let session = null;
let starting = false;
let draft = getDraft();
let liveAvailable = false;
let storageAvailable = true;

const configReady = api('/api/config').then(config => {
  liveAvailable = config.live;
  storageAvailable = config.storage !== false;
}).catch(() => {}).finally(() => {
  const badge = $('#mode-badge');
  badge.classList.toggle('live', liveAvailable);
  badge.lastChild.textContent = liveAvailable ? '실시간 AI 음성' : storageAvailable ? '브라우저 데모' : '화면 체험용';
});

function walkData(active, status) {
  return { ...active.baseline, id: active.id, mode: active.mode, topic: active.topic, status };
}

function recordWalk(active, status, leaving = false) {
  if (!storageAvailable) return;
  const body = JSON.stringify(walkData(active, status));
  if (leaving && navigator.sendBeacon?.('/api/walk', new Blob([body], { type: 'application/json' }))) return;
  return api('/api/walk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true })
    .catch(() => { if (session === active && !active.help) setCallNotice('동행 기록 저장을 다시 시도하고 있어요.'); });
}

function checkpoint(active) {
  if (!storageAvailable) return;
  try {
    if (active) sessionStorage.setItem(walkKey, JSON.stringify({ ...walkData(active, 'open'), started: active.started, seen: Date.now() }));
    else sessionStorage.removeItem(walkKey);
  } catch {
    // The server keeps any acknowledged check-ins.
  }
}

function recoverWalk() {
  if (!storageAvailable) return;
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(walkKey)); } catch { return; }
  if (!saved) return;
  checkpoint(null);
  if (saved.started && !draft) {
    draft = { ...saved, duration: Math.min(maxWalkSeconds, Math.max(0, Math.floor((saved.seen - saved.started) / 1000))), answers: {}, interrupted: true };
    persistDraft();
  }
  const { before, habit, planned_minutes, id, mode, topic: walkTopic } = saved;
  configReady.then(() => recordWalk({ baseline: { before, habit, planned_minutes }, id, mode, topic: walkTopic }, 'interrupted'));
}

function getDraft() {
  try { return JSON.parse(sessionStorage.getItem(draftKey)); } catch { return null; }
}

function persistDraft() {
  if (!storageAvailable) return;
  try {
    if (draft) sessionStorage.setItem(draftKey, JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey);
  } catch {
    // The open tab can still finish the survey if storage is unavailable.
  }
}

function buildRating(name, question, low, high) {
  const group = element('fieldset', undefined, 'rating');
  group.append(element('legend', question));
  const options = element('div', undefined, 'rating-options');
  for (let value = 1; value <= 5; value++) {
    const label = element('label');
    const input = element('input');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.required = true;
    input.setAttribute('aria-label', `${value}점${value === 1 ? `, ${low}` : value === 5 ? `, ${high}` : ''}`);
    label.append(input, element('span', String(value)));
    options.append(label);
  }
  const range = element('div', undefined, 'scale-labels');
  range.append(element('span', `1 · ${low}`), element('span', `5 · ${high}`));
  group.append(options, range);
  return group;
}

function renderQuestions() {
  $('#before-questions').append(buildRating('before', '지금 얼마나 불안하신가요?', '전혀 불안하지 않음', '매우 불안함'));
  const after = $('#after-questions');
  after.append(buildRating('after', '지금 얼마나 불안하신가요?', '전혀 불안하지 않음', '매우 불안함'));
  const questions = {
    togetherness: '달이와 함께 걷는 느낌이 들었나요?',
    empathy: '달이가 내 마음을 이해해 준다고 느꼈나요?',
    satisfaction: '오늘의 귀갓길 경험에 만족했나요?',
    reuse: '다음 귀갓길에도 달버디를 이용하고 싶나요?',
    substitution: '평소 불안을 달래는 방법(전화, 음악 등) 대신 달버디를 이용할 수 있다고 느꼈나요?',
  };
  for (const [name, question] of Object.entries(questions)) {
    after.append(buildRating(name, question, '전혀 그렇지 않음', '매우 그렇다'));
  }
}

function setTopic(value) {
  topic = value;
  document.querySelectorAll('[data-topic]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.topic === value)));
}

function updateStartButtons() {
  document.querySelectorAll('[data-start]').forEach(button => {
    button.querySelector('span').textContent = draft ? '설문 이어서 작성' : button.classList.contains('hero-button') ? '동행 시작하기' : '음성 동행 시작';
  });
}

function showBefore() {
  if (draft) return showAfter();
  $('#before-note').textContent = liveAvailable
    ? '마이크를 허용하면 음성이 OpenAI로 전송돼 실시간 대화가 시작돼요.'
    : '브라우저 음성 기능과 미리 준비된 답변으로 동행을 체험해요. 텍스트로도 대화할 수 있어요.'
      + (storageAvailable ? '' : ' 이 화면에서는 동행과 설문 기록이 저장되지 않아요.');
  $('#before-dialog').showModal();
}

function setCallState(state) {
  $('#call-state').textContent = states[state];
  $('#call-orb').classList.toggle('speaking', state === 'speaking');
}

function setCallNotice(message) {
  $('#call-note').hidden = !message;
  $('#call-note').textContent = message;
}

function setToggle(id, on, label) {
  const button = $(id);
  button.setAttribute('aria-pressed', String(on));
  button.querySelector('span').textContent = label;
}

function appendMessage(role, text) {
  const line = element('p', undefined, `message ${role}`);
  line.append(element('b', role === 'user' ? '나' : session?.character.name || '달이'), document.createTextNode(text));
  messages.append(line);
  if (messages.children.length > 40) messages.firstElementChild.remove();
  messages.scrollTop = messages.scrollHeight;
}

async function keepScreenAwake(active) {
  if (!active?.started || active.disconnected || document.visibilityState !== 'visible' || active.wakeLock && !active.wakeLock.released) return;
  try {
    const lock = await navigator.wakeLock?.request('screen');
    if (session === active) active.wakeLock = lock;
    else await lock?.release();
  } catch {
    // Voice remains available if the platform does not grant a wake lock.
  }
}

function setCallControls(enabled) {
  callActions.hidden = !enabled;
  messageForm.hidden = !enabled;
  stopStoryButton.hidden = !enabled || session?.delivery !== 'story';
}

function displayDelivery(active) {
  deliveryControl.value = active.delivery;
  stopStoryButton.hidden = callActions.hidden || active.delivery !== 'story';
  $('#call-mode').textContent = `${modeLabels[active.mode]} · ${topicLabels[active.topic]} · ${deliveryLabels[active.delivery]}`;
}

function changeDelivery(active, value) {
  if (active !== session || !active.voice || !Object.hasOwn(deliveryLabels, value) || active.delivery === value) return;
  active.delivery = value;
  displayDelivery(active);
  setCallNotice(value === 'quiet' ? '대화·이야기 모드로 바꾸려면 버튼을 누르거나 모드 이름을 말해 주세요.' : '');
  active.voice.setMode(value);
}

function closeVoice(active) {
  const voice = active.voice;
  active.voice = null;
  voice?.close();
}

function pauseVoice(active, notice, resumeLabel, audible = true) {
  active.micEnabled = active.voice?.mic ?? active.voice?.track?.enabled ?? active.micEnabled;
  closeVoice(active);
  setCallControls(false);
  setCallState('disconnected');
  setCallNotice(notice);
  resumeButton.textContent = resumeLabel;
  resumeButton.hidden = false;
  if (audible && active.sound !== false) playNotice(notice);
}

function showDanger(active, text) {
  if (!isUrgent(text)) return false;
  active.help = true;
  callDialog.classList.add('danger');
  pauseVoice(active, '대화를 잠깐 멈췄어요. 즉시 도움이 필요하면 아래의 112 전화 버튼을 누르세요.', '안전해요 · 대화 재개');
  emergencyButton.focus({ preventScroll: true });
  return true;
}

function offerPassphraseReport(active, text) {
  if (!emergencyPassphrase(text)) return false;
  active.help = true;
  active.reconnecting = null;
  callDialog.classList.add('danger');
  pauseVoice(active, '', '동행 계속하기', false);
  resumeButton.hidden = true;
  reportPanel.hidden = false;
  confirmReport.hidden = false;
  reportStatus.textContent = '112에 연락할까요?';
  confirmReport.focus({ preventScroll: true });
  return true;
}

function pauseForEmergencyCall() {
  if (!session || session.help) return;
  const active = session;
  active.help = true;
  active.reconnecting = null;
  callDialog.classList.add('danger');
  pauseVoice(active, '음성 동행을 잠깐 멈췄어요. 필요할 때 다시 시작할 수 있어요.', '음성 동행 계속하기', false);
}

function announce(active, notice) {
  if (active.help || !active.voice) return false;
  if (active.sound === false || active.delivery === 'quiet') {
    setCallNotice(notice);
    return true;
  }
  if (active.mode === 'demo') {
    if (active.delivery === 'story' && active.voice.utterance) return false;
    active.voice.stopSpeech();
    active.voice.say(notice);
    return true;
  }
  if (!active.voice.announce(notice)) return false;
  setCallNotice(notice);
  return true;
}

function updateClock(active) {
  if (!active.started) return;
  const seconds = Math.max(0, Math.floor((Date.now() - active.started) / 1000));
  $('#timer').textContent = formatTime(seconds);
  if (active.voice && !active.help && active.voiceUntil && Date.now() >= active.voiceUntil) {
    active.voiceUntil = null;
    pauseVoice(active, '이번 음성 연결 시간이 끝났어요. 아직 걷는 중이면 동행을 계속할 수 있어요.', '음성 동행 계속하기', active.delivery !== 'quiet');
    return;
  }
  if (active.voiceUntil && active.voiceUntil - Date.now() <= 60000 && !active.limitAnnounced) {
    active.limitAnnounced = announce(active, '음성 연결이 약 1분 뒤 끝나요. 아직 걷는 중이면 끝난 뒤 동행을 계속할 수 있어요.');
  } else if (seconds >= active.baseline.planned_minutes * 60 && !active.arrivalAsked) {
    active.arrivalAsked = announce(active, '도착할 시간이 되었어요. 집에 도착했나요? 아직 걷는 중이라면 그대로 같이 갈게요.');
  } else if (active.topic === 'route' && !active.midpointAnnounced && seconds >= active.baseline.planned_minutes * 30
             && seconds < active.baseline.planned_minutes * 60) {
    active.midpointAnnounced = announce(active, `출발할 때 입력한 시간의 절반이 지났어요. 입력한 시간 기준으로 약 ${Math.ceil(active.baseline.planned_minutes / 2)}분 남았어요.`);
  }
}

async function reconnect(active) {
  if (active.reconnecting || active.help || session !== active) return;
  const retry = active.reconnecting = {};
  active.micEnabled = active.voice?.track?.enabled ?? active.micEnabled;
  closeVoice(active);
  setCallControls(false);
  const notice = '음성 연결이 잠시 끊겼어요. 다시 연결하고 있어요.';
  if (active.sound !== false && active.delivery !== 'quiet') playNotice(notice);
  for (let attempt = 0; attempt < 2 && session === active && active.reconnecting === retry; attempt++) {
    if (await connectVoice(active, true, true)) {
      active.reconnecting = null;
      if (active.sound !== false) announce(active, '달이가 다시 연결됐어요.');
      return;
    }
  }
  if (session !== active || active.reconnecting !== retry) return;
  active.reconnecting = null;
  pauseVoice(active, '음성 연결을 복구하지 못했어요. 화면에서 다시 연결할 수 있어요. 긴급하면 아래의 112 전화 버튼을 누르세요.', '음성 다시 연결', active.delivery !== 'quiet');
}

async function connectVoice(active, resuming = false, retrying = false) {
  const mode = active.mode;
  const guard = handler => (...args) => { if (active === session && active.voice === voice) return handler(...args); };
  const hooks = {
    message: guard(appendMessage), state: guard(setCallState), notice: guard(setCallNotice),
    passphrase: guard(text => offerPassphraseReport(active, text)),
    danger: guard(text => {
      if (showDanger(active, text)) return true;
      if (active.arrivalAsked && /^(?:(?:네|응)[,\s]+)?(?:집에\s*)?(?:지금\s*)?도착했(?:어|어요|습니다)[.! ]*$/.test(text.trim())) {
        finishCall();
        return true;
      }
      return false;
    }), command: guard(text => {
      const requestedMode = modeCommand(text) || (requestsQuiet(text) ? 'quiet' : null);
      if (!requestedMode) return false;
      changeDelivery(active, requestedMode);
      return true;
    }),
    stopStory: guard(value => changeDelivery(active, value)),
    mic: guard(on => setToggle('#mic-toggle', on, on ? '마이크 끄기' : '마이크 켜기')),
    sound: guard(on => { active.sound = on; setToggle('#audio-toggle', on, on ? '소리 켜짐' : '소리 꺼짐'); }),
    disconnect: guard(() => reconnect(active)),
  };
  closeVoice(active);
  const voice = mode === 'live' ? new RealtimeVoice(active.topic, hooks, audio, active.character, active.delivery)
    : new DemoVoice(active.topic, hooks, active.character, active.delivery);
  active.voice = voice;
  active.voiceUntil = null;
  audio.muted = active.sound === false;
  voice.sound = active.sound !== false;
  displayDelivery(active);
  $('#call-title').textContent = active.character.id ? `${active.character.name} · 동행 중` : '달이와 동행 중';
  fallbackButton.hidden = true;
  resumeButton.hidden = true;
  endButton.querySelector('span').textContent = active.started ? '도착했어요' : '연결 취소';
  setCallNotice(retrying ? '음성 연결을 복구하고 있어요…' : '');
  setCallState('connecting');
  setCallControls(false);
  try {
    if (mode === 'live') await voice.connect();
    if (session !== active || active.voice !== voice) return false;
    active.started ??= Date.now();
    active.voiceUntil = Date.now() + maxSeconds * 1000;
    active.limitAnnounced = false;
    checkpoint(active);
    setCallControls(true);
    endButton.querySelector('span').textContent = '도착했어요';
    hooks.mic(false);
    hooks.sound(active.sound !== false);
    voice.start(resuming, active.micEnabled ?? (mode === 'live'));
    keepScreenAwake(active);
    return true;
  } catch (error) {
    if (session !== active || active.voice !== voice) return false;
    closeVoice(active);
    if (retrying) return false;
    setCallControls(false);
    setCallState('failed');
    setCallNotice(error.name === 'TimeoutError' ? '음성 연결 시간이 초과됐어요. 다시 시도해 주세요.' : error.message);
    fallbackButton.hidden = mode !== 'live' || Boolean(active.started);
    resumeButton.textContent = '음성 다시 연결';
    resumeButton.hidden = false;
    return false;
  }
}

function openCall(baseline, mode) {
  const active = { baseline, mode, topic, id: crypto.randomUUID(), sound: true, ...companionSettings() };
  session = active;
  checkpoint(active);
  recordWalk(active, 'open');
  active.heartbeat = setInterval(() => { checkpoint(active); recordWalk(active, 'open'); }, 20000);
  active.clock = setInterval(() => updateClock(active), 1000);
  messages.replaceChildren();
  messageForm.reset();
  $('#timer').textContent = '00:00';
  callDialog.classList.remove('danger');
  reportPanel.hidden = true;
  callDialog.showModal();
  return connectVoice(active);
}

function releaseCall(active) {
  clearInterval(active.clock);
  clearInterval(active.heartbeat);
  closeVoice(active);
  window.speechSynthesis?.cancel();
  active.wakeLock?.release().catch(() => {});
}

function finishCall(leaving = false) {
  const active = session;
  if (!active) return;
  session = null;
  recordWalk(active, leaving || !active.started ? 'interrupted' : 'arrived', leaving);
  releaseCall(active);
  callDialog.close();
  messages.replaceChildren();
  messageForm.reset();
  if (active.started) {
    draft = { ...active.baseline, id: active.id, mode: active.mode, topic: active.topic,
      duration: Math.min(maxWalkSeconds, Math.max(0, Math.floor((Date.now() - active.started) / 1000))), answers: {}, interrupted: leaving };
    persistDraft();
  }
  checkpoint(null);
  updateStartButtons();
  if (!leaving && draft) showAfter();
}

function showAfter() {
  afterForm.reset();
  $('#after-title').textContent = draft.interrupted ? '중간에 끝난 동행은 어땠나요?' : '오늘 동행은 어땠나요?';
  for (const [name, value] of Object.entries(draft.answers)) {
    const group = afterForm.elements.namedItem(name);
    if (group) group.value = String(value);
  }
  $('#survey-error').hidden = true;
  $('#survey-preview-note').hidden = storageAvailable;
  $('#survey-later').hidden = !storageAvailable;
  afterForm.querySelector('[type="submit"]').textContent = storageAvailable ? '동행 기록 저장' : '체험 마치기';
  $('#after-dialog').showModal();
}

function closeAfter(discard = false) {
  if (discard) draft = null;
  persistDraft();
  updateStartButtons();
  $('#after-dialog').close();
}

function anxietySummary(row) {
  return `불안감 ${row.before}점 → ${row.after}점`;
}

async function loadRecords() {
  const list = $('#record-list');
  if (!storageAvailable) {
    list.replaceChildren(element('p', '현재는 화면 체험용입니다. 설문을 저장하는 서버가 연결되면 이곳에서 내 동행 기록을 볼 수 있어요.', 'card'));
    return;
  }
  list.replaceChildren(element('p', '기록을 불러오는 중이에요…'));
  try {
    const { surveys } = await api('/api/surveys');
    if (!surveys.length) {
      const empty = element('article', undefined, 'card empty-state');
      const link = element('a', '첫 동행 시작하기', 'button primary');
      link.href = '/';
      empty.append(element('h3', '아직 동행 기록이 없어요'), element('p', '동행을 마치고 설문을 제출하면 여기에 표시돼요.'), link);
      list.replaceChildren(empty);
      return;
    }
    list.replaceChildren(...surveys.map(row => {
      const card = element('article', undefined, 'card');
      const date = element('p', `${formatDate(row.timestamp)} · ${modeLabels[row.mode]} · ${topicLabels[row.topic]} · ${formatTime(row.duration)}`, 'record-date');
      const scores = element('div', undefined, 'record-scores');
      for (const [name, title] of Object.entries(measures)) {
        const score = element('span', `${title} `);
        score.append(element('strong', `${row[name]}점`));
        scores.append(score);
      }
      card.append(date, element('h3', anxietySummary(row)), scores);
      return card;
    }));
  } catch (error) {
    const retry = element('button', '다시 불러오기', 'button secondary');
    retry.addEventListener('click', loadRecords);
    list.replaceChildren(element('p', error.message), retry);
  }
}

document.querySelectorAll('[data-start]').forEach(button => button.addEventListener('click', async () => {
  await configReady;
  if (!document.querySelector('dialog[open]')) showBefore();
}));
document.querySelectorAll('[data-topic]').forEach(button => button.addEventListener('click', () => setTopic(button.dataset.topic)));
document.querySelectorAll('[data-open]').forEach(button => button.addEventListener('click', () => $(`#${button.dataset.open}`).showModal()));
emergencyButton.addEventListener('click', pauseForEmergencyCall);
confirmReport.addEventListener('click', () => {
  if (!session?.help || reportPanel.hidden) return;
  confirmReport.hidden = true;
  reportStatus.textContent = '아래의 112 전화 버튼을 눌러 전화 앱을 열 수 있어요.';
  emergencyButton.focus({ preventScroll: true });
});
$('#cancel-report').addEventListener('click', () => {
  if (!session || reportPanel.hidden) return;
  reportPanel.hidden = true;
  resumeButton.click();
});
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(`#${button.dataset.close}`).close()));
document.addEventListener('visibilitychange', () => {
  if (!session || document.visibilityState !== 'visible') return;
  keepScreenAwake(session);
  checkpoint(session);
  recordWalk(session, 'open');
  updateClock(session);
});
window.addEventListener('pagehide', () => finishCall(true));

beforeForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (starting || session) return;
  starting = true;
  primeNoticeAudio();
  const values = new FormData(beforeForm);
  $('#before-dialog').close();
  await openCall({ before: Number(values.get('before')), habit: values.get('habit'),
    planned_minutes: Number(values.get('planned_minutes')) }, liveAvailable ? 'live' : 'demo');
  starting = false;
});

endButton.addEventListener('click', () => finishCall());
callDialog.addEventListener('cancel', event => { event.preventDefault(); });
fallbackButton.addEventListener('click', () => {
  if (!session) return;
  session.mode = 'demo';
  checkpoint(session);
  recordWalk(session, 'open');
  connectVoice(session);
});
resumeButton.addEventListener('click', () => {
  if (!session) return;
  window.speechSynthesis?.cancel();
  session.help = false;
  callDialog.classList.remove('danger');
  connectVoice(session, Boolean(session.started));
});
$('#mic-toggle').addEventListener('click', () => session?.voice?.toggleMic());
$('#audio-toggle').addEventListener('click', () => session?.voice?.toggleSound());
deliveryControl.addEventListener('change', () => { if (session) changeDelivery(session, deliveryControl.value); });
stopStoryButton.addEventListener('click', () => { if (session) changeDelivery(session, 'quiet'); });
messageForm.addEventListener('submit', event => {
  event.preventDefault();
  const text = messageForm.elements.message.value.trim();
  if (text && session?.voice?.sendText(text)) messageForm.reset();
});

afterForm.addEventListener('change', event => {
  if (!draft || event.target.type !== 'radio') return;
  draft.answers[event.target.name] = Number(event.target.value);
  persistDraft();
});
afterForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!storageAvailable) {
    closeAfter(true);
    beforeForm.reset();
    return;
  }
  const submit = afterForm.querySelector('[type="submit"]');
  const buttons = afterForm.querySelectorAll('button');
  if (submit.disabled || !draft) return;
  buttons.forEach(button => { button.disabled = true; });
  $('#survey-error').hidden = true;
  const { before, habit, id, mode, topic: walkTopic, duration } = draft;
  const payload = { before, habit, id, mode, topic: walkTopic, duration };
  for (const [name, value] of new FormData(afterForm)) payload[name] = Number(value);
  try {
    const { survey } = await api('/api/surveys', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    closeAfter(true);
    beforeForm.reset();
    $('#result-summary').textContent = anxietySummary(survey);
    $('#success-dialog').showModal();
  } catch (error) {
    $('#survey-error').textContent = error.message;
    $('#survey-error').hidden = false;
  } finally {
    buttons.forEach(button => { button.disabled = false; });
  }
});
$('#survey-later').addEventListener('click', () => closeAfter());
$('#survey-skip').addEventListener('click', () => { beforeForm.reset(); closeAfter(true); });
$('#after-dialog').addEventListener('cancel', event => {
  event.preventDefault();
  if (!afterForm.querySelector('[type="submit"]').disabled) closeAfter();
});

renderQuestions();
configReady.then(() => {
  if (storageAvailable) recoverWalk();
  else draft = null;
  updateStartButtons();
});
updateStartButtons();
if (/^\/records\/?$/.test(location.pathname)) {
  $('#home-view').hidden = true;
  $('#records-view').hidden = false;
  $('#page-label').textContent = '나의 기록';
  $('#home-link').removeAttribute('aria-current');
  $('#records-link').setAttribute('aria-current', 'page');
  document.title = '나의 기록 · 달버디';
  configReady.then(loadRecords);
}
