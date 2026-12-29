import { demoStory, storyEnding, storyExtras, storySeconds } from './story.js';

const greetings = {
  day: '안녕하세요, 달이예요. 오늘 하루의 하이라이트 하나만 고른다면 뭐가 떠올라요?',
  light: '달이예요. 우리 귀갓길 라디오 첫 주제예요. 평생 야식 하나만 먹을 수 있다면 뭘 고를 거예요?',
  calm: '안녕하세요, 달이예요. 오늘은 걸음에 맞춰 천천히 가요. 말하고 싶어지면 편하게 말 걸어 주세요.',
  route: '출발 전에 고른 시간이 지나면 도착했는지 물어볼게요. 오늘 걸음은 편한 속도로 가요.',
};

const replies = {
  day: ['오늘의 엔딩 크레딧에 넣고 싶은 장면 하나만 고르면 뭐예요?', '이제 슬슬 오늘의 퇴근 도장 꾹 찍을 시간이네요.', '집에 도착해서 제일 먼저 하고 싶은 일은 뭐예요?'],
  light: ['갑자기 내일이 공휴일이 된다면 늦잠과 맛있는 아침 중 뭐가 먼저예요?', '오늘 귀갓길 라디오는 취향 조사 중입니다. 평생 여름과 평생 겨울, 어느 쪽이에요?', '잠깐 쉬어가는 순서예요. 오늘 박수 한 번 받고 갈 사람은 바로 지금 걷고 있는 분입니다.', '지도에 없는 동네에 딱 한 가게를 열 수 있다면 어떤 가게를 열 거예요?'],
  calm: ['편한 만큼만 천천히 이야기해도 좋아요.', '집에 가면 기분이 조금 편해지는 나만의 습관이 있어요?', '오늘 걷는 길만큼은 조금 느긋해도 괜찮아요.'],
  route: ['도착 예정 시간은 출발 전에 고른 시간을 기준으로 알려드려요.', '오늘은 편한 속도로 걸어요. 도착하면 화면에서 알려주세요.'],
};

function demoWording(text, profile) {
  if (profile.tone === 'plain') text = text.replace(/^앗,\s*|^오,\s*|^와,\s*/, '');
  if (profile.speech !== 'casual') return text;
  return text.replaceAll('안녕하세요', '안녕').replaceAll('할까요?', '할까?').replaceAll('볼까요?', '볼까?')
    .replaceAll('주세요', '줘').replaceAll('괜찮아요', '괜찮아').replaceAll('있어요', '있어')
    .replaceAll('예요', '야').replaceAll('네요', '네').replace(/요(?=[.!?]|$)/g, '');
}

async function requestMicrophone(callSignal) {
  const signal = AbortSignal.any([callSignal, AbortSignal.timeout(15000)]);
  signal.throwIfAborted();
  let abort;
  const canceled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  const capture = navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    .then(stream => {
      if (signal.aborted) stream.getTracks().forEach(track => track.stop());
      return stream;
    });
  try {
    return await Promise.race([capture, canceled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

export class DemoVoice {
  constructor(topic, hooks, profile, delivery) {
    this.topic = topic;
    this.hooks = hooks;
    this.profile = profile;
    this.delivery = delivery;
    this.turn = 0;
    this.mic = false;
    this.sound = true;
    this.ended = false;
    this.recognizing = false;
    this.synth = window.speechSynthesis;
    this.Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  start(resuming = false, micEnabled = false) {
    if (micEnabled) this.toggleMic();
    if (this.delivery === 'story') return this.startStory();
    if (resuming || this.delivery === 'quiet') return this.resume();
    const greeting = this.profile.role === 'neighbor' && this.topic !== 'route' ? '안녕하세요. 천천히 걸으면서 편한 이야기부터 나눠요.'
      : this.profile.role === 'quiet' && this.topic !== 'route' ? '반가워요. 편하게 걸어요.' : greetings[this.topic];
    this.say(greeting.replace(/안녕하세요, 달이예요\.\s*|^달이예요\.\s*/g, ''));
  }

  setMode(mode) {
    this.story = null;
    this.delivery = mode;
    this.stopSpeech();
    if (mode === 'story') return this.startStory();
    this.resume();
  }

  startStory() {
    if (!this.synth || !this.sound) {
      this.hooks.notice('이야기 모드를 들으려면 한국어 브라우저 음성과 소리 재생이 필요해요.');
      return this.resume();
    }
    this.story = { chapter: 0, extra: 0, played: 0, ending: false };
    this.continueStory();
  }

  continueStory() {
    const story = this.story;
    if (!story || this.ended || !this.sound) return;
    if (story.ending) {
      this.story = null;
      this.hooks.notice('이야기가 끝났어요. 대화하거나 조용히 걷기를 선택할 수 있어요.');
      this.resume();
      return;
    }
    const chapter = demoStory[story.chapter];
    const extra = story.played < storySeconds * 1000 ? storyExtras[story.extra] : undefined;
    const text = chapter || extra || storyEnding;
    const began = performance.now();
    this.say(text, () => {
      if (this.story !== story) return;
      story.played += performance.now() - began;
      if (chapter) story.chapter += 1;
      else if (extra) story.extra += 1;
      else story.ending = true;
      this.continueStory();
    });
  }

  say(text, onComplete) {
    if (this.ended) return;
    text = demoWording(text, this.profile);
    this.hooks.message('assistant', text);
    if (!this.synth || !this.sound) return this.resume();
    this.pauseRecognition();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.rate = this.profile.age === 'mature' ? 0.83 : this.profile.age === 'young' ? 0.95 : 0.89;
    utterance.pitch = this.profile.voice === 'cedar' ? 0.84 : 1.05;
    const korean = this.synth.getVoices().find(voice => /^ko(?:[-_]|$)/i.test(voice.lang));
    if (korean) utterance.voice = korean;
    this.utterance = utterance;
    this.hooks.state('speaking');
    const finish = () => {
      if (this.utterance !== utterance) return;
      this.stopSpeech();
      this.resume();
    };
    utterance.onend = () => {
      if (this.utterance !== utterance) return;
      if (!onComplete) return finish();
      this.stopSpeech();
      onComplete();
    };
    utterance.onerror = event => {
      if (this.utterance === utterance && event.error !== 'canceled') {
        this.hooks.notice('브라우저에서 한국어 음성을 재생할 수 없어 자막으로 표시해요.');
      }
      finish();
    };
    this.playbackLimit = setTimeout(finish, onComplete ? 45000 : 18000);
    this.synth.speak(utterance);
  }

  answer(text) {
    this.stopSpeech();
    if (/그냥\s*(?:들어|듣)|내\s*얘기만\s*들어/.test(text)) return this.say('좋아요. 저는 편하게 듣고 있을게요.');
    if (/피곤|지쳤|에너지가\s*없/.test(text)) return this.say('앗, 오늘 에너지를 다 썼나 봐요. 집에 가면 아무것도 안 해도 되는 이용권 하나 드릴게요.');
    if (/치킨/.test(text)) return this.say('강력한 후보다. 평생 치킨이면 생일에도 치킨 케이크 먹어야 하는 거 아니에요?');
    if (/심심|지루|\d+\s*분(?:이나|\s*남)/.test(text)) return this.say('그럼 우리 귀갓길 라디오 할까요? 평생 야식을 하나만 고를 수 있다면 뭐예요?');
    if (/무섭|불안|긴장|걱정/.test(text)) {
      this.say('지금 마음이 편치 않군요. 편한 만큼 이야기해도 괜찮아요. 잠깐 가벼운 다른 이야기로 바꿔볼까요?');
      return;
    }
    const choices = replies[this.topic];
    this.say(choices[this.turn % choices.length]);
    this.turn += 1;
  }

  sendText(text) {
    if (this.hooks.passphrase?.(text)) return true;
    this.hooks.message('user', text);
    if (this.hooks.danger(text)) return true;
    if (this.hooks.command(text) || this.delivery === 'quiet') return true;
    if (this.delivery === 'story') this.hooks.stopStory('talk');
    this.answer(text);
    return true;
  }

  toggleMic() {
    if (this.mic) {
      this.mic = false;
      this.pauseRecognition();
      this.hooks.mic(false);
      if (!this.utterance) this.hooks.state('idle');
      return;
    }
    if (!this.Recognition) {
      this.hooks.notice('이 브라우저는 데모의 음성 인식을 지원하지 않아요. 텍스트로 계속 대화할 수 있어요.');
      return;
    }
    this.hooks.notice('');
    this.mic = true;
    this.hooks.mic(true);
    if (!this.utterance) this.resume();
  }

  resume() {
    if (this.ended) return;
    this.hooks.state(this.delivery === 'quiet' ? 'quiet' : this.mic ? 'listening' : 'idle');
    if (!this.mic || this.recognizing || this.utterance) return;
    const recognition = new this.Recognition();
    this.recognition = recognition;
    recognition.lang = 'ko-KR';
    recognition.interimResults = false;
    recognition.continuous = true;
    recognition.onresult = event => {
      if (!this.mic || this.ended || this.recognition !== recognition) return;
      const text = Array.from(event.results).slice(event.resultIndex).filter(result => result.isFinal)
        .map(result => result[0].transcript.trim()).filter(Boolean).join(' ');
      if (text) this.sendText(text);
    };
    recognition.onerror = event => {
      if (this.recognition !== recognition || event.error === 'aborted' || event.error === 'no-speech') return;
      this.mic = false;
      this.hooks.mic(false);
      this.hooks.state('idle');
      this.hooks.notice('마이크를 사용할 수 없어요. 브라우저 권한을 확인하거나 텍스트로 이야기해 주세요.');
    };
    recognition.onend = () => {
      if (this.recognition !== recognition) return;
      this.recognizing = false;
      if (this.mic && !this.utterance && !this.ended) this.restart = setTimeout(() => this.resume(), 350);
    };
    try {
      recognition.start();
      this.recognizing = true;
    } catch {
      this.mic = false;
      this.hooks.mic(false);
      this.hooks.state('idle');
      this.hooks.notice('마이크를 시작할 수 없어요. 텍스트로 이야기해 주세요.');
    }
  }

  pauseRecognition() {
    clearTimeout(this.restart);
    const recognition = this.recognition;
    this.recognition = null;
    if (this.recognizing) recognition.abort();
    this.recognizing = false;
  }

  stopSpeech() {
    clearTimeout(this.playbackLimit);
    if (!this.utterance) return;
    this.utterance = null;
    this.synth.cancel();
  }

  toggleSound() {
    this.sound = !this.sound;
    if (!this.sound) {
      this.stopSpeech();
      this.resume();
    } else if (this.delivery === 'story') {
      if (this.story) this.continueStory();
      else this.startStory();
    }
    this.hooks.sound(this.sound);
  }

  close() {
    this.ended = true;
    this.pauseRecognition();
    this.stopSpeech();
  }
}

export class RealtimeVoice {
  constructor(topic, hooks, audio, profile, delivery) {
    this.topic = topic;
    this.hooks = hooks;
    this.audio = audio;
    this.profile = profile;
    this.delivery = delivery;
    this.controller = new AbortController();
    this.busy = false;
    this.playing = false;
    this.userSpeaking = false;
    this.chimed = false;
  }

  async connect() {
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      throw new Error('실시간 동행에는 HTTPS 또는 localhost와 마이크를 지원하는 브라우저가 필요해요.');
    }
    const signal = this.controller.signal;
    try {
      this.stream = await requestMicrophone(signal);
    } catch (error) {
      if (error.name === 'TimeoutError' || error.name === 'AbortError') throw error;
      throw new Error('마이크를 연결할 수 없어요. 브라우저 권한과 마이크 장치를 확인해 주세요.');
    }
    if (signal.aborted) {
      this.stream.getTracks().forEach(track => track.stop());
      signal.throwIfAborted();
    }
    const peer = this.peer = new RTCPeerConnection();
    this.track = this.stream.getAudioTracks()[0];
    this.track.enabled = false;
    this.track.addEventListener('ended', () => {
      if (!signal.aborted) this.hooks.disconnect('마이크 연결이 끊겼어요.');
    });
    peer.addTrack(this.track, this.stream);
    peer.ontrack = event => {
      if (signal.aborted) return;
      this.audio.srcObject = event.streams[0] || new MediaStream([event.track]);
      this.playAudio();
    };
    peer.onconnectionstatechange = () => {
      clearTimeout(this.connectionGrace);
      if (signal.aborted || !this.ready) return;
      if (peer.connectionState === 'failed') this.hooks.disconnect('음성 연결이 끊겼어요.');
      if (peer.connectionState === 'disconnected') {
        this.connectionGrace = setTimeout(() => this.hooks.disconnect('음성 연결이 끊겼어요.'), 5000);
      }
    };
    const channel = this.channel = peer.createDataChannel('oai-events');
    channel.onclose = () => {
      if (!signal.aborted && this.ready) this.hooks.disconnect('음성 연결이 종료됐어요.');
    };
    let onReady;
    const ready = new Promise(resolve => { onReady = resolve; });
    channel.onmessage = event => {
      if (signal.aborted) return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.type === 'session.created') {
        this.instructions = data.session?.instructions || '';
        onReady();
      }
      this.onEvent(data);
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(26000)]);
    const { role, gender, age, voice, speech, tone } = this.profile;
    const params = new URLSearchParams({ topic: this.topic, role, gender, age, voice, speech, tone });
    const response = await fetch(`/api/realtime?${params}`, {
      method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: peer.localDescription.sdp, signal: requestSignal,
    });
    if (!response.ok) {
      const problem = await response.json().catch(() => ({}));
      throw new Error(problem.error || 'AI 음성 연결을 열 수 없어요.');
    }
    await peer.setRemoteDescription({ type: 'answer', sdp: await response.text() });
    const waitSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    await new Promise((resolve, reject) => {
      waitSignal.throwIfAborted();
      const abort = () => reject(new Error('AI 음성 연결 시간이 초과됐어요. 다시 시도해 주세요.'));
      waitSignal.addEventListener('abort', abort, { once: true });
      ready.then(() => {
        waitSignal.removeEventListener('abort', abort);
        resolve();
      });
    });
    signal.throwIfAborted();
    this.ready = true;
  }

  start(resuming = false, micEnabled = true) {
    this.track.enabled = micEnabled;
    this.hooks.mic(micEnabled);
    if (this.delivery === 'story') this.story = { played: 0, parts: 0 };
    if (resuming || this.delivery !== 'talk') return this.refreshState();
    this.requestResponse('이름은 생략하고 짧게 인사한 뒤 지정된 주제로 편한 이야기 한 마디를 먼저 건네.');
  }

  send(data) {
    if (this.channel?.readyState !== 'open') return false;
    this.channel.send(JSON.stringify(data));
    return true;
  }

  requestResponse(instructions, kind = 'talk') {
    const event = { type: 'response.create' };
    if (instructions) event.response = { instructions: `${this.instructions || ''}\n${instructions}` };
    if (kind === 'story') event.response.max_output_tokens = 1200;
    if (!this.send(event)) return false;
    this.busy = true;
    this.responseKind = kind;
    this.refreshState();
    return true;
  }

  setMode(mode) {
    this.delivery = mode;
    this.story = mode === 'story' ? { played: 0, parts: 0 } : null;
    this.chimed = false;
    this.pendingReply = false;
    if (this.busy) this.send({ type: 'response.cancel' });
    if (this.busy || this.playing) this.send({ type: 'output_audio_buffer.clear' });
    this.refreshState();
  }

  nextStoryPart() {
    const story = this.story;
    if (!story || this.delivery !== 'story' || this.audio.muted) return;
    if (story.ending || story.parts >= 9) {
      this.story = null;
      this.hooks.notice('이야기가 끝났어요. 대화하거나 조용히 걷기를 선택할 수 있어요.');
      return;
    }
    const closing = story.played >= storySeconds * 1000;
    const direction = closing ? '지금까지의 이야기를 한 문단으로 자연스럽게 마무리해.'
      : story.parts ? '직전 이야기의 다음 장면을 30~40초 분량의 한국어로 이어서 말해. 앞부분 요약과 인사는 생략해.'
        : '걷는 사람이 편하게 들을 수 있는 밝고 잔잔한 창작 일상 이야기의 첫 장면을 30~40초 분량의 한국어로 시작해.';
    if (this.requestResponse(`이야기 모드. 이 응답에는 짧은 대화의 문장 수 제한을 적용하지 마. ${direction} 사용자의 응답을 기다리거나 질문을 하지 마. 실제 경로와 안전 상태는 묘사하지 마.`, 'story')) {
      story.parts += 1;
      story.ending = closing;
    }
  }

  sendText(text) {
    if (this.hooks.passphrase?.(text)) return true;
    if (this.hooks.danger(text)) return true;
    if (this.hooks.command(text) || this.delivery === 'quiet') {
      this.hooks.message('user', text);
      return true;
    }
    const interruptedStory = this.delivery === 'story';
    if (interruptedStory) this.hooks.stopStory('talk');
    if (!interruptedStory && (this.busy || this.userSpeaking || this.playing || this.transcribing)) {
      this.hooks.notice('현재 대화가 끝나면 메시지를 보낼 수 있어요.');
      return false;
    }
    if (!this.send({ type: 'conversation.item.create', item: {
      type: 'message', role: 'user', content: [{ type: 'input_text', text }],
    } })) return false;
    this.chimed = false;
    this.hooks.message('user', text);
    this.hooks.notice('');
    this.pendingReply = true;
    this.refreshState();
    return true;
  }

  onEvent(event) {
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.userSpeaking = true;
        this.chimed = false;
        this.pendingReply = false;
        if (this.delivery === 'story') this.hooks.stopStory('talk');
        break;
      case 'input_audio_buffer.speech_stopped':
        this.userSpeaking = false;
        this.transcribing = true;
        clearTimeout(this.transcriptTimer);
        this.transcriptTimer = setTimeout(() => this.transcriptionFailed(), 9000);
        break;
      case 'conversation.item.input_audio_transcription.completed': {
        const text = event.transcript?.trim();
        clearTimeout(this.transcriptTimer);
        this.transcribing = false;
        if (text) {
          if (this.hooks.passphrase?.(text)) return;
          this.hooks.message('user', text);
          if (this.hooks.danger(text)) return;
          if (!this.hooks.command(text) && this.delivery === 'talk' && !this.userSpeaking) this.pendingReply = true;
        }
        break;
      }
      case 'conversation.item.input_audio_transcription.failed':
        this.transcriptionFailed();
        break;
      case 'response.created':
        this.busy = true;
        break;
      case 'output_audio_buffer.started':
        this.playing = true;
        if (this.responseKind === 'story' && this.story && !this.audio.muted) this.story.audioSince = performance.now();
        break;
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        if (this.story?.audioSince !== undefined) {
          this.story.played += performance.now() - this.story.audioSince;
          delete this.story.audioSince;
        }
        this.playing = false;
        break;
      case 'response.output_audio_transcript.done':
        if (event.transcript) this.hooks.message('assistant', event.transcript);
        return;
      case 'response.done':
        this.busy = false;
        if (event.response?.status === 'failed') {
          this.story = null;
          this.hooks.notice('음성 응답을 받지 못했어요. 모드를 바꾸거나 다시 이야기해 주세요.');
        }
        break;
      case 'error':
        if (event.error?.code === 'response_cancel_not_active') return;
        this.busy = false;
        if (this.responseKind === 'story') this.story = null;
        this.hooks.notice('음성 응답을 처리하지 못했어요. 잠시 후 다시 이야기해 주세요.');
        break;
      default:
        return;
    }
    this.refreshState();
  }

  refreshState() {
    clearTimeout(this.promptTimer);
    if (!this.ready) return;
    if (this.userSpeaking) return this.hooks.state('hearing');
    if (this.playing) return this.hooks.state('speaking');
    if (this.busy || this.transcribing) return this.hooks.state('thinking');
    if (this.delivery === 'quiet') return this.hooks.state('quiet');
    if (this.pendingReply) {
      this.pendingReply = false;
      if (this.requestResponse()) return;
    }
    this.hooks.state(this.track.enabled ? 'listening' : 'idle');
    if (this.delivery === 'story') {
      if (this.story && !this.audio.muted) this.promptTimer = setTimeout(() => this.nextStoryPart(), 850);
      return;
    }
    if (!this.chimed && this.track.enabled && !this.audio.muted) {
      this.promptTimer = setTimeout(() => {
        this.chimed = true;
        this.requestResponse('대답을 재촉하지 말고 선택한 주제에 맞는 가벼운 화제를 한 문장으로 제안해.');
      }, 40000);
    }
  }

  transcriptionFailed() {
    clearTimeout(this.transcriptTimer);
    this.transcribing = false;
    this.hooks.notice('방금 말을 알아듣지 못했어요. 다시 말하거나 텍스트로 입력해 주세요. 112 전화 버튼은 계속 사용할 수 있어요.');
    this.refreshState();
  }

  announce(text) {
    if (this.busy || this.playing || this.userSpeaking || this.transcribing) return false;
    return this.requestResponse(`한국어로 다음 안내를 한 번만 자연스럽게 전달해. 다른 이야기로 넘어가지 마. ${text}`, 'notice');
  }

  toggleMic() {
    this.track.enabled = !this.track.enabled;
    this.hooks.mic(this.track.enabled);
    this.refreshState();
  }

  playAudio() {
    this.audio.play().catch(() => {
      if (this.controller.signal.aborted) return;
      this.audio.muted = true;
      this.hooks.sound(false);
      this.hooks.notice('음성이 들리지 않으면 소리 버튼을 눌러 재생해 주세요.');
    });
  }

  toggleSound() {
    this.audio.muted = !this.audio.muted;
    this.hooks.sound(!this.audio.muted);
    if (!this.audio.muted) {
      this.hooks.notice('');
      this.playAudio();
    }
    this.refreshState();
  }

  close() {
    this.controller.abort();
    clearTimeout(this.promptTimer);
    clearTimeout(this.connectionGrace);
    clearTimeout(this.transcriptTimer);
    this.peer?.close();
    this.stream?.getTracks().forEach(track => track.stop());
    this.audio.pause();
    this.audio.srcObject = null;
  }
}
