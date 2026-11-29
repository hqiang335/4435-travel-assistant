// A's Today visual direction; all itinerary data and operations come from the app.
import { costs, time } from './core.js';
import { expensePersonLabel, expenseShares, formatYuan, placeExpenses } from './expenses.js';
import { navigationUrl } from './navigation.js';
import {activityGroups,activityLabels,movableUnit} from './trip-groups.js';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paths = {
  calendar: 'M4 5h16v16H4zM4 10h16M8 3v4m8-4v4',
  sparkle: 'M12 3c1 5.5 3.5 8 9 9-5.5 1-8 3.5-9 9-1-5.5-3.5-8-9-9 5.5-1 8-3.5 9-9Z',
  arrow: 'M7 17 17 7M7 7h10v10', chevron: 'm9 5 7 7-7 7', down: 'm6 9 6 6 6-6',
  list: 'M8 5h12M8 12h12M8 19h12M3 5h.01M3 12h.01M3 19h.01',
  map: 'm9 18-6 3V6l6-3 6 3 6-3v15l-6 3-6-3ZM9 3v15m6-12v15',
  heart: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
  wallet: 'M3 7h18v14H3V7Zm0 0V4l15-2v5m-3 7h6M17 14h.01',
  clock: 'M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', close: 'm6 6 12 12M6 18 18 6',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0', check: 'm5 12 4 4L19 6',
  lock: 'M6 10h12v11H6V10Zm3 0V6a3 3 0 0 1 6 0v4',
  undo: 'M3 9h11a6 6 0 0 1 0 12h-2M3 9l5-5M3 9l5 5', redo: 'M21 9H10a6 6 0 0 0 0 12h2M21 9l-5-5M21 9l-5 5',
  edit: 'm15 4 5 5-11 11H4v-5L15 4Z', overview: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  locate: 'M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0M12 12h.01',
  walk: 'M13 3h.01M8 22l3-9 3 3v6m-9-9 4-5h4l4 6h4M11 8l-1 6',
  bus: 'M5 16h14V5H5v11Zm0 0v4m14-4v4M5 10h14M8 14h.01M16 14h.01',
  car: 'm5 7 2-4h10l2 4M3 7h18v11H3V7Zm2 11v3m14-3v3M6 14h.01M18 14h.01',
  up: 'm6 15 6-6 6 6', info: 'M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  refresh: 'M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3',
};
export function icon(name) {
  const content = name === 'more' ? '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>' : `<path d="${paths[name] || paths.info}"/>`;
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${content}</svg>`;
}
export function button(action, label, content, cls = '', id = '', extra = '') {
  return `<button type="button" data-action="${action}" aria-label="${esc(label)}" class="${cls}"${id ? ` data-id="${esc(id)}"` : ''} ${extra}>${content}</button>`;
}
export function illustration(place) {
  const fixture = { tea: 'tea', park: 'park', coffee: 'tea', lunch: 'food', museum: 'museum', hotel: 'stay', kuan: 'street', daci: 'street', book: 'book', station: 'stay' };
  const name = place?.name || '';
  const kind = fixture[place?.id] || (/茶|咖啡/.test(name) ? 'tea' : /博物|美术|展览/.test(name) ? 'museum' : /书/.test(name) ? 'book' : /酒店|住处/.test(name) ? 'stay' : /餐|饭|火锅/.test(name) ? 'food' : /公园|风景|西湖/.test(name) ? 'park' : 'street');
  return `/demo/assets/${kind}.svg`;
}
const art = (p, size = 58) => {
  if(!p?.providerId&&!p?.provider_id)return `<img src="${illustration(p)}" alt="${esc(p?.name)}插画占位" width="${size}" height="${size}">`;
  const photo=p.photos?.find(item=>/^https:\/\//i.test(item?.url));
  return `<span class="place-thumbnail" style="--thumb-size:${size}px">${icon('map')}${photo?`<img data-place-thumbnail src="${esc(photo.url)}" alt="${esc(p.name)}" width="${size}" height="${size}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`:''}</span>`;
};
export const range = a => a.start == null ? '时间待定' : `${time(a.start)}–${time(a.end)}`;
function dateEditButton(readonly) {
  return readonly ? '' : button('trip-dates', '修改行程日期', icon('calendar') + '<span>改日期</span>', 'date-edit');
}
export function daysHTML(state, day, readonly = false) {
  return `<div class="trip-dates-bar"><div class="days" aria-label="选择日期">${state.days.map(d => `<button type="button" data-action="day" data-id="${d.day}" class="${d.day === day ? 'active' : ''}" aria-pressed="${d.day === day}"><span>DAY ${d.day}</span><strong>${esc(d.date.slice(5).replace('-', '.'))}</strong><small>${new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: state.timezone }).format(new Date(d.date + 'T12:00:00+08:00'))}</small></button>`).join('')}</div>${dateEditButton(readonly)}</div>`;
}
function timeButton(a, ctx) {
  const editable = !ctx.readonly && !a.done && !a.locked;
  return button(editable ? 'edit-time' : 'locked-time', `${editable ? '修改' : '查看'}${ctx.place(a.place)?.name}起止时间`, `${range(a)}${editable ? icon('edit') : a.locked ? icon('lock') : ''}`, 'time-range', a.id);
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
  const address = p.address || p.area;
  const name = esc(p.name);
  const canReorder = !ctx.readonly && ctx.movable?.has(a.id);
  const grip = canReorder ? `<button type="button" class="reorder-handle" data-reorder-handle data-id="${esc(a.id)}"
    aria-label="调整${name}顺序" aria-keyshortcuts="ArrowUp ArrowDown" aria-description="拖动卡片排序，也可以按上下方向键。"
    title="拖动调整顺序"><span class="grip-dots" aria-hidden="true"></span></button>` : '';
  return `<article class="stop activity ${active ? 'selected' : ''} ${a.done ? 'done' : ''}" data-card="${esc(a.id)}" data-sort-parent="${esc(a.parent_activity_id || '')}">
    <div class="time-column"><span class="stop-number">${a.done ? icon('check') : ctx.labels?.get(a.id)||i+1}</span>${grip}</div>
    <div class="stop-body">
      <div class="stop-main">
        ${button('select', compact ? `选中${p.name}` : `${expanded ? '收起' : '展开'}${p.name}安排`,
          `${art(p)}<span>${a.parent_activity_id?'<small class="child-place-context">'+esc(ctx.place(ctx.state.activities.find(x=>x.id===a.parent_activity_id).place).name)+'内</small>':''}<strong>${name}</strong><span class="stop-meta">${a.duration} 分钟 · ${esc(p.kind || '地点')}</span>
          ${expanded && address && address !== ctx.state.city ? `<small class="stop-address">${esc(address)}</small>` : ''}</span>`,
          'stop-pick', a.id, compact ? `aria-pressed="${active}"` : `aria-expanded="${expanded}"`)}
        ${button('detail', `${p.name}详情`, icon('chevron'), 'icon-btn', a.id)}
      </div>
      <div class="stop-time">${timeButton(a, ctx)}${a.done ? '<span class="tag neutral">已完成</span>' : a.locked ? '<span class="tag locked">固定安排</span>' : a.planned_start !== undefined ? '<span class="tag neutral">已设时间</span>' : ''}${compact ? '' : expenseBadge(a, ctx)}</div>
      ${expanded ? `<div class="stop-actions">
        ${editable ? button('extend', '调整后续安排', icon('plus') + ' 调整后续', 'primary stop-extend', a.id) :
          button(a.locked && !ctx.readonly ? 'unlock' : 'detail', '查看安排', '查看安排', 'secondary stop-extend', a.id)}
        ${button('mobile', '在地图上查看', icon('map') + ' 地图', 'text-btn', 'map')}
        ${editable ? `<span class="stop-edit">${button('edit', `编辑${p.name}`, icon('edit') + ' 编辑', 'text-btn', a.id)}</span>` : ''}
      </div>` : ''}
    </div>
  </article>`;
}
export function transportHTML(a, ctx) {
  const leg = a.leg;
  if (!leg) return '';
  if (leg.status === 'sample') return `<div class="leg transport" data-leg="${esc(a.id)}"><span class="fixture-leg">${icon('walk')} 交通待核验 <small>示例地点</small></span></div>`;
  const fixture = ctx.state.route_source === 'fixture';
  const mode = leg.resolved_mode || 'walking';
  const name = fixture ? leg.mode : ({ walking: '步行', transit: '公交／地铁', subway: '地铁', driving: '打车／驾车' }[mode] || '步行');
  const distance = leg.distance_m == null ? '' : ` · ${leg.distance_m < 1000 ? `${leg.distance_m} 米` : `${(leg.distance_m / 1000).toFixed(1)} 公里`}`;
  const duration = leg.minutes == null ? (leg.status === 'pending' ? '查询中' : '暂无耗时') : `约 ${leg.minutes} 分钟`;
  const nav = !fixture && navigationUrl(ctx.place(leg.from_place), ctx.place(leg.to_place), mode, ctx.mobile);
  const menu = fixture ? `<span class="fixture-leg">${icon(name === '步行' ? 'walk' : 'bus')}${esc(name)} · ${duration}<small>示例</small></span>` : `<details class="transport-menu"><summary aria-label="切换到${esc(ctx.place(a.place).name)}的交通方式">${icon(mode === 'driving' ? 'car' : mode === 'walking' ? 'walk' : 'bus')}<span>${name} · ${duration}${distance}</span>${icon('down')}</summary><div class="transport-options">${[['walking', '步行', 'walk'], ['transit', '公交／地铁', 'bus'], ['driving', '打车／驾车', 'car']].map(([value, label, glyph]) => button('travel-mode', label, `${icon(glyph)}<span>${label}</span>${mode === value || mode === 'subway' && value === 'transit' ? icon('check') : ''}`, 'mode-option', a.id, `data-mode="${value}" ${ctx.readonly || a.done || mode === value ? 'disabled' : ''}`)).join('')}</div></details>`;
  return `<div class="leg transport" data-leg="${esc(a.id)}"><div class="transport-line">${menu}${nav ? `<a class="directions" href="${esc(nav)}" target="_blank" rel="noopener noreferrer" aria-label="去高德导航到${esc(ctx.place(a.place).name)}">导航 ${icon('arrow')}</a>` : ''}</div>${!fixture && leg.minutes == null && leg.status !== 'pending' ? button('route-help', '查看交通问题并重试', '查看原因与重试', 'route-help text-btn', a.id) : ''}</div>`;
}
function timeline(ctx, compact = false) {
  const groups = activityGroups(ctx.rows), movable = new Set();
  for (const group of groups) {
    if (groups.length > 1 && movableUnit(group)) movable.add(group[0].id);
    if (group.length > 2) for (const child of group.slice(1)) if (movableUnit([child])) movable.add(child.id);
  }
  const view = { ...ctx, labels: activityLabels(ctx.rows), movable };
  const rowHTML = activity => transportHTML(activity, view) + cardHTML(activity, ctx.rows.indexOf(activity), view, compact);
  return `<div class="timeline" data-scroll="timeline">${groups.map(([parent, ...children]) => {
    const id = esc(parent.id);
    if (!children.length) return `<div data-sort-unit="${id}">${rowHTML(parent)}</div>`;
    return `<section class="scenic-group" data-scenic-group="${id}" data-sort-unit="${id}">${rowHTML(parent)}
      <div class="scenic-children" aria-label="${esc(ctx.place(parent.place).name)}内的安排"><p class="scenic-label">区域内安排 · ${children.length} 处</p>
      ${children.map(child => `<div data-sort-unit="${esc(child.id)}">${rowHTML(child)}</div>`).join('')}</div></section>`;
  }).join('')}</div>`;
}
function optimizeButton(ctx){return !ctx.readonly&&ctx.state.route_source!=='fixture'&&ctx.rows.length>1?button('optimize-day','一键优化当天顺序',icon('sparkle')+' 一键优化顺序','optimize-day'):'';}
function stopCount(ctx){const children=ctx.rows.filter(a=>a.parent_activity_id).length;return (ctx.rows.length-children)+' 站'+(children?' · '+children+' 处区域内安排':'');}
function historyActions(ctx) {
  const control = (action, label, title, shortcuts, available) => button(action, label, icon(action), 'icon-btn', '',
    `title="${title}" aria-keyshortcuts="${shortcuts}" ${!available || ctx.readonly ? 'disabled' : ''}`);
  return `<div class="history-actions" role="group" aria-label="行程修改记录">${control('undo', '撤回上次修改', '撤销上一步（Ctrl+Z / ⌘Z）', 'Control+Z Meta+Z', ctx.canUndo)}${control('redo', '重做上次撤销', '重做上一步（Ctrl+Y / ⌘⇧Z）', 'Control+Y Control+Shift+Z Meta+Shift+Z', ctx.canRedo)}</div>`;
}
function today(ctx) {
  const empty = `<div class="empty today-empty">${icon('map')}<h2>从一个想去的地方开始</h2><p>收藏地点，排进今天。</p>${button('mobile', '添加第一站', icon('plus') + ' 添加地点', 'primary', 'places')}</div>`;
  return `<section class="today-page" data-scroll="main" aria-label="行程工作台"><div class="page-heading"><div><span class="eyebrow">YOUR CITY, YOUR PACE</span><h1>今天，不赶路<span class="title-dot">.</span></h1></div>${historyActions(ctx)}</div>${daysHTML(ctx.state, ctx.day, ctx.readonly)}<div class="section-heading"><h2>当天安排 <span>${stopCount(ctx)}</span></h2><div class="day-actions">${button('day-times', '每日时间', icon('clock'), 'icon-btn small-icon', '', ctx.readonly ? 'disabled' : '')}${optimizeButton(ctx)}${button('mobile', '添加地点', icon('plus') + ' 加地点', 'text-btn', 'places')}</div></div>${ctx.state.route_source !== 'fixture' ? `<div id="route-status" class="route-status" role="status"><span id="route-message" class="sr-only">${esc(ctx.routeStatus)}</span><span id="route-hint">${routeHint(ctx.routeStatus)}</span>${button('routes-retry', '刷新交通', icon('refresh'), 'icon-btn small-icon')}</div>` : ''}${ctx.rows.length ? timeline(ctx) : empty}<p class="source-note">${ctx.state.route_source === 'fixture' ? '旧演示行程 · 插画与交通为示意' : '地点与交通由高德提供 · 到达时间为估算'}</p><div class="plan-bottom"><span>${ctx.rows.length ? range({ start: ctx.rows[0].start, end: ctx.rows.at(-1).end }) : '今天还没有安排'}</span><span>修改 v${ctx.state.version}</span></div></section>`;
}
export function routeHint(message) {
  return /^正在/.test(message) ? '正在更新交通' : /未确定|未能|晚于|超出/.test(message) ? '部分交通需要查看' : '交通时间为估算';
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
  if (!p.providerId && !p.provider_id) {
    return `<figure class="detail-image"><img class="detail-hero" src="${illustration(p)}" alt="${esc(p.name)}插画"><figcaption>示例插画</figcaption></figure>`;
  }
  const photo = record?.photos?.find(item => /^https:\/\//i.test(item?.url));
  if (!photo) return `<div class="place-photo-empty">${icon('map')} <span>${esc(record ? '高德本次未返回照片' : pendingLabel)}</span></div>`;
  return `<figure class="detail-image">
    <img class="detail-hero" data-place-photo src="${esc(photo.url)}" alt="${esc(photo.title || p.name + '地点照片')}" decoding="async" referrerpolicy="no-referrer">
    <figcaption>照片 · 高德地图</figcaption>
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
  const references = Object.keys(ctx.state.place_refs).map(ctx.place).filter(Boolean);
  const saved = ctx.placesFilter === 'saved', searched = ctx.searchStatus !== 'idle';
  const found = ctx.placesFilter === 'saved' ? references.filter(p => ctx.state.favorites.includes(p.id)) :
    searched ? ctx.searchResults : ctx.sampleMode ? ctx.samplePlaces : references;
  const emptyTitle = saved ? '还没有收藏' : ({
    loading: '正在查找地点', empty: '暂时没有匹配地点', error: '地点搜索暂不可用',
  }[ctx.searchStatus] || '找一个想去的地方');
  const emptyBody = saved ? '点候选地点旁的爱心，回到这里即可查看。' :
    ctx.searchStatus === 'empty' ? '试试地点全名、街道名或另一个关键词。' :
    ctx.searchStatus === 'idle' ? '搜索后可以查看详情、收藏或排入行程。' : '';
  const added = ctx.addedPlace;
  return `<section class="places-page" data-scroll="main"><div class="page-heading"><div><span class="eyebrow">SAVE FIRST, PLAN LATER</span><h1>想去的地方<span class="title-dot">.</span></h1></div>${ctx.sampleMode ? '<span class="tag">示例地点</span>' : ''}</div>
    <p class="page-description place-search-city">${ctx.sampleMode ? '浏览示例地点' : `在 <strong>${esc(ctx.state.city)}</strong> 找地点`} · 收藏后可排进某一天</p>
    <form id="search-form" class="real-search"><label class="search-box">${icon('search')}<input id="search" name="query" type="search" placeholder="${ctx.sampleMode ? '找示例地点' : '找景点、茶馆或街区'}" aria-label="${ctx.sampleMode ? '搜索示例地点' : '搜索真实地点'}" maxlength="80" value="${esc(ctx.searchQuery)}" required></label><button class="primary" type="submit">搜索</button></form>
    <div class="filter-tabs place-tabs">${button('places-filter', '全部地点', '全部地点', ctx.placesFilter === 'all' ? 'active' : '', 'all')}${button('places-filter', '我的收藏', icon('heart') + ' 我的收藏', ctx.placesFilter === 'saved' ? 'active' : '', 'saved')}</div>
    ${added ? `<div class="place-added"><p role="status">${icon('check')} ${esc(added.name)}已加入第 ${added.day} 天</p>${button('view-added-place', `查看第 ${added.day} 天`, `查看第 ${added.day} 天`, 'secondary', added.id)}</div>` : ''}
    <p id="search-message" class="search-feedback" role="status">${saved ? '' : esc(ctx.searchMessage)}</p>
    <div class="place-list shelf" id="search-results" data-scroll="places">${found.length ? placeRows(found, ctx) :
      `<div class="empty">${icon('search')}<h3>${emptyTitle}</h3>${emptyBody ? '<p>' + emptyBody + '</p>' : ''}
      ${!saved && ctx.searchStatus === 'error' ? button('search-again', '重试地点搜索', '重试搜索', 'secondary') : ''}</div>`}</div>
    <div class="batch-bar"><span id="selected-count">已选 ${ctx.checked.size} 个地点</span>${button('batch-add', '把选中地点排入行程', '排入某一天 ' + icon('arrow'), 'primary', '', ctx.readonly || !ctx.checked.size ? 'disabled' : '')}</div>
    <p class="source-note">${ctx.sampleMode ? '示例地点 · 地址和交通仅用于演示' : '地点搜索由高德地图提供'}</p></section>`;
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
function expenseRow({ name, info, mine, note, details }) {
  return `<div class="expense-item"><span class="expense-symbol">${icon('wallet')}</span>
    <div><strong>${esc(name)}</strong><p>${esc(info)}</p>${note ? `<p class="expense-note">${esc(note)}</p>` : ''}</div>
    <strong class="personal-expense">${mine === null ? '待确认' : money(mine)}<small>我的份额</small></strong>${details || ''}
  </div>`;
}
function recordedExpenseRow({ expense, mine, shares }, atPlace = false) {
  const mode = expense.split?.mode;
  const label = { self: '仅我自己', all: '全体同行人', selected: '指定分摊人' }[mode] || '未设置分账';
  const detailLabel = shares.length > 1 ? label + ' · ' + shares.length + ' 人分摊' : label + ' · 查看金额';
  return expenseRow({
    name: atPlace ? expense.category : expense.name, info: atPlace ? expense.date : expense.category + ' · ' + expense.date,
    mine, note: expense.note, details: expenseDetails(detailLabel, expense.amount_fen, shares),
  });
}
function newestExpenses(records) {
  return [...records].reverse().sort((a, b) => b.date.localeCompare(a.date));
}
export function placeExpenseRows(records) {
  return newestExpenses(records).map(expense => recordedExpenseRow(expenseView(expense), true)).join('');
}
function budgetProgress(spent, budget) {
  const remaining = budget - spent;
  const status = remaining > 0 ? '剩余 ' + money(remaining) : remaining < 0 ? '超出 ' + money(-remaining) : '预算已用完';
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
  const budget = Math.round(state.budget * 100);
  const unassigned = records.filter(r => r.mine === null).length;
  const c = costs(state), expected = c.estimated + c.transport;
  return `<section class="cost-page" data-scroll="main"><div class="page-heading"><div><span class="eyebrow">KNOW WHAT YOU SPEND</span><h1>花得明白<span class="title-dot">.</span></h1></div>${!readonly ? button('budget', '编辑每人预算', icon('edit'), 'icon-btn') : ''}</div>
    <article class="budget-hero paid-summary"><span>我的实付 · 个人预算</span><strong><span class="personal-spent">${money(spent)}</span><small> / ${money(budget)}</small></strong>${budgetProgress(spent, budget)}</article>
    <div class="section-heading"><h2>实付记录</h2>${readonly ? '' : button('expense', '记一笔支出', icon('plus') + ' 记一笔', 'text-btn')}</div>
    ${unassigned ? `<p class="small muted">${unassigned} 笔旧记录的个人份额待确认，暂未计入。</p>` : ''}
    <div class="expense-list">${records.length ? records.map(record => recordedExpenseRow(record)).join('') : '<div class="empty expense-empty"><h3>还没有新记账</h3><p>在这里或从地点详情记录实际支出。</p></div>'}</div>
    ${prior.length ? `<details class="kept legacy-paid"><summary>原有已付 · 我的份额 ${money(priorSpent)}</summary>${prior.map(({ entry, amount, mine }) => expenseRow({
      name: typeof entry.name === 'string' ? entry.name : '已付记录',
      info: state.route_source === 'fixture' ? '成都样例' : '行程中已有记录',
      mine, details: entry.scope === 'group' ? expenseDetails('按 ' + state.party + ' 人分摊', amount) : '',
    })).join('')}</details>` : ''}
    <div class="estimate-panel"><div><span>已知预计 / 人</span><strong>${expected || !c.unknown ? '¥' + formatYuan(expected) : '待核验'}</strong></div><p>${c.unknown ? `另有 ${c.unknown} 项费用待核验` : '当前未发现缺失金额'}${state.route_source === 'fixture' ? ' · 成都示例估算' : ''}</p></div>
    <p class="notice">预算进度按我的实付份额计算。预计费用单独用于行程规划。</p></section>`;
}
function mapPage(ctx) {
  const a = ctx.rows.find(x => x.id === ctx.selected), p = a && ctx.place(a.place);
  const collapsed = ctx.sheet === 'collapsed', expanded = ctx.sheet === 'expanded';
  const sheetAction = collapsed ? '查看摘要' : expanded ? '缩小行程' : '展开行程';
  const dateButtons = ctx.state.days.map(d => button('day', `第${d.day}天`, `DAY ${d.day}<small>${esc(d.date.slice(5).replace('-', '.'))}</small>`, d.day === ctx.day ? 'active' : '', String(d.day), `aria-pressed="${d.day === ctx.day}"`)).join('');
  return `<section class="map-page" data-sheet="${ctx.sheet}" aria-label="行程地图">
    <div class="map-canvas" id="map-host"><div class="map-loading">正在打开地图…</div></div>
    <div class="map-top"><div class="map-date" role="group" aria-label="地图日期">${dateButtons}</div>${dateEditButton(ctx.readonly)}</div>
    <div class="map-controls" role="group" aria-label="地图工具">
      ${button('zoom', '缩小地图', icon('minus'), 'icon-btn', 'out', 'title="缩小地图"')}
      ${button('zoom', '放大地图', icon('plus'), 'icon-btn', 'in', 'title="放大地图"')}
      ${button('zoom', '行程总览', icon('overview'), 'icon-btn', 'reset', 'title="行程总览"')}
      ${button('zoom', '我的位置', icon('locate'), 'icon-btn', 'locate', 'title="我的位置" aria-pressed="false"')}
    </div>
    <div class="map-bottom-note"><span id="map-status" role="status">正在打开地图</span>${button('map-retry', '重新连接地图', icon('refresh'), 'icon-btn small-icon')}</div>
    <section class="map-sheet" aria-label="地图行程面板">
      <div class="sheet-handle">
        <button type="button" class="grab-area" data-action="sheet" ${collapsed ? '' : `aria-expanded="${expanded}" aria-controls="sheet-body"`}><span class="grab" aria-hidden="true"></span><span>${sheetAction} ${icon(expanded ? 'down' : 'up')}</span></button>
        ${collapsed ? '' : button('sheet', '收起行程', '收起 ' + icon('down'), 'sheet-collapse', 'collapsed')}
      </div>
      ${p ? `<div class="sheet-selected">${art(p, 54)}<div><span class="eyebrow">当前选中 · ${range(a)}</span><h2>${esc(p.name)}</h2><p>${a.duration} 分钟 · ${esc(p.kind || '地点')}</p></div>${button('detail', `${p.name}详情`, '详情 ' + icon('chevron'), 'secondary compact', a.id)}</div>` :
        `<div class="sheet-selected"><div><h2>这天还没有地点</h2><p>添加地点后会显示在地图上</p></div>${button('mobile', '添加第一站', icon('plus') + ' 添加地点', 'compact primary', 'places')}</div>`}
      <div id="sheet-body" ${expanded ? '' : 'hidden'}>${expanded && p ? `<div class="sheet-route-head"><span>DAY ${ctx.day} · ${stopCount(ctx)}</span><div class="day-actions">${button('day-times', '每日时间', icon('clock'), 'icon-btn small-icon', '', ctx.readonly ? 'disabled' : '')}${optimizeButton(ctx)}${button('mobile', '添加地点', icon('plus') + ' 加地点', 'text-btn', 'places')}</div></div>${timeline(ctx, true)}` : ''}</div>
    </section></section>`;
}
export function shellHTML(ctx) {
  const view = ctx.mapFocus ? 'map' : ctx.tab;
  const title = ctx.state.title;
  const sampleBanner = ctx.state.route_source === 'fixture' ? `<aside class="sample-banner"><div><strong>你正在查看示例行程</strong><span>示例交通与预约仅用于体验</span></div>${ctx.readonly ? '' : '<button data-action="convert-sample">用这些地点开始旅行 ↗</button>'}</aside>` : '';
  return `<div class="app-shell">${ctx.readonly ? '<div class="read-only">只读快照 <button data-action="copy">复制为我的行程</button></div>' : ''}<header class="app-header"><button class="brand" data-action="mobile" data-id="plan" aria-label="回到今日">${icon('arrow')}<span>慢行</span></button>${button('trips', '切换行程', esc(title) + icon('down'), 'trip-switch', '', ctx.readonly ? 'disabled' : '')}<span class="save-dot ${ctx.storageOK ? '' : 'failed'}" title="${ctx.readonly ? '只读快照' : ctx.storageOK ? '已保存到此浏览器' : '保存失败'}"></span>${button('more', '更多操作', icon('more'), 'icon-btn')}</header>${sampleBanner}<main id="main" class="app-main ${view === 'map' ? 'is-map' : ''}">${view === 'plan' ? today(ctx) : view === 'map' ? mapPage(ctx) : view === 'places' ? places(ctx) : costPage(ctx)}</main><nav class="bottom-nav" aria-label="主要页面">${[['plan', 'list', '今日'], ['map', 'map', '地图'], ['places', 'heart', '地点'], ['cost', 'wallet', '费用']].map(([id, glyph, label]) => button('mobile', label, icon(glyph) + `<span>${label}</span>`, id === view ? 'active' : '', id, `aria-current="${id === view ? 'page' : 'false'}"`)).join('')}</nav>${!ctx.online ? '<div class="offline-banner">当前离线 · 显示本机保存的行程</div>' : ''}</div>`;
}
