import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRouteRequest, normalizeRoutes, get_routes } from '../lib/route-service.mjs';
const env = { AMAP_WEB_SERVICE_KEY: 'unit-test-private-key' };
const query = { city: '杭州', city_code: '0571', mode: 'transit', origin: '120.1,30.2', destination: '120.2,30.3', coordinate_system: 'GCJ-02', departure_at: '2026-11-06T10:25:00+08:00' };
const request = (overrides = {}, options) => new Request('https://app.test/api/routes?' + new URLSearchParams({ ...query, ...overrides }), options);
const walk = { status: '1', route: { paths: [{ distance: '1200', cost: { duration: '901' }, steps: [{ instruction: '向北步行', step_distance: '1200', polyline: '120.1,30.2;120.2,30.3' }] }] } };
const bus = name => ({ name, departure_stop: { name: '上车站' }, arrival_stop: { name: '下车站' }, cost: { duration: '300' }, via_num: '3', polyline: { polyline: '120.1,30.2;120.2,30.3' } });
const transit = { status: '1', route: { transits: [{ cost: { duration: '1861', transit_fee: '4.0' }, walking_distance: '600', segments: [{ bus: { buslines: [bus('1路(起点--终点)'), bus('备用线路')] } }, { bus: { buslines: [bus('2路(东站--西站)')] }, exit: { name: 'C口' } }] }] } };
test('v5 walking requests duration and polyline, retains unsupported departure-time semantics', async () => {
  const r = await handleRouteRequest(request({ mode: 'walking', key: 'attacker' }), env, async (url, opts) => {
    const u = new URL(url); assert.equal(u.origin, 'https://restapi.amap.com'); assert.equal(u.pathname, '/v5/direction/walking');
    assert.equal(u.searchParams.get('key'), env.AMAP_WEB_SERVICE_KEY); assert.equal(u.searchParams.get('show_fields'), 'cost,polyline'); assert.equal(opts.redirect, 'manual');
    return Response.json(walk);
  });
  const d = await r.json(); assert.equal(d.alternatives[0].minutes, 16); assert.equal(d.unsupported_time, true);
  assert.equal(d.alternatives[0].polylines[0].points.length, 2); assert.equal(r.headers.get('Cache-Control'), 'no-store');
  assert.ok(!JSON.stringify(d).includes(env.AMAP_WEB_SERVICE_KEY));
});
test('v5 transit sends actual departure, includes transfers and preserves missing exits', async () => {
  const d = await (await handleRouteRequest(request(), env, async url => {
    const u = new URL(url); assert.equal(u.searchParams.get('city1'), '0571'); assert.equal(u.searchParams.get('time'), '10-25'); assert.equal(u.searchParams.get('date'), '2026-11-06');
    return Response.json(transit);
  })).json();
  const r = d.alternatives[0]; assert.equal(r.minutes, 32); assert.equal(r.transfers, 1); assert.equal(r.fare.amount, 4);
  assert.equal(r.steps.length, 2, 'busline alternatives must not become extra rides');
  assert.equal(r.steps[0].exit, null); assert.equal(r.steps[1].exit, 'C口'); assert.equal(r.steps[0].direction, '终点'); assert.ok(r.missing_fields.includes('exit'));
});
test('only version-specific permission failure falls back, once, preserving OD and time', async () => {
  const urls = [];
  const d = await (await handleRouteRequest(request(), env, async url => {
    const u = new URL(url); urls.push(u);
    if (urls.length === 1) return Response.json({ status: '0', infocode: '10012' });
    assert.equal(u.pathname, '/v3/direction/transit/integrated'); assert.equal(u.searchParams.get('time'), '10:25');
    assert.equal(u.searchParams.get('origin'), query.origin);
    return Response.json({ status: '1', route: { transits: [{ duration: '1500', cost: '3', walking_distance: '200', segments: [] }] } });
  })).json();
  assert.equal(urls.length, 2); assert.equal(d.alternatives[0].minutes, 25); assert.equal(d.fallback_reason, 'v5_permission_unavailable');
});
test('quota and signing errors do not cause fallback or leak upstream messages', async () => {
  for (const [code, expected] of [['10044', 429], ['10007', 502]]) {
    let calls = 0;
    const r = await handleRouteRequest(request(), env, async () => { calls++; return Response.json({ status: '0', infocode: code, info: env.AMAP_WEB_SERVICE_KEY }); });
    assert.equal(r.status, expected); assert.equal(calls, 1); assert.ok(!(await r.text()).includes(env.AMAP_WEB_SERVICE_KEY));
  }
});
test('malformed coordinates, dates, modes, coordinate systems and cross-site requests are rejected before provider', async () => {
  const nope = () => { throw Error('Provider must not be called'); };
  for (const q of [{ origin: '181,30' }, { origin: '120.1234567,30' }, { departure_at: '2026-02-30T10:00:00+08:00' }, { departure_at: '2026-11-06T24:00:00+08:00' }, { mode: 'car' }, { coordinate_system: 'WGS-84' }, { city_code: 'https://evil.test' }]) assert.equal((await handleRouteRequest(request(q), env, nope)).status, 400);
  assert.equal((await handleRouteRequest(request({}, { headers: { 'Origin': 'https://evil.test' } }), env, nope)).status, 403);
  assert.equal((await handleRouteRequest(request({}, { method: 'POST' }), env, nope)).status, 405);
  assert.equal((await handleRouteRequest(request(), {}, nope)).status, 503);
});
test('empty, incomplete and unsupported segments never become zero-minute journeys', () => {
  assert.equal(normalizeRoutes({ route: { transits: [] } }, query, 'v5').status, 'no_route');
  const incomplete = normalizeRoutes({ route: { transits: [{ segments: [] }] } }, query, 'v5');
  assert.equal(incomplete.status, 'incomplete'); assert.equal(incomplete.alternatives[0].minutes, null); assert.equal(incomplete.alternatives[0].fare, null);
  const unsupported = normalizeRoutes({ route: { transits: [{ duration: '300', segments: [{ railway: { name: '火车' } }] }] } }, query, 'v3');
  assert.equal(unsupported.alternatives[0].minutes, null);
});
test('route tools share browser normalization, with bounded failures on invalid JSON, network and redirect', async () => {
  const d = await get_routes({ ...query, mode: 'walking' }, env, async () => Response.json(walk));
  assert.equal(d.http_status, 200); assert.equal(d.alternatives[0].minutes, 16);
  for (const f of [async () => new Response('not-json'), async () => { throw Error(env.AMAP_WEB_SERVICE_KEY); }, async () => new Response(null, { status: 302 })]) {
    const r = await handleRouteRequest(request(), env, f); assert.equal(r.status, 502); assert.ok(!(await r.text()).includes(env.AMAP_WEB_SERVICE_KEY));
  }
});
test('subway preference sends strategy 7 and never labels a bus-only route as subway', async () => {
  const mixed = structuredClone(transit); mixed.route.transits[0].segments[0].bus.buslines[0].type = '地铁线路';
  const d = await (await handleRouteRequest(request({ mode: 'subway' }), env, async url => {
    assert.equal(new URL(url).searchParams.get('strategy'), '7'); return Response.json(mixed);
  })).json();
  assert.equal(d.alternatives[0].has_subway, true);
  assert.equal(normalizeRoutes(transit, { ...query, mode: 'subway' }, 'v5').status, 'no_route');
});
test('driving uses provider duration and group taxi estimate, not tolls or a ride-hailing quote', async () => {
  const d = await (await handleRouteRequest(request({ mode: 'driving', departure_at: '' }), env, async url => {
    assert.equal(new URL(url).pathname, '/v5/direction/driving');
    return Response.json({ status: '1', route: { taxi_cost: '28.6', paths: [{ distance: '4100', cost: { duration: '721', tolls: '3' }, steps: [{ polyline: '120.1,30.2;120.2,30.3' }] }] } });
  })).json();
  assert.equal(d.alternatives[0].minutes, 13); assert.equal(d.alternatives[0].fare.scope, 'group');
  assert.equal(d.alternatives[0].fare.amount, 28.6); assert.equal(d.alternatives[0].fare.kind, 'taxi_estimate');
  assert.equal(d.time_support, 'current_traffic_estimate');
  assert.equal(d.alternatives[0].polylines[0].mode, 'driving');
});
test('walking can load geometry without a departure; subway cannot guess a departure', async () => {
  assert.equal((await handleRouteRequest(request({ mode: 'walking', departure_at: '' }), env, async () => Response.json(walk))).status, 200);
  assert.equal((await handleRouteRequest(request({ mode: 'subway', departure_at: '' }), env, () => { throw Error('not called'); })).status, 400);
});

test('explicit cycling uses bicycle geometry and time without a departure or a rental quote', async () => {
  const data = await get_routes({ ...query, mode: 'cycling', departure_at: '' }, env, async url => {
    const target = new URL(url);
    assert.equal(target.pathname, '/v5/direction/bicycling');
    assert.equal(target.searchParams.get('show_fields'), 'cost,polyline');
    assert.equal(target.searchParams.has('time'), false);
    return Response.json({status:'1', route:{paths:[{distance:'1580', cost:{duration:'421'},
      steps:[{road_name:'湖滨路', instruction:'沿湖滨路骑行', step_distance:'1580', polyline:'120.1,30.2;120.2,30.3'}]}]}});
  });
  const [leg] = data.alternatives;
  assert.equal(data.time_support, 'not_time_dependent');
  assert.deepEqual([leg.mode, leg.minutes, leg.distance_m, leg.walking_m, leg.fare], ['cycling', 8, 1580, null, null]);
  assert.equal(leg.steps[0].mode, 'cycling');
  assert.deepEqual(leg.polylines, [{mode:'cycling', points:[[120.1,30.2],[120.2,30.3]]}]);
});

test('a bicycle version permission error falls back to v4 bicycle data; no route and quota never switch modes', async () => {
  const inputs = {...query, mode:'cycling', departure_at:''};
  const urls = [];
  const data = await get_routes(inputs, env, async url => {
    const target = new URL(url);
    urls.push(target.pathname);
    assert.equal(target.searchParams.get('origin'), query.origin);
    assert.equal(target.searchParams.get('destination'), query.destination);
    return urls.length === 1 ? Response.json({status:'0', infocode:'10012'}) :
      Response.json({errcode:0, data:{paths:[{duration:482, distance:1620, steps:[{road:'湖滨路', polyline:'120.1,30.2;120.2,30.3'}]}]}});
  });
  assert.deepEqual(urls, ['/v5/direction/bicycling','/v4/direction/bicycling']);
  assert.equal(data.source.api, 'v4/direction/bicycling');
  assert.equal(data.alternatives[0].minutes, 9);
  assert.equal(data.alternatives[0].steps[0].road, '湖滨路');
  assert.equal(data.alternatives[0].polylines[0].mode, 'cycling');
  for (const [body, expected] of [
    [{status:'1', route:{paths:[]}}, 'no_route'],
    [{status:'1', route:{paths:[{distance:'700'}]}}, 'incomplete'],
    [{status:'0', infocode:'10044'}, 'PROVIDER_DAILY_QUOTA'],
  ]) {
    let calls = 0;
    const result = await get_routes(inputs, env, async () => { calls++; return Response.json(body); });
    assert.equal(result.code || result.status, expected);
    assert.equal(calls, 1);
    assert.ok(!result.alternatives?.some(leg => leg.minutes != null));
  }
});
