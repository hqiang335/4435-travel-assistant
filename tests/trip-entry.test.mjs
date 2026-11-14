import test from 'node:test';
import assert from 'node:assert/strict';
import { openLibrary, LIBRARY_KEY, LEGACY_KEY, writeSavedTrip } from '../public/demo/trip-store.js';
import { initial, createTrip } from '../public/demo/trip.js';
import { convertSampleTrip } from '../public/demo/trip-entry.js';
const storage = () => { const data = new Map(); return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }; };
test('first visit has no implicit trip or persistent sample', () => {
  const s = storage(); assert.deepEqual(openLibrary(s), { state: null, undo: null });
  assert.equal(s.getItem(LIBRARY_KEY), null); assert.equal(s.getItem(LEGACY_KEY), null);
  const trip = createTrip({ city: '成都', startDate: '2026-11-20', endDate: '2026-11-21' });
  writeSavedTrip(s, trip, null, null); assert.deepEqual(openLibrary(s).state, trip);
  assert.equal(trip.route_source, 'amap'); assert.equal(trip.activities.length, 0);
});
test('conversion requires all choices, preserves original, creates real dates without sample appointments or bills', () => {
  const original = initial(), before = JSON.stringify(original), mapping = {};
  assert.throws(() => convertSampleTrip(original, mapping, '2026-11-20'), /每个地点/);
  for (const ref of Object.values(original.place_refs)) mapping[ref.id] = ref.providerId ? { provider_id: ref.providerId, name: ref.name, city: '成都市', city_match: true } : 'skip';
  const next = convertSampleTrip(original, mapping, '2026-11-20');
  assert.equal(JSON.stringify(original), before); assert.notEqual(next.id, original.id);
  assert.equal(next.route_source, 'amap'); assert.equal(next.days[0].date, '2026-11-20');
  assert.ok(next.activities.length > 0); assert.ok(next.activities.every(a => !a.locked && !a.done && a.place.startsWith('amap-')));
  assert.deepEqual(next.paid, []); assert.deepEqual(next.expenses, []);
  mapping.tea.city = '杭州'; assert.throws(() => convertSampleTrip(original, mapping, '2026-11-20'), /每个地点/);
});
test('reading broken library never replaces it with a new sample', () => {
  const s=storage(); s.setItem(LIBRARY_KEY,'broken'); assert.throws(()=>openLibrary(s)); assert.equal(s.getItem(LIBRARY_KEY),'broken');
});
