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
