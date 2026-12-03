import {fillPendingMeal} from './pending-meals.js';
import {livePlace} from './places-client.js';
import {newId} from './id.js';
import {activityLabels, findParentActivity} from './trip-groups.js';

export const shelfNames = {stay:'住宿',meal:'餐馆'};
export function placeShelf(place) {
  if (!place || place.provider==='pending') return null;
  if (Object.hasOwn(shelfNames,place.planning_kind)) return place.planning_kind;
  const code = String(place.typecode || place.type_code || '').slice(0,2);
  const group = String(place.category || place.kind || '').split(/[;；]/)[0];
  if (code === '10' || ['住宿服务','酒店','住宿','hotel','lodging'].includes(group)) return 'stay';
  if (code === '05' || ['餐饮服务','餐饮','茶馆','咖啡','restaurant','food','cafe','tea'].includes(group)) return 'meal';
  return null;
}
export function visitShelf(trip, activity) {
  if(activity.visit_kind)return activity.visit_kind;
  const id=activity.place, day=trip.days[activity.day-1];
  const explicit=Object.keys(shelfNames).filter(k=>day?.candidates?.[k]?.includes(id));
  if(explicit.length===1)return explicit[0];
  return placeShelf(trip.place_refs[id])||placeShelf(livePlace(id));
}
export function validVisitDuration(a) {
  // 起点（departure）只是出发原点：停留时长可选，允许 0 分钟。
  return Number.isInteger(a.duration) && (a.appointment===true&&a.duration>=0&&a.duration<=1439 || a.departure===true&&a.duration>=0&&a.duration<=1439 ||
    a.duration >= 15 && a.duration <= 1439 || a.duration === 0 && Object.hasOwn(shelfNames,a.visit_kind));
}
export function dailyCandidates(trip, day, kind) {
  const d = trip.days[day-1];
  if (!d) return [];
  const nights = kind === 'stay' ? [d.overnight_place,trip.days[day-2]?.overnight_place] : [];
  return [...new Set([...nights,...(d.candidates?.[kind] || []),
    ...trip.activities.filter(a=>!a.pending_place && a.day===day && visitShelf(trip,a)===kind).map(a=>a.place)].filter(Boolean))];
}
export function setCandidate(trip,day,kind,id,add=true) {
  const d=trip.days[day-1];
  if (!d || !Object.hasOwn(shelfNames,kind) || !Object.hasOwn(trip.place_refs,id)) throw Error('请选择本行程中的地点和日期。');
  const ids=d.candidates?.[kind] || [];
  if(ids.includes(id)===add)return;
  d.candidates={...d.candidates,[kind]:add?[...ids,id]:ids.filter(x=>x!==id)};
}
export function stayFor(trip,day,id) {
  if(!id)return null;
  const isNight=n=>trip.days[n-1]?.overnight_place===id;
  const stays=isNight(day);
  if(!stays&&!isNight(day-1))return null;
  let from=stays?day:day-1,to=from+1;
  while(isNight(from-1))from--;
  while(isNight(to))to++;
  return {from,to,label:!stays?'今天退房':day>from?'今晚续住':'今晚住这里'};
}
export function nightDate(trip,day) {
  return new Date(Date.parse(trip.days[0].date)+(day-1)*86400000).toISOString().slice(0,10);
}
export function setStay(trip,day,until,id,replace=false) {
  if(!trip.days[day-1]||!Number.isInteger(until)||until<=day||until>trip.days.length+1||!Object.hasOwn(trip.place_refs,id))throw Error('请选择有效的入住和退房日期。');
  const others=[...new Set(trip.days.slice(day-1,until-1).map(d=>d.overnight_place).filter(v=>v&&v!==id))];
  if (trip.days.slice(day-1,until-1).some(d=>d.overnight_locked && d.overnight_place!==id)) throw Error('这段住宿已锁定，请先解锁。');
  if(others.length&&!replace)return others;
  const old=stayFor(trip,day,id);
  if (old?.to>until && trip.days.slice(until-1,old.to-1).some(d=>d.overnight_locked)) throw Error('这段住宿已锁定，请先解锁。');
  if(trip.days[day-1].overnight_place===id && old.to>until)for(let n=until;n<old.to;n++){delete trip.days[n-1].overnight_place;delete trip.days[n-1].hotel_transfer;}
  for(let n=day;n<until;n++){const d=trip.days[n-1];if(d.hotel_transfer?.to!==id)delete d.hotel_transfer;d.overnight_place=id;setCandidate(trip,n,'stay',id);}
  return [];
}
export function stopRole(rows,activity) {
  const i=rows.findIndex(a=>a.id===activity.id);
  return i===0?'从酒店出发':i===rows.length-1?'当天终点':'中途停靠';
}
export function addShelfVisit(trip,{day,kind,id,before='',parent='',record,records={},repeat=false}) {
  if(!dailyCandidates(trip,day,kind).includes(id))throw Error('这个地点已不在当天备选中。');
  const rows=trip.activities.filter(a=>a.day===day);
  const siblings=rows.filter(a=>(a.parent_activity_id||'')===parent);
  const anchor=before&&siblings.find(a=>a.id===before);
  if(before&&!anchor)throw Error('安排位置已改变，请重新选择。');
  const owner=kind==='meal'?findParentActivity(trip,record,day,records):null;
  if(parent && owner?.id!==parent)throw Error('尚未确认这家门店属于该区域，请放在区域外的两站之间。');
  let index=before?rows.indexOf(anchor):rows.length;
  if(parent&&!before)index=rows.findLastIndex(a=>a.id===parent||a.parent_activity_id===parent)+1;
  const previous=rows[index-1];
  if(!parent&&owner&&(previous?.id===owner.id||previous?.parent_activity_id===owner.id))parent=owner.id;
  if(kind==='stay'&&[previous,rows[index]].some(a=>a?.place===id&&visitShelf(trip,a)==='stay'))return null;
  if(kind==='meal'&&!repeat&&rows.some(a=>a.place===id&&visitShelf(trip,a)==='meal'))return null;
  const slots=rows.filter(a=>a.pending_place&&!a.locked&&!a.done);
  if(kind==='meal'&&!repeat&&slots.length===1){const meal=fillPendingMeal(trip,slots[0].id,id);setCandidate(trip,day,kind,id);return meal;}
  const activity={id:newId(),day,place:id,visit_kind:kind,duration:0,...(parent?{parent_activity_id:parent,travel_mode:'walking'}:{})};
  const globalIndex=rows[index]?trip.activities.indexOf(rows[index]):rows.length?trip.activities.indexOf(rows.at(-1))+1:trip.activities.length;
  trip.activities.splice(globalIndex,0,activity);
  setCandidate(trip,day,kind,id);
  return activity;
}
export function returnShelfVisit(trip,id) {
  const a=trip.activities.find(a=>a.id===id),kind=a&&visitShelf(trip,a);
  if(!a||a.pending_place||!kind||a.done||a.locked||trip.activities.some(b=>b.parent_activity_id===id))throw Error('只能移回未固定、未完成且没有子行程的餐宿安排。');
  setCandidate(trip,a.day,kind,a.place);
  trip.activities.splice(trip.activities.indexOf(a),1);
}
export function dayMapPlaces({rows,places,candidates={}}) {
  const refs=new Map(places.map(p=>[p.id,p])), labels=activityLabels(rows.filter(a=>!a.hotel_boundary)), markers=new Map();
  const add=(id,kind,a)=>{
    const p=refs.get(id);
    if(!p||p.provider==='pending')return;
    const identity=p.providerId || p.provider_id || p.id;
    if(!markers.has(identity))markers.set(identity,{id,place:p,kind,visits:[],labels:[]});
    const m=markers.get(identity);
    m.kind ||= kind;
    if(a){m.visits.push(a);m.labels.push(a.hotel_boundary==='departure'?'出':a.hotel_boundary==='arrival'?'宿':labels.get(a.id));}
  };
  rows.forEach(a=>add(a.place,a.visit_kind||placeShelf(refs.get(a.place)),a));
  for(const kind of Object.keys(shelfNames))for(const id of candidates[kind]||[])add(id,kind);
  return [...markers.values()];
}
