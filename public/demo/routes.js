import { matrix } from './fixtures.js';
import { routeQuery, cachedRoute } from './route-cache.js';
export function route(a, b, state, departure) {
  const fixture = !state || state.route_source === 'fixture';
  if (fixture) {
    const minutes = matrix[`${a.place}:${b.place}`] ?? null;
    return { minutes, mode: minutes === null ? '未知' : minutes > 20 ? '公共交通' : '步行', fare: null, steps: null, source: '自建合成 fixture · 2026-10-30' };
  }
  const query = routeQuery(state, a, b, departure), result = cachedRoute(query);
  const alternatives = result?.ok ? result.alternatives : [];
  const wanted = b.route_choice || 0;
  const chosen = alternatives[wanted] || alternatives.find(p => p.minutes !== null);
  return { ...(chosen || {}), minutes: chosen?.minutes ?? null, mode: query?.mode === 'walking' ? '步行' : '公共交通', query,
    alternatives, choice: chosen ? alternatives.indexOf(chosen) : 0, departure,
    status: !query ? 'missing_input' : !result ? 'pending' : !result.ok ? 'error' : result.status,
    message: !query ? '地点位置或上一站结束时间待核验' : result?.message || (result?.status === 'no_route' ? '高德未返回此时刻可用的路线' : null),
    time_note: result?.time_note, unsupported_time: result?.unsupported_time,
    source: chosen?.source || result?.source || null };
}
