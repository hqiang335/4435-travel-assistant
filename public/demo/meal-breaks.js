export const mealNames = {lunch:'午餐', dinner:'晚餐'};

export const breakNames = {...mealNames, rest:'景区内休息'};
export function breakTitle(slot) {
  return slot.meal === 'rest' ? '景区内休息' + (slot.venue ? ' · '+slot.venue : '') : mealNames[slot.meal]+'空档';
}

export function validMealTimes(activity) {
  const clock = n => Number.isInteger(n) && n >= 0 && n < 1440;
  if (activity.earliest_start !== undefined && (!clock(activity.earliest_start) || activity.visit_kind !== 'meal')) return false;
  const budget = n => n === undefined || Number.isFinite(n) && n > 0;
  if (activity.meal_period !== undefined && (activity.visit_kind !== 'meal' || !Object.hasOwn(mealNames,activity.meal_period))) return false;
  if (!budget(activity.meal_budget_per_person)) return false;
  const slots = activity.meal_breaks;
  if (slots === undefined) return true;
  return Array.isArray(slots) && slots.length <= 3 && slots.every(slot => slot && Object.hasOwn(breakNames,slot.meal)
    && (slot.venue === undefined || slot.meal === 'rest' && typeof slot.venue === 'string' && slot.venue.length > 0 && slot.venue.length <= 120)
    && (slot.venue_id === undefined || slot.venue && /^[a-z0-9]{5,32}$/i.test(slot.venue_id))
    && (slot.meal !== 'rest' || slot.budget_per_person === undefined)
    && Number.isInteger(slot.minutes) && slot.minutes >= 15 && slot.minutes < 1440 && clock(slot.earliest) && budget(slot.budget_per_person))
    && new Set(slots.map(s => s.meal)).size === slots.length;
}

// A reserved meal uses time at the preceding stop. Only a selected venue adds a route leg.
export function visitTiming(activity, arrival) {
  const start = activity.done ? activity.start : activity.locked ? activity.fixed : activity.planned_start ??
    (arrival == null ? null : Math.max(arrival, activity.earliest_start ?? 0));
  let end = start == null || activity.visit_kind === 'meal' && activity.duration === 0 ? null : start + activity.duration;
  const slots=activity.meal_breaks || [];
  const rest=slots.find(slot=>slot.meal==='rest');
  const breaks=[];
  // Split a visit around its on-site rest; lunch and dinner follow the visit.
  // A reserved lunch at this same stop precedes an afternoon rest.
  const lunchHere=slots.some(slot=>slot.meal==='lunch');
  if(rest&&!lunchHere){
    const from=end==null?null:Math.max(start+Math.floor(activity.duration/2),rest.earliest);
    breaks.push({...rest,start:from,end:from==null?null:from+rest.minutes});
    if(end!=null)end=Math.max(end,from)+rest.minutes;
  }
  let departure = end;
  const following=rest&&lunchHere
    ? [slots.find(slot=>slot.meal==='lunch'),rest,...slots.filter(slot=>slot.meal==='dinner')]
    : slots.filter(slot=>slot!==rest);
  for(const slot of following){
    const from = departure == null ? null : Math.max(departure,slot.earliest);
    departure = from == null ? null : from + slot.minutes;
    breaks.push({...slot,start:from,end:departure});
  }
  return {start,end,breaks,departure};
}

export function mealBreakLabel(slot, time) {
  return breakTitle(slot)+' · '+(slot.start == null ? '时间待定' : time(slot.start)+'–'+time(slot.end))+' · '+slot.minutes+' 分钟'+(slot.budget_per_person?' · 每人 ≤ ¥'+slot.budget_per_person:'');
}
