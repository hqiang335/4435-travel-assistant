import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrip, placeReference, isTrip } from '../public/demo/trip.js';
import { schedule, validate, clone, proposal, costs } from '../public/demo/core.js';
import { rememberPlace, fetchPlace, placeFailure } from '../public/demo/places-client.js';
import { fetchRoute, clearRouteCache, rememberRoute } from '../public/demo/route-cache.js';
import { ensureRoutes } from '../public/demo/routing.js';
import { navigationUrl } from '../public/demo/navigation.js';
const result = (mode, minutes) => ({ ok: true, status: minutes === null ? 'no_route' : 'ok', alternatives: minutes === null ? [] : [{ mode, minutes, fare: null }], source: { expires_at: new Date(Date.now() + 300000).toISOString() } });
function trip() {
  clearRouteCache();
  const s = createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06', dayEnd: 1380 });
  for (let i = 0; i < 3; i++) {
    const p = { provider_id: 'F0000000' + i, name: '地点' + i, city: '杭州', city_code: '0571', location: { longitude: 120.1 + i / 100, latitude: 30.2 } };
    const ref = placeReference(p); s.place_refs[ref.id] = ref; rememberPlace(p); s.activities.push({ id: 'f' + i, place: ref.id, day: 1, duration: 60 });
  }
  return s;
}
const query = { city: '杭州', city_code: '0571', mode: 'auto', origin: '120.1,30.2', destination: '120.2,30.3', coordinate_system: 'GCJ-02', departure_at: '2026-11-06T10:00:00+08:00' };
test('automatic mode is sent to the shared route service and manual modes use their own cached query', async () => {
  for (const mode of ['auto', 'walking', 'cycling', 'transit', 'driving']) {
    clearRouteCache(); const calls = [];
    const r = await fetchRoute({ ...query, mode }, async url => { const requested = new URL(url, 'https://test').searchParams.get('mode'); calls.push(requested); return Response.json(result(requested==='auto'?'driving':requested, 80)); });
    assert.equal(r.alternatives[0].mode, mode === 'auto' ? 'driving' : mode);
    assert.deepEqual(calls, [mode]);
    await fetchRoute({ ...query, mode }, () => { throw Error('cached'); });
    assert.equal(calls.length, 1);
  }
});
test('a route query stops on quota/network failure and a synchronous fetch failure is retryable', async () => {
  clearRouteCache(); let calls = 0;
  const r = await fetchRoute(query, async () => { calls++; return Response.json({ ok: false, code: 'PROVIDER_RATE_LIMIT' }, { status: 429 }); });
  assert.equal(calls, 1); assert.equal(r.ok, false);
  clearRouteCache(); await fetchRoute({ ...query, mode: 'walking' }, () => { throw Error('sync failure'); });
  clearRouteCache(); const recovered = await fetchRoute({ ...query, mode: 'walking' }, async () => Response.json(result('walking', 15)));
  assert.equal(recovered.ok, true);
});
test('one missing leg names its cause downstream; later walking geometry still loads without inventing arrival time', async () => {
  const s = trip(); s.activities.forEach(a => a.travel_mode = 'walking'); let calls = 0;
  await ensureRoutes(s, { loadRoute: async q => { calls++; rememberRoute(q, result('walking', calls === 1 ? null : 8)); } });
  const rows = schedule(s, 1); assert.equal(calls, 2); assert.equal(rows[2].leg.minutes, 8); assert.equal(rows[2].start, null);
  assert.equal(rows[2].uncertainty_reason, '地点0 → 地点1 的交通未确定');
});
test('manual start and end define an editable plan, survive serialization and still reject impossible arrival', async () => {
  const s = trip(); s.activities.forEach(a => a.travel_mode = 'walking');
  await ensureRoutes(s, { loadRoute: async q => rememberRoute(q, result('walking', 10)) });
  s.activities[1].planned_start = 660; s.activities[1].duration = 90;
  assert.equal(isTrip(JSON.parse(JSON.stringify(s))), true);
  assert.deepEqual(schedule(s, 1).map(a => [a.start, a.end]), [[540, 600], [660, 750], [760, 820]]);
  assert.equal(s.activities[1].locked, undefined); assert.deepEqual(validate(s, s), []);
  const next = clone(s); next.activities[1].planned_start = 590;
  assert.ok(validate(next, s).some(x => x.includes('你设置的时间')));
  const frozen = clone(s); frozen.activities[0].locked = true; frozen.activities[0].fixed = 540;
  const change = clone(frozen); change.activities[0].duration = 65;
  assert.ok(validate(change, frozen).includes('已完成事项和锁定预约不可修改'));
});
test('long stays are limited by the actual day window and proposals expose a rest option only when one exists', () => {
  const s = trip(); s.activities = s.activities.slice(0, 1); s.activities[0].duration = 300;
  assert.deepEqual(validate(s, s), []);
  const p = proposal(s, 'f0', 240); assert.equal(p.rest, null); assert.deepEqual(p.errors, []);
  const n = clone(s); n.activities[0].duration = 900; assert.ok(validate(n, s).includes('活动超出当日可用时段'));
});
test('taxi group reference cost is divided among travelers', async () => {
  const s = trip(); s.activities = s.activities.slice(0, 2); s.activities[1].travel_mode = 'driving';
  await ensureRoutes(s, { loadRoute: async q => rememberRoute(q, { ...result('driving', 10), alternatives: [{ mode: 'driving', minutes: 10, fare: { currency: 'CNY', amount: 30, scope: 'group', kind: 'taxi_estimate' } }] }) });
  assert.equal(costs(s).transport, 15);
});
test('switching a paid transfer to walking removes its estimate without adding an unknown fare or changing actual expenses', async () => {
  const s = trip(); s.activities = s.activities.slice(0, 2);
  s.paid = [{name:'已付交通', amount:20, scope:'group'}];
  const paid = structuredClone(s.paid);
  s.activities[1].travel_mode = 'driving';
  await ensureRoutes(s, {loadRoute:async q => rememberRoute(q, {...result('driving',10), alternatives:[{mode:'driving',minutes:10,fare:{currency:'CNY',amount:30,scope:'group'}}]})});
  assert.equal(costs(s).transport, 15);
  for (const mode of ['walking', 'auto']) {
    s.activities[1].travel_mode = mode;
    // A pending manual walk is free before its route has returned, too.
    if (mode === 'walking') assert.equal(costs(s).unknown, 2);
    await ensureRoutes(s, {loadRoute:async q => rememberRoute(q, result('walking',18))});
    const c = costs(s);
    assert.equal(c.transport, 0); assert.deepEqual(c.transportItems, []);
    assert.equal(c.unknown, 2); assert.ok(c.unknownItems.every(i => !i.name.includes(' → ')));
    assert.equal(c.paid, 10); assert.deepEqual(s.paid, paid);
  }
  s.activities[1].travel_mode = 'driving';
  assert.equal(costs(s).transport, 15);
});
test('missing fares for cycling, transit and driving remain unknown', async () => {
  for (const mode of ['cycling', 'transit', 'driving']) {
    const s = trip(); s.activities = s.activities.slice(0, 2); s.activities[1].travel_mode = mode;
    await ensureRoutes(s, {loadRoute:async q => rememberRoute(q, result(mode,15))});
    const c = costs(s); assert.equal(c.unknown, 3);
    assert.equal(c.unknownItems.filter(i => i.reason === '交通参考费用未核验').length, 1);
  }
});
test('navigation has named endpoints, correct mode, coordinates and native handoff only on phones', () => {
  const from = { name: '灵隐寺', location: { longitude: 120.101406, latitude: 30.240826 } };
  const to = { name: '西园茶馆', location: { longitude: 120.15, latitude: 30.23 } };
  const desktop = new URL(navigationUrl(from, to, 'driving'));
  assert.equal(desktop.searchParams.get('from'), '120.101406,30.240826,灵隐寺'); assert.equal(desktop.searchParams.get('to'), '120.150000,30.230000,西园茶馆');
  assert.equal(desktop.searchParams.get('mode'), 'car'); assert.equal(desktop.searchParams.get('callnative'), '0');
  const phone = new URL(navigationUrl(from, to, 'subway', true)); assert.equal(phone.searchParams.get('mode'), 'bus'); assert.equal(phone.searchParams.get('callnative'), '1');
  const bicycle = new URL(navigationUrl(from, to, 'cycling', true));
  assert.equal(bicycle.searchParams.get('mode'), 'ride');
  assert.equal(bicycle.searchParams.get('callnative'), '1');
  assert.equal(navigationUrl(from, {}, 'walking'), null);
});
test('a failed POI lookup retains the actionable error, which clears on recovery', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ ok: false, message: '查询较频繁，请稍后再试' }, { status: 429 });
    await assert.rejects(fetchPlace('杭州', 'RATE00001'), /查询较频繁/);
    assert.equal(placeFailure('amap-RATE00001'), '查询较频繁，请稍后再试');
    rememberPlace({ provider_id: 'RATE00001', name: '地点', city: '杭州' });
    assert.equal(placeFailure('amap-RATE00001'), undefined);
  } finally { globalThis.fetch = original; }
});
test('POI client retries a transient QPS rejection once but does not retry an exhausted quota', async () => {
  const original = globalThis.fetch; let calls = 0;
  try {
    globalThis.fetch = async () => { calls++; return calls === 1 ? Response.json({ ok: false, retry_after_seconds: 1 }, { status: 429 }) : Response.json({ ok: true, place: { provider_id: 'RETRY00001', name: '地点', city: '杭州' } }); };
    await fetchPlace('杭州', 'RETRY00001'); assert.equal(calls, 2);
    calls = 0; globalThis.fetch = async () => { calls++; return Response.json({ ok: false, message: '配额已用完' }, { status: 429 }); };
    await assert.rejects(fetchPlace('杭州', 'QUOTA00001'), /配额已用完/); assert.equal(calls, 1);
  } finally { globalThis.fetch = original; }
});
