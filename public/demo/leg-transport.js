export const routeModes = ['walking', 'cycling', 'transit', 'subway', 'driving'];
export const walkingLookupMeters = 2500;
export function metersBetween(a,b) {
  if (!a?.location || !b?.location) return null;
  const rad=Math.PI/180, x=(b.location.longitude-a.location.longitude)*rad*Math.cos((a.location.latitude+b.location.latitude)*rad/2), y=(b.location.latitude-a.location.latitude)*rad;
  return Math.round(Math.hypot(x,y)*6371000);
}
const modeNames = {walking:'步行', cycling:'骑行', transit:'公共交通', subway:'地铁', driving:'打车／驾车', auto:'自动选择', fastest:'比较交通方式'};

export function isRailRide(step) {
  if (/地铁|轨道|轻轨|有轨电车/.test(step.type || '')) return true;
  if (/公交|公共汽车|巴士/.test(step.type || '')) return false;
  return /地铁|轨道交通|轻轨|有轨电车/.test((step.line || '').split(/[（(]/)[0]) && !/接驳|巴士/.test((step.line || '').split(/[（(]/)[0]);
}
export function transportLabel(route) {
  if (route?.mode === 'transit' && route.has_subway) {
    const rides = (route.steps || []).filter(s => s.mode === 'transit');
    return rides.some(s => !isRailRide(s)) ? '地铁＋公交' : '地铁';
  }
  return modeNames[route?.mode] || '交通';
}

export function fastestIndex(alternatives) {
  return (alternatives || []).reduce((best,r,i) =>
    Number.isFinite(r.minutes) && (best < 0 || r.minutes < alternatives[best].minutes) ? i : best,-1);
}

// A recommendation belongs to an ordered pair. A manual choice retains its existing semantics.
export function legPreference(from, to, fromPlace, toPlace) {
  const mode = to.travel_mode;
  // Early imports defaulted to walking. Reconsider long transfers, but respect a user's selected route.
  const legacyLongWalk = mode === 'walking' && to.route_choice == null && metersBetween(fromPlace,toPlace) > walkingLookupMeters;
  const manual = Boolean(mode && mode !== 'auto' && !to.route_from && !legacyLongWalk);
  const within = Boolean(from.id && to.parent_activity_id === from.id ||
    from.parent_activity_id && (to.id === from.parent_activity_id || to.parent_activity_id === from.parent_activity_id) ||
    fromPlace?.provider_id && toPlace?.parent_id === fromPlace.provider_id ||
    fromPlace?.parent_id && (fromPlace.parent_id === toPlace?.provider_id || fromPlace.parent_id === toPlace?.parent_id));
  const saved = manual || Boolean(to.route_from && to.route_from === from.id);
  return {mode: saved ? mode : within ? 'walking' : 'auto', choice: saved ? to.route_choice : undefined, manual, within};
}

export function selectedRoute(result, index) {
  const alternatives = result?.alternatives || [];
  const route = alternatives[index ?? result?.recommended_index ?? 0];
  return Number.isFinite(route?.minutes) ? route : alternatives.find(r => Number.isFinite(r.minutes));
}
