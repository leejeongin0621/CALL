import { currentPosition } from './safety-bells.js';

const pursuit = /(?:(?:따라|쫓아)\s*(?:오(?:고|는|네)|온|와|왔)|미행(?:해|당))/;
const immediateHelp = /(?:도와\s*(?:줘|주세요|주세|줘요)|살려\s*(?:줘|주세요|주세|줘요)|위험해|위협(?:해|받)|공격(?:해|받)|폭행(?:당|해|\s*중)|납치(?:당|하려)|흉기(?:를|로|가|\s*들)|칼(?:을)?\s*들|신고해\s*(?:줘|주세요)|(?:^|\D)112\s*(?:불러|연결|전화))/;

export function isUrgent(text) {
  const spoken = text.normalize('NFKC').replace(/따라\s*오는\s*사람(?:은|이)?\s*없[^,.!?]*/g, '');
  return immediateHelp.test(spoken) || pursuit.test(spoken);
}

export function requestsQuiet(text) {
  return /(?:조용히\s*(?:있|걷|가)|말\s*(?:걸지\s*마|안\s*하고)|대화(?:는|를)?\s*(?:쉬|안\s*할)|잠깐\s*조용히)/.test(text);
}

let alertAudio;

export function primeNoticeAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    alertAudio ??= new AudioContext();
    alertAudio.resume().catch(() => {});
  } catch {
    // Speech and on-screen alerts are still available.
  }
}

function beep() {
  if (alertAudio?.state !== 'running') return;
  const oscillator = alertAudio.createOscillator();
  const volume = alertAudio.createGain();
  const start = alertAudio.currentTime;
  oscillator.frequency.value = 660;
  volume.gain.setValueAtTime(0.12, start);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
  oscillator.connect(volume).connect(alertAudio.destination);
  oscillator.start(start);
  oscillator.stop(start + 0.36);
}

export function playNotice(text) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return beep();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'ko-KR';
  utterance.rate = 0.95;
  const localVoice = window.speechSynthesis.getVoices().find(voice => voice.localService && /^ko(?:[-_]|$)/i.test(voice.lang));
  if (localVoice) utterance.voice = localVoice;
  utterance.onerror = event => { if (!['canceled', 'interrupted'].includes(event.error)) beep(); };
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}

const locationDialog = document.querySelector('#location-help');
const locate = document.querySelector('#prepare-location');
const status = document.querySelector('#location-status');
const draft = document.querySelector('#location-draft');
const message = document.querySelector('#location-text');
const sms = document.querySelector('#open-sms');
let locationRequest = 0;

locationDialog.addEventListener('close', () => {
  locationRequest += 1;
  locate.disabled = false;
  status.textContent = '';
  message.value = '';
  sms.href = 'sms:';
  draft.hidden = true;
});

locate.addEventListener('click', async () => {
  const attempt = ++locationRequest;
  status.textContent = '현재 위치를 확인하고 있어요…';
  draft.hidden = true;
  message.value = '';
  sms.href = 'sms:';
  locate.disabled = true;
  try {
    if (!window.isSecureContext || !navigator.geolocation) throw new Error();
    const { coords } = await currentPosition();
    if (attempt !== locationRequest) return;
    const point = `${coords.latitude.toFixed(5)},${coords.longitude.toFixed(5)}`;
    const map = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(point)}`;
    message.value = `귀가 중이에요. 지금 위치를 공유해요. 확인하고 연락해 주세요. ${map}`;
    const apple = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!apple) sms.href = `sms:?body=${encodeURIComponent(message.value)}`;
    status.textContent = `지도 위치 오차는 약 ${Math.round(coords.accuracy)}m예요. 문구를 복사해 문자 앱에서 붙여넣을 수 있어요.`;
    draft.hidden = false;
  } catch {
    if (attempt !== locationRequest) return;
    status.textContent = '위치를 확인하지 못했어요. 위치 권한을 확인하거나 문자 앱을 열어 가까운 건물이나 주소를 직접 적어 주세요.';
    message.value = '귀가 중이에요. 확인하고 연락해 주세요. 제 위치는 ';
    draft.hidden = false;
  } finally {
    if (attempt === locationRequest) locate.disabled = false;
  }
});

document.querySelector('#copy-location').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(message.value);
    status.textContent = '문구를 복사했어요. 문자 앱에서 받는 사람을 골라 붙여넣으세요.';
  } catch {
    message.focus();
    message.select();
    status.textContent = '문구를 선택했어요. 기기의 복사 메뉴를 사용해 주세요.';
  }
});
