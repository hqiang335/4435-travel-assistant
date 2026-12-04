import {visitTiming} from './meal-breaks.js';
import {acceptedTransfers} from './accepted-timetable.js';
import { newId } from './id.js';
import { places } from './fixtures.js';
import { route } from './routes.js';
export { route };
import { clone, initial, isTrip, dayNumbers } from './trip.js';
import { livePlace } from './places-client.js';
import {validVisitDuration} from './day-shortlists.js';
import {dayRouteStops,commitmentErrors} from './overnight.js';
import {visitSequence,departureBefore,outsideParkWindow} from './trip-groups.js';
export { places, clone, initial, isTrip, dayNumbers };
export { createTrip, migrateTrip, placeReference } from './trip.js';
export function place(id, state) {
    const ref = state?.place_refs ? state.place_refs[id] : places.find(p => p.id === id);
    if (!ref)
        return null;
    const live = livePlace(id);
    return { ...ref, area: ref.area || ref.city, ...(live ? {
        name: live.name, kind: live.category?.split(';').filter(Boolean).at(-1)||ref.kind, area: live.address || live.city, address: live.address, district: live.district,
        category: live.category, location: live.location, rating: live.rating, photos: live.photos,
        opening_hours: live.opening_hours, source: live.source,
    } : {}) };
}
export const time = n => n === null || n === undefined ? '待核验' : `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export function schedule(state, day, {useAcceptedTimes=true}={}) {
    const dayStart=state.days.find(d => d.day === day)?.start ?? null;
    const stops=dayRouteStops(state,day);
    const transfers=useAcceptedTimes&&stops.length?acceptedTransfers(state,day,stops):null;
    const timings=new Map(),liveTimings=new Map(),earliestTimings=new Map();
    return visitSequence(stops).map(link => {
        const {activity:a,previous,parent}=link;
        const end=departureBefore(link,timings,dayStart);
        const liveEnd=departureBefore(link,liveTimings,dayStart);
        const earliestEnd=departureBefore(link,earliestTimings,dayStart);
        const leg=previous?route(previous,a,state,end):null;
        const planned=transfers?.[a.id];
        if(leg&&planned&&Number.isInteger(planned.minutes)&&planned.minutes>=0&&planned.minutes<1440)leg.planned=planned;
        const minutes=leg?.planned?.minutes??leg?.minutes;
        const missing=minutes===null&&!a.pending_place;
        const plannedArrival=missing||end===null?null:end+(minutes??0);
        const liveArrival=liveEnd===null||leg?.minutes===null?null:liveEnd+(leg?.minutes??0);
        const earliestArrival=earliestEnd===null?null:earliestEnd+(minutes??0);
        const earliest=visitTiming(a,earliestArrival);
        const manual=a.planned_start!==undefined;
        const timing=visitTiming(a,plannedArrival);
        const arrival=a.locked||a.done||manual?liveArrival:plannedArrival;
        const conflict=!!((a.locked||a.done||manual)&&arrival!==null&&arrival>timing.start-(a.arrival_buffer||0));
        const uncertain=missing||arrival===null;
        const inheritedReason=end===null&&previous?timings.get(previous.id)?.reason:'';
        const reason=uncertain?(inheritedReason||(missing?place(previous.place,state).name+' → '+place(a.place,state).name+' 的交通未确定':'')):'';
        const parkConflict=outsideParkWindow(link,timing,timings)||outsideParkWindow(link,earliest,earliestTimings);
        timings.set(a.id,{...timing,reason:timing.departure===null&&a.visit_kind==='meal'&&a.duration===0?'用餐时长待定':reason});
        liveTimings.set(a.id,visitTiming(a,liveArrival));
        earliestTimings.set(a.id,earliest);
        return {...a,...timing,arrival,conflict,leg,uncertain,uncertainty_reason:reason,
            earliest_arrival:earliestArrival,earliest_departure:earliest.departure,...(parkConflict&&{park_conflict:place(parent.place,state).name})};
    });
}
// A traveler may already hold a booking even if the current route would miss it.
function capturedBooking(base,next,id){
    if(!id)return null;
    const prior=base.activities.find(a=>a.id===id), item=next.activities.find(a=>a.id===id);
    if(!prior||prior.done||prior.locked||!item?.locked)return null;
    const restored={...item};
    for(const key of ['locked','slot_locked','fixed','duration','arrival_buffer','planned_start','reason','appointment']){
      if(Object.hasOwn(prior,key))restored[key]=prior[key];else delete restored[key];
    }
    const normalized={...next,activities:next.activities.map(a=>a.id===id?prior:a)};
    return Object.keys(restored).length===Object.keys(prior).length&&Object.entries(prior).every(([k,v])=>restored[k]===v)&&
      JSON.stringify(base)===JSON.stringify(normalized)?item.day:null;
}
function bookedHotelDays(base,next,hotel){
    const days=new Set();
    if(typeof hotel!=='string'||!base.place_refs[hotel])return days;
    if(JSON.stringify({...base,days:next.days})!==JSON.stringify(next)||base.days.length!==next.days.length)return days;
    for(const [i,prior] of base.days.entries()){
        const d=next.days[i];if(JSON.stringify(d)===JSON.stringify(prior))continue;
        if(d.overnight_place!==hotel||!d.overnight_locked||prior.overnight_locked&&prior.overnight_place!==hotel)return new Set();
        const stay=[...new Set([...(prior.candidates?.stay||[]),hotel])];
        const expected={...prior,overnight_place:hotel,candidates:{...prior.candidates,stay},overnight_locked:true};
        if(expected.hotel_transfer?.to!==hotel)delete expected.hotel_transfer;
        // Field insertion order may differ after loading an older trip.
        if(Object.keys(d).length!==Object.keys(expected).length||Object.entries(expected).some(([k,v])=>JSON.stringify(d[k])!==JSON.stringify(v)))return new Set();
        days.add(d.day);days.add(d.day+1);
    }
    return days;
}
export function validate(next, base, protect = true, bookingId) {
    const errors = [];
    if (!isTrip(next))
        return ['行程字段无效'];
    const ids = new Set();
    for (const a of next.activities) {
        if (!a || typeof a.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(a.id) || ids.has(a.id) || !place(a.place, next) || !dayNumbers(next).includes(a.day) || !validVisitDuration(a) || (a.locked && (!Number.isInteger(a.fixed) || a.fixed < 0 || a.fixed > 1439)) || (a.done && (!Number.isInteger(a.start) || a.start < 0 || a.start > 1439)))
            errors.push('行程字段无效');
        if (a)
            ids.add(a.id);
    }
    if (errors.length)
        return ['行程字段无效'];
    errors.push(...commitmentErrors(base,next));
    if (protect)
        for (const a of base.activities.filter(a => a.locked || a.done)) {
            const b = next.activities.find(b => b.id === a.id);
            if (!b || JSON.stringify(a) !== JSON.stringify(b))
                errors.push('已完成事项和锁定预约不可修改');
        }
    const recordedDay=typeof bookingId==='string'?capturedBooking(base,next,bookingId):null;
    const hotelDays=bookedHotelDays(base,next,bookingId?.stay);
    for (const d of dayNumbers(next)) {
        let pastRemaining = false;
        for (const a of next.activities.filter(a => a.day === d)) {
            if (!a.done)
                pastRemaining = true;
            else if (pastRemaining)
                errors.push('不能将待办活动排到已完成事项之前');
        }
        if(d===recordedDay||hotelDays.has(d))continue;
        const window = next.days.find(w => w.day === d);
        // A missing journey time is unknown, but the known stops still take time.
        for (const a of schedule(next, d, {useAcceptedTimes:false})) {
            const earliestArrival = a.earliest_arrival;
            if (a.arrival === null && a.start !== null && earliestArrival != null && earliestArrival > a.start - (a.arrival_buffer || 0))
                errors.push(`${place(a.place, next).name} 前的安排最早也要到 ${time(earliestArrival)}，晚于已设时间 ${time(a.start)}`);
            if(a.park_conflict)errors.push(place(a.place,next).name+' 超出 '+a.park_conflict+' 的游玩时段，或和园内休息冲突');
            if (a.conflict)
                errors.push(`${place(a.place, next).name} 到达 ${time(a.arrival)}，晚于${a.arrival_buffer?'要求到达':a.planned_start !== undefined && !a.locked ? '你设置的' : '固定'}时间 ${time(a.start-(a.arrival_buffer||0))}`);
            if (a.start !== null && window.start != null && a.start < window.start)
                errors.push('活动早于当日可用时段');
            if (a.earliest_departure > (window.end ?? 1440))
                errors.push(window.end === null ? '活动超出当天，请缩短停留或安排到下一天' : '活动超出当日可用时段');
        }
    }
    return [...new Set(errors)];
}
export function costs(state) { const paid = state.paid.reduce((s, c) => s + c.amount / (c.scope === 'group' ? state.party : 1), 0); const transportItems=[],unknownItems=[]; let estimated = 0, transport = 0, unknown = 0; for (const a of state.activities) {
    const p = place(a.place, state);
    if (p.kind === '酒店' || a.visit_kind==='stay')
        continue;
    if (p.cost === null || p.cost === undefined){unknown++;unknownItems.push({id:a.id,place:a.place,day:a.day,name:p.name,reason:a.pending_place?'餐馆待定，餐费未核验':'地点参考费用未提供'});}
    else
        estimated += p.cost;
} for (const d of dayNumbers(state))
    for (const a of schedule(state, d).filter(a => a.leg)) {
        // Walking has no fare, even while its route duration is still loading.
        if (a.leg.resolved_mode === 'walking' || a.leg.mode === '步行') continue;
        const fare=a.leg.fare;
        if (a.leg.minutes != null && fare?.currency === 'CNY' && Number.isFinite(fare.amount)) {
            const amount= fare.amount / (fare.scope === 'group' ? state.party : 1);
            transport += amount;
            const from=place(a.leg.from_place,state), to=place(a.leg.to_place,state);
            transportItems.push({label:'第 '+d+' 天 · '+from.name+' → '+to.name, mode:a.leg.mode, amount});
        }
        else {unknown++;unknownItems.push({id:a.id,place:a.place,day:d,name:(place(a.leg.from_place,state)?.name||'上一站')+' → '+place(a.place,state).name,reason:'交通参考费用未核验'});}
    }
    const money = n => Math.round(n * 100) / 100;
    return { transportItems, unknownItems, paid: money(paid), estimated: money(estimated), transport: money(transport), known: money(paid + estimated + transport), unknown }; }
export function proposal(state, id, minutes = 45, strategy = 'shorten') { const target = state.activities.find(a => a.id === id); if (!target || target.done || target.locked)
    return { error: '请选择尚未完成且未锁定的活动。' }; if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1439)
    return { error: '额外停留请输入 5–1439 分钟，且须在当天可用时间内。' }; const next = clone(state); const extended=next.activities.find(a => a.id === id); extended.duration += minutes; extended.duration_source='manual'; const idx = next.activities.findIndex(a => a.id === id); const rest = next.activities.slice(idx + 1).find(a => a.day === target.day && !a.locked && !a.done && place(a.place, state).kind === '休息'); if (rest) {
    if (strategy === 'remove')
        next.activities = next.activities.filter(a => a.id !== rest.id);
    else
        rest.duration = Math.max(15, rest.duration - minutes);
} const errors = validate(next, state); return { id: newId(), base_version: state.version, next, errors, target: id, minutes, strategy, rest: rest?.id || null, created: Date.now() }; }
export function applyProposal(state, p) { if (p.base_version !== state.version)
    throw new Error('方案已过期：行程已在另一处更新，请重新生成。'); const errors = validate(p.next, state); if (errors.length)
    throw new Error(errors.join('；')); if (p.errors?.length)
    throw new Error(p.errors.join('；')); return { ...clone(p.next), version: state.version + 1 }; }
export function differences(before, after, day) { const old = schedule(before, day), now = schedule(after, day); return old.map(a => { const b = now.find(b => b.id === a.id); return { a, b, kind: !b ? '删去' : a.duration !== b.duration ? '改时长' : a.start !== b.start ? '改时间' : '保留' }; }).concat(now.filter(b => !old.some(a => a.id === b.id)).map(b => ({ a: null, b, kind: '新增' }))); }
