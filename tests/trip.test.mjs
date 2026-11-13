import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyInitial } from '../public/demo/fixtures.js';
import { createTrip, initial, isTrip, migrateTrip, placeReference } from '../public/demo/trip.js';
import { clone, schedule, validate } from '../public/demo/core.js';
import { openLibrary, writeSavedTrip, readSavedTrip, listSavedTrips, LEGACY_KEY, LIBRARY_KEY } from '../public/demo/trip-store.js';

function storage() { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) }; }
test('migration preserves a previously edited v1 plan, its version, and its one undo; original keys stay intact', () => {
  const store = storage(), legacy = legacyInitial(); legacy.version = 29; legacy.activities[1].duration = 135;
  store.setItem(LEGACY_KEY, JSON.stringify(legacy));
  const old = clone(legacy); old.activities[1].duration = 90;
  store.setItem(LEGACY_KEY + '-undo', JSON.stringify({ expected: 29, state: old }));
  const { state, undo } = openLibrary(store);
  assert.equal(state.schema, 2); assert.equal(state.version, 29); assert.equal(state.activities[1].duration, 135);
  assert.equal(undo.state.activities[1].duration, 90); assert.equal(undo.state.id, state.id);
  assert.deepEqual(JSON.parse(store.getItem(LEGACY_KEY)), legacy);
  assert.deepEqual(openLibrary(store).state, state);
});
test('empty v1 plan migrates as empty; missing or corrupt data is never silently overwritten', () => {
  const store = storage(), legacy = legacyInitial(true); legacy.paid = []; legacy.version = 7;
  store.setItem(LEGACY_KEY, JSON.stringify(legacy));
  assert.equal(openLibrary(store).state.activities.length, 0);
  const broken = storage(); broken.setItem(LEGACY_KEY, '{invalid');
  assert.throws(() => openLibrary(broken)); assert.equal(broken.getItem(LEGACY_KEY), '{invalid'); assert.equal(broken.getItem(LIBRARY_KEY), null);
  const malformed = { schema: 1, active_id: 'wrong-key', trips: { 'wrong-key': initial() }, undos: {} };
  broken.setItem(LIBRARY_KEY, JSON.stringify(malformed));
  assert.throws(() => openLibrary(broken));
  assert.deepEqual(JSON.parse(broken.getItem(LIBRARY_KEY)), malformed);
});
test('Chengdu two days, Hangzhou one day and Nanjing three days survive save and reload without replacing earlier trips', () => {
  const store = storage(), chengdu = openLibrary(store).state;
  for (const [city, end] of [['杭州', '2026-11-06'], ['南京', '2026-11-08']]) {
    const trip = createTrip({ city, startDate: '2026-11-06', endDate: end, party: 3 });
    writeSavedTrip(store, trip, null, null);
    assert.deepEqual(openLibrary(store).state, trip);
  }
  assert.deepEqual(listSavedTrips(store).map(t => [t.city, t.days.length]), [['成都', 2], ['杭州', 1], ['南京', 3]]);
  assert.deepEqual(readSavedTrip(store, chengdu.id), chengdu);
});
test('daily windows control scheduling, including first/last half-days; locked late events are rejected', () => {
  const s = createTrip({ city: '南京', startDate: '2026-11-06', endDate: '2026-11-08', firstDayStart: 780, lastDayEnd: 720 });
  s.place_refs.test = { id: 'test', name: '自建测试活动', city: '南京', provider: 'fixture', providerId: null, coordinateSystem: 'GCJ-02', cost: null };
  s.activities.push({ id: 'a', place: 'test', day: 1, duration: 60 }, { id: 'b', place: 'test', day: 3, duration: 60 });
  assert.equal(schedule(s, 1)[0].start, 780); assert.equal(schedule(s, 3)[0].start, 540);
  const n = clone(s); n.activities[1].locked = true; n.activities[1].fixed = 710;
  assert.ok(validate(n, s, false).includes('活动超出当日可用时段'));
});
test('invalid dates, backwards ranges and windows cannot create an apparently valid trip', () => {
  assert.throws(() => createTrip({ city: '杭州', startDate: '2026-02-30', endDate: '2026-03-01' }));
  assert.throws(() => createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-05' }));
  assert.throws(() => createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06', firstDayStart: 780, lastDayEnd: 720 }));
  const bad = initial(); bad.id = '__proto__'; assert.equal(isTrip(bad), false);
});
test('selected POI references persist without provider photos, ratings or full detail blobs', () => {
  const ref = placeReference({ provider_id: 'B012345678', city: '杭州市', name: '测试地点', rating: 4.5, address: 'address', location: { longitude: 120, latitude: 30 }, photos: [{ url: 'https://test.example/photo' }] }, '杭州');
  assert.equal(ref.city, '杭州'); assert.equal(ref.coordinateSystem, 'GCJ-02');
  for (const key of ['rating', 'address', 'photos', 'location']) assert.equal(Object.hasOwn(ref, key), false);
});
test('saving an old tab refuses to overwrite a newer trip and preserves other trips', () => {
  const store = storage(), s = openLibrary(store).state, next = clone(s); next.version++;
  writeSavedTrip(store, next, { state: s, expected: next.version }, s.version);
  const stale = clone(s); stale.version += 2;
  assert.throws(() => writeSavedTrip(store, stale, null, s.version), /VERSION_CONFLICT/);
  assert.equal(readSavedTrip(store, s.id).version, next.version);
  const other = createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06' }); writeSavedTrip(store, other, null, null);
  const update = clone(next); update.version++;
  writeSavedTrip(store, update, null, next.version);
  assert.deepEqual(readSavedTrip(store, other.id), other);
});
test('quota failure leaves the previously saved library unchanged', () => {
  const store = storage(), s = openLibrary(store).state, raw = store.getItem(LIBRARY_KEY);
  store.setItem = () => { throw Error('QuotaExceededError'); };
  const next = clone(s); next.version++;
  assert.throws(() => writeSavedTrip(store, next, null, s.version), /QuotaExceeded/);
  assert.equal(store.getItem(LIBRARY_KEY), raw);
});

// Phone previews use plain LAN HTTP, where randomUUID may not be exposed.
test('LAN-generated IDs preserve unique valid trip identity without randomUUID', async () => {
  const { newId } = await import('../public/demo/id.js');
  const source = { getRandomValues: values => globalThis.crypto.getRandomValues(values) };
  const ids = new Set(Array.from({ length: 50 }, () => newId(source)));
  assert.equal(ids.size, 50);
  for (const id of ids) assert.match(id, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
