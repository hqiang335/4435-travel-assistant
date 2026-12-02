import {detachLegacyMeals} from './pending-meals.js';
import { clone, isTrip, migrateTrip } from './trip.js';
export const LIBRARY_KEY = 'manxing-trips-v2';
export const LEGACY_KEY = 'manxing-prototype-v1';
export const HISTORY_LIMIT = 50;
function read(storage) {
  const raw = storage.getItem(LIBRARY_KEY);
  if (!raw) return { schema: 1, active_id: null, trips: {}, undos: {} };
  const data = JSON.parse(raw);
  const dictionary = value => value && typeof value === 'object' && !Array.isArray(value);
  if (data?.schema !== 1 || !dictionary(data.trips) || !dictionary(data.undos) ||
      !Object.entries(data.trips).every(([id, trip]) => id === trip?.id && isTrip(trip)) ||
      (data.active_id !== null && !Object.hasOwn(data.trips, data.active_id))) throw Error('保存资料无法读取，请先导出备份再处理');
  let migrated=false;
  for(const [id,t] of Object.entries(data.trips)){const next=detachLegacyMeals(t);if(next!==t){
      const history=historyFor(data,t),convert=stack=>{let cursor=t;const result=[];for(const step of stack.slice().reverse()){const prior=restore(cursor,step,step.version);result.unshift(stepBetween(detachLegacyMeals(cursor),detachLegacyMeals(prior)));cursor=prior;}return result;};
      data.histories??={};data.histories[id]={expected:next.version,past:convert(history.past),future:convert(history.future)};delete data.undos[id];
      data.trips[id]=next;migrated=true;
    }}
  if(migrated)storage.setItem(LIBRARY_KEY,JSON.stringify(data));
  return data;
}
export function openLibrary(storage) {
  const library = read(storage);
  if (!Object.keys(library.trips).length) {
    // An intentionally empty library has already completed legacy migration.
    if (storage.getItem(LIBRARY_KEY) !== null) return { state: null, undo: null };
    const raw = storage.getItem(LEGACY_KEY);
    if (!raw) return { state: null, undo: null };
    const state = migrateTrip(JSON.parse(raw));
    library.trips[state.id] = state;
    library.active_id = state.id;
    try {
      const old = JSON.parse(storage.getItem(LEGACY_KEY + '-undo'));
      if (old?.expected === state.version) {
        const previous = migrateTrip(old.state); previous.id = state.id;
        library.undos[state.id] = { state: previous, expected: state.version };
      }
    } catch { /* An invalid undo must not prevent access to the current valid plan. */ }
    // Legacy keys remain untouched as a recovery copy.
    storage.setItem(LIBRARY_KEY, JSON.stringify(library));
  }
  const state = library.trips[library.active_id] || Object.values(library.trips)[0];
  return { state: clone(state), undo: previousUndo(library, state) };
}
export function readSavedTrip(storage, id) { const lib = read(storage); return lib.trips[id] ? clone(lib.trips[id]) : null; }
export function listSavedTrips(storage) { return Object.values(read(storage).trips).map(clone); }

// The active tab selection stays on this device. A saved itinerary and the
// undo/redo history that describes this version travel as one document.
function tripDocument(lib,id) {
  const trip=lib.trips[id];
  if(!trip)return null;
  const history=lib.histories?.[id],undo=lib.undos[id];
  return {trip,...(history?.expected===trip.version?{history}:{}),...(undo?.expected===trip.version?{undo}:{})};
}
export function tripDocuments(storage) {
  openLibrary(storage);
  const lib=read(storage);
  return Object.fromEntries(Object.keys(lib.trips).map(id=>['trip:'+id,tripDocument(lib,id)]));
}
export function applySyncedTrips(storage,changes,expected,equal) {
  return withLibraryLock(()=>{
    const lib=read(storage),applied=[],skipped=[];
    for(const [key,doc] of Object.entries(changes)) {
      const id=key.slice(5),current=tripDocument(lib,id);
      if(equal(current,doc))continue;
      if(!equal(current,expected[key]??null)){skipped.push(key);continue;}
      if(doc && (doc.trip.id!==id||!isTrip(doc.trip)))throw Error('云端行程字段无效');
      if(doc)lib.trips[id]=doc.trip;else delete lib.trips[id];
      if(doc?.history)(lib.histories??={})[id]=doc.history;else if(lib.histories)delete lib.histories[id];
      if(doc?.undo)lib.undos[id]=doc.undo;else delete lib.undos[id];
      applied.push(key);
    }
    if(applied.length){
      if(!Object.hasOwn(lib.trips,lib.active_id))lib.active_id=Object.keys(lib.trips).at(-1)??null;
      storage.setItem(LIBRARY_KEY,JSON.stringify(lib));
    }
    return {applied,skipped};
  });
}

// Keep only changed trip fields. Active proposals travel with the itinerary
// they describe; the increasing revision prevents a stale proposal replay.
function stepBetween(from, to) {
  const fields = {}, remove = [];
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (key === 'id' || key === 'version') continue;
    if (!Object.hasOwn(to, key)) remove.push(key);
    else if (JSON.stringify(from[key]) !== JSON.stringify(to[key])) fields[key] = to[key];
  }
  return { fields, remove, version: to.version };
}
function restore(trip, step, version) {
  const restored = { ...trip, ...step.fields, version };
  for (const key of step.remove) delete restored[key];
  if (restored.id !== trip.id || !isTrip(restored)) throw Error('历史记录无法读取，已保留当前行程');
  return restored;
}
function historyFor(lib, trip) {
  const saved = lib.histories?.[trip.id];
  if (saved?.expected === trip.version && Array.isArray(saved.past) && Array.isArray(saved.future)) return saved;
  const old = lib.undos[trip.id];
  const past = old?.expected === trip.version && old.state?.id === trip.id && isTrip(old.state)
    ? [stepBetween(trip, old.state)] : [];
  return { expected: trip.version, past, future: [] };
}
function availability(history) {
  return { canUndo: history.past.length > 0, canRedo: history.future.length > 0 };
}
export function readHistoryStatus(storage, id) {
  const lib = read(storage), trip = lib.trips[id];
  return trip ? availability(historyFor(lib, trip)) : { canUndo: false, canRedo: false };
}
function previousUndo(lib, trip) {
  if (!trip) return null;
  const step = historyFor(lib, trip).past.at(-1);
  return step ? { state: restore(trip, step, step.version), expected: trip.version } : null;
}
export function readSavedUndo(storage, id) { const lib = read(storage); return previousUndo(lib, lib.trips[id]); }
function persist(storage, lib, trip, history) {
  lib.trips[trip.id] = trip;
  lib.histories ??= {};
  lib.histories[trip.id] = { ...history, expected: trip.version };
  delete lib.undos[trip.id];
  // A failed write leaves both the previous trip and both stacks intact.
  storage.setItem(LIBRARY_KEY, JSON.stringify(lib));
  return availability(history);
}
// Older callers supplied a single undo snapshot as argument three. The saved
// trip is the source of truth for every edit, including those callers.
export function writeSavedTrip(storage, state, versionOrLegacyUndo, expectedVersion = versionOrLegacyUndo) {
  if (!isTrip(state)) throw Error('行程字段无效，未覆盖已保存资料');
  const lib = read(storage), previous = lib.trips[state.id];
  if ((previous && previous.version !== expectedVersion) || (!previous && expectedVersion !== null)) throw Error('VERSION_CONFLICT');
  if (!previous && Object.keys(lib.trips).length >= 20) throw Error('此浏览器已保存 20 份行程，可在「我的行程」中删除不再需要的行程。');
  const history = previous ? historyFor(lib, previous) : { past: [], future: [] };
  if (previous) {
    const step = stepBetween(state, previous);
    if (step.remove.length || Object.keys(step.fields).length) {
      if (state.version <= previous.version) throw Error('VERSION_CONFLICT');
      history.past.push(step);
      if (history.past.length > HISTORY_LIMIT) history.past.shift();
      history.future = [];
    } else if (state.version < previous.version) throw Error('VERSION_CONFLICT');
  }
  lib.active_id = state.id;
  return persist(storage, lib, state, history);
}
function withLibraryLock(write) {
  return globalThis.navigator?.locks ? navigator.locks.request('manxing-trip-library', async () => write()) : write();
}
export function deleteSavedTrips(storage, targets) {
  return withLibraryLock(() => {
    const lib = read(storage);
    // Validate every displayed version before writing any part of the batch.
    for (const {id, version} of targets) {
      if (!Object.hasOwn(lib.trips, id) || lib.trips[id].version !== version) throw Error('VERSION_CONFLICT');
    }
    for (const {id} of targets) {
      delete lib.trips[id];
      delete lib.undos[id];
      if (lib.histories) delete lib.histories[id];
    }
    if (!Object.hasOwn(lib.trips, lib.active_id)) lib.active_id = Object.keys(lib.trips).at(-1) ?? null;
    storage.setItem(LIBRARY_KEY, JSON.stringify(lib));
    return lib.active_id;
  });
}
export async function writeSavedTripCoordinated(storage, state, versionOrLegacyUndo, expectedVersion = versionOrLegacyUndo) {
  const next = clone(state);
  return withLibraryLock(() => writeSavedTrip(storage, next, expectedVersion));
}
export async function moveTripHistory(storage, id, direction, expectedVersion) {
  if (direction !== 'undo' && direction !== 'redo') throw Error('未知的历史操作');
  return withLibraryLock(() => {
    const lib = read(storage), current = lib.trips[id];
    if (!current || current.version !== expectedVersion) throw Error('VERSION_CONFLICT');
    const history = historyFor(lib, current);
    const [source, destination] = direction === 'undo' ? [history.past, history.future] : [history.future, history.past];
    const step = source.pop();
    if (!step) return null;
    const state = restore(current, step, current.version + 1);
    destination.push(stepBetween(state, current));
    return { state, history: persist(storage, lib, state, history) };
  });
}
