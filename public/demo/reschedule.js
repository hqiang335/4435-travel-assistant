import {clone,isTrip,validDate} from './trip.js';
export function rescheduleTrip(trip,start){
  if(!isTrip(trip)||!validDate(start))throw Error('请选择有效的出发日期');
  const next=clone(trip),first=Date.parse(start+'T00:00:00Z');
  next.days=next.days.map((d,i)=>({...d,date:new Date(first+i*86400000).toISOString().slice(0,10)}));
  // Only actual ledger dates need retaining; no arbitrary historical allowance.
  const dates=[...new Set((trip.expenses||[]).map(e=>e.date))];if(dates.length)next.expense_dates=dates;
  if(!isTrip(next))throw Error('改期后的行程字段无效');return next;
}
