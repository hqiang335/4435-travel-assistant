// A pending place is explicitly unresolved; it has neither a POI ID nor coordinates.
export function pendingMeal(trip,{id,day,meal,minutes,earliest=0,budget_per_person}){
  const place='pending-'+id, name=(meal==='dinner'?'晚餐':'午餐')+' · 餐馆待定';
  trip.place_refs[place]={id:place,provider:'pending',providerId:null,coordinateSystem:'GCJ-02',city:trip.city,name,kind:'餐馆待定',planning_kind:'meal',cost:null};
  return {id,place,day,visit_kind:'meal',pending_place:true,meal_period:meal,duration:minutes,duration_source:'manual',earliest_start:earliest,
    ...(budget_per_person!=null?{meal_budget_per_person:budget_per_person}:{})};
}
export function detachLegacyMeals(trip){
  if(!trip.activities.some(a=>a.meal_breaks?.some(b=>b.meal!=='rest')))return trip;
  const next=structuredClone(trip),used=new Set(next.activities.map(a=>a.id));
  const unique=stem=>{let id=stem.slice(0,74),n=0;while(used.has(id))id=stem.slice(0,70)+'-'+(++n);used.add(id);return id;};
  next.activities=next.activities.flatMap(a=>{
    const meals=a.meal_breaks?.filter(b=>b.meal!=='rest')||[];
    if(!meals.length)return [a];
    const rest=a.meal_breaks.filter(b=>b.meal==='rest');
    delete a.meal_breaks;
    // Legacy cards with lunch followed by rest keep that chronology, using a
    // separate on-site rest at the real host, never a fabricated restaurant.
    const after=meals.map(slot=>pendingMeal(next,{id:unique('meal-'+a.id+'-'+slot.meal),day:a.day,...slot}));
    if(rest.length&&meals.some(s=>s.meal==='lunch'))after.push(...rest.map(slot=>({id:unique('rest-'+a.id),place:a.place,day:a.day,duration:slot.minutes,visit_kind:'rest',planned_rest:true})));
    else if(rest.length)a.meal_breaks=rest;
    return [a,...after];
  });
  next.version++;
  delete next.accepted_timetables;
  return next;
}

export function fillPendingMeal(trip,activityId,placeId){
 const row=trip.activities.find(a=>a.id===activityId),ref=trip.place_refs[placeId];
 if(!row?.pending_place||row.locked||row.done||row.planned_start!=null||ref?.provider!=='amap'||!ref.providerId||ref.planning_kind!=='meal')throw Error('餐段或餐馆已变化，请重新选择。');
 row.place=placeId;
 delete row.pending_place;
 // Only the timetable for the changed day loses its matching route inputs.
 if(trip.accepted_timetables){delete trip.accepted_timetables[row.day];if(!Object.keys(trip.accepted_timetables).length)delete trip.accepted_timetables;}
 return row;
}
