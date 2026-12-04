import {dayRouteStops} from './overnight.js';
import {routeModes} from './leg-transport.js';

// A traveler accepts planned transfer allowances. Live directions still carry their own estimates.
export function timetableKey(trip, day, stops=dayRouteStops(trip,day)) {
  const window=trip.days[day-1];
  return JSON.stringify([trip.city,window.date,window.start,window.end,stops.map(a=>[
    a.id,a.place,a.parent_activity_id,a.duration,a.visit_kind,a.done&&a.start,a.locked&&a.fixed,
    a.planned_start,a.earliest_start,a.arrival_buffer,a.travel_mode,a.route_from,a.route_choice,
    a.meal_breaks?.map(b=>[b.meal,b.earliest,b.minutes]),...(a.within_parent?[true]:[])
  ])]);
}

export function withAcceptedTimetable(trip, rows, days) {
  const timetables={...trip.accepted_timetables};
  for(const day of days){
    const stops=dayRouteStops(trip,day);
    const legs=Object.fromEntries(rows.filter(r=>r.day===day&&Number.isInteger(r.leg?.minutes)&&
      r.leg.minutes>=0&&routeModes.includes(r.leg.mode)).map(r=>[r.id,{minutes:r.leg.minutes,mode:r.leg.mode}]));
    if(Object.keys(legs).length)timetables[day]={key:timetableKey(trip,day,stops),legs};
    else delete timetables[day];
  }
  const next={...trip};
  if(Object.keys(timetables).length)next.accepted_timetables=timetables;
  else delete next.accepted_timetables;
  return next;
}

export function acceptedTransfers(trip, day, stops) {
  const plan=trip.accepted_timetables?.[day];
  return plan&&plan.key===timetableKey(trip,day,stops)?plan.legs:null;
}
