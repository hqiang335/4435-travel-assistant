import { matrix } from './fixtures.js';
import { routeQuery, cachedRoute } from './route-cache.js';
import { livePlace, placeFailure } from './places-client.js';
export function route(a, b, state, departure) {
  const fixture = !state || state.route_source === 'fixture';
  if (fixture) {
    const minutes = matrix[`${a.place}:${b.place}`] ?? null;
    return { minutes, mode: minutes === null ? '未知' : minutes > 20 ? '公共交通' : '步行', fare: null, steps: null, source: '自建合成 fixture · 2026-10-30' };
  }
  const query = routeQuery(state, a, b, departure), result = cachedRoute(query);
  const alternatives = result?.ok ? result.alternatives : [];
  const wanted = b.route_choice || 0;
  const chosen = alternatives[wanted]?.minutes != null ? alternatives[wanted] : alternatives.find(p => p.minutes !== null);
  const mode = result?.selected_mode || query?.mode || b.travel_mode || 'auto';
  const names = { walking: '步行', transit: '公交／综合', subway: '地铁优先', driving: '打车／驾车', auto: '自动选择' };
  const positionsMissing = !livePlace(a.place)?.location || !livePlace(b.place)?.location;
  return { ...(chosen || {}), minutes: chosen?.minutes ?? null, mode: names[mode], resolved_mode: mode, query, from_place: a.place, to_place: b.place,
    alternatives, choice: chosen ? alternatives.indexOf(chosen) : 0, departure,
    status: !query ? 'missing_input' : !result ? 'pending' : !result.ok ? 'error' : result.status,
    message: !query ? (departure === null && !positionsMissing ? '前一段交通未确定，暂时无法按出发时间查询；可切换自动、步行或打车' : placeFailure(a.place) || placeFailure(b.place) || '地点位置还未加载，请重试') : result?.message || (result?.status === 'no_route' ? (mode === 'subway' ? '未找到含地铁的方案，可切换自动、步行或打车' : '未找到该方式的路线，可切换其他方式或去高德查看') : result?.status === 'incomplete' ? '路线缺少耗时，暂时无法估算到达时间' : null),
    selection_reason: result?.selection_reason,
    time_note: result?.time_note, unsupported_time: result?.unsupported_time,
    source: chosen?.source || result?.source || null };
}
