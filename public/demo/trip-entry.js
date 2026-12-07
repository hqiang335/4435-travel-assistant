import { createTrip, placeReference, validDate } from './trip.js';

export const localToday = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
export function welcomeHTML(recovery = false, accountButton = '') {
  const brand='<span class="welcome-brand"><img src="/demo/assets/manxing-logo.png" width="84" height="32" alt="慢行"></span>';
  if(recovery)return `<main class="trip-welcome recovery"><section>${brand}<h1>先找回你的行程</h1><p>本机资料暂时无法读取。你可以先下载备份，再重新读取。</p><div class="welcome-actions"><button class="primary" data-action="export-storage">下载原始备份</button><button class="secondary" data-action="reload">重新读取</button></div></section></main>`;
  return `<main class="trip-welcome"><section class="welcome-copy"><div class="welcome-account-bar">${brand}${accountButton}</div><h1>下一站，想去哪？</h1><div class="welcome-actions"><button class="primary" data-action="new">开始一份旅行 <span aria-hidden="true">↗</span></button><button class="text-btn" data-action="chat-archive" hidden>历史对话</button></div></section><div class="welcome-landscape" aria-hidden="true"></div></main>`;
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
