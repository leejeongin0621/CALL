import { api, element } from './shared.js';

const radius = 1500;
const radians = degrees => degrees * Math.PI / 180;
let dataset;

function metersBetween(latitude, longitude, lat, lon) {
  const a = Math.sin(radians(lat - latitude) / 2) ** 2
    + Math.cos(radians(latitude)) * Math.cos(radians(lat)) * Math.sin(radians(lon - longitude) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function currentPosition() {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, {
    timeout: 12000, maximumAge: 30000, enableHighAccuracy: true,
  }));
}

function setupBellSearch(widget) {
  const button = widget.querySelector('[data-bell-find]');
  const status = widget.querySelector('[data-bell-status]');
  const list = widget.querySelector('[data-bell-list]');
  const nearbyMap = widget.querySelector('[data-bell-map]');

  function setStatus(text) {
    status.hidden = !text;
    status.textContent = text;
  }

  function renderBells(bells, { latitude, longitude, accuracy }) {
    const matches = bells.map(([lat, lon, label, address]) => ({
      lat, lon, label, address, meters: metersBetween(latitude, longitude, lat, lon),
    })).filter(bell => bell.meters <= radius).sort((a, b) => a.meters - b.meters).slice(0, 5);

    if (!matches.length) {
      setStatus('불러온 공공데이터에서 반경 1.5km 이내의 안심벨을 찾지 못했어요. 생활안전지도에서도 확인할 수 있어요.');
      return;
    }
    for (const bell of matches) {
      const row = element('li');
      const name = element('div');
      const title = bell.label || '안전비상벨';
      name.append(element('strong', title));
      if (bell.address && bell.address !== title) name.append(element('small', bell.address));
      const link = element('a', `약 ${Math.round(bell.meters / 10) * 10}m · 지도 보기 ↗`);
      link.href = `https://map.kakao.com/link/map/${encodeURIComponent(title.replaceAll(',', ' '))},${bell.lat},${bell.lon}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      row.append(name, link);
      list.append(row);
    }
    list.hidden = false;
    const precision = accuracy > 150 ? ` 현재 위치 오차는 약 ${Math.round(accuracy)}m예요.` : '';
    setStatus(`가까운 순으로 ${matches.length}곳을 표시했어요. 거리는 직선 거리예요.${precision} 출처: 행정안전부 전국안전비상벨위치표준데이터`);
  }

  button.addEventListener('click', async () => {
    list.replaceChildren();
    list.hidden = true;
    nearbyMap.hidden = true;
    nearbyMap.removeAttribute('href');
    if (!window.isSecureContext || !navigator.geolocation) {
      setStatus('현재 위치를 확인하려면 HTTPS 또는 localhost에서 열어 주세요. 생활안전지도에서 지역을 직접 검색할 수도 있어요.');
      return;
    }
    button.disabled = true;
    setStatus('현재 위치를 확인하고 있어요…');
    try {
      const { coords } = await currentPosition();
      nearbyMap.href = `https://www.google.com/maps/search/${encodeURIComponent('안심벨')}/@${coords.latitude.toFixed(3)},${coords.longitude.toFixed(3)},16z`;
      nearbyMap.hidden = false;
      setStatus('공공데이터에서 가까운 안심벨을 찾고 있어요…');
      try {
        dataset ??= (await api('/api/safety-bells', { signal: AbortSignal.timeout(8000) })).bells;
        if (dataset?.length) renderBells(dataset, coords);
        else setStatus('현재 위치를 확인했어요. 지도에서 주변 안심벨을 검색하거나 생활안전지도에서 ‘안전비상벨’을 선택하세요.');
      } catch {
        setStatus('공공데이터를 불러오지 못했어요. 지도에서 주변 안심벨을 검색할 수 있어요.');
      }
    } catch (error) {
      setStatus(error.code === 1
        ? '위치 권한이 꺼져 있어요. 브라우저에서 허용하거나 생활안전지도에서 지역을 직접 검색하세요.'
        : '현재 위치를 확인할 수 없어요. 다시 시도하거나 생활안전지도에서 지역을 직접 검색하세요.');
    } finally {
      button.disabled = false;
    }
  });
}

document.querySelectorAll('[data-bell-search]').forEach(setupBellSearch);
