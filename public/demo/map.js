import { changeDiagramCamera, createDiagramCamera, keepDiagramSelectionVisible, renderDiagram } from './diagram-map.js';
import { createCityLocator } from './city-location.js';

let lastTrip = null;
let map = null, canvas = null, sdkPromise = null, selection = null, lastFit = null, markers = [], lines = [], details = new Map(), view = null, onPick = null, status = 'loading', message = '正在连接高德地图';
let noMapConfig = false, diagramKey = '', diagramSelection = null, camera = createDiagramCamera(), diagramReason = '';
let cityLocator = null, cityRequest = null, cityViewKey = null, cityFailureKey = null, cityFailureMessage = '';
const cityKey = () => view && [view.tripId, view.day, view.city].join(':');
export function mapState() { return { status, message }; }
export function mapDetails(id) { return details.get(id); }
function updateStatus(next, text) { status = next; message = text; const el = document.getElementById('map-status'); if (el) {
    el.textContent = text;
    el.dataset.status = next;
    el.classList.toggle('sr-only', !['locating', 'city_error'].includes(next));
} const host = document.getElementById('map-host');
    host?.setAttribute('data-status', next);
    const page = host?.closest('.map-page');
    if (page) {
        page.dataset.mapStatus = next;
        page.querySelector('[data-id="locate"]')?.setAttribute('aria-pressed', String(next === 'diagram' && camera.showPosition));
    }
}
function showDiagram(reason, followSelection = true) {
    const host = document.getElementById('map-host');
    if (!host || !view) return;
    const key = view.tripId + ':' + view.day;
    if (key !== diagramKey) {
        diagramKey = key;
        diagramSelection = null;
        camera = createDiagramCamera();
    }
    if (followSelection && diagramSelection !== view.selected) camera = keepDiagramSelectionVisible(camera, view);
    diagramSelection = view.selected;
    diagramReason = reason;
    renderDiagram(host, view, camera, onPick);
    const labels = { offline: '示意地图 · 离线查看', error: '高德暂不可用 · 示意地图' };
    updateStatus('diagram', camera.showPosition ? '示意地图 · 蓝点为示例位置' : labels[reason] || '示意地图 · 虚线仅表示游览顺序');
    host.closest('.map-page').dataset.diagramReason = reason;
}
async function sdk(config) {
    if (window.AMap)
        return window.AMap;
    if (sdkPromise)
        return sdkPromise;
    sdkPromise = new Promise((resolve, reject) => {
        window._AMapSecurityConfig = { serviceHost: location.origin + config.serviceHost };
        const script = document.createElement('script');
        script.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(config.key);
        script.async = true;
        script.onerror = () => reject(Error('地图服务暂时无法连接'));
        const timer = setTimeout(() => reject(Error('地图连接超时，可以重试')), 18000);
        script.onload = () => { clearTimeout(timer); window.AMap ? resolve(window.AMap) : reject(Error('地图加载失败')); };
        document.head.appendChild(script);
    }).catch(e => { sdkPromise = null; throw e; });
    return sdkPromise;
}
async function resolvePlaces(places) {
    await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('地点服务加载超时')), 12000); window.AMap.plugin('AMap.PlaceSearch', () => { clearTimeout(timer); resolve(); }); });
    for (const p of places.filter(p => p.providerId && !details.has(p.id))) {
        const query = () => new Promise(resolve => { const search = new window.AMap.PlaceSearch({ city: '成都', extensions: 'base' }); const timer = setTimeout(() => resolve(false), 12000); search.getDetails(p.providerId, (status, result) => { clearTimeout(timer); const poi = result?.poiList?.pois?.[0], loc = poi?.location; if (status === 'complete' && loc) {
            const lng = loc.getLng?.() ?? loc.lng, lat = loc.getLat?.() ?? loc.lat;
            if (Number.isFinite(lng) && Number.isFinite(lat)) {
                details.set(p.id, { location: [lng, lat], address: poi.address, name: poi.name, checked: new Date().toLocaleString('zh-CN'), provider: '高德地图' });
                resolve(true);
                return;
            }
        } resolve(false); }); });
        if (!await query()) {
            await new Promise(r => setTimeout(r, 1100));
            await query();
        }
        await new Promise(r => setTimeout(r, 320));
    }
}
function locationOf(p) {
    if (!p) return null;
    if (p?.location && Number.isFinite(p.location.longitude) && Number.isFinite(p.location.latitude))
        return [p.location.longitude, p.location.latitude];
    const info = details.get(p.id);
    if (info)
        return info.location;
    const anchor = p.id === 'coffee' ? details.get('park') : p.id === 'lunch' ? details.get('museum') : p.id === 'hotel' ? details.get('chunxi') : null;
    return anchor?.location || null;
}
async function showCity() {
    const key = cityKey(), currentMap = map;
    if (cityViewKey === key) { updateStatus('ready', '城市地图已加载'); return; }
    if (cityFailureKey === key) { updateStatus('city_error', cityFailureMessage); return; }
    if (cityRequest?.key === key) { updateStatus('locating', `正在定位${view.city}…`); return; }
    const request = { key };
    cityRequest = request;
    canvas.style.visibility = 'hidden';
    updateStatus('locating', `正在定位${view.city}…`);
    try {
        cityLocator ||= createCityLocator(window.AMap);
        const result = await cityLocator.resolve(view.city);
        // A late response must not move a different trip/day, or override its pins.
        if (cityRequest !== request || map !== currentMap || cityKey() !== key || markers.length) return;
        map.setZoomAndCenter(result.zoom, result.center, true);
        cityViewKey = key;
        canvas.style.visibility = 'visible';
        updateStatus('ready', '城市地图已加载');
    } catch (error) {
        if (cityRequest !== request || map !== currentMap || cityKey() !== key || markers.length) return;
        cityFailureKey = key;
        cityFailureMessage = error.message;
        map.setZoomAndCenter(4, [104, 35], true);
        canvas.style.visibility = 'visible';
        updateStatus('city_error', error.message);
    } finally { if (cityRequest === request) cityRequest = null; }
}
function sync() {
    if (!map || !view)
        return;
    const { rows, places, selected, day } = view;
    for (const marker of markers)
        map.remove(marker);
    markers = [];
    for (const line of lines) map.remove(line);
    lines = [];
    const coords = [];
    const duplicateGroups = new Map();
    rows.forEach((a, i) => {
        const loc = locationOf(places.find(p => p.id === a.place));
        if (!loc) return;
        const key = loc.map(value => Number(value).toFixed(5)).join(',');
        if (!duplicateGroups.has(key)) duplicateGroups.set(key, []);
        duplicateGroups.get(key).push(i);
    });
    for (let i = 0; i < rows.length; i++) {
        const a = rows[i], p = places.find(p => p.id === a.place), loc = locationOf(p);
        if (!loc)
            continue;
        coords.push(loc);
        const button = document.createElement('button');
        button.className = 'map-pin' + (a.id === selected ? ' active' : '') + (!p.providerId ? ' simulated' : '');
        button.textContent = String(i + 1);
        button.setAttribute('aria-label', '地图地点 ' + (i + 1) + ' ' + p.name);
        button.setAttribute('aria-pressed', String(a.id === selected));
        button.onclick = e => { e.stopPropagation(); onPick?.(a.id); };
        const offsets = { tea: [-22, 0], park: [12, 0], coffee: [50, -6], lunch: [-28, 6], museum: [18, -6] };
        const key = loc.map(value => Number(value).toFixed(5)).join(',');
        const siblings = duplicateGroups.get(key) || [];
        const siblingIndex = siblings.indexOf(i);
        const angle = siblings.length === 2 ? (siblingIndex ? 0 : Math.PI) : 2 * Math.PI * siblingIndex / siblings.length;
        const off = siblings.length > 1 ? [Math.round(Math.cos(angle) * 28), Math.round(Math.sin(angle) * 28)] : offsets[p.id] || [0, 0];
        const marker = new window.AMap.Marker({ position: loc, content: button, offset: new window.AMap.Pixel(...off), anchor: 'bottom-center', zIndex: a.id === selected ? 200 : 100, title: p.name });
        map.add(marker);
        markers.push(marker);
    }
    const draw = (path, dashed, mode) => {
        const stroke = dashed ? {
            strokeColor: '#638b7d', strokeOpacity: 0.86, strokeWeight: 3,
            strokeStyle: 'dashed', strokeDasharray: [5, 7], zIndex: 20,
        } : {
            strokeColor: mode === 'transit' ? '#3589dc' : '#449dec', strokeWeight: 4,
            strokeOpacity: 0.97, isOutline: true, outlineColor: '#f8fcff', borderWeight: 1, zIndex: 30,
        };
        const line = new window.AMap.Polyline({ path, ...stroke, lineCap: 'round', lineJoin: 'round' });
        lines.push(line); map.add(line);
    };
    if (view.routeSource === 'fixture') { if (coords.length > 1) draw(coords, true); }
    else for (let i = 1; i < rows.length; i++) {
        const leg = rows[i].leg;
        if (leg?.minutes !== null && leg?.polylines?.length) {
            // Draw adjacent steps together only when they share the same endpoint and mode.
            let path = [], mode;
            for (const piece of leg.polylines) {
                const last = path.at(-1), first = piece.points[0];
                if (last && mode === piece.mode && last[0] === first[0] && last[1] === first[1]) {
                    path.push(...piece.points.slice(1));
                } else {
                    if (path.length) draw(path, false, mode);
                    path = [...piece.points];
                    mode = piece.mode;
                }
            }
            draw(path, false, mode);
        } else {
            const from = locationOf(places.find(p => p.id === rows[i - 1].place)), to = locationOf(places.find(p => p.id === rows[i].place));
            if (from && to) draw([from, to], true);
        }
    }
    if (!markers.length) { void showCity(); requestAnimationFrame(() => map?.resize?.()); return; }
    cityRequest = null;
    cityViewKey = cityFailureKey = null;
    canvas.style.visibility = 'visible';
    const fitKey = view.tripId + ':' + day + ':' + rows.map(a => a.id).join(',') + ':' + JSON.stringify(view.padding);
    const padding = view.padding || [65, 45, 115, 45], fitted = fitKey !== lastFit;
    if (fitted && markers.length) {
        map.setFitView(markers, true, padding, 16);
        lastFit = fitKey;
    }
    if (!fitted && selection !== selected) {
        const a = rows.find(a => a.id === selected), p = a && places.find(p => p.id === a.place), loc = p && locationOf(p);
        if (loc) {
            const pixel = map.lngLatToContainer(loc), x = pixel.getX(), y = pixel.getY();
            // Keep selected points above the sheet instead of centering underneath it.
            if (x < padding[2] || x > canvas.clientWidth - padding[3] || y < padding[0] || y > canvas.clientHeight - padding[1]) map.setFitView(markers, true, padding, 16);
        }
    }
    selection = selected;
    const missing = rows.filter(a => { const p = places.find(p => p.id === a.place); return p?.providerId && !locationOf(p); }).length;
    const real = view.routeSource !== 'fixture' && rows.some(a => a.leg?.polylines?.length);
    updateStatus(missing ? 'partial' : 'ready', missing ? `${missing} 个地点位置待加载` : real ? '地图与路线已加载' : '路线待核验');
    requestAnimationFrame(() => map?.resize?.());
}
export async function attachMap(host, data, pick) {
    view = data;
    onPick = pick;
    if (!host)
        return;
    if (!navigator.onLine) {
        showDiagram('offline');
        return;
    }
    if (noMapConfig) {
        showDiagram('unconfigured');
        return;
    }
    if (!canvas) {
        canvas = document.createElement('div');
        canvas.id = 'amap-canvas';
    }
    host.replaceChildren(canvas);
    if (map) {
        if (lastTrip !== data.tripId) {
            cityRequest = null;
            cityViewKey = cityFailureKey = null;
            lastFit = null;
            lastTrip = data.tripId;
        }
        sync();
        return;
    }
    if (status === 'starting')
        return;
    updateStatus('starting', '正在连接高德地图');
    try {
        const response = await fetch('/api/map-config', { cache: 'no-store' }), config = await response.json();
        if (!config.enabled) {
            noMapConfig = true;
            showDiagram('unconfigured');
            if (!document.getElementById('map-host')) status = 'idle';
            return;
        }
        const AMap = await sdk(config);
        if (!canvas.isConnected) {
            // The phone user may return to Today before the SDK has loaded.
            updateStatus('idle', '点地图可重新打开');
            return;
        }
        const active = view || data;
        lastTrip = active.tripId;
        map = new AMap.Map(canvas, { viewMode: '2D', zoom: 4, center: [104, 35], mapStyle: 'amap://styles/whitesmoke', resizeEnable: true, showIndoorMap: false });
        if (active.routeSource === 'fixture' && active.city === '成都')
            await resolvePlaces([...active.places.filter(p => !p.id.startsWith('amap-')), { id: 'chunxi', providerId: 'B001C8RQLM' }]);
        sync();
    }
    catch {
        if (document.getElementById('map-host')) showDiagram(navigator.onLine ? 'error' : 'offline');
        else status = 'idle';
    }
}
export function mapControl(type) {
    if (status === 'diagram') {
        camera = changeDiagramCamera(camera, type);
        showDiagram(diagramReason, false);
        return type === 'locate' ? '已回到示例位置，缩放保持不变' : '';
    }
    if (type === 'locate') return map ? '此版本的定位为示意，真实定位尚未接入' : '地图正在加载，请稍候';
    if (!map) return '地图正在加载，请稍候';
    if (type === 'in') map.zoomIn();
    else if (type === 'out') map.zoomOut();
    else { lastFit = cityViewKey = null; sync(); }
    return '';
}
export async function retryMap() { if (status === 'starting') return; noMapConfig = false;
if (status === 'city_error' && map) {
    cityLocator?.clear(view?.city);
    cityFailureKey = cityViewKey = null;
    sync();
    return;
}
if (status !== 'ready') {
    map?.destroy();
    map = null;
    sdkPromise = null;
    cityRequest = null;
    cityViewKey = cityFailureKey = null;
} if (view)
    await attachMap(document.getElementById('map-host'), view, onPick); }
window.addEventListener('offline', () => { showDiagram('offline'); });
window.addEventListener('online', () => { retryMap(); });
