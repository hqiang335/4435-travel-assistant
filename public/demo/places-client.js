const records = new Map(), failures = new Map();
export const livePlace = id => records.get(id);
export const placeFailure = id => failures.get(id);
export function rememberPlace(record) { records.set(`amap-${record.provider_id}`, record); failures.delete(`amap-${record.provider_id}`); return record; }
let nextRequest = 0;
async function pause(ms, signal) {
  signal?.throwIfAborted();
  await new Promise((resolve, reject) => {
    const done = () => { signal?.removeEventListener('abort', abort); resolve(); };
    const timer = setTimeout(done, ms);
    const abort = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(signal.reason || new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}
async function call(path, params, signal) {
  for (let attempt = 0; attempt < 2; attempt++) {
    // Keep reopening a multi-stop trip from bursting POI requests at the provider.
    const now = Date.now(), start = Math.max(now, nextRequest); nextRequest = start + 650;
    await pause(start - now, signal);
    const response = await fetch(`${path}?${new URLSearchParams(params)}`, { cache: 'no-store', signal });
    const data = await response.json().catch(() => null);
    if (response.status === 429 && data?.retry_after_seconds === 1 && attempt === 0) { await pause(1000, signal); continue; }
    if (!response.ok || !data?.ok) throw Error(data?.message || '地点服务暂时不可用，请稍后重试');
    return data;
  }
}
export async function searchPlaces(city, query, signal) {
  const result = await call('/api/places/search', { city, q: query }, signal);
  if (!Array.isArray(result.candidates)) throw Error('地点结果无法读取，请重新查询');
  result.candidates.forEach(rememberPlace);
  return result;
}
export async function placesAtPoint(city, point, signal) {
  const result = await call('/api/places/near-point', {city,point}, signal);
  result.candidates.forEach(rememberPlace);
  return result.candidates;
}
export async function fetchPlace(city, id, signal) {
  try {
    const result = await call('/api/places/detail', { city, id }, signal);
    if (result.place?.provider_id !== id) throw Error('地点详情与选中的地点不符，请重新查询');
    rememberPlace(result.place);
    return result;
  } catch (error) {
    if (!signal?.aborted) {
      if (failures.size >= 200) failures.delete(failures.keys().next().value);
      failures.set(`amap-${id}`, error.message || '地点位置加载失败，请重新查询');
    }
    throw error;
  }
}
