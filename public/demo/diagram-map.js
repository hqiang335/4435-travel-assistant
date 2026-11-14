// UI-only coordinates. This view does not provide geographic positions or routing.
import {activityLabels} from './trip-groups.js';
const chengdu = {
  tea: [8, 30], park: [24, 73], coffee: [41, 32], lunch: [59, 74],
  museum: [75, 27], hotel: [94, 62], kuan: [13, 29], daci: [56, 72],
  book: [65, 47], station: [91, 35],
};
const demoPosition = [42, 60];
const artwork = `<svg class="diagram-art" viewBox="0 0 1100 850" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <defs><pattern id="diagram-blocks" width="145" height="122" patternUnits="userSpaceOnUse"><rect x="13" y="14" width="112" height="86" rx="12" fill="#e2e8d5"/><path d="M0 112h145M135 0v122" fill="none" stroke="#fcfaf1" stroke-width="15"/></pattern></defs>
  <rect x="-1000" y="-1000" width="3100" height="2850" fill="#edf0e2"/>
  <rect x="-1000" y="-1000" width="3100" height="2850" fill="url(#diagram-blocks)"/>
  <path d="M-40 662C240 545 420 672 661 707S992 605 1150 747" stroke="#c4ded9" stroke-width="63" fill="none"/>
  <path d="M-20 250 1110 300M100 0 140 850M690 0 665 850M-20 509 1100 518" stroke="#fcfaf1" stroke-width="25" fill="none"/>
  <path d="M-20 250 1110 300M100 0 140 850M690 0 665 850M-20 509 1100 518" stroke="#e7dfcc" stroke-width="1" fill="none"/>
  <path d="M206 320Q300 288 345 354L348 470Q276 485 207 450Z" fill="#c5d5af"/>
  <circle cx="255" cy="370" r="25" fill="#adcfc5"/>
  <path d="m216 417 49-55 54 57" stroke="#fff" stroke-width="4" fill="none"/>
</svg>`;

export function createDiagramCamera() {
  return { zoom: 1, center: [50, 50], showPosition: false };
}
function layout(view) {
  const { rows, routeSource, city } = view;
  const ids = rows.map(row => row.place);
  if (routeSource === 'fixture' && city === '成都' && new Set(ids).size === ids.length &&
      ids.every(id => Object.hasOwn(chengdu, id))) return ids.map(id => chengdu[id]);
  // Other cities and repeated locations get a neutral, day-specific diagram.
  const columns = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(rows.length * 1.6))));
  const lines = Math.max(1, Math.ceil(rows.length / columns));
  return rows.map((_, i) => {
    const row = Math.floor(i / columns), column = i % columns;
    const col = row % 2 ? columns - column - 1 : column;
    return [9 + col * 82 / (columns - 1), lines === 1 ? (col % 2 ? 65 : 36) : 12 + row * 76 / (lines - 1)];
  });
}
function project([x, y], camera) {
  return [50 + (x - camera.center[0]) * camera.zoom, 50 + (y - camera.center[1]) * camera.zoom];
}
export function changeDiagramCamera(camera, type) {
  if (type === 'locate') return { ...camera, center: [...demoPosition], showPosition: true };
  if (type === 'reset') return { ...createDiagramCamera(), showPosition: camera.showPosition };
  return { ...camera, zoom: Math.max(.7, Math.min(2, camera.zoom + (type === 'in' ? .2 : -.2))) };
}
export function keepDiagramSelectionVisible(camera, view) {
  const i = view.rows.findIndex(row => row.id === view.selected);
  if (i < 0) return camera;
  const point = layout(view)[i], [x, y] = project(point, camera);
  return x < 0 || x > 100 || y < 0 || y > 100 ? { ...camera, center: point } : camera;
}
export function renderDiagram(host, view, camera, pick) {
  const layer = document.createElement('div');
  layer.className = 'diagram-map';
  layer.dataset.zoom = String(camera.zoom);
  layer.setAttribute('aria-label', '行程顺序示意图，非真实地图');
  layer.innerHTML = artwork;
  layer.firstElementChild.style.transform = `translate(${(50 - camera.center[0]) * .45}%, ${(50 - camera.center[1]) * .45}%) scale(${Math.max(1, camera.zoom)})`;
  const stage = document.createElement('div');
  stage.className = 'diagram-points';
  const pts = layout(view).map(point => project(point, camera));
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  line.setAttribute('viewBox', '0 0 100 100');
  line.setAttribute('preserveAspectRatio', 'none');
  line.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(line.namespaceURI, 'polyline');
  path.setAttribute('points', pts.map(pt => pt.join(',')).join(' '));
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  line.append(path);
  stage.append(line);
  const refs = new Map(view.places.map(place => [place.id, place]));
  view.rows.forEach((row, i) => {
    const [x, y] = pts[i], name = refs.get(row.place)?.name || '行程地点';
    if (x < 0 || x > 100 || y < 0 || y > 100) return;
    const pin = document.createElement('button');
    pin.type = 'button';
    pin.className = 'diagram-pin' + (row.id === view.selected ? ' active' : '');
    pin.dataset.activity = row.id;
    pin.style.left = x + '%';
    pin.style.top = y + '%';
    pin.setAttribute('aria-label', `地图地点 ${activityLabels(view.rows).get(row.id)} ${name}`);
    pin.setAttribute('aria-pressed', String(row.id === view.selected));
    const number = document.createElement('span');
    number.textContent = activityLabels(view.rows).get(row.id);
    pin.append(number);
    pin.addEventListener('click', () => pick?.(row.id));
    stage.append(pin);
  });
  if (camera.showPosition) {
    const [x, y] = project(demoPosition, camera);
    if (x >= 0 && x <= 100 && y >= 0 && y <= 100) {
      const marker = document.createElement('span');
      marker.className = 'diagram-location';
      marker.style.left = x + '%';
      marker.style.top = y + '%';
      marker.textContent = '示例位置';
      stage.append(marker);
    }
  }
  layer.append(stage);
  host.replaceChildren(layer);
}
