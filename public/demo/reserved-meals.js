import {clone} from './trip.js';
import {hasActivityPayment} from './trip-groups.js';
import {mealNames} from './meal-breaks.js';

export function updateReservedMeal(trip,hostId,meal,{afterId=hostId,minutes,earliest,remove=false}={}){
  if(!Object.hasOwn(mealNames,meal))throw Error('请选择午餐或晚餐空档。');
  const host=trip.activities.find(a=>a.id===hostId),slot=host?.meal_breaks?.find(b=>b.meal===meal);
  if(!slot)throw Error('这个用餐空档已改变，请重新打开。');
  const protectedRow=a=>a.done||a.locked||a.planned_start!=null||hasActivityPayment(a,trip);
  if(protectedRow(host))throw Error('这段用餐所在的安排已固定，请先处理固定条件。');
  const next=clone(trip),old=next.activities.find(a=>a.id===hostId);
  old.meal_breaks=old.meal_breaks.filter(b=>b.meal!==meal);
  if(!old.meal_breaks.length)delete old.meal_breaks;
  if(!remove){
    const target=next.activities.find(a=>a.id===afterId&&a.day===host.day&&a.visit_kind!=='meal'&&a.visit_kind!=='stay');
    if(!target)throw Error('请在同一天选择用餐前的一站。');
    if(protectedRow(target))throw Error('所选位置已有固定安排，请选择其他相邻位置。');
    if(!Number.isInteger(minutes)||minutes<15||minutes>1439||!Number.isInteger(earliest)||earliest<0||earliest>1439)
      throw Error('请填写有效的最早时间和至少 15 分钟的用餐时长。');
    target.meal_breaks=[...(target.meal_breaks||[]),{...slot,minutes,earliest}].sort((a,b)=>a.earliest-b.earliest);
  }
  const meals=next.activities.filter(a=>a.day===host.day).flatMap(a=>[a.meal_period,...(a.meal_breaks||[]).map(b=>b.meal)].filter(m=>Object.hasOwn(mealNames,m)));
  if(new Set(meals).size!==meals.length)throw Error('当天已经有同一餐的安排。');
  if(meals.includes('lunch')&&meals.indexOf('dinner')>=0&&meals.indexOf('dinner')<meals.indexOf('lunch'))throw Error('晚餐不能排在午餐之前。');
  return next;
}
