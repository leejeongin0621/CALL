import { element } from './shared.js';

export const defaultCharacter = Object.freeze({
  id: '', name: '달이', role: 'friend', gender: 'neutral', age: 'adult', voice: 'marin', speech: 'polite', tone: 'warm',
});
export const deliveryLabels = { talk: '대화 모드', story: '이야기 모드', quiet: '침묵 모드' };
const descriptions = {
  talk: '통화처럼 한두 문장씩 주고받아요.', story: '답하지 않아도 이어지는 2분 이상의 이야기를 들어요.',
  quiet: '먼저 말을 걸지 않아요. 긴급 도움은 언제든 사용할 수 있어요.',
};
const fields = {
  role: ['friend', 'neighbor', 'quiet'], gender: ['neutral', 'woman', 'man'], age: ['adult', 'young', 'mature'], voice: ['marin', 'cedar'],
  speech: ['polite', 'casual'], tone: ['warm', 'plain'],
};
const storageKey = 'dalbuddy-character-settings';

export function modeCommand(text) {
  const value = text.trim().replace(/[.!?\s]/g, '');
  if (/^대화모드(로(바꿔줘|해줘)?|켜줘)?$/.test(value)) return 'talk';
  if (/^이야기모드(로(바꿔줘|해줘)?|켜줘)?$/.test(value)) return 'story';
  if (/^침묵모드(로(바꿔줘|해줘)?|켜줘)?$|^이야기(를)?멈춰(줘)?$/.test(value)) return 'quiet';
  return null;
}

function validCharacter(character) {
  return character && typeof character.id === 'string' && character.id && typeof character.name === 'string'
    && character.name.trim() && character.name.length <= 16
    && Object.entries(fields).every(([key, values]) => values.includes(character[key]));
}

export function setupCompanions() {
  const choose = document.querySelector('#chosen-character');
  const recordChoice = document.querySelector('#record-character-choice');
  const recordDetails = document.querySelector('#record-character-details');
  const recordEdit = document.querySelector('#record-edit-character');
  const delivery = document.querySelector('#chosen-delivery');
  const form = document.querySelector('#character-form');
  const edit = document.querySelector('#character-edit-id');
  const note = document.querySelector('#character-form-note');
  const dialog = document.querySelector('#character-dialog');
  let saved;
  try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch { /* Local storage can be unavailable. */ }
  let profiles = Array.isArray(saved?.profiles) ? saved.profiles.map(profile => ({ ...defaultCharacter, ...profile })).filter(validCharacter) : [];
  let selected = profiles.some(profile => profile.id === saved?.selected) ? saved.selected : '';
  delivery.value = Object.hasOwn(deliveryLabels, saved?.delivery) ? saved.delivery : 'talk';
  const selectedCharacter = () => profiles.find(profile => profile.id === selected) || defaultCharacter;

  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ profiles, selected, delivery: delivery.value }));
      return true;
    } catch { return false; }
  }

  function fillOptions() {
    for (const [select, placeholder] of [[choose, '기본 달이'], [recordChoice, '기본 달이'], [edit, '새 캐릭터']]) {
      select.replaceChildren(element('option', placeholder));
      select.options[0].value = '';
      for (const profile of profiles) select.add(new Option(profile.name, profile.id));
    }
    showSelection();
  }

  function showSelection() {
    choose.value = recordChoice.value = selected;
    recordEdit.textContent = selected ? '캐릭터 편집' : '내 캐릭터 만들기';
    const profile = selectedCharacter();
    const summary = Object.keys(fields).map(key => {
      const select = form.elements[key];
      const label = select.labels[0].firstChild.textContent;
      const option = Array.from(select.options).find(item => item.value === profile[key]);
      return [label, option?.textContent];
    });
    summary.push(['대화 방식', deliveryLabels[delivery.value]]);
    recordDetails.replaceChildren(...summary.map(([label, value]) => {
      const entry = element('div');
      entry.append(element('dt', label), element('dd', value));
      return entry;
    }));
  }

  function fillForm(id) {
    const profile = profiles.find(item => item.id === id);
    edit.value = profile?.id || '';
    form.elements.name.value = profile?.name || '';
    Object.keys(fields).forEach(key => { form.elements[key].value = profile?.[key] || defaultCharacter[key]; });
    note.hidden = true;
  }

  fillOptions();
  const updateHint = () => { document.querySelector('#delivery-hint').textContent = descriptions[delivery.value]; };
  updateHint();
  for (const select of [choose, recordChoice]) {
    select.addEventListener('change', () => { selected = select.value; showSelection(); persist(); });
  }
  delivery.addEventListener('change', () => { updateHint(); showSelection(); persist(); });
  for (const button of [document.querySelector('#edit-character'), recordEdit]) {
    button.addEventListener('click', () => { fillForm(selected); dialog.showModal(); });
  }
  edit.addEventListener('change', () => fillForm(edit.value));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form));
    const profile = { ...values, name: values.name.trim(), id: edit.value || crypto.randomUUID() };
    if (!validCharacter(profile)) {
      note.textContent = '캐릭터 이름과 설정을 확인해 주세요.';
      note.hidden = false;
      return;
    }
    const index = profiles.findIndex(item => item.id === profile.id);
    if (index < 0) profiles = [...profiles, profile];
    else profiles = profiles.map(item => item.id === profile.id ? profile : item);
    selected = profile.id;
    fillOptions();
    edit.value = selected;
    if (persist()) dialog.close();
    else {
      note.textContent = '브라우저에 저장할 수 없어요. 지금 열려 있는 화면에서는 이 캐릭터를 사용할 수 있어요.';
      note.hidden = false;
    }
  });
  return () => ({ character: selectedCharacter(), delivery: delivery.value });
}
