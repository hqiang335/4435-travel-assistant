// UI-only coordinates. This view does not provide geographic positions or routing.
import {dayMapPlaces} from './day-shortlists.js';
import {itineraryPin,clearPinCaption,separatePins,pinLeader} from './itinerary-map-pin.js';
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
function diagramItems(view) {
  return dayMapPlaces(view).filter(m=>m.visits.length||!m.place.providerId||m.place.location);
}
function layout(view, items) {
  const {routeSource, city}=view;
  const ids=items.map(m=>m.id);
  if (routeSource === 'fixture' && city === '成都' && new Set(ids).size === ids.length &&
      ids.every(id => Object.hasOwn(chengdu, id))) return ids.map(id => chengdu[id]);
  // Other cities and repeated locations get a neutral, day-specific diagram.
  const columns = Math.min(5, Math.max(2, Math.ceil(Math.sqrt(items.length * 1.6))));
  const lines = Math.max(1, Math.ceil(items.length / columns));
  return items.map((_, i) => {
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
  const items=diagramItems(view);
  const i=items.findIndex(m=>m.visits.some(a=>a.id===view.selected));
  if (i < 0) return camera;
  const point = layout(view,items)[i], [x, y] = project(point, camera);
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
  const items=diagramItems(view);
  layer.append(stage);host.replaceChildren(layer);
  const pts = layout(view,items).map(point => project(point, camera));
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  line.setAttribute('viewBox', '0 0 100 100');
  line.setAttribute('preserveAspectRatio', 'none');
  line.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(line.namespaceURI, 'polyline');
  const byVisit=new Map(items.flatMap((m,i)=>m.visits.map(a=>[a.id,pts[i]])));
  path.setAttribute('points',view.rows.map(a=>byVisit.get(a.id)).filter(Boolean).map(pt=>pt.join(',')).join(' '));
  path.setAttribute('vector-effect', 'non-scaling-stroke');
  line.append(path);
  stage.append(line);
  const shifts=separatePins(pts.map(([x,y])=>[x*stage.clientWidth/100,y*stage.clientHeight/100]));
  items.forEach((item,i)=>{
    const [x,y]=pts[i];
    if(x<0||x>100||y<0||y>100)return;
    const pin=itineraryPin(item,view.selected,pick,true,view.onCandidate);
    const [dx,dy]=shifts[i];
    pin.style.left='calc('+x+'% + '+dx+'px)';pin.style.top='calc('+y+'% + '+dy+'px)';pinLeader(pin,dx,dy);
    stage.append(pin);
  });
  layer.addEventListener('click',clearPinCaption);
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
}
