import {createTrip, placeReference} from '../../public/demo/trip.js';
import {newId} from '../../public/demo/id.js';
import {insertActivity} from '../../public/demo/trip-groups.js';

// Only identities and suggested stays are curated here. Details and travel times
// come from the provider on creation; nothing is presented as a booked activity.
export const chengduStops = [
  {id:'B001C7X8QA', name:'人民公园', day:1, minutes:60},
  {id:'B0FFH4YYGC', name:'鹤鸣茶社', day:1, minutes:60, parent:'B001C7X8QA'},
  {id:'B001C7YCM4', name:'宽窄巷子', day:1, minutes:120},
  {id:'B001C8RQLM', name:'春熙路', day:2, minutes:60},
  {id:'B0FFF6X49V', name:'太古里', day:2, minutes:90},
  {id:'B0FFGHAK5B', name:'方所', day:2, minutes:60, parent:'B0FFF6X49V'},
  {id:'B001C00869', name:'大慈寺', day:2, minutes:45},
];
export async function createChengduStarter(startDate, {signal, progress=()=>{}, getPlace}) {
  const endDate=new Date(Date.parse(startDate)+86400000).toISOString().slice(0,10);
  const trip=createTrip({city:'成都',startDate,endDate,title:'成都 · 两日慢游',dayStart:600});
  const records={};
  for(const stop of chengduStops) {
    signal?.throwIfAborted(); progress('正在准备'+stop.name+'…');
    const {place}=await getPlace('成都',stop.id,signal);
    if(place?.provider!=='amap'||place.provider_id!==stop.id||!place.city_match||place.city.replace(/市$/,'')!=='成都'||!place.name.includes(stop.name)||!Number.isFinite(place.location?.longitude)||!Number.isFinite(place.location?.latitude)) throw Error(stop.name+'的地点资料暂时无法确认，请稍后重试');
    const ref=placeReference(place,'成都');trip.place_refs[ref.id]=ref;records[ref.id]=place;
    const activity={id:newId(),place:ref.id,day:stop.day,duration:stop.minutes,travel_mode:'walking'};
    // Use the same evidence policy as manual/AI additions, not a starter-only shortcut.
    const parent=insertActivity(trip,activity,place,records);
    if(stop.parent&&trip.place_refs[parent?.place]?.providerId!==stop.parent) throw Error(stop.name+'的区域关系暂时无法确认，请稍后重试');
  }
  signal?.throwIfAborted();
  trip.favorites=Object.keys(trip.place_refs);
  return trip;
}

export async function openBrowserTestTrip(page, records) {
  const trip=await createChengduStarter('2026-11-20',{getPlace:async(city,id)=>records
    ? {place:records[id]}
    : page.evaluate(async([city,id])=>(await import('/demo/places-client.js')).fetchPlace(city,id),[city,id])});
  await page.evaluate(async trip=>{
    const {writeSavedTrip}=await import('/demo/trip-store.js');
    writeSavedTrip(localStorage,trip,null);
  },trip);
  await page.reload();
}
