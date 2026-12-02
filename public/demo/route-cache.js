import { livePlace } from './places-client.js';
import { legPreference } from './leg-transport.js';

// Ephemeral provider results. Only user transport preferences are persisted in the trip.
const cache = new Map(), inflight = new Map();
export function routeQuery(state, from, to, departure) {
  const origin = livePlace(from.place), destination = livePlace(to.place), date = state.days.find(d => d.day === to.day)?.date;
  const {mode} = legPreference(from,to,origin,destination), timed = ['transit', 'subway'].includes(mode);
  const knownTime = Number.isInteger(departure) && departure >= 0 && departure < 1440;
  if (!date || !origin?.location || !destination?.location || timed && !knownTime) return null;
  const point = p => [p.longitude, p.latitude].map(n => Number(n).toFixed(6)).join(',');
  return { city: state.city, city_code: origin.city_code || '', origin: point(origin.location), destination: point(destination.location),
    coordinate_system: 'GCJ-02', mode, ...(to.route_from && to.route_from === from.id && {priority:'time'}),
    departure_at: knownTime ? `${date}T${String(Math.floor(departure / 60)).padStart(2, '0')}:${String(departure % 60).padStart(2, '0')}:00+08:00` : '' };
}
export function routeKey(q) {
  return [q.city, q.city_code, q.origin, q.destination, q.coordinate_system, q.mode, q.priority || '', ['transit', 'subway', 'auto', 'fastest'].includes(q.mode) ? q.departure_at : 'any-time'].join('|');
}
export function cachedRoute(q, {fresh = false} = {}) {
  if (!q) return null;
  const entry = cache.get(routeKey(q));
  if(!entry)return null;
  if(entry.until>Date.now())return entry.error&&entry.good?{...entry.good,stale:true,refresh_failed:true,refresh_message:entry.error.message,updated_at:entry.updated}:entry.result;
  return !fresh&&entry.good?{...entry.good,stale:true,updated_at:entry.updated}:null;
}
export function rememberRoute(q, result) {
  if (cache.size >= 500 && !cache.has(routeKey(q))) cache.delete(cache.keys().next().value);
  const expires = Date.parse(result.source?.expires_at);
  const previous=cache.get(routeKey(q));
  if(result.ok&&previous?.good&&!result.alternatives?.some(r=>Number.isFinite(r.minutes)))result={ok:false,message:result.message||'本次未取得可用路线，保留上次成功结果'};
  cache.set(routeKey(q), { result, good:result.ok&&(!Number.isFinite(expires)||expires>Date.now())?result:previous?.good, error:result.ok?null:result, updated:result.ok?Date.now():previous?.updated, until: result.ok ? Math.min(Date.now() + 300000, Number.isFinite(expires) ? expires : Date.now() + 300000) : Date.now() + 30000 });
  return result;
}
export function clearRouteCache() { cache.clear(); }
export function expireRouteCache(){for(const e of cache.values()){e.until=0;e.error=null;}}
export async function fetchRoute(q, providerFetch = fetch) {
  const existing = cachedRoute(q,{fresh:true});
  if (existing) return existing;
  const key = routeKey(q);
  if (inflight.has(key)) return inflight.get(key);
  const promise = Promise.resolve().then(async () => {
    try {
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
