import { attachMap, mapControl, retryMap, mapState } from './map.js';
import { clone, place as rawPlace, time, initial, schedule, validate, costs, proposal, applyProposal, differences, isTrip, createTrip, migrateTrip, placeReference, dayNumbers } from './core.js';
import { openLibrary, readSavedTrip, readSavedUndo, writeSavedTrip, listSavedTrips, LIBRARY_KEY } from './trip-store.js';
import { searchPlaces, fetchPlace, livePlace } from './places-client.js';
import { ensureRoutes } from './routing.js';
import { clearRouteCache } from './route-cache.js';
import { navigationUrl } from './navigation.js';
let routeStatus = '', routeRevision = '', routeController = null, checkingChange = false, proposalSequence = 0;
let lastSavedVersion = null, searchResults = [], searchQuery = '', searchMessage = '', searchAbort = null, searchSequence = 0;
const KEY = LIBRARY_KEY;
let state, readonly = false, tab = 'plan', selected = 'a2', day = 1, undo = null, pending = null, mapFocus = false, storageOK = true, sheet = 'half', installEvent = null;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
try {
    const encoded = new URLSearchParams(location.hash.slice(1)).get('plan');
    if (encoded) {
        state = migrateTrip(JSON.parse(decodeURIComponent(escape(atob(encoded.replace(/ /g, '+'))))));
        readonly = true;
    }
    else {
        const loaded = openLibrary(localStorage);
        state = loaded.state;
        undo = loaded.undo;
        lastSavedVersion = state.version;
    }
    if (!isTrip(state) || validate(state, state, false).some(x => x === '行程字段无效'))
        throw Error('行程字段无效');
}
catch (error) {
    state = initial();
    storageOK = false;
    lastSavedVersion = null;
    console.warn('Saved trip could not be loaded; preserved original storage.');
}
function place(id) { const p = rawPlace(id, state); return p ? { ...p, name: esc(p.name), kind: esc(p.kind), area: esc(p.area || p.city || ''), emoji: esc(p.emoji || '点') } : null; }
function availablePlaces() { return Object.keys(state.place_refs).map(id => place(id)); }
function toast(msg) { $('#toast').textContent = msg; $('#toast').style.display = 'block'; clearTimeout(window.toastTimer); window.toastTimer = setTimeout(() => $('#toast').style.display = 'none', 3600); }
function save() { if (readonly)
    return true; try {
    writeSavedTrip(localStorage, state, undo, lastSavedVersion);
    lastSavedVersion = state.version;
    storageOK = true;
    return true;
}
catch (error) {
    storageOK = false;
    if (error.message === 'VERSION_CONFLICT') {
        const latest = readSavedTrip(localStorage, state.id);
        if (latest) {
            state = latest;
            lastSavedVersion = latest.version;
            undo = readSavedUndo(localStorage, state.id);
            pending = null;
        }
        toast('另一标签页已更新此行程，请重新操作。');
    }
    else
        toast('本次修改未保存，请导出备份。' + (error.message || ''));
    return false;
} }
function checkCurrentVersion() { if (readonly)
    return false; try {
    const latest = readSavedTrip(localStorage, state.id);
    if (latest && latest.version !== lastSavedVersion) {
        state = latest;
        lastSavedVersion = latest.version;
        undo = readSavedUndo(localStorage, state.id);
        pending = null;
        render();
        toast('行程已在另一标签页更新，请重新操作。');
        return false;
    }
}
catch {
    toast('已保存资料无法读取，请先导出备份。');
    return false;
} return true; }
function progressRoutes(message) { routeStatus = message; const el = $('#route-message'); if (el) el.textContent = message; }
async function refreshRoutes(force = false) {
    if (state.route_source === 'fixture' || !navigator.onLine) return;
    const revision = `${state.id}:${state.version}`;
    if (!force && routeRevision === revision) return;
    routeRevision = revision;
    routeController?.abort(); routeController = new AbortController();
    const current = state, signal = routeController.signal;
    progressRoutes('正在核对交通…');
    try {
        await ensureRoutes(current, { signal, onProgress: progressRoutes });
        if (signal.aborted || state !== current) return;
        const errors = validate(state, state, false);
        routeStatus = errors[0] || (state.days.some(d => schedule(state, d.day).some(a => a.uncertain)) ? '部分交通未确定，原因已写在对应路段；可切换方式或重新查询。' : '交通已更新 · 到达时间为预计值');
        render();
    } catch (e) { if (!signal.aborted) progressRoutes('交通未能更新，可重试；原计划仍保留。'); }
}
async function commit(next, protect = true) {
    if (readonly || !checkCurrentVersion()) return false;
    if (checkingChange) { toast('正在核对上一项修改，请稍候。'); return false; }
    const base = state;
    checkingChange = true;
    try {
        progressRoutes('正在核对修改后的交通…');
        if (navigator.onLine) await ensureRoutes(next, { onProgress: progressRoutes });
        if (state !== base || !checkCurrentVersion()) { toast('行程已改变，请重新操作。'); return false; }
        const errors = validate(next, state, protect);
        if (errors.length) { toast(errors[0]); return false; }
        undo = { state: clone(state), expected: state.version + 1 };
        state = { ...next, version: state.version + 1 };
        return save();
    } finally { checkingChange = false; routeRevision = ''; render(); }
}
function modal(title, body, footer = '', label = 'TRAVEL WORKSPACE') { const d = $('#modal'); d.innerHTML = `<div class="modal-head"><div><div class="eyebrow muted">${label}</div><h2>${esc(title)}</h2></div><button data-action="close" aria-label="关闭弹窗">✕</button></div><div class="modal-body">${body}</div>${footer ? `<div class="modal-footer">${footer}</div>` : ''}`; if (!d.open)
    d.showModal(); }
function close() { $('#modal').close(); }
function routeHTML(a) {
    const leg = a.leg; if (!leg) return '';
    if (state.route_source === 'fixture') return `<details class="leg"><summary>↳ ${leg.minutes === null ? '路线待核验' : `${leg.mode} · ${leg.minutes} 分钟`} · 模拟 ⌄</summary><p>合成 OD，不代表真实交通。</p></details>`;
    const mobile = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    const nav = navigationUrl(rawPlace(leg.from_place, state), rawPlace(leg.to_place, state), leg.resolved_mode === 'auto' ? 'driving' : leg.resolved_mode, mobile);
    const title = leg.minutes !== null ? `${leg.mode} · 约 ${leg.minutes} 分钟` : leg.status === 'pending' ? '正在查询交通…' : leg.status === 'error' ? '交通查询失败' : leg.status === 'missing_input' ? '出发时间或位置未定' : `${leg.mode}暂无方案`;
    const selectedMode = a.travel_mode || 'auto';
    const rides = (leg.steps || []).filter(s => s.mode === 'transit').map(s => s.line).filter(Boolean).join(' → ');
    const distance = leg.distance_m == null ? '' : ` · ${leg.distance_m < 1000 ? leg.distance_m + ' 米' : (leg.distance_m / 1000).toFixed(1) + ' 公里'}`;
    return `<div class="leg" data-leg="${a.id}"><div class="leg-summary"><span>↳ ${esc(title)}${distance}</span>${nav ? `<a class="directions" href="${esc(nav)}" target="_blank" rel="noopener noreferrer" aria-label="去高德导航到${place(a.place).name}">去高德导航 ↗</a>` : ''}</div>${leg.minutes === null ? `<p class="route-explanation">${esc(leg.message || '正在查询，稍后自动更新。')}</p>` : ''}<details class="route-settings"><summary>切换方式${selectedMode === 'auto' ? ' · 自动' : ''} ⌄</summary><div class="route-body"><div class="route-actions">${[['auto','自动'], ['subway','地铁优先'], ['driving','打车／驾车'], ['walking','步行'], ['transit','公交／综合']].map(([mode, label]) => `<button class="secondary" data-action="travel-mode" data-id="${a.id}" data-mode="${mode}" ${readonly || a.done || a.locked || selectedMode === mode ? 'disabled' : ''}>${label}</button>`).join('')}<button data-action="routes-retry">重新查询</button></div><p class="small muted">自动：20 分钟内步行，较远优先地铁，其次行车估时；公交可手动选择。</p>${leg.selection_reason ? `<p>${esc(leg.selection_reason)}</p>` : ''}${rides ? `<p>${esc(rides)}</p>` : ''}${leg.alternatives?.length > 1 ? `<div class="route-options">${leg.alternatives.map((r, i) => `<button class="secondary" data-action="route-choice" data-id="${a.id}" data-choice="${i}" ${readonly || a.done || a.locked || i === leg.choice || r.minutes === null ? 'disabled' : ''}>方案 ${i + 1} · ${r.minutes ?? '未知'} 分钟${r.transfers ? ' · 换乘 ' + r.transfers + ' 次' : ''}</button>`).join('')}</div>` : ''}<p class="small muted">${esc(leg.time_note || '路线暂无结果时，可以切换方式或直接去高德查看。')}${leg.fare ? `<br>${leg.fare.kind === 'taxi_estimate' ? '出租车参考价' : '参考票价'}约 ¥${leg.fare.amount}${leg.fare.scope === 'group' ? '／车' : '／人'}` : ''}<br>高德将按打开时的条件重新规划；手机尝试打开高德 App。</p></div></details></div>`;
}
function card(a, i) {
    const p = place(a.place), range = a.start === null ? '时间未定 · 停留 ' + a.duration + ' 分钟' : `${time(a.start)}–${time(a.end)}`;
    const editable = !readonly && !a.done && !a.locked;
    return `${routeHTML(a)}<article class="activity ${selected === a.id ? 'selected' : ''} ${a.done ? 'done' : ''}" data-card="${a.id}"><div class="time-col"><div class="number">${a.done ? '✓' : i + 1}</div></div><div><button class="time-range" data-action="${editable ? 'edit-time' : 'locked-time'}" data-id="${a.id}" aria-label="${editable ? '修改' : '查看'}${p.name}起止时间">${range}${editable ? ' ✎' : ''}</button><div class="card-top"><button class="place-name" data-action="select" data-id="${a.id}">${p.name}</button><button data-action="detail" data-id="${a.id}" aria-label="查看${p.name}详情">↗</button></div><p class="card-meta">${p.kind} · ${a.duration} 分钟 · ${p.cost === null ? '费用未填写' : `¥${p.cost}${p.kind === '酒店' ? ' / 人 · 已付' : ' / 人'}`}</p><div class="card-tags">${a.done ? '<span class="badge">已完成</span>' : a.locked ? '<span class="badge amber">⌑ ' + esc(a.reason) + '</span>' : a.id === selected ? '<span class="badge">当前选中</span>' : ''}${a.planned_start !== undefined && !a.locked ? '<span class="badge">你设置的时间</span>' : ''}</div>${a.uncertain ? `<p class="time-explanation">${esc(a.uncertainty_reason)}，${a.planned_start !== undefined || a.locked ? '还不能确认能否按时到达。' : '到达时间暂时算不出来。'}</p>` : ''}${!readonly && !a.done ? `<div class="card-actions">${!a.locked ? `<button data-action="edit" data-id="${a.id}">编辑</button><button data-action="move" data-id="${a.id}" data-direction="up" aria-label="上移${p.name}">↑</button><button data-action="move" data-id="${a.id}" data-direction="down" aria-label="下移${p.name}">↓</button><button class="mobile-adjust" data-action="extend" data-id="${a.id}">调整后续</button>` : `<button data-action="unlock" data-id="${a.id}">查看锁定</button>`}</div>` : ''}</div></article>`;
}
function editTime(id) {
    const a = schedule(state, day).find(a => a.id === id);
    if (!a || a.done || a.locked || readonly) return;
    const known = a.start !== null;
    modal(`调整时间 · ${place(a.place).name}`, `<form id="time-form" data-id="${id}"><div class="edit-row"><label class="field">开始时间<input type="time" name="start_time" value="${known ? time(a.start) : ''}" required></label><label class="field">结束时间<input type="time" name="end_time" value="${known && a.end < 1440 ? time(a.end) : ''}" required></label></div><label class="field">开始时间如何安排<select name="start_mode"><option value="auto" ${a.planned_start === undefined ? 'selected' : ''}>根据上一站和交通自动计算</option><option value="manual" ${a.planned_start !== undefined ? 'selected' : ''}>使用我设置的开始时间</option></select></label><p>修改开始时间会选中“使用我设置的时间”；后续安排随停留时长重算，不会自动锁成预约。</p>${a.uncertain ? `<p class="notice">${esc(a.uncertainty_reason)}。可以先设置想去的时间，交通恢复后仍会检查能否赶上。</p>` : ''}</form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" form="time-form" type="submit">保存时间</button>`);
}
function shelf() { return `<div class="shelf"><form id="search-form"><label for="search" class="small">搜索 ${esc(state.city)} 的真实地点</label><div class="search-row"><input class="search" id="search" name="query" maxlength="80" placeholder="输入景点、餐馆或酒店名称" aria-label="搜索真实地点" value="${esc(searchQuery)}" required><button class="primary" type="submit">搜索</button></div></form><p class="small muted" role="status" id="search-message">${esc(searchMessage || '来源：高德地图。搜索后请核对城市和地址，再选择地点。')}</p><div id="search-results">${shelfRows(searchResults)}</div><h3 class="small">${state.route_source === 'fixture' ? '示例候选与已收藏地点' : '已保存的地点引用'}</h3>${shelfRows(availablePlaces(), true)}</div>`; }
function shelfRows(found, saved = false) { return found.length ? found.map(p => { const id = saved ? p.id : `amap-${p.provider_id}`; return `<div class="shelf-item"><div class="tile">${saved ? p.emoji : '点'}</div><div class="info"><button data-action="place-info" data-id="${id}" class="place-name">${saved ? p.name : esc(p.name)}</button><p>${saved ? p.area : esc(p.city + ' · ' + (p.address || '地址缺失'))}</p><p>${saved ? (p.providerId ? '地点引用 · 详情需联网更新' : '自建模拟活动') : '高德地图 · 请确认同名地点'}</p></div><div><button data-action="favorite" data-id="${id}" ${readonly ? 'disabled' : ''} aria-label="收藏地点">${state.favorites.includes(id) ? '★' : '☆'}</button><button class="secondary" data-action="add" data-id="${id}" ${readonly ? 'disabled' : ''}>＋ 排入</button></div></div>`; }).join('') : saved ? '<p class="small muted">尚未保存地点。搜索结果不会自动加入行程。</p>' : '<p class="small muted">搜索结果显示在这里；请指定城市与关键词。</p>'; }
function budgetHTML() { const c = costs(state); return `<div class="costs"><span class="eyebrow muted">${state.days.length}日行程 · 每人费用</span><div class="cost-total">¥${c.known}<small> 已知部分 / 预算 ¥${state.budget}</small></div><div class="cost-row"><span>已付费用 · 按每人／整组口径换算</span><strong>¥${c.paid}</strong></div><div class="cost-row"><span>预计活动与餐饮 · 已知部分</span><strong>¥${c.estimated}</strong></div><div class="cost-row"><span>预计交通 · 高德返回／每人</span><strong>¥${c.transport}</strong></div><div class="cost-row"><span>交通及其他缺失费用</span><strong>${c.unknown} 项待核验</strong></div><div class="notice">${c.known > state.budget ? '已知费用已超预算。' : '预算未完整核验。'} 未知费用未按 ¥0 计入；往返大交通未包含。已付费用不会因删除活动而消失。</div><button class="secondary" data-action="budget" ${readonly ? 'disabled' : ''}>修改每人预算</button><p class="small muted">${state.route_source === 'fixture' ? '演示金额为合成测试输入。' : '地点搜索不提供已核验票价；新增地点费用保持未知。'}</p></div>`; }
function render() { document.getElementById('amap-canvas')?.remove(); let rows = schedule(state, day); if (!rows.some(a => a.id === selected))
    selected = rows.find(a => !a.done && !a.locked)?.id || rows[0]?.id; const current = rows.find(a => a.id === selected), p = current ? place(current.place) : null; $('#app').innerHTML = `${readonly ? '<div class="read-only">只读行程快照 · 修改需先复制 <button data-action="copy">复制到我的设备</button></div>' : ''}<header class="topbar"><div class="brand"><div class="logo">↗</div><div>慢行<small>TAKE YOUR TIME</small></div></div><div class="top-actions"><span class="badge amber">${state.route_source === 'fixture' ? 'Demo · 模拟行程' : '高德地点与交通'}</span><span class="save-label small muted">${readonly ? '只读快照' : storageOK ? '● 已保存到此设备' : '保存不可用'}</span><button data-action="more" class="desktop">更多</button><button data-action="help" aria-label="原型使用说明">使用说明</button><div class="avatar">旅</div></div></header><main class="workspace ${mapFocus ? 'map-focus' : ''} sheet-${sheet}"><div class="trip-head"><div><div class="eyebrow muted">${esc(state.city)} / TRAVEL WORKSPACE</div><h1>${esc(state.title)}</h1><p>${esc(state.city)} · ${state.days.length} 天　/　${state.party} 人同行　/　${state.date_source === 'legacy_demo_unconfirmed' ? '演示日期，待确认' : esc(state.days[0].date + ' — ' + state.days.at(-1).date)}</p></div><div class="trip-tools"><button class="hide-small secondary" data-action="new" ${readonly ? 'disabled' : ''}>＋ 新建</button><button class="desktop" data-action="undo" ${!undo || readonly ? 'disabled' : ''}>↶ 撤回</button><button class="secondary" data-action="share">↗ 分享</button></div></div><div class="layout"><section class="planner" aria-label="行程工作台"><div class="sheet-handle"><button class="grab-area" data-action="sheet" aria-label="展开或缩小行程面板"><span class="grab"></span><span>${sheet === 'expanded' ? '缩小行程' : '展开行程'} ⌃</span></button><button data-action="sheet" data-id="collapsed" class="small">${sheet === 'collapsed' ? '展开' : '收起'}</button></div><div class="day-tabs">${dayNumbers(state).map(d => `<button class="${day === d ? 'active' : ''}" data-action="day" data-id="${d}"><strong>DAY ${String(d).padStart(2, '0')}</strong>${esc(state.days[d - 1].date)} · ${time(state.days[d - 1].start)}–${time(state.days[d - 1].end)}</button>`).join('')}</div><nav class="nav-tabs">${[['plan', '当日行程'], ['places', '候选地点'], ['cost', '费用']].map(([id, label]) => `<button data-action="tab" data-id="${id}" class="${tab === id ? 'active' : ''}">${label}</button>`).join('')}</nav>${tab === 'plan' ? `<div class="list-head"><h2>今天，不赶路 <span class="small muted">${rows.length} 站</span></h2><button class="small" data-action="tab" data-id="places">＋ 添加地点</button></div>${state.route_source !== 'fixture' ? `<p id="route-status" class="route-status small" role="status"><span id="route-message">${esc(routeStatus || '正在核对交通…')}</span> <button data-action="routes-retry">刷新交通</button></p>` : ''}<div class="timeline">${rows.length ? rows.map(card).join('') : '<div class="empty"><h3>从一个想去的地方开始</h3><p>搜索收藏地点，再排进今天。</p><button class="primary" data-action="tab" data-id="places">添加第一站</button></div>'}</div><div class="plan-bottom"><span>◷ ${rows.length ? time(rows[0].start) + ' — ' + time(rows.at(-1).end) : '暂无排程'} · ${state.route_source === 'fixture' ? '模拟时间' : '预计时间'}</span><span>行程修改 v${state.version}</span></div>` : tab === 'places' ? shelf() : budgetHTML()}</section><div class="map-column"><section class="map" aria-label="互动地图"><div id="map-host"><div class="map-loading"><span>⌖</span><p>正在连接地图</p></div></div><div class="map-caption"><span id="map-status">${mapState().message}</span><button data-action="map-retry" aria-label="重试连接地图">↻</button></div><div class="map-controls"><button data-action="zoom" data-id="in" aria-label="放大地图">＋</button><button data-action="zoom" data-id="out" aria-label="缩小地图">−</button><button data-action="zoom" data-id="reset" aria-label="显示全部地点">⌖</button></div>${p ? `<div class="map-card"><div class="tile">${p.emoji}</div><div><strong>${p.name}</strong><p>${p.area}</p><p>${time(current.start)} — ${time(current.end)} · ${current.duration} 分钟</p></div><button data-action="detail" data-id="${current.id}" aria-label="地图地点详情">↗</button></div>` : ''}<div class="map-legend">${state.route_source === 'fixture' ? '┄ 游览顺序示意线 · 非真实交通线路' : '实线：高德路线 · 虚线：仅示意未核验路段'}</div></section><section class="assistant" id="assistant"><div class="assistant-heading"><h2>✧ 给行程留一点余地</h2><span class="badge">规则演示 · AI 未接入</span></div><p>计划赶不上变化，也没关系。先看看影响，再决定怎么走。</p><div class="suggestions"><button data-action="extend" data-id="${selected || ''}" ${readonly ? 'disabled' : ''}>◷ 这里多待 45 分钟</button><button data-action="rain" ${readonly ? 'disabled' : ''}>☂ 下雨了，想去室内</button><button data-action="failure">模拟接口不可用</button></div><form class="prompt" id="prompt-form"><input name="prompt" aria-label="调整需求" placeholder="试试：这里多停留 30 分钟" ${readonly ? 'disabled' : ''}><button class="primary" type="submit" aria-label="生成调整建议" ${readonly ? 'disabled' : ''}>↑</button></form></section><div class="footnote">有些体验值得多留一会儿。所有修改先预览，由你确认。<br>${state.route_source === 'fixture' ? '真实地图与地点位置 · 演示交通和费用为模拟数据。' : '地点与交通来自高德 · 到达时间为估算；开放时间和缺失费用仍需核验。'}</div></div></div></main><nav class="mobile-nav" aria-label="手机导航"><button data-action="mobile" data-id="plan" class="${!mapFocus && tab === 'plan' ? 'active' : ''}"><span>▤</span>行程</button><button data-action="mobile" data-id="map" class="${mapFocus ? 'active' : ''}"><span>⌖</span>地图</button><button data-action="mobile" data-id="places" class="${tab === 'places' && !mapFocus ? 'active' : ''}"><span>☆</span>地点</button><button data-action="mobile" data-id="cost" class="${tab === 'cost' && !mapFocus ? 'active' : ''}"><span>◉</span>费用</button><button data-action="more"><span>•••</span>更多</button></nav>${!navigator.onLine ? '<div class="offline-banner">当前离线 · 行程来自本机保存，地图和交通未更新</div>' : ''}`; attachMap(document.getElementById('map-host'), { rows, places: Object.keys(state.place_refs).map(id => rawPlace(id, state)), selected, day, city: state.city, tripId: state.id, routeSource: state.route_source }, id => { selected = id; tab = 'plan'; if (sheet === 'collapsed')
    sheet = 'half'; render(); document.querySelector(`[data-card="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); if (!checkingChange) void refreshRoutes(); }
function detail(id) { const a = state.activities.find(a => a.id === id); if (a)
    showPlace(a.place, a); }
async function showPlace(id, activity = null) {
    const p = rawPlace(id, state) || livePlace(id), ref = state.place_refs[id];
    const providerId = ref?.providerId || p?.provider_id;
    if (!p) {
        toast('请重新搜索并选择地点');
        return;
    }
    const renderDetails = record => { const source = record?.source; modal(p.name, `<p>${esc(state.city)} · ${esc(record?.address || p.area || '地址待核验')}</p><div class="notice">${ref?.provider === 'fixture' || !providerId ? '自建模拟活动。' : '来源：高德地图。地点资料与用户安排分开管理。'} ${activity ? '停留时长由用户安排，费用和交通另行核验。' : ''}</div><div class="cost-row"><span>评分</span><strong>${record?.rating ?? '缺失'}</strong></div><div class="cost-row"><span>开放时间（来源文本，未转成排程约束）</span><strong>${esc(record?.opening_hours || '缺失，需人工核验')}</strong></div><div class="cost-row"><span>门票／指定日期房价</span><strong>未提供</strong></div>${record?.photos?.length ? `<div class="place-photos">${record.photos.map(photo => `<img src="${esc(photo.url)}" alt="${esc(photo.title || p.name)}" loading="lazy" referrerpolicy="no-referrer">`).join('')}</div>` : '<p class="small muted">照片缺失或尚未查询。</p>'}<p class="small muted">${source ? '查询时间：' + esc(new Date(source.fetched_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })) + '<br>来源：高德地图 · POI v3' : '地点详情尚未更新'}<br>坐标系：GCJ-02。没有取得的字段保持未知。</p>`, `<button data-action="close" class="secondary">返回</button>${activity && !activity.done && !activity.locked && !readonly ? `<button class="primary" data-action="edit" data-id="${activity.id}">编辑这一站</button>` : ''}`); };
    renderDetails(livePlace(id));
    if (providerId) {
        const title = p.name;
        try {
            const result = await fetchPlace(state.city, providerId);
            if ($('#modal').open && $('#modal h2')?.textContent === title)
                renderDetails(result.place);
        }
        catch (error) {
            toast(error.message);
        }
    }
}
function edit(id) { const a = state.activities.find(a => a.id === id); if (!a || a.done || a.locked || readonly)
    return; const arr = state.activities.filter(x => x.day === a.day); modal(`编辑 · ${place(a.place).name}`, `<form id="edit-form" data-id="${id}"><label class="field">停留时长（分钟）<input name="duration" type="number" min="15" max="1439" step="1" value="${a.duration}" required></label><div class="edit-row"><label class="field">安排在哪一天<select name="day">${dayNumbers(state).map(d => `<option value="${d}" ${a.day === d ? 'selected' : ''}>第 ${d} 天</option>`).join('')}</select></label><label class="field">当日位置<select name="position">${arr.map((x, i) => `<option value="${i}" ${x.id === id ? 'selected' : ''}>第 ${i + 1} 站</option>`).join('')}</select></label></div><p class="muted">保存后自动重算交通与时间；超过当天可用时段或赶不上预约时会提示。</p><label class="field">固定开始时间（可选）<input name="fixed_time" type="time"><span class="small muted">仅在你已确认预约等固定安排时填写；保存后锁定。</span></label><button type="button" class="danger" data-action="delete" data-id="${id}">移除这一站</button></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="edit-form">保存修改</button>`); }
async function showProposal(id, minutes = 45, strategy = 'shorten') {
    const base = state, seq = ++proposalSequence;
    const candidate = proposal(state, id, minutes, strategy);
    if (!candidate.error && navigator.onLine) {
        progressRoutes('正在检查候选方案交通…');
        await ensureRoutes(candidate.next, { onProgress: progressRoutes });
    }
    if (state !== base || seq !== proposalSequence || !checkCurrentVersion()) return;
    pending = candidate;
    if (!pending.error) {
        pending.errors = validate(pending.next, state);
        if (costs(pending.next).known > state.budget) pending.errors.push('已知费用超过预算，请先调整预算或费用条件');
    }
    if (pending.error) {
    toast(pending.error);
    return;
} const p = pending, a = state.activities.find(a => a.id === id), d = a.day, old = schedule(state, d), next = schedule(p.next, d), c1 = costs(state), c2 = costs(p.next); modal('多留一会儿，后面怎么安排？', `<p><strong>${place(a.place).name} 多停留 ${minutes} 分钟</strong>。${state.route_source === 'fixture' ? '下面是按合成交通时长计算的候选' : '下面已重新计算交通和后续时间'}；当前行程尚未改变。</p>${p.rest ? `<div class="strategy"><button class="${strategy === 'shorten' ? 'active' : ''}" data-action="strategy" data-id="shorten">A · 缩短后续休息</button><button class="${strategy === 'remove' ? 'active' : ''}" data-action="strategy" data-id="remove">B · 取消后续休息点</button></div>` : '<p class="small muted">后面没有可调整的休息点，按顺序延后其余安排。</p>'}${p.errors.length ? `<div class="notice"><strong>当前候选无法满足条件</strong><br>${p.errors.map(esc).join('<br>')}<br>可以减少额外停留，或返回手动调整条件。未修改任何预约。</div>` : `<div class="summary-grid"><div>预计结束<strong>${time(old.at(-1).end)} → ${time(next.at(-1).end)}</strong></div><div>已知费用 / 每人<strong>${c2.known - c1.known === 0 ? '不变' : `${c2.known - c1.known > 0 ? '+' : ''}¥${c2.known - c1.known}`}</strong></div></div>`}<div class="small muted">变更清单 · 基于 v${p.base_version}</div>${differences(state, p.next, d).map(({ a, b, kind }) => `<div class="diff-item"><span class="status">${kind}</span><div><strong>${place((b || a).place).name}</strong><p>${!b ? `<del>${time(a.start)} · ${a.duration} 分钟</del> → 从当天移除` : kind === '保留' ? `${time(a.start)} — ${time(a.end)}${a.locked ? ' · 固定预约受保护' : a.done ? ' · 已完成，不变' : ''}` : `<del>${time(a.start)} — ${time(a.end)} · ${a.duration} 分钟</del><br>→ ${time(b.start)} — ${time(b.end)} · ${b.duration} 分钟`}</p></div></div>`).join('')}<div class="notice">${next.some(a => a.uncertain) ? '部分交通尚未确定，请查看对应路段。' : '交通时间已估算。'} 实际开放时间及 ${c2.unknown} 项缺失费用仍需确认。${c2.known > state.budget ? '已知费用超过预算。' : ''}</div><button class="small secondary" data-action="conditions">调整额外停留时间</button>`, `<button class="secondary" data-action="keep">保留原计划</button><button class="primary" data-action="accept" ${p.errors.length ? 'disabled' : ''}>接受此方案</button>`, 'REVIEW CHANGES / 确认差异'); }
function performUndo() { if (!undo) {
    toast('暂无可撤回的修改');
    return;
} if (undo.expected !== state.version) {
    toast('行程已更新，不能覆盖后续修改');
    return;
} state = { ...undo.state, version: state.version + 1 }; undo = null; const saved = save(); close(); render(); if (saved)
    toast('已恢复上一步；这是单次撤回，行程修改号继续增加。'); }
function help() { modal('先走完一次小旅行', `<p>可以新建不同城市和天数的行程，在“候选地点”按城市搜索高德真实地点，查看详情后手动加入某天。</p><ol class="small"><li>新建会保留旧计划，可从“更多 → 我的本机行程”切换。</li><li>旧版成都计划会迁移，并保留原本的停留、锁定和修改号。</li><li>点起止时间可直接修改；交通条可去高德导航或切换方式。修改会先重查受影响交通，预约不自动移动。</li><li>“多停留”仍是规则演示，DeepSeek 尚未接入这个页面。</li></ol><div class="notice">行程保存在当前浏览器和网址。当前仅支持撤回上一次修改，修改号不是完整历史版本。分享是一份只读快照，后续修改不自动同步；D1 云端保存尚未接通。</div>`, `<button class="primary" data-action="close">开始体验</button>`); }
async function share() { const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(state)))); const url = location.origin + location.pathname + '#plan=' + encodeURIComponent(encoded); modal('分享一份只读快照', `<p>对方看到的是此刻的行程，复制后可独立编辑。后续修改不会同步。对方打开链接即可查看这份快照。</p><label class="field">快照链接<input readonly id="share-url" value="${esc(url)}"></label><p class="muted">快照包含行程内容，请只分享模拟数据；本功能不是服务端权限系统。</p>`, `<button class="secondary" data-action="export">下载 JSON</button><button class="primary" data-action="copy-link">复制链接</button>`); }
$('#app').addEventListener('input', e => { if (e.target.id === 'search')
    searchQuery = e.target.value; });
document.addEventListener('click', async (e) => { const el = e.target.closest('[data-action]'); if (!el)
    return; const { action, id } = el.dataset; if (readonly && ['edit-time', 'edit', 'delete', 'add', 'extend', 'new', 'reset', 'accept', 'budget', 'unlock', 'favorite', 'rain', 'move', 'confirm-unlock', 'travel-mode', 'route-choice'].includes(action)) {
    toast('这是只读快照，请先复制。');
    return;
} if (action === 'edit-time') editTime(id); if (action === 'locked-time') toast('这是已完成、锁定或只读的时间；请从查看锁定进入。'); if (action === 'close') { proposalSequence++; close(); } if (action === 'help')
    help(); if (action === 'select') {
    selected = id;
    render();
    if (e.target.closest('svg') && !mapFocus) {
        const card = document.querySelector(`[data-card="${id}"]`);
        card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
} if (action === 'day') {
    day = +id;
    render();
} if (action === 'tab') {
    tab = id;
    render();
} if (action === 'mobile') {
    sheet = 'half';
    mapFocus = id === 'map';
    if (!mapFocus)
        tab = id;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
} if (action === 'zoom')
    mapControl(id); if (action === 'map-retry')
    retryMap(); if (action === 'sheet') {
    sheet = id === 'collapsed' ? (sheet === 'collapsed' ? 'half' : 'collapsed') : (sheet === 'expanded' ? 'half' : 'expanded');
    render();
} if (action === 'move') {
    const n = clone(state), idx = n.activities.findIndex(a => a.id === id), a = n.activities[idx], same = n.activities.map((a, i) => a.day === day ? i : -1).filter(i => i >= 0), pos = same.indexOf(idx), to = same[pos + (el.dataset.direction === 'up' ? -1 : 1)];
    if (to === undefined) {
        toast('已经是当天的第一站或最后一站');
        return;
    }
    if (a.done || a.locked || n.activities[to].done) {
        toast('已完成事项与锁定项不能移动');
        return;
    }
    [n.activities[idx], n.activities[to]] = [n.activities[to], n.activities[idx]];
    if (await commit(n))
        toast('顺序已更新，新增交通可能待核验。');
} if (action === 'routes-retry') {
    clearRouteCache(); routeRevision = ''; await refreshRoutes(true);
} if (action === 'travel-mode' || action === 'route-choice') {
    const next = clone(state), a = next.activities.find(x => x.id === id);
    if (!a || a.done || readonly) return;
    if (action === 'travel-mode') { a.travel_mode = el.dataset.mode; a.route_choice = 0; }
    else a.route_choice = Number(el.dataset.choice);
    await commit(next);
} if (action === 'detail')
    detail(id); if (action === 'edit')
    edit(id); if (action === 'extend')
    showProposal(id); if (action === 'strategy')
    showProposal(pending.target, pending.minutes, id); if (action === 'keep') {
    pending = null;
    proposalSequence++;
    close();
    toast('已保留原计划，没有应用任何修改。');
} if (action === 'conditions') {
    const p = pending;
    modal('调整停留条件', `<form id="conditions-form" data-id="${p.target}"><label class="field">额外停留（分钟）<input name="minutes" type="number" min="5" max="1439" step="1" value="${p.minutes}" required></label><p>固定预约和已完成事项继续保留。候选无解时不会自动放松限制。</p></form>`, `<button class="secondary" data-action="close">返回行程</button><button class="primary" form="conditions-form" type="submit">重新检查</button>`);
} if (action === 'accept') {
    try {
        if (!checkCurrentVersion())
            return;
        const p = pending;
        if (!p)
            return;
        if (p.base_version !== state.version) throw Error('方案已过期，请重新生成。');
        if (await commit(p.next)) {
            pending = null;
            close();
            toast('方案已应用，地图与时间线已同步。可在更多中撤回。');
        }
    }
    catch (err) {
        toast(err.message);
    }
} if (action === 'undo') {
    if (checkCurrentVersion())
        performUndo();
} if (action === 'delete') {
    const next = clone(state);
    next.activities = next.activities.filter(a => a.id !== id);
    if (await commit(next)) {
        close();
        toast('已移除；可撤回。');
    }
} if (action === 'unlock') {
    const a = state.activities.find(a => a.id === id);
    modal('这项安排已锁定', `<p><strong>${place(a.place).name}</strong><br>${esc(a.reason)}</p><p>建议不能修改此项。若你主动解除锁定，之后编辑会重新计算时间；这不会更改或取消任何外部预约。</p>`, `<button class="secondary" data-action="close">继续保留</button><button class="primary" data-action="confirm-unlock" data-id="${id}">我确认解除锁定</button>`);
} if (action === 'confirm-unlock' && !readonly) {
    const next = clone(state), a = next.activities.find(a => a.id === id);
    a.locked = false;
    a.reason = '用户主动解锁';
    if (await commit(next, false)) {
        close();
        edit(id);
    }
} if (action === 'place-info') {
    showPlace(id);
    return;
} if (action === 'favorite') {
    if (readonly)
        return;
    if (!ensurePlaceReference(id))
        return;
    const next = clone(state);
    next.favorites = next.favorites.includes(id) ? next.favorites.filter(x => x !== id) : [...next.favorites, id];
    await commit(next);
} if (action === 'add') {
    if (!ensurePlaceReference(id))
        return;
    modal('排入行程', `<p>${place(id).name}</p><form id="add-form" data-id="${id}"><label class="field">停留时间（分钟）<input type="number" name="duration" min="15" max="1439" step="1" value="${place(id).duration}" required></label><label class="field">选择日期<select name="day">${dayNumbers(state).map(d => `<option value="${d}" ${day === d ? 'selected' : ''}>第 ${d} 天</option>`).join('')}</select></label><p>默认加入当天末尾，保留末尾固定事项的位置；没有路线的组合保留待核验标记。</p></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" form="add-form" type="submit">确认排入</button>`);
} if (action === 'budget') {
    modal('每人预算', `<form id="budget-form"><label class="field">预算上限（元 / 人）<input name="budget" type="number" min="0" max="100000" value="${state.budget}" required></label><p>当前口径：每人、${state.days.length}天，已付与预计分开，不含往返大交通。未知费用仍待核验。</p></form>`, `<button class="primary" form="budget-form" type="submit">保存预算</button>`);
} if (action === 'rain') {
    modal('下雨了，想去室内', `<p>已将这次操作理解为<strong>用户报告下雨，并希望室内活动</strong>，不是自动天气预报。</p><div class="notice">天气接口、室内候选的开放时间与交通未接入，当前资料不足，暂不生成“可行”的替换方案。原计划保持不变。</div><p>你可以在所选城市搜索室内候选；加入后仍需核验交通与开放时间。</p>`, `<button class="secondary" data-action="close">保留原计划</button><button class="primary" data-action="rain-places">查看室内候选</button>`);
} if (action === 'rain-places') {
    close();
    tab = 'places';
    searchQuery = '室内';
    render();
    $('#search').value = '室内';
} if (action === 'failure') {
    modal('暂时无法取得新数据', `<div class="notice">接口不可用（模拟错误）</div><p>现有行程仍可查看、手动编辑。没有更新交通，也没有清空你的计划。</p><p class="muted">当前资料：自建合成数据 · 2026-10-30。此处只模拟失败与恢复交互。</p>`, `<button class="secondary" data-action="close">继续手动编辑</button><button class="primary" data-action="retry">重试模拟接口</button>`);
} if (action === 'retry') {
    close();
    toast('模拟接口已恢复；仍使用原合成数据，未查询真实交通。');
} if (action === 'share')
    share(); if (action === 'copy-link') {
    try {
        await navigator.clipboard.writeText($('#share-url').value);
        toast('只读快照链接已复制');
    }
    catch {
        $('#share-url').select();
        toast('请手动复制已选中的链接');
    }
} if (action === 'copy') {
    readonly = false;
    history.replaceState(null, '', location.pathname);
    state = { ...clone(state), id: crypto.randomUUID(), version: 1 };
    lastSavedVersion = null;
    undo = null;
    save();
    render();
    toast('已复制为此浏览器的独立计划');
} if (action === 'export') {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.href = url;
    a.download = '慢行-行程备份.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
} if (action === 'more') {
    modal('行程工具', `<p>v${state.version} · ${readonly ? '只读快照' : '保存在当前设备'}</p><div class="suggestions"><button data-action="install">添加到主屏幕</button><button data-action="adjust" ${readonly ? 'disabled' : ''}>调整需求</button><button data-action="rain" ${readonly ? 'disabled' : ''}>下雨了，想去室内</button><button data-action="failure">模拟接口不可用</button><button data-action="undo" ${!undo || readonly ? 'disabled' : ''}>↶ 撤回上次修改</button><button data-action="share">分享快照</button><button data-action="export">导出 JSON</button><button data-action="new" ${readonly ? 'disabled' : ''}>新建行程（保留旧计划）</button><button data-action="trips" ${readonly ? 'disabled' : ''}>我的本机行程</button><button data-action="reset" ${readonly ? 'disabled' : ''}>恢复演示样例</button><button data-action="help">使用与数据说明</button></div>`);
} if (action === 'install')
    installApp(); if (action === 'adjust') {
    modal('调整一下今天的行程', `<p>当前选中：${esc(place(state.activities.find(a => a.id === selected)?.place)?.name || '暂无活动')}</p><form class="prompt" id="prompt-form"><input name="prompt" aria-label="调整需求" placeholder="这里多停留 30 分钟"><button class="primary" type="submit">查看建议</button></form><p class="muted">规则演示：识别额外停留分钟数；天气变化可返回候选地点手动调整。</p>`);
} if (action === 'new') {
    newTripForm();
} if (action === 'reset') {
    modal('打开一份新的成都演示样例？', '<p>会保留当前计划，另存一份演示样例。</p>', '<button class="primary" data-action="confirm-reset">打开演示样例</button>');
} if (action === 'confirm-reset' && !readonly) {
    openNewTrip(initial());
} if (action === 'trips') {
    tripList();
} if (action === 'open-trip') {
    switchTrip(id);
} });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('g.marker')) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
} });
document.addEventListener('input', e => { if (e.target.matches('#time-form [name="start_time"]')) document.querySelector('#time-form [name="start_mode"]').value = 'manual'; });
document.addEventListener('submit', async e => { e.preventDefault(); if (readonly)
    return; const f = e.target, form = new FormData(f); if (f.id === 'new-trip-form') {
    submitNewTrip(form);
    return;
} if (f.id === 'search-form') {
    runSearch(String(form.get('query') || ''));
    return;
} if (f.id === 'time-form') {
    const minute = value => { if (!/^\d{2}:\d{2}$/.test(value)) return NaN; const [h, m] = value.split(':').map(Number); return h * 60 + m; };
    const start = minute(String(form.get('start_time'))), end = minute(String(form.get('end_time')));
    if (!Number.isInteger(start) || !Number.isInteger(end) || end - start < 15) { toast('结束须晚于开始，停留至少 15 分钟；本轮仅支持同一天。'); return; }
    const next = clone(state), a = next.activities.find(a => a.id === f.dataset.id);
    a.duration = end - start;
    if (form.get('start_mode') === 'manual') a.planned_start = start;
    else delete a.planned_start;
    if (await commit(next)) { close(); toast('时间已保存，后续安排已重算。'); }
    return;
} if (f.id === 'edit-form') {
    const next = clone(state), a = next.activities.find(a => a.id === f.dataset.id);
    a.duration = +form.get('duration');
    const fixedTime = form.get('fixed_time');
    if (fixedTime) { const [h, m] = String(fixedTime).split(':').map(Number); a.locked = true; a.fixed = h * 60 + m; a.reason = '用户确认的固定开始时间'; }
    a.day = +form.get('day');
    next.activities = next.activities.filter(x => x.id !== a.id);
    const indices = next.activities.map((x, i) => x.day === a.day ? i : -1).filter(i => i >= 0), pos = +form.get('position');
    next.activities.splice(indices[pos] ?? ((indices.at(-1) ?? next.activities.length - 1) + 1), 0, a);
    if (await commit(next)) {
        close();
        toast('修改已保存，地图、时间和费用已同步。');
    }
} if (f.id === 'conditions-form')
    showProposal(f.dataset.id, +form.get('minutes')); if (f.id === 'add-form') {
    const next = clone(state), d = +form.get('day'), a = { id: crypto.randomUUID(), place: f.dataset.id, day: d, duration: +form.get('duration') };
    const last = next.activities.findLastIndex(a => a.day === d);
    next.activities.splice(last < 0 ? next.activities.length : next.activities[last].locked ? last : last + 1, 0, a);
    if (await commit(next)) {
        selected = a.id;
        day = d;
        tab = 'plan';
        sheet = 'half';
        close();
        render();
        toast('已添加，交通与后续时间已自动重算。');
    }
} if (f.id === 'budget-form') {
    const next = clone(state);
    next.budget = +form.get('budget');
    if (await commit(next)) {
        close();
        toast('预算已更新。');
    }
} if (f.id === 'prompt-form') {
    const s = String(form.get('prompt')).trim();
    if (/雨|室内/.test(s)) {
        document.querySelector('[data-action="rain"]').click();
        return;
    }
    const m = s.match(/(?:多|停留|待).*?(\d+)\s*分/);
    if (m && +m[1] >= 5 && +m[1] <= 1439)
        showProposal(selected, +m[1]);
    else
        toast('规则演示仅识别“多停留 N 分钟”（5–1439，须在当天可用时间内）或“下雨想去室内”，未调用 AI。');
} });
window.addEventListener('storage', e => { if (e.key !== KEY || readonly || !e.newValue)
    return; try {
    const latest = readSavedTrip(localStorage, state.id);
    if (latest && latest.version !== lastSavedVersion) {
        state = latest;
        lastSavedVersion = latest.version;
        undo = readSavedUndo(localStorage, state.id);
        pending = null;
        render();
        toast('检测到另一标签页修改；旧建议需重新生成。');
    }
}
catch { } });
render();
hydratePlaces();
requestAnimationFrame(() => document.querySelector(`[data-card="${selected}"]`)?.scrollIntoView({ block: "nearest" }));
function installApp() { if (installEvent) {
    installEvent.prompt();
    installEvent.userChoice.finally(() => { installEvent = null; close(); });
    return;
} const ios = /iPhone|iPad|iPod/.test(navigator.userAgent); modal('把慢行放到主屏幕', `<p>${ios ? '在 Safari 中打开此链接，点分享按钮，再选择“添加到主屏幕”。' : '打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。若没有此项，可换用 Chrome 或系统浏览器。'}</p><p>安装后可从桌面图标进入；行程保存在此设备。离线仅查看已保存的行程，地图与外部数据需要网络。</p>`, `<button class="primary" data-action="close">知道了</button>`); }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
window.addEventListener('online', () => { routeRevision = ''; render(); });
window.addEventListener('offline', render);
let gestureStart = null;
document.addEventListener('pointerdown', e => { if (e.target.closest('.grab-area'))
    gestureStart = e.clientY; });
document.addEventListener('pointerup', e => { if (gestureStart === null)
    return; const dy = e.clientY - gestureStart; gestureStart = null; if (Math.abs(dy) > 35) {
    sheet = dy < 0 ? 'expanded' : 'collapsed';
    render();
} });
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(reg => { setTimeout(() => { const urls = [location.origin + '/', ...performance.getEntriesByType('resource').map(r => r.name)]; reg.active?.postMessage({ type: 'CACHE_APP', urls }); }, 1500); }).catch(() => { });
}
function newTripForm() {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
    modal('新建一份行程', `<p>旧计划会保留在“我的本机行程”中。当前只保存在这台设备，不会自动同步。</p><form id="new-trip-form"><label class="field">城市<input name="city" value="杭州" maxlength="30" required></label><div class="edit-row"><label class="field">开始日期<input type="date" name="startDate" value="${today}" required></label><label class="field">结束日期<input type="date" name="endDate" value="${today}" required></label></div><label class="field">同行人数<input type="number" name="party" value="2" min="1" max="20" required></label><div class="edit-row"><label class="field">通常每天开始<input type="time" name="dayStart" value="09:00" required></label><label class="field">通常每天结束<input type="time" name="dayEnd" value="18:00" required></label></div><div class="edit-row"><label class="field">首日可开始时间<input type="time" name="firstDayStart" value="09:00" required></label><label class="field">末日最晚结束<input type="time" name="lastDayEnd" value="18:00" required></label></div><p class="small muted">可设置首日午后到达、末日上午离开；本轮支持 1–14 天。</p></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="new-trip-form">创建并保留旧计划</button>`);
}
function submitNewTrip(form) {
    const minute = value => { const [h, m] = String(value).split(':').map(Number); return h * 60 + m; };
    try {
        const next = createTrip({ city: String(form.get('city') || ''), startDate: String(form.get('startDate')), endDate: String(form.get('endDate')), party: Number(form.get('party')), dayStart: minute(form.get('dayStart')), dayEnd: minute(form.get('dayEnd')), firstDayStart: minute(form.get('firstDayStart')), lastDayEnd: minute(form.get('lastDayEnd')) });
        openNewTrip(next);
    }
    catch (error) {
        toast(error.message);
    }
}
function openNewTrip(next) {
    if (readonly)
        return;
    try {
        writeSavedTrip(localStorage, next, null, null);
    }
    catch (error) {
        toast('创建未保存：' + error.message);
        return;
    }
    state = next;
    lastSavedVersion = next.version;
    undo = null;
    pending = null;
    day = 1;
    selected = next.activities[0]?.id;
    tab = 'plan';
    mapFocus = false;
    sheet = 'half';
    searchResults = [];
    searchQuery = '';
    searchMessage = '';
    storageOK = true;
    close();
    render();
    hydratePlaces();
    toast('已创建独立行程，旧计划仍在“更多 → 我的本机行程”。');
}
function tripList() {
    try {
        const trips = listSavedTrips(localStorage);
        modal('我的本机行程', `<p>仅保存在当前浏览器和网址中。每份行程有独立编号与修改计数；目前仍是单次撤回。</p>${trips.map(t => `<div class="shelf-item"><div class="info"><strong>${esc(t.title)}</strong><p>${esc(t.city)} · ${t.days.length} 天 · ${t.activities.length} 个活动 · 修改 v${t.version}</p></div><button class="secondary" data-action="open-trip" data-id="${t.id}">${t.id === state.id ? '当前行程' : '打开'}</button></div>`).join('')}`);
    }
    catch (error) {
        toast(error.message);
    }
}
function switchTrip(id) {
    if (readonly)
        return;
    try {
        const next = readSavedTrip(localStorage, id);
        if (!next)
            throw Error('未找到这份本机行程');
        const previous = readSavedUndo(localStorage, id);
        writeSavedTrip(localStorage, next, previous, next.version);
        state = next;
        lastSavedVersion = next.version;
        undo = previous?.expected === next.version ? previous : null;
        pending = null;
        day = 1;
        selected = next.activities[0]?.id;
        searchResults = [];
        searchQuery = '';
        searchMessage = '';
        tab = 'plan';
        mapFocus = false;
        sheet = 'half';
        close();
        render();
        hydratePlaces();
    }
    catch (error) {
        toast(error.message);
    }
}
function ensurePlaceReference(id) {
    if (readonly)
        return false;
    if (Object.hasOwn(state.place_refs, id))
        return true;
    const candidate = livePlace(id);
    if (!candidate || !candidate.city_match || candidate.city.replace(/市$/, '') !== state.city.replace(/市$/, '')) {
        toast('请先在所选城市搜索并确认地点');
        return false;
    }
    state.place_refs[id] = placeReference(candidate, state.city);
    return true;
}
async function runSearch(query) {
    if (!query.trim()) {
        toast('请输入地点关键词');
        return;
    }
    searchAbort?.abort();
    searchAbort = new AbortController();
    const sequence = ++searchSequence, tripId = state.id;
    searchQuery = query;
    searchMessage = '正在查询高德…';
    searchResults = [];
    render();
    try {
        const result = await searchPlaces(state.city, query, searchAbort.signal);
        if (sequence !== searchSequence || state.id !== tripId)
            return;
        searchResults = result.candidates;
        searchMessage = result.candidates.length ? `找到 ${result.candidates.length} 个候选。请核对城市和地址，再手动选择；尚未加入行程。` : '没有匹配的有效地点，请换关键词或核对城市。';
    }
    catch (error) {
        if (error.name === 'AbortError')
            return;
        if (sequence !== searchSequence || state.id !== tripId)
            return;
        searchMessage = error.message;
    }
    finally {
        if (sequence === searchSequence && state.id === tripId) {
            render();
        }
    }
}
async function hydratePlaces() {
    if (state.route_source !== 'fixture') { await refreshRoutes(); return; }
    if (!navigator.onLine)
        return;
    const tripId = state.id, refs = Object.values(state.place_refs).filter(p => p.id.startsWith('amap-') && p.providerId && !livePlace(p.id)).slice(0, 10);
    let changed = false, failed = false;
    for (const p of refs) {
        if (state.id !== tripId)
            return;
        try {
            await fetchPlace(p.city, p.providerId);
            changed = true;
        }
        catch {
            failed = true;
        }
    }
    if (state.id !== tripId)
        return;
    if (changed)
        render();
    if (failed)
        toast('部分地点详情未能更新；保存的地点引用仍在，交通和开放时间待核验。');
}
