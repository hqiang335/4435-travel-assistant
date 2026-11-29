import {fetchPlace,livePlace} from './places-client.js';
import {cachedRoute,fetchRoute,routeQuery} from './route-cache.js';
import {visitShelf} from './day-shortlists.js';

export function nextDeparture(trip,day) {
  const next=trip.activities.find(a=>a.day===day+1 && visitShelf(trip,a)!=='stay');
  if(!next)return null;
  const p=livePlace(next.place)||trip.place_refs[next.place];
  const kinds=[...(p.category||'').split(/[;；]/),p.kind];
  return kinds.some(k=>['火车站','高铁站','长途汽车站','机场','候机楼','客运站','车站'].includes(k))?next:null;
}
function query(trip,day,from,to,mode) {
  return routeQuery(trip,{place:from},{place:to,day,travel_mode:mode},trip.days[day-1]?.start);
}
const duration=result=>result?.ok?result.alternatives?.find(a=>Number.isFinite(a.minutes))?.minutes??null:null;
const transportName={walking:'步行',cycling:'骑行',driving:'驾车',transit:'公共交通',subway:'地铁'};
export function stationHint(trip,day,id) {
  const station=nextDeparture(trip,day);if(!station)return null;
  const mode=transportName[station.travel_mode]?station.travel_mode:'driving';
  const q=query(trip,day+1,id,station.place,mode), mins=duration(cachedRoute(q));
  return {to:station.place,mode,query:q,text:'次日去'+trip.place_refs[station.place].name+(mins!=null?' · '+transportName[mode]+'约 '+mins+' 分钟':'')};
}
function km(p,q) {
  if(!p||!q)return null;
  const r=Math.PI/180, h=Math.sin((p.latitude-q.latitude)*r/2)**2+Math.cos(p.latitude*r)*Math.cos(q.latitude*r)*Math.sin((p.longitude-q.longitude)*r/2)**2;
  return 12742*Math.asin(Math.min(1,Math.sqrt(h)));
}
export function mealDetour(trip,day,id,from,to) {
  if(!from||!to||from===id||to===id)return null;
  const pairs=[[from,id],[id,to],[from,to]],queries=pairs.map(([a,b])=>query(trip,day,a,b,'walking'));
  const minutes=queries.map(q=>duration(cachedRoute(q)));
  if(minutes.every(m=>m!=null))return {text:'步行绕行约 '+Math.max(0,minutes[0]+minutes[1]-minutes[2])+' 分钟',queries};
  const d=pairs.map(([a,b])=>km(livePlace(a)?.location,livePlace(b)?.location));
  if(d.some(v=>v==null))return null;
  return {text:'按直线估算，多约 '+Math.max(0,d[0]+d[1]-d[2]).toFixed(1)+' 公里',queries};
}
export async function loadStationHint(trip,day,id){
  const initial=stationHint(trip,day,id);if(!initial)return null;
  await Promise.all([id,initial.to].map(key=>{
    const ref=trip.place_refs[key];
    if(ref?.providerId&&!livePlace(key)?.location)return fetchPlace(trip.city,ref.providerId).catch(()=>null);
  }));
  const hint=stationHint(trip,day,id);
  if(hint?.query)await fetchRoute(hint.query);
  return stationHint(trip,day,id);
}
