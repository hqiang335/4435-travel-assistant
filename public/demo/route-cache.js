import { livePlace } from './places-client.js';

// Ephemeral provider results. Only user transport preferences are persisted in the trip.
const cache = new Map(), inflight = new Map();
export function routeQuery(state, from, to, departure) {
  const origin = livePlace(from.place), destination = livePlace(to.place), date = state.days.find(d => d.day === to.day)?.date;
  const mode = to.travel_mode || 'auto', timed = ['transit', 'subway'].includes(mode);
  const knownTime = Number.isInteger(departure) && departure >= 0 && departure < 1440;
  if (!date || !origin?.location || !destination?.location || timed && !knownTime) return null;
  const point = p => [p.longitude, p.latitude].map(n => Number(n).toFixed(6)).join(',');
  return { city: state.city, city_code: origin.city_code || '', origin: point(origin.location), destination: point(destination.location),
    coordinate_system: 'GCJ-02', mode,
    departure_at: knownTime ? `${date}T${String(Math.floor(departure / 60)).padStart(2, '0')}:${String(departure % 60).padStart(2, '0')}:00+08:00` : '' };
}
export function routeKey(q) {
  return [q.city, q.city_code, q.origin, q.destination, q.coordinate_system, q.mode, ['transit', 'subway', 'auto'].includes(q.mode) ? q.departure_at : 'any-time'].join('|');
}
export function cachedRoute(q) {
  if (!q) return null;
  const entry = cache.get(routeKey(q));
  return entry && entry.until > Date.now() ? entry.result : null;
}
export function rememberRoute(q, result) {
  if (cache.size >= 500) cache.delete(cache.keys().next().value);
  const expires = Date.parse(result.source?.expires_at);
  cache.set(routeKey(q), { result, until: result.ok ? Math.min(Date.now() + 300000, Number.isFinite(expires) ? expires : Date.now() + 300000) : Date.now() + 30000 });
  return result;
}
export function clearRouteCache() { cache.clear(); }
export async function fetchRoute(q, providerFetch = fetch) {
  const existing = cachedRoute(q);
  if (existing) return existing;
  const key = routeKey(q);
  if (inflight.has(key)) return inflight.get(key);
  const promise = Promise.resolve().then(async () => {
    try {
      if (q.mode === 'auto') return rememberRoute(q, await automaticRoute(q, providerFetch));
      const response = await providerFetch('/api/routes?' + new URLSearchParams(q), { cache: 'no-store', signal: AbortSignal.timeout(28000) });
      const result = await response.json();
      if (!response.ok || !result.ok) return rememberRoute(q, { ok: false, code: result.code, message: result.message || '路线暂时不可用' });
      return rememberRoute(q, result);
    } catch { return rememberRoute(q, { ok: false, code: 'NETWORK_UNAVAILABLE', message: '交通查询失败，请重试；已保存的安排仍保留' }); }
    finally { inflight.delete(key); }
  });
  inflight.set(key, promise);
  return promise;
}
async function automaticRoute(q, providerFetch) {
  const usable = r => r?.ok && r.alternatives?.some(p => p.minutes !== null);
  const choose = (r, mode, reason) => ({ ...r, selected_mode: mode, selection_reason: reason });
  const walk = await fetchRoute({ ...q, mode: 'walking' }, providerFetch);
  if (usable(walk) && walk.alternatives.find(p => p.minutes !== null).minutes <= 20) return choose(walk, 'walking', '短途步行');
  // Do not multiply requests after a quota, configuration or network failure.
  if (!walk.ok) return walk;
  if (q.departure_at) {
    const subway = await fetchRoute({ ...q, mode: 'subway' }, providerFetch);
    if (usable(subway)) return choose(subway, 'subway', '优先地铁');
    if (!subway.ok && ['PROVIDER_RATE_LIMIT', 'NETWORK_UNAVAILABLE', 'ROUTES_UNCONFIGURED'].includes(subway.code)) return subway;
  }
  const car = await fetchRoute({ ...q, mode: 'driving' }, providerFetch);
  if (usable(car)) return choose(car, 'driving', q.departure_at ? '未找到地铁，改用行车估时' : '前段时间未定，先查看行车估时');
  if (usable(walk)) return choose(walk, 'walking', '其他方式不可用，保留步行估时');
  return !car.ok ? car : { ...walk, selection_reason: '暂无可用路线，请切换方式或去高德查看' };
}
