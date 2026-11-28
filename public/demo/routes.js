import { matrix } from './fixtures.js';
import { routeQuery, cachedRoute, travelMode } from './route-cache.js';
import { livePlace, placeFailure } from './places-client.js';
export function route(a, b, state, departure) {
  const fixture = !state || state.route_source === 'fixture';
  if (fromSample(a, state) || fromSample(b, state)) {
    return { minutes: null, mode: '未知', fare: null, status: 'sample', message: '该路段含示例地点，未查询真实交通。' };
  }
  if (fixture) {
    const minutes = matrix[`${a.place}:${b.place}`] ?? null;
    return { minutes, mode: minutes === null ? '未知' : minutes > 20 ? '公共交通' : '步行', fare: null, steps: null, source: '自建合成 fixture · 2026-10-30' };
  }
  const query = routeQuery(state, a, b, departure), result = cachedRoute(query);
  const alternatives = result?.ok ? result.alternatives : [];
  const wanted = b.route_choice || 0;
  const chosen = alternatives[wanted]?.minutes != null ? alternatives[wanted] : alternatives.find(p => p.minutes !== null);
  const mode = query?.mode || travelMode(b.travel_mode);
  const names = { walking: '步行', cycling: '骑行', transit: '公交／地铁', subway: '地铁', driving: '打车／驾车' };
  const positionsMissing = !livePlace(a.place)?.location || !livePlace(b.place)?.location;
  return { ...(chosen || {}), minutes: chosen?.minutes ?? null, mode: names[mode], resolved_mode: mode, query, from_place: a.place, to_place: b.place,
    fare: mode === 'cycling' && Number.isFinite(b.bike_fare) ? { amount: b.bike_fare, currency: 'CNY', scope: 'per_person', kind: 'user_estimate' } : chosen?.fare ?? null,
    alternatives, choice: chosen ? alternatives.indexOf(chosen) : 0, departure,
    status: !query ? 'missing_input' : !result ? 'pending' : !result.ok ? 'error' : result.status,
    message: !query ? (departure === null && !positionsMissing ? '前段时间未定，暂时无法查询公交；可以手动选择步行或打车。' : placeFailure(a.place) || placeFailure(b.place) || '地点位置还未加载，请重试') : result?.message || (result?.status === 'no_route' ? '高德暂未返回该方式的路线，可以切换方式或去高德查看。' : result?.status === 'incomplete' ? '路线缺少耗时，暂时无法估算到达时间' : null),
    stale:!!result?.stale, refresh_failed:!!result?.refresh_failed, updated_at:result?.updated_at,
    refresh_message:result?.refresh_message,
    selection_reason: result?.selection_reason,
    time_note: result?.time_note, unsupported_time: result?.unsupported_time,
    source: chosen?.source || result?.source || null };
}
function fromSample(activity, state) {
  const ref = state?.place_refs?.[activity.place];
  return ref?.provider === 'fixture' && ref.id.startsWith('sample-');
}
