import { changeDiagramCamera, createDiagramCamera, keepDiagramSelectionVisible, renderDiagram } from './diagram-map.js';
import {activityLabels} from './trip-groups.js';
import { createCityLocator } from './city-location.js';
import {currentLocation} from './current-location.js';

let positionMarker=null,accuracyCircle=null,mapLocationPick=null;
export function pickLocationOnMap(){
    if(!map||!canvas?.isConnected) return Promise.reject(Error('地图尚未连接，请先打开地图后再选点。'));
    mapLocationPick?.reject(Error('已取消选点'));
    return new Promise((resolve,reject)=>{mapLocationPick={resolve,reject};drawPosition();});
}
function drawPosition(){
    const s=currentLocation.get(),page=globalThis.document?.querySelector?.('.map-page');
    const control=page?.querySelector('[data-id="locate"]');control?.setAttribute('aria-pressed',String(!!s.position));control?.setAttribute('title',s.position?.source==='manual'?'回到所选位置':'回到我的位置');control?.setAttribute('aria-label',s.position?.source==='manual'?'回到所选位置':'回到我的位置');
    let bar=page?.querySelector('.current-location-status');
    if(page&&!bar){bar=document.createElement('div');bar.className='current-location-status';bar.setAttribute('role','status');page.append(bar);bar.addEventListener('click',event=>{if(event.target.closest('[data-position-off]'))currentLocation.stop();if(event.target.closest('[data-position-cancel]')){mapLocationPick?.reject(Error('已取消选点'));mapLocationPick=null;drawPosition();}if(event.target.closest('[data-position-options]'))document.dispatchEvent(new CustomEvent('manxing-location-options'));});}
    if(bar){bar.hidden=!s.enabled&&!s.position&&!mapLocationPick&&s.phase!=='error';bar.replaceChildren();const text=document.createElement('span');
      const age=s.position?Math.max(0,Math.floor((Date.now()-s.position.captured_at)/1000)):0;
      text.textContent=mapLocationPick?'点击地图选择位置':s.phase==='locating'?s.message:s.position?(s.position.source==='manual'?'手动选点':('我的位置 · 精度约 '+Math.round(s.position.accuracy)+'米 · '+age+'秒前'))+(s.phase==='paused'?' · 已暂停':s.message&&s.message!=='手动选择的位置'?' · '+s.message:'')+(s.position.source==='device'&&age>120?' · 上次位置已过期':''):s.message;
      bar.append(text);for(const [key,label]of mapLocationPick?[['cancel','取消']]:[['options','位置选项'],['off','关闭']]){const b=document.createElement('button');b.type='button';b.dataset['position'+key[0].toUpperCase()+key.slice(1)]='';b.textContent=label;bar.append(b);}}
    if(!map)return;
    if(!s.position){if(positionMarker)map.remove(positionMarker);if(accuracyCircle)map.remove(accuracyCircle);positionMarker=accuracyCircle=null;return;}
    const p=[s.position.longitude,s.position.latitude];
    if(!positionMarker){const dot=document.createElement('span');dot.className='current-location-dot';dot.setAttribute('aria-label','我的位置');positionMarker=new window.AMap.Marker({position:p,content:dot,anchor:'center',zIndex:350,title:'我的位置'});map.add(positionMarker);accuracyCircle=new window.AMap.Circle({center:p,radius:s.position.accuracy,strokeColor:'#2876df',strokeOpacity:.3,fillColor:'#4b96ef',fillOpacity:.12,zIndex:60});map.add(accuracyCircle);}
    else{positionMarker.setPosition(p);accuracyCircle.setCenter(p);accuracyCircle.setRadius(s.position.accuracy);}
    if(s.following&&s.phase==='ready'&&canvas?.isConnected)map.setCenter(p,true);
}

let lastTrip = null, exploreMarker = null, exploreRecord = null;
let nearbyMarkers = [], suggestionOrigin = null, pendingSuggestions = null, suggestionIds=new Set();
let chatRouteOverlays=[],pendingChatRoute=null;
export function clearChatRoute(){for(const item of chatRouteOverlays)map?.remove(item);chatRouteOverlays=[];pendingChatRoute=null;}
export function showChatRoute(block){
    if(!map||!canvas?.isConnected){pendingChatRoute=block;return;}
    clearChatRoute();
    for(const piece of block.route.polylines||[]){
        if(piece.points?.length<2)continue;
        const line=new window.AMap.Polyline({path:piece.points,strokeColor:piece.mode==='transit'?'#176fd1':'#214e3d',strokeWeight:6,strokeStyle:piece.mode==='walking'?'dashed':'solid',isOutline:true,outlineColor:'#fff',zIndex:280});
        map.add(line);chatRouteOverlays.push(line);
    }
    for(const [index,p] of [block.from,block.to].entries()){
        if(!p.location)continue;
        const label=document.createElement('button');label.className='explore-marker';label.textContent=(index?'终点 · ':'起点 · ')+p.name;
        label.onclick=e=>{e.stopPropagation();if(p.provider_id)view?.onPoi?.(p.provider_id);};
        const marker=new window.AMap.Marker({position:[p.location.longitude,p.location.latitude],content:label,anchor:'bottom-center',zIndex:300});map.add(marker);chatRouteOverlays.push(marker);
    }
    if(chatRouteOverlays.length)map.setFitView(chatRouteOverlays,false,[90,55,200,55],16);
}
export function markChatPlaces(places, origin) {
    if (!places.length) return;
    const planned=new Set((view?.rows||[]).map(a=>view.places.find(p=>p.id===a.place)?.providerId));
    places=places.filter(p=>!planned.has(p.provider_id));
    if (!map || !canvas?.isConnected) {pendingSuggestions={places,origin};return;}
    for (const marker of nearbyMarkers) map.remove(marker);
    nearbyMarkers = []; suggestionOrigin = origin;suggestionIds=new Set(places.map(p=>p.provider_id));
    for (const p of places) {
        if (!p.location || !Number.isFinite(p.location.longitude) || !Number.isFinite(p.location.latitude)) continue;
        const button = document.createElement('button');
        button.className = 'explore-marker nearby-marker'; button.textContent = p.name;
        button.onclick = e => { e.stopPropagation(); view?.onPoi?.(p.provider_id); };
        const m = new window.AMap.Marker({position:[p.location.longitude,p.location.latitude],content:button,anchor:'bottom-center',zIndex:220,title:p.name,extData:{provider_id:p.provider_id}});
        nearbyMarkers.push(m); map.add(m);
    }
    if (nearbyMarkers.length) map.setFitView([...(exploreMarker?[exploreMarker]:[]),...nearbyMarkers],false,[75,95,70,70],18);
}
export function clearFocusedMapPlace() {
    if (exploreMarker) map?.remove(exploreMarker);
    exploreMarker=null; exploreRecord=null;
}
export function focusMapPlace(record, force=false, preserveViewport=false) {
    if (!record?.location) return;
    if (!force && exploreRecord?.provider_id === record.provider_id && exploreMarker && map) return;
    if (suggestionOrigin && suggestionOrigin !== record.provider_id && !suggestionIds.has(record.provider_id) && map) {
        for (const marker of nearbyMarkers) map.remove(marker);
        nearbyMarkers=[]; suggestionOrigin=null;suggestionIds.clear();
    }
    exploreRecord = record;
    const pos = [record.location.longitude,record.location.latitude];
    if (!map || !canvas?.isConnected) return;
    if (exploreMarker) map.remove(exploreMarker);
    const target = document.createElement('button');
    target.className = 'explore-marker'; target.dataset.temporaryPoi = record.provider_id; target.textContent = record.name;
    target.onclick = event => {event.stopPropagation(); view?.onPoi?.(record.provider_id);};
    exploreMarker = new window.AMap.Marker({position:pos, content:target, anchor:'bottom-center',zIndex:240,title:record.name});
    map.add(exploreMarker);
    if (preserveViewport) return;
    map.setZoomAndCenter(17,pos,true);
    const guide = document.querySelector('dialog.map-guide[open]');
    if (guide && window.matchMedia('(max-width:959px)').matches && typeof map.panBy==='function') {
        const bounds=canvas.getBoundingClientRect();
        const visible=Math.max(65,guide.getBoundingClientRect().top-bounds.top);
        map.panBy(0,Math.round(visible*0.62-bounds.height/2),0);
    }
}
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
        drawPosition();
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
    if(!places.length)return;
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
    // Accepted recommendations now use the official itinerary number.
    const scheduled=new Set(rows.map(a=>places.find(p=>p.id===a.place)?.providerId).filter(Boolean));
    if(exploreRecord&&scheduled.has(exploreRecord.provider_id))clearFocusedMapPlace();
    nearbyMarkers=nearbyMarkers.filter(marker=>{if(scheduled.has(marker.getExtData?.()?.provider_id)){map.remove(marker);return false;}return true;});
    for (const marker of markers)
        map.remove(marker);
    markers = [];
    for (const line of lines) map.remove(line);
    lines = [];
    const coords = [];
    const labels=activityLabels(rows);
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
        button.className = 'map-pin' + (a.id === selected ? ' active' : '') + (!p.providerId ? ' simulated' : '')+(a.parent_activity_id?' child-pin':'');
        button.textContent = labels.get(a.id);
        button.setAttribute('aria-label', '地图地点 ' + labels.get(a.id) + ' ' + p.name);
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
        if (!view.preserveViewport && !exploreRecord && !currentLocation.get().position) map.setFitView(markers, false, padding, 16);
        // Remember layout changes even when selection intentionally keeps the
        // camera, so later route hydration cannot refit the same view.
        lastFit = fitKey;
    }
    if (!fitted && selection !== selected && !view.preserveViewport && !exploreRecord && !currentLocation.get().position) {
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
    updateStatus(missing ? 'partial' : 'ready', missing ? `${missing} 个地点位置待加载` : '');
    requestAnimationFrame(() => {
        map?.resize?.();
        // Late itinerary hydration must not move the camera away from the route
        // that the user has just opened from chat.
        if(chatRouteOverlays.length)map.setFitView(chatRouteOverlays,false,[90,55,200,55],16);
    });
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
            clearChatRoute();
            cityRequest = null;
            cityViewKey = cityFailureKey = null;
            lastFit = null;
            if(exploreMarker) map.remove(exploreMarker);
            for (const marker of nearbyMarkers) map.remove(marker);
            nearbyMarkers=[]; suggestionOrigin=null; exploreMarker=null; exploreRecord=null;pendingSuggestions=null;suggestionIds.clear();
            lastTrip = data.tripId;
        }
        sync();
        if(pendingSuggestions){const {places,origin}=pendingSuggestions;pendingSuggestions=null;markChatPlaces(places,origin);}
        if(pendingChatRoute)showChatRoute(pendingChatRoute);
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
        map = new AMap.Map(canvas, { viewMode: '2D', zoom: 4, center: [104, 35], mapStyle: 'amap://styles/whitesmoke', resizeEnable: true, showIndoorMap: false, isHotspot:true });
        map.on?.('dragstart',()=>currentLocation.unfollow());
        let blankTimer, lastHotspot = 0;
        const hotspot = e => {
            if(mapLocationPick)return false;
            const id = e?.id || e?.poi?.id || e?.poiId;
            if (!id) return false;
            clearTimeout(blankTimer); lastHotspot = Date.now();
            view?.onPoi?.(id, e?.name || e?.poi?.name);
            return true;
        };
        map.on?.('hotspotclick', hotspot);
        map.on?.('click', event => {
            if(mapLocationPick&&event.lnglat){const pending=mapLocationPick;mapLocationPick=null;pending.resolve({longitude:event.lnglat.getLng(),latitude:event.lnglat.getLat()});drawPosition();return;}
            if (Date.now()-lastHotspot < 320 || hotspot(event)) return;
            clearTimeout(blankTimer);
            // A hotspot event may arrive after the generic map click.
            blankTimer = setTimeout(()=>{clearFocusedMapPlace();view?.onBlank?.();},180);
        });
        if (exploreRecord) focusMapPlace(exploreRecord,true);
        if (active.city === '成都')
            await resolvePlaces(active.places.filter(p => !p.id.startsWith('amap-')));
        sync();
        if (exploreRecord && exploreRecord.city.replace(/市$/, '')===active.city.replace(/市$/,'')) focusMapPlace(exploreRecord,true);
        if(pendingSuggestions){const {places,origin}=pendingSuggestions;pendingSuggestions=null;markChatPlaces(places,origin);}
        if(pendingChatRoute)showChatRoute(pendingChatRoute);
    }
    catch {
        if (document.getElementById('map-host')) showDiagram(navigator.onLine ? 'error' : 'offline');
        else status = 'idle';
    }
}
export async function mapControl(type) {
    if(type==='locate'){
        if(currentLocation.snapshot()){currentLocation.follow();return '';}
        await currentLocation.start();drawPosition();return '';
    }
    if (status === 'diagram') {
        camera = changeDiagramCamera(camera, type);
        showDiagram(diagramReason, false);
        return type === 'locate' ? '已回到示例位置，缩放保持不变' : '';
    }
    if (!map) return '地图正在加载，请稍候';
    if (type === 'in') map.zoomIn();
    else if (type === 'out') map.zoomOut();
    else { lastFit = cityViewKey = null; sync(); }
    return '';
}
currentLocation.subscribe(drawPosition);
if(globalThis.document?.addEventListener)setInterval(()=>{if(document.querySelector('.current-location-status'))drawPosition();},15000);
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
    positionMarker=accuracyCircle=null;
    sdkPromise = null;
    cityRequest = null;
    cityViewKey = cityFailureKey = null;
} if (view)
    await attachMap(document.getElementById('map-host'), view, onPick); }
window.addEventListener('offline', () => { showDiagram('offline'); });
window.addEventListener('online', () => { retryMap(); });
