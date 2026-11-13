import {
  demoId,
  initial,
  places,
  place,
  clone,
  schedule,
  time,
  validate,
  proposal,
  applyProposal,
  differences,
  costs,
} from "./v1-core.js";

// Isolated, buildless design study. This never reads or writes the production v1 store.
const variant = document.body.dataset.variant === "b" ? "b" : "a";
const key = `manxing-design-1105-${variant}`;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const $ = (s) => document.querySelector(s);
const paths = {
  arrow: "M7 17 17 7M7 7h10v10",
  back: "m15 18-6-6 6-6",
  chevron: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  list: "M8 5h12M8 12h12M8 19h12M3 5h.01M3 12h.01M3 19h.01",
  map: "m9 18-6 3V6l6-3 6 3 6-3v15l-6 3-6-3ZM9 3v15m6-12v15",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
  wallet: "M3 7h18v14H3V7Zm0 0V4l15-2v5m-3 7h6M17 14h.01",
  clock: "M12 8v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  search: "M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  check: "m5 12 4 4L19 6",
  lock: "M6 10h12v11H6V10Zm3 0V6a3 3 0 0 1 6 0v4",
  undo: "M3 10h11a7 7 0 0 1 0 14M3 10l5-5M3 10l5 5",
  edit: "m15 4 5 5-11 11H4v-5L15 4Z",
  target: "M12 2v4m0 12v4M2 12h4m12 0h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
  overview: "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6",
  walk: "M13 3h.01M8 22l3-9 3 3v6m-9-9 4-5h4l4 6h4M11 8l-1 6",
  up: "m6 15 6-6 6 6",
  bus: "M5 16h14V5H5v11Zm0 0v4m14-4v4M5 10h14M8 14h.01M16 14h.01",
  info: "M12 11v6m0-10h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
};
const icon = (name, cls = "") =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${name === "more" ? '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>' : `<path d="${paths[name] || paths.pin}"/>`}</svg>`;
const button = (action, label, body, cls = "", id = "") =>
  `<button type="button" class="${cls}" data-action="${action}" ${id ? `data-id="${esc(id)}"` : ""} aria-label="${esc(label)}">${body}</button>`;
const art = (p) =>
  `assets/${{ tea: "tea", park: "park", coffee: "tea", lunch: "food", museum: "museum", hotel: "stay", kuan: "street", daci: "street", book: "book", station: "stay" }[p.id]}.svg`;

let trip = initial(),
  undo = null,
  extras = [],
  title = "成都，慢慢逛",
  saved = true;
try {
  const s = JSON.parse(localStorage.getItem(key));
  if (s && validate(s.trip, s.trip, false).length === 0) {
    trip = s.trip;
    undo = s.undo;
    extras = Array.isArray(s.extras) ? s.extras : [];
    title = String(s.title || title);
  }
} catch {}
let day = 1,
  selected = "a2",
  view = variant === "a" ? "today" : "map",
  sheet = "half",
  query = "",
  onlySaved = false;
let checked = new Set(),
  pending = [],
  strategy = 0,
  zoom = 1,
  position = false,
  detailId = null;
const rows = () => schedule(trip, day);
const selectedRow = () =>
  rows().find((a) => a.id === selected) ||
  rows().find((a) => !a.done) ||
  rows()[0];
function persist() {
  try {
    localStorage.setItem(key, JSON.stringify({ trip, undo, extras, title }));
    saved = true;
  } catch {
    saved = false;
    toast("当前浏览器无法保存，刷新可能丢失修改。");
  }
}
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").classList.add("visible");
  clearTimeout(window.demoToast);
  window.demoToast = setTimeout(
    () => $("#toast").classList.remove("visible"),
    3500,
  );
}
function commit(next) {
  const errors = validate(next, trip);
  if (errors.length) {
    toast(errors[0]);
    return false;
  }
  undo = {
    trip: clone(trip),
    extras: clone(extras),
    expected: trip.version + 1,
  };
  trip = { ...next, version: trip.version + 1 };
  persist();
  return true;
}
function undoChange() {
  if (!undo || undo.expected !== trip.version) {
    toast("没有可撤回的最新修改");
    return;
  }
  trip = { ...clone(undo.trip), version: trip.version + 1 };
  extras = clone(undo.extras || []);
  undo = null;
  persist();
  close();
  render();
  toast("已撤回，时间、费用与示意图已同步");
}

const tag = (s, cls = "") => `<span class="tag ${cls}">${s}</span>`;
function dayTabs() {
  return `<div class="days" aria-label="选择日期">${[1, 2].map((d) => `<button type="button" data-action="day" data-id="${d}" aria-pressed="${day === d}" class="${day === d ? "active" : ""}"><span>DAY ${d}</span><strong>11.${d === 1 ? "07" : "08"}</strong><small>${d === 1 ? "周六" : "周日"}</small></button>`).join("")}<div class="day-caption"><span>两天一城</span><strong>${day === 1 ? "茶香与街巷" : "走走，再回家"}</strong></div></div>`;
}
function header() {
  return `<header class="app-header"><a class="brand" href="index.html" aria-label="返回两版比较页">${icon("arrow")}<span>慢行</span></a><button type="button" class="trip-switch" data-action="settings" aria-label="设置演示行程">${esc(title)} ${icon("down")}</button><span class="variant-label">${variant.toUpperCase()} · ${variant === "a" ? "今日" : "地图"}</span>${button("more", "更多操作", icon("more"), "icon-btn")}</header>`;
}
function nav() {
  return `<nav class="bottom-nav" aria-label="主要页面">${[
    ["today", "list", "今日"],
    ["map", "map", "地图"],
    ["places", "heart", "地点"],
    ["cost", "wallet", "费用"],
  ]
    .map(
      ([id, i, label]) =>
        `<button type="button" data-action="view" data-id="${id}" aria-current="${view === id ? "page" : "false"}" class="${view === id ? "active" : ""}">${icon(i)}<span>${label}</span></button>`,
    )
    .join("")}</nav>`;
}
function nextCard() {
  const a = selectedRow();
  if (!a)
    return `<div class="next-card"><span class="eyebrow">从一个想去的地方开始</span><h2>今天还没有安排</h2>${button("view", "去添加地点", `添加地点 ${icon("plus")}`, "primary", "places")}</div>`;
  const p = place(a.place);
  return `<article class="next-card"><div class="next-top"><span class="eyebrow">${a.done ? "这一站已完成" : a.locked ? "固定安排" : "接下来 · 按示例行程"}</span><span class="tiny">${time(a.start)} — ${time(a.end)}</span></div><div class="next-content"><img src="${art(p)}" alt="${p.kind}插画占位" width="90" height="90"><div><h2>${p.name}</h2><p>${p.area.split(" · ")[0]}</p><div class="inline-meta">${icon("clock")} ${a.duration} 分钟 ${a.locked ? icon("lock") : ""}</div></div>${button("detail", "查看" + p.name + "详情", icon("chevron"), "icon-btn", a.id)}</div><div class="next-actions">${button("map-selected", "在地图上查看", icon("map") + " 看地图", "secondary", a.id)}${!a.done && !a.locked ? button("extend", "多停留45分钟", icon("plus") + " 多留 45 分钟", "primary", a.id) : button("detail", "查看固定安排", "查看安排", "primary", a.id)}</div></article>`;
}
function card(a, i, compact = false) {
  const p = place(a.place);
  return `<article class="stop ${selected === a.id ? "selected" : ""} ${a.done ? "done" : ""}" data-card="${a.id}"><div class="time-column"><strong>${time(a.start)}</strong><span class="stop-number">${a.done ? icon("check") : i + 1}</span></div><div class="stop-body"><div class="stop-main">${button("select", `选中${p.name}`, `<img src="${art(p)}" alt="" width="58" height="58"><span><strong>${p.name}</strong><span class="stop-meta">${a.duration} 分钟 · ${p.kind}</span><span class="stop-flags">${a.done ? tag("已完成", "neutral") : a.locked ? tag(icon("lock") + " " + time(a.fixed) + " 固定", "locked") : p.id === "park" ? tag("可以慢一点") : ""}${a.uncertain ? tag("到达待核验", "warning") : ""}</span></span>`, "stop-pick", a.id)}${button("detail", p.name + "详情", icon("chevron"), "icon-btn", a.id)}</div>${!compact && selected === a.id ? `<div class="stop-actions">${button("map-selected", "在地图上查看" + p.name, icon("map") + " 地图", "text-btn", a.id)}${!a.locked && !a.done ? button("edit", "编辑" + p.name, icon("edit") + " 编辑", "text-btn", a.id) : `<span class="tiny">${a.done ? "已完成事项保留" : "固定安排受保护"}</span>`}</div>` : ""}</div></article>`;
}
function timeline(compact = false) {
  const r = rows();
  return `<div class="timeline" data-scroll="timeline">${r.length ? r.map((a, i) => `${i ? `<div class="leg">${icon(a.leg?.mode === "公共交通" ? "bus" : "walk")} ${a.leg?.minutes === null ? "交通时长待核验" : `${a.leg?.mode} ${a.leg?.minutes} 分钟`}<span>示例</span></div>` : ""}${card(a, i, compact)}`).join("") : `<div class="empty">${icon("pin")}<h3>把喜欢的地方排进今天</h3>${button("view", "选择地点", "选择地点", "primary", "places")}</div>`}</div>`;
}
function today() {
  return `<section class="today-page" data-scroll="main"><div class="page-heading"><div><span class="eyebrow">YOUR CITY, YOUR PACE</span><h1>今天，不赶路<span class="title-dot">.</span></h1></div>${button("undo", "撤回上次修改", icon("undo"), "icon-btn " + (!undo ? "unavailable" : ""))}</div>${dayTabs()}${nextCard()}<div class="section-heading"><h2>当天安排 <span>${rows().length} 站</span></h2>${button("view", "添加地点", icon("plus") + " 加地点", "text-btn", "places")}</div>${timeline()}<p class="source-note">插画占位 · 时间、交通与费用均为模拟样例</p></section>`;
}

// Authored diagram coordinates are intentionally not geographic coordinates.
const point = {
  tea: [250, 350],
  park: [280, 408],
  coffee: [390, 426],
  lunch: [518, 448],
  museum: [568, 360],
  hotel: [804, 400],
  kuan: [230, 185],
  daci: [824, 590],
  book: [694, 530],
  station: [880, 685],
};
function mapSVG() {
  const r = rows();
  const seq = r.map((a) => point[a.place].join(",")).join(" ");
  const coords = r.length
    ? r.map((a) => point[a.place])
    : [
        [250, 350],
        [804, 448],
      ];
  const xs = coords.map((p) => p[0]),
    ys = coords.map((p) => p[1]);
  const width = Math.max(560, Math.max(...xs) - Math.min(...xs) + 180);
  const height =
    width *
    Math.max(0.9, ((innerHeight - 133) * 0.72) / Math.min(innerWidth, 480));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2,
    cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const box = [cx - width / 2, cy - height / 2, width, height].join(" ");
  return `<svg class="city-map" viewBox="${box}" preserveAspectRatio="xMidYMid meet" aria-label="成都地点顺序示意图，不是真实交通地图"><defs><pattern id="blocks" width="145" height="122" patternUnits="userSpaceOnUse"><rect x="13" y="14" width="112" height="86" rx="12" fill="var(--map-block)"/><path d="M0 112h145M135 0v122" fill="none" stroke="var(--map-road)" stroke-width="15"/></pattern><filter id="pin-shadow"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-opacity=".13"/></filter></defs><g id="map-world" transform="translate(${550 * (1 - zoom)} ${425 * (1 - zoom)}) scale(${zoom})"><rect x="-1500" y="-1500" width="4000" height="4000" fill="var(--map-ground)"/><rect x="-1500" y="-1500" width="4000" height="4000" fill="url(#blocks)"/><path d="M-40 662C240 545 420 672 661 707S992 605 1150 747" stroke="var(--map-water)" stroke-width="63" fill="none"/><path d="M-20 250 1110 300M100 0 140 850M690 0 665 850M-20 509 1100 518" stroke="var(--map-road)" stroke-width="25" fill="none"/><path d="M-20 250 1110 300M100 0 140 850M690 0 665 850M-20 509 1100 518" stroke="var(--map-line)" stroke-width="1" fill="none"/><path d="M206 320Q300 288 345 354L348 470Q276 485 207 450Z" fill="var(--map-park)"/><circle cx="255" cy="370" r="25" fill="var(--map-lake)"/><path d="m216 417 49-55 54 57" stroke="#fff" stroke-width="4" fill="none"/><g class="map-labels" fill="var(--map-label)"><text x="215" y="485">人民公园</text><text x="515" y="319">天府广场</text><text x="800" y="356">春熙路</text><text x="170" y="140">宽窄巷子</text><text x="699" y="651">锦江</text><text x="465" y="535">少城路</text></g><polyline points="${seq}" fill="none" stroke="var(--route)" stroke-width="5" stroke-dasharray="8 9" stroke-linecap="round" stroke-linejoin="round"/>${r
    .map((a, i) => {
      const [x, y] = point[a.place],
        active = a.id === selected;
      return `<g role="button" tabindex="0" data-action="pin" data-id="${a.id}" aria-label="地图地点${i + 1} ${place(a.place).name}" aria-pressed="${active}" class="map-pin ${active ? "active" : ""}" transform="translate(${x} ${y})" filter="url(#pin-shadow)"><circle r="48" fill="transparent"/><circle r="28" fill="${active ? "var(--accent)" : "var(--surface)"}" stroke="${active ? "var(--accent)" : "var(--route)"}" stroke-width="3"/><text y="7" text-anchor="middle" font-size="22" font-weight="700" fill="${active ? "#fff" : "var(--route)"}">${i + 1}</text></g>`;
    })
    .join(
      "",
    )}${position ? '<g transform="translate(340 510)"><circle r="26" fill="#4294ed" opacity=".18"/><circle r="9" fill="#317bc9" stroke="#fff" stroke-width="4"/></g>' : ""}</g></svg>`;
}
function mapPage() {
  const a = selectedRow(),
    p = a && place(a.place);
  return `<section class="map-page" data-sheet="${sheet}"><div class="map-canvas">${mapSVG()}</div><div class="map-top"><div class="map-date">${[1, 2].map((d) => `<button type="button" data-action="day" data-id="${d}" class="${d === day ? "active" : ""}" aria-pressed="${d === day}">DAY ${d}</button>`).join("")}</div><span class="map-disclaimer">示意图 · 非导航</span></div><div class="map-controls">${button("zoom-in", "放大示意图", icon("plus"), "icon-btn")}${button("zoom-out", "缩小示意图", icon("minus"), "icon-btn")}${button("overview", "显示当天全部地点", icon("overview"), "icon-btn")}${button("position", "显示示例位置，非GPS定位", icon("target"), "icon-btn " + (position ? "toggled" : ""))}</div><div class="map-bottom-note">虚线仅表示游览顺序${position ? " · 蓝点为示例位置" : ""}</div><section class="map-sheet" aria-label="地图行程面板"><div class="sheet-handle"><button type="button" data-action="sheet" aria-label="${sheet === "expanded" ? "收起行程面板" : "展开行程面板"}"><span class="grab"></span><span>${sheet === "expanded" ? "收起行程" : sheet === "compact" ? "查看行程" : "展开行程"} ${icon(sheet === "expanded" ? "down" : "up")}</span></button></div>${p ? `<div class="sheet-selected"><img src="${art(p)}" alt="" width="54" height="54"><div><span class="eyebrow">${a.done ? "已完成" : a.locked ? "固定安排" : "当前选中"} · ${time(a.start)}</span><h2>${p.name}</h2><p>${a.duration} 分钟 · ${p.kind}</p></div>${!a.done && !a.locked ? button("extend", "多停留45分钟", icon("plus") + "45 分钟", "primary compact", a.id) : button("detail", "查看详情", icon("chevron"), "icon-btn", a.id)}</div>` : '<div class="sheet-selected"><h2>当天还没有地点</h2></div>'}<div class="sheet-route-head"><span>DAY ${day} · ${rows().length} 站</span>${button("view", "添加地点", icon("plus") + " 加地点", "text-btn", "places")}</div>${timeline(true)}</section></section>`;
}
function placeRows() {
  const found = places.filter(
    (p) =>
      (p.name + p.kind + p.area).includes(query) &&
      (!onlySaved || trip.favorites.includes(p.id)),
  );
  return found.length
    ? found
        .map(
          (p) =>
            `<article class="place-item" data-place="${p.id}"><button type="button" class="place-info" data-action="place-detail" data-id="${p.id}"><img src="${art(p)}" alt="" width="74" height="74"><span><strong>${p.name}</strong><span>${p.kind} · ${p.duration} 分钟</span><small>${p.area.split(" · ")[0]}</small></span></button>${button("favorite", `${trip.favorites.includes(p.id) ? "取消收藏" : "收藏"}${p.name}`, icon("heart"), "icon-btn favorite " + (trip.favorites.includes(p.id) ? "saved" : ""), p.id)}<label class="choose-place"><input type="checkbox" data-check="${p.id}" ${checked.has(p.id) ? "checked" : ""}><span class="sr-only">选择${p.name}</span></label></article>`,
        )
        .join("")
    : `<div class="empty">${icon("search")}<h3>没有匹配的示例地点</h3><p>试试“公园”“方所”，或切换全部地点。</p></div>`;
}
function placesPage() {
  return `<section class="places-page" data-scroll="main"><div class="page-heading"><div><span class="eyebrow">SAVE FIRST, PLAN LATER</span><h1>想去的地方<span class="title-dot">.</span></h1></div>${tag("示例地点库")}</div><p class="page-description">先收藏，再把喜欢的地方排进某一天。</p><label class="search-box">${icon("search")}<input id="search" type="search" placeholder="找地点、茶馆或街区" value="${esc(query)}" aria-label="搜索示例地点"></label><div class="filter-tabs">${button("filter", "全部地点", "全部地点", !onlySaved ? "active" : "", "all")}${button("filter", "只看收藏", icon("heart") + " 我的收藏", onlySaved ? "active" : "", "saved")}<span>共 ${places.length} 个示例</span></div><div class="place-list" data-scroll="places">${placeRows()}</div><div class="batch-bar"><span id="selected-count">已选 ${checked.size} 个地点</span>${button("batch-add", "把选中地点加入行程", "排入某一天 " + icon("arrow"), "primary")}</div></section>`;
}
function expenseTotal() {
  return extras.reduce(
    (s, e) => s + e.amount / (e.scope === "group" ? trip.party : 1),
    0,
  );
}
function costPage() {
  const c = costs(trip),
    total = c.known + expenseTotal();
  return `<section class="cost-page" data-scroll="main"><div class="page-heading"><div><span class="eyebrow">KNOW WHAT YOU SPEND</span><h1>花得明白<span class="title-dot">.</span></h1></div>${button("budget", "编辑预算", icon("edit"), "icon-btn")}</div><article class="budget-hero"><span>两天已知费用 · 每人</span><strong>¥${total.toFixed(0)}<small> / ¥${trip.budget}</small></strong><div class="budget-track"><span style="width:${Math.min((total / trip.budget) * 100 || 0, 100)}%"></span></div><p>已知费用${total > trip.budget ? "超出预算" : "尚在预算内"} · 另有 ${c.unknown} 项费用待核验</p></article><div class="cost-split"><div><span>已付住宿 / 人</span><strong>¥${c.paid}</strong></div><div><span>样例活动预计 / 人</span><strong>¥${c.estimated}</strong></div><div><span>补记支出 / 人</span><strong>¥${expenseTotal().toFixed(0)}</strong></div></div><div class="section-heading"><h2>费用记录</h2>${button("expense", "记一笔费用", icon("plus") + " 记一笔", "text-btn")}</div><div class="expense-list"><div class="expense-item"><span class="expense-symbol">${icon("wallet")}</span><div><strong>已订住处 · 1 晚</strong><p>住宿 · 11.07 · 整组 ¥240</p></div><strong>¥120<small>/人</small></strong></div>${extras.map((e) => `<div class="expense-item"><span class="expense-symbol">${icon("wallet")}</span><div><strong>${esc(e.name)}</strong><p>${esc(e.category)} · ${esc(e.date)} · ${e.scope === "group" ? "整组" : "每人"}</p></div><strong>¥${e.amount}</strong></div>`).join("")}</div><div class="notice">${icon("info")}<span>费用为模拟输入，未知票价不计为零。“补记”仅添加额外支出，不替换样例活动预计，也不做 AA 结算。</span></div></section>`;
}

function render(preserve = false) {
  const pos = new Map();
  if (preserve)
    document
      .querySelectorAll("[data-scroll]")
      .forEach((x) => pos.set(x.dataset.scroll, x.scrollTop));
  const a = selectedRow();
  selected = a?.id || "";
  $("#app").innerHTML =
    `<div class="app-shell">${header()}<main class="app-main ${view === "map" ? "is-map" : ""}" id="main">${view === "today" ? today() : view === "map" ? mapPage() : view === "places" ? placesPage() : costPage()}</main>${nav()}</div>`;
  if (preserve)
    document
      .querySelectorAll("[data-scroll]")
      .forEach((x) => (x.scrollTop = pos.get(x.dataset.scroll) || 0));
}
function show(title, body, footer = "") {
  const d = $("#modal");
  d.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${title}</h2>${button("close", "关闭弹窗", icon("close"), "icon-btn")}</div><div class="dialog-body">${body}</div>${footer ? `<div class="dialog-footer">${footer}</div>` : ""}`;
  if (!d.open) d.showModal();
  document.body.classList.add("modal-open");
}
function close() {
  $("#modal").close();
  document.body.classList.remove("modal-open");
}

function openDetail(id, isPlace = false) {
  const a = isPlace ? null : trip.activities.find((x) => x.id === id),
    p = place(isPlace ? id : a?.place);
  if (!p) return;
  detailId = p.id;
  const r = a && schedule(trip, a.day).find((x) => x.id === a.id);
  show(
    p.name,
    `<img class="detail-hero" src="${art(p)}" alt="${p.kind}插画占位"><div class="detail-chips">${tag(p.kind)}${tag("成都 · 示例地点")}</div><p class="detail-address">${p.area}</p><div class="detail-facts"><div><span>安排时间</span><strong>${r ? `${time(r.start)} — ${time(r.end)}` : "尚未排入"}</strong></div><div><span>停留时长</span><strong>${a?.duration || p.duration} 分钟</strong></div><div><span>样例费用 / 人</span><strong>${p.cost === null ? "待核验" : "¥" + p.cost}</strong></div><div><span>开放时间</span><strong>待核验</strong></div></div>${a?.locked ? `<p class="locked-note">${icon("lock")} ${esc(a.reason)}</p>` : ""}<div class="detail-section"><h3>安排与备注</h3><p>${a?.done ? "这站已完成，后续调整会保留。" : a?.locked ? "这项安排已锁定；调整建议不会移动或删除它。" : "停留与费用来自 v1 样例，可手动编辑安排。"}</p></div><p class="source-note">插画占位，非地点照片。开放时间、评分、订票与真实地址未接入，未生成 AI 景点介绍。</p>`,
    a
      ? `${button("expense", "为" + p.name + "记费用", icon("wallet") + " 记费用", "secondary", p.id)}${!a.done && !a.locked ? button("edit", "编辑这一站", "编辑这一站", "primary", a.id) : button("close", "返回", "返回", "primary")}`
      : button(
          "single-add",
          "加入行程",
          icon("plus") + " 排入行程",
          "primary",
          p.id,
        ),
  );
}
function openEdit(id) {
  const a = trip.activities.find((x) => x.id === id);
  if (!a || a.locked || a.done) return;
  show(
    "编辑这一站",
    `<form id="edit-form" data-id="${a.id}"><h3>${place(a.place).name}</h3><label class="field">停留时长（分钟）<input name="duration" type="number" min="15" max="240" step="5" value="${a.duration}" required></label><div class="move-controls">${button("move-up", "向前移动一站", icon("up") + " 前移", "secondary", a.id)}${button("move-down", "向后移动一站", icon("down") + " 后移", "secondary", a.id)}</div><p class="source-note">已完成与固定事项受保护，发生时间冲突时会阻止保存。</p>${button("delete", "移除这一站", "移除这一站", "danger", a.id)}</form>`,
    `${button("close", "取消", "取消", "secondary")}<button class="primary" type="submit" form="edit-form">保存修改</button>`,
  );
}
function proposalSummary(p) {
  if (p.error) return p.error;
  const r = schedule(p.next, day),
    rest = r.find((x) => x.place === "coffee"),
    lunch = r.find((x) => x.place === "lunch");
  return `${rest ? `休息保留 ${rest.duration} 分钟` : "取消街角休息"}<br>${lunch ? `午餐 ${time(lunch.start)}` : "按新顺序继续"}`;
}
function openProposal(id = selected, minutes = 45, which = 0) {
  const a = trip.activities.find((x) => x.id === id);
  if (!a || a.done || a.locked) {
    toast("选一站尚未完成且未锁定的活动再调整");
    return;
  }
  day = a.day;
  strategy = which;
  pending = ["shorten", "remove"].map((s) => proposal(trip, id, minutes, s));
  if (pending[0].error) {
    toast(pending[0].error);
    return;
  }
  const p = pending[strategy];
  const before = costs(trip),
    after = costs(p.next);
  const diff = differences(trip, p.next, day);
  const changed = diff.filter((d) => d.kind !== "保留"),
    kept = diff.filter((d) => d.kind === "保留");
  show(
    "多留一会儿，怎么走？",
    `<p class="proposal-intro"><strong>${place(a.place).name}</strong> 多留 ${minutes} 分钟。<br>先比较，再决定；当前行程未改变。</p><div class="option-grid">${pending.map((q, i) => `<button type="button" class="option ${i === strategy ? "chosen" : ""}" data-action="strategy" data-id="${i}" aria-pressed="${i === strategy}"><span class="option-title"><span>${i === 0 ? "A" : "B"}</span>${i === 0 ? "留一点休息" : "多一点空档"}${i === strategy ? icon("check") : ""}</span><strong>${proposalSummary(q)}</strong><small>${q.errors.length ? "存在条件冲突" : "博物馆预约保留"}</small></button>`).join("")}</div><div class="proposal-metrics"><div><span>当日结束</span><strong>${time(schedule(trip, day).at(-1)?.end)} → ${time(schedule(p.next, day).at(-1)?.end)}</strong></div><div><span>已知费用 / 人</span><strong>${after.known === before.known ? "不变" : `${after.known - before.known > 0 ? "+" : ""}¥${after.known - before.known}`}</strong></div></div>${p.errors.length ? `<div class="notice error">${p.errors.map(esc).join("<br>")}<br>减少额外停留，或返回修改条件。</div>` : ""}<div class="change-list"><h3>这几处会改变 <span>${changed.length}</span></h3>${changed.map((d) => `<div class="change-item"><span class="change-kind">${d.kind}</span><div><strong>${place((d.b || d.a).place).name}</strong><p>${d.b ? `<del>${time(d.a?.start)} · ${d.a?.duration} 分钟</del><br>${time(d.b.start)} · ${d.b.duration} 分钟` : `从当天移除 · 原 ${d.a.duration} 分钟`}</p></div></div>`).join("")}</div><details class="kept"><summary>${kept.length} 项保持不变（含固定安排）</summary>${kept.map((d) => `<p>${icon(d.a.locked ? "lock" : "check")}${place(d.a.place).name} · ${time(d.a.start)}</p>`).join("")}</details><form id="minutes-form" data-id="${id}"><label>额外停留 <input aria-label="额外停留分钟数" name="minutes" type="number" min="5" max="180" value="${minutes}" required> 分钟</label><button class="text-btn" type="submit">重新比较</button></form><p class="source-note">v1 规则演示，未调用 LLM；真实路线、开放时间和 ${after.unknown} 项费用待核验。</p>`,
    `${button("keep", "保留原计划", "保留原计划", "secondary")}<button type="button" class="primary" data-action="accept" ${p.errors.length ? "disabled" : ""}>接受${strategy === 0 ? " A" : " B"}</button>`,
  );
}
function addForm(ids) {
  if (!ids.length) {
    toast("先勾选至少一个地点");
    return;
  }
  checked = new Set(ids);
  show(
    "排入哪一天？",
    `<p>已选 ${ids.length} 个地点 · ${ids.map((id) => place(id).name).join("、")}</p><form id="add-form"><label class="field">选择日期<select name="day"><option value="1" ${day === 1 ? "selected" : ""}>11.07 · DAY 1</option><option value="2" ${day === 2 ? "selected" : ""}>11.08 · DAY 2</option></select></label><p class="source-note">加入固定安排前；未取得的交通时长会显示待核验。</p></form>`,
    `${button("close", "取消", "取消", "secondary")}<button type="submit" form="add-form" class="primary">确认排入</button>`,
  );
}
function expenseForm(id) {
  const p = place(id || detailId),
    name = p?.name || "";
  show(
    "记一笔额外支出",
    `<form id="expense-form"><label class="field">名称<input name="name" maxlength="50" value="${esc(name)}" placeholder="例如：地铁交通" required></label><div class="field-row"><label class="field">金额（元）<input name="amount" type="number" min="0.01" max="100000" step=".01" required></label><label class="field">费用口径<select name="scope"><option value="person">每人</option><option value="group">整组 ${trip.party} 人</option></select></label></div><div class="field-row"><label class="field">类别<select name="category"><option>餐饮</option><option>交通</option><option>门票</option><option>其他</option></select></label><label class="field">日期<input name="date" type="date" value="2026-11-${day === 1 ? "07" : "08"}" required></label></div><p class="source-note">仅演示记账布局：新增记录不会替换样例预计费用，不提供真实支付和 AA。</p></form>`,
    `${button("close", "取消", "取消", "secondary")}<button type="submit" form="expense-form" class="primary">保存记录</button>`,
  );
}
function more() {
  show(
    "行程工具",
    `<div class="tools-grid">${button("undo", "撤回上次修改", icon("undo") + " 撤回上次修改", "secondary " + (!undo ? "unavailable" : ""))}${button("settings", "设置行程", icon("edit") + " 设置行程", "secondary")}${button("new", "新建演示行程", icon("plus") + " 新建演示行程", "secondary")}${button("reset", "恢复成都样例", icon("overview") + " 恢复成都样例", "secondary")}</div><div class="notice">${icon("info")}<span>${variant.toUpperCase()} 版独立保存在此浏览器。插画、地图、时间与费用为演示；地图蓝点是示例位置，不请求真实定位。</span></div><p class="source-note">${saved ? "已保存到此浏览器" : "当前无法保存"} · v${trip.version} · 2026.11.05 设计比较</p><a class="back-comparison" href="index.html">返回 A / B 比较页 ${icon("arrow")}</a>`,
  );
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const action = b.dataset.action,
    id = b.dataset.id;
  if (action === "close" || action === "keep") {
    close();
    return;
  }
  if (action === "view") {
    view = id;
    render();
    return;
  }
  if (action === "day") {
    day = +id;
    selected = rows().find((x) => !x.done)?.id || rows()[0]?.id || "";
    checked.clear();
    render();
    return;
  }
  if (action === "select") {
    selected = id;
    render(true);
    return;
  }
  if (action === "map-selected") {
    selected = id;
    view = "map";
    sheet = "half";
    render();
    return;
  }
  if (action === "pin") {
    selected = id;
    if (view === "map" && sheet === "compact") sheet = "half";
    render(true);
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-card="${id}"]`)
        ?.scrollIntoView({ block: "nearest" }),
    );
    return;
  }
  if (action === "sheet") {
    sheet =
      sheet === "expanded" ? "half" : sheet === "half" ? "expanded" : "half";
    render(true);
    return;
  }
  if (action === "zoom-in" || action === "zoom-out") {
    zoom = Math.max(
      0.7,
      Math.min(2, zoom + (action === "zoom-in" ? 0.2 : -0.2)),
    );
    $(".map-canvas").innerHTML = mapSVG();
    return;
  }
  if (action === "overview") {
    zoom = 1;
    $(".map-canvas").innerHTML = mapSVG();
    toast("已显示当天全部地点");
    return;
  }
  if (action === "position") {
    position = !position;
    render(true);
    toast("蓝点仅为演示位置，保持当前缩放");
    return;
  }
  if (action === "detail" || action === "place-detail") {
    openDetail(id, action === "place-detail");
    return;
  }
  if (action === "edit") {
    openEdit(id);
    return;
  }
  if (action === "extend") {
    openProposal(id);
    return;
  }
  if (action === "strategy") {
    openProposal(pending[0].target, pending[0].minutes, +id);
    return;
  }
  if (action === "accept") {
    try {
      const p = pending[strategy];
      const next = applyProposal(trip, p);
      if (commit(next)) {
        close();
        render();
        toast("已接受方案，可撤回上次修改");
      }
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (action === "undo") {
    undoChange();
    return;
  }
  if (action === "favorite") {
    const next = clone(trip);
    next.favorites = next.favorites.includes(id)
      ? next.favorites.filter((x) => x !== id)
      : [...next.favorites, id];
    if (commit(next)) {
      render(true);
      toast(next.favorites.includes(id) ? "已收藏" : "已取消收藏");
    }
    return;
  }
  if (action === "filter") {
    onlySaved = id === "saved";
    render();
    return;
  }
  if (action === "batch-add") {
    addForm([...checked]);
    return;
  }
  if (action === "single-add") {
    addForm([id]);
    return;
  }
  if (action === "budget") {
    show(
      "每人预算",
      `<form id="budget-form"><label class="field">两天预算上限（元 / 人）<input name="budget" type="number" min="1" max="100000" value="${trip.budget}" required></label><p class="source-note">此处用于比较布局，沿用 v1 样例的预算口径，实际功能后续接入。</p></form>`,
      `<button type="submit" form="budget-form" class="primary">保存预算</button>`,
    );
    return;
  }
  if (action === "expense") {
    expenseForm(id);
    return;
  }
  if (action === "more") {
    more();
    return;
  }
  if (action === "settings" || action === "new") {
    const fresh = action === "new";
    show(
      fresh ? "新建演示行程" : "行程设置",
      `<form id="settings-form" data-fresh="${fresh}"><label class="field">行程名称<input name="title" maxlength="40" value="${fresh ? "我的成都周末" : esc(title)}" required></label><div class="field-row"><label class="field">城市<input value="成都" readonly></label><label class="field">人数<input name="party" type="number" min="1" max="20" value="${trip.party}" required></label></div><p>11.07 — 11.08 · 两天 · 步行与公共交通</p><p class="source-note">比较时固定相同城市与日期。${fresh ? "新建为空白行程，将替换本版当前内容；可先从更多恢复样例。" : "此设置只影响本版。"}</p></form>`,
      `${button("close", "取消", "取消", "secondary")}<button type="submit" form="settings-form" class="primary">${fresh ? "创建行程" : "保存设置"}</button>`,
    );
    return;
  }
  if (action === "reset") {
    show(
      "恢复成都样例？",
      "<p>仅替换当前版本的本地演示记录。另一版和原 v1 不受影响。</p>",
      `${button("close", "取消", "取消", "secondary")}${button("confirm-reset", "确认恢复样例", "恢复样例", "primary")}`,
    );
    return;
  }
  if (action === "confirm-reset") {
    trip = initial();
    extras = [];
    undo = null;
    title = "成都，慢慢逛";
    day = 1;
    selected = "a2";
    checked.clear();
    query = "";
    onlySaved = false;
    zoom = 1;
    position = false;
    sheet = "half";
    view = variant === "a" ? "today" : "map";
    persist();
    close();
    render();
    toast("已恢复相同比较样例");
    return;
  }
  if (action === "delete") {
    const next = clone(trip);
    next.activities = next.activities.filter((x) => x.id !== id);
    if (commit(next)) {
      close();
      render();
      toast("已移除，可撤回");
    }
    return;
  }
  if (action === "move-up" || action === "move-down") {
    const next = clone(trip),
      arr = next.activities.filter((x) => x.day === day),
      i = arr.findIndex((x) => x.id === id),
      j = i + (action === "move-up" ? -1 : 1);
    if (j < 0 || j >= arr.length) {
      toast("已经在边缘位置");
      return;
    }
    const ai = next.activities.findIndex((x) => x.id === id),
      aj = next.activities.findIndex((x) => x.id === arr[j].id);
    [next.activities[ai], next.activities[aj]] = [
      next.activities[aj],
      next.activities[ai],
    ];
    if (commit(next)) {
      close();
      render(true);
      toast("已更新顺序，未知路段仍待核验");
    }
    return;
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    query = e.target.value;
    $(".place-list").innerHTML = placeRows();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.dataset.check) {
    const id = e.target.dataset.check;
    e.target.checked ? checked.add(id) : checked.delete(id);
    $("#selected-count").textContent = `已选 ${checked.size} 个地点`;
  }
});
document.addEventListener("submit", (e) => {
  if (!e.target.matches("form")) return;
  e.preventDefault();
  const f = e.target,
    fd = new FormData(f);
  if (f.id === "minutes-form") {
    openProposal(f.dataset.id, +fd.get("minutes"), strategy);
    return;
  }
  if (f.id === "edit-form") {
    const next = clone(trip),
      a = next.activities.find((x) => x.id === f.dataset.id);
    a.duration = +fd.get("duration");
    if (commit(next)) {
      close();
      render(true);
      toast("停留时长已更新");
    }
    return;
  }
  if (f.id === "add-form") {
    const next = clone(trip),
      d = +fd.get("day"),
      ids = [...checked];
    let pos = next.activities.findIndex((x) => x.day === d && x.locked);
    if (pos < 0) {
      const last = next.activities.findLastIndex((x) => x.day === d);
      pos = last < 0 ? next.activities.length : last + 1;
    }
    next.activities.splice(
      pos,
      0,
      ...ids.map((id) => ({
        id: demoId(),
        day: d,
        place: id,
        duration: place(id).duration,
      })),
    );
    if (commit(next)) {
      selected = next.activities[pos].id;
      day = d;
      checked.clear();
      close();
      view = "today";
      render();
      toast("已排入当天；新增交通需核验");
    }
    return;
  }
  if (f.id === "expense-form") {
    undo = {
      trip: clone(trip),
      extras: clone(extras),
      expected: trip.version + 1,
    };
    extras.push({
      name: String(fd.get("name")).trim(),
      amount: +fd.get("amount"),
      scope: fd.get("scope"),
      category: fd.get("category"),
      date: fd.get("date"),
    });
    trip.version++;
    persist();
    close();
    view = "cost";
    render();
    toast("费用记录已保存");
    return;
  }
  if (f.id === "budget-form") {
    const next = clone(trip);
    next.budget = +fd.get("budget");
    if (commit(next)) {
      close();
      render(true);
    }
    return;
  }
  if (f.id === "settings-form") {
    const fresh = f.dataset.fresh === "true";
    if (fresh) {
      undo = null;
      trip = initial(true);
      trip.paid = [];
      extras = [];
      day = 1;
      selected = "";
    }
    trip.party = +fd.get("party");
    title = String(fd.get("title")).trim() || "我的成都周末";
    trip.version++;
    persist();
    close();
    view = "today";
    render();
    return;
  }
});
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".map-pin")) {
    e.preventDefault();
    e.target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  }
});
$("#modal").addEventListener("close", () =>
  document.body.classList.remove("modal-open"),
);
let drag = null;
document.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".sheet-handle")) drag = e.clientY;
});
document.addEventListener("pointerup", (e) => {
  if (drag === null) return;
  const delta = e.clientY - drag;
  drag = null;
  if (Math.abs(delta) > 30) {
    sheet = delta < 0 ? "expanded" : sheet === "expanded" ? "half" : "compact";
    render(true);
  }
});
window.addEventListener("storage", (e) => {
  if (e.key === key && e.newValue) {
    try {
      const s = JSON.parse(e.newValue);
      if (validate(s.trip, s.trip, false).length === 0) {
        trip = s.trip;
        undo = s.undo;
        extras = s.extras || [];
        title = s.title || title;
        close();
        render(true);
        toast("另一标签页已更新，重新查看方案");
      }
    } catch {}
  }
});
persist();
render();
