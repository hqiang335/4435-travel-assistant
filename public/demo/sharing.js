import { newId } from './id.js';
import { isTrip } from './trip.js';

const pick = (object, keys) => Object.fromEntries(keys.filter(key => object[key] !== undefined).map(key => [key, object[key]]));
const activityFields = ['id', 'place', 'day', 'duration', 'done', 'start', 'locked', 'fixed', 'reason', 'planned_start', 'arrangement', 'parent_activity_id', 'travel_mode', 'route_choice'];
const placeFields = ['id', 'provider', 'providerId', 'city', 'coordinateSystem', 'name', 'kind', 'emoji', 'duration'];
const publicActivity = activity => ({ ...pick(activity, activityFields), ...(activity.arrangement ? {
  arrangement: pick(activity.arrangement, ['kind', 'event_time', 'latest_arrival', 'buffer_minutes']) } : {}) });
const publicDays = days => Array.isArray(days) ? days.map(d => pick(d, ['day', 'date', 'start', 'end'])) : [];

export function shareSnapshot(state, mode) {
  if (!['view', 'copy'].includes(mode) || !isTrip(state)) throw Error('无法分享这份行程');
  const used = new Set(state.activities.map(a => a.place));
  return { format: 'manxing-share', version: 1, mode, trip: {
    ...pick(state, ['city', 'title', 'party', 'timezone', 'currency', 'route_source', 'date_source']), days: publicDays(state.days),
    activities: state.activities.map(publicActivity),
    place_refs: Object.fromEntries(Object.entries(state.place_refs).filter(([id]) => used.has(id)).map(([id, p]) => [id, pick(p, placeFields)])),
  } };
}
export function restoreSharedTrip(envelope) {
  if (envelope?.format !== 'manxing-share' || envelope.version !== 1 || !['view', 'copy'].includes(envelope.mode) || !envelope.trip) throw Error('分享链接无效');
  const input = envelope.trip;
  // Rebuild from the allowlist even for received links; never import ledger data.
  const state = { ...pick(input, ['city', 'title', 'party', 'timezone', 'currency', 'route_source', 'date_source']), days: publicDays(input.days),
    schema: 2, id: newId(), version: 1, budget: 600, budget_scope: 'per_person_excluding_intercity', day: 1,
    activities: Array.isArray(input.activities) ? input.activities.map(publicActivity) : [],
    place_refs: Object.fromEntries(Object.entries(input.place_refs || {}).map(([id, p]) => [id, { ...pick(p, placeFields), cost: null }])),
    favorites: [], paid: [], expenses: [] };
  if (!isTrip(state)) throw Error('分享中的行程资料不完整或已损坏');
  return { state, mode: envelope.mode };
}
export function editableCopy(state) {
  const copy = restoreSharedTrip(shareSnapshot(state, 'copy')).state;
  copy.activities = copy.activities.map(a => {
    if (!a.done) return a;
    const { done, start, ...planned } = a;
    if (!planned.locked && !planned.arrangement && planned.planned_start === undefined) planned.planned_start = start;
    return planned;
  });
  return copy;
}
const toBase64 = bytes => {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export async function encodeShare(state, mode) {
  const bytes = new TextEncoder().encode(JSON.stringify(shareSnapshot(state, mode)));
  if (typeof CompressionStream === 'function') {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return 'z' + toBase64(new Uint8Array(await new Response(stream).arrayBuffer()));
  }
  return 'j' + toBase64(bytes);
}
export async function decodeShare(encoded) {
  if (typeof encoded !== 'string' || encoded.length > 250000 || !/^[jz][A-Za-z0-9_-]+$/.test(encoded)) throw Error('分享链接无效或过长');
  const raw = atob(encoded.slice(1).replace(/-/g, '+').replace(/_/g, '/'));
  let bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (encoded[0] === 'z') {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    const chunks = []; let size = 0;
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      size += value.length;
      if (size > 500000) { await reader.cancel(); throw Error('分享内容过大'); }
      chunks.push(value);
    }
    bytes = new Uint8Array(size); let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  }
  return restoreSharedTrip(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
}
