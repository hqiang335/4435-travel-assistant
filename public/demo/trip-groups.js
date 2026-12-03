import {containmentEvidence} from './place-containment.js';
// The same evidence policy is used by manual addition and the server's planner.
export function findParentActivity(trip,record,day,places={}){
  if(!record)return null;
  const matches=trip.activities.filter(a=>a.day===day&&!a.parent_activity_id&&!a.done).map(a=>({activity:a,evidence:containmentEvidence(record,places[a.place]||trip.place_refs[a.place],places)})).filter(x=>x.evidence).sort((a,b)=>b.evidence.score-a.evidence.score);
  if(!matches.length||matches[1]?.evidence.score===matches[0].evidence.score)return null;
  return matches[0].activity;
}
export function activityGroups(rows){return rows.filter(a=>!a.parent_activity_id).map(a=>[a,...rows.filter(c=>c.parent_activity_id===a.id)]);}
export function arrangeGroups(rows){return activityGroups(rows).flat();}
export function hierarchyErrors(trip){
  for(const a of trip.activities){if(!a.parent_activity_id)continue;const p=trip.activities.find(p=>p.id===a.parent_activity_id);
    if(!p||p===a||p.parent_activity_id||p.day!==a.day)return ['景区内安排必须属于同一天的一个景区'];
  }
  for(const d of trip.days){const rows=trip.activities.filter(a=>a.day===d.day);if(arrangeGroups(rows).some((a,i)=>a.id!==rows[i]?.id))return ['请把景区内安排连续放在该景区后面'];}
  return [];
}
export function insertActivity(trip,activity,record,places={}){
  const parent=findParentActivity(trip,record,activity.day,places);
  let position;
  if(parent){activity.parent_activity_id=parent.id;activity.travel_mode='walking';position=trip.activities.findLastIndex(a=>a.id===parent.id||a.parent_activity_id===parent.id)+1;}
  else {const last=trip.activities.findLastIndex(a=>a.day===activity.day);position=last<0?trip.activities.length:trip.activities[last].locked?last:last+1;}
  trip.activities.splice(position,0,activity);return parent;
}
export function activityLabels(rows){let root=0,child=0;return new Map(rows.map(a=>[a.id,a.parent_activity_id?root+'.'+(++child):(child=0,String(++root))]));}

/** Each root moves with its descendants. Children move independently among siblings. */
export function sortUnits(rows, source) {
  if (!source.parent_activity_id) return activityGroups(rows);
  return rows.filter(row => row.parent_activity_id === source.parent_activity_id).map(row => [row]);
}
export function movableUnit(unit) {
  // 起点（departure）固定在当天最前：无论是否解锁都不参与拖动排序。
  return unit.every(row => !row.done && !row.locked && row.departure !== true);
}
export function hasActivityPayment(a,trip) {
  return trip.paid.some(p=>p.activity_id===a.id||p.activity===a.id||p.place===a.place)||
    (trip.expenses||[]).some(e=>e.place_id===a.place&&e.date===trip.days[a.day-1]?.date);
}
export function canChangeDay(trip, id) {
  const row=trip.activities.find(a=>a.id===id);
  if(!row || row.parent_activity_id)return false;
  const group=trip.activities.filter(a=>a.id===id||a.parent_activity_id===id);
  return group.every(a=>!a.done&&!a.locked&&!a.day_pinned&&a.departure!==true&&a.planned_start==null&&
    !hasActivityPayment(a,trip)&&
    !(a.visit_kind==='stay'&&[trip.days[a.day-1].overnight_place,trip.days[a.day-2]?.overnight_place].includes(a.place)));
}
export function moveGroupToDay(trip,id,day) {
  if(!trip.days[day-1]||!canChangeDay(trip,id))throw Error('这组地点有固定安排，或属于同一天的景区。');
  const source=trip.activities.find(a=>a.id===id);
  if(source.day===day)return trip;
  const moving=trip.activities.filter(a=>a.id===id||a.parent_activity_id===id);
  const remaining=trip.activities.filter(a=>!moving.includes(a));
  const next={...trip,activities:trip.days.flatMap(d=>[
    ...remaining.filter(a=>a.day===d.day),...(d.day===day?moving.map(a=>({...a,day})):[])
  ])};
  return next;
}
export function reorderActivity(trip, sourceId, targetId, edge) {
  const source = trip.activities.find(row => row.id === sourceId);
  if (!source || !['before', 'after'].includes(edge)) throw Error('请选择当天的安排。');
  const rows = trip.activities.filter(row => row.day === source.day);
  const units = sortUnits(rows, source);
  const moving = units.find(unit => unit[0].id === sourceId);
  const target = units.find(unit => unit[0].id === targetId);
  if (!target) throw Error('请放到同一天、同一区域层级的安排前后。');
  if (!movableUnit(moving)) throw Error('这组安排含有固定或已完成的项目，不能拖动。');
  // 起点固定在当天最前：不能把其他安排插到起点前面（会把它挤离最前位）。
  if (target[0].departure === true && edge === 'before') throw Error('起点固定在当天最前，不能在其前面插入安排。');
  if (moving === target) return trip;
  const ordered = units.filter(unit => unit !== moving);
  ordered.splice(ordered.indexOf(target) + Number(edge === 'after'), 0, moving);
  if (ordered.every((unit, i) => unit === units[i])) return trip;
  const sorted = ordered.flat();
  let index = 0;
  const activities = trip.activities.map(row => {
    if (row.day !== source.day || (source.parent_activity_id && row.parent_activity_id !== source.parent_activity_id)) return row;
    return sorted[index++];
  });
  return { ...trip, activities };
}
