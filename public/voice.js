const greetings = {
  day: '안녕하세요, 달이예요. 집에 가는 길에 잠깐 이야기할까요? 오늘 하루 가장 기억에 남는 일이 뭐였어요?',
  light: '안녕하세요, 달이예요. 걸으면서 가벼운 이야기 하나 해볼까요? 요즘 자주 생각나는 간식이 있어요?',
  calm: '안녕하세요, 달이예요. 편하게 걸으면서 이야기해요. 지금 마음을 한 단어로 표현하면 어떤가요?',
};

const replies = {
  day: ['이야기해 줘서 고마워요. 오늘 중에 잠깐이라도 기분이 나아졌던 순간이 있었어요?', '오늘 하루 여기까지 온 것도 수고했어요. 집에 도착하면 무엇부터 하고 싶어요?'],
  light: ['집에 가서 맛있는 걸 먹는 상상을 하면 발걸음이 조금 가벼워지더라고요. 단 간식과 짭짤한 간식 중 어느 쪽이에요?', '가벼운 질문 하나 더 해볼까요? 하루 쉴 수 있다면 집에서 쉬기와 산책하기 중 뭐가 좋아요?'],
  calm: ['그 마음을 말로 꺼내줘서 고마워요. 잠깐 말이 없어도 괜찮아요. 지금은 어떤 이야기가 편할까요?', '편한 만큼만 이야기해요. 집에 가면 기분이 조금 편해지는 나만의 습관이 있어요?'],
};

export class DemoVoice {
  constructor(topic, hooks) {
    this.topic = topic;
    this.hooks = hooks;
    this.turn = 0;
    this.mic = false;
    this.sound = true;
    this.ended = false;
    this.recognizing = false;
    this.synth = window.speechSynthesis;
    this.Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  start() {
    this.say(greetings[this.topic]);
  }

  say(text) {
    if (this.ended) return;
    this.hooks.message('assistant', text);
    if (!this.synth || !this.sound) return this.resume();
    this.pauseRecognition();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.rate = 0.94;
    const korean = this.synth.getVoices().find(voice => /^ko(?:[-_]|$)/i.test(voice.lang));
    if (korean) utterance.voice = korean;
    this.utterance = utterance;
    this.hooks.state('speaking');
    const finish = () => {
      if (this.utterance !== utterance) return;
      this.stopSpeech();
      this.resume();
    };
    utterance.onend = finish;
    utterance.onerror = event => {
      if (this.utterance === utterance && event.error !== 'canceled') {
        this.hooks.notice('브라우저에서 한국어 음성을 재생할 수 없어 자막으로 표시해요.');
      }
      finish();
    };
    this.playbackLimit = setTimeout(finish, 18000);
    this.synth.speak(utterance);
  }

  answer(text) {
    this.stopSpeech();
    if (/무섭|불안|긴장|걱정/.test(text)) {
      this.say('지금 마음이 편치 않군요. 편한 만큼 이야기해도 괜찮아요. 잠깐 가벼운 다른 이야기로 바꿔볼까요?');
      return;
    }
    const choices = replies[this.topic];
    this.say(choices[this.turn % choices.length]);
    this.turn += 1;
  }

  sendText(text) {
    this.hooks.message('user', text);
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
    this.hooks.state(this.mic ? 'listening' : 'idle');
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
  constructor(topic, hooks, audio) {
    this.topic = topic;
    this.hooks = hooks;
    this.audio = audio;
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
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      throw new Error('마이크를 연결할 수 없어요. 브라우저 권한과 마이크 장치를 확인해 주세요.');
    }
    const signal = this.controller.signal;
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
      if (!signal.aborted && peer.connectionState === 'failed' && this.ready) this.hooks.disconnect('음성 연결이 끊겼어요.');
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
      if (data.type === 'session.created') onReady();
      this.onEvent(data);
    };

    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(26000)]);
    const response = await fetch(`/api/realtime?topic=${this.topic}`, {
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

  start() {
    this.track.enabled = true;
    this.hooks.mic(true);
    this.requestResponse('한국어로 달이라고 짧게 소개하고 지정된 주제의 편한 질문 하나로 먼저 대화를 시작해.');
  }

  send(data) {
    if (this.channel?.readyState !== 'open') return false;
    this.channel.send(JSON.stringify(data));
    return true;
  }

  requestResponse(instructions) {
    const event = { type: 'response.create' };
    if (instructions) event.response = { instructions };
    if (!this.send(event)) return false;
    this.busy = true;
    this.refreshState();
    return true;
  }

  sendText(text) {
    if (this.busy || this.userSpeaking || this.playing) {
      this.hooks.notice('현재 대화가 끝나면 메시지를 보낼 수 있어요.');
      return false;
    }
    if (!this.send({ type: 'conversation.item.create', item: {
      type: 'message', role: 'user', content: [{ type: 'input_text', text }],
    } })) return false;
    this.chimed = false;
    this.hooks.message('user', text);
    this.hooks.notice('');
    return this.requestResponse();
  }

  onEvent(event) {
    switch (event.type) {
      case 'input_audio_buffer.speech_started':
        this.userSpeaking = true;
        this.chimed = false;
        break;
      case 'input_audio_buffer.speech_stopped':
        this.userSpeaking = false;
        this.busy = true;
        break;
      case 'response.created':
        this.busy = true;
        break;
      case 'output_audio_buffer.started':
        this.playing = true;
        break;
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        this.playing = false;
        break;
      case 'response.output_audio_transcript.done':
        if (event.transcript) this.hooks.message('assistant', event.transcript);
        return;
      case 'response.done':
        this.busy = false;
        if (event.response?.status === 'failed') this.hooks.notice('달이의 음성 응답을 받지 못했어요. 다시 이야기해 주세요.');
        break;
      case 'error':
        this.busy = false;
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
    if (this.busy) return this.hooks.state('thinking');
    this.hooks.state(this.track.enabled ? 'listening' : 'idle');
    if (!this.chimed && this.track.enabled && !this.audio.muted) {
      this.promptTimer = setTimeout(() => {
        this.chimed = true;
        this.requestResponse('잠깐 조용해졌어. 대답을 재촉하지 말고 걸으며 이야기할 만한 가벼운 주제를 한 문장으로 제안해.');
      }, 40000);
    }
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
    this.peer?.close();
    this.stream?.getTracks().forEach(track => track.stop());
    this.audio.pause();
    this.audio.srcObject = null;
  }
}
