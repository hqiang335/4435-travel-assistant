export const arrangementTypes = Object.freeze({
    hotel: { label: '已订酒店', timeLabel: '计划到店时间', deadlineLabel: '最晚到店' },
    station_arrival: { label: '到达车站', timeLabel: '车票到站时间' },
    station_departure: { label: '返程车站', timeLabel: '发车时间', deadlineLabel: '最晚到站' },
    reservation: { label: '已预约景点', timeLabel: '预约开始时间', deadlineLabel: '最晚入场' },
});

const clock = value => Number.isInteger(value) && value >= 0 && value < 1440;
const validReason = reason => typeof reason === 'string' && reason.trim().length > 0 && reason.length <= 160 && !/[\u0000-\u001f]/.test(reason);
export const minimumStay = activity => activity.arrangement?.kind === 'station_departure' ? 1 : 15;
export const stationCutoff = ({ event_time, buffer_minutes, latest_arrival }) =>
    Math.min(event_time - buffer_minutes, latest_arrival ?? event_time);

export function makeArrangement(kind, eventTime, latestArrival, buffer, reason) {
    if (!Object.hasOwn(arrangementTypes, kind) || !clock(eventTime)) throw Error('请填写有效的安排时间。');
    if (latestArrival !== undefined && !clock(latestArrival)) throw Error('请填写有效的最晚到达时间。');
    if (!validReason(reason)) throw Error('请填写锁定原因（最多 160 字）。');
    const arrangement = { kind, event_time: eventTime };
    if (latestArrival !== undefined && arrangementTypes[kind].deadlineLabel) arrangement.latest_arrival = latestArrival;
    if (kind === 'station_departure') {
        if (!Number.isInteger(buffer) || buffer < 1 || eventTime - buffer < 0)
            throw Error('返程缓冲至少 1 分钟，最晚到站时间须在发车当天。');
        arrangement.buffer_minutes = buffer;
        const fixed = stationCutoff(arrangement);
        return { arrangement, locked: true, fixed, duration: eventTime - fixed, reason };
    }
    return { arrangement, locked: true, fixed: eventTime, reason };
}

export function validArrangement(activity) {
    const item = activity.arrangement;
    if (item === undefined) return true;
    if (!item || !Object.hasOwn(arrangementTypes, item.kind) || !clock(item.event_time) || !validReason(activity.reason))
        return false;
    if (item.latest_arrival !== undefined && (!arrangementTypes[item.kind].deadlineLabel || !clock(item.latest_arrival))) return false;
    if (item.kind === 'station_departure') {
        if (!Number.isInteger(item.buffer_minutes) || item.buffer_minutes < 1 || item.event_time - item.buffer_minutes < 0) return false;
        const fixed = stationCutoff(item);
        return !activity.locked || (activity.fixed === fixed && activity.duration === item.event_time - fixed);
    }
    return item.buffer_minutes === undefined && (!activity.locked || activity.fixed === item.event_time);
}

export function arrivalLimit(activity) {
    const item = activity.arrangement;
    if (item?.kind === 'station_departure') return stationCutoff(item);
    if (item) return item.latest_arrival ?? item.event_time;
    return activity.locked ? activity.fixed : null;
}
