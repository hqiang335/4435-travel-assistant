import { newId } from './id.js';
import { places } from './fixtures.js';
import { route } from './routes.js';
export { route };
import { clone, initial, isTrip, dayNumbers } from './trip.js';
import { livePlace } from './places-client.js';
import { arrivalLimit, arrangementTypes, minimumStay } from './arrangements.js';
export { places, clone, initial, isTrip, dayNumbers };
export { createTrip, migrateTrip, placeReference } from './trip.js';
export function place(id, state) {
    const ref = state?.place_refs?.[id] || places.find(p => p.id === id);
    if (!ref)
        return null;
    const live = livePlace(id);
    return { ...ref, area: ref.area || ref.city, ...(live ? {
        name: live.name, area: live.address || live.city, address: live.address, district: live.district,
        category: live.category, location: live.location, rating: live.rating, photos: live.photos,
        opening_hours: live.opening_hours, source: live.source,
    } : {}) };
}
export const time = n => n === null || n === undefined ? '待核验' : `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
export function updateDayWindows(state, windows) {
    if (!Array.isArray(windows) || windows.length !== state.days.length) throw Error('请逐日填写有效的时段');
    const next = clone(state);
    next.days = state.days.map((d, i) => ({ ...d, start: windows[i]?.start, end: windows[i]?.end }));
    if (!isTrip(next)) throw Error('时段无效：可留空，填写的结束时间须晚于开始时间');
    for (const [i, d] of state.days.entries()) {
        if (d.start === null || next.days[i].start !== null) continue;
        const first = schedule(state, d.day)[0];
        if (first && !first.done && !first.locked && !first.arrangement && first.planned_start === undefined && first.start !== null) {
            // Removing a day boundary should retain the first stop's existing
            // planned time instead of making the whole day's timetable unknown.
            next.activities.find(a => a.id === first.id).planned_start = first.start;
        }
    }
    return next;
}
export function schedule(state, day) {
    let end = state.days.find(d => d.day === day)?.start ?? null, unknown = false, uncertaintyReason = '';
    return state.activities.filter(a => a.day === day).map((a, i, arr) => {
        const leg = i ? route(arr[i - 1], a, state, end) : null;
        if (leg?.minutes === null) {
            if (!unknown) uncertaintyReason = `${place(arr[i - 1].place, state).name} → ${place(a.place, state).name} 的交通未确定`;
            unknown = true;
        }
        const arrival = unknown || end === null ? null : end + (leg?.minutes ?? 0);
        const manual = a.planned_start !== undefined;
        const item = a.arrangement;
        const nominal = item?.kind === 'station_departure' ? a.fixed : item?.event_time;
        const start = a.done ? a.start : item ?
            item.kind === 'station_arrival' || item.kind === 'station_departure' ? nominal :
                arrival === null ? nominal : Math.max(nominal, arrival) :
            a.locked ? a.fixed : manual ? a.planned_start : arrival;
        const limit = a.done ? a.start : arrivalLimit(a) ?? (manual ? a.planned_start : null);
        const conflict = limit !== null && arrival !== null && arrival > limit;
        const uncertain = unknown;
        const reason = uncertain ? uncertaintyReason : '';
        if (a.done || a.locked || manual) {
            unknown = false;
            uncertaintyReason = '';
        }
        end = start === null ? null : start + a.duration;
        return { ...a, start, end, arrival, arrival_limit: limit, conflict, leg, uncertain, uncertainty_reason: reason };
    });
}
export function validate(next, base, protect = true) {
    const errors = [];
    if (!isTrip(next))
        return ['行程字段无效'];
    const ids = new Set();
    for (const a of next.activities) {
        if (!a || typeof a.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(a.id) || ids.has(a.id) || !place(a.place, next) || !dayNumbers(next).includes(a.day) || !Number.isInteger(a.duration) || a.duration < minimumStay(a) || a.duration > 1439 || (a.locked && (!Number.isInteger(a.fixed) || a.fixed < 0 || a.fixed > 1439)) || (a.done && (!Number.isInteger(a.start) || a.start < 0 || a.start > 1439)))
            errors.push('行程字段无效');
        if (a)
            ids.add(a.id);
    }
    if (errors.length)
        return ['行程字段无效'];
    if (protect)
        for (const a of base.activities.filter(a => a.locked || a.done)) {
            const b = next.activities.find(b => b.id === a.id);
            if (!b || JSON.stringify(a) !== JSON.stringify(b))
                errors.push('已完成事项和锁定预约不可修改');
        }
    for (const d of dayNumbers(next)) {
        let pastRemaining = false;
        const rows = schedule(next, d);
        for (const [index, a] of rows.entries()) {
            if (!a.done)
                pastRemaining = true;
            else if (pastRemaining)
                errors.push('不能将待办活动排到已完成事项之前');
            if (a.arrangement?.kind === 'station_arrival' && index !== 0)
                errors.push('到达车站须排在当天第一站。');
            if (a.arrangement?.kind === 'station_departure' && index !== rows.length - 1)
                errors.push('返程车站须排在当天最后一站。');
            if (a.conflict) {
                const deadline = a.arrangement && arrangementTypes[a.arrangement.kind].deadlineLabel;
                const label = deadline && (a.arrangement.kind === 'station_departure' || a.arrangement.latest_arrival !== undefined)
                    ? deadline + '时间' : a.planned_start !== undefined && !a.arrangement && !a.locked ? '你设置的时间' : '固定时间';
                errors.push(`${place(a.place, next).name} 预计 ${time(a.arrival)} 到达，晚于${label} ${time(a.arrival_limit)}（晚 ${a.arrival - a.arrival_limit} 分钟）`);
            }
            const window = next.days.find(w => w.day === d);
            if (window.start !== null && a.start !== null && a.start < window.start)
                errors.push('活动早于当日可用时段');
            if (window.end !== null && a.end !== null && a.end > window.end)
                errors.push('活动超出当日可用时段');
            if (a.end !== null && a.end > 1440)
                errors.push('活动跨越当日，请调整时间');
        }
    }
    return [...new Set(errors)];
}
export function costs(state) {
    const money = n => Math.round(n * 100) / 100;
    const paid = state.paid.reduce((s, c) => s + c.amount / (c.scope === 'group' ? state.party : 1), 0);
    let estimated = 0, transport = 0;
    const missing = [], transportItems = [];
    for (const a of state.activities) {
        const p = place(a.place, state);
        if (p.cost == null) missing.push({ type: 'place', label: p.name, reason:
            a.arrangement?.kind === 'hotel' || p.kind === '酒店' ? '酒店房费未录入；若已支付，请记入实付' :
                ['station_arrival', 'station_departure'].includes(a.arrangement?.kind) ? '城际车票费用未录入' :
                    '门票／消费价格未提供' });
        else estimated += p.cost;
    }
    for (const d of dayNumbers(state)) {
        const rows = schedule(state, d);
        for (let i = 1; i < rows.length; i++) {
            const a = rows[i], from = place(rows[i - 1].place, state), to = place(a.place, state), leg = a.leg;
            const label = `第 ${d} 天 · ${from.name} → ${to.name}`;
            if (leg?.minutes != null && leg.fare?.currency === 'CNY' && Number.isFinite(leg.fare.amount)) {
                const amount = money(leg.fare.amount / (leg.fare.scope === 'group' ? state.party : 1));
                transport += amount;
                transportItems.push({ label, mode: leg.mode, amount, kind: leg.fare.kind });
            } else missing.push({ type: 'transport', label, mode: leg?.mode || '交通待定',
                reason: leg?.resolved_mode === 'cycling' ? '共享单车价格依城市、平台及优惠变化，请扫码核验' :
                    leg?.minutes == null ? '路线或耗时尚未取得' : '路线未返回费用' });
        }
    }
    return { paid: money(paid), estimated: money(estimated), transport: money(transport),
        known: money(paid + estimated + transport), unknown: missing.length, missing, transportItems };
}
export function proposal(state, id, minutes = 45, strategy = 'shorten') { const target = state.activities.find(a => a.id === id); if (!target || target.done || target.locked)
    return { error: '请选择尚未完成且未锁定的活动。' }; if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1439)
    return { error: '额外停留请输入 5–1439 分钟，且须在当天可用时间内。' }; const next = clone(state); next.activities.find(a => a.id === id).duration += minutes; const idx = next.activities.findIndex(a => a.id === id); const rest = next.activities.slice(idx + 1).find(a => a.day === target.day && !a.locked && !a.done && place(a.place, state).kind === '休息'); if (rest) {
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
