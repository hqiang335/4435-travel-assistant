import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrip, placeReference } from '../public/demo/trip.js';
import { clone, schedule, validate } from '../public/demo/core.js';
import { rememberPlace } from '../public/demo/places-client.js';
import { clearRouteCache, rememberRoute, fetchRoute } from '../public/demo/route-cache.js';
import { ensureRoutes } from '../public/demo/routing.js';
import {withAcceptedTimetable} from '../public/demo/accepted-timetable.js';
function trip() {
  clearRouteCache();
  const s = createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06', dayEnd: 1440 });
  for (let i = 1; i <= 4; i++) {
    const p = { provider_id: 'B00000000' + i, name: '站' + i, city: '杭州', city_code: '0571', location: { longitude: 120 + i / 100, latitude: 30.2 } };
    const ref = placeReference(p); s.place_refs[ref.id] = ref; rememberPlace(p);
    s.activities.push({ id: 'a' + i, place: ref.id, day: 1, duration: 60, travel_mode: 'transit' });
  }
  return s;
}
function result(minutes = 20) { return { ok: true, status: 'ok', alternatives: [{ minutes, mode: 'transit', polylines: [], fare: null }], source: { expires_at: new Date(Date.now() + 300000).toISOString() } }; }
test('accepted transfer allowances survive reload and changing traffic while live validation and subsequent edits use current routes',async()=>{
  const s=trip();
  s.activities[2].locked=true;s.activities[2].fixed=700;
  await ensureRoutes(s,{loadRoute:async q=>rememberRoute(q,result(20))});
  const first=schedule(s,1);
  const accepted=withAcceptedTimetable(s,first.map(a=>({...a,leg:a.leg&&{mode:a.leg.resolved_mode,minutes:a.leg.minutes}})),[1]);
  const restored=JSON.parse(JSON.stringify(accepted));
  assert.doesNotMatch(JSON.stringify(restored.accepted_timetables),/polylines|coordinates|expires_at/);
  clearRouteCache();
  assert.deepEqual(schedule(restored,1).map(r=>r.start),first.map(r=>r.start));
  await ensureRoutes(restored,{loadRoute:async q=>rememberRoute(q,result(27))});
  const rows=schedule(restored,1);
  assert.deepEqual(rows.map(r=>r.start),[540,620,700,780]);
  assert.equal(rows[1].leg.minutes,27);assert.equal(rows[1].leg.planned.minutes,20);
  assert.ok(rows[2].conflict);assert.ok(validate(restored,restored).some(e=>e.includes('晚于固定时间')));
  restored.activities[0].duration=75;
  assert.equal(schedule(restored,1)[1].leg.planned,undefined);
});
test('sequential route requests use computed finish times; duration edit only refetches affected transit legs', async () => {
  const s = trip(), calls = [];
  const loadRoute = async q => { if (q) { const { cachedRoute } = await import('../public/demo/route-cache.js'); if (!cachedRoute(q)) { calls.push(q); rememberRoute(q, result()); } } };
  await ensureRoutes(s, { loadRoute });
  assert.deepEqual(schedule(s, 1).map(a => a.start), [540, 620, 700, 780]);
  assert.deepEqual(calls.map(q => q.departure_at.slice(11, 16)), ['10:00', '11:20', '12:40']);
  const before = clone(s); s.activities[1].duration += 45; const count = calls.length;
  await ensureRoutes(s, { loadRoute });
  assert.equal(calls.length - count, 2); assert.deepEqual(schedule(s, 1).map(a => a.start), [540, 620, 745, 825]);
  assert.equal(before.activities[1].duration, 60);
});
test('unknown leg propagates until fixed time anchor; protected appointment is never moved', async () => {
  const s = trip(); s.activities[2] = { ...s.activities[2], locked: true, fixed: 900, reason: '预约' };
  const calls = [];
  await ensureRoutes(s, { loadRoute: async q => { calls.push(q); rememberRoute(q, calls.length === 1 ? { ok: true, status: 'no_route', alternatives: [] } : result()); } });
  const rows = schedule(s, 1);
  assert.equal(rows[1].start, null); assert.equal(rows[2].start, 900); assert.equal(rows[2].uncertain, true); assert.equal(rows[3].start, 980);
  assert.equal(calls.length, 2, 'unknown departure is not guessed; fixed anchor permits next leg');
});
test('real transport duration detects lateness and completed/locked fields stay protected', async () => {
  const s = trip(); s.activities[2] = { ...s.activities[2], locked: true, fixed: 700, reason: '预约' };
  await ensureRoutes(s, { loadRoute: async q => rememberRoute(q, result(45)) });
  assert.ok(validate(s, s).some(e => e.includes('晚于固定时间')));
  assert.equal(s.activities[2].fixed, 700);
  const n = clone(s); n.activities[2].fixed = 900;
  assert.ok(validate(n, s).includes('已完成事项和锁定预约不可修改'));
});
test('walking geometry can be reused at a new departure, while transit and date changes must query again', async () => {
  const s = trip(); s.activities.forEach(a => a.travel_mode = 'walking');
  let calls = 0;
  const loadRoute = async q => fetchRoute(q, async () => { calls++; return Response.json(result()); });
  await ensureRoutes(s, { loadRoute }); assert.equal(calls, 3);
  s.activities[0].duration += 30; await ensureRoutes(s, { loadRoute }); assert.equal(calls, 3);
  s.activities[1].travel_mode = 'transit'; await ensureRoutes(s, { loadRoute }); assert.equal(calls, 4);
  s.days[0].date = '2026-11-07'; await ensureRoutes(s, { loadRoute }); assert.equal(calls, 5);
});
test('overlapping requests coalesce and ephemeral transport results never enter the saved state', async () => {
  const s = trip(), before = JSON.stringify(s); let calls = 0;
  const loadRoute = q => fetchRoute(q, async () => { calls++; await new Promise(r => setTimeout(r, 5)); return Response.json(result()); });
  await Promise.all([ensureRoutes(s, { loadRoute }), ensureRoutes(s, { loadRoute })]);
  assert.equal(calls, 3); assert.equal(JSON.stringify(s), before);
});
test('expired responses and cancellation cannot authorize stale transport', async () => {
  const s = trip(), controller = new AbortController(); controller.abort();
  await assert.rejects(ensureRoutes(s, { signal: controller.signal }), { name: 'AbortError' });
  await ensureRoutes(s, { loadRoute: async q => rememberRoute(q, { ...result(), source: { expires_at: '2020-01-01T00:00:00Z' } }) });
  assert.equal(schedule(s, 1)[1].start, null);
});
test('reordering, removing and moving across days query the new adjacent OD instead of reusing an old matrix', async () => {
  const s = trip(), calls = [];
  const loadRoute = async q => { const { cachedRoute } = await import('../public/demo/route-cache.js'); if (!cachedRoute(q)) { calls.push(q); rememberRoute(q, result(15)); } };
  await ensureRoutes(s, { loadRoute }); const count = calls.length;
  [s.activities[1], s.activities[2]] = [s.activities[2], s.activities[1]];
  await ensureRoutes(s, { loadRoute });
  assert.equal(calls.length - count, 3); assert.equal(calls[count].destination, '120.030000,30.200000');
  s.activities.splice(1, 1); const removed = calls.length;
  await ensureRoutes(s, { loadRoute });
  assert.equal(calls.length - removed, 1); assert.deepEqual(schedule(s, 1).map(a => a.start), [540, 615, 690]);
  s.days.push({ day: 2, date: '2026-11-07', start: 780, end: 1080 });
  s.activities[1].day = 2; s.activities[2].day = 2; const moved = calls.length;
  await ensureRoutes(s, { loadRoute });
  assert.equal(calls.length - moved, 1); assert.equal(calls.at(-1).departure_at, '2026-11-07T14:00:00+08:00');
  assert.deepEqual(schedule(s, 2).map(a => a.start), [780, 855]);
});
