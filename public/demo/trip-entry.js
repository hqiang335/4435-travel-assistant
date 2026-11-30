import { createTrip, placeReference, validDate } from './trip.js';

export const localToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
export function welcomeHTML(recovery = false) {
  return `<main class="trip-welcome"><span class="welcome-brand">慢行 · 旅行助手</span><div class="welcome-art" aria-hidden="true"><span>出发</span><i></i><b>慢慢逛，好好玩。</b></div><h1>${recovery ? '先找回你的行程' : '下一站，想去哪？'}</h1><p>${recovery ? '本机资料暂时无法读取。先下载原始备份，你的旧行程仍保留在这个浏览器。' : '把想去的地方放在一起，边聊边安排。路线、时间和每一站，都清清楚楚。'}</p><div class="welcome-actions">${recovery ? '<button class="primary" data-action="export-storage">下载原始备份</button><button class="secondary" data-action="reload">重新读取</button>' : '<button class="primary" data-action="new">开始一份旅行 <span aria-hidden="true">↗</span></button><button class="text-btn" data-action="travel-preferences">长期旅游偏好</button>'}</div><small>行程保存在当前浏览器，随时回来继续安排。</small></main>`;
}

export function convertSampleTrip(source, mappings, startDate) {
  if (!validDate(startDate)) throw Error('请选择新的出发日期');
  const endDate = new Date(Date.parse(startDate) + (source.days.length - 1) * 86400000).toISOString().slice(0, 10);
  const trip = createTrip({ city: source.city, startDate, endDate, party: source.party, title: `${source.city} · 我的旅行` });
  trip.days = trip.days.map((d, i) => ({ ...d, start: source.days[i].start, end: source.days[i].end }));
  function mapped(id) {
    const choice=mappings[id];
    if(choice==='skip')return null;
    if(!choice?.provider_id||!choice.city_match||choice.city.replace(/市$/,'')!==source.city.replace(/市$/,''))
      throw Error('请为每个地点选择真实位置，或明确选择暂不带入');
    const ref=placeReference(choice,source.city);trip.place_refs[ref.id]=ref;return ref.id;
  }
  for(const activity of source.activities) {
    const place=mapped(activity.place);if(!place)continue;
    const {id,day,duration,visit_kind,visit_note,travel_mode,parent_activity_id}=activity;
    trip.activities.push({id,day,place,duration,...(visit_kind&&{visit_kind}),...(visit_note&&{visit_note}),
      ...(travel_mode&&{travel_mode}),...(trip.activities.some(a=>a.id===parent_activity_id)&&{parent_activity_id})});
  }
  for(const d of source.days){
    const dest=trip.days[d.day-1];
    if(d.overnight_place){const id=mapped(d.overnight_place);if(id)dest.overnight_place=id;}
    if(d.candidates)dest.candidates=Object.fromEntries(Object.entries(d.candidates).map(([k,ids])=>[k,[...new Set(ids.map(mapped).filter(Boolean))]]));
  }
  if(!Object.keys(trip.place_refs).length)throw Error('请至少选择一个真实地点');
  trip.favorites = [...new Set(source.favorites.map(id => mappings[id]).filter(v => v && v !== 'skip').map(v => `amap-${v.provider_id}`))].filter(id => Object.hasOwn(trip.place_refs, id));
  return trip;
}
