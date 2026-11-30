export const mealNames = {lunch:'午餐', dinner:'晚餐'};

export function validMealTimes(activity) {
  const clock = n => Number.isInteger(n) && n >= 0 && n < 1440;
  if (activity.earliest_start !== undefined && (!clock(activity.earliest_start) || activity.visit_kind !== 'meal')) return false;
  const budget = n => n === undefined || Number.isFinite(n) && n > 0;
  if (activity.meal_period !== undefined && (activity.visit_kind !== 'meal' || !Object.hasOwn(mealNames,activity.meal_period))) return false;
  if (!budget(activity.meal_budget_per_person)) return false;
  const slots = activity.meal_breaks;
  if (slots === undefined) return true;
  return Array.isArray(slots) && slots.length <= 2 && slots.every(slot => slot && Object.hasOwn(mealNames,slot.meal)
    && Number.isInteger(slot.minutes) && slot.minutes >= 15 && slot.minutes < 1440 && clock(slot.earliest) && budget(slot.budget_per_person))
    && new Set(slots.map(s => s.meal)).size === slots.length;
}

// A reserved meal uses time at the preceding stop. Only a selected venue adds a route leg.
export function visitTiming(activity, arrival) {
  const start = activity.done ? activity.start : activity.locked ? activity.fixed : activity.planned_start ??
    (arrival == null ? null : Math.max(arrival, activity.earliest_start ?? 0));
  const end = start == null || activity.visit_kind === 'meal' && activity.duration === 0 ? null : start + activity.duration;
  let departure = end;
  const breaks = (activity.meal_breaks || []).map(slot => {
    const from = departure == null ? null : Math.max(departure,slot.earliest);
    departure = from == null ? null : from + slot.minutes;
    return {...slot,start:from,end:departure};
  });
  return {start,end,breaks,departure};
}

export function mealBreakLabel(slot, time) {
  return mealNames[slot.meal]+'空档 · '+(slot.start == null ? '时间待定' : time(slot.start)+'–'+time(slot.end))+' · '+slot.minutes+' 分钟'+(slot.budget_per_person?' · 每人 ≤ ¥'+slot.budget_per_person:'');
}
