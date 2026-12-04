function lastDeparture(rows){
  const last=rows.at(-1);
  return last?.within_parent?rows.find(a=>a.id===last.parent_activity_id):last;
}

// Overnight selections belong to calendar nights. The two route endpoints are
// views of those selections, so changing a hotel never leaves stale activities.
export function dayRouteStops(trip, day) {
  const rows = trip.activities.filter(a => a.day === day);
  const morning = trip.days[day - 2]?.overnight_place;
  const evening = trip.days[day - 1]?.overnight_place;
  function endpoint(place, edge) {
    const ref=trip.place_refs[place];
    const stem='night-'+day+'-'+edge+'-'+(ref.providerId||place).slice(0,48);
    let id=stem, suffix=0;
    while(trip.activities.some(a=>a.id===id))id=stem+'-'+(++suffix);
    return {id, place, day, visit_kind:'stay', duration:0, hotel_boundary:edge};
  }
  if (morning && rows[0]?.place !== morning) rows.unshift(endpoint(morning,'departure'));
  const last=lastDeparture(rows);
  if (evening && last?.place !== evening) {
    const end = endpoint(evening,'arrival');
    const pref = trip.days[day - 1].hotel_transfer;
    if (pref && pref.from === last?.place && pref.to === evening)
      Object.assign(end,{travel_mode:pref.mode,route_choice:pref.choice,...(pref.suggested&&{route_from:last.id})});
    rows.push(end);
  }
  return rows;
}

export function overnightEndpoints(trip, day) {
  // Exclude a booked hotel already entered as the last/first stop by hand.
  const night = trip.days[day - 1]?.overnight_place;
  const anchor = (rows,edge) => {
    const endpoint=edge==='last'?lastDeparture(rows):rows[0];
    if (night && endpoint?.place === night) {
      rows = rows.filter(a=>a.id!==endpoint.id&&(!a.within_parent||a.parent_activity_id!==endpoint.id));
    }
    return edge === 'last' ? lastDeparture(rows) : rows[0];
  };
  return {
    last:anchor(trip.activities.filter(a=>a.day===day),'last'),
    first:anchor(trip.activities.filter(a=>a.day===day+1),'first')
  };
}

export function commitmentErrors(base,next) {
  const errors=[];
  for (const night of base.days.filter(d=>d.overnight_locked)) {
    const target=next.days[night.day-1];
    if (target?.date!==night.date || target.overnight_place!==night.overnight_place)
      errors.push(night.date+' 的住宿已锁定，请先解锁。');
  }
  for (const a of base.activities.filter(row=>row.day_pinned || row.locked || row.done)) {
    const b=next.activities.find(row=>row.id===a.id);
    if (!b || b.day!==a.day || base.days[a.day-1].date!==next.days[b.day-1]?.date) {
      errors.push(base.place_refs[a.place].name+' 已固定在原日期，请先解锁。');
      continue;
    }
    if (a.locked || a.done) {
      const prior=base.activities.filter(r=>r.day===a.day), after=next.activities.filter(r=>r.day===a.day);
      const slot=prior.findIndex(r=>r.id===a.id), nextSlot=after.findIndex(r=>r.id===a.id);
      const crossed=prior.some((r,i)=>{const j=after.findIndex(x=>x.id===r.id);return j>=0&&(i<slot&&j>nextSlot||i>slot&&j<nextSlot);});
      if(a.slot_locked||prior.length===after.length?slot!==nextSlot:crossed)
        errors.push(base.place_refs[a.place].name+' 的站序已固定，请先解锁。');
    }
  }
  return errors;
}

export function nightCandidates(trip,day){
  const d=trip.days[day-1];
  return [...new Set([d?.overnight_place,...(d?.candidates?.stay||[])].filter(Boolean))];
}

export async function compareHotel(trip,day,id,eveningDeparture,lookup){
  const {last,first}=overnightEndpoints(trip,day), next=trip.days[day], morning=next?.start;
  async function leg(from,to,date,when){
    if(!from||!to)return null;
    if(from===to)return {minutes:0,label:'同一地点'};
    if(!Number.isInteger(when)||when<0||when>=1440)return null;
    try{return await lookup(from,to,date,when)||null;}catch{return null;}
  }
  const evening=await leg(last?.place,id,day,eveningDeparture);
  const morningLeg=await leg(id,first?.place,day+1,morning);
  const deadline=first?.locked?first.fixed-(first.arrival_buffer||0):first?.planned_start;
  const lateBy=morningLeg&&Number.isInteger(deadline)?Math.max(0,morning+morningLeg.minutes-deadline):null;
  return {id,evening,morning:morningLeg,lateBy,deadline,
    total:evening&&morningLeg?evening.minutes+morningLeg.minutes:null};
}

export function nightComparisonText(trip,rows){
  if(rows.length<2||rows.some(r=>r.total==null))return '';
  const best=field=>rows.filter(r=>r[field].minutes===Math.min(...rows.map(v=>v[field].minutes)));
  const evening=best('evening'),morning=best('morning');
  const name=r=>trip.place_refs[r.id].name;
  if(evening.length===1&&morning.length===1&&evening[0]===morning[0])return name(evening[0])+'的两段接驳都最短。';
  const parts=[];
  if(evening.length===1)parts.push('想今晚早点到店，选'+name(evening[0]));
  if(morning.length===1&&!morning[0].lateBy)parts.push('想明早少赶路，选'+name(morning[0]));
  return parts.length?parts.join('。')+'。':'';
}
