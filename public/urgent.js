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
