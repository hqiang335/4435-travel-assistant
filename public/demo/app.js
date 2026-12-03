import {durationInput,readDuration} from './duration-input.js';
import {installPhotoViewer} from './photo-viewer.js';
import {createWeatherClient, weatherModel, weatherButton, weatherPanel} from './weather.js';
import {openWorkspace} from './workspace-sync.js';
import {loadAccountSession, watchAccount, accountControls} from './account-ui.js';
import {openLocationPanel} from './location-panel.js';
import {pickLocationOnMap} from './map.js';
import {planTripQuestion} from './planning-prompts.js';
import {isDesktop, panelMotion, cancelMotion} from './ui-interactions.js';
import {showTripLibrary} from './trip-library.js';
import { attachMap, mapControl, retryMap, clearFocusedMapPlace, focusMapPlace, markChatPlaces,showChatRoute,clearChatRoute } from './map.js';
import { clone, place as rawPlace, time, schedule, validate, costs, proposal, applyProposal, differences, isTrip, createTrip, migrateTrip, placeReference, dayNumbers } from './core.js';
import { openLibrary, listSavedTrips, readSavedTrip, readHistoryStatus, moveTripHistory, writeSavedTrip, writeSavedTripCoordinated, HISTORY_LIMIT } from './trip-store.js';
import { placesAtPoint, searchPlaces, fetchPlace, livePlace } from './places-client.js';
import { ensureRoutes } from './routing.js';
import { expireRouteCache } from './route-cache.js';
import {timetableKey} from './accepted-timetable.js';
import { mobileNavigation } from './navigation.js';
import { shellHTML, icon, button, routeHint, placeExpenseRows, placeIdentity, placePhoto } from './mobile-ui.js';
import { newId } from './id.js';
import { dateRange, rescheduleTrip, tripEndDate, sharedTripSnapshot } from './trip.js';
import {personalBudget, updateBudgets} from './budget.js';
import {moreMenuHTML, workspaceHelpHTML} from './workspace-help.js';
import {createAppInstaller, installationGuideHTML} from './app-install.js';
import {createDayShelves} from './day-shelves-controller.js';
import {dailyCandidates,placeShelf,shelfNames,stopRole} from './day-shortlists.js';
import {installShelfDrag} from './shelf-drag.js';
import { installItineraryDrag } from './itinerary-drag.js';
import { createExpense, removeExpense, expenseCategories, expenseNoteLimit, expensePersonLabel, placeExpenses } from './expenses.js';
import { localToday, welcomeHTML, convertSampleTrip } from './trip-entry.js';
import { installTravelAssistant } from './travel-chat.js';
import { updateThread, conversationIndex, readConversation, migrateOldThreads, deleteThread } from './assistant-memory.js';
import {historyListHTML, showConversationPreview} from './chat-history.js';
import { assertCurrentProposal } from './conversation-proposal.js';
import {openPreferenceEditor} from './preference-editor.js';
import {openReservedMealEditor} from './reserved-meal-editor.js';
import {findParentActivity,insertActivity,hierarchyErrors,arrangeGroups,sortUnits,reorderActivity,moveGroupToDay,canChangeDay} from './trip-groups.js';
import { placeContentHTML, mountPlaceAssistant, closePlaceChat, resumePlaceChat, enrichSelectedCard } from './place-details.js';
let routeStatus = '', routeRevision = '', routeController = null, checkingChange = false, proposalSequence = 0;
let lastSavedVersion = null, searchResults = [], searchQuery = '', submittedQuery = '', searchStatus = 'idle';
let searchMessage = '', searchAbort = null, searchSequence = 0, addedPlaceIds = [];

let placesFilter = 'all';
const checkedPlaces = new Set(), scrollPositions = new Map();
let renderedView = '', renderedTrip = '', renderedDay = 1;
const weatherPreferences = new Map();
let weatherOpen=false;
const weatherClient=createWeatherClient({onChange:updateWeatherUI});
let phoneSheet='collapsed';
let expandedStop = null, moreReturn = null;
let preserveMapViewport = false, mapPickSequence = 0, returnToChat = null;
let entryMode = null, conversionDraft = null, modalTransition = 0;
let shelves=null, shelfDrag=null;
let assistantUI = null, itineraryDrag = null, routeRenderDeferred = false;

let state, readonly = false, tab = 'plan', selected = 'a2', day = 1, pending = null, mapFocus = false, storageOK = true;
let historyStatus = { canUndo: false, canRedo: false }, historyQueue = Promise.resolve();
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const appInstaller = createAppInstaller({notify:toast,
    showGuide:(context,error)=>modal('安装或添加快捷方式', installationGuideHTML(context,{url:new URL('/',location.href).href,error}), button('close','关闭安装说明','知道了','primary')),
    onChange:()=>{if($('#modal')?.open&&$('#modal').dataset.panel==='more')showMore(moreMenuPosition());},
});
const accountSession = await loadAccountSession();
let accountUI, workspaceReady = false;
const workspace = openWorkspace(accountSession.user?.id || null, {
    onStatus: () => accountUI?.update(),
    onChange: event => { if (workspaceReady && !readonly) refreshAccountData(event); },
    onUnauthorized: async () => {
        const next = await loadAccountSession();
        if (!next.disconnected && next.user?.id !== accountSession.user?.id) location.reload();
    },
});
const tripStorage = workspace.storage;
accountUI = accountControls(accountSession, workspace, {modal,toast});
watchAccount(accountSession, () => location.reload());
try {
    const encoded = new URLSearchParams(location.hash.slice(1)).get('plan');
    if (encoded) {
        state = sharedTripSnapshot(migrateTrip(JSON.parse(decodeURIComponent(escape(atob(encoded.replace(/ /g, '+')))))));
        readonly = true;
    }
    else {
        const loaded = openLibrary(tripStorage);
        entryMode = loaded.state ? null : 'welcome';
        state = loaded.state || createTrip({ city: '成都', startDate: localToday(), endDate: localToday() });
        if (loaded.state) historyStatus = readHistoryStatus(tripStorage, state.id);
        lastSavedVersion = loaded.state?.version ?? null;
    }
    if (!isTrip(state) || validate(state, state, false).some(x => x === '行程字段无效'))
        throw Error('行程字段无效');
}
catch (error) {
    state = createTrip({ city: '成都', startDate: localToday(), endDate: localToday() });
    entryMode = 'recovery';
    storageOK = false;
    lastSavedVersion = null;
    console.warn('Saved trip could not be loaded; preserved original storage.');
}
function openTripView() {
    tab = 'plan';
    day = state.activities.length ? Math.min(...state.activities.map(a => a.day)) : state.days[0].day;
    selected = state.activities.find(a => a.day === day && !a.done)?.id;
    expandedStop = null;
    mapFocus = state.activities.length > 0;
}
openTripView();
function placeForView(id) { return rawPlace(id, state) || livePlace(id) || null; }
function groupingPlaces(record){
    const records=Object.fromEntries(state.activities.map(a=>[a.place,livePlace(a.place)]).filter(([,p])=>p));
    for(const p of [record,...Object.values(records)].filter(Boolean)){
        let current=p;for(let depth=0;current&&depth<3;depth++){records['amap-'+current.provider_id]=current;current=livePlace('amap-'+current.parent_id);}
    }
    return records;
}
async function prepareGrouping(record,parentId){
    const tripId=state.id,city=state.city;
    for(const a of state.activities.filter(a=>!a.parent_activity_id&&(!parentId||a.id===parentId))){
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
function toast(message, undoVersion) {
    const el = $('#toast');
    el.textContent = message;
    if (undoVersion !== undefined) {
        const owner=state.id, undo=document.createElement('button');
        undo.type='button';undo.textContent='撤回';
        undo.onclick=()=>{if(state.id===owner&&state.version===undoVersion)void performHistory('undo',undoVersion);else toast('行程已更新，请查看修改记录');};
        el.append(undo);
    }
    el.classList.add('visible');
    clearTimeout(window.toastTimer);
    window.toastTimer = setTimeout(() => {el.classList.remove('visible');el.replaceChildren();}, undoVersion===undefined?3600:8000);
    if ($('#modal').open) {
        const feedback = $('#modal .form-feedback');
        if (feedback) feedback.textContent = message;
    }
}
function checkCurrentVersion() { if (readonly)
    return false; try {
    const latest = readSavedTrip(tripStorage, state.id);
    if (!latest && lastSavedVersion !== null) {
        displayLocalTrip(openLibrary(tripStorage).state);
        toast('这份行程已在其他页面删除。');
        return false;
    }
    if (latest && latest.version !== lastSavedVersion) {
        state = latest;
        lastSavedVersion = latest.version;
        historyStatus = readHistoryStatus(tripStorage, state.id);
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
function routeKey(trip) {
    return JSON.stringify([trip.id,trip.days.map(d=>timetableKey(trip,d.day))]);
}
async function refreshRoutes(force = false) {
    if (entryMode) return;
    if (state.route_source === 'fixture' || !navigator.onLine) return;
    const revision = routeKey(state);
    if (!force && routeRevision === revision) return;
    routeRevision = revision;
    routeController?.abort(); routeController = new AbortController();
    const current = state, signal = routeController.signal;
    progressRoutes('正在核对交通…');
    try {
        await ensureRoutes(current, { signal, onProgress: progressRoutes });
        if (signal.aborted || routeKey(state)!==revision) return;
        const errors = validate(state, state, false);
        routeStatus = errors[0] || (state.days.some(d => schedule(state, d.day).some(a => a.uncertain)) ? '部分交通未确定，原因已写在对应路段；可切换方式或重新查询。' : '交通已更新');
        if (itineraryDrag?.active||shelfDrag?.active) routeRenderDeferred = true;
        else render();
    } catch (e) { if (!signal.aborted) progressRoutes('交通未能更新，可重试；原计划仍保留。'); }
}
async function commit(next, protect = true, landing, bookingId) {
    const groupProblem=hierarchyErrors(next)[0];if(groupProblem){toast(groupProblem);return false;}
    if (readonly || !checkCurrentVersion()) return false;
    if (checkingChange) { toast('正在核对上一项修改，请稍候。'); return false; }
    const base = state;
    checkingChange = true;
    try {
        const routeChanged=routeKey(next)!==routeKey(base);
        if(routeChanged){
            progressRoutes('正在核对修改后的交通…');
            if(navigator.onLine)await ensureRoutes(next,{onProgress:progressRoutes});
        }
        if (state !== base || !checkCurrentVersion()) { toast('行程已改变，请重新操作。'); return false; }
        const errors = (routeChanged||JSON.stringify(next.activities)!==JSON.stringify(base.activities)) ? validate(next,state,protect,bookingId) : isTrip(next)?[]:['行程字段无效'];
        if (errors.length) { toast(errors[0]); return false; }
        const accepted = { ...next, version: state.version + 1 };
        try { historyStatus = await writeSavedTripCoordinated(tripStorage,accepted,lastSavedVersion); }
        catch(error){toast(error.message==='VERSION_CONFLICT'?'行程已在另一处更新，请重新操作。':'修改未保存，原行程保留。');return false;}
        state=accepted;lastSavedVersion=state.version;storageOK=true;
        if(routeChanged&&navigator.onLine){
            routeRevision=routeKey(state);
            routeStatus=state.days.some(d=>schedule(state,d.day).some(a=>a.uncertain))?'部分交通或时长未确定':'交通已更新';
        }
        return true;
    } finally {
        if (landing) await landing;
        checkingChange = false; render();
    }
}
function modal(title, body, footer = '', mapCard = false) {
    const d = $('#modal');
    const entering=!d.open; ++modalTransition; cancelMotion(d); d.inert=false;
    if (d.dataset.panel === 'more') {
        moreReturn = moreMenuPosition();
        delete d.dataset.panel;
    }
    d.classList.remove('guide-dialog','map-guide');
    d.setAttribute('aria-labelledby', 'dialog-title');
    d.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${button('close', '关闭弹窗', icon('close'), 'icon-btn')}</div><div class="dialog-body">${body}<p class="form-feedback" role="alert"></p></div>${footer ? `<div class="dialog-footer">${footer}</div>` : ''}`;
    if (d.open && d.matches(':modal') === mapCard) d.close();
    if (!d.open) { if (mapCard) d.show(); else d.showModal(); }
    document.body.classList.add('modal-open');
    if(entering)requestAnimationFrame(()=>{if(d.open)void panelMotion(d,true,d.classList.contains('map-guide')&&isDesktop()?'x':'y');});
}
function close({ dismiss = false } = {}) {
    const d = $('#modal');
    if (!d.open) return;
    if (!dismiss && reopenExpensePlace(d.querySelector('#expense-form'))) return;
    const previous = moreReturn;
    moreReturn = null;
    if (!dismiss && previous) { showMore(previous); return; }
    delete d.dataset.panel;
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
        historyStatus = await writeSavedTripCoordinated(tripStorage, next, lastSavedVersion);
        state = next;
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
    return { state, rows: schedule(state, day), sheet:isDesktop()?'expanded':phoneSheet, shelves, day, selected, expandedStop, tab, mapFocus, ...historyStatus, readonly, storageOK, routeStatus,
        searchQuery, searchStatus, searchMessage, searchResults, addedPlace, placesFilter, checked: checkedPlaces, online: navigator.onLine,
        mobile: mobileNavigation(),
        place: placeForView };
}
const scrollKey = (trip, view, date, slot) => [trip, view, view === 'map' || view === 'plan' ? date : '', slot].join(':');
function render({ refresh = true, focusLeg } = {}) {
    routeRenderDeferred = false;
    shelfDrag?.clear();
    const sortLayout = itineraryDrag?.beforeRender();
    assistantUI?.refresh();
    if (entryMode) {
        $('#app').innerHTML = welcomeHTML(entryMode === 'recovery', accountUI.button);
        accountUI.update();
        const archive=$('[data-action="chat-archive"]');
        if(archive)void migrateOldThreads().then(()=>conversationIndex()).then(rows=>{archive.hidden=!rows.length;}).catch(()=>{});
        return;
    }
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
    $('#app').innerHTML = shellHTML({...viewContext(), accountButton: readonly ? '' : accountUI.button});
    accountUI.update();
    document.querySelectorAll('[data-scroll]').forEach(el => { el.scrollTop = scrollPositions.get(scrollKey(state.id, nextView, day, el.dataset.scroll)) || 0; });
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
    itineraryDrag?.afterRender(nextView === renderedView && state.id === renderedTrip && day === renderedDay ? sortLayout : null);
    renderedView = nextView; renderedTrip = state.id; renderedDay = day;
    const candidates={stay:dailyCandidates(state,day,'stay'),meal:dailyCandidates(state,day,'meal')};
    if(nextView==='map')void loadCandidateLocations(candidates);
    void attachMap(document.getElementById('map-host'), { rows, candidates, places: Object.keys(state.place_refs).map(id => rawPlace(id, state)), selected, day, focusLeg,
        // AMap's avoid order is top, bottom, left, right.
        onCandidate:id=>void showPlace(id), onBlank:()=>{++mapPickSequence;if($('#modal').open&&$('#modal').classList.contains('map-guide'))close({dismiss:true});}, onPoi: (id, name) => void openMapPlace(id, null, { preserveViewport: true, name }), preserveViewport: preserveMapViewport, city: state.city, tripId: state.id, routeSource: state.route_source, padding: isDesktop()?[85,65,($('.map-sheet')?.offsetWidth||0)+35,(document.querySelector('.travel-chat')?.offsetWidth||42)+28]:[75,($('.map-sheet')?.offsetHeight||36)+25,28,28] }, id => {
        selected = id;
        preserveMapViewport = true;
        render({refresh:false});
        const endpoint=rows.find(row=>row.id===id&&row.hotel_boundary);
        if(endpoint)void showPlace(endpoint.place);
        else if(isDesktop() || phoneSheet==='expanded') $('.map-sheet .stop.selected')?.scrollIntoView({block:'nearest'});
        else {phoneSheet='half';render({refresh:false});}
    });
    preserveMapViewport = false;
    if (document.querySelector('[data-weather-slot]') || weatherOpen) syncWeather();
    if (refresh && !checkingChange) void refreshRoutes();
}
const candidateRequests=new Map();
async function loadCandidateLocations(candidates) {
    if(!navigator.onLine)return;
    const tripId=state.id, date=day;
    const scheduled=new Set(state.activities.map(a=>a.place));
    const ids=[...new Set([...candidates.stay,...candidates.meal])].filter(id=>{
        const ref=state.place_refs[id];return ref?.providerId&&!livePlace(id)?.location&&!scheduled.has(id)&&
            (candidateRequests.get(id)||0)<Date.now()-60000;
    });
    for(const id of ids)candidateRequests.set(id,Date.now());
    if(!ids.length)return;
    const results=await Promise.allSettled(ids.map(id=>fetchPlace(state.city,state.place_refs[id].providerId)));
    if(results.some(r=>r.status==='fulfilled')&&mapFocus&&state.id===tripId&&day===date)render({refresh:false});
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
        const { place: record } = await fetchPlace(cached?.city || state.city, providerId, undefined, { priority: 'interactive' });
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
    const key = JSON.stringify(model.input);
    const current = weatherClient.current.key === key ? weatherClient.current : {status:'loading', data:null};
    for (const slot of document.querySelectorAll('[data-weather-slot]')) slot.innerHTML = weatherButton(model, current);
    const panel = document.getElementById('weather-panel');
    if (weatherOpen && panel?.open) {
        const focused = panel.contains(document.activeElement) ? document.activeElement : null;
        const previous = panel.dataset.query === key ? panel.querySelector('.weather-hours') : null;
        const offset = previous?.scrollLeft;
        const anchor = previous?.querySelector('.is-planned time')?.dateTime;
        const top = panel.dataset.query === key ? panel.querySelector('.weather-content')?.scrollTop : 0;
        panel.innerHTML = weatherPanel(model, current);
        panel.dataset.query = key;
        panel.querySelector('.weather-content').scrollTop = top || 0;
        const timeline = panel.querySelector('.weather-hours');
        if (timeline) {
            const first = timeline.querySelector('.is-planned');
            const keepOffset = offset !== undefined && first?.querySelector('time')?.dateTime === anchor;
            timeline.scrollLeft = keepOffset ? offset : first?.offsetLeft || 0;
        }
        for (const active of panel.querySelectorAll('[aria-pressed="true"]')) {
            const bar = active.parentElement;
            if (active.offsetLeft < bar.scrollLeft || active.offsetLeft + active.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = active.offsetLeft;
        }
        updateWeatherNavigation(panel);
        if (focused) {
            const control = [...panel.querySelectorAll('button, a, .weather-hours')].find(el =>
                focused.matches('.weather-hours') ? el === timeline :
                focused.matches('a') ? el.href === focused.href :
                el.dataset.action && el.dataset.action === focused.dataset.action && el.dataset.id === focused.dataset.id);
            const replacement = control || (focused.matches('[data-action="weather-cancel"], [data-action="weather-refresh"]') && panel.querySelector('.weather-footer button'));
            replacement?.focus?.({preventScroll:true});
        }
    }
}
function updateWeatherNavigation(panel) {
    const timeline = panel.querySelector('.weather-hours');
    if (!timeline) return;
    const end = timeline.scrollWidth - timeline.clientWidth;
    panel.querySelector('.weather-navigation').hidden = end <= 1;
    panel.querySelector('[data-action="weather-earlier"]').setAttribute('aria-disabled', String(timeline.scrollLeft <= 1));
    panel.querySelector('[data-action="weather-later"]').setAttribute('aria-disabled', String(timeline.scrollLeft >= end - 1));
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
        panel.addEventListener('close', () => {
            if (panel.open) return;
            weatherOpen = false;
            weatherPreferences.clear();
            syncWeather();
            document.querySelector('[data-weather-slot] .weather-launch')?.focus({preventScroll:true});
        });
        panel.addEventListener('scroll', e => { if (e.target.matches('.weather-hours')) updateWeatherNavigation(panel); }, true);
        new ResizeObserver(() => updateWeatherNavigation(panel)).observe(panel);
        document.body.appendChild(panel);
    }
    weatherOpen = true;
    delete panel.dataset.query;
    panel.innerHTML = weatherPanel(currentWeatherModel(), {status:'loading'});
    if (!panel.open) panel.showModal();
    syncWeather();
}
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
    const expensePanel = readonly && !linkedExpenses.length ? '' : `<section id="place-expenses" aria-labelledby="place-expenses-title" tabindex="-1">
        <div class="detail-expense">
          <div><strong id="place-expenses-title">地点支出</strong><span>${date ? '当天 · ' : ''}${countText}</span></div>
          ${readonly ? '' : button('expense', '为' + p.name + '记一笔', icon('wallet') + ' 记一笔', 'secondary', id, activity ? 'data-activity="' + esc(activity.id) + '"' : '')}
        </div>
        ${savedDate ? '<p class="expense-saved" role="status">已保存这笔支出</p>' : ''}
        ${currentExpenses.length ? `<div class="place-expense-list">${placeExpenseRows(currentExpenses,readonly)}</div>` : ''}
        ${otherExpenses.length ? `<details class="kept other-place-expenses" ${savedDate && savedDate !== date ? 'open' : ''}><summary>其他日期 · ${otherExpenses.length} 笔</summary>${placeExpenseRows(otherExpenses,readonly)}</details>` : ''}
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
        const photo = real && !record.photos.length ? '' : placePhoto(p,real?record:null,providerId?'加载照片…':'地点待核对');
        const kind=placeShelf(record)||placeShelf(p);
        const saveToShelf=providerId&&kind&&!readonly?button('shelf-source','存入当天'+shelfNames[kind]+'备选',icon(kind)+' 存入当天'+shelfNames[kind]+'备选','secondary',id,'data-kind="'+kind+'"'):'';
        const planned = row?.visit_kind ? '<p class="guide-plan"><b>行程安排</b> '+(row.visit_kind==='stay'?stopRole(schedule(state,row.day),row):'用餐'+(row.duration?' · '+row.duration+' 分钟':''))+(row.visit_note?' · '+esc(row.visit_note):'')+'</p>' : row ? `<p class="guide-plan"><b>行程安排</b> ${time(row.start)}–${time(row.end)} · ${activity.duration} 分钟${activity.locked?' · 已固定':''}</p>` : '';
        const core = real ? placeContentHTML(record,questionDate) : `<p class="detail-address">${esc(ref?.area||p.area||state.city)}</p><small class="guide-location">${providerId?'正在读取地点资料…':'旧存档地点待核对'}</small>`;
        const backText = returnToChat ? '返回对话' : '返回';
        modal(record?.name || p.name, photo + status + core + planned + expensePanel,
          `<button class="secondary" data-action="close">${backText}</button>${saveToShelf}${activity && !activity.done && !activity.locked && !readonly ? `<button class="primary" data-action="${activity.pending_place?'edit-time':activity.visit_kind?'shelf-edit':'edit'}" data-id="${esc(activity.id)}">编辑安排</button>` : !activity && !readonly ? `<button class="primary" data-action="add" data-id="${esc(id)}">排入行程</button>` : ''}`, mapFocus);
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
            openChat: question => assistantUI?.open({type:'place',place_id:providerId,name:record?.name||p.name,
              ...(activity?{activity_id:activity.id,day:activity.day}:{})},question),
            city: state.city, tripId: state.id, providerId, name: record?.name || p.name,
            mapSuggestions: (pois, origin) => markChatPlaces(pois, origin),
            prepareMap(poi) {
                returnToChat = null;
                close({dismiss:true});
                if (!mapFocus) { mapFocus=true;  render({refresh:false}); }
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
    e.target.hidden = true;
    figure.querySelector('figcaption').hidden = true;
    figure.querySelector('[data-photo-fallback]').hidden = false;
}, true);
function edit(id) { const a = state.activities.find(a => a.id === id); if (!a || a.done || a.locked || readonly)
    return; const arr = state.activities.filter(x => x.day === a.day); modal(`编辑 · ${place(a.place).name}`, `<form id="edit-form" data-id="${id}"><label class="field">停留时长（分钟）<input name="duration" type="number" min="${a.departure ? 0 : 15}" max="1439" step="1" value="${a.duration}" required></label><div class="edit-row"><label class="field">安排在哪一天<select name="day">${dayNumbers(state).map(d => `<option value="${d}" ${a.day === d ? 'selected' : ''}>第 ${d} 天</option>`).join('')}</select></label>${a.departure ? '<p class="muted">起点固定在当天最前，不参与排序。</p>' : `<label class="field">当日位置<select name="position">${arr.map((x, i) => `<option value="${i}" ${x.id === id ? 'selected' : ''}>第 ${i + 1} 站</option>`).join('')}</select></label>`}</div><p class="muted">保存后自动重算交通与时间；超过当天可用时段或赶不上预约时会提示。</p>${a.departure ? '' : `<label class="field">固定开始时间（可选）<input name="fixed_time" type="time"><span class="small muted">仅在你已确认预约等固定安排时填写；保存后锁定。</span></label>`}<button type="button" class="danger" data-action="delete" data-id="${id}">移除这一站</button></form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="edit-form">保存修改</button>`); }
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
    modal('多留一会儿，怎么安排？', `<p class="proposal-intro"><strong>${place(activity.place).name}</strong> 多留 ${minutes} 分钟。<br>先看看变化，再决定。</p>${p.rest ? `<div class="strategy">${['shorten', 'remove'].map((value, i) => `<button type="button" class="${strategy === value ? 'active' : ''}" aria-pressed="${strategy === value}" data-action="strategy" data-id="${value}">${i ? '取消休息点' : '保留一些休息'}</button>`).join('')}</div>` : ''}<div class="summary-grid"><div>当天结束<strong>${time(before.at(-1)?.departure)} → ${time(after.at(-1)?.departure)}</strong></div><div>已知费用<strong>${oldCost.known === newCost.known ? '不变' : `${newCost.known > oldCost.known ? '+' : ''}¥${Math.round((newCost.known - oldCost.known) * 100) / 100}`}</strong></div></div>${p.errors.length ? `<div class="notice error" role="alert">${p.errors.map(esc).join('<br>')}</div>` : ''}<div class="change-list"><h3>这几处会改变 <span>${changed.length}</span></h3>${changed.map(({ a, b, kind }) => `<div class="diff-item"><span class="status">${kind}</span><div><strong>${place((b || a).place).name}</strong><p>${b ? `<del>${time(a?.start)}–${time(a?.end)}</del><br>${time(b.start)}–${time(b.end)} · ${b.duration} 分钟` : '从当天移除'}</p></div></div>`).join('')}</div><details class="kept"><summary>${kept.length} 项保持不变</summary>${kept.map(({ a }) => `<p>${a.locked ? icon('lock') : icon('check')} ${place(a.place).name} · ${time(a.start)}–${time(a.end)}</p>`).join('')}</details><button class="text-btn" data-action="conditions">修改额外停留时长</button><details class="kept"><summary>数据与规则说明</summary><p>接受后才会更新行程。固定预约与已完成事项会保留。</p><p>${after.some(a => a.uncertain) ? '部分路段的交通时间待确认。' : ''}开放时间和缺失费用可在地点详情中查看。</p></details>`, `<button class="secondary" data-action="keep">保留原计划</button><button class="primary" data-action="accept" ${p.errors.length ? 'disabled' : ''}>接受调整</button>`);
}
function performHistory(direction, expectedVersion) {
    const tripId = state.id;
    // Rapid button presses and keyboard repeats must each start from the
    // version successfully saved by the preceding press.
    historyQueue = historyQueue.then(async () => {
        if (entryMode || readonly || state.id !== tripId || !checkCurrentVersion()) return;
        if(expectedVersion!==undefined&&state.version!==expectedVersion)return;
        if (checkingChange) { toast('正在保存上一项修改，请稍候。'); return; }
        const result = await moveTripHistory(tripStorage, tripId, direction, lastSavedVersion);
        if (!result || state.id !== tripId) return;
        const menu = $('#modal').open && $('#modal').dataset.panel === 'more' ? moreMenuPosition() : null;
        const focused = document.activeElement?.closest('.history-actions button')?.dataset.action;
        state = result.state;
        lastSavedVersion = state.version;
        historyStatus = result.history;
        pending = null;
        proposalSequence++;
        render();
        if (menu) showMore(menu);
        else if (focused) {
            const target = document.querySelector(`.history-actions [data-action="${focused}"]:enabled`) || $('.history-actions button:enabled');
            target?.focus({ preventScroll: true });
        }
        toast(direction === 'undo' ? '已撤销一步' : '已重做一步');
    }).catch(error => {
        if (error.message === 'VERSION_CONFLICT') checkCurrentVersion();
        else toast('操作未保存。' + error.message);
    });
    return historyQueue;
}
function help() {
    modal('使用帮助', workspaceHelpHTML({city:state.city,historyLimit:HISTORY_LIMIT}));
}
async function pickManualLocation(){
    const reopen=!!document.querySelector('.travel-chat:not([inert])');
    if(reopen)await assistantUI.close();
    mapFocus=true;phoneSheet='collapsed';preserveMapViewport=true;render({refresh:false});
    try{return await pickLocationOnMap();}
    catch(error){toast(error.message);return null;}
    finally{if(reopen)await assistantUI.open();}
}
document.addEventListener('manxing-location-options',()=>openLocationPanel({onPickMap:pickManualLocation}));
function confirmExpenseDeletion(el) {
    const kind = el.dataset.kind || 'expense', id = el.dataset.id;
    const record = kind === 'legacy' ? state.paid[Number(id)] : state.expenses?.find(e => e.id === id);
    if (!record) { toast('这笔记录已不存在'); return; }
    const amount = kind === 'legacy' ? record.amount : record.amount_fen / 100;
    modal('删除消费记录？', `<p>${esc(record.name || '已付记录')} · 整笔 ¥${amount.toFixed(2)}</p><p>删除后会更新实付合计、分摊和预算进度。可在“今日”标题旁撤销这次删除。</p>`,
      '<button class="secondary" data-action="close">取消</button>' + button('confirm-delete-expense', '确认删除消费记录', '删除这笔消费', 'primary', id, `data-kind="${kind}" data-trip="${esc(state.id)}" data-version="${state.version}"`));
}
function share() {
    const snapshot = sharedTripSnapshot(state);
    const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(snapshot))));
    const url = location.origin + location.pathname + '#plan=' + encodeURIComponent(encoded);
    modal('分享一份只读快照', `<p>打开链接可查看此刻的行程，复制后可独立编辑。链接仅包含行程安排，实付记账和私人对话仅自己可见。</p><label class="field">快照链接<input readonly id="share-url" value="${esc(url)}"></label>`, '<button class="secondary" data-action="export">下载备份</button><button class="primary" data-action="copy-link">复制链接</button>');
}
$('#app').addEventListener('input', e => { if (e.target.id === 'search')
    searchQuery = e.target.value; });
document.addEventListener('click', async (e) => { const el = e.target.closest('[data-action]'); if (!el)
    return; const { action, id } = el.dataset;
    if (action.startsWith('weather-')) {
        if (action === 'weather-open') openWeather();
        if (action === 'weather-close') document.getElementById('weather-panel')?.close();
        if (action === 'weather-day' && day !== +id) { day = +id; render(); }
        if (action === 'weather-region') {
            weatherPreferences.set(state.id + ':' + currentWeatherModel().date, id);
            syncWeather();
        }
        if (action === 'weather-earlier' || action === 'weather-later') {
            const timeline = document.querySelector('#weather-panel .weather-hours');
            if (el.getAttribute('aria-disabled') !== 'true' && timeline?.children.length > 1) {
                const cards = [...timeline.children];
                const first = cards.findIndex(card => card.offsetLeft + card.offsetWidth > timeline.scrollLeft + 1);
                const stride = cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().left;
                const step = Math.max(1, Math.round(timeline.clientWidth / stride) - 1);
                const next = action === 'weather-earlier' ? Math.max(0, first - step) : Math.min(cards.length - 1, first + step);
                timeline.scrollLeft = cards[next].offsetLeft;
            }
        }
        if (action === 'weather-cancel') weatherClient.cancel();
        if (action === 'weather-refresh') void weatherClient.select(currentWeatherModel().input, { force: true });
        return;
    }
if(action==='sheet'){
    phoneSheet=id==='collapsed'?'collapsed':phoneSheet==='collapsed'?'half':phoneSheet==='half'?'expanded':'half';
    preserveMapViewport=true;render({refresh:false});return;
}
if(action==='chat-archive'&&entryMode==='welcome'){
    try{await showWelcomeArchive();}catch(error){toast(error.message);}return;
}
if(action==='delete-expense'&&!readonly){confirmExpenseDeletion(el);return;}
if(action==='confirm-delete-expense'&&!readonly){
    if(el.dataset.trip!==state.id || Number(el.dataset.version)!==state.version){toast('账单已更新，请重新打开');return;}
    if(await commit(removeExpense(state,id,el.dataset.kind))){close();toast('消费记录已删除，可撤回');}
    return;
}
if(action.startsWith('shelf-')){await shelves.click(el);return;}
if(action==='help-go'){
    close({dismiss:true});
    if(id==='assistant')await assistantUI?.open();
    else {tab=id==='cost'?'cost':'places';mapFocus=false;render();}
    return;
}
if(['mobile','tab','day'].includes(action))shelves.cancel(false);
if (['tab','day','new'].includes(action) && !el.closest('#modal') && $('#modal').open && $('#modal').classList.contains('map-guide')) close({dismiss:true});
if (document.querySelector('.travel-chat') && ['tab','day','new'].includes(action)) closePlaceChat(); if (readonly && ['batch-add', 'edit-time', 'edit', 'delete', 'add', 'extend', 'new', 'accept', 'budget', 'day-times', 'trip-dates', 'unlock', 'favorite', 'confirm-unlock', 'travel-mode', 'route-choice', 'expense'].includes(action)) {
    toast('这是只读快照，请先复制。');
    return;
} if (action === 'day-times') dayTimeForm();
if (action === 'trip-dates') tripDatesForm();
if (action === 'edit-meal') openReservedMealEditor({id,meal:el.dataset.meal,getTrip:()=>state,readonly,modal,commit,close,toast,time});
if (action === 'trip-requirements' || action === 'travel-preferences') await showPreferences(action==='travel-preferences'?'global':'trip');
if (action === 'clear-day-end') { const field = $('#day-times-form [name="end-' + id + '"]'); if(field) { field.value = ''; field.dataset.midnight = 'false'; } }
if (action === 'places-filter') { placesFilter = id; render(); }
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
    modal('排入某一天', `<p>核对已选的 ${choices.length} 个地点</p><ul class="place-confirm-list">${choices.map(p => '<li>' + placeIdentity(p) + '</li>').join('')}</ul><form id="batch-form"><label class="field">日期<select name="day">${state.days.map(d => `<option value="${d.day}" ${d.day === day ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label>${durationInput(60)}</form>`, `<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="batch-form">排入行程</button>`);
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
    if (el.dataset.focusLeg) clearChatRoute();
    render({focusLeg:el.dataset.focusLeg});
    window.scrollTo({ top: 0, behavior: 'smooth' });
} if (action === 'zoom') {
    if(id==='locate') {
        try {await mapControl(id);}
        catch(error){toast(error.message);openLocationPanel({onPickMap:pickManualLocation});}
        return;
    }
    const feedback = await mapControl(id);
    if (feedback) toast(feedback);
} if (action === 'map-retry')
    retryMap(); if (action === 'routes-retry') {
    expireRouteCache(); routeRevision = ''; await refreshRoutes(true);
} if(action==='optimize-day'){
    void assistantUI?.open({type:'day',day},'帮我优化第'+day+'天的景点顺序，保留全部地点、停留、景区内分组和固定安排。',{planning_action:'reorder'});return;
} if(action==='optimize-trip'){
    void assistantUI?.open({type:'trip'},planTripQuestion,{planning_action:'multi_day'});return;
} if(action==='commitment'){
    if(!readonly)editCommitment(id);
    return;
} if (action === 'travel-mode' || action === 'route-choice') {
    el.closest('details')?.removeAttribute('open');
    const next = clone(state), a = next.activities.find(x => x.id === id);
    if (readonly) return;
    if (!a) {
      const rows=schedule(state,day), i=rows.findIndex(r=>r.id===id && r.hotel_boundary==='arrival');
      if(i<1)return;
      const pref=next.days[day-1], leg=rows[i].leg;
      const mode=action==='travel-mode'?el.dataset.mode:leg.resolved_mode;
      if(mode==='auto')delete pref.hotel_transfer;
      else pref.hotel_transfer={from:rows[i-1].place,to:rows[i].place,mode,choice:action==='route-choice'?Number(el.dataset.choice):0};
      await commit(next);return;
    }
    if (a.done || a.locked) return;
    if (action === 'travel-mode') {
      delete a.route_from;
      a.travel_mode = el.dataset.mode;
      if (a.travel_mode === 'auto') delete a.route_choice;
      else a.route_choice = 0;
    }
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
            toast('方案已应用，地图与时间线已同步。可在“今日”撤销。');
        }
    }
    catch (err) {
        toast(err.message);
    }
} if (action === 'undo' || action === 'redo') {
    await performHistory(action);
} if (['remove-stop','delete','confirm-remove-stop'].includes(action)) {
    const stop=state.activities.find(a=>a.id===id);
    if(!stop||stop.done||stop.locked||stop.day_pinned||readonly)return;
    if(action==='confirm-remove-stop'&&(el.dataset.trip!==state.id||Number(el.dataset.version)!==state.version)){toast('行程已更新，请重新选择要移除的站点');return;}
    const children=state.activities.filter(a=>a.parent_activity_id===id);
    if(children.length&&action!=='confirm-remove-stop'){
        modal('移除'+placeForView(stop.place).name+'？','<p>区域内的 '+children.length+' 处安排将成为当天的独立站点。</p>',
            '<button type="button" class="secondary" data-action="close">取消</button>'+button('confirm-remove-stop','确认移除这一站','移除这一站','library-destructive',id,`data-trip="${esc(state.id)}" data-version="${state.version}"`));
        return;
    }
    const owner=state.id,name=placeForView(stop.place).name, fromCard=el.closest('[data-card]');
    const stops=state.activities.filter(a=>a.day===stop.day),pos=stops.indexOf(stop);
    const neighbor=stops[pos+1]||stops[pos-1];
    const next = clone(state);
    next.activities = next.activities.filter(a => a.id !== id);
    next.activities.forEach(a=>{if(a.parent_activity_id===id)delete a.parent_activity_id;});
    if (await commit(next) && state.id===owner) {
        if(el.closest('#modal'))close({dismiss:true});
        if(fromCard||action==='confirm-remove-stop'){
            const focus=neighbor&&document.querySelector(`[data-card="${CSS.escape(neighbor.id)}"] .stop-pick`);
            (focus||document.querySelector('[aria-label="添加第一站"],[aria-label="添加地点"],.trip-switch'))?.focus({preventScroll:true});
        }
        toast('已移除「'+name+'」',state.version);
    }
} if (action === 'unlock') {
    showLocked(id);
} if (action === 'confirm-unlock' && !readonly) {
    const next = clone(state), a = next.activities.find(a => a.id === id);
    a.locked = false;
    delete a.arrival_buffer;
    delete a.slot_locked;
    delete a.fixed;
    delete a.day_pinned;
    a.reason = '用户主动解锁';
    if (await commit(next, false)) {
        close();
        toast('已解锁安排');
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
    if(!await prepareGrouping(livePlace(id)))return;
    const cancel = el.closest('#modal') ? button('place-info', '返回地点详情', '返回详情', 'secondary', id) :
        '<button class="secondary" data-action="close">取消</button>';
    const placement=target=>{const parent=findParentActivity(state,livePlace(id)||p,target,groupingPlaces(livePlace(id)));return parent?'安排在 '+placeForView(parent.place).name+' 内，自动排进该区域的游览段。原游览时间保留，新增停留单独计时。':'排在当天末尾的固定事项之前，保存后可一键优化当天顺序。';};
    // 设为起点：当天尚无起点时可选。起点是出发原点，不算游览点，停留时长可为 0。
    const dayHasDeparture=d=>state.activities.some(a=>a.day===d&&a.departure===true);
    const departureChoice=d=>dayHasDeparture(d)?'<p class="muted">当天已有起点：'+esc(placeForView(state.activities.find(a=>a.day===d&&a.departure===true).place).name)+'</p>':
      '<label class="departure-choice"><input type="checkbox" name="departure">设为起点</label><p class="small muted">起点是当天出发原点，不作为景点、车站、餐馆或机场；停留时长可填 0 分钟。</p>';
    modal('排入行程', `<div class="place-confirm">${placeIdentity(p)}</div><form id="add-form" data-id="${esc(id)}">${durationInput(p.duration || 60)}<label class="field">选择日期<select name="day">${state.days.map(d => `<option value="${d.day}" ${day === d.day ? 'selected' : ''}>第 ${d.day} 天 · ${esc(d.date)}</option>`).join('')}</select></label><div class="departure-option">${departureChoice(day)}</div><p class="add-placement">${esc(placement(day))}</p></form>`, cancel + '<button class="primary" form="add-form" type="submit">确认排入</button>');
    const refreshPlacement=ev=>{const d=Number(ev.target.value);$('#add-form .add-placement').textContent=placement(d);
      $('#add-form .departure-option').innerHTML=departureChoice(d);
      const on=$('#add-form [name=departure]')?.checked;if(!dayHasDeparture(d)&&on)$('#add-form .add-placement').textContent='作为当天出发原点排在当天最前，不参与游玩排序与停留核算。';};
    $('#add-form [name=day]').onchange=refreshPlacement;
    $('#add-form [name=departure]')?.addEventListener('change',ev=>{
      const d=Number($('#add-form [name=day]').value);
      $('#add-form .add-placement').textContent=ev.target.checked?'作为当天出发原点排在当天最前，不参与游玩排序与停留核算。':placement(d);
    });
} if (action === 'budget') {
    const budget = personalBudget(state);
    modal('旅行预算', `<form id="budget-form">${budget.status==='legacy_unconfirmed'?'<p class="notice">旧预算 ¥'+esc(budget.amount)+' 的设置来源不明，请确认、修改或清空。确认后按已记账支出中你的份额计算，包含记入的交通费用。</p>':''}<label class="field">整趟旅行 · 我的上限（元，选填）<input name="budget" type="number" min="0" max="100000" step="0.01" value="${budget.amount??''}" aria-label="整趟旅行 · 我的上限（元，选填）" aria-describedby="personal-budget-help"><span id="personal-budget-help" class="small muted">覆盖这趟 ${state.days.length} 天的个人实付，不是每天或全体同行人的总额。留空表示未设置，填 0 表示零元上限。</span></label><label class="field">餐饮参考上限（元 / 人 / 餐，选填）<input name="mealBudget" type="number" min="0.01" max="100000" step="0.01" value="${state.meal_budget_per_person??''}" aria-label="餐饮参考上限（元 / 人 / 餐，选填）" aria-describedby="meal-budget-help"><span id="meal-budget-help" class="small muted">单独用于推荐餐馆，不会从整趟上限自动分配。留空时使用偏好中另存的餐标；那里也未设置时不预设金额。</span></label><p class="muted">实付进度按已记账支出中你的份额计算。预计费用另列；超预算会提示，仍可保存行程。</p></form>`, `<button class="primary" form="budget-form" type="submit">${budget.status==='legacy_unconfirmed'?'确认并保存':'保存预算'}</button>`);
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
    if(await openNewTrip({ ...clone(state), id: newId(), version: 1 })){history.replaceState(null, '', location.pathname);toast('已复制为我的独立行程');}
    else readonly=true;
} if (action === 'export') {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.href = url;
    a.download = '慢行-行程备份.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
} if (action === 'more') {
    showMore();
} if (action === 'install')
    installApp();
if (action === 'new') {
    newTripForm();
} if (action === 'convert-sample' && !readonly) {
    void openSampleConversion();
} if (action === 'reload') {
    location.reload();
} if (action === 'export-storage') {
    const data = Object.fromEntries(['manxing-trips-v2','manxing-prototype-v1','manxing-prototype-v1-undo'].map(key => [key, tripStorage.getItem(key)]));
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = '慢行-原始存档备份.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
} if (action === 'trips') {
    tripList();
} if (action === 'open-trip') {
    switchTrip(id);
} });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('g.marker')) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
} });
document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey)) return;
    const key = event.key.toLowerCase();
    const undo = key === 'z' && !event.shiftKey;
    const redo = (key === 'z' && event.shiftKey) || (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey);
    if ((!undo && !redo) || entryMode || readonly || itineraryDrag?.active) return;
    const target = event.target, modal = $('#modal');
    if (target.isContentEditable || target.closest?.('input, textarea, select, [role="textbox"], .travel-chat') ||
        document.body.classList.contains('mobile-chat-open') || (modal.open && modal.dataset.panel !== 'more')) return;
    event.preventDefault();
    void performHistory(undo ? 'undo' : 'redo');
});
document.addEventListener('input', e => {
    if(e.target.matches('form [name=duration]')) e.target.dataset.edited='true';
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
} if (f.id === 'trip-dates-form') {
    if (f.dataset.trip !== state.id || Number(f.dataset.version) !== state.version || !checkCurrentVersion()) {
        toast('行程已改变，请重新打开日期设置。'); return;
    }
    try {
        const next = rescheduleTrip(state, form.get('start'), form.get('end'));
        if (next === state) { close({ dismiss: true }); return; }
        if (await commit(next)) {
            if ($('#trip-dates-form') === f) close({ dismiss: true });
            toast('行程日期已更新');
        }
    } catch (error) { toast(error.message); }
    return;
} if (f.id === 'day-times-form') {
    if (f.dataset.trip !== state.id || Number(f.dataset.version) !== state.version) { toast('行程已改变，请重新打开每日时间'); return; }
    const next = clone(state);
    const minutes = value => value ? Number(value.slice(0,2))*60+Number(value.slice(3)) : null;
    next.days = next.days.map(d => ({...d, ...(d.rest_day!==undefined || form.has('rest-'+d.day)?{rest_day:form.has('rest-'+d.day)}:{}), start: minutes(String(form.get('start-'+d.day))), end: form.get('end-'+d.day) ? minutes(String(form.get('end-'+d.day))) : f.querySelector('[name="end-'+d.day+'"]').dataset.midnight === 'true' ? 1440 : null}));
    if (!isTrip(next)) { toast('请检查每日时间，结束时间须晚于开始时间，也可以留空'); return; }
    if (await commit(next)) { close({dismiss:true}); toast('每日时间已保存'); }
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
    const ids = [...checkedPlaces];
    let duration;try{duration=readDuration(form);}catch(error){toast(error.message);return;}
    const next = clone(state), target = Number(form.get('day'));
    if (!ids.length || ids.some(id => !ensurePlaceReference(id, next))) return;
    const duration_source='manual';
    const added = ids.map(id => ({ id: newId(), place: id, day: target, duration, duration_source }));
    for(const a of added)insertActivity(next,a,livePlace(a.place),groupingPlaces(livePlace(a.place)));
    if (await commit(next)) finishPlaceAdd(added);
    return;
} if (f.id === 'time-form') {
    const minute = value => { if (!/^\d{2}:\d{2}$/.test(value)) return NaN; const [h, m] = value.split(':').map(Number); return h * 60 + m; };
    const start = minute(String(form.get('start_time'))), end = minute(String(form.get('end_time')));
    if (!Number.isInteger(start) || !Number.isInteger(end) || end - start < 15) { toast('结束须晚于开始，停留至少 15 分钟；本轮仅支持同一天。'); return; }
    const next = clone(state), a = next.activities.find(a => a.id === f.dataset.id);
    a.duration = end - start;
    a.duration_source = 'manual';
    if (form.get('start_mode') === 'manual') a.planned_start = start;
    else delete a.planned_start;
    if (await commit(next)) { close(); toast('时间已保存，后续安排已重算。'); }
    return;
} if (f.id === 'edit-form') {
    const next = clone(state), a = next.activities.find(a => a.id === f.dataset.id);
    if (f.elements.duration.dataset.edited || a.duration !== +form.get('duration')) a.duration_source='manual';
    a.duration = +form.get('duration');
    const fixedTime = form.get('fixed_time');
    if (fixedTime) { const [h, m] = String(fixedTime).split(':').map(Number); a.locked = true; a.slot_locked=true; a.fixed = h * 60 + m; a.reason = '用户确认的固定开始时间'; }
    const children=next.activities.filter(x=>x.parent_activity_id===a.id);
    a.day = +form.get('day');
    if(a.parent_activity_id&&next.activities.find(x=>x.id===a.parent_activity_id)?.day!==a.day)delete a.parent_activity_id;
    children.forEach(c=>c.day=a.day);
    next.activities = next.activities.filter(x => x.id !== a.id&&!children.some(c=>c.id===x.id));
    const indices = next.activities.map((x, i) => x.day === a.day ? i : -1).filter(i => i >= 0), pos = +form.get('position');
    next.activities.splice(indices[pos] ?? ((indices.at(-1) ?? next.activities.length - 1) + 1), 0, a,...children);
    next.activities=next.days.flatMap(d=>arrangeGroups(next.activities.filter(x=>x.day===d.day)));
    if (await commit(next)) {
        close();
        toast('修改已保存，地图、时间和费用已同步。');
    }
} if (f.id === 'conditions-form')
    showProposal(f.dataset.id, +form.get('minutes')); if (f.id === 'add-form') {
    const departure=form.get('departure')==='on';
    let duration;try{duration=readDuration(form,{min:departure?0:15,label:departure?'起点停留时间':'停留时间'});}catch(error){toast(error.message);return;}
    const next = clone(state), d = +form.get('day');
    // 起点默认锁定：固定在当天最前不可拖动；固定开始时间取当天出发时刻（未设置时按 09:00）。
    const fixed = next.days[d-1]?.start ?? 540;
    const a = { id: newId(), place: f.dataset.id, day: d, duration, duration_source:'manual',
      ...(departure&&{departure:true,locked:true,slot_locked:true,fixed,reason:'设为起点时默认锁定，可手动解锁'}) };
    if (!ensurePlaceReference(a.place, next)) return;
    if (departure) {
      // 起点固定排当天最前，只是出发原点，不参与游玩排序。
      const first = next.activities.findIndex(x => x.day === d);
      next.activities.splice(first < 0 ? next.activities.length : first, 0, a);
    } else insertActivity(next,a,livePlace(a.place),groupingPlaces(livePlace(a.place)));
    if (await commit(next)) finishPlaceAdd([a]);
} if (f.id === 'budget-form') {
    let next;
    try { next = updateBudgets(state, {budget:form.get('budget'), mealBudget:form.get('mealBudget')}); }
    catch (error) { toast(error.message); return; }
    if (await commit(next)) {
        close();
        toast('预算已更新。');
    }
} });
function sortContext() {
    return !readonly && !checkingChange && !entryMode ? `${state.id}:${state.version}:${day}` : '';
}
function siblingUnits(id) {
    const rows = state.activities.filter(a => a.day === day), row = rows.find(a => a.id === id);
    return row ? sortUnits(rows, row) : [];
}
async function saveOrder(id, target, edge, token, landing) {
    if (!token || token !== sortContext() || !checkCurrentVersion()) { toast('行程已改变或正在保存，请重新排序。'); return false; }
    try {
        const next = reorderActivity(state, id, target, edge);
        if (next === state || !await commit(next, true, landing)) return false;
        if (!landing) document.querySelector(`[data-reorder-handle][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
        toast('行程顺序已更新');
        return true;
    } catch (error) { toast(error.message); return false; }
}
async function stepActivity(id, direction, token = sortContext()) {
    const units = siblingUnits(id), i = units.findIndex(group => group[0].id === id);
    if (i < 0) return;
    const up = direction === 'up', target = units[i + (up ? -1 : 1)];
    if (!target) { toast(up ? '已经排在最前面了' : '已经排在最后面了'); return; }
    await saveOrder(id, target[0].id, up ? 'before' : 'after', token);
}
function finishDrag(){
    if(routeRenderDeferred)requestAnimationFrame(()=>{
        if(routeRenderDeferred&&!itineraryDrag.active&&!shelfDrag.active&&!checkingChange)render({refresh:false});
    });
}
shelves=createDayShelves({get:()=>({trip:state,day,readonly}),token:sortContext,place:placeForView,
    ensureRef:ensurePlaceReference,commit,render:()=>render({refresh:false}),modal,close,toast,
    askHotels:(ref,q)=>assistantUI?.open({type:'place',place_id:ref.providerId,name:ref.name},q),
    grouping:groupingPlaces,prepareGroup:prepareGrouping});
shelfDrag=installShelfDrag($('#app'),{context:sortContext,insert:shelves.insert,onFinish:finishDrag});
itineraryDrag=installItineraryDrag($('#app'),{context:sortContext,onDrop:saveOrder,onStep:stepActivity,
    destinations:id=>canChangeDay(state,id)?state.days.filter(d=>d.day!==day):[],
    async onChangeDay(id,target,token){
      if(!token||token!==sortContext()||!checkCurrentVersion())return false;
      try{
        const next=moveGroupToDay(state,id,target);
        if(!await commit(next))return false;
        day=target;selected=id;expandedStop=null;render();
        document.querySelector(`[data-reorder-handle][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
        toast('已移到第 '+target+' 天');return true;
      }catch(error){toast(error.message);return false;}
    },
    returnKind:shelves.returnKind,onReturn:shelves.moveBack,onFinish:finishDrag});
window.addEventListener('keydown',event=>{if(event.key==='Escape'&&shelves.placement()&&!$('#modal').open)shelves.cancel();});
function refreshAccountData({keys = [],conflicts = []} = {}) {
    if (keys.includes('preferences')) void assistantUI?.reloadPreferences();
    if (keys.some(k => k.startsWith('thread:'))) {
        void assistantUI?.refreshSyncedThreads?.(keys);
        if (entryMode === 'welcome' && !$('#modal').open) render({refresh:false});
    }
    if (conflicts.length) toast('另一台设备也修改了资料，已保留冲突副本。');
    if (keys.length && !keys.some(k => k.startsWith('trip:'))) return;
    reloadSavedTrip(true);
}
window.addEventListener('storage', e => {
    if (e.key === workspace.libraryKey && !readonly && e.newValue) reloadSavedTrip(false);
});
function reloadSavedTrip(fromCloud) {
    try {
    const latest = readSavedTrip(tripStorage, state.id);
    if (!latest && (lastSavedVersion !== null || entryMode === 'welcome')) {
        const remaining = openLibrary(tripStorage).state;
        if (lastSavedVersion !== null || remaining) displayLocalTrip(remaining);
        return;
    }
    if (latest && (latest.version !== lastSavedVersion || (fromCloud && JSON.stringify(latest) !== JSON.stringify(state)))) {
        state = latest;
        lastSavedVersion = latest.version;
        historyStatus = readHistoryStatus(tripStorage, state.id);
        pending = null;
        render();
        if (!fromCloud) toast('另一标签页更新了行程，请重新查看建议。');
    }
}
catch { }
}
render();
hydratePlaces();
assistantUI=installTravelAssistant({
    getContext:()=>entryMode?null:{trip:clone(readonly?state:readSavedTrip(tripStorage,state.id)||state),day,readonly},
    prepare:()=>{close({dismiss:true});clearChatRoute();},toast,
    pickTopic:pickDiscussionPlace,pickLocation:pickManualLocation,
    preferences:showPreferences,
    savedTrips:()=>listSavedTrips(tripStorage),
    previewConversation:id=>previewSavedConversation(id,()=>close({dismiss:true})),
    recommend(pois,origin){if(pois.length&&!mapFocus){mapFocus=true;render({refresh:false});}markChatPlaces(pois,origin);},
    async showPlace(id,resume){mapFocus=true;render({refresh:false});await openMapPlace(id,resume);},
    async addPlace(id,resume){mapFocus=true;render({refresh:false});await openMapPlace(id,resume);},
    showRoute(block,resume){mapFocus=true;render({refresh:false});returnToChat=resume;modal('路线 · '+block.to.name,`<p>${esc(block.from.name)} → ${esc(block.to.name)}</p><p class="assistant-metrics">约 ${esc(block.route.minutes)} 分钟</p><p class="small">关闭卡片可回到刚才的对话。</p>`,'',true);$('#modal').classList.add('map-guide');showChatRoute(block);},
    saveCandidate:shelves.fromAssistant,
    accept:acceptAssistantProposal,
});
workspaceReady = true;
if (!readonly) workspace.start();
const entryURL = new URL(location.href);
if (!readonly && entryURL.searchParams.get('account') === 'login') {
    entryURL.searchParams.delete('account');
    history.replaceState(null, '', entryURL);
    accountUI.show();
}
async function previewSavedConversation(id,back) {
    const viewingTrip=state.id,thread=await readConversation(id);
    if(readonly||state.id!==viewingTrip)return;
    if(!thread){toast('这段对话已删除');return;}
    const owner=readSavedTrip(tripStorage,thread.tripId);
    showConversationPreview(thread,owner,{modal,back,resume:async()=>{
        if(readonly||state.id!==viewingTrip||!await switchTrip(thread.tripId,thread.scope))return;
        await assistantUI.open(null,null,{}, {id:thread.id});
    }});
}
async function showWelcomeArchive(){
    const entries=await conversationIndex();
    if(entryMode!=='welcome')return;
    if(!entries.length){close({dismiss:true});render();return;}
    modal('历史对话','<div class="assistant-history-list">'+historyListHTML(entries,listSavedTrips(tripStorage))+'</div>');
    $('#modal .assistant-history-list').onclick=async event=>{
        const target=event.target.closest('button');if(!target)return;
        try{
            if(target.dataset.chatThread)await previewSavedConversation(target.dataset.chatThread,showWelcomeArchive);
            if(target.dataset.chatDelete){await deleteThread(target.dataset.chatDelete);await showWelcomeArchive();}
        }catch(error){toast(error.message);}
    };
}
function pickDiscussionPlace(onPick) {
    const {id:tripId,city}=state;
    modal('搜索其他地点','<form class="shelf-search" data-topic-search><input type="search" name="query" aria-label="地点名称" placeholder="搜索'+esc(city)+'的地点" required maxlength="80"><button class="primary">搜索</button></form><p role="status" data-topic-status></p><div class="shelf-results" data-topic-results></div>');
    const dialog=$('#modal'), form=dialog.querySelector('[data-topic-search]'), status=dialog.querySelector('[data-topic-status]'), list=dialog.querySelector('[data-topic-results]');
    let request, candidates=[];
    dialog.addEventListener('close',()=>request?.abort(),{once:true});
    form.onsubmit=async ev=>{
        ev.preventDefault();
        const query=form.elements.query.value.trim();
        if(!query)return;
        request?.abort();request=new AbortController();
        const {signal}=request;
        const active=()=>!signal.aborted&&dialog.open&&form.isConnected&&state.id===tripId;
        candidates=[];list.replaceChildren();status.textContent='正在搜索…';
        try{
            const result=await searchPlaces(city,query,signal);
            if(!active())return;
            candidates=result.candidates;
            status.textContent=candidates.length?'选择要讨论的地点':'没有找到，可换一个名称。';
            list.innerHTML=candidates.map(p=>'<button type="button" class="shelf-choice" data-topic-id="'+esc(p.provider_id)+'"><span><strong>'+esc(p.name)+'</strong><small>'+esc(p.address||p.district||city)+'</small></span>'+icon('chevron')+'</button>').join('');
        }catch(err){if(active())status.textContent=err.message;}
    };
    list.onclick=ev=>{
        const id=ev.target.closest('[data-topic-id]')?.dataset.topicId;
        const selected=candidates.find(p=>p.provider_id===id);
        if(!selected||state.id!==tripId)return;
        close({dismiss:true});
        void onPick({type:'place',place_id:id,name:selected.name});
    };
    form.elements.query.focus();
}
async function acceptAssistantProposal(proposal,threadId) {
    if(readonly){toast('只读行程不能修改');return false;}
    if(!navigator.locks){toast('当前浏览器不支持安全保存，请使用新版浏览器');return false;}
    return navigator.locks.request('manxing-trip-library',async()=>{
        try{
            const current=readSavedTrip(tripStorage,proposal.trip_id);
            if(state.id!==proposal.trip_id)throw Error('请回到这份旅行后再接受');
            if(current?.accepted_proposals?.includes(proposal.id)){toast('这份建议已保存');return true;}
            const conversation=await updateThread(threadId,t=>t);
            assertCurrentProposal(conversation,current,proposal);
            const response=await fetch('/api/assistant/accept',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({proposal,current,memory_revision:conversation.memory.revision,
                conversation_id:threadId,evidence_session:conversation.evidence_session,current_preview_id:conversation.conversation_state?.pending?.proposal_id})});
            const result=await response.json();if(!response.ok||!result.ok)throw Error(result.message||'保存前复核未通过');
            const latest=readSavedTrip(tripStorage,current.id),currentMemory=await updateThread(threadId,t=>t);
            if(latest.version!==current.version||currentMemory.memory.revision!==conversation.memory.revision)throw Error('行程或偏好已改变，请重新生成建议');
            assertCurrentProposal(currentMemory,latest,proposal);
            const next={...result.next,accepted_proposals:[...(current.accepted_proposals||[]),proposal.id].slice(-50)};
            const savedHistory=writeSavedTrip(tripStorage,next,current.version);
            const persisted=readSavedTrip(tripStorage,current.id);if(JSON.stringify(persisted)!==JSON.stringify(next))throw Error('保存未能确认，请重新打开旅行检查');
            state=persisted;historyStatus=savedHistory;lastSavedVersion=state.version;pending=null;day=proposal.day;routeRevision='';render();toast(proposal.operation==='multi_day'?'已更新所选日期，可撤回':'已更新 DAY '+day+'，可撤回');return true;
        }catch(err){toast(err.message);return false;}
    });
}
window.addEventListener('keydown',e=>{ if(e.key==='Escape' && $('#modal').open && $('#modal').classList.contains('map-guide') && !$('#modal').matches(':modal')){e.preventDefault();close();} });
$('#modal').addEventListener('cancel', e => {
    e.preventDefault();
    const cancelDeletion = $('#modal [data-library-cancel]');
    if (cancelDeletion) { cancelDeletion.click(); return; }
    proposalSequence++;
    close();
});
async function showPreferences(scope){
    const trip=entryMode||readonly?null:state;
    if(!trip&&scope==='trip'){toast('请先打开自己的行程');return;}
    await openPreferenceEditor({trip,account:!!accountSession.user,initial:scope,modal,onChange:()=>assistantUI?.reloadPreferences()});
}
function moreMenuPosition() {
    const d = $('#modal');
    return {
        scrollTop: d.querySelector('.dialog-body').scrollTop,
        action: d.contains(document.activeElement) ? document.activeElement.dataset.action : undefined,
    };
}
function showMore(previous = null) {
    const d = $('#modal');
    delete d.dataset.panel;
    modal('更多', moreMenuHTML({installed:appInstaller.installed}));
    d.dataset.panel = 'more';
    if (previous) {
        d.querySelector('.dialog-body').scrollTop = previous.scrollTop;
        const target = previous.action && d.querySelector(`[data-action="${CSS.escape(previous.action)}"]:not([disabled])`);
        (target || d.querySelector('[data-action="close"]')).focus({ preventScroll: true });
    }
}
function installApp() { return appInstaller.open(); }
window.addEventListener('online', () => { routeRevision = ''; render(); });
window.addEventListener('offline', render);
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(reg => { setTimeout(() => { const urls = [location.origin + '/', ...performance.getEntriesByType('resource').map(r => r.name)]; reg.active?.postMessage({ type: 'CACHE_APP', urls }); }, 1500); }).catch(() => { });
}
function tripDatesForm() {
    const first = state.days[0].date, last = state.days.at(-1).date;
    const expenseCount = state.expenses?.length || 0;
    const notes = [expenseCount ? `${expenseCount} 笔实付保留原发生日期。` : '',
        state.activities.some(a => a.locked||a.day_pinned)||state.days.some(d=>d.overnight_locked) ? '固定日期的安排和已锁住宿须先解锁，才能移动对应日期。' : ''].filter(Boolean);
    modal('修改行程日期', `<p>改出发日会保留天数，每天的安排和时间一起移动。</p>
      <form id="trip-dates-form" class="trip-date-form" data-trip="${esc(state.id)}" data-version="${state.version}">
        <div class="edit-row"><label class="field">出发日期<input type="date" name="start" value="${first}" required></label>
        <label class="field">结束日期<input type="date" name="end" value="${last}" min="${first}" required></label></div>
        <output aria-live="polite">共 ${state.days.length} 天</output><div data-booking-dates class="small muted" aria-live="polite"></div>
        ${notes.length ? `<p class="small muted">${notes.join('')}</p>` : ''}</form>`,
      '<button class="secondary" data-action="close">取消</button><button class="primary" form="trip-dates-form" type="submit">保存日期</button>');
    const form = $('#trip-dates-form'), start = form.elements.start, end = form.elements.end, summary = form.querySelector('output');
    let length = state.days.length;
    form.addEventListener('input', event => {
        if (event.target === start) {
            end.min = start.value;
            const shifted = tripEndDate(start.value, length);
            if (shifted) end.value = shifted;
        }
        try {
            length = dateRange(start.value, end.value).length;
            summary.textContent = `共 ${length} 天`;
            const dates=dateRange(start.value,end.value);
            const fixed=state.activities.filter(a=>(a.locked||a.day_pinned||a.done)&&dates[a.day-1]!==state.days[a.day-1].date);
            form.querySelector('[data-booking-dates]').textContent=fixed.map(a=>state.place_refs[a.place].name+' · 须保留 '+state.days[a.day-1].date).join('，');
        } catch (error) { summary.textContent = error.message; }
        $('#modal .form-feedback').textContent = '';
    });
}
function dayTimeForm() {
    modal('每日时间', `<p>结束时间留空即可自由添加地点。有返程或休息计划时再设置。</p><form id="day-times-form" data-trip="${state.id}" data-version="${state.version}">${state.days.map(d => `<section class="day-time-row"><h3>DAY ${d.day} · ${esc(d.date)}</h3><div class="edit-row"><label class="field">开始时间<input type="time" name="start-${d.day}" value="${time(d.start)}" required></label><label class="field">结束时间（可选）<input type="time" name="end-${d.day}" value="${d.end === null || d.end === 1440 ? '' : time(d.end)}" data-midnight="${d.end === 1440}"></label></div><p class="small muted">${d.end === 1440 ? '原结束时间为 24:00，可保留或清除。' : '留空表示不设置结束时间。'}</p><button type="button" class="text-btn" data-action="clear-day-end" data-id="${d.day}">清除结束时间</button><label class="day-rest-choice"><input type="checkbox" name="rest-${d.day}" ${d.rest_day?'checked':''}>留作休息日，统筹时保留当天安排</label></section>`).join('')}</form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" form="day-times-form" type="submit">保存时间</button>');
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
        <div class="edit-row"><label class="field">每天开始<input type="time" name="dayStart" value="09:00" required></label><label class="field">每天结束（可选）<input type="time" name="dayEnd" value=""></label></div>
        <div class="edit-row"><label class="field">首日开始（可选）<input type="time" name="firstDayStart"></label><label class="field">末日结束（可选）<input type="time" name="lastDayEnd"></label></div>
        <p class="small muted">结束时间默认不设限制，需要时再填。首日开始留空跟随每天开始；末日结束留空跟随每天结束。创建后可在“每日时间”修改。</p>
      </details><p class="source-note">支持 1–14 天。</p>
    </form>`, '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="new-trip-form">创建行程</button>');
}
async function openSampleConversion() {
    const source = clone(state), ids = [...new Set([...source.activities.map(a=>a.place),...source.days.flatMap(d=>[...(d.candidates?.stay||[]),...(d.candidates?.meal||[]),d.overnight_place]).filter(Boolean)])];
    const draft = conversionDraft = { source, ids, options: {} };
    modal('用这些地点开始旅行', `<p>核对地点，选择新的出发日期。新行程将使用你核对过的地点，原行程仍可从「我的行程」打开。</p><form id="sample-conversion-form"><label class="field">出发日期<input type="date" name="date" value="${localToday()}" required></label><p class="small muted">保留原来的 ${source.days.length} 天和停留时长。每个地点都可替换，也可选择暂不带入。</p>${ids.map(id => `<section class="conversion-row" data-conversion-row="${esc(id)}"><strong>${esc(source.place_refs[id].name)}</strong><label class="field"><span class="small">新旅行中的地点</span><select name="place-${esc(id)}" required><option value="">${source.place_refs[id].providerId ? '正在核对真实地点…' : '请选择替换地点，或暂不带入'}</option><option value="skip">暂不带入新旅行</option></select></label><div class="conversion-search"><input aria-label="替换${esc(source.place_refs[id].name)}" placeholder="搜索要替换的地点"><button type="button" data-conversion-search="${esc(id)}">搜索</button></div><p class="small muted" data-conversion-note></p></section>`).join('')}</form>`, '<button class="secondary" data-action="close">保留原示例</button><button class="primary" type="submit" form="sample-conversion-form">创建我的旅行</button>');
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
async function openNewTrip(next) {
    if (readonly)
        return;
    try {
        historyStatus = await writeSavedTripCoordinated(tripStorage, next, null);
    }
    catch (error) {
        toast('创建未保存：' + error.message);
        return false;
    }
    displayLocalTrip(next);
    toast('已创建行程');
    return true;
}
function displayLocalTrip(trip,scope) {
    // Cancel work tied to the previous itinerary before showing another one.
    routeController?.abort();
    routeRevision = routeStatus = '';
    proposalSequence++;
    pending = null;
    shelves?.cancel(false);
    resetPlaceSearch();
    close({dismiss:true});
    assistantUI?.close();
    entryMode = trip ? null : 'welcome';
    state = trip || createTrip({city:'成都', startDate:localToday(), endDate:localToday()});
    lastSavedVersion = trip?.version ?? null;
    historyStatus = trip ? readHistoryStatus(tripStorage, trip.id) : {canUndo:false, canRedo:false};
    storageOK = true;
    openTripView();
    if(trip&&scope){
        const stop=scope.activity_id&&trip.activities.find(a=>a.id===scope.activity_id);
        const target=stop?.day??scope.day;
        if(trip.days.some(d=>d.day===target)){
            day=target;selected=stop?.id||trip.activities.find(a=>a.day===day)?.id;
        }
    }
    render();
    if (trip) hydratePlaces();
}
function tripList() {
    if (readonly) return;
    try {
        showTripLibrary({
            storage: tripStorage, account: !!accountSession.user, currentId: () => state.id, modal, toast,
            onRemoved(targets) {
                if (targets.some(trip => trip.id === state.id)) displayLocalTrip(openLibrary(tripStorage).state);
                return !entryMode;
            },
        });
    } catch (error) { toast(error.message); }
}
async function switchTrip(id,scope) {
    if (readonly) return false;
    try {
        const next = readSavedTrip(tripStorage, id);
        if (!next) throw Error('未找到这份行程');
        await writeSavedTripCoordinated(tripStorage, next, next.version);
        displayLocalTrip(next,scope);return true;
    } catch (error) { toast(error.message);return false; }
}
function ensurePlaceReference(id, draft) {
    if (readonly)
        return false;
    if (Object.hasOwn(draft.place_refs, id))
        return true;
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

function editCommitment(id) {
    const a=state.activities.find(row=>row.id===id);
    if(!a||a.done||readonly)return;
    if(a.locked||a.day_pinned){showLocked(id);return;}
    const date=state.days[a.day-1].date, row=schedule(state,a.day).find(r=>r.id===id);
    const key=sortContext();
    modal('固定安排','<p><strong>'+esc(place(a.place).name)+'</strong> · '+esc(date)+'</p>'+
      '<form id="commitment-form"><label class="field">固定方式<select name="kind"><option value="time">固定日期、站序和时段</option><option value="day">只固定在哪一天</option></select></label>'+
      '<fieldset data-interval><div class="time-fields"><label class="field">开始<input required name="start" type="time" value="'+(row.start==null?'':time(row.start))+'"></label>'+
      '<label class="field">结束<input required name="end" type="time" value="'+(row.end==null||row.end>=1440?'':time(row.end))+'"></label></div>'+
      '<label class="field">需提前到达（分钟）<input name="buffer" type="number" value="0" min="0" max="1439"></label></fieldset></form>',
      '<button class="secondary" data-action="close">取消</button><button class="primary" type="submit" form="commitment-form">锁定</button>');
    const form=$('#commitment-form'), interval=form.querySelector('fieldset');
    form.elements.kind.onchange=()=>{interval.disabled=interval.hidden=form.elements.kind.value==='day';};
    form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      if(key!==sortContext()){toast('行程已改变，请重新打开。');return;}
      const next=clone(state), item=next.activities.find(v=>v.id===id);
      if(form.elements.kind.value==='day')item.day_pinned=true;
      else {
        const minutes=v=>{const [h,m]=v.split(':').map(Number);return h*60+m;};
        const start=minutes(form.elements.start.value), end=minutes(form.elements.end.value), buffer=Number(form.elements.buffer.value);
        if(end<start||buffer>start){
          $('#modal .form-feedback').textContent='结束须在开始之后或与其相同，请同时核对提前量。';return;
        }
        Object.assign(item,{locked:true,slot_locked:true,fixed:start,duration:end-start,reason:'用户固定的时段'});
        if(end-start<15)item.appointment=true;
        delete item.planned_start;
        if(buffer)item.arrival_buffer=buffer;
      }
      if(await commit(next,true,undefined,item.locked?id:undefined)){close();const conflict=validate(next,next,false)[0];toast(conflict?'已固定；请调整衔接。'+conflict:'已固定安排');}
    };
}
function showLocked(id) {
    const a = state.activities.find(a => a.id === id);
    modal('这项安排已锁定', '<p><strong>'+esc(place(a.place).name)+'</strong> · '+esc(state.days[a.day-1].date)+'</p><p>'+
      (a.locked?time(a.fixed)+'–'+time(a.fixed+a.duration)+(a.arrival_buffer?'，须在 '+time(a.fixed-a.arrival_buffer)+' 前到达':''):'固定在这一天，当天顺序可以调整')+'</p>',
      button('close','继续保留','继续保留','secondary')+button('confirm-unlock','我确认解除锁定','我确认解除锁定','primary',id));
}

window.matchMedia('(min-width:960px)').addEventListener('change',()=>render({refresh:false}));

document.addEventListener('load',event=>{
    if(event.target.matches?.('img[data-place-thumbnail]'))event.target.dataset.loaded='';
},true);
document.addEventListener('error',event=>{if(event.target.matches?.('img[data-place-thumbnail]'))event.target.hidden=true;},true);

installPhotoViewer();
