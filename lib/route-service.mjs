import {amapFetch,dailyMapLimits} from './amap-fetch.mjs';
import {fastestIndex,isRailRide,routeModes,transportLabel} from '../public/demo/leg-transport.js';
import {metersBetween} from './place-discovery.mjs';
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
function roadSteps(path, mode) {
  return list(path?.steps).slice(0, 250).map(s => ({
    mode, instruction: text(s.instruction) || null, road: text(s.road_name || s.road) || null,
    direction: text(s.orientation) || null, distance_m: num(s.step_distance) ?? num(s.distance),
    duration_seconds: duration(s), polyline: polyline(s.polyline),
  }));
}
function transitSteps(path) {
  const steps = [];
  for (const s of list(path.segments).slice(0, 60)) {
    steps.push(...roadSteps(s.walking, 'walking'));
    // buslines are alternatives for this segment, not successive rides.
    const b = list(s.bus?.buslines)[0];
    if (b) {
      const name = text(b.name), explicit = text(b.direction);
      // Preserve the provider's literal terminus in its line label, never infer a compass heading.
      const terminus = name.match(/(?:--|→)([^()（）]+)[)）]$/)?.[1];
      steps.push({ mode: 'transit', line: name || null, type: text(b.type) || null,
        direction: explicit || terminus || null, direction_source: explicit ? 'direction' : terminus ? 'line_name' : null,
        boarding_stop: text(b.departure_stop?.name) || null, alighting_stop: text(b.arrival_stop?.name) || null,
        via_stops: list(b.via_stops).map(x => text(x.name)).filter(Boolean),
        stop_count: num(b.via_num) === null ? null : num(b.via_num) + 1,
        entrance: text(b.departure_stop?.entrance?.name || s.entrance?.name || b.entrance?.name) || null,
        exit: text(b.arrival_stop?.exit?.name || s.exit?.name || b.exit?.name) || null,
        duration_seconds: duration(b), distance_m: num(b.distance), polyline: polyline(b.polyline),
      });
    }
    if (s.railway?.name || s.taxi?.distance) steps.push({ mode: 'unsupported', instruction: '此方案含尚未适配的火车或出租车路段', polyline: [] });
  }
  return steps;
}
export function normalizeRoutes(raw, query, api, now = new Date()) {
  const walking = query.mode === 'walking', driving = query.mode === 'driving', cycling = query.mode === 'cycling';
  const transit = query.mode === 'transit' || query.mode === 'subway';
  const fetched = now.toISOString();
  const source = { provider: '高德地图', api, fetched_at: fetched, expires_at: new Date(+now + 300000).toISOString(),
    attribution: '高德地图', url: api.startsWith('v4/') ? 'https://lbs.amap.com/api/webservice/guide/api/direction' : 'https://lbs.amap.com/api/webservice/guide/api/newroute', storage_policy: 'session_only_5_minutes' };
  const payload = api.startsWith('v4/') ? raw.data : raw.route;
  const paths = list(transit ? payload?.transits : payload?.paths).slice(0, 3);
  const alternatives = paths.map((p, i) => {
    const steps = transit ? transitSteps(p) : roadSteps(p, query.mode);
    const seconds = duration(p), unsupported = steps.some(s => s.mode === 'unsupported');
    const rides = steps.filter(s => s.mode === 'transit');
    const fee = driving ? num(raw.route?.taxi_cost) : transit ? num(p.cost?.transit_fee) ?? num(p.cost) : null;
    const result = { id: `${api}-${i}`, mode: query.mode, duration_seconds: unsupported ? null : seconds,
      minutes: unsupported || seconds === null ? null : Math.ceil(seconds / 60), distance_m: num(p.distance),
      walking_m: walking ? num(p.distance) : transit ? num(p.walking_distance) : null,
      fare: fee === null ? null : { amount: fee, currency: 'CNY', scope: driving ? 'group' : 'per_person', kind: driving ? 'taxi_estimate' : 'estimate' },
      has_subway: rides.some(isRailRide),
      transfers: !transit ? 0 : rides.length ? rides.length - 1 : null, steps,
      polylines: steps.filter(s => s.polyline?.length > 1).map(s => ({ mode: s.mode, points: s.polyline })),
      source, unsupported_segments: unsupported, missing_fields: [],
    };
    if (seconds === null) result.missing_fields.push('duration');
    if ((walking || transit) && result.walking_m === null) result.missing_fields.push('walking_distance');
    if ((driving || transit) && fee === null) result.missing_fields.push('fare');
    if (rides.some(s => !s.exit)) result.missing_fields.push('exit');
    if (rides.some(s => !s.direction)) result.missing_fields.push('direction');
    if (!result.polylines.length) result.missing_fields.push('polyline');
    return result;
  }).filter(p => query.mode !== 'subway' || p.has_subway);
  return { ok: true, status: alternatives.some(a => a.minutes !== null) ? 'ok' : alternatives.length ? 'incomplete' : 'no_route',
    query, alternatives, source, unsupported_time: !transit,
    time_support: transit ? 'departure_parameters_sent' : driving ? 'current_traffic_estimate' : 'not_time_dependent',
    time_note: cycling ? '骑行耗时为估算。共享单车费用以租车平台为准。' : walking ? '步行耗时为估算。' : driving ? '按查询时路况估算行车时间，不含等车；出租车参考价不是网约车报价。' : '按计划出发时间查询，耗时包含候车；班次以高德为准。',
  };
}
const fail = (status, code, message) => Response.json({ ok: false, code, message }, { status, headers });
export async function handleRouteRequest(request, env, providerFetch = amapFetch, {trustedTool=false} = {}) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/routes') return null;
  if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', '路线查询只接受 GET 请求');
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return fail(403, 'CROSS_SITE_REQUEST', '请从本应用查询路线');
  const p = url.searchParams;
  const city = text(p.get('city'), 31), mode = p.get('mode'), origin = p.get('origin'), destination = p.get('destination');
  const departure = p.get('departure_at') || null, cityCode = p.get('city_code');
  const priority = p.get('priority');
  if (priority && priority !== 'time') return fail(400,'INVALID_ROUTE_INPUT','路线优先级无效');
  const transit = mode === 'transit' || mode === 'subway';
  const validDeparture = departure && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:00\+08:00$/.test(departure) && Number.isFinite(Date.parse(departure)) && new Date(Date.parse(departure.slice(0, 10) + 'T00:00:00Z')).toISOString().slice(0, 10) === departure.slice(0, 10);
  if (!city || city.length > 30 || /[\u0000-\u001f<>]/.test(city) || !['auto', 'fastest', ...routeModes].includes(mode) || !coordinate(origin) || !coordinate(destination) || p.get('coordinate_system') !== 'GCJ-02' || ((transit || departure) && !validDeparture) || cityCode && !/^\d{3,4}$/.test(cityCode)) return fail(400, 'INVALID_ROUTE_INPUT', '请提供城市、GCJ-02 起终点和有效交通方式；公交、地铁还需出发日期时间');
  const key = env.AMAP_WEB_SERVICE_KEY?.trim();
  if (!key) return fail(503, 'ROUTES_UNCONFIGURED', '真实路线服务尚未配置');
  // Internal assistant reads already have per-run tool and provider budgets, like place-service.
  if (!trustedTool) {
    const ip = request.headers.get('CF-Connecting-IP') || 'local', now = Date.now(), b = budgets.get(ip);
    if (!b || now - b.start >= 60000) {
      if (budgets.size >= 2000) budgets.delete(budgets.keys().next().value);
      budgets.set(ip, { start: now, count: 1 });
    } else if (++b.count > 40) return fail(429, 'PROVIDER_RATE_LIMIT', '路线查询较频繁，请稍后重试');
  }
  const query = { city, city_code: cityCode || null, mode, origin, destination, coordinate_system: 'GCJ-02', departure_at: departure, ...(priority && {priority}) };
  if (mode === 'auto' || mode === 'fastest') return compareModes(query, key, providerFetch);
  return singleRoute(query, key, providerFetch);
}

async function compareModes(query, key, providerFetch) {
  const asPlace = value => { const [longitude,latitude] = coordinate(value); return {location:{longitude,latitude}}; };
  const distance = metersBetween(asPlace(query.origin), asPlace(query.destination));
  const checked = [], available = [], failures = [];
  async function check(mode) {
    const response = await singleRoute({...query,mode,priority:'time'}, key, providerFetch);
    const result = await response.json();
    const index = fastestIndex(result.alternatives);
    const route = result.alternatives?.[index];
    checked.push({mode, label:transportLabel(route || {mode}), minutes:route?.minutes ?? null, status:result.code || result.status});
    if (route) available.push({result,route,index});
    else if (!response.ok) failures.push({status:response.status,result});
    return route;
  }
  // Straight-line distance chooses what to look up. A short line can still cross a river or a railway.
  const walk = distance <= 2500 ? await check('walking') : null;
  const easyWalk = query.mode === 'auto' && walk && walk.minutes <= 15;
  if (!easyWalk) {
    if (query.departure_at) await check('transit');
    else checked.push({mode:'transit',label:'公共交通',minutes:null,status:'departure_unknown'});
    await check('driving');
  }
  const best = available.sort((a,b) => a.route.minutes-b.route.minutes)[0];
  if (!best) {
    const failure = failures[0];
    return Response.json({...failure?.result,ok:!failure,status:'no_route',query,alternatives:[],compared_modes:checked},
      {status:failure?.status || 200,headers});
  }
  return Response.json({...best.result,query,resolved_mode:best.route.mode,recommended_index:best.index,
    selection_reason:easyWalk?'short_walk':'compared_durations',compared_modes:checked}, {headers});
}

async function singleRoute(query, key, providerFetch) {
  const {city, city_code:cityCode, mode, origin, destination, departure_at:departure} = query;
  const transit = mode === 'transit' || mode === 'subway';
  const endpoint = transit ? 'transit/integrated' : mode === 'cycling' ? 'bicycling' : mode;
  const versions = transit && !cityCode ? ['v3'] : ['v5', mode === 'cycling' ? 'v4' : 'v3'];
  let fallback = null;
  try {
    for (const version of versions) {
      const api = `${version}/direction/${endpoint}`;
      const upstream = new URL('https://restapi.amap.com/' + api);
      const params = { key, origin, destination, output: 'json' };
      if (version === 'v5') Object.assign(params, { show_fields: 'cost,polyline' });
      if (mode === 'driving' && version === 'v3') params.extensions = 'all';
      if (mode === 'driving' && query.priority === 'time') params.strategy = version === 'v5' ? '38' : '0';
      if (transit) {
        const date = departure.slice(0, 10), time = departure.slice(11, 16);
        Object.assign(params, version === 'v5' ? { city1: cityCode, city2: cityCode, strategy: mode === 'subway' ? '7' : query.priority === 'time' ? '8' : '0', AlternativeRoute: '3', date, time: time.replace(':', '-') } : { city, cityd: city, extensions: 'all', date, time });
      }
      for (const [name, value] of Object.entries(params)) upstream.searchParams.set(name, value);
      const response = await providerFetch(upstream.toString(), { signal: AbortSignal.timeout(12000), redirect: 'manual' });
      if (!response.ok) return fail(502, 'PROVIDER_UNAVAILABLE', '高德路线服务暂时不可用，原计划仍保留');
      const raw = await response.json();
      const success = version === 'v4' ? String(raw.errcode) === '0' : String(raw.status) === '1';
      if (!success) {
        const code = String(raw.infocode ?? raw.errcode);
        if (version === 'v5' && FALLBACK.has(code)) { fallback = 'v5_permission_unavailable'; continue; }
        if (dailyMapLimits.has(code)) return fail(429,'PROVIDER_DAILY_QUOTA','高德这项路线服务的当日额度已满');
        if (LIMITED.has(code)) return fail(429, 'PROVIDER_RATE_LIMIT', '高德路线配额或频率受限，请稍后重试');
        return fail(502, 'PROVIDER_REJECTED', '高德未接受这组路线或出发时间，请核对权限与输入');
      }
      const result = normalizeRoutes(raw, query, api);
      if (query.priority === 'time') result.recommended_index = fastestIndex(result.alternatives);
      result.fallback_reason = fallback || (transit && !cityCode ? 'city_code_missing_using_v3' : null);
      return Response.json(result, { headers });
    }
    return fail(502, 'PROVIDER_REJECTED', '高德路线权限不可用，请核对 Web 服务配置');
  } catch { return fail(502, 'PROVIDER_UNAVAILABLE', '路线查询失败或超时；未知交通不会按 0 分钟计算'); }
}
export async function get_routes(input, env, providerFetch = amapFetch) {
  const url = new URL('https://localhost/api/routes');
  for (const [k, v] of Object.entries(input)) if (v !== null && v !== undefined) url.searchParams.set(k, v);
  const response = await handleRouteRequest(new Request(url), env, providerFetch, {trustedTool:true});
  return { http_status: response.status, ...await response.json() };
}
