import { api, element, formatDate, formatTime, habitLabels, measures, modeLabels } from './shared.js';

const filter = document.querySelector('#mode-filter');
const metrics = document.querySelector('#metrics');
const rows = document.querySelector('#survey-rows');
const columnLabels = [...document.querySelectorAll('.table-container th')].map(heading => heading.textContent);
const status = document.querySelector('#admin-status');
const refresh = document.querySelector('#refresh');
const exportLink = document.querySelector('#export-link');
const walkExportLink = document.querySelector('#walk-export-link');
let fetchController;

function average(data, key) {
  return (data.reduce((sum, row) => sum + row[key], 0) / data.length).toFixed(2);
}

function renderMetrics(data, walks) {
  const count = data.length;
  const reduced = data.filter(row => row.before > row.after).length;
  const cards = [
    ['제출된 설문', `${count}건`, '동행 전후 응답이 있는 건수'],
    ['평균 불안감', count ? `${average(data, 'before')} → ${average(data, 'after')}` : '—', '체험 전 → 체험 후 · 5점 척도'],
    ['불안감이 줄어든 응답', count ? `${Math.round(reduced / count * 100)}%` : '—', `${reduced}건 / ${count}건`],
    ...Object.entries(measures).map(([key, label]) => [label, count ? average(data, key) : '—', '5점 척도 평균']),
  ];
  if (walks) cards.unshift(
    ['동행 시작', `${walks.started}건`, '출발 전 점수가 저장된 동행'],
    ['중간 종료·응답 없음', `${walks.interrupted + walks.stale}건`, `중단 ${walks.interrupted}건 · 2분 이상 접속 신호 없음 ${walks.stale}건`],
    ['시작 기록의 설문 제출', `${walks.submitted} / ${walks.started}`, '출발 전부터 추적한 동행 기준'],
  );
  metrics.replaceChildren(...cards.map(([title, value, detail]) => {
    const card = element('article', undefined, 'card metric');
    card.append(element('h3', title), element('p', value), element('small', detail));
    return card;
  }));
}

function renderRows(data) {
  if (!data.length) {
    const row = element('tr');
    const cell = element('td', '선택한 모드의 설문 응답이 아직 없어요.');
    row.className = 'empty-row';
    row.setAttribute('role', 'row');
    cell.setAttribute('role', 'cell');
    cell.colSpan = 10;
    row.append(cell);
    rows.replaceChildren(row);
    return;
  }
  rows.replaceChildren(...data.map(item => {
    const row = element('tr');
    row.setAttribute('role', 'row');
    const cells = [formatDate(item.timestamp), modeLabels[item.mode], formatTime(item.duration), habitLabels[item.habit],
      `${item.before} → ${item.after}`, ...Object.keys(measures).map(key => item[key])];
    row.append(...cells.map((value, index) => {
      const cell = element('td');
      const label = element('span', columnLabels[index], 'mobile-cell-label');
      label.setAttribute('aria-hidden', 'true');
      cell.setAttribute('role', 'cell');
      cell.append(label, element('span', String(value)));
      return cell;
    }));
    return row;
  }));
}

async function loadData() {
  fetchController?.abort();
  const controller = fetchController = new AbortController();
  const query = filter.value ? `?mode=${filter.value}` : '';
  exportLink.href = `/admin/export.csv${query}`;
  walkExportLink.href = `/admin/walks.csv${query}`;
  status.textContent = '응답을 불러오는 중이에요…';
  refresh.disabled = true;
  try {
    const { surveys, walkCounts, storage } = await api(`/admin/data${query}`, { signal: controller.signal });
    if (storage === false) {
      document.querySelector('.admin-toolbar').hidden = true;
      document.querySelector('.table-card').hidden = true;
      status.textContent = '현재는 화면 체험용입니다. 설문을 저장하고 불러오는 서버가 연결되면 응답을 조회하고 CSV로 내려받을 수 있어요.';
      return;
    }
    renderMetrics(surveys, walkCounts);
    renderRows(surveys);
    status.textContent = `${surveys.length}건의 응답을 불러왔어요.`;
  } catch (error) {
    if (controller.signal.aborted) return;
    status.textContent = error.message;
    metrics.replaceChildren();
    rows.replaceChildren();
  } finally {
    if (!controller.signal.aborted) refresh.disabled = false;
  }
}

filter.addEventListener('change', loadData);
refresh.addEventListener('click', loadData);
loadData();
