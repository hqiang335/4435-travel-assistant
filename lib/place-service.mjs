import {amapFetch,dailyMapLimits} from './amap-fetch.mjs';
import { enrichPlace, safeWebUrl } from './place-content.mjs';
// Fixed Amap v3/v5 upstreams; credentials never reach browsers.
const clean = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const textOrNull = value => clean(value) || null;
const numberOrNull = value => value !== '' && !Array.isArray(value) && value !== null && value !== undefined && Number.isFinite(Number(value)) ? Number(value) : null;
const cityName = value => clean(value, 30).replace(/市$/, '');
const limits = new Map();
const detailReceipts = new Map();
const detailFreshness = 60000;
function issueDetailReceipt(place) {
  const token=crypto.randomUUID(),now=Date.now();
  for(const [id,row] of detailReceipts){
    if(now-row.at<detailFreshness && detailReceipts.size<128)break;
    detailReceipts.delete(id);
  }
  detailReceipts.set(token,{place,at:now});
  return token;
}
export function placeFromReceipt(token,city,id,maxAge=detailFreshness){
  const row=detailReceipts.get(token);
  if(!row || Date.now()-row.at>=Math.min(detailFreshness,maxAge) || !id || row.place.provider_id!==id || cityName(row.place.city)!==cityName(city))return null;
  return structuredClone(row.place);
}
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
export function normalizePlace(p, city, fetchedAt = new Date().toISOString()) {
  const value = clean(p.location), components = value.split(',').map(Number);
  const location = /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(value) && components.every(Number.isFinite) && Math.abs(components[0]) <= 180 && Math.abs(components[1]) <= 90 ? { longitude: components[0], latitude: components[1], coordinate_system: 'GCJ-02' } : null;
  const actualCity = clean(p.cityname, 30) || clean(p.pname, 30);
  const matched = cityName(actualCity) === cityName(city) || clean(p.citycode) === city || clean(p.adcode).slice(0, 4) === city.slice(0, 4) && /^\d{6}$/.test(city);
  const opening = textOrNull(p.business?.opentime_today) || textOrNull(p.business?.opentime_week) || textOrNull(p.biz_ext?.open_time) || textOrNull(p.biz_ext?.opentime2) || textOrNull(p.open_time) || textOrNull(p.opentime2);
  const photos = Array.isArray(p.photos) ? p.photos.slice(0, 3).map(x => ({ url: clean(x.url, 1000), title: clean(x.title || x.titile) })).filter(x => /^https:\/\//.test(x.url)) : [];
  const result = {
    provider: 'amap', provider_id: clean(p.id, 32), name: clean(p.name, 100), city: actualCity,
    city_match: matched, city_code: textOrNull(p.citycode), address: textOrNull(p.address), district: textOrNull(p.adname),
    location, category: textOrNull(p.type), typecode: textOrNull(p.typecode), rating: numberOrNull(p.business?.rating) ?? numberOrNull(p.biz_ext?.rating),
    average_spend: numberOrNull(p.business?.cost) ?? numberOrNull(p.biz_ext?.cost), photos, opening_hours: opening,
    opening_today: textOrNull(p.business?.opentime_today), opening_week: textOrNull(p.business?.opentime_week),
    opening_date: new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date(fetchedAt)), tags: textOrNull(p.business?.tag || p.tag),
    parent_id: textOrNull(p.parent), distance_m: numberOrNull(p.distance),
    children: (Array.isArray(p.children) ? p.children : []).slice(0,40).map(x => ({provider_id:clean(x.id,32),name:clean(x.name,100),typecode:textOrNull(x.typecode),location:textOrNull(x.location)})),
    indoor: { floor: textOrNull(p.indoor?.floor) || textOrNull(p.indoor_data?.floor), name: textOrNull(p.indoor?.truefloor) },
    navigation: { entrance: textOrNull(p.navi?.entr_location) || textOrNull(p.entr_location), exit: textOrNull(p.navi?.exit_location) || textOrNull(p.exit_location) },
    ticket_price: null, phone: textOrNull(p.business?.tel) || textOrNull(p.tel), website: safeWebUrl(textOrNull(p.website)?.replace(/^(?!https?:\/\/)/, 'https://')),
    source: { provider: '高德地图', api: p.business ? 'POI v5' : 'POI v3', fetched_at: fetchedAt, url: 'https://lbs.amap.com/api/webservice/guide/api-advanced/newpoisearch', attribution: '高德地图', storage_policy: 'session_only_refresh_on_reopen' },
  };
  result.missing_fields = ['address', 'location', 'rating', 'opening_hours', 'average_spend', 'ticket_price', 'phone', 'website'].filter(k => result[k] === null);
  if (!photos.length) result.missing_fields.push('photos');
  return enrichPlace(result);
}

// Agent-facing tools reuse the exact same validation and normalization as browser routes.
// Constructing this Request does not make a second HTTP request or send data to this origin.
async function tool(path, params, env, providerFetch) {
  const url = new URL(path, 'https://localhost');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value ?? '');
  const response = await handlePlaceRequest(new Request(url), env, providerFetch, {trustedTool:true});
  return { http_status: response.status, ...await response.json() };
}
export function resolve_places({ city, text, kind }, env, providerFetch = amapFetch) {
  return tool('/api/places/search', { city, q: text, ...(kind ? {kind} : {}) }, env, providerFetch);
}
export function get_place_details({ city, provider_id }, env, providerFetch = amapFetch) {
  return tool('/api/places/detail', { city, id: provider_id }, env, providerFetch);
}
function error(status, code, message) { return Response.json({ ok: false, code, message }, { status, headers }); }
export async function handlePlaceRequest(request, env, providerFetch = amapFetch, {trustedTool=false} = {}) {
  const url = new URL(request.url), detail = url.pathname === '/api/places/detail';
  const around = url.pathname === '/api/places/near-point';
  if (!detail && !around && url.pathname !== '/api/places/search') return null;
  if (request.method !== 'GET') return error(405, 'METHOD_NOT_ALLOWED', '地点查询只接受 GET 请求');
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return error(403, 'CROSS_SITE_REQUEST', '请从本应用发起地点查询');
  const city = clean(url.searchParams.get('city'), 31), query = clean(url.searchParams.get('q'), 81), id = clean(url.searchParams.get('id'), 33);
  const point = url.searchParams.get('point') || '';
  const shelf=url.searchParams.get('kind');
  const typeFilter=shelf==='stay'?'100000':shelf==='meal'?'050000':null;
  const limit=typeFilter&&!detail&&!around?25:10;
  const coordinate = /^-?\d{1,3}(?:\.\d{1,8})?,-?\d{1,2}(?:\.\d{1,8})?$/.test(point) && point.split(',').every((n,i)=>Math.abs(Number(n)) <= (i===0?180:90));
  if (!city || city.length > 30 || /[\u0000-\u001f<>]/.test(city) || (!detail && !around && (!query || query.length > 80)) || (around && !coordinate) || (detail && !/^[A-Z0-9]{5,32}$/i.test(id))) return error(400, 'INVALID_INPUT', '请指定城市和有效的地点关键词或地点 ID');
  const key = env.AMAP_WEB_SERVICE_KEY?.trim();
  if (!key) return error(503, 'PLACES_UNCONFIGURED', '真实地点搜索尚未配置，请填写服务端 Web 服务 Key');
  // Best-effort per-isolate request budget, not a distributed/global spending cap.
  // Internal tools already share the assistant's request and provider-attempt budgets.
  // Do not pool all visitors' synthetic "localhost" tool requests into one IP bucket.
  // trustedTool is a server-only argument, never read from HTTP input.
  if(!trustedTool){
    const ip = request.headers.get('CF-Connecting-IP') || 'local';
    const now = Date.now(), bucket = limits.get(ip);
    if (!bucket || now - bucket.start >= 60000) {
      if (limits.size >= 2000) limits.delete(limits.keys().next().value);
      limits.set(ip, { start: now, count: 1 });
    } else if (++bucket.count > 30) return error(429, 'PROVIDER_RATE_LIMIT', '查询较频繁，请稍后再试');
  }
  const upstream = new URL(detail ? 'https://restapi.amap.com/v5/place/detail' : around ? 'https://restapi.amap.com/v3/place/around' : 'https://restapi.amap.com/v3/place/text');
  upstream.searchParams.set('key', key); upstream.searchParams.set('extensions', 'all');
  if (detail) { upstream.searchParams.set('id', id); upstream.searchParams.set('show_fields','business,children,indoor,navi,photos'); }
  else if (around) {
    for (const [k,v] of Object.entries({location:point,radius:'65',sortrule:'distance',offset:'10',extensions:'base'})) upstream.searchParams.set(k,v);
  } else for (const [k, v] of Object.entries({ keywords: query, city, citylimit: 'true', offset: String(limit), page: '1', ...(typeFilter?{types:typeFilter}:{}) })) upstream.searchParams.set(k, v);
  try {
    let response = await providerFetch(upstream.toString(), { signal: AbortSignal.timeout(10000), redirect: 'manual' });
    if (!response.ok) return error(502, 'PROVIDER_UNAVAILABLE', '高德地点服务暂时不可用，请重试');
    let raw = await response.json();
    if (detail && ['10002','10012','10041'].includes(String(raw.infocode))) {
      upstream.pathname='/v3/place/detail'; upstream.searchParams.delete('show_fields');
      response=await providerFetch(upstream.toString(),{signal:AbortSignal.timeout(10000),redirect:'manual'});
      if (!response.ok) return error(502,'PROVIDER_UNAVAILABLE','地点服务暂时不可用');
      raw=await response.json();
    }
    if (raw.status !== '1') {
      if (dailyMapLimits.has(String(raw.infocode))) return error(429,'PROVIDER_DAILY_QUOTA','高德地点查询今日额度已满');
      if (['10019', '10020', '10021'].includes(String(raw.infocode))) return Response.json({ ok: false, code: 'PROVIDER_RATE_LIMIT', retry_after_seconds: 1, upstream_retry_complete: true, message: '地点查询过快，请稍候重试' }, { status: 429, headers: { ...headers, 'Retry-After': '1' } });
      const limited = ['10003', '10004', '10014', '10019', '10020', '10021', '10044'].includes(String(raw.infocode));
      return error(limited ? 429 : 502, limited ? 'PROVIDER_RATE_LIMIT' : 'PROVIDER_REJECTED', limited ? '高德配额或调用频率受限，请稍后再试' : '高德拒绝本次请求，请检查 Web 服务 Key 的权限和配置');
    }
    const records = (Array.isArray(raw.pois) ? raw.pois : []).slice(0,limit).map(p => normalizePlace(p, city));
    const candidates = records.filter(p => p.provider_id && p.name && p.location && p.city_match);
    if (detail) {
      const place = candidates.find(p => p.provider_id === id);
      if (!place) return error(404, records.length ? 'PLACE_CITY_MISMATCH' : 'PLACE_NOT_FOUND', records.length ? '该地点不属于所选城市或缺少位置，请重新确认' : '未找到该地点，原计划保持不变');
      return Response.json({ ok: true, place, ...(!trustedTool?{place_receipt:issueDetailReceipt(place)}:{}) }, { headers });
    }
    return Response.json({ ok: true, city, query, candidates, status: candidates.length > 1 ? 'ambiguous' : candidates.length ? 'ok' : 'empty', requires_selection: true, rejected_count: records.length - candidates.length }, { headers });
  } catch {
    return error(502, 'PROVIDER_UNAVAILABLE', '地点查询失败或超时，已保存的行程仍可使用');
  }
}
