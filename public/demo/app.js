import {rescheduleTrip} from './reschedule.js';
import {openLocationPanel} from './location-panel.js';
import {installPhotoViewer} from './photo-viewer.js';
installPhotoViewer();
import {withoutLocks} from './activity-policy.js';
import {installAssistantNavigation} from './assistant-navigation.js';
import {isDesktop, panelMotion, cancelMotion, animateSheet} from './ui-interactions.js';
import {createChengduStarter} from './starter-trip.js';
import { attachMap, mapControl, retryMap, clearFocusedMapPlace, focusMapPlace, markChatPlaces,showChatRoute,clearChatRoute,pickLocationOnMap } from './map.js';
import { clone, place as rawPlace, time, schedule, validate, costs, proposal, applyProposal, differences, isTrip, createTrip, migrateTrip, placeReference, dayNumbers, updateDayWindows } from './core.js';
import { openLibrary, readSavedTrip, readSavedUndo, writeSavedTrip, writeSavedTripCoordinated, listSavedTrips, removeSavedTrip, LIBRARY_KEY } from './trip-store.js';
import { placesAtPoint, searchPlaces, fetchPlace, livePlace } from './places-client.js';
import { ensureRoutes } from './routing.js';
import { clearRouteCache, expireRouteCache, routeQuery, fetchRoute } from './route-cache.js';
import { shellHTML, icon, button, routeHint, placeExpenseRows, placeIdentity, placePhoto, arrangementFields, arrangementDetail, venueGuideHTML } from './mobile-ui.js';
import { arrangementTypes, makeArrangement, stationCutoff, arrivalLimit } from './arrangements.js';
import { newId } from './id.js';
import { createExpense, removeExpense, expenseCategories, expenseNoteLimit, expensePersonLabel, placeExpenses } from './expenses.js';
import { encodeShare, decodeShare, shareSnapshot, restoreSharedTrip, editableCopy } from './sharing.js';
import { copyInputText } from './clipboard.js';
import { createWeatherClient, weatherModel, weatherButton, weatherPanel } from './weather.js';
import { enhanceTimeInputs, installTimePicker } from './time-picker.js';
import { samplePlaces } from './fixtures.js';
import { localToday, welcomeHTML, convertSampleTrip } from './trip-entry.js';
import { installTravelAssistant } from './travel-chat.js';
import { updateThread } from './assistant-memory.js';
import { rememberRoute } from './route-cache.js';
import {findParentActivity,insertActivity,activityGroups,hierarchyErrors,arrangeGroups} from './trip-groups.js';
import { placeContentHTML, mountPlaceAssistant, closePlaceChat, resumePlaceChat, enrichSelectedCard } from './place-details.js';
let routeStatus = '', routeRevision = '', routeController = null, checkingChange = false, proposalSequence = 0;
let lastSavedVersion = null, searchResults = [], searchQuery = '', submittedQuery = '', searchStatus = 'idle';
let searchMessage = '', searchAbort = null, searchSequence = 0, addedPlaceIds = [];
const KEY = LIBRARY_KEY;
let placesFilter = 'all', sampleMode = false;
const checkedPlaces = new Set(), scrollPositions = new Map();
let batchQueue = [];
let renderedView = '', renderedTrip = '', renderedDay = 1;
let expandedStop = null, moreReturn = null, placeReturn = null;
let mapStopToReveal = null, preserveMapViewport = false, mapPickSequence = 0, returnToChat = null;
let entryMode = null, conversionDraft = null, starterController = null, modalTransition = 0;
let assistantUI = null;
let shareMode = null, startupShareError = false;
const weatherPreferences = new Map();
let weatherOpen = false, weatherBrowse = false;
const weatherClient = createWeatherClient({ onChange: updateWeatherUI });

let state, readonly = false, tab = 'plan', selected = 'a2', day = 1, undo = null, pending = null, mapFocus = false, storageOK = true, sheet = 'half', installEvent = null;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
try {
    const hash = new URLSearchParams(location.hash.slice(1)), encoded = hash.get('share'), legacy = hash.get('plan');
    if (encoded || legacy) {
        const shared = encoded ? await decodeShare(encoded) : restoreSharedTrip(shareSnapshot(
            migrateTrip(JSON.parse(decodeURIComponent(escape(atob(legacy.replace(/ /g, '+')))))), 'view'));
        state = withoutLocks(shared.state);
        shareMode = shared.mode;
        readonly = true;
    }
    else {
        const loaded = openLibrary(localStorage);
        entryMode = loaded.state ? null : 'welcome';
        state = loaded.state || createTrip({ city: '成都', startDate: localToday(), endDate: localToday() });
        undo = loaded.undo;
        lastSavedVersion = loaded.state?.version ?? null;
    }
    state = withoutLocks(state);
    if (!isTrip(state) || validate(state, state, false).some(x => x === '行程字段无效'))
        throw Error('行程字段无效');
}
catch (error) {
    state = createTrip({ city: '成都', startDate: localToday(), endDate: localToday() });
    entryMode = 'recovery';
    if (new URLSearchParams(location.hash.slice(1)).has('share') || new URLSearchParams(location.hash.slice(1)).has('plan')) {
        startupShareError = true; readonly = true; shareMode = 'view';
    }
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
function groupingPlaces(record){
    const records=Object.fromEntries(state.activities.map(a=>[a.place,livePlace(a.place)]).filter(([,p])=>p));
    for(const p of [record,...Object.values(records)].filter(Boolean)){
        let current=p;for(let depth=0;current&&depth<3;depth++){records['amap-'+current.provider_id]=current;current=livePlace('amap-'+current.parent_id);}
    }
    return records;
}
async function prepareGrouping(record){
    const tripId=state.id,city=state.city;
    for(const a of state.activities.filter(a=>!a.parent_activity_id)){
        const ref=state.place_refs[a.place];if(ref?.providerId&&!livePlace(a.place))await fetchPlace(city,ref.providerId).catch(()=>{});
        if(state.id!==tripId)return false;
    }
    let current=record;
    for(let depth=0;current?.parent_id&&depth<2;depth++){
        const cached=livePlace('amap-'+current.parent_id);current=cached||(await fetchPlace(city,current.parent_id).catch(()=>null))?.place;
        if(state.id!==tripId)return false;
    }
    return true;
}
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
function checkCurrentVersion() { if (readonly)
    return false; try {
    const latest = readSavedTrip(localStorage, state.id);
    if (!latest && lastSavedVersion !== null) { toast('这份行程已被删除，请切换或新建行程。'); return false; }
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
let routeRefreshRevision = '';
async function refreshRoutes(force = false) {
    if (entryMode) return;
    if (state.route_source === 'fixture' || !navigator.onLine) return;
    const revision = `${state.id}:${state.version}`;
    // Provider results are short-lived and are not saved with the trip. Recheck
    // when their cache expires even if the itinerary version has not changed.
    if(routeRefreshRevision===revision)return;
    const hasExpiredLeg = state.days.some(d => schedule(state, d.day).some(row => row.leg?.status === 'pending'||row.leg?.stale&&!row.leg?.refresh_failed));
    if (!force && routeRevision === revision && !hasExpiredLeg) return;
    routeRevision = revision;routeRefreshRevision=revision;
    routeController?.abort(); routeController = new AbortController();
    const current = state, signal = routeController.signal;
    progressRoutes('正在核对交通…');
    try {
        await ensureRoutes(current, { signal, onProgress: progressRoutes });
        if (signal.aborted || state !== current) return;
        const errors = validate(state, state, false);
        routeStatus = errors[0] || (state.days.some(d=>schedule(state,d.day).some(a=>a.leg?.refresh_failed))?'交通更新失败，保留上次路线估算；可重新查询。':state.days.some(d => schedule(state, d.day).some(a => a.uncertain)) ? '部分交通未确定，原因已写在对应路段；可切换方式或重新查询。' : '交通已更新 · 到达时间为预计值');
        render({refresh:false});
    } catch (e) { if (!signal.aborted) progressRoutes('交通未能更新，可重试；原计划仍保留。'); }
    finally{if(routeRefreshRevision===revision)routeRefreshRevision='';}
}
async function commit(next, { origin = null, unlock = false, reschedule = false } = {}) {
    const groupProblem=hierarchyErrors(next)[0];if(groupProblem){toast(groupProblem);return false;}
    if (readonly || !checkCurrentVersion()) return false;
    if (checkingChange) { toast('正在核对上一项修改，请稍候。'); return false; }
    const base = state;
    checkingChange = true;
    try {
        if (!unlock&&!reschedule) {
            progressRoutes('正在核对修改后的交通…');
            if (navigator.onLine) await ensureRoutes(next, { onProgress: progressRoutes });
        }
        if (origin && !origin.isConnected) return false;
        if (state !== base || !checkCurrentVersion()) { toast('行程已改变，请重新操作。'); return false; }
        // Unlocking keeps the scheduled start and duration, so existing traffic conflicts may remain.
        const errors = unlock||reschedule ? (isTrip(next) ? [] : ['行程字段无效']) : validate(next, state);
        if (errors.length) { toast(errors[0]); return false; }
        const nextUndo = { state: clone(state), expected: state.version + 1 }, accepted = { ...next, version: state.version + 1 };
        try { await writeSavedTripCoordinated(localStorage,accepted,nextUndo,lastSavedVersion); }
        catch(error){toast(error.message==='VERSION_CONFLICT'?'行程已在另一处更新，请重新操作。':'修改未保存，原行程保留。');return false;}
        if(reschedule)clearRouteCache();state=accepted;undo=nextUndo;lastSavedVersion=state.version;storageOK=true;return true;
    } finally { checkingChange = false; routeRevision = ''; render(); }
}
function modal(title, body, footer = '', mapCard = false, returnTo = null) {
    const d = $('#modal');
    if (mapCard && typeof mapCard === 'object') { returnTo = mapCard; mapCard = false; }
    placeReturn = returnTo;
    const entering=!d.open; ++modalTransition; cancelMotion(d); d.inert=false;
    starterController?.abort();starterController=null;
    if (d.dataset.panel === 'more') {
        moreReturn = moreMenuPosition();
        delete d.dataset.panel;
    }
    d.classList.remove('guide-dialog','map-guide');
    d.setAttribute('aria-labelledby', 'dialog-title');
    d.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${button('close', '关闭弹窗', icon('close'), 'icon-btn')}</div><div class="dialog-body">${body}<p class="form-feedback" role="alert"></p></div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
    enhanceTimeInputs(d);
    if (d.open && d.matches(':modal') === mapCard) d.close();
    if (!d.open) { if (mapCard) d.show(); else d.showModal(); }
    document.body.classList.add('modal-open');
    if(entering)requestAnimationFrame(()=>{if(d.open)void panelMotion(d,true,d.classList.contains('map-guide')&&isDesktop()?'x':'y');});
}
function close({ dismiss = false, preserveBatch = false } = {}) {
    const d = $('#modal');
    if (!d.open) return;
    if (!preserveBatch && d.querySelector('#add-form')) batchQueue = [];
    const returnTo = placeReturn;
    placeReturn = null;
    if (!dismiss && reopenExpensePlace(d.querySelector('#expense-form'))) return;
    if (!dismiss && returnTo?.trip === state.id) {
        const activity = returnTo.activity && state.activities.find(a => a.id === returnTo.activity);
        if (placeForView(returnTo.place)) { void showPlace(returnTo.place, activity || null); return; }
    }
    const previous = moreReturn;
    moreReturn = null;
    if (!dismiss && previous) { showMore(previous); return; }
    delete d.dataset.panel;
    starterController?.abort(); starterController=null;
    if(d.classList.contains('map-guide')){++mapPickSequence;clearFocusedMapPlace();}
    const transition=++modalTransition;
    const finish=()=>{if(transition!==modalTransition)return;d.close();d.inert=false;document.body.classList.remove('modal-open');};
    if(dismiss){cancelMotion(d);finish();}else{d.inert=true;void panelMotion(d,false,isDesktop()&&d.classList.contains('map-guide')?'x':'y').then(finish);}
    const resume = returnToChat;
    returnToChat = null;
    if (!dismiss && resume) resume();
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
function confirmExpenseDeletion(el) {
    const kind = el.dataset.kind || 'expense', id = el.dataset.id;
    const record = kind === 'legacy' ? state.paid[Number(id)] : state.expenses?.find(e => e.id === id);
    if (!record) { toast('这笔记录已不存在'); return; }
    const context = el.closest('#place-expenses');
    const returnTo = context ? activityBack(context.dataset.place, context.dataset.activity || null) : null;
    const amount = kind === 'legacy' ? record.amount : record.amount_fen / 100;
    modal('删除消费记录？', `<p>${esc(record.name || '已付记录')} · 整笔 ¥${amount.toFixed(2)}</p><p>删除后会更新实付合计、分摊和预算进度。可以从“更多”撤回这次删除。</p>`,
      '<button class="secondary" data-action="close">取消</button>' + button('confirm-delete-expense', '确认删除消费记录', '删除这笔消费', 'primary', id, `data-kind="${kind}" data-trip="${esc(state.id)}" data-version="${state.version}"`), returnTo);
}
function deleteExpenseRecord(el) {
    if (checkingChange || !checkCurrentVersion()) return;
    if (el.dataset.trip !== state.id || Number(el.dataset.version) !== state.version) { toast('记录已更新，请重新打开账单。'); return; }
    try {
        const next = { ...removeExpense(state, el.dataset.id, el.dataset.kind), version: state.version + 1 };
        const previous = { state: clone(state), expected: next.version };
        writeSavedTrip(localStorage, next, previous, lastSavedVersion);
        state = next; undo = previous; lastSavedVersion = next.version; storageOK = true; pending = null;
        render({ refresh: false }); close(); toast('消费记录已删除，可在更多中撤回。');
    } catch (error) { toast('删除未保存：' + error.message); }
}
function confirmTripDeletion(id) {
    const trip = readSavedTrip(localStorage, id);
    if (!trip) { toast('这份行程已不存在'); return; }
    modal('删除整份本机行程？', `<p><strong>${esc(trip.title)}</strong></p><p>将删除这份行程的全部安排、收藏和消费记录。其他行程不受影响。此操作无法撤回。</p>`,
      '<button class="secondary" data-action="close">取消</button>' + button('confirm-delete-trip', '确认删除整份行程', '删除整份行程', 'primary', id, `data-version="${trip.version}"`));
}
function deleteTripRecord(el) {
    if (checkingChange) { toast('正在保存修改，请稍候'); return; }
    try {
        removeSavedTrip(localStorage, el.dataset.id, Number(el.dataset.version));
        if (el.dataset.id === state.id) {
            const loaded = openLibrary(localStorage);
            entryMode = loaded.state ? null : 'welcome';
            state = loaded.state || createTrip({city:'成都',startDate:localToday(),endDate:localToday()}); undo = loaded.undo;
            lastSavedVersion = loaded.state?.version ?? null;
            pending = null; openTripView(); resetPlaceSearch(); sampleMode = false;
        }
        moreReturn = placeReturn = null;
        close({ dismiss: true }); render(); tripList();
        toast('整份行程及其账目已从本机删除。');
    } catch (error) { toast(error.message === 'VERSION_CONFLICT' ? '行程已更新，请重新打开列表后删除。' : error.message); }
}
async function saveExpense(element, form) {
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
        await writeSavedTripCoordinated(localStorage, next, nextUndo, lastSavedVersion);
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
    if (!a || a.done || readonly) return;
    if (a.arrangement) { edit(id); return; }
    const known = a.start !== null;
    modal('调整时间', `<p class="time-place">${place(a.place).name}</p><form id="time-form" data-id="${id}"><div class="time-fields"><label class="field">开始时间<input type="time" name="start_time" value="${known ? time(a.start) : ''}" required></label><span>—</span><label class="field">结束时间<input type="time" name="end_time" value="${known && a.end < 1440 ? time(a.end) : ''}" required></label></div><input type="hidden" name="start_mode" value="${a.planned_start !== undefined || !known ? 'manual' : 'auto'}"><div class="time-summary"><span id="stay-duration">停留 ${a.duration} 分钟</span><button class="text-btn" type="button" data-action="time-auto" data-id="${id}">跟随上一站</button></div><p class="source-note">保存后，后续安排会随之调整。</p>${a.uncertain ? `<p class="notice">${esc(a.uncertainty_reason)}，到达时间暂未确定。</p>` : ''}</form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" form="time-form" type="submit">保存</button>`);
}
function viewContext() {
    const added = addedPlaceIds.map(id => state.activities.find(a => a.id === id)).filter(Boolean);
    const firstAdded = added[0];
    const addedPlace = firstAdded && { id: firstAdded.id, day: firstAdded.day,
        name: added.length === 1 ? placeForView(firstAdded.place)?.name || '地点' : '已选的 ' + added.length + ' 个地点' };
    return { state, rows: schedule(state, day), day, selected, expandedStop, tab, mapFocus, sheet:isDesktop()?'expanded':sheet, undo, readonly, shareMode, storageOK, routeStatus,
        searchQuery, searchStatus, searchMessage, searchResults, addedPlace, placesFilter, sampleMode, samplePlaces: sampleMode ? samplePlaces(state.city) : [], checked: checkedPlaces, online: navigator.onLine,
        mobile: /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1,
        place: placeForView };
}
const scrollKey = (trip, view, date, slot) => [trip, view, view === 'map' || view === 'plan' ? date : '', slot].join(':');
function render({ refresh = true } = {}) {
    const previousSheet=$('.map-sheet')?.getBoundingClientRect();
    assistantUI?.refresh();
    if (entryMode) { $('#app').innerHTML = welcomeHTML(entryMode === 'recovery'); return; }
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
    animateSheet(previousSheet,mapPanel);
    if (!isDesktop() && sheet === 'half' && mapPanel) mapPanel.parentElement.style.setProperty('--sheet-size', panelHeight + 'px');
    void attachMap(document.getElementById('map-host'), { rows, places: Object.keys(state.place_refs).map(id => rawPlace(id, state)), selected, day,
        // AMap's avoid order is top, bottom, left, right.
        onBlank:()=>{++mapPickSequence;if($('#modal').open&&$('#modal').classList.contains('map-guide'))close({dismiss:true});}, onPoi: (id, name) => void openMapPlace(id, null, { preserveViewport: true, name }), preserveViewport: preserveMapViewport, city: state.city, tripId: state.id, routeSource: state.route_source, padding: isDesktop()?[95,65,390,80]:[80, panelHeight + 65, 35, 35] }, id => {
        selected = id;
        preserveMapViewport = true;
        mapStopToReveal = id;
        if (expandedStop !== id) expandedStop = null;
        if (sheet === 'collapsed') sheet = 'half';
        render();
    });
    preserveMapViewport = false;
    if (!entryMode) syncWeather();
    if (refresh && !checkingChange) void refreshRoutes();
}
async function pickMapPoint(point, fromCard = false) {
    const trip = state.id, seq = ++mapPickSequence;
    try {
        const candidates = await placesAtPoint(state.city,point);
        if (trip !== state.id || seq !== mapPickSequence || !mapFocus || ($('#modal').open && !fromCard && !$('#modal').classList.contains('map-guide'))) return;
        if (!candidates.length) { toast('这里没有可查看的地点'); return; }
        modal('这个位置附近', '<div class="map-pick-list">'+candidates.map(p=>'<button type="button" data-map-choice="'+esc(p.provider_id)+'"><b>'+esc(p.name)+'</b><small>'+esc(p.address || p.category?.split(';').at(-1))+'</small></button>').join('')+'</div>');
        $('#modal .map-pick-list').onclick = e => {
            const id = e.target.closest('[data-map-choice]')?.dataset.mapChoice;
            if (id) void openMapPlace(id);
        };
    } catch (error) { if(trip===state.id && seq===mapPickSequence && mapFocus) toast(error.message); }
}
async function openMapPlace(providerId, resume = null, { preserveViewport = false, name = '' } = {}) {
    clearChatRoute();
    if (!/^[a-z0-9]{5,32}$/i.test(providerId || '')) return;
    const seq = ++mapPickSequence, trip = state.id;
    const back = resume || resumePlaceChat() || returnToChat;
    if (!isDesktop()) closePlaceChat();
    returnToChat = back;
    const activity = state.activities.find(a => state.place_refs[a.place]?.providerId === providerId && a.day === day);
    const id = activity?.place || 'amap-' + providerId, cached = livePlace('amap-' + providerId);
    const current = () => state.id === trip && seq === mapPickSequence && mapFocus;
    const loading = (problem = '') => {
        modal(name || cached?.name || '地点详情', `<div class="place-loading" role="status" aria-busy="${!problem}"><p>${esc(problem || '正在加载地点资料…')}</p>${problem ? '<button class="secondary" data-map-retry>重新加载</button>' : '<div class="place-loading-placeholder" aria-hidden="true"></div>'}</div>`, '<button class="secondary" data-action="close">返回</button>', true);
        $('#modal').classList.add('guide-dialog', 'map-guide');
        $('#modal [data-map-retry]')?.addEventListener('click', () => void openMapPlace(providerId, resume, { preserveViewport, name }));
    };
    if (cached) {
        void showPlace(id, activity, false, '', cached);
        focusMapPlace(cached, true, preserveViewport);
    } else loading();
    const body = $('#modal .dialog-body');
    try {
        const { place: record } = await fetchPlace(cached?.city||state.city, providerId, undefined, { priority: 'interactive' });
        if (!current() || !$('#modal').open || $('#modal .dialog-body') !== body) return;
        if (record !== cached) {
            const scrollTop = body.scrollTop;
            await showPlace(id, activity, false, '', record);
            $('#modal .dialog-body').scrollTop = scrollTop;
        }
        focusMapPlace(record, true, preserveViewport);
    } catch (error) {
        if (!current() || !$('#modal').open || $('#modal .dialog-body') !== body) return;
        if (cached) toast(error.message); else loading(error.message);
    }
}

function currentWeatherModel() {
    const date = state.days.find(d => d.day === day)?.date;
    return weatherModel({ ...state, rows: schedule(state, day) }, day, selected, placeForView, weatherPreferences.get(state.id + ':' + date));
}
function updateWeatherUI() {
    const model = currentWeatherModel();
    for (const slot of document.querySelectorAll('[data-weather-slot]')) slot.innerHTML = weatherButton(model, weatherClient.current);
    const panel = document.getElementById('weather-panel');
    if (weatherOpen && panel?.open) {
        const focused = document.activeElement?.id;
        const scroll = panel.querySelector('.weather-content')?.scrollTop || 0;
        panel.innerHTML = weatherPanel(model, weatherClient.current, weatherBrowse, { canAdjust: false });
        panel.querySelector('.weather-content').scrollTop = scroll;
        if (focused === 'weather-location') panel.querySelector('#weather-location')?.focus({ preventScroll: true });
    }
}
function syncWeather() {
    void weatherClient.select(currentWeatherModel().input);
    updateWeatherUI();
}
function openWeather() {
    let panel = document.getElementById('weather-panel');
    if (!panel) {
        panel = document.createElement('dialog'); panel.id = 'weather-panel';
        panel.setAttribute('aria-labelledby', 'weather-title');
        panel.addEventListener('close', () => { weatherOpen = false; });
        document.body.appendChild(panel);
    }
    weatherOpen = true;
    panel.innerHTML = weatherPanel(currentWeatherModel(), weatherClient.current, weatherBrowse, { canAdjust: false });
    if (!panel.open) panel.showModal();
    syncWeather();
}
document.addEventListener('change', e => {
    if (e.target.id !== 'weather-location') return;
    weatherPreferences.set(state.id + ':' + state.days.find(d => d.day === day).date, e.target.value);
    weatherBrowse = false; syncWeather();
});
function detail(id, showExpenses = false) { const a = state.activities.find(a => a.id === id); if (a) {
    ++mapPickSequence;clearFocusedMapPlace();void showPlace(a.place, a, showExpenses);
} }
async function showPlace(id, activity = null, showExpenses = false, savedDate = '', freshRecord = null) {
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
    const expensePanel = readonly ? '' : `<section id="place-expenses" data-place="${esc(id)}" data-activity="${esc(activity?.id || '')}" aria-labelledby="place-expenses-title" tabindex="-1">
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
        const row = activity && schedule(state, activity.day).find(a => a.id === activity.id);
        const scrollTop = refresh ? $('#modal .dialog-body').scrollTop : 0;
        const openPanel = refresh ? $('#place-expenses') : null;
        const assistantPanel = refresh ? $('#place-assistant') : null;
        const activeInPanel = openPanel?.contains(document.activeElement) ? document.activeElement : null;
        const panelTop = activeInPanel ? openPanel.getBoundingClientRect().top : null;
        const real = record?.provider === 'amap';
        const status = problem ? `<div class="place-detail-error" role="status">${esc(problem)} ${button(activity?'detail':'place-info','重新查询地点详情','重试','text-btn',activity?.id||id)}</div>` : '';
        const photo = real && !record.photos.length ? '' : placePhoto(p,real?record:null,providerId?'加载照片…':'示例地点');
        const planned = row ? `<p class="guide-plan"><b>行程安排</b> ${time(row.start)}–${time(row.end)} · ${activity.duration} 分钟${activity.arrangement?' · '+arrangementTypes[activity.arrangement.kind].label:''}</p>` : '';
        const core = real ? placeContentHTML(record,questionDate) : `<p class="detail-address">${esc(ref?.area||p.area||state.city)}</p><small class="guide-location">${providerId?'正在读取地点资料…':'示例地点'}</small>`;
        const backText = returnToChat ? '返回对话' : '返回';
        modal(record?.name || p.name, photo + status + core + planned + arrangementDetail(activity, row) + venueGuideHTML(p, state.city) + expensePanel,
          `<button class="secondary" data-action="close">${backText}</button>${readonly || activity?.done ? '' : activity ? button('edit','编辑安排','编辑安排','primary',activity.id) : button('add','排入行程','排入行程','primary',id)}`, mapFocus);
        $('#modal').classList.add('guide-dialog');
        $('#modal').classList.toggle('map-guide',mapFocus);
        if (real && mapFocus && record.location) {
            const alternate = document.createElement('button');
            alternate.type='button'; alternate.className='guide-text'; alternate.textContent='查看这一带的其他地点';
            alternate.onclick=()=>void pickMapPoint([record.location.longitude, record.location.latitude].join(','),true);
            $('#modal .guide-arrival')?.append(alternate);
        }
        if (openPanel) $('#place-expenses').replaceWith(openPanel);
        if (assistantPanel) $('#place-assistant')?.replaceWith(assistantPanel);
        mountPlaceAssistant($('#place-assistant'), {
            openChat: question => question ? assistantUI?.askAboutPlace({place_id:providerId,name:record?.name||p.name},question) : assistantUI?.open({type:'place',day:activity?.day||day,activity_id:activity?.id,place_id:providerId,name:record?.name||p.name}),
            routePlace:()=>{const resume=returnToChat;const scope=assistantUI?.getScope()||{type:'day',day};close({dismiss:true});void assistantNavigation.route(providerId,scope,resume||(()=>showPlace(id,activity)));},
            city: state.city, tripId: state.id, providerId, name: record?.name || p.name,
            mapSuggestions: (pois, origin) => markChatPlaces(pois, origin),
            prepareMap(poi) {
                returnToChat = null;
                close({dismiss:true});
                if (!mapFocus) { mapFocus=true; sheet='collapsed'; render({refresh:false}); }
                const target = poi===providerId ? record : livePlace('amap-'+poi);
                if (target) focusMapPlace(target,true);
                else if (poi) void fetchPlace(state.city,poi).then(({place})=>{if(document.querySelector('.travel-chat h2')?.textContent===place.name) focusMapPlace(place,true);}).catch(()=>{});
            },
            returnPlace: poi => { if (poi === providerId) void showPlace(id,activity); else void openMapPlace(poi); },
            showRecommendation: (poi,resume) => void openMapPlace(poi,resume),
        });
        if (real && !record.content.summary) void enrichSelectedCard(record,$('#modal .place-guide'));
        const hero=$('#modal img[data-place-photo]');
        if (hero) {
            const loaded=()=>hero.closest('figure')?.classList.add('photo-ready');
            if (hero.complete && hero.naturalWidth) loaded(); else hero.addEventListener('load',loaded,{once:true});
        }
        const body = $('#modal .dialog-body');
        body.scrollTop = scrollTop;
        if (panelTop !== null) body.scrollTop += openPanel.getBoundingClientRect().top - panelTop;
        activeInPanel?.focus({ preventScroll: true });
    };
    renderDetails(freshRecord || cached);
    if (showExpenses) {
        $('#place-expenses')?.focus({ preventScroll: true });
        $('#place-expenses')?.scrollIntoView({ block: 'start' });
    }
    if (freshRecord) return;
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
    if (e.target.closest('.guide-dialog')) { e.target.closest('figure')?.remove(); return; }
    const figure = e.target.closest('.detail-image');
    figure.querySelector('.photo-open').hidden = true;
    figure.querySelector('figcaption').hidden = true;
    figure.querySelector('[data-photo-fallback]').hidden = false;
}, true);
const inputClock = value => !value ? undefined : /^\d{2}:\d{2}$/.test(value) ?
    Number(value.slice(0, 2)) * 60 + Number(value.slice(3)) : NaN;

function activityBack(placeId, activityId = null) {
    return { trip: state.id, place: placeId, activity: activityId };
}

function edit(id, fromDetail = false) {
    const a = state.activities.find(a => a.id === id);
    if (!a || a.done || readonly) return;
    openActivityForm(a.place, a, fromDetail ? activityBack(a.place, a.id) : null);
}

function openActivityForm(id, activity = null, returnTo = null) {
    const p = placeForView(id);
    if (!p) { toast('请先选择地点'); return; }
    const editing = !!activity;
    const formId = editing ? 'edit-form' : 'add-form';
    const cancel = returnTo && !editing ? button('close', '返回地点详情', '返回详情', 'secondary') :
        '<button class="secondary" data-action="close">取消</button>';
    const title = editing ? `编辑 · ${p.name}` : '排入行程';
    const stay = Math.max(15, activity?.duration ?? p.duration ?? 60);
    modal(title, `${editing ? '' : `<div class="place-confirm">${placeIdentity(p)}</div>`}
      <form class="activity-form" id="${formId}" data-id="${esc(activity?.id || id)}" data-trip="${esc(state.id)}" data-version="${state.version}">
        <div class="edit-row">
          <label class="field">${editing ? '安排在哪一天' : '选择日期'}<select name="day">${state.days.map(d => `<option value="${d.day}" ${d.day === (activity?.day ?? day) ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label>
          <div class="field" data-stay-field>停留时长<div class="stay-inputs"><label>小时<select name="duration_hours">${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === Math.floor(stay / 60) ? 'selected' : ''}>${h}</option>`).join('')}</select></label><label>分钟<input name="duration_minutes" type="number" min="0" max="59" step="1" value="${stay % 60}" required></label></div></div>
        </div>
        ${arrangementFields(activity, editing)}
        <label class="field" data-position-field>当日位置<select name="position"></select></label>
        <p class="source-note" data-position-note></p>
        <fieldset class="incoming-route" data-incoming-route hidden><legend>从上一站怎么过来？</legend><p data-route-from></p><div class="route-mode-grid">${[['walking', '步行'], ['cycling', '骑行'], ['transit', '公交／地铁'], ['driving', '打车／驾车']].map(([value, label]) => `<label><input type="radio" name="travel_mode" value="${value}" ${activity?.travel_mode === value || activity?.travel_mode === 'auto' && value === 'walking' ? 'checked' : ''}><span><strong>${label}</strong><small data-route-option="${value}">正在查询…</small></span></label>`).join('')}</div><label class="field" data-bike-fare hidden>共享单车预算（元 / 人，可选）<input name="bike_fare" type="number" min="0" max="1000" step="0.01" inputmode="decimal" value="${activity?.bike_fare ?? ''}" placeholder="按扫码页收费填写"><span class="small muted">平台与城市计费不同；留空则列为待核验。</span></label><p class="small muted" data-route-disclaimer>到达时间按上一站离开后估算；费用为参考值。</p></fieldset>
        ${editing ? '<button type="button" class="danger" data-action="delete" data-id="' + esc(activity.id) + '">移除这一站</button>' : ''}
      </form>`,
      cancel + `<button class="primary" type="submit" form="${formId}">${editing ? '保存修改' : '确认排入'}</button>`, returnTo);
    syncActivityForm($('#' + formId));
}

const routePreviewTimers = new WeakMap();
function queueIncomingRoutePreview(form) {
    clearTimeout(routePreviewTimers.get(form));
    routePreviewTimers.set(form, setTimeout(() => refreshIncomingRoutePreview(form), 240));
}
async function refreshIncomingRoutePreview(form) {
    if (!form.isConnected || form.dataset.trip !== state.id) return;
    const editing = form.id === 'edit-form', kind = form.elements.arrangement_type.value;
    const next = clone(state), id = form.dataset.id;
    if (editing) next.activities = next.activities.filter(a => a.id !== id);
    const target = { id: 'preview', place: editing ? state.activities.find(a => a.id === id)?.place : id,
        day: Number(form.elements.day.value), duration: 60,
        locked: kind === 'station_arrival' || kind === 'station_departure',
        arrangement: kind ? { kind } : undefined };
    insertActivities(next, [target], form.elements.position.disabled ? '' : form.elements.position.value);
    const rows = next.activities.filter(a => a.day === target.day);
    const previous = rows[rows.findIndex(a => a === target) - 1];
    const box = form.querySelector('[data-incoming-route]');
    box.hidden = !previous;
    box.querySelectorAll('input[name="travel_mode"]').forEach(input => { input.disabled = !previous; input.required = !!previous; });
    const bikeSelected = !!previous && form.querySelector('input[name="travel_mode"][value="cycling"]')?.checked;
    form.querySelector('[data-bike-fare]').hidden = !bikeSelected;
    form.elements.bike_fare.disabled = !bikeSelected;
    if (!previous) return;
    const stamp = String(Date.now()) + Math.random();
    form.dataset.routePreview = stamp;
    const prefix = {...next,activities:rows.slice(0,rows.indexOf(target))};
    box.querySelector('[data-route-from]').textContent = '正在核对上一站的离开时间…';
    await ensureRoutes(prefix);
    if (!form.isConnected || form.dataset.routePreview !== stamp || form.dataset.trip !== state.id) return;
    const previousRow = schedule(prefix,target.day).find(a=>a.id===previous.id);
    const priorPlace = placeForView(previous.place);
    box.querySelector('[data-route-from]').textContent = `上一站：${priorPlace?.name || '地点'} · 预计 ${time(previousRow?.end)} 离开`;
    for (const slot of box.querySelectorAll('[data-route-option]')) slot.textContent = '正在查询…';
    const originRef = state.place_refs[previous.place], targetRef = state.place_refs[target.place] || placeForView(target.place);
    await Promise.all([originRef, targetRef].filter(ref => ref?.providerId && !livePlace(ref.id)).map(ref =>
        fetchPlace(state.city, ref.providerId).catch(() => null)));
    if (!form.isConnected || form.dataset.routePreview !== stamp) return;
    const eventTime = inputClock(form.elements.event_time.value), latest = inputClock(form.elements.latest_arrival.value);
    const limit = kind && Number.isInteger(eventTime) ? arrivalLimit({ arrangement: {
        kind, event_time: eventTime, latest_arrival: Number.isInteger(latest) ? latest : undefined,
        buffer_minutes: Number(form.elements.return_buffer.value),
    }, fixed: eventTime, locked: true }) : null;
    const departure = previousRow?.end;
    const modes = ['walking', 'cycling', 'transit', 'driving'];
    await Promise.all(modes.map(async mode => {
        const slot = box.querySelector(`[data-route-option="${mode}"]`);
        const query = routeQuery(next, previous, { ...target, travel_mode: mode }, departure);
        const result = query ? await fetchRoute(query) : null;
        if (!form.isConnected || form.dataset.routePreview !== stamp) return;
        const leg = result?.alternatives?.find(option => option.minutes != null);
        if (!leg || !Number.isInteger(departure)) {
            slot.textContent = !Number.isInteger(departure) ? '上一站离开时间待核验' : result?.message || '路线暂不可用';
            return;
        }
        const eta = departure + leg.minutes;
        const bikeFare = Number(form.elements.bike_fare.value);
        const fare = mode === 'cycling' ? form.elements.bike_fare.value !== '' && Number.isFinite(bikeFare) ?
            ` · ¥${bikeFare.toFixed(2)}/人（手填预算）` : ' · 单车费用扫码核验' :
            leg.fare?.amount != null ? ` · ${leg.fare.amount === 0 ? '免费' : `约 ¥${(leg.fare.amount / (leg.fare.scope === 'group' ? state.party : 1)).toFixed(1)}/人`}` : ' · 费用待核验';
        const verdict = limit == null ? '' : eta > limit ? ' · 晚于最晚到达' :
            Number.isInteger(eventTime) && eta > eventTime ? ' · 晚于计划但仍可到达' : ' · 可按时到达';
        slot.textContent = `约 ${leg.minutes} 分钟 · ${time(eta)} 到${fare}${verdict}`;
        slot.classList.toggle('route-too-late', limit != null && eta > limit);
    }));
}

function syncActivityForm(form) {
    const fields = form.elements;
    const kind = fields.arrangement_type.value;
    const type = arrangementTypes[kind];
    const arrival = kind === 'station_arrival', departure = kind === 'station_departure';
    const editing = form.id === 'edit-form';
    const fixed = form.querySelector('[data-fixed-fields]');
    fixed.hidden = fixed.disabled = !type;
    if (type) {
        form.querySelector('[data-event-label]').textContent = type.timeLabel;
        form.querySelector('[data-deadline-field]').hidden = fields.latest_arrival.disabled = !type.deadlineLabel;
        form.querySelector('[data-deadline-label]').textContent = (type.deadlineLabel || '最晚到达') + '（选填）';
    }
    form.querySelector('[data-buffer-field]').hidden = fields.return_buffer.disabled = !departure;
    fields.return_buffer.required = departure;
    form.querySelector('[data-stay-field]').hidden = departure;
    fields.duration_hours.disabled = fields.duration_minutes.disabled = departure;

    const choosePosition = !arrival && !departure && (editing || !!type);
    form.querySelector('[data-position-field]').hidden = fields.position.disabled = !choosePosition;
    const cycling = form.querySelector('input[name="travel_mode"][value="cycling"]')?.checked;
    form.querySelector('[data-bike-fare]').hidden = !cycling;
    fields.bike_fare.disabled = !cycling;
    form.querySelector('[data-planned-start]').hidden = fields.planned_start.disabled = !!type;
    if (form.dataset.positionDay !== fields.day.value) {
        const existing = editing && state.activities.find(a => a.id === form.dataset.id);
        const rows = state.activities.filter(a => a.day === Number(fields.day.value));
        const currentIndex = rows.findIndex(a => a.id === existing?.id);
        const slots = Array.from({ length: rows.length + (currentIndex < 0 ? 1 : 0) }, (_, i) =>
            `<option value="${i}" ${i === currentIndex ? 'selected' : ''}>第 ${i + 1} 站</option>`);
        fields.position.innerHTML = '<option value="">自动安排</option>' + slots.join('');
        form.dataset.positionDay = fields.day.value;
    }
    form.querySelector('[data-position-note]').textContent = arrival ? '到达车站自动排第一站；停留时长用于预留出站时间。' :
        departure ? '返程车站自动排最后一站；最晚到站取发车减缓冲与另填时间中较早者。' :
            type ? '“自动安排”放在当天末尾、返程车站之前。若晚于计划时间但不晚于最晚到达，可继续安排。' :
                '“自动安排”放在当天末尾、返程车站之前。保存后会重算交通与时间。';
    const preview = form.querySelector('[data-arrangement-preview]');
    preview.hidden = !departure;
    if (departure) {
        const eventTime = inputClock(fields.event_time.value);
        const buffer = fields.return_buffer.valueAsNumber;
        const latest = inputClock(fields.latest_arrival.value);
        const cutoff = stationCutoff({ event_time: eventTime, buffer_minutes: buffer, latest_arrival: latest });
        preview.textContent = Number.isInteger(cutoff) && cutoff >= 0 && buffer >= 1 ?
            `按当前输入，最晚 ${time(cutoff)} 到站` : '填好发车时间和缓冲后，显示当天的最晚到站时间。';
    }
    queueIncomingRoutePreview(form);
}

function applyActivityFields(activity, form) {
    const kind = form.get('arrangement_type');
    activity.day = Number(form.get('day'));
    activity.duration = Number(form.get('duration_hours')) * 60 + Number(form.get('duration_minutes'));
    if (kind) {

        Object.assign(activity, makeArrangement(kind, inputClock(form.get('event_time')), inputClock(form.get('latest_arrival')),
            Number(form.get('return_buffer')), String(form.get('lock_reason') || '').trim()));

        delete activity.planned_start;
        return;
    }
    if (activity.arrangement) {
        delete activity.arrangement;
        delete activity.fixed;
        delete activity.reason;
    }
    activity.locked = false;
    {
        const planned = inputClock(form.get('planned_start'));
        if (planned !== undefined) activity.planned_start = planned;
        else delete activity.planned_start;
    }
    if (!kind && !activity.locked) delete activity.fixed;
}

function insertActivities(next, activities, requestedPosition = '') {
    const a = activities[0], indices = next.activities.flatMap((item, i) => item.day === a.day ? [i] : []);
    const last = next.activities[indices.at(-1)];
    const endsDay = last?.arrangement?.kind === 'station_departure';
    let position = indices.length - Number(!!endsDay);
    if (requestedPosition !== '') position = Number(requestedPosition);
    if (a.arrangement?.kind === 'station_arrival') position = 0;
    if (a.arrangement?.kind === 'station_departure') position = indices.length;
    next.activities.splice(indices[position] ?? (indices.length ? indices.at(-1) + 1 : next.activities.length), 0, ...activities);
}

async function saveActivityForm(element, form) {
    if (element.dataset.trip !== state.id || Number(element.dataset.version) !== state.version) {
        toast('行程已更新，请重新打开安排表单。');
        return;
    }
    const next = clone(state), id = element.dataset.id, editing = element.id === 'edit-form';
    const a = editing ? next.activities.find(a => a.id === id) : { id: newId(), place: id };
    if (!a || a.done || !ensurePlaceReference(a.place, next)) return;
    try { applyActivityFields(a, form); }
    catch (error) { toast(error.message); return; }
    if (form.get('travel_mode')) {
        a.travel_mode = String(form.get('travel_mode'));
        a.route_choice = 0;
        if (a.travel_mode === 'cycling' && form.get('bike_fare') !== '') a.bike_fare = Number(form.get('bike_fare'));
        else delete a.bike_fare;
    }
    const children = editing ? next.activities.filter(x=>x.parent_activity_id===a.id) : [];
    children.forEach(c=>c.day=a.day);
    if(a.parent_activity_id && next.activities.find(x=>x.id===a.parent_activity_id)?.day!==a.day) delete a.parent_activity_id;
    if (editing) next.activities = next.activities.filter(item => item.id !== id && !children.some(c=>c.id===item.id));
    const parent = !a.arrangement && findParentActivity(next,livePlace(a.place)||placeForView(a.place),a.day,groupingPlaces(livePlace(a.place)));
    if(parent) insertActivity(next,a,livePlace(a.place)||placeForView(a.place),groupingPlaces(livePlace(a.place)));
    else insertActivities(next, [a,...children], form.get('position') || '');
    if(parent && children.length) next.activities.splice(next.activities.indexOf(a)+1,0,...children);
    next.activities=next.days.flatMap(d=>arrangeGroups(next.activities.filter(x=>x.day===d.day)));
    if (!await commit(next, { origin: element })) return;
    if (!editing) {
        const nextBatch = batchQueue.shift();
        finishPlaceAdd([a]);
        if (nextBatch) openActivityForm(nextBatch);
        return;
    }
    day = a.day;
    selected = a.id;
    if (mapFocus) mapStopToReveal = a.id;
    render({ refresh: false });
    close();
    toast('修改已保存，地图与行程已同步。');
}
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
    const p = pending, activity = state.activities.find(a => a.id === id), before = schedule(state, activity.day), after = schedule(p.next, activity.day);
    const diff = differences(state, p.next, activity.day), changed = diff.filter(d => d.kind !== '保留'), kept = diff.filter(d => d.kind === '保留');
    const oldCost = costs(state), newCost = costs(p.next);
    modal('多留一会儿，怎么安排？', `<p class="proposal-intro"><strong>${place(activity.place).name}</strong> 多留 ${minutes} 分钟。<br>先看看变化，再决定。</p>${p.rest ? `<div class="strategy">${['shorten', 'remove'].map((value, i) => `<button type="button" class="${strategy === value ? 'active' : ''}" aria-pressed="${strategy === value}" data-action="strategy" data-id="${value}">${i ? '取消休息点' : '保留一些休息'}</button>`).join('')}</div>` : ''}<div class="summary-grid"><div>当天结束<strong>${time(before.at(-1)?.end)} → ${time(after.at(-1)?.end)}</strong></div><div>交通参考 / 人<strong>${oldCost.transport === newCost.transport ? '不变' : `${newCost.transport > oldCost.transport ? '+' : ''}¥${Math.round((newCost.transport - oldCost.transport) * 100) / 100}`}</strong></div></div>${p.errors.length ? `<div class="notice error" role="alert">${p.errors.map(esc).join('<br>')}</div>` : ''}<div class="change-list"><h3>这几处会改变 <span>${changed.length}</span></h3>${changed.map(({ a, b, kind }) => `<div class="diff-item"><span class="status">${kind}</span><div><strong>${place((b || a).place).name}</strong><p>${b ? `<del>${time(a?.start)}–${time(a?.end)}</del><br>${time(b.start)}–${time(b.end)} · ${b.duration} 分钟` : '从当天移除'}</p></div></div>`).join('')}</div><details class="kept"><summary>${kept.length} 项保持不变</summary>${kept.map(({ a }) => `<p>${a.locked ? icon('lock') : icon('check')} ${place(a.place).name} · ${time(a.start)}–${time(a.end)}</p>`).join('')}</details><button class="text-btn" data-action="conditions">修改额外停留时长</button><details class="kept"><summary>数据与规则说明</summary><p>基于修改 v${p.base_version}，接受前不会改变当前行程。固定预约与已完成事项受保护。</p><p>${after.some(a => a.uncertain) ? '部分交通尚未取得，时间待定。' : '交通时间为估算。'}开放时间仍需确认；交通金额仅供参考，当前为规则调整，尚未接入 AI。</p></details>`, `<button class="secondary" data-action="keep">保留原计划</button><button class="primary" data-action="accept" ${p.errors.length ? 'disabled' : ''}>接受调整</button>`);
}
async function performUndo() { if (!undo) {
    toast('暂无可撤回的修改');
    return;
} if (undo.expected !== state.version) {
    toast('行程已更新，不能覆盖后续修改');
    return;
} const next={ ...undo.state, version: state.version + 1 };let saved=false;
    try{await writeSavedTripCoordinated(localStorage,next,null,lastSavedVersion);state=next;undo=null;lastSavedVersion=state.version;saved=true;}
    catch(error){toast('撤回未保存，原行程保留。'+error.message);}
    if ($('#modal').dataset.panel === 'more') showMore(moreMenuPosition());
    else close();
    render(); if (saved)
    toast('已恢复上一步；这是单次撤回，行程修改号继续增加。'); }
function help() { modal('先走完一次小旅行', `<p>可以新建不同城市和天数的行程，在“候选地点”按城市搜索高德真实地点，查看详情后手动加入某天。</p><ol class="small"><li>新建会保留旧计划，可从“更多 → 我的本机行程”切换。</li><li>旧版成都计划会迁移，并保留原本的停留、锁定和修改号。</li><li>排入地点时先选从上一站来的交通方式，查看预计到达时间。已锁定事项不能直接改时间、交通和顺序；其他修改仍按其最晚到达时限核对。</li><li>解锁后可编辑，保存不会自动重新锁定；需要时可在地点详情中自行锁定。</li><li>旅行助手支持同一天局部多站调整，先预览，再接受；更多中可保持天数整体改期。</li></ol><div class="notice">行程保存在当前浏览器和网址。当前仅支持撤回上一次修改，修改号不是完整历史版本。只读分享仅供查看；副本链接可另存后独立编辑。两种链接都不含账目或个人预算，后续修改不自动同步。</div>`, `<button class="primary" data-action="close">开始体验</button>`); }
async function share() {
    const current = state;
    const [viewCode, copyCode] = await Promise.all([encodeShare(state, 'view'), encodeShare(state, 'copy')]);
    if (state !== current) { toast('行程已更新，请重新生成分享链接'); return; }
    const base = location.origin + location.pathname + '#share=';
    modal('分享行程', `<p>分享生成链接时的行程版本，不包含账目、分摊或个人预算。后续修改不会自动更新链接。</p>
      <section class="share-choice"><h3>只读分享</h3><p>对方可查看行程。</p><label class="field">只读链接<input readonly id="share-view-url" value="${esc(base + viewCode)}"></label>${button('copy-link', '复制只读链接', '复制只读链接', 'secondary', 'share-view-url')}<p id="share-view-url-status" class="small" role="status"></p></section>
      <section class="share-choice"><h3>可编辑副本</h3><p>对方保存后独立编辑，不影响你的行程。</p><label class="field">副本链接<input readonly id="share-copy-url" value="${esc(base + copyCode)}"></label>${button('copy-link', '复制副本链接', '复制副本链接', 'secondary', 'share-copy-url')}<p id="share-copy-url-status" class="small" role="status"></p></section>`, '<button class="primary" data-action="close">完成</button>');
}
$('#app').addEventListener('input', e => { if (e.target.id === 'search')
    searchQuery = e.target.value; });
document.addEventListener('click', async (e) => { const el = e.target.closest('[data-action]'); if (!el)
    return; const { action, id } = el.dataset;
    if (action.startsWith('weather-')) {
        if (action === 'weather-open') openWeather();
        if (action === 'weather-close') document.getElementById('weather-panel')?.close();
        if (action === 'weather-day') { day = +id; weatherBrowse = false; render(); }
        if (action === 'weather-browse') { weatherBrowse = true; updateWeatherUI(); }
        if (action === 'weather-cancel') weatherClient.cancel();
        if (action === 'weather-refresh') void weatherClient.select(currentWeatherModel().input, { force: true });
        return;
    }

if (['tab','day','new','reset'].includes(action) && !el.closest('#modal') && $('#modal').open && $('#modal').classList.contains('map-guide')) close({dismiss:true});
if (document.querySelector('.travel-chat') && ['tab','day','new','reset'].includes(action)) closePlaceChat(); if (readonly && ['batch-add', 'edit-time', 'edit', 'delete', 'add', 'extend', 'new', 'reset', 'accept', 'budget', 'unlock', 'relock', 'favorite', 'rain', 'move', 'confirm-unlock', 'travel-mode', 'route-choice', 'expense', 'day-windows', 'day-times'].includes(action)) {
    toast('这是只读快照，请先复制。');
    return;
} if (action === 'places-filter') { placesFilter = id; render(); }
if(action==='reschedule'){if(readonly)return;modal('旅行改期',`<p>当前 ${esc(state.days[0].date)} 至 ${esc(state.days.at(-1).date)}，共 ${state.days.length} 天。新日期保持天数、各站停留和时间安排；消费账目的真实日期和金额保留。</p><form id="reschedule-form" data-trip="${esc(state.id)}" data-version="${state.version}"><label class="field">新的出发日期<input type="date" name="start" value="${esc(state.days[0].date)}" required></label><p class="notice">改期会使旧调整预览失效，并重新查询天气和交通。请自行核对预约、酒店和车票日期；本操作不会更改真实订单。</p><p data-date-range></p></form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="reschedule-form">确认改期</button>');const f=$('#reschedule-form');f.addEventListener('input',()=>{try{const n=rescheduleTrip(state,f.elements.start.value);f.querySelector('[data-date-range]').textContent=n.days[0].date+' 至 '+n.days.at(-1).date+'，共 '+n.days.length+' 天';}catch{}});return;}
if (action === 'photo-view') {
    const photo = el.querySelector('img[data-place-photo]');
    if (!photo || photo.hidden || !photo.complete || !photo.naturalWidth) return;
    const viewer = $('#photo-viewer');
    viewer.querySelector('img').src = photo.currentSrc || photo.src;
    viewer.querySelector('img').alt = photo.alt;
    viewer.showModal();
    return;
}
if (action === 'photo-close') { $('#photo-viewer').close(); return; }
if (action === 'delete-expense' && !readonly) { confirmExpenseDeletion(el); return; }
if (action === 'confirm-delete-expense' && !readonly) { deleteExpenseRecord(el); return; }
if (action === 'delete-trip' && !readonly) { confirmTripDeletion(id); return; }
if (action === 'confirm-delete-trip' && !readonly) { deleteTripRecord(el); return; }
if (action === 'day-windows' || action === 'day-times') { dayWindowsForm(); return; }
if (action === 'clear-day-window' || action === 'clear-day-windows') {
    const form = $('#day-windows-form');
    if (form) for (const input of form.querySelectorAll('input[data-trip-time]')) {
        if (action === 'clear-day-windows' || input.dataset.day === id) input.value = '';
    }
    return;
}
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
    modal('这段交通暂未更新', `<p>${esc(a?.leg?.refresh_message || a?.leg?.message || '暂时无法取得路线，可以重试或切换交通方式。')}</p>`, `<button class="secondary" data-action="close">返回</button><button class="primary" data-action="retry-route-dialog">重新查询</button>`);
}
if (action === 'retry-route-dialog') { close(); expireRouteCache(); routeRevision = ''; await refreshRoutes(true); }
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
    modal('逐站排入', `<p>已选 ${choices.length} 个地点。请选日期；接下来逐站设置停留和从上一站来的交通方式。</p><ul class="place-confirm-list">${choices.map(p => '<li>' + placeIdentity(p) + '</li>').join('')}</ul><form id="batch-form"><label class="field">日期<select name="day">${state.days.map(d => `<option value="${d.day}" ${d.day === day ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="batch-form">逐站设置</button>`);
}
if (action === 'edit-time') editTime(id); if (action === 'locked-time') {
    const a = state.activities.find(a => a.id === id);
    if (a) detail(id);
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
    try{const feedback = await mapControl(id);if (feedback) toast(feedback);}catch(err){toast(err.message);openLocationPanel({onPickMap:pickManualLocation});}
} if (action === 'map-retry')
    retryMap(); if (action === 'sheet') {
    sheet = id === 'collapsed' ? 'collapsed' : sheet === 'half' ? 'expanded' : 'half';
    render();
} if (action === 'move') {
    const grouped=state.activities.find(a=>a.id===id);
    if(grouped?.parent_activity_id){toast('这是景区内安排，请编辑时间；移动景区会一起移动。');return;}
    if(state.activities.some(a=>a.day===day&&a.parent_activity_id)){
        const n=clone(state),groups=activityGroups(n.activities.filter(a=>a.day===day)),index=groups.findIndex(g=>g[0].id===id),to=index+(el.dataset.direction==='up'?-1:1);
        if(!groups[to]){toast('已经是当天的第一组或最后一组');return;}
        if([...groups[index],...groups[to]].some(a=>a.done)){toast('已完成事项与固定安排不能移动');return;}
        [groups[index],groups[to]]=[groups[to],groups[index]];n.activities=n.days.flatMap(d=>d.day===day?groups.flat():n.activities.filter(a=>a.day===d.day));
        if(await commit(n))toast('已连同景区内安排一起移动');return;
    }
    const n = clone(state), idx = n.activities.findIndex(a => a.id === id), a = n.activities[idx], same = n.activities.map((a, i) => a.day === day ? i : -1).filter(i => i >= 0), pos = same.indexOf(idx), to = same[pos + (el.dataset.direction === 'up' ? -1 : 1)];
    if (to === undefined) {
        toast('已经是当天的第一站或最后一站');
        return;
    }
    if (a.done || n.activities[to].done) {
        toast('已完成事项不能移动');
        return;
    }
    [n.activities[idx], n.activities[to]] = [n.activities[to], n.activities[idx]];
    if (await commit(n))
        toast('顺序已更新，新增交通可能待核验。');
} if (action === 'routes-retry') {
    expireRouteCache(); routeRevision = ''; await refreshRoutes(true);
} if(action==='optimize-day'){
    void assistantUI?.open({type:'day',day},'帮我优化第'+day+'天的景点顺序，保留全部地点、停留、景区内分组和固定安排。');return;
} if (action === 'travel-mode' || action === 'route-choice') {
    el.closest('details')?.removeAttribute('open');
    const next = clone(state), a = next.activities.find(x => x.id === id);
    if (!a || a.done || readonly) return;
    if (action === 'travel-mode') { a.travel_mode = el.dataset.mode; a.route_choice = 0; if (a.travel_mode !== 'cycling') delete a.bike_fare; }
    else a.route_choice = Number(el.dataset.choice);
    await commit(next);
} if (action === 'detail')
    detail(id, el.hasAttribute('data-show-expenses')); if (action === 'expense') expenseForm(id, el.dataset.activity);
if (action === 'edit')
    edit(id, !!el.closest('#modal')); if (action === 'extend')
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
    next.activities.forEach(a=>{if(a.parent_activity_id===id)delete a.parent_activity_id;});
    if (await commit(next)) {
        close({ dismiss: true });
        toast('已移除；可撤回。');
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
    if(!await prepareGrouping(livePlace(id)))return;
    openActivityForm(id, null, el.closest('#modal') ? activityBack(id) : null);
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
    const input = document.getElementById(id);
    const copied = await copyInputText(input, { returnFocus: el });
    const message = copied ? '已复制，可直接粘贴分享' : '自动复制失败，请长按上方链接手动复制';
    const status = document.getElementById(id + '-status');
    if (status) status.textContent = message;
    toast(message);
} if (action === 'copy') {
    if (!readonly || shareMode !== 'copy') return;
    try {
        const next = editableCopy(state);
        writeSavedTrip(localStorage, next, null, null);
        state = next; readonly = false; shareMode = null; undo = null; lastSavedVersion = 1; storageOK = true;
        history.replaceState(null, '', location.pathname);
        openTripView(); render(); hydratePlaces();
        toast('已保存为独立行程，可以开始编辑和记账。');
    } catch (error) { toast('副本未保存：' + error.message); }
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
} if (action === 'convert-sample' && !readonly) {
    void openSampleConversion();
} if (action === 'reload') {
    location.reload();
} if (action === 'export-storage') {
    const data = Object.fromEntries(['manxing-trips-v2','manxing-prototype-v1','manxing-prototype-v1-undo'].map(key => [key, localStorage.getItem(key)]));
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = '慢行-原始存档备份.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
} if (action === 'reset') {
    starterTripForm();
} if (action === 'confirm-reset' && !readonly) {
    void submitStarter();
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
    const form = e.target.closest('.activity-form');
    if (form) { syncActivityForm(form); return; }
    if (e.target.closest('#expense-form')) {
        $('#modal .form-feedback').textContent = '';
        return;
    }
    if (!e.target.matches('#time-form input[data-trip-time]')) return;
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
} if(f.id==='reschedule-form'){
    if(f.dataset.trip!==state.id||Number(f.dataset.version)!==state.version){toast('行程已更新，请重新打开改期');return;}
    try{const next=rescheduleTrip(state,String(form.get('start')));if(await commit(next,{origin:f,reschedule:true})){routeRevision='';pending=null;close({dismiss:true});render();toast('旅行已改期，请核对预约与车票；账目日期保留。');}}catch(error){toast(error.message);}return;
} if (f.id === 'day-times-form') {
    if (f.dataset.trip !== state.id || Number(f.dataset.version) !== state.version) { toast('行程已改变，请重新打开每日时间'); return; }
    const next = clone(state);
    const minutes = value => value ? Number(value.slice(0,2))*60+Number(value.slice(3)) : null;
    next.days = next.days.map(d => ({...d, start: minutes(String(form.get('start-'+d.day))), end: form.get('end-'+d.day) ? minutes(String(form.get('end-'+d.day))) : f.querySelector('[name="end-'+d.day+'"]').dataset.midnight === 'true' ? 1440 : null}));
    if (!isTrip(next)) { toast('请检查每日时间，结束时间须晚于开始时间，也可以留空'); return; }
    if (await commit(next)) { close({dismiss:true}); toast('每日时间已保存'); }
    return;
} if (f.id === 'day-windows-form') {
    if (f.dataset.trip !== state.id || Number(f.dataset.version) !== state.version) { toast('行程已更新，请重新打开每日时段设置。'); return; }
    try {
        const windows = state.days.map(d => ({ start: inputClock(form.get(`start_${d.day}`)) ?? null, end: inputClock(form.get(`end_${d.day}`)) ?? null }));
        const next = updateDayWindows(state, windows);
        if (await commit(next, { origin: f })) { close(); toast('每日时段已保存；留空的边界不再限制安排。'); }
    } catch(error) { toast(error.message); }
    return;
} if (f.id === 'sample-conversion-form') {
    try {
        if (conversionDraft?.source.id !== state.id || conversionDraft.source.version !== state.version) throw Error('原行程已改变，请重新核对');
        const mappings = Object.fromEntries(conversionDraft.ids.map(id => {
            const selected = form.get('place-' + id);
            return [id, selected === 'skip' ? 'skip' : conversionDraft.options[id]?.find(p => p.provider_id === selected)];
        }));
        const next = convertSampleTrip(conversionDraft.source, mappings, String(form.get('date')));
        openNewTrip(next);
    } catch (error) { toast(error.message); }
    return;
} if (f.id === 'expense-form') {
    saveExpense(f, form);
    return;
} if (f.id === 'search-form') {
    runSearch(String(form.get('query') || ''));
    return;
} if (f.id === 'batch-form') {
    batchQueue = [...checkedPlaces];
    day = Number(form.get('day'));
    const first = batchQueue.shift();
    if (first) openActivityForm(first);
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
} if (f.id === 'edit-form' || f.id === 'add-form') {
    await saveActivityForm(f, form);
    return;
} if (f.id === 'conditions-form')
    showProposal(f.dataset.id, +form.get('minutes')); if (f.id === 'budget-form') {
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
installTimePicker({ getState: () => state });
render();
hydratePlaces();
const assistantNavigation=installAssistantNavigation({getContext:()=>({trip:state,day}),toast});
async function pickManualLocation(){
    const resume=!!document.querySelector('.travel-chat');assistantUI?.close();mapFocus=true;sheet='collapsed';render({refresh:false});
    try{return await pickLocationOnMap();}finally{if(resume)await assistantUI?.open();}
}
document.addEventListener('manxing-location-options',()=>openLocationPanel({onPickMap:pickManualLocation}));
assistantUI=installTravelAssistant({
    getContext:()=>entryMode?null:{trip:clone(readonly?state:readSavedTrip(localStorage,state.id)||state),day,readonly},
    prepare:()=>{close({dismiss:true});clearChatRoute();},toast,
    pickLocation:pickManualLocation,
    recommend(pois,origin){if(!pois.length)return;if(!mapFocus){mapFocus=true;sheet='collapsed';render({refresh:false});}markChatPlaces(pois,origin);},
    async showPlace(id,resume){mapFocus=true;sheet='collapsed';render({refresh:false});await openMapPlace(id,resume);},
    async addPlace(id,resume){
        if(readonly){toast('只读行程不能添加地点');resume();return;}
        const tripId=state.id;const {place:record}=await fetchPlace(state.city,id,undefined,{priority:'interactive'});
        if(state.id!==tripId)return;
        if(!await prepareGrouping(record))return;
        close({dismiss:true});returnToChat=resume;openActivityForm('amap-'+id);
    },
    routePlace:(id,scope,resume)=>assistantNavigation.route(id,scope,resume),
    pickTopic:onPick=>assistantNavigation.pickPlace({title:'选择讨论地点',onPick:(p,a)=>onPick({type:'place',day:a?.day||day,activity_id:a?.id,place_id:p.provider_id,name:p.name})}),
    showRoute(block,resume){mapFocus=true;sheet='collapsed';render({refresh:false});returnToChat=resume;modal('路线 · '+block.to.name,`<p>${esc(block.from.name)} → ${esc(block.to.name)}</p><p class="assistant-metrics">约 ${esc(block.route.minutes)} 分钟</p><p class="small">关闭卡片可回到刚才的对话。</p>`,'',true);$('#modal').classList.add('map-guide');showChatRoute(block);},
    accept:acceptAssistantProposal,
});
async function acceptAssistantProposal(proposal,threadId,evidence=[]) {
    if(readonly){toast('只读行程不能修改');return false;}
    if(!navigator.locks){toast('当前浏览器不支持安全保存，请使用新版浏览器');return false;}
    return navigator.locks.request('manxing-trip-library',async()=>{
        try{
            const current=readSavedTrip(localStorage,proposal.trip_id);
            if(state.id!==proposal.trip_id)throw Error('请回到这份旅行后再接受');
            if(current?.accepted_proposals?.includes(proposal.id)){toast('这份建议已保存');return true;}
            const conversation=await updateThread(threadId,t=>t);
            const response=await fetch('/api/assistant/accept',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({proposal,current,memory_revision:conversation.memory.revision})});
            const result=await response.json();if(!response.ok||!result.ok)throw Error(result.message||'保存前复核未通过');
            const latest=readSavedTrip(localStorage,current.id),currentMemory=await updateThread(threadId,t=>t);
            if(latest.version!==current.version||currentMemory.memory.revision!==conversation.memory.revision)throw Error('行程或偏好已改变，请重新生成建议');
            const next={...result.next,accepted_proposals:[...new Set([...(current.accepted_proposals||[]),proposal.id])].slice(-50)};
            const nextUndo={state:clone(current),expected:next.version};
            writeSavedTrip(localStorage,next,nextUndo,current.version);
            const persisted=readSavedTrip(localStorage,current.id);if(JSON.stringify(persisted)!==JSON.stringify(next))throw Error('保存未能确认，请重新打开旅行检查');
            for(const entry of evidence||[])rememberRoute(entry.query,entry.result);
            state=persisted;undo=nextUndo;lastSavedVersion=state.version;pending=null;day=proposal.day;routeRevision='';render();toast('已更新 DAY '+day+'，可撤回');return true;
        }catch(err){toast(err.message);return false;}
    });
}
window.addEventListener('keydown',e=>{ if(e.key==='Escape' && $('#modal').open && $('#modal').classList.contains('map-guide') && !$('#modal').matches(':modal')){e.preventDefault();close();} });
$('#modal').addEventListener('cancel', e => {
    e.preventDefault();
    proposalSequence++;
    close();
});
function moreMenuPosition() {
    const d = $('#modal');
    return {
        toolsOpen: false,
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
      ${button('share', '分享行程', icon('arrow') + ' 分享行程', '', '', readonly ? 'disabled' : '')}
      ${button('export', '导出行程备份', icon('wallet') + ' 导出备份')}
      ${button('install', '添加到主屏幕', icon('plus') + ' 添加到主屏幕')}
      ${button('budget', '行程预算', icon('wallet') + ' 行程预算', '', '', readonly ? 'disabled' : '')}
      ${button('reschedule', '旅行改期', '旅行改期', '', '', readonly ? 'disabled' : '')}
      ${button('day-windows', '每日时段', icon('clock') + ' 每日时段', '', '', readonly ? 'disabled' : '')}
      ${button('help', '使用与数据说明', icon('info') + ' 使用说明')}
    </div>
    `);
    d.dataset.panel = 'more';
    if (previous) {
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
function dayTimeForm() {
    modal('每日时间', `<p>结束时间留空即可自由添加地点。有返程或休息计划时再设置。</p><form id="day-times-form" data-trip="${state.id}" data-version="${state.version}">${state.days.map(d => `<section class="day-time-row"><h3>DAY ${d.day} · ${esc(d.date)}</h3><div class="edit-row"><label class="field">开始时间<input type="time" name="start-${d.day}" value="${time(d.start)}" required></label><label class="field">结束时间（可选）<input type="time" name="end-${d.day}" value="${d.end === null || d.end === 1440 ? '' : time(d.end)}" data-midnight="${d.end === 1440}"></label></div><p class="small muted">${d.end === 1440 ? '原结束时间为 24:00，可保留或清除。' : '留空表示不设置结束时间。'}</p><button type="button" class="text-btn" data-action="clear-day-end" data-id="${d.day}">清除结束时间</button></section>`).join('')}</form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" form="day-times-form" type="submit">保存时间</button>');
    $('#day-times-form').addEventListener('input', e => { if(e.target.name?.startsWith('end-')) e.target.dataset.midnight = 'false'; });
}
function newTripForm() {
    const today = localToday();
    modal('新建一份行程', `<p>先填城市、日期和人数。旧行程会保留，可从顶部切换。</p>
    <form id="new-trip-form">
      <label class="field">城市<input name="city" value="${entryMode ? '' : esc(state.city)}" placeholder="例如：成都、杭州" maxlength="30" required></label>
      <div class="edit-row"><label class="field">开始日期<input type="date" name="startDate" value="${today}" required></label><label class="field">结束日期<input type="date" name="endDate" min="${today}" value="${today}" required></label></div>
      <label class="field">同行人数<input type="number" name="party" value="2" min="1" max="20" required></label>
      <details class="kept trip-time-settings"><summary>更多设置 · 每日时段</summary>
        <div class="edit-row"><label class="field">每天开始（可选）<input type="time" name="dayStart"></label><label class="field">每天结束（可选）<input type="time" name="dayEnd" value=""></label></div>
        <div class="edit-row"><label class="field">首日开始（可选）<input type="time" name="firstDayStart"></label><label class="field">末日结束（可选）<input type="time" name="lastDayEnd"></label></div>
        <p class="small muted">开始和结束默认不设限制，需要时再填；创建后可在“每日时段”修改或清空。</p>
      </details><p class="source-note">支持 1–14 天。</p>
    </form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="new-trip-form">创建行程</button>');
}
function dayWindowsForm() {
    modal('每日时段', `<p>按天设置可用时段，开始和结束都可留空。车票、预约和地点自身的时间仍各自生效。</p>
      <form id="day-windows-form" data-trip="${esc(state.id)}" data-version="${state.version}">
        ${state.days.map(d => `<fieldset class="day-window"><legend>第 ${d.day} 天 · ${esc(d.date)}</legend>
          <div class="edit-row"><label class="field">开始（可选）<input type="time" name="start_${d.day}" data-day="${d.day}" aria-label="第${d.day}天开始" value="${d.start === null ? '' : time(d.start)}"></label>
          <label class="field">结束（可选）<input type="time" name="end_${d.day}" data-day="${d.day}" aria-label="第${d.day}天结束" value="${d.end === null || d.end === 1440 ? '' : time(d.end)}"></label></div>
          ${button('clear-day-window', '清空第' + d.day + '天时段', '清空这一天', 'text-btn', String(d.day))}</fieldset>`).join('')}
        <p class="small muted">清空每日开始时，会保留首站当前已排好的开始时间；可继续在地点卡片中调整。</p>
      </form>`, `<button class="secondary" type="button" data-action="clear-day-windows">全部清空</button><button class="primary" type="submit" form="day-windows-form">保存时段</button>`);
}
async function openSampleConversion() {
    const source = clone(state), ids = [...new Set(source.activities.map(a => a.place))];
    const draft = conversionDraft = { source, ids, options: {} };
    modal('用这些地点开始旅行', `<p>核对地点，选择新的出发日期。原示例会完整保留；新旅行不带入示例中的已完成标记、预约和账目。</p><form id="sample-conversion-form"><label class="field">出发日期<input type="date" name="date" value="${localToday()}" required></label><p class="small muted">保留原来的 ${source.days.length} 天和停留时长。每个地点都可替换，也可选择暂不带入。</p>${ids.map(id => `<section class="conversion-row" data-conversion-row="${esc(id)}"><strong>${esc(source.place_refs[id].name)}</strong><label class="field"><span class="small">新旅行中的地点</span><select name="place-${esc(id)}" required><option value="">${source.place_refs[id].providerId ? '正在核对真实地点…' : '请选择替换地点，或暂不带入'}</option><option value="skip">暂不带入新旅行</option></select></label><div class="conversion-search"><input aria-label="替换${esc(source.place_refs[id].name)}" placeholder="搜索要替换的地点"><button type="button" data-conversion-search="${esc(id)}">搜索</button></div><p class="small muted" data-conversion-note></p></section>`).join('')}</form>`, '<button class="secondary" data-action="close">保留原示例</button><button class="primary" type="submit" form="sample-conversion-form">创建我的旅行</button>');
    const form = $('#sample-conversion-form');
    const show = (id, records, auto = false) => {
        if (!form.isConnected || conversionDraft !== draft) return;
        draft.options[id] = records.filter(p => p.city_match);
        const row = form.querySelector(`[data-conversion-row="${CSS.escape(id)}"]`), select = row.querySelector('select');
        select.innerHTML = '<option value="">请选择一个地点</option>' + draft.options[id].map(p => `<option value="${esc(p.provider_id)}">${esc(p.name)} · ${esc(p.district || p.address || '')}</option>`).join('') + '<option value="skip">暂不带入新旅行</option>';
        if (auto && records.length === 1) select.value = records[0].provider_id;
        row.querySelector('[data-conversion-note]').textContent = records.length ? records[0].address || '已找到真实地点，请核对后创建。' : '没有找到匹配地点，可以换个关键词。';
    };
    form.addEventListener('click', async e => {
        const button = e.target.closest('[data-conversion-search]'); if (!button) return;
        const id = button.dataset.conversionSearch, row = button.closest('.conversion-row'), query = row.querySelector('input').value.trim();
        if (!query) { row.querySelector('[data-conversion-note]').textContent = '输入具体地点名称后搜索。'; return; }
        button.disabled = true;
        try { const result = await searchPlaces(source.city, query); show(id, result.candidates); }
        catch (error) { if (row.isConnected) row.querySelector('[data-conversion-note]').textContent = error.message; }
        finally { button.disabled = false; }
    });
    for (const id of ids) {
        if (!form.isConnected || conversionDraft !== draft) return;
        const ref = source.place_refs[id]; if (!ref.providerId) continue;
        try { const result = await fetchPlace(source.city, ref.providerId); show(id, [result.place], true); }
        catch { const row = form.querySelector(`[data-conversion-row="${CSS.escape(id)}"]`); if (row) row.querySelector('[data-conversion-note]').textContent = '本次未能取得详情，可以搜索核对这个地点。'; }
    }
}
async function submitNewTrip(form) {
    const minute = value => { if (!value) return undefined; const [h, m] = String(value).split(':').map(Number); return h * 60 + m; };
    try {
        const next = createTrip({ city: String(form.get('city') || ''), startDate: String(form.get('startDate')), endDate: String(form.get('endDate')), party: Number(form.get('party')), dayStart: minute(form.get('dayStart')), dayEnd: minute(form.get('dayEnd')), firstDayStart: minute(form.get('firstDayStart')), lastDayEnd: minute(form.get('lastDayEnd')) });
        await openNewTrip(next);
    }
    catch (error) {
        toast(error.message);
    }
}
function starterTripForm() {
    modal('成都两日慢游', '<p>公园里喝茶，街巷中散步，再去书店坐一坐。每一站都会查询真实地点，交通随行程计算。</p><div class="starter-days"><section><h3>DAY 1 · 老成都的慢生活</h3><p>人民公园 → 园内鹤鸣茶社 → 宽窄巷子</p></section><section><h3>DAY 2 · 街区、书店与古寺</h3><p>春熙路 → 太古里（含方所书店）→ 大慈寺</p></section></div><form id="starter-form"><label class="field">出发日期<input type="date" name="date" value="'+localToday()+'" required></label><p class="small">这是可自由调整的游览建议，不含预订或消费记录。创建后，原行程仍会保留。</p><p class="starter-progress" role="status"></p></form>', '<button class="secondary" data-action="close">取消</button><button class="primary" data-action="confirm-reset">创建这份行程</button>');
    $('#modal').dataset.panel='starter';
    $('#starter-form').addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();void submitStarter();});
}
async function submitStarter() {
    const form=$('#starter-form');if(!form||starterController||!form.reportValidity())return;
    const controller=new AbortController();starterController=controller;
    const submit=$('[data-action="confirm-reset"]');submit.disabled=true;submit.textContent='正在准备…';
    try {
        const next=await createChengduStarter(form.elements.date.value,{signal:controller.signal,progress:label=>{if(form.isConnected)form.querySelector('.starter-progress').textContent=label;}});
        if(!controller.signal.aborted&&form.isConnected)await openNewTrip(next);
    } catch(error) {if(!controller.signal.aborted&&form.isConnected){form.querySelector('.starter-progress').textContent='';$('#modal .form-feedback').textContent=error.message;}}
    finally {if(starterController===controller)starterController=null;if(submit.isConnected){submit.disabled=false;submit.textContent='创建这份行程';}}
}
async function openNewTrip(next) {
    if (readonly)
        return;
    try {
        await writeSavedTripCoordinated(localStorage, next, null, null);
    }
    catch (error) {
        toast('创建未保存：' + error.message);
        return false;
    }
    state = next;
    entryMode = null;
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
    return true;
}
function tripList() {
    try {
        const trips = listSavedTrips(localStorage);
        modal('我的行程', `<div class="trip-library"><div class="library-head"><span class="small muted">保存在此浏览器</span>${button('new', '新建行程', icon('plus') + ' 新建', 'primary')}</div>${trips.map(t => `<div class="shelf-item"><div class="info"><strong>${esc(t.title)}</strong><p>${esc(t.city)} · ${t.days.length} 天 · ${t.activities.length} 站</p></div><div class="trip-actions"><button class="secondary" data-action="open-trip" data-id="${t.id}">${t.id === state.id ? '当前行程' : '打开'}</button>${button('delete-trip', '删除行程：' + t.title, '删除', 'text-btn danger', t.id)}</div></div>`).join('') || '<p>还没有保存的行程，可以新建一份。</p>'}</div>`);
    }
    catch (error) {
        toast(error.message);
    }
}
async function switchTrip(id) {
    if (readonly)
        return;
    try {
        const next = readSavedTrip(localStorage, id);
        if (!next)
            throw Error('未找到这份本机行程');
        const previous = readSavedUndo(localStorage, id);
        await writeSavedTripCoordinated(localStorage, next, previous, next.version);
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
    close({ dismiss: true, preserveBatch: true });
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
    if (entryMode) return;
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

window.matchMedia('(min-width:960px)').addEventListener('change',()=>render({refresh:false}));

document.addEventListener('error',event=>{if(event.target.matches?.('img[data-place-thumbnail]'))event.target.hidden=true;},true);
