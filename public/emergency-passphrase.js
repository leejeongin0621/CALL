const storageKey = 'dalbuddy-emergency-passphrase';

function normalize(text) {
  return text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu, '');
}

export function setupEmergencyPassphrase() {
  const form = document.querySelector('#passphrase-form');
  const input = form.elements.passphrase;
  const status = document.querySelector('#passphrase-status');
  const remove = document.querySelector('#passphrase-remove');
  let phrase = '';
  try { phrase = localStorage.getItem(storageKey) || ''; } catch { /* Storage can be unavailable. */ }

  function show(text) {
    status.textContent = text;
    remove.hidden = !phrase;
  }

  function save(value) {
    phrase = value;
    try {
      if (value) localStorage.setItem(storageKey, value);
      else localStorage.removeItem(storageKey);
      return true;
    } catch { return false; }
  }

  show(phrase ? '암호 문장이 설정되어 있어요.' : '통화 중 등록한 문장만 따로 말하거나 입력하면 112 연락을 확인해요.');
  input.addEventListener('input', () => input.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = normalize(input.value);
    if ((value.match(/[\p{L}\p{N}]/gu) || []).length < 2) {
      input.setCustomValidity('글자나 숫자가 두 개 이상인 문장을 적어 주세요.');
      input.reportValidity();
      return;
    }
    const saved = save(value);
    input.value = '';
    show(saved ? '이 브라우저에 암호 문장을 저장했어요.' : '브라우저 저장소를 사용할 수 없어 이 화면을 닫기 전까지만 사용할 수 있어요.');
  });
  remove.addEventListener('click', () => {
    const saved = save('');
    input.value = '';
    input.setCustomValidity('');
    show(saved ? '암호 문장을 지웠어요.' : '이 화면에서는 암호 문장을 껐어요. 브라우저의 저장 설정을 확인해 주세요.');
  });

  return text => Boolean(phrase) && normalize(text) === phrase;
}
