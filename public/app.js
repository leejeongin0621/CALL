import { api, element, formatDate, formatTime, measures, modeLabels, topicLabels } from './shared.js';
import { DemoVoice, RealtimeVoice } from './voice.js';

const $ = selector => document.querySelector(selector);
const beforeForm = $('#before-form');
const afterForm = $('#after-form');
const callDialog = $('#call-dialog');
const messageForm = $('#message-form');
const messages = $('#messages');
const audio = $('#remote-audio');
const callActions = $('#call-actions');
const endButton = $('#end-call');
const fallbackButton = $('#demo-fallback');
const maxSeconds = 20 * 60;
const draftKey = 'dalbuddy-survey-draft';
const states = {
  connecting: '음성 연결 중이에요…', listening: '편하게 말씀해 주세요.', hearing: '듣고 있어요…',
  speaking: '달이가 말하고 있어요…', thinking: '달이가 답변을 준비하고 있어요…',
  idle: '마이크를 켜거나 텍스트로 이야기해 보세요.', failed: '실시간 음성을 연결하지 못했어요.',
  disconnected: '음성 대화가 종료됐어요.',
};

let topic = 'day';
let session = null;
let starting = false;
let draft = getDraft();
let liveAvailable = false;

const configReady = api('/api/config').then(config => {
  liveAvailable = config.live;
}).catch(() => {}).finally(() => {
  const badge = $('#mode-badge');
  badge.classList.toggle('live', liveAvailable);
  badge.lastChild.textContent = liveAvailable ? '실시간 AI 음성' : '브라우저 데모';
});

function getDraft() {
  try { return JSON.parse(sessionStorage.getItem(draftKey)); } catch { return null; }
}

function persistDraft() {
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
    : '브라우저 음성 기능과 미리 준비된 답변으로 동행을 체험해요. 텍스트로도 대화할 수 있어요.';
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
  line.append(element('b', role === 'user' ? '나' : '달이'), document.createTextNode(text));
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
}

function disconnect(active, notice) {
  active.voice.close();
  active.disconnected = true;
  active.ended = Date.now();
  clearInterval(active.clock);
  active.wakeLock?.release().catch(() => {});
  setCallState('disconnected');
  setCallControls(false);
  setCallNotice(notice);
  endButton.querySelector('span').textContent = '동행 마치고 설문으로';
}

async function openCall(baseline, mode) {
  const active = { baseline, mode, topic, id: crypto.randomUUID() };
  session = active;
  const guard = handler => (...args) => { if (active === session) handler(...args); };
  const hooks = {
    message: guard(appendMessage), state: guard(setCallState), notice: guard(setCallNotice),
    mic: guard(on => setToggle('#mic-toggle', on, on ? '마이크 끄기' : '마이크 켜기')),
    sound: guard(on => setToggle('#audio-toggle', on, on ? '소리 켜짐' : '소리 꺼짐')),
    disconnect: guard(text => disconnect(active, text)),
  };
  audio.muted = false;
  messages.replaceChildren();
  messageForm.reset();
  $('#call-mode').textContent = `${modeLabels[mode]} · ${topicLabels[topic]}`;
  $('#timer').textContent = '00:00';
  fallbackButton.hidden = true;
  endButton.querySelector('span').textContent = '연결 취소';
  setCallNotice('');
  setCallState('connecting');
  setCallControls(false);
  hooks.mic(false);
  hooks.sound(true);
  if (!callDialog.open) callDialog.showModal();

  try {
    active.voice = mode === 'live' ? new RealtimeVoice(topic, hooks, audio) : new DemoVoice(topic, hooks);
    if (mode === 'live') await active.voice.connect();
    if (session !== active) return;
    active.started = Date.now();
    setCallControls(true);
    endButton.querySelector('span').textContent = '도착했어요';
    active.voice.start();
    keepScreenAwake(active);
    active.clock = setInterval(() => {
      const seconds = Math.floor((Date.now() - active.started) / 1000);
      $('#timer').textContent = formatTime(Math.min(seconds, maxSeconds));
      if (seconds >= maxSeconds) finishCall();
    }, 1000);
  } catch (error) {
    active.voice?.close();
    if (session !== active) return;
    active.started = null;
    setCallControls(false);
    setCallState('failed');
    setCallNotice(error.name === 'TimeoutError' ? '음성 연결 시간이 초과됐어요. 다시 시도해 주세요.' : error.message);
    fallbackButton.hidden = mode !== 'live';
    endButton.querySelector('span').textContent = '닫기';
  }
}

function releaseCall(active) {
  clearInterval(active.clock);
  active.voice?.close();
  active.wakeLock?.release().catch(() => {});
}

function finishCall() {
  const active = session;
  if (!active) return;
  session = null;
  releaseCall(active);
  callDialog.close();
  messages.replaceChildren();
  messageForm.reset();
  if (!active.started) return showBefore();
  draft = { ...active.baseline, id: active.id, mode: active.mode, topic: active.topic,
    duration: Math.min(maxSeconds, Math.floor(((active.ended ?? Date.now()) - active.started) / 1000)), answers: {} };
  persistDraft();
  updateStartButtons();
  showAfter();
}

function showAfter() {
  afterForm.reset();
  for (const [name, value] of Object.entries(draft.answers)) {
    const group = afterForm.elements.namedItem(name);
    if (group) group.value = String(value);
  }
  $('#survey-error').hidden = true;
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
document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => $(`#${button.dataset.close}`).close()));
document.addEventListener('visibilitychange', () => keepScreenAwake(session));
window.addEventListener('pagehide', () => { if (session) releaseCall(session); });

beforeForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (starting || session) return;
  starting = true;
  const values = new FormData(beforeForm);
  $('#before-dialog').close();
  await openCall({ before: Number(values.get('before')), habit: values.get('habit') }, liveAvailable ? 'live' : 'demo');
  starting = false;
});

endButton.addEventListener('click', finishCall);
callDialog.addEventListener('cancel', event => { event.preventDefault(); });
fallbackButton.addEventListener('click', () => openCall(session.baseline, 'demo'));
$('#mic-toggle').addEventListener('click', () => session?.voice.toggleMic());
$('#audio-toggle').addEventListener('click', () => session?.voice.toggleSound());
messageForm.addEventListener('submit', event => {
  event.preventDefault();
  const text = messageForm.elements.message.value.trim();
  if (text && session?.voice.sendText(text)) messageForm.reset();
});

afterForm.addEventListener('change', event => {
  if (!draft || event.target.type !== 'radio') return;
  draft.answers[event.target.name] = Number(event.target.value);
  persistDraft();
});
afterForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = afterForm.querySelector('[type="submit"]');
  const buttons = afterForm.querySelectorAll('button');
  if (submit.disabled || !draft) return;
  buttons.forEach(button => { button.disabled = true; });
  $('#survey-error').hidden = true;
  const { answers, ...payload } = draft;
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
updateStartButtons();
if (location.pathname === '/records') {
  $('#home-view').hidden = true;
  $('#records-view').hidden = false;
  $('#page-label').textContent = '나의 기록';
  $('#home-link').removeAttribute('aria-current');
  $('#records-link').setAttribute('aria-current', 'page');
  document.title = '나의 기록 · 달버디';
  configReady.then(loadRecords);
}
