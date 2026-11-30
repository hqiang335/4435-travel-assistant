import { arrivalLimit, stationCutoff } from './arrangements.js';

// Shared by manual scheduling and the server's AI route evaluation.
export function activityClock(a, previousEnd, travelMinutes = 0) {
    const arrival = previousEnd == null ? null : previousEnd + travelMinutes;
    const item = a.arrangement;
    const nominal = item?.kind === 'station_departure' ? stationCutoff(item) : item?.event_time;
    const start = a.done ? a.start : item ?
        item.kind === 'station_arrival' || item.kind === 'station_departure' ? nominal :
            arrival === null ? nominal : Math.max(nominal, arrival) :
        a.locked ? a.fixed : a.planned_start ?? arrival;
    const limit = a.done ? a.start : arrivalLimit(a) ?? a.planned_start ?? null;
    return { arrival, start, end: start == null ? null : start + a.duration,
        arrival_limit: limit, conflict: limit !== null && arrival !== null && arrival > limit };
}
