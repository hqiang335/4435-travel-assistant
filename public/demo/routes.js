import { matrix } from './fixtures.js';
// Real route calls belong to the next package. Unknown stays unknown for new trips.
export function route(a, b, state) {
  const fixture = !state || state.route_source === 'fixture';
  const minutes = fixture ? (matrix[`${a.place}:${b.place}`] ?? null) : null;
  return { minutes, mode: minutes === null ? '未知' : minutes > 20 ? '公共交通' : '步行', fare: null, steps: null, source: fixture ? '自建合成 fixture · 2026-10-30' : '真实交通尚未接入' };
}
