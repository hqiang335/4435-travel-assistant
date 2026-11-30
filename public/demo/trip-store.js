import { withoutLocks } from './activity-policy.js';
import { clone, isTrip, migrateTrip } from "./trip.js";
export const LIBRARY_KEY = 'manxing-trips-v2';
export const LEGACY_KEY = 'manxing-prototype-v1';
function read(storage) {
  const raw = storage.getItem(LIBRARY_KEY);
  if (!raw) return { schema: 1, active_id: null, trips: {}, undos: {} };
  const data = JSON.parse(raw);
  const dictionary = value => value && typeof value === 'object' && !Array.isArray(value);
  if (data?.schema !== 1 || !dictionary(data.trips) || !dictionary(data.undos) ||
      !Object.entries(data.trips).every(([id, trip]) => id === trip?.id && isTrip(trip)) ||
      (data.active_id !== null && !Object.hasOwn(data.trips, data.active_id))) throw Error('保存资料无法读取，请先导出备份再处理');
  for (const [id, trip] of Object.entries(data.trips)) data.trips[id] = withoutLocks(trip);
  for (const undo of Object.values(data.undos)) if (undo?.state && isTrip(undo.state)) undo.state = withoutLocks(undo.state);
  return data;
}
export function openLibrary(storage) {
  const library = read(storage);
  if (!Object.keys(library.trips).length) {
    if (library.initialized) return { state: null, undo: null };
    const raw = storage.getItem(LEGACY_KEY);
    if (!raw) return { state: null, undo: null };
    const state = withoutLocks(migrateTrip(JSON.parse(raw)));
    library.trips[state.id] = state;
    library.active_id = state.id;
    library.initialized = true;
    try {
      const old = JSON.parse(storage.getItem(LEGACY_KEY + '-undo'));
      if (old?.expected === state.version) {
        const previous = withoutLocks(migrateTrip(old.state)); previous.id = state.id;
        library.undos[state.id] = { state: previous, expected: state.version };
      }
    } catch { /* An invalid undo must not prevent access to the current valid plan. */ }
    // Legacy keys remain untouched as a recovery copy.
    storage.setItem(LIBRARY_KEY, JSON.stringify(library));
  }
  const state = library.trips[library.active_id] || Object.values(library.trips)[0];
  const undo = library.undos[state.id];
  return { state: clone(state), undo: undo?.expected === state.version && isTrip(undo.state) ? clone(undo) : null };
}
export function readSavedTrip(storage, id) { const lib = read(storage); return lib.trips[id] ? clone(lib.trips[id]) : null; }
export function listSavedTrips(storage) { return Object.values(read(storage).trips).map(clone); }
export function readSavedUndo(storage, id) { const lib = read(storage); return lib.undos[id] ? clone(lib.undos[id]) : null; }
export function writeSavedTrip(storage, state, undo, expectedVersion) {
  if (!isTrip(state)) throw Error('行程字段无效，未覆盖已保存资料');
  const lib = read(storage), previous = lib.trips[state.id];
  if ((previous && previous.version !== expectedVersion) || (!previous && expectedVersion !== null)) throw Error('VERSION_CONFLICT');
  if (!previous && Object.keys(lib.trips).length >= 20) throw Error('此设备已有 20 份行程，请先导出备份');
  lib.trips[state.id] = clone(state); lib.active_id = state.id;
  lib.initialized = true;
  if (undo?.expected === state.version && isTrip(undo.state) && undo.state.id === state.id) lib.undos[state.id] = clone(undo);
  else delete lib.undos[state.id];
  // One complete library write; do not mutate storage if serialization or quota fails.
  storage.setItem(LIBRARY_KEY, JSON.stringify(lib));
}
// All application writers share this lock, including manual edits and active-trip switches.
// The synchronous function remains the transaction body and the storage adapter for unit tests.
export async function writeSavedTripCoordinated(storage,state,undo,expectedVersion) {
  const next=clone(state), previousUndo=undo?clone(undo):null;
  const write=()=>writeSavedTrip(storage,next,previousUndo,expectedVersion);
  if(globalThis.navigator?.locks) return navigator.locks.request('manxing-trip-library',write);
  return write();
}
export function removeSavedTrip(storage, id, expectedVersion) {
  const lib = read(storage), trip = lib.trips[id];
  if (!trip || trip.version !== expectedVersion) throw Error('VERSION_CONFLICT');
  delete lib.trips[id];
  delete lib.undos[id];
  if (lib.active_id === id) lib.active_id = Object.keys(lib.trips)[0] || null;
  lib.initialized = true;
  storage.setItem(LIBRARY_KEY, JSON.stringify(lib));
}
