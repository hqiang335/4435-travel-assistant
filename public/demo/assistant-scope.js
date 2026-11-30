export function discussionChoices(trip) {
  return [{value:'trip',scope:{type:'trip'},label:'整段旅行'},...trip.days.flatMap(d=>[
    {value:'day-'+d.day,scope:{type:'day',day:d.day},label:'DAY '+d.day+' · '+d.date},
    ...trip.activities.filter(a=>a.day===d.day&&trip.place_refs[a.place]?.providerId).map(a=>({value:'activity-'+a.id,label:trip.place_refs[a.place].name,group:'DAY '+d.day,scope:{type:'place',day:d.day,activity_id:a.id,place_id:trip.place_refs[a.place].providerId,name:trip.place_refs[a.place].name}}))
  ])];
}
export const sameScope=(a,b)=>a?.type===b?.type&&a?.day===b?.day&&a?.place_id===b?.place_id&&a?.activity_id===b?.activity_id;
