const records = new Map(), failures = new Map();
export const livePlace = id => records.get(id);
export const placeFailure = id => failures.get(id);
export function rememberPlace(record) { records.set(`amap-${record.provider_id}`, record); failures.delete(`amap-${record.provider_id}`); return record; }
let nextRequest = 0, queueTimer = null;
const requestQueue = [], detailCache = new Map(), pendingDetails = new Map();
export function detailHeaders(city,id) {
  const entry=detailCache.get((city||'').replace(/市$/,'')+'|'+id);
  return entry?.result.place_receipt && Date.now()-entry.at<60000 ? {'X-Place-Receipt':entry.result.place_receipt} : {};
}
function pumpQueue() {
  clearTimeout(queueTimer); queueTimer = null;
  if (!requestQueue.length) return;
  const delay = nextRequest - Date.now();
  if (delay > 0) { queueTimer = setTimeout(pumpQueue, delay); return; }
  requestQueue.sort((a,b) => Number(b.priority === 'interactive') - Number(a.priority === 'interactive'));
  const item = requestQueue.shift();
  item.signal?.removeEventListener('abort', item.abort);
  nextRequest = Date.now() + 650;
  item.resolve();
  if (requestQueue.length) queueTimer = setTimeout(pumpQueue, 650);
}
function requestTurn(signal, priority) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject) => {
    const item = {signal, priority, resolve, abort: () => {
      const i = requestQueue.indexOf(item); if (i >= 0) requestQueue.splice(i,1);
      reject(signal.reason || new DOMException('Aborted','AbortError')); pumpQueue();
    }};
    signal?.addEventListener('abort',item.abort,{once:true});
    requestQueue.push(item); pumpQueue();
  });
}
async function pause(ms, signal) {
  signal?.throwIfAborted();
  await new Promise((resolve, reject) => {
    const done = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, ms);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(signal.reason || new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}
async function call(path, params, signal, priority = 'normal') {
  for (let attempt = 0; attempt < 2; attempt++) {
    // Keep reopening a multi-stop trip from bursting POI requests at the provider.
    await requestTurn(signal, priority);
    signal?.throwIfAborted();
    const response = await fetch(`${path}?${new URLSearchParams(params)}`, { cache: 'no-store', signal });
    const data = await response.json().catch(() => null);
    if (response.status === 429 && data?.retry_after_seconds === 1 && !data.upstream_retry_complete && attempt === 0) { await pause(1000, signal); continue; }
    if (!response.ok || !data?.ok) throw Error(data?.message || '地点服务暂时不可用，请稍后重试');
    return data;
  }
}
export async function searchPlaces(city, query, signal, kind) {
  const result = await call('/api/places/search', { city, q: query, ...(kind?{kind}:{}) }, signal);
  if (!Array.isArray(result.candidates)) throw Error('地点结果无法读取，请重新查询');
  result.candidates.forEach(rememberPlace);
  return result;
}
export async function placesAtPoint(city, point, signal) {
  const result = await call('/api/places/near-point', {city,point}, signal);
  result.candidates.forEach(rememberPlace);
  return result.candidates;
}
export async function fetchPlace(city, id, signal, { priority = 'normal', force = false } = {}) {
  signal?.throwIfAborted();
  const key = city.replace(/市$/, '') + '|' + id, cached = detailCache.get(key);
  if (!force && cached && Date.now() - cached.at < 60000) return cached.result;
  // Independently cancellable route requests keep their own signal. Repeated
  // foreground selections without a signal share their in-flight detail read.
  if (!signal && pendingDetails.has(key)) return pendingDetails.get(key);
  const request = (async () => {
    try {
      const result = await call('/api/places/detail', { city, id }, signal, priority);
      if (result.place?.provider_id !== id) throw Error('地点详情与选中的地点不符，请重新查询');
      rememberPlace(result.place);
      if (detailCache.size >= 200) detailCache.delete(detailCache.keys().next().value);
      detailCache.set(key, { at: Date.now(), result });
      return result;
    } catch (error) {
      if (!signal?.aborted) {
        if (failures.size >= 200) failures.delete(failures.keys().next().value);
        failures.set(`amap-${id}`, error.message || '地点位置加载失败，请重新查询');
      }
      throw error;
    }
  })();
  if (!signal) pendingDetails.set(key, request);
  try { return await request; }
  finally { if (pendingDetails.get(key) === request) pendingDetails.delete(key); }
}
