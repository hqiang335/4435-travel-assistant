import {schedule,time} from '../public/demo/core.js';
import {visitTiming} from '../public/demo/meal-breaks.js';

// The UI's cached route estimates are not present in a manually edited Trip.
// Keep this display snapshot for read-only context; planners still recompute routes.
export function readingTimetable(trip,displayed=[]) {
  const snapshots=new Map(displayed.map(r=>[r.activity_id,r]));
  return trip.days.flatMap(day=>{
    let previous=null;
    return schedule(trip,day.day).map(row=>{
      const candidate=snapshots.get(row.id),timing=candidate&&visitTiming(row,candidate.start);
      const valid=candidate?.day===day.day&&Number.isInteger(candidate.start)&&candidate.start>=0&&candidate.start<1440&&
        timing.start===candidate.start&&timing.end===candidate.end&&timing.departure===candidate.departure&&
        (previous==null||candidate.start>=previous||row.locked||row.planned_start!=null)&&
        (row.locked||row.planned_start!=null||candidate.start>=day.start);
      const selected=valid?candidate:row;
      previous=selected.departure;
      return {activity_id:row.id,day:row.day,name:trip.place_refs[row.place]?.name,minutes:row.duration,
        start:Number.isFinite(selected.start)?selected.start:null,end:Number.isFinite(selected.end)?selected.end:null,
        time_labels:{start:time(selected.start),end:time(selected.end),departure:time(selected.departure),
          status:valid?'displayed_estimate':row.uncertain?'unknown':'saved_schedule'}};
    });
  });
}
