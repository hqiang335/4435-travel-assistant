import test from 'node:test';
import assert from 'node:assert/strict';
import { openLibrary, LIBRARY_KEY, LEGACY_KEY, writeSavedTrip, deleteSavedTrips, readHistoryStatus } from '../public/demo/trip-store.js';
import { initial, createTrip } from '../public/demo/trip.js';
import { convertSampleTrip } from '../public/demo/trip-entry.js';
import {tripDatesLabel} from '../public/demo/trip-library.js';
import {legacyInitial} from '../public/demo/fixtures.js';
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

test('library shows one date, an actual range, and unambiguous years', () => {
  const label=(a,b)=>tripDatesLabel(createTrip({city:'杭州',startDate:a,endDate:b}),'2026');
  assert.equal(label('2026-12-01','2026-12-01'),'12月1日');
  assert.equal(label('2026-11-30','2026-12-02'),'11月30日至12月2日');
  assert.equal(label('2026-12-30','2027-01-02'),'2026年12月30日至2027年1月2日');
  assert.equal(label('2027-01-01','2027-01-02'),'2027年1月1日至1月2日');
  assert.equal(tripDatesLabel(initial()),'出行日期待确认');
});
test('deletion validates the entire selection and the surviving trip keeps its history', async () => {
  const s=storage(), make=()=>createTrip({city:'杭州',startDate:'2026-12-01',endDate:'2026-12-01'});
  const a=make(), b=make(), c=make();
  for(const trip of [a,b,c])writeSavedTrip(s,trip,null);
  const updated={...b,version:2,budget:900};
  writeSavedTrip(s,updated,1);
  const before=s.getItem(LIBRARY_KEY);
  await assert.rejects(async()=>deleteSavedTrips(s,[a,b]),/VERSION_CONFLICT/);
  assert.equal(s.getItem(LIBRARY_KEY),before);
  const full={getItem:s.getItem,setItem(){throw Error('quota');}};
  await assert.rejects(async()=>deleteSavedTrips(full,[a,c]),/quota/);
  assert.equal(s.getItem(LIBRARY_KEY),before);
  await deleteSavedTrips(s,[a,c]);
  assert.deepEqual(openLibrary(s).state,updated);
  assert.deepEqual(readHistoryStatus(s,b.id),{canUndo:true,canRedo:false});
  assert.deepEqual(Object.keys(JSON.parse(s.getItem(LIBRARY_KEY)).histories),[b.id]);
  await assert.rejects(async()=>writeSavedTrip(s,{...a,version:2},1),/VERSION_CONFLICT/);
});
test('deleting the last migrated trip leaves an empty library after refresh', async () => {
  const s=storage();s.setItem(LEGACY_KEY,JSON.stringify(legacyInitial()));
  const legacy=openLibrary(s).state;
  await deleteSavedTrips(s,[legacy]);
  assert.deepEqual(openLibrary(s),{state:null,undo:null});
  assert.deepEqual(openLibrary(s),{state:null,undo:null});
  assert.ok(s.getItem(LEGACY_KEY));
});
