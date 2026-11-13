import { attachMap, mapControl, retryMap } from './map.js';
import { clone, place as rawPlace, time, initial, schedule, validate, costs, proposal, applyProposal, differences, isTrip, createTrip, migrateTrip, placeReference, dayNumbers } from './core.js';
import { openLibrary, readSavedTrip, readSavedUndo, writeSavedTrip, listSavedTrips, LIBRARY_KEY } from './trip-store.js';
import { searchPlaces, fetchPlace, livePlace } from './places-client.js';
import { ensureRoutes } from './routing.js';
import { clearRouteCache } from './route-cache.js';
import { shellHTML, icon, button, routeHint, placeExpenseRows, placeIdentity, placePhoto } from './mobile-ui.js';
import { newId } from './id.js';
import { createExpense, expenseCategories, expenseNoteLimit, expensePersonLabel, placeExpenses } from './expenses.js';
import { samplePlaces } from './fixtures.js';
import { placeContentHTML, mountPlaceAssistant } from './place-details.js';
let routeStatus = '', routeRevision = '', routeController = null, checkingChange = false, proposalSequence = 0;
let lastSavedVersion = null, searchResults = [], searchQuery = '', submittedQuery = '', searchStatus = 'idle';
let searchMessage = '', searchAbort = null, searchSequence = 0, addedPlaceIds = [];
const KEY = LIBRARY_KEY;
let placesFilter = 'all', sampleMode = false;
const checkedPlaces = new Set(), scrollPositions = new Map();
let renderedView = '', renderedTrip = '', renderedDay = 1;
let expandedStop = null, moreReturn = null;
let mapStopToReveal = null;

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
function openTripView() {
    tab = 'plan';
    day = state.activities.length ? Math.min(...state.activities.map(a => a.day)) : state.days[0].day;
    selected = state.activities.find(a => a.day === day && !a.done)?.id;
    expandedStop = null;
    mapStopToReveal = null;
    mapFocus = state.activities.length > 0;
    sheet = 'half';
}
openTripView();
function placeForView(id) { return rawPlace(id, state) || (sampleMode && samplePlaces(state.city).find(p => p.id === id)) || livePlace(id) || null; }
function place(id) { const p = placeForView(id); return p ? { ...p, name: esc(p.name), kind: esc(p.kind), area: esc(p.area || p.city || ''), emoji: esc(p.emoji || '点') } : null; }
function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('visible');
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => el.classList.remove('visible'), 3600);
    if ($('#modal').open) {
        const feedback = $('#modal .form-feedback');
        if (feedback) feedback.textContent = message;
    }
}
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
function progressRoutes(message) {
    routeStatus = message;
    const el = $('#route-message'), hint = $('#route-hint');
    if (el) el.textContent = message;
    if (hint) hint.textContent = routeHint(message);
}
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
function modal(title, body, footer = '') {
    const d = $('#modal');
    if (d.dataset.panel === 'more') {
        moreReturn = moreMenuPosition();
        delete d.dataset.panel;
    }
    d.setAttribute('aria-labelledby', 'dialog-title');
    d.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${button('close', '关闭弹窗', icon('close'), 'icon-btn')}</div><div class="dialog-body">${body}<p class="form-feedback" role="alert"></p></div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
    if (!d.open) d.showModal();
    document.body.classList.add('modal-open');
}
function close({ dismiss = false } = {}) {
    const d = $('#modal');
    if (!d.open) return;
    if (!dismiss && reopenExpensePlace(d.querySelector('#expense-form'))) return;
    const previous = moreReturn;
    moreReturn = null;
    if (!dismiss && previous) { showMore(previous); return; }
    delete d.dataset.panel;
    d.close();
    document.body.classList.remove('modal-open');
}
function reopenExpensePlace(form, savedDate = '') {
    const id = form?.dataset.place;
    if (!id || form.dataset.trip !== state.id || !placeForView(id)) return false;
    const activity = state.activities.find(a => a.id === form.dataset.activity);
    void showPlace(id, activity, true, savedDate);
    return true;
}
function expenseForm(placeId, activityId) {
    if (readonly) return;
    const p = placeId ? placeForView(placeId) : null;
    if (placeId && !p) { toast('未找到这个地点，请重新打开详情。'); return; }
    const activityDay = state.activities.find(a => a.id === activityId)?.day ?? day;
    const dateOptions = state.days.map(d => `<option value="${d.date}" ${d.day === activityDay ? 'selected' : ''}>${d.date}</option>`).join('');
    const categories = expenseCategories.map(c => `<option>${c}</option>`).join('');
    const participants = Array.from({ length: state.party }, (_, i) =>
        `<label><input type="checkbox" name="participant" value="${i}">${expensePersonLabel(i)}</label>`).join('');
    modal('记一笔', `<form id="expense-form" data-trip="${state.id}" data-version="${state.version}" data-place="${esc(placeId)}" data-activity="${esc(activityId)}">
      ${p ? `<div class="expense-context">${icon('map')}<div><span>关联地点</span><strong>${esc(p.name)}</strong></div></div>` : '<label class="field">费用名称<input name="name" maxlength="100" placeholder="例如：午餐" required></label>'}
      <label class="field">本笔实付金额（元）<input name="amount" type="number" inputmode="decimal" min="0.01" max="100000" step="0.01" placeholder="0.00" required></label>
      <div class="edit-row"><label class="field">类别<select name="category" required><option value="">请选择</option>${categories}</select></label><label class="field">日期<select name="date">${dateOptions}</select></label></div>
      <label class="field">分账<select name="splitMode"><option value="self">仅我自己</option>${state.party > 1 ? '<option value="selected">选择分摊人</option><option value="all">全体同行人（含我）</option>' : ''}</select></label>
      <fieldset class="expense-participants" id="expense-participants" hidden disabled><legend>谁一起分摊？</legend><div>${participants}</div></fieldset>
      <label class="field">备注（选填）<textarea name="note" maxlength="${expenseNoteLimit}" rows="2" placeholder="例如：午餐加了一份小吃"></textarea></label>
      <p class="source-note">多人分摊时均分本笔总额，可在「费用」里查看明细。</p></form>`,
      '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="expense-form">保存记录</button>');
}
function saveExpense(element, form) {
    if (readonly || !checkCurrentVersion()) return;
    if (checkingChange) { toast('正在核对上一项修改，请稍候。'); return; }
    if (element.dataset.trip !== state.id || Number(element.dataset.version) !== state.version) {
        toast('行程已更新，请重新打开记账表单。');
        return;
    }
    try {
        const placeId = element.dataset.place || null;
        const p = placeId ? placeForView(placeId) : null;
        if (placeId && !p) throw Error('未找到这个地点，请重新打开详情。');
        const record = createExpense(state, {
            placeId, name: p?.name ?? form.get('name'), amount: form.get('amount'), date: form.get('date'), category: form.get('category'),
            splitMode: form.get('splitMode'), participants: form.getAll('participant').map(Number), note: form.get('note'),
        });
        const next = { ...state, version: state.version + 1, expenses: [...(state.expenses || []), record] };
        const nextUndo = { state: clone(state), expected: next.version };
        writeSavedTrip(localStorage, next, nextUndo, lastSavedVersion);
        state = next;
        undo = nextUndo;
        lastSavedVersion = next.version;
        storageOK = true;
        pending = null;
        proposalSequence++;
        render({ refresh: false });
        if (reopenExpensePlace(element, record.date)) return;
        close({ dismiss: true });
        toast('已保存这笔支出，可在费用页查看。');
    } catch (error) {
        toast(error.message === 'VERSION_CONFLICT' ? '行程已更新，请重新打开记账表单。' : error.message);
    }
}
function editTime(id) {
    const a = schedule(state, day).find(a => a.id === id);
    if (!a || a.done || a.locked || readonly) return;
    const known = a.start !== null;
    modal('调整时间', `<p class="time-place">${place(a.place).name}</p><form id="time-form" data-id="${id}"><div class="time-fields"><label class="field">开始时间<input type="time" name="start_time" value="${known ? time(a.start) : ''}" required></label><span>—</span><label class="field">结束时间<input type="time" name="end_time" value="${known && a.end < 1440 ? time(a.end) : ''}" required></label></div><input type="hidden" name="start_mode" value="${a.planned_start !== undefined || !known ? 'manual' : 'auto'}"><div class="time-summary"><span id="stay-duration">停留 ${a.duration} 分钟</span><button class="text-btn" type="button" data-action="time-auto" data-id="${id}">跟随上一站</button></div><p class="source-note">保存后，后续安排会随之调整。</p>${a.uncertain ? `<p class="notice">${esc(a.uncertainty_reason)}，到达时间暂未确定。</p>` : ''}</form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" form="time-form" type="submit">保存</button>`);
}
function viewContext() {
    const added = addedPlaceIds.map(id => state.activities.find(a => a.id === id)).filter(Boolean);
    const firstAdded = added[0];
    const addedPlace = firstAdded && { id: firstAdded.id, day: firstAdded.day,
        name: added.length === 1 ? placeForView(firstAdded.place)?.name || '地点' : '已选的 ' + added.length + ' 个地点' };
    return { state, rows: schedule(state, day), day, selected, expandedStop, tab, mapFocus, sheet, undo, readonly, storageOK, routeStatus,
        searchQuery, searchStatus, searchMessage, searchResults, addedPlace, placesFilter, sampleMode, samplePlaces: sampleMode ? samplePlaces(state.city) : [], checked: checkedPlaces, online: navigator.onLine,
        mobile: /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1,
        place: placeForView };
}
const scrollKey = (trip, view, date, slot) => [trip, view, view === 'map' || view === 'plan' ? date : '', slot].join(':');
function render({ refresh = true } = {}) {
    const nextView = mapFocus ? 'map' : tab;
    const focusId = document.activeElement?.id, cursor = focusId === 'search' ? document.activeElement.selectionStart : null;
    document.querySelectorAll('[data-scroll]').forEach(el => {
        if (el.getClientRects().length) scrollPositions.set(scrollKey(renderedTrip, renderedView, renderedDay, el.dataset.scroll), el.scrollTop);
    });
    document.getElementById('amap-canvas')?.remove();
    if (!state.days.some(d => d.day === day)) day = state.days[0].day;
    const rows = schedule(state, day);
    if (!rows.some(a => a.id === selected)) selected = rows.find(a => !a.done)?.id || rows[0]?.id;
    if (!rows.some(a => a.id === expandedStop)) expandedStop = null;
    if (mapStopToReveal !== selected) mapStopToReveal = null;
    $('#app').innerHTML = shellHTML(viewContext());
    document.querySelectorAll('[data-scroll]').forEach(el => { el.scrollTop = scrollPositions.get(scrollKey(state.id, nextView, day, el.dataset.scroll)) || 0; });
    const mapCard = mapStopToReveal && $('.map-sheet .timeline .stop.selected');
    if (mapCard) {
        const block = mapCard.offsetHeight > mapCard.parentElement.clientHeight ? 'start' : 'nearest';
        mapCard.scrollIntoView({ block });
        mapStopToReveal = null;
    }
    const activeDate = $('[data-action="day"].active');
    if (activeDate) {
        const dateBar = activeDate.parentElement;
        const overflow = activeDate.getBoundingClientRect().right - dateBar.getBoundingClientRect().right;
        if (overflow > 0) dateBar.scrollLeft += overflow + 5;
    }
    if (renderedView === nextView && focusId === 'search' && $('#search')) {
        $('#search').focus({ preventScroll: true });
        if (cursor !== null) $('#search').setSelectionRange(cursor, cursor);
    }
    renderedView = nextView; renderedTrip = state.id; renderedDay = day;
    const mapPanel = $('.map-sheet');
    const panelHeight = mapPanel?.getBoundingClientRect().height || 0;
    if (sheet === 'half' && mapPanel) mapPanel.parentElement.style.setProperty('--sheet-size', panelHeight + 'px');
    void attachMap(document.getElementById('map-host'), { rows, places: Object.keys(state.place_refs).map(id => rawPlace(id, state)), selected, day,
        // AMap's avoid order is top, bottom, left, right.
        city: state.city, tripId: state.id, routeSource: state.route_source, padding: [80, panelHeight + 65, 35, 35] }, id => {
        selected = id;
        mapStopToReveal = id;
        if (expandedStop !== id) expandedStop = null;
        if (sheet === 'collapsed') sheet = 'half';
        render();
    });
    if (refresh && !checkingChange) void refreshRoutes();
}
function detail(id, showExpenses = false) { const a = state.activities.find(a => a.id === id); if (a)
    showPlace(a.place, a, showExpenses); }
async function showPlace(id, activity = null, showExpenses = false, savedDate = '') {
    const p = placeForView(id), ref = state.place_refs[id];
    const providerId = ref?.providerId || p?.provider_id;
    if (!p) { toast('请重新搜索并选择地点'); return; }
    const tripId = state.id;
    const date = activity ? state.days[activity.day - 1].date : null;
    const questionDate = date || state.days.find(d => d.day === day)?.date || null;
    const linkedExpenses = placeExpenses(state, id);
    const currentExpenses = date ? linkedExpenses.filter(e => e.date === date) : linkedExpenses;
    const otherExpenses = date ? linkedExpenses.filter(e => e.date !== date) : [];
    const countText = currentExpenses.length ? '已记 ' + currentExpenses.length + ' 笔' : '暂无记录';
    const expensePanel = readonly && !linkedExpenses.length ? '' : `<section id="place-expenses" aria-labelledby="place-expenses-title" tabindex="-1">
        <div class="detail-expense">
          <div><strong id="place-expenses-title">地点支出</strong><span>${date ? '当天 · ' : ''}${countText}</span></div>
          ${readonly ? '' : button('expense', '为' + p.name + '记一笔', icon('wallet') + ' 记一笔', 'secondary', id, activity ? 'data-activity="' + esc(activity.id) + '"' : '')}
        </div>
        ${savedDate ? '<p class="expense-saved" role="status">已保存这笔支出</p>' : ''}
        ${currentExpenses.length ? `<div class="place-expense-list">${placeExpenseRows(currentExpenses)}</div>` : ''}
        ${otherExpenses.length ? `<details class="kept other-place-expenses" ${savedDate && savedDate !== date ? 'open' : ''}><summary>其他日期 · ${otherExpenses.length} 笔</summary>${placeExpenseRows(otherExpenses)}</details>` : ''}
    </section>`;
    const cached = livePlace(id) || (providerId && livePlace('amap-' + providerId));
    const renderDetails = (record, refresh = false, problem = '') => {
        const source = record?.source, row = activity && schedule(state, activity.day).find(a => a.id === activity.id);
        const scrollTop = refresh ? $('#modal .dialog-body').scrollTop : 0;
        const openPanel = refresh ? $('#place-expenses') : null;
        const assistantPanel = refresh ? $('#place-assistant') : null;
        const activeInPanel = openPanel?.contains(document.activeElement) ? document.activeElement : null;
        const panelTop = activeInPanel ? openPanel.getBoundingClientRect().top : null;
        const real = record?.provider === 'amap';
        const fetched = real && source?.fetched_at && new Date(source.fetched_at);
        const checked = fetched && Number.isFinite(fetched.getTime()) ? new Intl.DateTimeFormat('zh-CN', {
            timeZone: state.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
        }).format(fetched) : '';
        const availability = !providerId ? '示例资料' : problem ? '等待重新查询' : '查询中';
        const address = real ? record.address || '高德未提供地址' : ref?.area || (providerId ? '地址' + availability : p.area || state.city);
        const retry = problem ? `<div class="place-detail-error" role="status"><span>${esc(problem)}${real ? ' · 显示上次查询结果' : ''}</span>
          ${button(activity ? 'detail' : 'place-info', '重新查询地点详情', '重新查询', 'text-btn', activity?.id || id)}</div>` : '';
        modal(record?.name || p.name, `${placePhoto(p, real ? record : null, '照片' + availability)}
        <div class="detail-chips"><span class="tag">${esc([record?.city || state.city, record?.district].filter(Boolean).join(' · '))}</span>${activity?.locked ? '<span class="tag locked">固定安排</span>' : ''}</div>
        <p class="detail-address">${esc(address)}</p>
        <div class="place-source">${real ? `<strong>${esc(source?.attribution || '高德地图')}</strong>${checked ? `<time datetime="${esc(source.fetched_at)}">查询于 ${esc(checked)}</time>` : '<span>查询时间待核验</span>'}` :
            providerId ? `<strong>高德地图</strong><span>${availability}</span>` : '<strong>示例地点</strong>'}</div>
        ${activity ? expensePanel : ''}${retry}
        <div class="detail-facts">
          ${row ? `<div><span>安排时间</span><strong>${time(row.start)}–${time(row.end)}</strong></div>
          <div><span>停留时长</span><strong>${activity.duration} 分钟</strong></div>` : ''}
          <div><span>评分</span><strong>${esc(real ? record.rating ?? '高德未提供评分' : availability)}</strong></div>
          <div><span>开放时间</span><strong>${esc(real ? record.opening_hours || '高德未提供 · 待核验' : availability)}</strong></div>
        </div>
        ${activity ? '' : expensePanel}
        ${real ? placeContentHTML(record, questionDate) : '<p class="source-note">选择真实地点后，可查看资料、预制问题和平台入口。</p>'}
        <details class="kept"><summary>地点资料说明</summary><p>${real ? '高德地点资料在本次浏览期间使用。重新打开详情时会查询更新。' : '可使用当前保存的地点名称和行程安排。'}</p><p>门票与房价以官方渠道为准。</p></details>`,
        `<button class="secondary" data-action="close">返回</button>${activity && !activity.done && !activity.locked && !readonly ? `<button class="primary" data-action="edit" data-id="${activity.id}">编辑安排</button>` : !activity && !readonly ? `<button class="primary" data-action="add" data-id="${id}">排入行程</button>` : ''}`);
        if (openPanel) $('#place-expenses').replaceWith(openPanel);
        if (assistantPanel) $('#place-assistant')?.replaceWith(assistantPanel);
        mountPlaceAssistant($('#place-assistant'), { city: state.city, providerId });
        const body = $('#modal .dialog-body');
        body.scrollTop = scrollTop;
        if (panelTop !== null) body.scrollTop += openPanel.getBoundingClientRect().top - panelTop;
        activeInPanel?.focus({ preventScroll: true });
    };
    renderDetails(cached);
    if (showExpenses) {
        $('#place-expenses')?.focus({ preventScroll: true });
        $('#place-expenses')?.scrollIntoView({ block: 'start' });
    }
    const dialogBody = $('#modal .dialog-body');
    if (providerId) {
        try {
            const result = await fetchPlace(state.city, providerId);
            if (state.id === tripId && $('#modal').open && $('#modal .dialog-body') === dialogBody) renderDetails(result.place, true);
        } catch (error) {
            if (state.id === tripId && $('#modal').open && $('#modal .dialog-body') === dialogBody) renderDetails(cached, true, error.message);
        }
    }
}
document.addEventListener('error', e => {
    if (!e.target?.matches?.('img[data-place-photo]')) return;
    const figure = e.target.closest('.detail-image');
    e.target.hidden = true;
    figure.querySelector('figcaption').hidden = true;
    figure.querySelector('[data-photo-fallback]').hidden = false;
}, true);
function edit(id) { const a = state.activities.find(a => a.id === id); if (!a || a.done || a.locked || readonly)
    return; const arr = state.activities.filter(x => x.day === a.day); modal(`编辑 · ${place(a.place).name}`, `<form id="edit-form" data-id="${id}"><label class="field">停留时长（分钟）<input name="duration" type="number" min="15" max="1439" step="1" value="${a.duration}" required></label><div class="edit-row"><label class="field">安排在哪一天<select name="day">${dayNumbers(state).map(d => `<option value="${d}" ${a.day === d ? 'selected' : ''}>第 ${d} 天</option>`).join('')}</select></label><label class="field">当日位置<select name="position">${arr.map((x, i) => `<option value="${i}" ${x.id === id ? 'selected' : ''}>第 ${i + 1} 站</option>`).join('')}</select></label></div><p class="muted">保存后自动重算交通与时间；超过当天可用时段或赶不上预约时会提示。</p><label class="field">固定开始时间（可选）<input name="fixed_time" type="time"><span class="small muted">仅在你已确认预约等固定安排时填写；保存后锁定。</span></label><button type="button" class="danger" data-action="delete" data-id="${id}">移除这一站</button></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="edit-form">保存修改</button>`); }
async function showProposal(id, minutes = 45, strategy = 'shorten') {
    const base = state, seq = ++proposalSequence;
    const candidate = proposal(state, id, minutes, strategy);
    if (!candidate.error && navigator.onLine) {
        progressRoutes('正在检查调整后的交通…');
        await ensureRoutes(candidate.next, { onProgress: progressRoutes });
    }
    if (state !== base || seq !== proposalSequence || !checkCurrentVersion()) return;
    pending = candidate;
    if (pending.error) { toast(pending.error); return; }
    pending.errors = validate(pending.next, state);
    if (costs(pending.next).known > state.budget) pending.errors.push('已知费用超过预算');
    const p = pending, activity = state.activities.find(a => a.id === id), before = schedule(state, activity.day), after = schedule(p.next, activity.day);
    const diff = differences(state, p.next, activity.day), changed = diff.filter(d => d.kind !== '保留'), kept = diff.filter(d => d.kind === '保留');
    const oldCost = costs(state), newCost = costs(p.next);
    modal('多留一会儿，怎么安排？', `<p class="proposal-intro"><strong>${place(activity.place).name}</strong> 多留 ${minutes} 分钟。<br>先看看变化，再决定。</p>${p.rest ? `<div class="strategy">${['shorten', 'remove'].map((value, i) => `<button type="button" class="${strategy === value ? 'active' : ''}" aria-pressed="${strategy === value}" data-action="strategy" data-id="${value}">${i ? '取消休息点' : '保留一些休息'}</button>`).join('')}</div>` : ''}<div class="summary-grid"><div>当天结束<strong>${time(before.at(-1)?.end)} → ${time(after.at(-1)?.end)}</strong></div><div>已知费用<strong>${oldCost.known === newCost.known ? '不变' : `${newCost.known > oldCost.known ? '+' : ''}¥${Math.round((newCost.known - oldCost.known) * 100) / 100}`}</strong></div></div>${p.errors.length ? `<div class="notice error" role="alert">${p.errors.map(esc).join('<br>')}</div>` : ''}<div class="change-list"><h3>这几处会改变 <span>${changed.length}</span></h3>${changed.map(({ a, b, kind }) => `<div class="diff-item"><span class="status">${kind}</span><div><strong>${place((b || a).place).name}</strong><p>${b ? `<del>${time(a?.start)}–${time(a?.end)}</del><br>${time(b.start)}–${time(b.end)} · ${b.duration} 分钟` : '从当天移除'}</p></div></div>`).join('')}</div><details class="kept"><summary>${kept.length} 项保持不变</summary>${kept.map(({ a }) => `<p>${a.locked ? icon('lock') : icon('check')} ${place(a.place).name} · ${time(a.start)}–${time(a.end)}</p>`).join('')}</details><button class="text-btn" data-action="conditions">修改额外停留时长</button><details class="kept"><summary>数据与规则说明</summary><p>基于修改 v${p.base_version}，接受前不会改变当前行程。固定预约与已完成事项受保护。</p><p>${after.some(a => a.uncertain) ? '部分交通尚未取得，时间待定。' : '交通时间为估算。'}开放时间和缺失费用仍需确认；当前为规则调整，尚未接入 AI。</p></details>`, `<button class="secondary" data-action="keep">保留原计划</button><button class="primary" data-action="accept" ${p.errors.length ? 'disabled' : ''}>接受调整</button>`);
}
function performUndo() { if (!undo) {
    toast('暂无可撤回的修改');
    return;
} if (undo.expected !== state.version) {
    toast('行程已更新，不能覆盖后续修改');
    return;
} state = { ...undo.state, version: state.version + 1 }; undo = null; const saved = save();
    if ($('#modal').dataset.panel === 'more') showMore(moreMenuPosition());
    else close();
    render(); if (saved)
    toast('已恢复上一步；这是单次撤回，行程修改号继续增加。'); }
function help() { modal('先走完一次小旅行', `<p>可以新建不同城市和天数的行程，在“候选地点”按城市搜索高德真实地点，查看详情后手动加入某天。</p><ol class="small"><li>新建会保留旧计划，可从“更多 → 我的本机行程”切换。</li><li>旧版成都计划会迁移，并保留原本的停留、锁定和修改号。</li><li>点起止时间可直接修改；交通条可去高德导航或切换方式。修改会先重查受影响交通，预约不自动移动。</li><li>“多停留”仍是规则演示，DeepSeek 尚未接入这个页面。</li></ol><div class="notice">行程保存在当前浏览器和网址。当前仅支持撤回上一次修改，修改号不是完整历史版本。分享是一份只读快照，后续修改不自动同步；D1 云端保存尚未接通。</div>`, `<button class="primary" data-action="close">开始体验</button>`); }
function share() {
    const snapshot = { ...state };
    delete snapshot.expenses;
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(snapshot))));
    const url = location.origin + location.pathname + '#plan=' + encodeURIComponent(encoded);
    modal('分享一份只读快照', `<p>打开链接可查看此刻的行程，复制后可独立编辑。实付记账保存在本机，可随完整备份导出。</p><label class="field">快照链接<input readonly id="share-url" value="${esc(url)}"></label>`, '<button class="secondary" data-action="export">下载备份</button><button class="primary" data-action="copy-link">复制链接</button>');
}
$('#app').addEventListener('input', e => { if (e.target.id === 'search')
    searchQuery = e.target.value; });
document.addEventListener('click', async (e) => { const el = e.target.closest('[data-action]'); if (!el)
    return; const { action, id } = el.dataset; if (readonly && ['batch-add', 'edit-time', 'edit', 'delete', 'add', 'extend', 'new', 'reset', 'accept', 'budget', 'unlock', 'favorite', 'rain', 'move', 'confirm-unlock', 'travel-mode', 'route-choice', 'expense'].includes(action)) {
    toast('这是只读快照，请先复制。');
    return;
} if (action === 'places-filter') { placesFilter = id; render(); }
if (action === 'sample-places') {
    sampleMode = !sampleMode;
    resetPlaceSearch();
    render();
}
if (action === 'search-again') runSearch(submittedQuery);
if (action === 'view-added-place') {
    const activity = state.activities.find(a => a.id === id);
    if (!activity) return;
    day = activity.day;
    selected = activity.id;
    tab = 'plan';
    mapFocus = false;
    render();
}
if (action === 'route-help') {
    const a = schedule(state, day).find(a => a.id === id);
    modal('这段交通暂未更新', `<p>${esc(a?.leg?.message || '暂时无法取得路线，可以重试或切换交通方式。')}</p>`, `<button class="secondary" data-action="close">返回</button><button class="primary" data-action="retry-route-dialog">重新查询</button>`);
}
if (action === 'retry-route-dialog') { close(); clearRouteCache(); routeRevision = ''; await refreshRoutes(true); }
if (action === 'time-auto') {
    const a = schedule(state, day).find(a => a.id === id);
    if (a.arrival === null) { toast('前段交通尚未确定，暂时无法跟随。'); return; }
    $('#time-form [name="start_mode"]').value = 'auto';
    $('#time-form [name="start_time"]').value = time(a.arrival);
    $('#time-form [name="end_time"]').value = a.arrival + a.duration < 1440 ? time(a.arrival + a.duration) : '';
}
if (action === 'batch-add') {
    if (!checkedPlaces.size) return;
    const choices = [...checkedPlaces].map(placeForView).filter(Boolean);
    modal('排入某一天', `<p>核对已选的 ${choices.length} 个地点</p><ul class="place-confirm-list">${choices.map(p => '<li>' + placeIdentity(p) + '</li>').join('')}</ul><form id="batch-form"><label class="field">日期<select name="day">${state.days.map(d => `<option value="${d.day}" ${d.day === day ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label><label class="field">每站停留（分钟）<input type="number" name="duration" value="60" min="15" max="1439" required></label></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="batch-form">排入行程</button>`);
}
if (action === 'edit-time') editTime(id); if (action === 'locked-time') {
    const a = state.activities.find(a => a.id === id);
    if (a?.locked && !readonly) showLocked(id);
    else toast(a?.done ? '已完成事项的时间保持不变。' : '这是只读快照。');
} if (action === 'close') { proposalSequence++; close(); } if (action === 'help')
    help(); if (action === 'select') {
    selected = id;
    const inToday = el.closest('.today-page');
    if (inToday) {
        const oldTop = el.closest('[data-card]').getBoundingClientRect().top;
        expandedStop = expandedStop === id ? null : id;
        render({ refresh: false });
        const card = $(`.today-page [data-card="${CSS.escape(id)}"]`);
        $('.today-page').scrollTop += card.getBoundingClientRect().top - oldTop;
        if (expandedStop) card.scrollIntoView({ block: 'nearest' });
        card.querySelector('.stop-pick').focus({ preventScroll: true });
    } else {
        if (expandedStop !== id) expandedStop = null;
        render();
    }
} if (action === 'day') {
    day = +id;
    render();
} if (action === 'tab') {
    tab = id;
    render();
} if (action === 'mobile') {
    mapFocus = id === 'map';
    if (!mapFocus)
        tab = id;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
} if (action === 'zoom') {
    const feedback = mapControl(id);
    if (feedback) toast(feedback);
} if (action === 'map-retry')
    retryMap(); if (action === 'sheet') {
    sheet = id === 'collapsed' ? 'collapsed' : sheet === 'half' ? 'expanded' : 'half';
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
    el.closest('details')?.removeAttribute('open');
    const next = clone(state), a = next.activities.find(x => x.id === id);
    if (!a || a.done || readonly) return;
    if (action === 'travel-mode') { a.travel_mode = el.dataset.mode; a.route_choice = 0; }
    else a.route_choice = Number(el.dataset.choice);
    await commit(next);
} if (action === 'detail')
    detail(id, el.hasAttribute('data-show-expenses')); if (action === 'expense') expenseForm(id, el.dataset.activity);
if (action === 'edit')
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
    showLocked(id);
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
    const next = clone(state);
    if (!ensurePlaceReference(id, next)) return;
    next.favorites = next.favorites.includes(id) ? next.favorites.filter(x => x !== id) : [...next.favorites, id];
    await commit(next);
} if (action === 'add') {
    const p = placeForView(id);
    if (!p) { toast('请先选择地点'); return; }
    const cancel = el.closest('#modal') ? button('place-info', '返回地点详情', '返回详情', 'secondary', id) :
        '<button class="secondary" data-action="close">取消</button>';
    modal('排入行程', `<div class="place-confirm">${placeIdentity(p)}</div><form id="add-form" data-id="${esc(id)}"><label class="field">停留时间（分钟）<input type="number" name="duration" min="15" max="1439" step="1" value="${p.duration || 60}" required></label><label class="field">选择日期<select name="day">${state.days.map(d => `<option value="${d.day}" ${day === d.day ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label><p>地点会排在当天末尾的固定事项之前。</p></form>`, cancel + '<button class="primary" form="add-form" type="submit">确认排入</button>');
} if (action === 'budget') {
    modal('每人预算', `<form id="budget-form"><label class="field">预算上限（元 / 人）<input name="budget" type="number" min="0" max="100000" step="0.01" value="${state.budget}" required></label><p>为这趟 ${state.days.length} 天的行程设置个人上限。费用页按你实际分摊的支出显示预算进度。</p></form>`, `<button class="primary" form="budget-form" type="submit">保存预算</button>`);
} if (action === 'rain') {
    showRainInfo();
} if (action === 'rain-places') {
    close({ dismiss: true });
    tab = 'places';
    mapFocus = false;
    resetPlaceSearch();
    searchQuery = '室内';
    render();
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
    state = { ...clone(state), id: newId(), version: 1 };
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
    showMore();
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
document.addEventListener('input', e => {
    if (e.target.closest('#expense-form')) {
        $('#modal .form-feedback').textContent = '';
        return;
    }
    if (!e.target.matches('#time-form input[type="time"]')) return;
    if (e.target.name === 'start_time') $('#time-form [name="start_mode"]').value = 'manual';
    const minute = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
    const duration = minute($('#time-form [name="end_time"]').value) - minute($('#time-form [name="start_time"]').value);
    $('#stay-duration').textContent = Number.isFinite(duration) && duration > 0 ? `停留 ${duration} 分钟` : '请选择起止时间';
});
document.addEventListener('change', e => {
    if (e.target.matches('#expense-form [name="splitMode"]')) {
        const participants = $('#expense-participants');
        participants.hidden = participants.disabled = e.target.value !== 'selected';
    }
    if (e.target.matches('#new-trip-form [name="startDate"]')) {
        const end = $('#new-trip-form [name="endDate"]');
        end.min = e.target.value;
        if (end.value < e.target.value) end.value = e.target.value;
    }
    const id = e.target.dataset.check;
    if (!id || readonly) return;
    e.target.checked ? checkedPlaces.add(id) : checkedPlaces.delete(id);
    $('#selected-count').textContent = `已选 ${checkedPlaces.size} 个地点`;
    document.querySelector('[data-action="batch-add"]').disabled = checkedPlaces.size === 0;
});
document.addEventListener('toggle', e => {
    if (!e.target.matches?.('.transport-menu[open]')) return;
    document.querySelectorAll('.transport-menu[open]').forEach(d => { if (d !== e.target) d.open = false; });
    const menu = e.target.querySelector('.transport-options'), anchor = e.target.querySelector('summary').getBoundingClientRect();
    if (menu) {
        const height = menu.getBoundingClientRect().height, bottom = document.querySelector('.bottom-nav').getBoundingClientRect().top - 8;
        menu.style.left = Math.max(10, Math.min(anchor.left, innerWidth - 222)) + 'px';
        menu.style.top = Math.max(10, anchor.bottom + height + 5 < bottom ? anchor.bottom + 4 : anchor.top - height - 4) + 'px';
    }
}, true);
document.addEventListener('click', e => {
    if (!e.target.closest('.transport-menu')) document.querySelectorAll('.transport-menu[open]').forEach(d => { d.open = false; });
});
document.addEventListener('submit', async e => { e.preventDefault(); if (readonly)
    return; const f = e.target, form = new FormData(f); if (f.id === 'new-trip-form') {
    submitNewTrip(form);
    return;
} if (f.id === 'expense-form') {
    saveExpense(f, form);
    return;
} if (f.id === 'search-form') {
    runSearch(String(form.get('query') || ''));
    return;
} if (f.id === 'batch-form') {
    const ids = [...checkedPlaces];
    const next = clone(state), target = Number(form.get('day')), duration = Number(form.get('duration'));
    if (!ids.length || ids.some(id => !ensurePlaceReference(id, next))) return;
    const added = ids.map(id => ({ id: newId(), place: id, day: target, duration }));
    const last = next.activities.findLastIndex(a => a.day === target);
    const position = last < 0 ? next.activities.length : next.activities[last].locked ? last : last + 1;
    next.activities.splice(position, 0, ...added);
    if (await commit(next)) finishPlaceAdd(added);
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
    const next = clone(state), d = +form.get('day'), a = { id: newId(), place: f.dataset.id, day: d, duration: +form.get('duration') };
    if (!ensurePlaceReference(a.place, next)) return;
    const last = next.activities.findLastIndex(a => a.day === d);
    next.activities.splice(last < 0 ? next.activities.length : next.activities[last].locked ? last : last + 1, 0, a);
    if (await commit(next)) finishPlaceAdd([a]);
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
        showRainInfo();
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
$('#modal').addEventListener('cancel', e => {
    e.preventDefault();
    proposalSequence++;
    close();
});
function moreMenuPosition() {
    const d = $('#modal');
    return {
        toolsOpen: d.querySelector('.more-tools').open,
        scrollTop: d.querySelector('.dialog-body').scrollTop,
        action: d.contains(document.activeElement) ? document.activeElement.dataset.action : undefined,
    };
}
function showMore(previous = null) {
    const d = $('#modal');
    delete d.dataset.panel;
    modal('更多', `<p class="small muted">${esc(state.city)} · ${state.days.length} 天 · 修改 v${state.version} · ${readonly ? '只读快照' : storageOK ? '已保存到此浏览器' : '保存失败，请导出备份'}</p>
    <div class="tools-grid">
      ${button('trips', '我的本机行程', icon('list') + ' 我的行程', '', '', readonly ? 'disabled' : '')}
      ${button('new', '新建行程', icon('plus') + ' 新建行程', '', '', readonly ? 'disabled' : '')}
      ${button('undo', '撤回上次修改', icon('undo') + ' 撤回上次修改', '', '', !undo || readonly ? 'disabled' : '')}
      ${button('share', '分享只读快照', icon('arrow') + ' 分享快照')}
      ${button('export', '导出行程备份', icon('wallet') + ' 导出备份')}
      ${button('install', '添加到主屏幕', icon('plus') + ' 添加到主屏幕')}
      ${button('budget', '行程预算', icon('wallet') + ' 行程预算', '', '', readonly ? 'disabled' : '')}
      ${button('help', '使用与数据说明', icon('info') + ' 使用说明')}
    </div>
    <details class="kept more-tools"><summary>演示工具</summary><div class="tools-grid">
      ${button('reset', '打开成都样例', '打开成都样例', '', '', readonly ? 'disabled' : '')}
      ${button('adjust', '规则调整', '规则调整', '', '', readonly ? 'disabled' : '')}
      ${button('rain', '下雨调整演示', '下雨调整演示', '', '', readonly ? 'disabled' : '')}
      ${button('failure', '模拟接口失败', '模拟接口失败')}
    </div></details>`);
    d.dataset.panel = 'more';
    if (previous) {
        d.querySelector('.more-tools').open = previous.toolsOpen;
        d.querySelector('.dialog-body').scrollTop = previous.scrollTop;
        const target = previous.action && d.querySelector(`[data-action="${CSS.escape(previous.action)}"]:not([disabled])`);
        (target || d.querySelector('[data-action="close"]')).focus({ preventScroll: true });
    }
}
function installApp() { if (installEvent) {
    installEvent.prompt();
    installEvent.userChoice.finally(() => { installEvent = null; });
    return;
} const ios = /iPhone|iPad|iPod/.test(navigator.userAgent); modal('把慢行放到主屏幕', `<p>${ios ? '在 Safari 中打开此链接，点分享按钮，再选择“添加到主屏幕”。' : '打开浏览器菜单，选择“安装应用”或“添加到主屏幕”。若没有此项，可换用 Chrome 或系统浏览器。'}</p><p>安装后可从桌面图标进入；行程保存在此设备。离线仅查看已保存的行程，地图与外部数据需要网络。</p>`, `<button class="primary" data-action="close">知道了</button>`); }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; });
window.addEventListener('online', () => { routeRevision = ''; render(); });
window.addEventListener('offline', render);
let gestureStart = null;
document.addEventListener('pointerdown', e => { if (e.target.closest('.grab-area'))
    gestureStart = e.clientY; });
document.addEventListener('pointercancel', () => { gestureStart = null; });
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
    modal('新建一份行程', `<p>先填城市、日期和人数。旧行程会保留，可从顶部切换。</p>
    <form id="new-trip-form">
      <label class="field">城市<input name="city" value="${esc(state.city)}" maxlength="30" required></label>
      <div class="edit-row"><label class="field">开始日期<input type="date" name="startDate" value="${today}" required></label><label class="field">结束日期<input type="date" name="endDate" min="${today}" value="${today}" required></label></div>
      <label class="field">同行人数<input type="number" name="party" value="2" min="1" max="20" required></label>
      <details class="kept trip-time-settings"><summary>更多设置 · 每日时段</summary>
        <div class="edit-row"><label class="field">每天开始<input type="time" name="dayStart" value="09:00" required></label><label class="field">每天结束<input type="time" name="dayEnd" value="18:00" required></label></div>
        <div class="edit-row"><label class="field">首日开始（可选）<input type="time" name="firstDayStart"></label><label class="field">末日结束（可选）<input type="time" name="lastDayEnd"></label></div>
        <p class="small muted">可设首日午后到达或末日上午离开。留空则跟随每天的时段。</p>
      </details><p class="source-note">支持 1–14 天。</p>
    </form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="new-trip-form">创建行程</button>');
}
function submitNewTrip(form) {
    const minute = value => { if (!value) return undefined; const [h, m] = String(value).split(':').map(Number); return h * 60 + m; };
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
    openTripView();
    sampleMode = false;
    resetPlaceSearch();
    storageOK = true;
    close({ dismiss: true });
    render();
    hydratePlaces();
    toast('已创建行程，旧计划仍保留。');
}
function tripList() {
    try {
        const trips = listSavedTrips(localStorage);
        modal('我的行程', `<div class="trip-library"><div class="library-head"><span class="small muted">保存在此浏览器</span>${button('new', '新建行程', icon('plus') + ' 新建', 'primary')}</div>${trips.map(t => `<div class="shelf-item"><div class="info"><strong>${esc(t.title)}</strong><p>${esc(t.city)} · ${t.days.length} 天 · ${t.activities.length} 站</p></div><button class="secondary" data-action="open-trip" data-id="${t.id}">${t.id === state.id ? '当前行程' : '打开'}</button></div>`).join('')}</div>`);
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
        openTripView();
        sampleMode = false;
        resetPlaceSearch();
        close({ dismiss: true });
        render();
        hydratePlaces();
    }
    catch (error) {
        toast(error.message);
    }
}
function ensurePlaceReference(id, draft) {
    if (readonly)
        return false;
    if (Object.hasOwn(draft.place_refs, id))
        return true;
    const sample = sampleMode && samplePlaces(draft.city).find(p => p.id === id);
    if (sample) { draft.place_refs[id] = sample; return true; }
    const candidate = livePlace(id);
    if (!candidate || !candidate.city_match || candidate.city.replace(/市$/, '') !== state.city.replace(/市$/, '')) {
        toast('请先在所选城市搜索并确认地点');
        return false;
    }
    draft.place_refs[id] = placeReference(candidate, draft.city);
    return true;
}
function resetPlaceSearch() {
    searchAbort?.abort();
    searchSequence++;
    searchQuery = submittedQuery = searchMessage = '';
    searchStatus = 'idle';
    searchResults = addedPlaceIds = [];
    checkedPlaces.clear();
    placesFilter = 'all';
}
function finishPlaceAdd(added) {
    addedPlaceIds = added.map(a => a.id);
    added.forEach(a => checkedPlaces.delete(a.place));
    day = added[0].day;
    selected = added[0].id;
    tab = 'places';
    mapFocus = false;
    close();
    render();
}
async function runSearch(query) {
    if (!query.trim()) {
        toast('请输入地点关键词');
        return;
    }
    searchAbort?.abort();
    searchAbort = new AbortController();
    const sequence = ++searchSequence, tripId = state.id;
    searchQuery = submittedQuery = query.trim();
    searchStatus = 'loading';
    placesFilter = 'all';
    checkedPlaces.clear();
    addedPlaceIds = [];
    searchMessage = '正在查询高德…';
    searchResults = [];
    if (sampleMode) {
        searchResults = samplePlaces(state.city).filter(p => (p.name + p.kind).includes(query.trim()));
        searchStatus = searchResults.length ? 'ok' : 'empty';
        searchMessage = searchResults.length ? `找到 ${searchResults.length} 个示例地点` : '没有匹配的示例地点，试试“公园”。';
        render();
        return;
    }
    render();
    try {
        const result = await searchPlaces(state.city, query, searchAbort.signal);
        if (sequence !== searchSequence || state.id !== tripId)
            return;
        searchResults = result.candidates;
        searchStatus = result.status || (searchResults.length > 1 ? 'ambiguous' : searchResults.length ? 'ok' : 'empty');
        searchMessage = searchResults.length ? `找到 ${searchResults.length} 个地点${searchStatus === 'ambiguous' ? ' · 请核对区和地址' : ''}` :
            result.rejected_count ? '高德返回的候选里没有可确认的本市地点。' : '没有匹配地点，请换一个关键词。';
    }
    catch (error) {
        if (error.name === 'AbortError')
            return;
        if (sequence !== searchSequence || state.id !== tripId)
            return;
        searchStatus = 'error';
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

function showRainInfo() {
    modal('下雨了，想去室内', `<p>已将这次操作理解为<strong>用户报告下雨，并希望室内活动</strong>，不是自动天气预报。</p><div class="notice">天气接口、室内候选的开放时间与交通未接入，当前资料不足，暂不生成“可行”的替换方案。原计划保持不变。</div><p>你可以在所选城市搜索室内候选；加入后仍需核验交通与开放时间。</p>`, `<button class="secondary" data-action="close">保留原计划</button><button class="primary" data-action="rain-places">查看室内候选</button>`);
}

function showLocked(id) {
    const a = state.activities.find(a => a.id === id);
    modal('这项安排已锁定', `<p><strong>${place(a.place).name}</strong><br>${esc(a.reason)}</p><p>建议不能修改此项。若你主动解除锁定，之后编辑会重新计算时间；这不会更改或取消任何外部预约。</p>`, `<button class="secondary" data-action="close">继续保留</button><button class="primary" data-action="confirm-unlock" data-id="${id}">我确认解除锁定</button>`);
}
