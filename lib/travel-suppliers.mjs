import {namedLinks} from '../public/demo/markdown-links.js';
// Worker-compatible, read-only supplier transport. No Node imports or shared credentials.
export const MEITUAN_QUERY_URL = 'https://mcp-open-cater.meituan.com/v1/api/voyage/openapi/query';
export const SUPPLIER_PROTOCOL_VERSION = 1;
export const SUPPLIER_RESPONSE_LIMIT = 1024 * 1024;
export const SUPPLIER_PREFERENCES_LIMIT = 24000;
export const SUPPLIER_REQUEST_LIMIT = 128 * 1024;
const TOOLS = new Set(['consult', 'poi', 'hotel', 'train', 'keyword']);
const ERROR_MESSAGES = {
  not_configured: '该旅行来源尚未配置', invalid_request: '旅行来源请求参数不完整或不受支持',
  timeout: '旅行来源本次查询超时', aborted: '旅行来源查询已取消', unauthorized: '旅行来源身份校验失败',
  rate_limited: '旅行来源暂时达到调用限制', upstream_error: '旅行来源暂时无法完成查询',
  invalid_response: '旅行来源返回的结构无法使用', wrong_result_type: '旅行来源返回了不匹配的内容类型',
  bridge_unavailable: '飞猪服务端连接暂时不可用', empty: '旅行来源本次没有返回内容',
};
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' ? value : '';
const clean = value => text(value).trim();
const isToken = value => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value);
const tokenFor = env => env.MEITUAN_DEVELOPER_TOKEN || env.MEITUAN_HT_TOKEN;
const dateValid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;

function bridgeUrl(env) {
  try {
    const u = new URL(env.FLYAI_BRIDGE_URL);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.username || u.password || u.search || u.hash || (u.protocol !== 'https:' && !(u.protocol === 'http:' && local))) return null;
    // A complete handler URL is supported for serverless hosts; a bare origin uses the standalone route.
    if (u.pathname === '/') u.pathname = '/v1/flyai/query';
    return u.toString();
  } catch { return null; }
}

export function configuredTravelSuppliers(env = {}) {
  // 美团开关：供应商繁忙期默认关闭。显式设置 MEITUAN_ENABLED=1 才启用，
  // 关闭后选店/餐饮一律走地图主源，不再调用美团（也不再提"美团繁忙"）。
  return {
    meituan: Boolean(isToken(tokenFor(env))) && env.MEITUAN_ENABLED === '1',
    flyai: Boolean(bridgeUrl(env) && isToken(env.FLYAI_BRIDGE_TOKEN)),
  };
}

/** Validates only the transport contract, never claims that the requested facts exist. */
export function normalizeSupplierRequest(input) {
  if (!record(input) || !['meituan', 'flyai'].includes(input.provider)) throw Error('invalid_request');
  const allowed = ['provider', 'tool', 'question', 'query', 'city', 'visit_date', 'scope', 'entity', 'topics', 'preferences', 'parameters', 'expected_kind'];
  if (Object.keys(input).some(key => !allowed.includes(key))) throw Error('invalid_request');
  const tool = input.tool || 'consult', city = clean(input.city), query = clean(input.question || input.query);
  if (!TOOLS.has(tool) || (input.provider === 'meituan' && tool !== 'consult') || !city || city.length > 80) throw Error('invalid_request');
  if ((['consult', 'keyword'].includes(tool) && !query) || query.length > 12000) throw Error('invalid_request');
  if (input.visit_date && (typeof input.visit_date !== 'string' || !dateValid(input.visit_date))) throw Error('invalid_request');
  if (input.scope && !['city', 'nearby', 'inside', 'along_route', 'place', 'contained'].includes(input.scope)) throw Error('invalid_request');
  const entity = {};
  if (input.entity !== undefined) {
    if (!record(input.entity)) throw Error('invalid_request');
    for (const key of ['name', 'provider_id', 'address', 'city']) {
      if (input.entity[key] != null) {
        if (typeof input.entity[key] !== 'string' || input.entity[key].length > 500) throw Error('invalid_request');
        entity[key] = input.entity[key];
      }
    }
  }
  const topics = input.topics || [];
  if (!Array.isArray(topics) || topics.length > 32 || topics.some(t => typeof t !== 'string' || t.length > 160)) throw Error('invalid_request');
  const preferences = input.preferences ?? {};
  if ((!record(preferences) && !Array.isArray(preferences)) || JSON.stringify(preferences).length > SUPPLIER_PREFERENCES_LIMIT) throw Error('invalid_request');
  const parameters = input.parameters || {};
  if (!record(parameters)) throw Error('invalid_request');
  const expected_kind = input.expected_kind || null;
  if (expected_kind && !['restaurant', 'place', 'hotel', 'train', 'product'].includes(expected_kind)) throw Error('invalid_request');
  const result = {provider: input.provider, tool, city, query, visit_date: input.visit_date || null,
    scope: input.scope || null, entity, topics, preferences, parameters, expected_kind};
  // Also validates all command-specific parameters before any network request.
  if (input.provider === 'flyai') buildFlyaiArguments(result);
  else if (Object.keys(parameters).length) throw Error('invalid_request');
  return result;
}

export function cleanSupplierAnswer(value) {
  return clean(value).replace(/<(think|analysis)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
    .replace(/<\/?answer\s*>/gi,'').trim();
}

export function supplierQueryText(input) {
  const context = {city: input.city, visit_date: input.visit_date, scope: input.scope,
    entity: input.entity, topics: input.topics, preferences: input.preferences};
  const {guide,...preferences}=input.preferences||{};
  if(guide){
    context.preferences=preferences;
    context['本轮要回答的问题']=guide.focus;
    context['详略']=guide.depth;
    context['行程里的停留']=guide.scheduled_visit;
    if(guide.separate_domains)context['本段范围']=input.provider==='flyai'?'只写游览或住宿建议':'只写本地餐饮建议';
    if(guide.previous_advice)context['上轮建议']={原文:guide.previous_advice,本轮指代:guide.refers_to};
  }
  const venue=input.preferences?.recommendation_domain;
  const instructions=venue?'你的回复将直接展示给旅客。根据原话、位置和同行需求推荐具体门店，按所问家数给出差别、适合原因和有用的取舍。写出门店全名及分店。平台提供门牌地址时请随该店注明，保留距离的实际口径。有真实门店链接就用店名作链接文字。'+
    (input.scope==='inside'?'只推荐有逐店场内位置依据的选择，交代店在哪个园区或建筑内。':input.scope==='nearby'?'平台有资料时，给出各店到所问地标的距离或所在街道。':'')+
    (venue==='lodging'?'只使用旅客明确的每晚预算或房价上限；没有就不设上限。没拿到对应房型和日期的报价、房态就明确说明。':'人均、口味和订位情况分别按实际资料表述。')+'地图和备选由当前应用提供，无需描述你自己的地图操作。\n':'';
  return '只查询旅行资料和建议，不预订、不下单、不付款。无法提供的信息请明确说明；不要编写游客原始评论。\n'
    + (input.preferences?.current_trip?'current_trip 是当前正式保存状态，含实际到访时刻。历史对话中的其他时间表、旧草案或偏好不代表已排入，不可覆盖它；不要把上午到访说成下午或傍晚。未指定的用餐预算不自行设硬上限。\n':'')
    + (input.preferences?.memory?.length?'应用偏好时优先游客本轮明说的要求，再考虑本次行程的要求，随后参考长期习惯。保留相容的其他要求。\n':'') + instructions + (guide?.subject==='performances'?'请给出景区内能实际找到的演出场所名称、门牌或入口、节目形式，分别说明街头观看和剧场或茶座的一般收费方式，并按可用时间给出选择。先给最适合的具名场所和是否需要消费。平台覆盖的候选不能用来断言景区只有几家。找不到对应场馆时说明缺少哪项资料。\n':guide?.subject==='practical'?'请用实际地点名说明从哪里开始、怎样走、在哪休息，以及本地与这条路线特别有关的注意事项。\n':'') + (input.preferences?.guide?'你的建议会直接作为攻略正文展示。直接对游客回答指定的问题，原话用于理解上下文。另行处理的问题请留给对应来源，无需在攻略中重复或解释后台分工。根据对应分工与有效偏好，给出有名字的看点、顺序、取舍和实际注意事项，保留可用的具名链接。详解可以完整分节。区分行程已排时长与建议时长、用餐上限与实际报价。多处停留点按同一条可走的顺序写，文字与表格要一致。原话没有给出步行阈值就不要替游客设阈值。平台推荐用时以平台名义说明；营业钟点、场次、余量和实时商品价格交由另行核对。上轮建议仅供理解指代，不能充当最新事实。\n':'') + input.query + '\n已确认的查询条件：' + JSON.stringify(context);
}

/** Shared strict command mapping. Never accepts command strings, shell syntax or user-supplied argv. */
export function buildFlyaiArguments(input) {
  const p = input.parameters || {}, keys = Object.keys(p);
  const only = allowed => { if (keys.some(key => !allowed.includes(key))) throw Error('invalid_request'); };
  const required = (key, fallback) => {
    const value = p[key] ?? fallback;
    if (typeof value !== 'string' || !value.trim() || value.length > 500 || /[\r\n\0]/.test(value)) throw Error('invalid_request');
    return value;
  };
  const date = (key, fallback) => { const value = required(key, fallback); if (!dateValid(value)) throw Error('invalid_request'); return value; };
  switch (input.tool) {
    case 'consult': only([]); return ['ai-search', '--query', supplierQueryText(input)];
    case 'keyword': only([]); return ['keyword-search', '--query', supplierQueryText(input)];
    case 'poi': only(['keyword']); return ['search-poi', '--city-name', input.city, '--keyword', required('keyword', input.entity?.name || input.query)];
    case 'hotel': {
      only(['poi_name', 'check_in_date', 'check_out_date', 'max_price']);
      const arrival = date('check_in_date', input.visit_date), departure = date('check_out_date');
      if (departure <= arrival) throw Error('invalid_request');
      const args = ['search-hotel', '--dest-name', input.city, '--poi-name', required('poi_name'), '--check-in-date', arrival, '--check-out-date', departure];
      if (p.max_price !== undefined) {
        if (!Number.isFinite(Number(p.max_price)) || Number(p.max_price) <= 0) throw Error('invalid_request');
        args.push('--max-price', String(p.max_price));
      }
      return args;
    }
    case 'train': {
      only(['origin', 'destination', 'departure_date', 'seat_class_name', 'sort_type']);
      const args = ['search-train', '--origin', required('origin', input.city), '--destination', required('destination'), '--dep-date', date('departure_date', input.visit_date)];
      if (p.seat_class_name !== undefined) args.push('--seat-class-name', required('seat_class_name'));
      if (p.sort_type !== undefined) {
        if (!/^[0-9]$/.test(String(p.sort_type))) throw Error('invalid_request');
        args.push('--sort-type', String(p.sort_type));
      }
      return args;
    }
    default: throw Error('invalid_request');
  }
}

export function redactSupplierSecrets(value, secrets = []) {
  const needles = secrets.filter(v => typeof v === 'string' && v.length >= 4).flatMap(v => [v, encodeURIComponent(v)]);
  const visit = item => {
    if (typeof item === 'string') return needles.reduce((s, secret) => s.split(secret).join('[REDACTED]'), item);
    if (Array.isArray(item)) return item.map(visit);
    if (record(item)) return Object.fromEntries(Object.entries(item).map(([key, val]) => [key, /^(?:authorization|api[_-]?key|access[_-]?token|token|secret|cookie)$/i.test(key) ? '[REDACTED]' : visit(val)]));
    return item;
  };
  return visit(value);
}

function safeUrl(value) {
  try {
    const u = new URL(value);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || /[\r\n]/.test(value)) return null;
    return u.toString();
  } catch { return null; }
}

function textUrls(value) {
  const matches=[],spans=[];
  // Parse Markdown destinations before bare URLs. A closing ')' belongs to the
  // link only after balanced parentheses inside the actual URL have closed.
  for(const link of namedLinks(value)) {
    spans.push([link.start,link.end]);matches.push({index:link.start,url:link.url});
  }
  for(const match of value.matchAll(/https?:\/\/[^\s<>"'\\\]\u3000，。；！、？：）（》】」』“”‘’*`]+/g)) {
    if(spans.some(([start,end])=>match.index>=start&&match.index<end))continue;
    let url=match[0];
    while(url.endsWith(')')&&(url.match(/\)/g)||[]).length>(url.match(/\(/g)||[]).length)url=url.slice(0,-1);
    matches.push({index:match.index,url});
  }
  return matches.sort((a,b)=>a.index-b.index).map(match=>match.url);
}

function collectSources(raw, provider, requestId, at) {
  const urls = new Set();
  const visit = (value, depth = 0) => {
    if (depth > 12) return;
    if (typeof value === 'string') {
      for (const found of textUrls(value)) {
        const url = safeUrl(found);
        if (url) urls.add(url);
      }
    } else if (Array.isArray(value)) value.forEach(v => visit(v, depth + 1));
    else if (record(value)) Object.values(value).forEach(v => visit(v, depth + 1));
  };
  visit(raw);
  return [...urls].map((url, i) => ({id: `supplier-${provider}-${requestId}-${i + 1}`, label: new URL(url).hostname,
    provider, url, checked_at: at, verified: false, kind: 'supplier_link'}));
}

function normalizeItems(data, input) {
  const list = Array.isArray(data?.itemList) ? data.itemList : Array.isArray(data) ? data : [];
  return list.filter(record).map((item, i) => {
    const p = record(item.info) ? item.info : item;
    const inferred = p.shId || /^hotel_/.test(text(p.pk)) ? 'hotel'
      : Array.isArray(p.journeys) ? 'train'
      : input.tool === 'poi' && p.id && p.name ? 'place' : 'product';
    return {provider: input.provider, provider_id: String(p.id ?? p.shId ?? p.pk ?? ''),
      name: text(p.name || p.title), city: text(p.cityName || p.cityname || p.city) || input.city,
      address: text(p.address), result_kind: inferred, coordinate_system: 'unknown',
      coordinates: p.longitude != null && p.latitude != null ? {longitude: p.longitude, latitude: p.latitude} : null,
      url: safeUrl(p.jumpUrl || p.detailUrl), image_url: safeUrl(p.mainPic || p.picUrl),
      price: p.price ?? null, verified: false, index: i, raw: item};
  });
}

function abortable(promise, signal) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    Promise.resolve(promise).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function readJson(response, signal) {
  if (Number(response.headers.get('content-length')) > SUPPLIER_RESPONSE_LIMIT) throw Error('invalid_response');
  const reader = response.body?.getReader();
  if (!reader) throw Error('invalid_response');
  let length = 0, value = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const part = await abortable(reader.read(), signal);
      if (part.done) break;
      length += part.value.byteLength;
      if (length > SUPPLIER_RESPONSE_LIMIT) throw Error('invalid_response');
      value += decoder.decode(part.value, {stream: true});
    }
    value += decoder.decode();
    try { return JSON.parse(value); } catch { throw Error('invalid_response'); }
  } catch (error) { await reader.cancel().catch(() => {}); throw error; }
}

export async function queryTravelSupplier(input, env = {}, options = {}) {
  const started = Date.now(), queried_at = new Date().toISOString();
  const request_id = globalThis.crypto.randomUUID();
  let normalized, requests = 0;
  const provider = ['meituan', 'flyai'].includes(input?.provider) ? input.provider : null;
  const base = {request_id, provider, tool: input?.tool || 'consult', queried_at, result_kind: null,
    request_context: null, content: {text: null, data: null, system_message: null}, sources: [], items: [], raw_response: null,
    missing_fields: [], coverage: {verified: false, original_reviews: false}};
  const finish = (result, code) => {
    const full = {...base, ...result, metrics: {elapsed_ms: Date.now() - started, requests}};
    if (code) full.error = {code, message: ERROR_MESSAGES[code] || ERROR_MESSAGES.upstream_error,
      retryable: ['timeout', 'rate_limited', 'upstream_error', 'bridge_unavailable'].includes(code)};
    else full.error = null;
    options.onEvent?.({provider, tool: base.tool, status: full.status, error_code: full.error?.code || null, ...full.metrics});
    return full;
  };
  try { normalized = normalizeSupplierRequest(input); } catch { return finish({ok: false, status: 'error'}, 'invalid_request'); }
  base.request_context = normalized;
  if (!configuredTravelSuppliers(env)[provider]) return finish({ok: false, status: 'error'}, 'not_configured');
  if (options.signal?.aborted) return finish({ok: false, status: 'error'}, 'aborted');
  const ms = Math.max(1, Math.min(130000, Number(options.timeoutMs) || 120000));
  const deadline = new AbortController(), timer = setTimeout(() => deadline.abort(new DOMException('Supplier deadline', 'TimeoutError')), ms);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  const secrets = [tokenFor(env), env.FLYAI_BRIDGE_TOKEN, env.FLYAI_API_KEY, env.FLYAI_VERCEL_BYPASS_TOKEN];
  const supplierFetch = options.supplierFetch || fetch;
  try {
    options.report?.(provider === 'meituan' ? '正在查询美团旅行资料' : '正在查询飞猪旅行资料');
    const query = supplierQueryText(normalized);
    const url = provider === 'meituan' ? MEITUAN_QUERY_URL : bridgeUrl(env);
    const body = provider === 'meituan' ? {city: normalized.city, query, originQuery: query, channel: 'default'}
      : {version: SUPPLIER_PROTOCOL_VERSION, request_id, request: normalized};
    const headers = {'Content-Type': 'application/json', Authorization: provider === 'meituan' ? tokenFor(env) : 'Bearer ' + env.FLYAI_BRIDGE_TOKEN};
    if (provider === 'flyai' && env.FLYAI_VERCEL_BYPASS_TOKEN) {
      if (!isToken(env.FLYAI_VERCEL_BYPASS_TOKEN)) return finish({ok: false, status: 'error'}, 'not_configured');
      headers['x-vercel-protection-bypass'] = env.FLYAI_VERCEL_BYPASS_TOKEN;
    }
    requests++;
    const response = await abortable(supplierFetch(url, {method: 'POST', headers,
    body: JSON.stringify(body), redirect: 'manual', signal}), signal);
    // workerd accepts only follow/manual. Never forward credentials to a redirect.
    if (response.status >= 300 && response.status < 400) {
      return finish({ok: false, status: 'error', http_status: response.status}, provider === 'flyai' ? 'bridge_unavailable' : 'upstream_error');
    }
    if (!response.ok) {
      const code = response.status === 401 || response.status === 403 ? 'unauthorized' : response.status === 429 ? 'rate_limited'
        : response.status === 504 ? 'timeout' : provider === 'flyai' ? 'bridge_unavailable' : 'upstream_error';
      return finish({ok: false, status: 'error', http_status: response.status}, code);
    }
    let raw = await readJson(response, signal);
    if (provider === 'flyai') {
      if (!record(raw) || raw.version !== SUPPLIER_PROTOCOL_VERSION || raw.request_id !== request_id) throw Error('invalid_response');
      if (raw.ok !== true) {
        const code = Object.hasOwn(ERROR_MESSAGES, raw.error?.code) ? raw.error.code : 'bridge_unavailable';
        return finish({ok: false, status: 'error'}, code);
      }
      raw = raw.raw_response;
    }
    if (!record(raw)) throw Error('invalid_response');
    const businessCode = provider === 'meituan' ? raw.code : raw.status;
    if (businessCode === undefined || businessCode === null) throw Error('invalid_response');
    if (!['0', 0].includes(businessCode)) {
      const code = ['401', '403', 401, 403].includes(businessCode) ? 'unauthorized' : ['429', 429].includes(businessCode) ? 'rate_limited' : 'upstream_error';
      return finish({ok: false, status: 'error'}, code);
    }
    raw = redactSupplierSecrets(raw, secrets);
    base.raw_response = raw;
    const data = raw.data, items = normalizeItems(data, normalized);
    base.items = items;
    base.content = {text: typeof data === 'string' ? data : null, data: typeof data === 'string' ? null : data ?? null,
      system_message: raw.systemMessage ?? raw.agentHint ?? null};
    base.sources = collectSources(raw, provider, request_id, queried_at);
    base.result_kind = typeof data === 'string' ? 'supplier_advice' : ({poi: 'place_candidates', hotel: 'hotel_candidates', train: 'train_candidates', keyword: 'product_candidates'}[normalized.tool] || 'supplier_data');
    if (!base.sources.length) base.missing_fields.push('source_urls');
    if (data == null || (typeof data === 'string' && !data.trim()) || (record(data) && Array.isArray(data.itemList) && !items.length)) {
      return finish({ok: false, status: 'empty'}, 'empty');
    }
    // 美团 HTTP 200/code=0 但正文是繁忙提示——不算成功，标 busy 让上层重试或降级地图。
    if (provider === 'meituan' && typeof data === 'string'
      && /(?:小团|本助手|服务|系统|平台).{0,15}(?:忙不过来|暂时繁忙|现在有点忙|服务繁忙)|稍后再试.{0,12}(?:繁忙|限流)/u.test(data)) {
      return finish({ok: false, status: 'busy', http_status: response.status}, 'busy');
    }
    if (['consult'].includes(normalized.tool) && typeof data !== 'string') throw Error('invalid_response');
    if (['poi', 'hotel', 'train'].includes(normalized.tool) && !Array.isArray(data?.itemList)) throw Error('invalid_response');
    const expected = normalized.expected_kind;
    if (expected && items.length && items.every(item => item.result_kind !== expected)) {
      return finish({ok: false, status: 'error'}, 'wrong_result_type');
    }
    return finish({ok: true, status: 'ok'});
  } catch (error) {
    const code = options.signal?.aborted ? 'aborted' : deadline.signal.aborted ? 'timeout'
      : error?.message === 'invalid_response' ? 'invalid_response' : provider === 'flyai' ? 'bridge_unavailable' : 'upstream_error';
    return finish({ok: false, status: 'error'}, code);
  } finally { clearTimeout(timer); }
}
