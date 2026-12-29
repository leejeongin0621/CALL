export const topicLabels = { day: '오늘 하루', light: '가벼운 수다', calm: '마음 가다듬기', route: '시간·도착 안내' };
export const modeLabels = { demo: '브라우저 데모', live: '실시간 AI 음성' };
export const habitLabels = { '': '미응답', call: '전화', media: '음악·영상', route: '길 변경', other: '기타', none: '없음' };
export const measures = {
  togetherness: '동행감', empathy: '정서적 교감', satisfaction: '귀갓길 만족도',
  reuse: '재이용 의향', substitution: '기존 행동 대체 가능성',
};

export async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || '서버에 연결할 수 없습니다. 다시 시도해 주세요.');
  return data;
}

export function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function formatTime(seconds) {
  return [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
}

export function formatDate(timestamp) {
  return new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(timestamp));
}
