const storageKey = 'dalbuddy-emergency-passphrase';

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
}

function storedText(raw) {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed?.text === 'string') return parsed.text;
  } catch { /* Earlier versions stored the normalized text directly. */ }
  return raw;
}

function setupVisibility(input, button, mask) {
  const icon = button.querySelector('use');
  let visible = false;
  function updateMask() {
    mask.textContent = visible ? '' : '•'.repeat(Array.from(input.value).length);
  }
  if (mask) input.addEventListener('input', updateMask);
  function show(value) {
    visible = value;
    if (mask) {
      input.toggleAttribute('data-masked', !visible);
      mask.hidden = visible;
      updateMask();
    } else {
      input.type = visible ? 'text' : 'password';
    }
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', visible ? '암호 문장 가리기' : '암호 문장 보기');
    icon.setAttribute('href', visible ? '#eye-off' : '#eye');
  }
  button.addEventListener('click', () => show(!visible));
  return () => show(false);
}

export function setupEmergencyPassphrase() {
  const form = document.querySelector('#passphrase-form');
  const input = form.elements.passphrase;
  const status = document.querySelector('#passphrase-status');
  const remove = document.querySelector('#passphrase-remove');
  const savedInput = document.querySelector('#record-passphrase');
  const savedEye = document.querySelector('#record-passphrase-visibility');
  const hideInput = setupVisibility(input, document.querySelector('#passphrase-visibility'), document.querySelector('#passphrase-mask'));
  const hideSavedInput = setupVisibility(savedInput, savedEye);
  let phrase = '';
  try { phrase = storedText(localStorage.getItem(storageKey)); } catch { /* Storage can be unavailable. */ }

  function show(text = phrase ? '암호 문장이 설정되어 있어요.' : '통화 중 등록한 문장만 따로 말하거나 입력하면 112 연락을 확인해요.') {
    status.textContent = text;
    remove.hidden = !phrase;
    input.value = phrase;
    savedInput.value = phrase;
    savedEye.disabled = !phrase;
    input.setCustomValidity('');
    hideInput();
    hideSavedInput();
  }

  function save(value) {
    phrase = value;
    try {
      if (value) localStorage.setItem(storageKey, JSON.stringify({ text: value }));
      else localStorage.removeItem(storageKey);
      return true;
    } catch { return false; }
  }

  show();
  const hidePassphrases = () => { hideInput(); hideSavedInput(); };
  window.addEventListener('pagehide', hidePassphrases);
  document.addEventListener('visibilitychange', () => { if (document.hidden) hidePassphrases(); });
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage || (event.key !== storageKey && event.key !== null)) return;
    phrase = storedText(event.newValue);
    show();
  });
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = input.value.trim();
    if ((normalize(value).match(/[\p{L}\p{N}]/gu) || []).length < 2) {
      input.setCustomValidity('글자나 숫자가 두 개 이상인 문장을 적어 주세요.');
      input.reportValidity();
      return;
    }
    const saved = save(value);
    show(saved ? '이 브라우저에 암호 문장을 저장했어요.' : '브라우저 저장소를 사용할 수 없어 이 화면을 닫기 전까지만 사용할 수 있어요.');
  });
  remove.addEventListener('click', () => {
    const saved = save('');
    show(saved ? '암호 문장을 지웠어요.' : '이 화면에서는 암호 문장을 껐어요. 브라우저의 저장 설정을 확인해 주세요.');
    input.focus();
  });

  return text => Boolean(phrase) && normalize(text) === normalize(phrase);
}
