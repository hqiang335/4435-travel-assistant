import { matrix } from './fixtures.js';
import { routeQuery, cachedRoute } from './route-cache.js';
import { legPreference, selectedRoute, transportLabel } from './leg-transport.js';
import { livePlace, placeFailure } from './places-client.js';
export function route(a, b, state, departure) {
  const fixture = !state || state.route_source === 'fixture';
  if (fromSample(a, state) || fromSample(b, state)) {
    return { minutes: null, mode: '未知', fare: null, status: 'sample', message: '该路段含示例地点，未查询真实交通。' };
  }
  if (fixture) {
    const minutes = matrix[`${a.place}:${b.place}`] ?? null;
    return { minutes, mode: minutes === null ? '未知' : minutes > 20 ? '公共交通' : '步行', fare: null, steps: null, source: '自建合成 fixture · 2026-10-30' };
  }
  if(state.place_refs[a.place]?.provider==='pending'||state.place_refs[b.place]?.provider==='pending')return {minutes:null,mode:'待核验',status:'awaiting_place',message:'餐馆待定，选定餐馆后核验接驳',from_place:a.place,to_place:b.place};
  const query = routeQuery(state, a, b, departure), result = cachedRoute(query);
  const alternatives = result?.ok ? result.alternatives : [];
  const pref = legPreference(a,b,livePlace(a.place),livePlace(b.place));
  const chosen = selectedRoute(result,pref.choice);
  const mode = chosen?.mode || pref.mode;
  const positionsMissing = !livePlace(a.place)?.location || !livePlace(b.place)?.location;
  return { ...(chosen || {}), stale:!!result?.stale, refresh_failed:!!result?.refresh_failed, refresh_message:result?.refresh_message, minutes: chosen?.minutes ?? null, mode: transportLabel(chosen || {mode}), resolved_mode: mode, preference:pref.manual || b.route_from && b.route_from === a.id ? pref.mode : 'auto', query, from_place: a.place, to_place: b.place,
    alternatives, choice: chosen ? alternatives.indexOf(chosen) : 0, departure,
    status: !query ? 'missing_input' : !result ? 'pending' : !result.ok ? 'error' : result.status,
    message: !query ? (departure === null && !positionsMissing ? '前段时间未定，暂时无法查询公交。可以手动选择步行、骑行或打车。' : placeFailure(a.place) || placeFailure(b.place) || '地点位置还未加载，请重试') : result?.message || (result?.status === 'no_route' ? '高德暂未返回该方式的路线，可以切换方式或去高德查看。' : result?.status === 'incomplete' ? '路线缺少耗时，暂时无法估算到达时间' : null),
    selection_reason: result?.selection_reason,
    time_note: result?.time_note, unsupported_time: result?.unsupported_time,
    source: chosen?.source || result?.source || null };
}
function fromSample(activity, state) {
  const ref = state?.place_refs?.[activity.place];
  return ref?.provider === 'fixture' && ref.id.startsWith('sample-');
}
