// Fixed Amap upstream. Credentials, raw replies and provider URLs never reach clients.
const text = (v, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const list = v => Array.isArray(v) ? v : [];
const num = v => (typeof v === 'number' || typeof v === 'string' && v.trim()) && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const duration = p => num(p?.cost?.duration) ?? num(p?.duration);
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const budgets = new Map();
const LIMITED = new Set(['10003', '10004', '10014', '10019', '10020', '10021', '10044']);
const FALLBACK = new Set(['10002', '10012', '10041']);
export function coordinate(value) {
  if (typeof value !== 'string' || !/^-?\d+(?:\.\d{1,6})?,-?\d+(?:\.\d{1,6})?$/.test(value)) return null;
  const [lng, lat] = value.split(',').map(Number);
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null;
}
function polyline(value) {
  const raw = typeof value === 'string' ? value : value?.polyline;
  return typeof raw === 'string' ? raw.split(';').slice(0, 20000).map(coordinate).filter(Boolean) : [];
}
function walkingSteps(walk) {
  return list(walk?.steps).slice(0, 250).map(s => ({
    mode: 'walking', instruction: text(s.instruction) || null, road: text(s.road_name || s.road) || null,
    direction: text(s.orientation) || null, distance_m: num(s.step_distance) ?? num(s.distance),
    duration_seconds: duration(s), polyline: polyline(s.polyline),
  }));
}
function transitSteps(path) {
  const steps = [];
  for (const s of list(path.segments).slice(0, 60)) {
    steps.push(...walkingSteps(s.walking));
    // buslines are alternatives for this segment, not successive rides.
    const b = list(s.bus?.buslines)[0];
    if (b) {
      const name = text(b.name), explicit = text(b.direction);
      // Preserve the provider's literal terminus in its line label, never infer a compass heading.
      const terminus = name.match(/(?:--|→)([^()（）]+)[)）]$/)?.[1];
      steps.push({ mode: 'transit', line: name || null, type: text(b.type) || null,
        direction: explicit || terminus || null, direction_source: explicit ? 'direction' : terminus ? 'line_name' : null,
        boarding_stop: text(b.departure_stop?.name) || null, alighting_stop: text(b.arrival_stop?.name) || null,
        via_stops: list(b.via_stops).map(x => text(x.name)).filter(Boolean), stop_count: num(b.via_num),
        entrance: text(s.entrance?.name || b.entrance?.name) || null,
        exit: text(s.exit?.name || b.exit?.name) || null,
        duration_seconds: duration(b), distance_m: num(b.distance), polyline: polyline(b.polyline),
      });
    }
    if (s.railway?.name || s.taxi?.distance) steps.push({ mode: 'unsupported', instruction: '此方案含尚未适配的火车或出租车路段', polyline: [] });
  }
  return steps;
}
export function normalizeRoutes(raw, query, api, now = new Date()) {
  const walking = query.mode === 'walking', fetched = now.toISOString();
  const source = { provider: '高德地图', api, fetched_at: fetched, expires_at: new Date(+now + 300000).toISOString(),
    attribution: '高德地图', url: 'https://lbs.amap.com/api/webservice/guide/api/newroute', storage_policy: 'session_only_5_minutes' };
  const paths = list(walking ? raw.route?.paths : raw.route?.transits).slice(0, 3);
  const alternatives = paths.map((p, i) => {
    const steps = walking ? walkingSteps(p) : transitSteps(p);
    const seconds = duration(p), unsupported = steps.some(s => s.mode === 'unsupported');
    const rides = steps.filter(s => s.mode === 'transit');
    const fee = walking ? null : num(p.cost?.transit_fee) ?? num(p.cost);
    const result = { id: `${api}-${i}`, mode: query.mode, duration_seconds: unsupported ? null : seconds,
      minutes: unsupported || seconds === null ? null : Math.ceil(seconds / 60), distance_m: num(p.distance),
      walking_m: walking ? num(p.distance) : num(p.walking_distance),
      fare: fee === null ? null : { amount: fee, currency: 'CNY', scope: 'per_person', kind: 'estimate' },
      transfers: walking ? 0 : rides.length ? rides.length - 1 : null, steps,
      polylines: steps.filter(s => s.polyline?.length > 1).map(s => ({ mode: s.mode, points: s.polyline })),
      source, unsupported_segments: unsupported, missing_fields: [],
    };
    if (seconds === null) result.missing_fields.push('duration');
    if (result.walking_m === null) result.missing_fields.push('walking_distance');
    if (!walking && fee === null) result.missing_fields.push('fare');
    if (rides.some(s => !s.exit)) result.missing_fields.push('exit');
    if (rides.some(s => !s.direction)) result.missing_fields.push('direction');
    if (!result.polylines.length) result.missing_fields.push('polyline');
    return result;
  });
  return { ok: true, status: alternatives.some(a => a.minutes !== null) ? 'ok' : alternatives.length ? 'incomplete' : 'no_route',
    query, alternatives, source, unsupported_time: walking,
    time_support: walking ? 'not_time_dependent' : 'departure_parameters_sent',
    time_note: walking ? '步行耗时估算不随出发时刻变化。' : '已按计划日期和时间查询；预计耗时包含候车，非实时到站或班次保证。',
  };
}
const fail = (status, code, message) => Response.json({ ok: false, code, message }, { status, headers });
export async function handleRouteRequest(request, env, providerFetch = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/routes') return null;
  if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', '路线查询只接受 GET 请求');
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return fail(403, 'CROSS_SITE_REQUEST', '请从本应用查询路线');
  const p = url.searchParams;
  const city = text(p.get('city'), 31), mode = p.get('mode'), origin = p.get('origin'), destination = p.get('destination');
  const departure = p.get('departure_at'), cityCode = p.get('city_code');
  if (!city || city.length > 30 || /[\u0000-\u001f<>]/.test(city) || !['walking', 'transit'].includes(mode) || !coordinate(origin) || !coordinate(destination) || p.get('coordinate_system') !== 'GCJ-02' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00\+08:00$/.test(departure || '') || !Number.isFinite(Date.parse(departure)) || new Date(Date.parse(departure.slice(0, 10) + 'T00:00:00Z')).toISOString().slice(0, 10) !== departure.slice(0, 10) || cityCode && !/^\d{3,4}$/.test(cityCode)) return fail(400, 'INVALID_ROUTE_INPUT', '请提供城市、GCJ-02 起终点、步行或公交模式，以及有效的出发日期时间');
  const key = env.AMAP_WEB_SERVICE_KEY?.trim();
  if (!key) return fail(503, 'ROUTES_UNCONFIGURED', '真实路线服务尚未配置');
  const ip = request.headers.get('CF-Connecting-IP') || 'local', now = Date.now(), b = budgets.get(ip);
  if (!b || now - b.start >= 60000) {
    if (budgets.size >= 2000) budgets.delete(budgets.keys().next().value);
    budgets.set(ip, { start: now, count: 1 });
  } else if (++b.count > 40) return fail(429, 'PROVIDER_RATE_LIMIT', '路线查询较频繁，请稍后重试');
  const query = { city, city_code: cityCode || null, mode, origin, destination, coordinate_system: 'GCJ-02', departure_at: departure };
  const versions = mode === 'transit' && !cityCode ? ['v3'] : ['v5', 'v3'];
  let fallback = null;
  try {
    for (const version of versions) {
      const api = `${version}/direction/${mode === 'walking' ? 'walking' : 'transit/integrated'}`;
      const upstream = new URL('https://restapi.amap.com/' + api);
      const params = { key, origin, destination, output: 'json' };
      if (version === 'v5') Object.assign(params, { show_fields: 'cost,polyline' });
      if (mode === 'transit') {
        const date = departure.slice(0, 10), time = departure.slice(11, 16);
        Object.assign(params, version === 'v5' ? { city1: cityCode, city2: cityCode, AlternativeRoute: '3', date, time: time.replace(':', '-') } : { city, cityd: city, extensions: 'all', date, time });
      }
      for (const [name, value] of Object.entries(params)) upstream.searchParams.set(name, value);
      const response = await providerFetch(upstream.toString(), { signal: AbortSignal.timeout(12000), redirect: 'manual' });
      if (!response.ok) return fail(502, 'PROVIDER_UNAVAILABLE', '高德路线服务暂时不可用，原计划仍保留');
      const raw = await response.json();
      if (String(raw.status) !== '1') {
        const code = String(raw.infocode);
        if (version === 'v5' && FALLBACK.has(code)) { fallback = 'v5_permission_unavailable'; continue; }
        if (LIMITED.has(code)) return fail(429, 'PROVIDER_RATE_LIMIT', '高德路线配额或频率受限，请稍后重试');
        return fail(502, 'PROVIDER_REJECTED', '高德未接受这组路线或出发时间，请核对权限与输入');
      }
      const result = normalizeRoutes(raw, query, api);
      result.fallback_reason = fallback || (mode === 'transit' && !cityCode ? 'city_code_missing_using_v3' : null);
      return Response.json(result, { headers });
    }
    return fail(502, 'PROVIDER_REJECTED', '高德路线权限不可用，请核对 Web 服务配置');
  } catch { return fail(502, 'PROVIDER_UNAVAILABLE', '路线查询失败或超时；未知交通不会按 0 分钟计算'); }
}
export async function get_routes(input, env, providerFetch = fetch) {
  const url = new URL('https://localhost/api/routes');
  for (const [k, v] of Object.entries(input)) if (v !== null && v !== undefined) url.searchParams.set(k, v);
  const response = await handleRouteRequest(new Request(url), env, providerFetch);
  return { http_status: response.status, ...await response.json() };
}
