import {mealBreakLabel,mealNames} from './meal-breaks.js';
// A's Today visual direction; all itinerary data and operations come from the app.
import { costs, time } from './core.js';
import { expensePersonLabel, expenseShares, formatYuan, placeExpenses } from './expenses.js';
import { navigationUrl } from './navigation.js';
import {activityGroups,activityLabels,movableUnit} from './trip-groups.js';
import {transportLabel} from './leg-transport.js';

import {dayShelves,placeGap} from './day-shelves-ui.js';
import {stopRole,visitShelf} from './day-shortlists.js';
import {personalBudget} from './budget.js';

import {esc,button,icon} from './ui-controls.js';
export {esc,button,icon};
export function illustration(place) {
  const fixture = { tea: 'tea', park: 'park', coffee: 'tea', lunch: 'food', museum: 'museum', hotel: 'stay', kuan: 'street', daci: 'street', book: 'book', station: 'stay' };
  const name = place?.name || '';
  const kind = fixture[place?.id] || (/茶|咖啡/.test(name) ? 'tea' : /博物|美术|展览/.test(name) ? 'museum' : /书/.test(name) ? 'book' : /酒店|住处/.test(name) ? 'stay' : /餐|饭|火锅/.test(name) ? 'food' : /公园|风景|西湖/.test(name) ? 'park' : 'street');
  return `/demo/assets/${kind}.svg`;
}
const art = (p, size = 58) => {
  if(!p?.providerId&&!p?.provider_id)return `<img src="${illustration(p)}" alt="${esc(p?.name)}插画占位" width="${size}" height="${size}">`;
  const photo=p.photos?.find(item=>/^https:\/\//i.test(item?.url));
  return `<span class="place-thumbnail" style="--thumb-size:${size}px">${icon('map')}${photo?`<img data-photo-gallery="${esc(JSON.stringify(p.photos.filter(x=>/^https:\/\//i.test(x.url))))}" data-photo-index="0" data-place-thumbnail src="${esc(photo.url)}" alt="${esc(p.name)}" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:''}</span>`;
};
export const range = a => a.start == null ? '时间待定' : a.end == null ? time(a.start)+' 起' : a.end===a.start ? time(a.start) : `${time(a.start)}–${time(a.end)}`;
function dateEditButton(readonly) {
  return readonly ? '' : button('trip-dates', '修改行程日期', icon('calendar') + '<span>改日期</span>', 'date-edit');
}
export function daysHTML(state, day, readonly = false) {
  return `<div class="trip-dates-bar"><div class="days" aria-label="选择日期">${state.days.map(d => `<button type="button" data-action="day" data-id="${d.day}" class="${d.day === day ? 'active' : ''}" aria-pressed="${d.day === day}"><span>DAY ${d.day}</span><strong>${esc(d.date.slice(5).replace('-', '.'))}</strong><small>${new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: state.timezone }).format(new Date(d.date + 'T12:00:00+08:00'))}</small></button>`).join('')}</div><div class="trip-date-tools"><span data-weather-slot></span>${readonly?'':button('trip-requirements','本次行程要求',icon('list')+'<span>行程要求</span>','date-edit')}${dateEditButton(readonly)}</div></div>`;
}
function timeButton(a, ctx) {
  const editable = !ctx.readonly && !a.done && !a.locked;
  if(a.visit_kind&&!a.pending_place){
    const label=a.visit_kind==='stay'?(a.start==null?'时间待定':time(a.start)):range(a);
    return editable?button('shelf-edit','编辑'+ctx.place(a.place).name+'安排',esc(label)+icon('edit'),'time-range',a.id):'<span class="time-range">'+esc(label)+'</span>';
  }
  return button(editable ? 'edit-time' : 'locked-time', `${editable ? '修改' : '查看'}${ctx.place(a.place)?.name}起止时间`, `${range(a)}${editable ? icon('edit') : ''}`, 'time-range', a.id);
}
function commitmentButton(a,ctx) {
  if(ctx.readonly||a.done)return '';
  const active=a.locked||a.day_pinned;
  return button('commitment',(active?'查看':'锁定')+ctx.place(a.place).name+'的安排',icon(active?'lock':'unlock'),'commitment-button'+(active?' is-locked':''),a.id,'title="'+(active?'查看或解锁':'固定日期或时间')+'"');
}
function expenseBadge(activity, ctx) {
  const date = ctx.state.days[activity.day - 1].date;
  const count = placeExpenses(ctx.state, activity.place, date).length;
  if (!count) return '';
  return button('detail', `查看${ctx.place(activity.place).name}当天已记的 ${count} 笔支出`,
    `<span>${icon('wallet')} 已记 ${count} 笔</span>`, 'recorded-expense', activity.id, 'data-show-expenses');
}
export function cardHTML(a, i, ctx, compact = false) {
  const p = ctx.place(a.place);
  const active = a.id === (compact ? ctx.selected : ctx.expandedStop);
  const expanded = !compact && active;
  const editable = !a.done && !a.locked && !ctx.readonly;
  const removable = editable && !a.day_pinned;
  const remove = removable ? button('remove-stop','移除'+p.name,icon('trash'),'remove-stop',a.id,'title="从当天行程移除"') : '';
  const address = p.address || p.area;
  const name = esc(p.name);
  const canReturn = editable && !a.pending_place && visitShelf(ctx.state,a) && !ctx.rows.some(r=>r.parent_activity_id===a.id);
  const canReorder = !ctx.readonly && (ctx.movable?.has(a.id) || canReturn);
  const placeholder=a.duration_source==='default'||a.duration_source==null&&a.duration===60;
  const durationLabel=(a.duration_source==='guide'?'预计 ':a.duration_source==='suggested'?'建议 ':placeholder&&!a.locked&&!a.day_pinned&&a.planned_start==null?'暂按 ':'')+a.duration+' 分钟';
  const meta=a.visit_kind==='stay'?stopRole(ctx.rows,a):a.visit_kind==='meal'?((mealNames[a.meal_period]||'用餐')+(a.duration?' · '+a.duration+' 分钟':'')+(a.meal_budget_per_person?' · 每人 ≤ ¥'+a.meal_budget_per_person:'')):(a.duration===0&&a.appointment?'固定时刻':durationLabel)+' · '+(p.kind||'地点');
  const grip = canReorder && !compact ? `<button type="button" class="reorder-handle" data-reorder-handle data-id="${esc(a.id)}"
    aria-label="调整${name}顺序" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight" aria-description="上下排序，拖到日期或按左右方向键换天。"
    title="拖动排序，拖到日期可换天"><span class="grip-dots" aria-hidden="true"></span></button>` : '';
  return `<article class="stop activity ${active ? 'selected' : ''} ${a.done ? 'done' : ''}" data-card="${esc(a.id)}" data-sort-parent="${esc(a.parent_activity_id || '')}">
    <div class="time-column"><span class="stop-number">${a.done ? icon('check') : ctx.labels?.get(a.id)||i+1}</span>${grip}</div>
    <div class="stop-body">
      <div class="stop-main">
        ${button('select', compact ? `选中${p.name}` : `${expanded ? '收起' : '展开'}${p.name}安排`,
          `${art(p)}<span>${a.parent_activity_id?'<small class="child-place-context">'+esc(ctx.place(ctx.state.activities.find(x=>x.id===a.parent_activity_id).place).name)+'内</small>':''}<strong>${name}</strong><span class="stop-meta">${esc(meta)}${a.visit_note?' · '+esc(a.visit_note):''}</span>
          ${expanded && address && address !== ctx.state.city ? `<small class="stop-address">${esc(address)}</small>` : ''}</span>`,
          'stop-pick', a.id, compact ? `aria-pressed="${active}"` : `aria-expanded="${expanded}"`)}
        ${button('detail', `${p.name}详情`, icon('chevron'), 'icon-btn', a.id)}
      </div>
      <div class="stop-time">${timeButton(a, ctx)}${commitmentButton(a,ctx)}${a.done ? '<span class="tag neutral">已完成</span>' : a.locked ? '<span class="tag locked">固定安排'+(a.arrival_buffer?' · 提前 '+a.arrival_buffer+' 分钟到':'')+'</span>' : a.day_pinned?'<span class="tag locked">固定日期</span>':a.planned_start !== undefined ? '<span class="tag neutral">已设时间</span>' : ''}${compact ? '' : expenseBadge(a, ctx)}${remove}</div>
      ${(a.breaks||[]).filter(slot=>slot.meal==='rest').map(slot=>'<div class="meal-break">'+icon('clock')+'<span>'+esc(mealBreakLabel(slot,time))+'</span></div>').join('')}
      ${a.locked&&(a.conflict||a.uncertain)?'<small class="booking-conflict">'+(a.conflict?'按当前路线赶不上，预计 '+time(a.arrival)+' 到，须在 '+time(a.fixed-(a.arrival_buffer||0))+' 前到。':'到达时间待核对，已保留预约时段。')+'</small>':''}
      ${expanded ? `<div class="stop-actions">
        ${editable && !a.visit_kind ? button('extend', '调整后续安排', icon('plus') + ' 调整后续', 'primary stop-extend', a.id) :
          button(a.locked && !ctx.readonly ? 'unlock' : 'detail', '查看安排', '查看安排', 'secondary stop-extend', a.id)}
        ${button('mobile', '在地图上查看', icon('map') + ' 地图', 'text-btn', 'map')}
        ${editable ? `<span class="stop-edit">${button(a.pending_place?'edit-time':a.visit_kind?'shelf-edit':'edit', `编辑${p.name}`, icon('edit') + ' 编辑', 'text-btn', a.id)}</span>` : ''}
      </div>` : ''}
    </div>
  </article>`;
}
export function reservedMealCards(activity,ctx){
  return (activity.breaks||[]).filter(slot=>Object.hasOwn(mealNames,slot.meal)).map(slot=>{
    const editable=!ctx.readonly&&!activity.done&&!activity.locked&&activity.planned_start==null;
    return `<article class="reserved-meal-card" data-reserved-meal="${slot.meal}" data-meal-host="${esc(activity.id)}"><span class="reserved-meal-symbol" aria-hidden="true">${icon('meal')}</span><div><strong>${mealNames[slot.meal]}空档</strong><span>${esc(slot.start==null?'时间待定':time(slot.start)+'–'+time(slot.end))} · ${slot.minutes} 分钟</span><small>餐馆待定${slot.budget_per_person?' · 每人 ≤ ¥'+slot.budget_per_person:''}</small></div>${editable?button('edit-meal','调整'+mealNames[slot.meal]+'空档',icon('edit'),'icon-btn',activity.id,'data-meal="'+slot.meal+'"'):''}</article>`;
  }).join('');
}
const transportOptions = [
  ['auto', '自动选择', 'sparkle'],
  ['walking', '步行', 'walk'],
  ['cycling', '骑行', 'bike'],
  ['transit', '公交／地铁', 'bus'],
  ['driving', '打车／驾车', 'car'],
];

export function transportHTML(a, ctx) {
  const leg = a.leg;
  if (!leg) return '';
  if (leg.status === 'awaiting_place')return '<div class="leg transport"><p>餐馆待定，选店后核验接驳</p>'+button('mobile','选择餐馆','选择餐馆','text-btn','places')+'</div>';
  if (leg.status === 'sample') return `<div class="leg transport" data-leg="${esc(a.id)}"><span class="fixture-leg">${icon('walk')} 交通待核验 <small>示例地点</small></span></div>`;
  const fixture = ctx.state.route_source === 'fixture';
  const mode = leg.resolved_mode;
  const name = leg.planned?transportLabel(leg.planned):leg.mode;
  const distance = leg.distance_m == null ? '' : ` · ${leg.distance_m < 1000 ? `${leg.distance_m} 米` : `${(leg.distance_m / 1000).toFixed(1)} 公里`}`;
  const liveDuration = leg.minutes == null ? (leg.status === 'pending' ? '查询中' : '暂无耗时') : `约 ${leg.minutes} 分钟`;
  const duration = leg.planned
    ? `计划 ${leg.planned.minutes} 分钟`+(leg.minutes!=null&&(leg.minutes!==leg.planned.minutes||mode!==leg.planned.mode)?' · 当前'+leg.mode+liveDuration:'')
    : liveDuration;
  const nav = !fixture && mode && mode !== 'auto' && navigationUrl(ctx.place(leg.from_place), ctx.place(leg.to_place), mode, ctx.mobile);
  const displayMode = mode === 'subway' ? 'transit' : mode;
  const glyph = transportOptions.find(([value]) => value === displayMode)?.[2] || 'sparkle';
  const menu = fixture ? `<span class="fixture-leg">${icon(name === '步行' ? 'walk' : 'bus')}${esc(name)} · ${duration}<small>示例</small></span>` :
    `<details class="transport-menu"><summary aria-label="切换到${esc(ctx.place(a.place).name)}的交通方式">${icon(glyph)}<span>${esc(name)} · ${duration}${distance}</span>${icon('down')}</summary><div class="transport-options">${transportOptions.map(([value, label, symbol]) => {
      const checked = leg.preference === value || leg.preference === 'subway' && value === 'transit';
      return button('travel-mode', label, icon(symbol) + '<span>' + label + '</span>' + (checked ? icon('check') : ''), 'mode-option', a.id,
        `data-mode="${value}" ${ctx.readonly || a.done || a.locked || leg.preference === value ? 'disabled' : ''}`);
    }).join('')}</div></details>`;
  let directions = '';
  if (mode === 'cycling' && !ctx.mobile) {
    if (leg.polylines?.length) directions = button('mobile', '在行程地图查看骑行路线', icon('map') + ' 查看路线', 'directions text-btn', 'map', `data-focus-leg="${esc(a.id)}"`);
  } else if (nav) {
    directions = `<a class="directions" href="${esc(nav)}" target="_blank" rel="noopener noreferrer" aria-label="去高德导航到${esc(ctx.place(a.place).name)}">导航 ${icon('arrow')}</a>`;
  }
  return `<div class="leg transport" data-leg="${esc(a.id)}"><div class="transport-line">${menu}${directions}</div>${leg.stale?'<p class="route-stale">'+(leg.refresh_failed?'更新失败，保留上次成功路线':'上次成功路线已过期，正在更新')+'；耗时待重新核验。'+button('routes-retry','重试交通更新','重试','text-btn')+'</p>':''}${!fixture && leg.minutes == null && leg.status !== 'pending' ? button('route-help', '查看交通问题并重试', '查看原因与重试', 'route-help text-btn', a.id) : ''}</div>`;
}
function timeline(ctx, compact = false) {
  const groups = activityGroups(ctx.rows), movable = new Set();
  for (const group of groups) {
    if ((groups.length > 1 || ctx.state.days.length>1) && movableUnit(group) && group.every(a=>a.departure!==true)) movable.add(group[0].id);
    if (group.length > 2) for (const child of group.slice(1)) if (movableUnit([child])&&child.departure!==true) movable.add(child.id);
  }
  const view = { ...ctx, labels: activityLabels(ctx.rows.filter(a=>!a.hotel_boundary)), movable };
  const rowHTML = activity => activity.departure===true
    ? '<div class="departure-point" data-departure="'+esc(activity.id)+'" title="当天出发原点，不算游览点">'+icon('pin')+
      '<small>起点 · 当天出发原点'+(activity.duration?' · 停留 '+esc(activity.duration)+' 分钟':'')+'</small><strong>'+esc(ctx.place(activity.place).name)+'</strong>'+
      (ctx.readonly?'':button('commitment',(activity.locked?'查看或解锁':'锁定')+'起点的安排',icon(activity.locked?'lock':'unlock'),'commitment-button'+(activity.locked?' is-locked':''),activity.id,'title="起点默认锁定，固定在当天最前"'))+'</div>'
    : transportHTML(activity, view) + cardHTML(activity, ctx.rows.indexOf(activity), view, compact)+reservedMealCards(activity,view);
  return `<div class="timeline" data-scroll="timeline">${groups.map(([parent, ...children]) => {
    if(parent.hotel_boundary){
      const leaving=parent.hotel_boundary==='departure', label=leaving?'从昨晚的酒店出发':'回到今晚的酒店';
      return (!compact&&!leaving?placeGap(ctx):'')+transportHTML(parent,view)+'<div class="hotel-boundary" data-hotel-boundary="'+parent.hotel_boundary+'">'+icon('stay')+
        button('shelf-detail',label+' · '+ctx.place(parent.place).name,'<small>'+label+' · '+esc(time(parent.start))+'</small><strong>'+esc(ctx.place(parent.place).name)+'</strong>','hotel-boundary-name',parent.place,'data-kind="stay"')+'</div>';
    }
    const id = esc(parent.id), gap=compact?'':placeGap(ctx,parent.id);
    if (!children.length) return `${gap}<div data-sort-unit="${id}">${rowHTML(parent)}</div>`;
    return `${gap}<section class="scenic-group" data-scenic-group="${id}" data-sort-unit="${id}">${rowHTML(parent)}
      <div class="scenic-children" aria-label="${esc(ctx.place(parent.place).name)}内的安排"><p class="scenic-label">区域内安排 · ${children.length} 处</p>
      ${children.map(child => `${compact?'':placeGap(ctx,child.id,parent.id)}<div data-sort-unit="${esc(child.id)}">${rowHTML(child)}</div>`).join('')}${compact?'':placeGap(ctx,'',parent.id)}</div></section>`;
  }).join('')}${compact||ctx.rows.at(-1)?.hotel_boundary==='arrival'?'':placeGap(ctx)}</div>`;
}
function optimizeButton(ctx){
  if(ctx.readonly||ctx.state.route_source==='fixture')return '';
  const daily=ctx.rows.length>1?button('optimize-day','一键优化当天顺序',icon('sparkle')+' 当天优化','optimize-day'):'';
  return daily+(ctx.state.days.length>1&&ctx.state.activities.length>1?button('optimize-trip','统筹多日行程',icon('calendar')+' 统筹多日','text-btn'):'');
}
function stopCount(ctx){const children=ctx.rows.filter(a=>a.parent_activity_id).length;const stops=ctx.rows.filter(a=>!a.hotel_boundary&&a.departure!==true).length-children;return stops+' 站'+(children?' · '+children+' 处区域内安排':'');}
function historyActions(ctx) {
  const control = (action, label, title, shortcuts, available) => button(action, label, icon(action), 'icon-btn', '',
    `title="${title}" aria-keyshortcuts="${shortcuts}" ${!available || ctx.readonly ? 'disabled' : ''}`);
  return `<div class="history-actions" role="group" aria-label="行程修改记录">${control('undo', '撤回上次修改', '撤销上一步（Ctrl+Z / ⌘Z）', 'Control+Z Meta+Z', ctx.canUndo)}${control('redo', '重做上次撤销', '重做上一步（Ctrl+Y / ⌘⇧Z）', 'Control+Y Control+Shift+Z Meta+Shift+Z', ctx.canRedo)}</div>`;
}
function today(ctx) {
  const empty = `<div class="empty today-empty">${icon('map')}<h2>从一个想去的地方开始</h2><p>收藏地点，排进今天。</p>${button('mobile', '添加第一站', icon('plus') + ' 添加地点', 'primary', 'places')}</div>`;
  const hasLegs = ctx.state.route_source !== 'fixture' && ctx.rows.some(a => a.leg);
  const refresh = hasLegs ? button('routes-retry', '刷新交通', icon('refresh'), 'icon-btn small-icon') : '';
  const status = hasLegs ? `<div id="route-status" class="route-status" role="status"><span id="route-message" class="sr-only">${esc(ctx.routeStatus)}</span><span id="route-hint">${routeHint(ctx.routeStatus)}</span></div>` : '';
  const placing = ctx.shelves?.placement();
  const summary = ctx.rows.length > 1 ? '<div class="plan-bottom">' + range({start:ctx.rows[0].start,end:ctx.rows.at(-1).departure}) + '</div>' : '';
  return `<section class="today-page" data-scroll="main" aria-label="行程工作台" data-placing="${!!placing}">
    <div class="page-heading"><h1>今日行程</h1>${historyActions(ctx)}</div>
    ${daysHTML(ctx.state, ctx.day, ctx.readonly)}${dayShelves(ctx)}
    <div class="section-heading"><h2>当天安排 <span>${stopCount(ctx)}</span></h2><div class="day-actions">${refresh}${button('day-times','每日时间',icon('clock'),'icon-btn small-icon','',ctx.readonly?'disabled':'')}${optimizeButton(ctx)}${button('mobile','添加地点',icon('plus')+' 加地点','text-btn','places')}</div></div>
    ${status}${placing ? '<div class="placement-hint" role="status">选择「'+esc(ctx.place(placing.id).name)+'」的位置'+button('shelf-cancel','取消排入','取消','text-btn')+'</div>' : ''}
    ${timeline(ctx)}${ctx.rows.length ? '' : empty}${summary}</section>`;
}
export function routeHint(message) {
  return /^正在/.test(message) ? '正在更新交通' : /未确定|未能|晚于|超出/.test(message) ? '部分交通需要查看' : '';
}
export function placeIdentity(p) {
  const category = p.category?.split(/[;；]/).filter(Boolean).at(-1);
  const area = [p.city, p.district, category].filter(Boolean).join(' · ');
  const address = p.address || (p.provider_id || p.id?.startsWith('amap-') ? '' : p.area) || '地址待核验';
  return `<span class="place-identity"><strong>${esc(p.name)}</strong>
    <small class="place-area">${esc(area || p.kind || '地点')}</small>
    <small class="place-address-line">${esc(address)}</small>
  </span>`;
}
export function placePhoto(p, record, pendingLabel) {
  if (!p.providerId && !p.provider_id) return '';
  const photo = record?.photos?.find(item => /^https:\/\//i.test(item?.url));
  if (!photo) return `<div class="place-photo-empty">${icon('map')} <span>${esc(record ? '高德本次未返回照片' : pendingLabel)}</span></div>`;
  return `<figure class="detail-image">
    <button type="button" class="photo-open" data-photo-gallery="${esc(JSON.stringify(record.photos.filter(x=>/^https:\/\//i.test(x.url))))}" aria-label="查看${esc(p.name)}照片"><img class="detail-hero" data-place-photo src="${esc(photo.url)}" alt="${esc(photo.title || p.name + '地点照片')}" decoding="async" referrerpolicy="no-referrer">
    </button><figcaption>照片 · 高德地图 · 点击放大</figcaption>
    <div class="place-photo-empty" data-photo-fallback hidden>${icon('map')} <span>照片暂时加载失败</span></div>
  </figure>`;
}
function placeRows(found, ctx) {
  return found.map(p => {
    const id = p.id || `amap-${p.provider_id}`, saved = ctx.state.favorites.includes(id);
    const genuine = p.provider_id || p.provider === 'amap';
    const glyph = genuine ? `<span class="place-glyph" aria-hidden="true">${icon('map')}</span>` : art(p, 64);
    const ambiguous = genuine && ctx.placesFilter === 'all' && ctx.searchStatus === 'ambiguous';
    return `<article class="place-item" data-place="${esc(id)}">
      ${button('place-info', `${p.name}详情`, glyph + placeIdentity(p), 'place-info', id)}
      ${button('favorite', `${saved ? '取消收藏' : '收藏'}${p.name}`, icon('heart'), `icon-btn favorite ${saved ? 'saved' : ''}`, id, `aria-pressed="${saved}" ${ctx.readonly ? 'disabled' : ''}`)}
      <label class="choose-place"><input type="checkbox" data-check="${esc(id)}" aria-label="选择${esc(p.name)}" ${ctx.checked.has(id) ? 'checked' : ''} ${ctx.readonly ? 'disabled' : ''}></label>
      ${ambiguous ? button('place-info', `核对${p.name}再排入`, icon('chevron'), 'icon-btn add-single', id) :
        button('add', `排入${p.name}`, icon('plus'), 'icon-btn add-single', id, ctx.readonly ? 'disabled' : '')}
    </article>`;
  }).join('');
}
function places(ctx) {
  const saved = ctx.placesFilter === 'saved', searched = ctx.searchStatus !== 'idle';
  const references = Object.values(ctx.state.place_refs)
    .filter(ref => saved ? ctx.state.favorites.includes(ref.id) : ref.provider === 'amap' && ref.providerId)
    .map(ref => ctx.place(ref.id)).filter(Boolean);
  const found = !saved && searched ? ctx.searchResults : references;
  const emptyTitle = saved ? '还没有收藏' : ({
    loading: '正在查找地点', empty: '暂时没有匹配地点', error: '地点搜索暂不可用',
  }[ctx.searchStatus] || '找一个想去的地方');
  const emptyBody = saved ? '点候选地点旁的爱心，回到这里即可查看。' :
    ctx.searchStatus === 'empty' ? '试试地点全名、街道名或另一个关键词。' :
    ctx.searchStatus === 'idle' ? '搜索后可以查看详情、收藏或排入行程。' : '';
  const added = ctx.addedPlace;
  return `<section class="places-page" data-scroll="main"><div class="page-heading"><h1>想去的地方</h1></div>
    <p class="page-description place-search-city">在 <strong>${esc(ctx.state.city)}</strong> 找地点 · 收藏后可排进某一天</p>
    <form id="search-form" class="real-search"><label class="search-box">${icon('search')}<input id="search" name="query" type="search" placeholder="找景点、茶馆或街区" aria-label="搜索真实地点" maxlength="80" value="${esc(ctx.searchQuery)}" required></label><button class="primary" type="submit">搜索</button></form>
    <div class="filter-tabs place-tabs">${button('places-filter', '全部地点', '全部地点', ctx.placesFilter === 'all' ? 'active' : '', 'all')}${button('places-filter', '我的收藏', icon('heart') + ' 我的收藏', ctx.placesFilter === 'saved' ? 'active' : '', 'saved')}</div>
    ${added ? `<div class="place-added"><p role="status">${icon('check')} ${esc(added.name)}已加入第 ${added.day} 天</p>${button('view-added-place', `查看第 ${added.day} 天`, `查看第 ${added.day} 天`, 'secondary', added.id)}</div>` : ''}
    <p id="search-message" class="search-feedback" role="status">${saved ? '' : esc(ctx.searchMessage)}</p>
    <div class="place-list shelf" id="search-results" data-scroll="places">${found.length ? placeRows(found, ctx) :
      `<div class="empty">${icon('search')}<h3>${emptyTitle}</h3>${emptyBody ? '<p>' + emptyBody + '</p>' : ''}
      ${!saved && ctx.searchStatus === 'error' ? button('search-again', '重试地点搜索', '重试搜索', 'secondary') : ''}</div>`}</div>
    <div class="batch-bar"><span id="selected-count">已选 ${ctx.checked.size} 个地点</span>${button('batch-add', '把选中地点排入行程', '排入某一天 ' + icon('arrow'), 'primary', '', ctx.readonly || !ctx.checked.size ? 'disabled' : '')}</div>
    </section>`;
}
const money = fen => '¥' + formatYuan(fen / 100, 2);
function expenseDetails(label, amountFen, shares = []) {
  return `<details class="expense-split"><summary>${label}</summary>
    <p>整笔金额 <strong>${money(amountFen)}</strong></p>
    ${shares.length ? `<ul>${shares.map(({ person, amount_fen }) => `<li><span>${expensePersonLabel(person)}</span><strong>${money(amount_fen)}</strong></li>`).join('')}</ul>` : ''}
  </details>`;
}
function expenseView(expense) {
  const shares = expenseShares(expense);
  const mine = expense.split ? (shares.find(share => share.person === 0)?.amount_fen ?? 0) : null;
  return { expense, shares, mine };
}
function expenseRow({ name, info, mine, note, details, remove = '' }) {
  return `<div class="expense-item"><span class="expense-symbol">${icon('wallet')}</span>
    <div><strong>${esc(name)}</strong><p>${esc(info)}</p>${note ? `<p class="expense-note">${esc(note)}</p>` : ''}</div>
    <strong class="personal-expense">${mine === null ? '待确认' : money(mine)}<small>我的份额</small></strong>${details || ''}${remove}
  </div>`;
}
function recordedExpenseRow({ expense, mine, shares }, atPlace = false, readonly = false) {
  const mode = expense.split?.mode;
  const label = { self: '仅我自己', all: '全体同行人', selected: '指定分摊人' }[mode] || '未设置分账';
  const detailLabel = shares.length > 1 ? label + ' · ' + shares.length + ' 人分摊' : label + ' · 查看金额';
  return expenseRow({
    name: atPlace ? expense.category : expense.name, info: atPlace ? expense.date : expense.category + ' · ' + expense.date,
    mine, note: expense.note, details: expenseDetails(detailLabel, expense.amount_fen, shares),
    remove: readonly ? '' : button('delete-expense', '删除消费记录：' + expense.name, '删除记录', 'text-btn expense-delete', expense.id),
  });
}
function newestExpenses(records) {
  return [...records].reverse().sort((a, b) => b.date.localeCompare(a.date));
}
export function placeExpenseRows(records, readonly = false) {
  return newestExpenses(records).map(expense => recordedExpenseRow(expenseView(expense), true, readonly)).join('');
}
function budgetProgress(spent, budget) {
  const remaining = budget - spent;
  const status = remaining > 0 ? '剩余 ' + money(remaining) : remaining < 0 ? '超支 ' + money(-remaining) : '预算已用完';
  if (!budget) return `<p>个人预算为 ¥0${spent ? ' · ' + status : ''}</p>`;
  const percent = spent / budget * 100;
  const width = Math.min(percent, 100);
  const used = '已用 ' + formatYuan(remaining > 0 ? Math.min(percent, 99.99) : percent) + '%';
  return `<div class="budget-track${remaining < 0 ? ' over-budget' : ''}" role="progressbar" aria-label="个人预算使用进度"
    aria-valuemin="0" aria-valuemax="100" aria-valuenow="${width}" aria-valuetext="${used}，${status}"><span style="width:${width}%"></span></div>
    <p>${used} · ${status}</p>`;
}
function costPage(ctx) {
  const { state, readonly } = ctx;
  const records = newestExpenses(state.expenses || []).map(expenseView);
  const prior = state.paid.map(e => {
    const amount = Math.round(e.amount * 100);
    // The first participant gets a leftover cent, as in a new shared record.
    return { entry: e, amount, mine: e.scope === 'group' ? Math.ceil(amount / state.party) : amount };
  });
  const priorSpent = prior.reduce((sum, r) => sum + r.mine, 0);
  const spent = priorSpent + records.reduce((sum, r) => sum + (r.mine ?? 0), 0);
  const budget = personalBudget(state);
  const cap = budget.status === 'confirmed' ? Math.round(budget.amount * 100) : null;
  const budgetNote = budget.status === 'unset' ? '预算未设置' : '旧预算 ¥'+formatYuan(budget.amount)+' · 待确认';
  const budgetAction = readonly ? '' : button('budget', budget.status==='unset'?'设置个人预算':'确认个人预算', budget.status==='unset'?'设置预算':'确认预算', 'budget-edit');
  const unassigned = records.filter(r => r.mine === null).length;
  const c = costs(state), expected = c.estimated + c.transport;
  return `<section class="cost-page" data-scroll="main"><div class="page-heading"><h1>旅行费用</h1>${!readonly ? button('budget', '编辑旅行预算', icon('edit'), 'icon-btn') : ''}</div>
    <article class="budget-hero paid-summary" data-budget-status="${budget.status}"><span>我的实付${cap===null?'':' · 整趟个人预算'}</span><strong><span class="personal-spent">${money(spent)}</span>${cap===null?'':'<small> / '+money(cap)+'</small>'}</strong>${cap===null?'<div class="budget-setup"><p>'+budgetNote+'</p>'+budgetAction+'</div>':budgetProgress(spent, cap)}</article>
    ${state.meal_budget_per_person!=null?'<p class="meal-budget-note">餐饮参考上限 · 每人每餐 ¥'+formatYuan(state.meal_budget_per_person)+'</p>':''}
    <div class="section-heading"><h2>实付记录</h2>${readonly ? '' : button('expense', '记一笔支出', icon('plus') + ' 记一笔', 'text-btn')}</div>
    ${unassigned ? `<p class="small muted">${unassigned} 笔旧记录的个人份额待确认，暂未计入。</p>` : ''}
    <div class="expense-list">${records.length ? records.map(record => recordedExpenseRow(record,false,readonly)).join('') : '<div class="empty expense-empty"><h3>还没有新记账</h3><p>在这里或从地点详情记录实际支出。</p></div>'}</div>
    ${prior.length ? `<details class="kept legacy-paid"><summary>原有已付 · 我的份额 ${money(priorSpent)}</summary>${prior.map(({ entry, amount, mine }, i) => expenseRow({
      name: typeof entry.name === 'string' ? entry.name : '已付记录',
      info: state.route_source === 'fixture' ? '成都样例' : '行程中已有记录',
      remove: readonly ? '' : button('delete-expense','删除原有消费记录：'+(entry.name||'已付记录'),'删除记录','text-btn expense-delete',String(i),'data-kind="legacy"'),
      mine, details: entry.scope === 'group' ? expenseDetails('按 ' + state.party + ' 人分摊', amount) : '',
    })).join('')}</details>` : ''}
    <div class="estimate-panel"><div><span>已知预计 / 人</span><strong>${expected || !c.unknown ? '¥' + formatYuan(expected) : '待核验'}</strong></div>${c.unknown?'<details class="unknown-costs"><summary>另有 '+c.unknown+' 项费用待核验</summary><p>以下参考价格缺失，不代表未记账；实付记录仍单独保留。</p><ul>'+c.unknownItems.map(item=>'<li><div><strong>第 '+item.day+' 天 · '+esc(item.name)+'</strong><small>'+esc(item.reason)+'</small></div>'+button('place-info','查看'+item.name,'查看地点','text-btn',item.place)+(readonly?'':button('expense','为'+item.name+'记账','记一笔','text-btn',item.place,'data-activity="'+esc(item.id)+'"'))+'</li>').join('')+'</ul></details>':'<p>当前未发现缺失金额</p>'}</div>
    ${c.transportItems.length?'<details class="estimate-panel"><summary>交通参考估算 / 人 · ¥'+formatYuan(c.transport)+'</summary><ul>'+c.transportItems.map(item=>'<li><span>'+esc(item.label)+' · '+esc(item.mode)+'</span><strong>¥'+formatYuan(item.amount)+'</strong></li>').join('')+'</ul></details>':''}
    <p class="notice">实付合计为已记账支出中我的份额。预算覆盖整趟旅行；预计费用单独用于行程规划，超预算仍可保存行程。</p></section>`;
}
function mapPage(ctx) {
  const a = ctx.rows.find(x=>x.id===ctx.selected), p = a && ctx.place(a.place);
  const description = p && (a.hotel_boundary ? esc(stopRole(ctx.rows,a)) : a.duration+' 分钟 · '+esc(p.kind||'地点'));
  const collapsed = ctx.sheet === 'collapsed', expanded = ctx.sheet === 'expanded';
  const sheetAction = collapsed ? '查看摘要' : expanded ? '缩小行程' : '展开行程';
  const dateButtons = ctx.state.days.map(d => button('day', `第${d.day}天`, `DAY ${d.day}<small>${esc(d.date.slice(5).replace('-', '.'))}</small>`, d.day === ctx.day ? 'active' : '', String(d.day), `aria-pressed="${d.day === ctx.day}"`)).join('');
  return `<section class="map-page" data-sheet="${ctx.sheet}" aria-label="行程地图">
    <div class="map-canvas" id="map-host"><div class="map-loading">正在打开地图…</div></div>
    <div class="map-top"><span class="map-weather-slot" data-weather-slot></span><div class="map-date" role="group" aria-label="地图日期">${dateButtons}</div></div>
    <div class="map-controls" role="group" aria-label="地图工具">
      ${button('zoom', '缩小地图', icon('minus'), 'icon-btn', 'out', 'title="缩小地图"')}
      ${button('zoom', '放大地图', icon('plus'), 'icon-btn', 'in', 'title="放大地图"')}
      ${button('zoom', '行程总览', icon('overview'), 'icon-btn', 'reset', 'title="行程总览"')}
      ${button('zoom', '我的位置', icon('locate'), 'icon-btn', 'locate', 'title="我的位置" aria-pressed="false"')}
    </div>
    <div class="map-bottom-note">${ctx.state.days[ctx.day-1]?.overnight_place||Object.values(ctx.state.days[ctx.day-1]?.candidates||{}).some(ids=>ids.length)||ctx.rows.some(a=>visitShelf(ctx.state,a))?'<span class="pin-key">虚线备选 · 实线已排</span>':''}<span id="map-status" role="status">正在打开地图</span>${button('map-retry', '重新连接地图', icon('refresh'), 'icon-btn small-icon')}</div>
    <section class="map-sheet" aria-label="地图行程面板">
      <div class="sheet-handle">
        <button type="button" class="grab-area" data-action="sheet" ${collapsed ? '' : `aria-expanded="${expanded}" aria-controls="sheet-body"`}><span class="grab" aria-hidden="true"></span><span>${sheetAction} ${icon(expanded ? 'down' : 'up')}</span></button>
        ${collapsed ? '' : button('sheet', '收起行程', '收起 ' + icon('down'), 'sheet-collapse', 'collapsed')}
      </div>
      ${p ? `<div class="sheet-selected">${art(p, 54)}<div><span class="eyebrow">当前选中 · ${range(a)}</span><h2>${esc(p.name)}</h2><p>${description}</p></div>${a.hotel_boundary ? button('shelf-detail',p.name+'详情','详情 '+icon('chevron'),'secondary compact',a.place,'data-kind="stay"') : button('detail',p.name+'详情','详情 '+icon('chevron'),'secondary compact',a.id)}</div>` :
        `<div class="sheet-selected"><div><h2>这天还没有地点</h2><p>添加地点后会显示在地图上</p></div>${button('mobile', '添加第一站', icon('plus') + ' 添加地点', 'compact primary', 'places')}</div>`}
      <div id="sheet-body" ${expanded ? '' : 'hidden'}>${expanded && p ? `<div class="sheet-route-head"><span>DAY ${ctx.day} · ${stopCount(ctx)}</span><div class="day-actions">${button('day-times', '每日时间', icon('clock'), 'icon-btn small-icon', '', ctx.readonly ? 'disabled' : '')}${optimizeButton(ctx)}${button('mobile', '添加地点', icon('plus') + ' 加地点', 'text-btn', 'places')}</div></div>${timeline(ctx, true)}` : ''}</div>
    </section></section>`;
}
export function shellHTML(ctx) {
  const view = ctx.mapFocus ? 'map' : ctx.tab;
  const title = ctx.state.title;
  const sampleBanner = ctx.state.route_source === 'fixture' ? `<aside class="sample-banner"><div><strong>旧版行程</strong><span>地点、交通和预约待核对</span></div>${ctx.readonly ? '' : '<button data-action="convert-sample">核对地点 ↗</button>'}</aside>` : '';
  return `<div class="app-shell">${ctx.readonly ? '<div class="read-only">只读快照 <button data-action="copy">复制为我的行程</button></div>' : ''}<header class="app-header"><button class="brand" data-action="mobile" data-id="plan" aria-label="回到今日">${icon('arrow')}<span>慢行</span></button>${button('trips', '切换行程', esc(title) + icon('down'), 'trip-switch', '', ctx.readonly ? 'disabled' : '')}<span class="save-dot ${ctx.storageOK ? '' : 'failed'}" title="${ctx.readonly ? '只读快照' : ctx.storageOK ? '已保存到此浏览器' : '保存失败'}"></span>${ctx.accountButton || ''}${button('more', '更多操作', icon('more'), 'icon-btn')}</header>${sampleBanner}<main id="main" class="app-main ${view === 'map' ? 'is-map' : ''}">${view === 'plan' ? today(ctx) : view === 'map' ? mapPage(ctx) : view === 'places' ? places(ctx) : costPage(ctx)}</main><nav class="bottom-nav" aria-label="主要页面">${[['plan', 'list', '今日'], ['map', 'map', '地图'], ['places', 'heart', '地点'], ['cost', 'wallet', '费用']].map(([id, glyph, label]) => button('mobile', label, icon(glyph) + `<span>${label}</span>`, id === view ? 'active' : '', id, `aria-current="${id === view ? 'page' : 'false'}"`)).join('')}</nav>${!ctx.online ? '<div class="offline-banner">当前离线 · 显示本机保存的行程</div>' : ''}</div>`;
}
