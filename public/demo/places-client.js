const records = new Map();
export const livePlace = id => records.get(id);
export function rememberPlace(record) { records.set(`amap-${record.provider_id}`, record); return record; }
async function call(path, params, signal) {
  const response = await fetch(`${path}?${new URLSearchParams(params)}`, { cache: 'no-store', signal });
  const data = await response.json();
  if (!response.ok || !data.ok) throw Error(data.message || '地点服务暂时不可用，请稍后重试');
  return data;
}
export async function searchPlaces(city, query, signal) {
  const result = await call('/api/places/search', { city, q: query }, signal);
  result.candidates.forEach(rememberPlace);
  return result;
}
export async function fetchPlace(city, id, signal) {
  const result = await call('/api/places/detail', { city, id }, signal);
  if (result.place) rememberPlace(result.place);
  return result;
}
