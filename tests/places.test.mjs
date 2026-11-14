import test from 'node:test';
import assert from 'node:assert/strict';
import { handlePlaceRequest, normalizePlace, resolve_places, get_place_details } from '../lib/place-service.mjs';

const env = { AMAP_WEB_SERVICE_KEY: 'server-only-unit-test-key' };
const poi = { id: 'B012345678', name: '测试地点', cityname: '杭州市', address: '测试地址', location: '120.15,30.27', biz_ext: { rating: '4.6', cost: [] }, photos: [] };
const request = (path, extra = {}) => new Request('https://demo.test/api/places/' + path, extra);
test('search uses Web Service key, bounds upstream query and flags candidates for manual selection', async () => {
  const r = await handlePlaceRequest(request('search?city=杭州&q=西湖&key=client-key'), env, async (url, options) => {
    const u = new URL(url); assert.equal(u.origin, 'https://restapi.amap.com'); assert.equal(u.pathname, '/v3/place/text');
    assert.equal(u.searchParams.get('key'), env.AMAP_WEB_SERVICE_KEY); assert.equal(u.searchParams.get('citylimit'), 'true'); assert.equal(u.searchParams.get('offset'), '10'); assert.equal(options.redirect, 'manual');
    return Response.json({ status: '1', pois: [poi, { ...poi, id: 'B098765432', name: '另一个同名地点' }] });
  });
  assert.equal(r.status, 200); const data = await r.json();
  assert.equal(data.status, 'ambiguous'); assert.equal(data.requires_selection, true); assert.equal(data.candidates.length, 2);
  assert.ok(!JSON.stringify(data).includes(env.AMAP_WEB_SERVICE_KEY)); assert.equal(r.headers.get('Cache-Control'), 'no-store');
});
test('out-of-city POIs cannot silently enter results or pass detail validation', async () => {
  const fetcher = async () => Response.json({ status: '1', pois: [{ ...poi, cityname: '南京市' }] });
  const data = await (await handlePlaceRequest(request('search?city=杭州&q=测试'), env, fetcher)).json();
  assert.equal(data.candidates.length, 0); assert.equal(data.rejected_count, 1);
  const r = await handlePlaceRequest(request('detail?city=杭州&id=B012345678'), env, fetcher);
  assert.equal(r.status, 404); assert.equal((await r.json()).code, 'PLACE_CITY_MISMATCH');
});
test('missing fields remain null; zero rating is not mistaken for missing; averages are not ticket prices', () => {
  const p = normalizePlace(poi, '杭州');
  assert.equal(p.average_spend, null); assert.equal(p.opening_hours, null); assert.equal(p.ticket_price, null);
  assert.equal(p.rating, 4.6); assert.ok(p.missing_fields.includes('opening_hours'));
  assert.equal(normalizePlace({ ...poi, biz_ext: { rating: '0', cost: '50' } }, '杭州').rating, 0);
  const withAverage = normalizePlace({ ...poi, biz_ext: { cost: '50' } }, '杭州');
  assert.equal(withAverage.average_spend, 50); assert.equal(withAverage.ticket_price, null);
  assert.equal(normalizePlace({ ...poi, location: ',' }, '杭州').location, null);
});
test('Agent-facing tools share the browser contract without making internal HTTP requests', async () => {
  let calls = 0;
  const fetcher = async url => { calls++; assert.equal(new URL(url).origin, 'https://restapi.amap.com'); return Response.json({ status: '1', pois: [poi] }); };
  const result = await resolve_places({ city: '杭州', text: '测试' }, env, fetcher);
  assert.equal(result.http_status, 200); assert.equal(result.candidates[0].provider_id, poi.id);
  const detail = await get_place_details({ city: '杭州', provider_id: poi.id }, env, fetcher);
  assert.equal(detail.place.provider_id, poi.id); assert.equal(calls, 2);
});
test('malformed inputs, cross-site calls and missing configuration never call upstream', async () => {
  const noFetch = () => { throw Error('Must not fetch'); };
  assert.equal((await handlePlaceRequest(request('search?q=西湖'), env, noFetch)).status, 400);
  assert.equal((await handlePlaceRequest(request('detail?city=杭州&id=https://evil.test'), env, noFetch)).status, 400);
  assert.equal((await handlePlaceRequest(request('search?city=杭州&q=西湖'), {}, noFetch)).status, 503);
  assert.equal((await handlePlaceRequest(request('search?city=杭州&q=西湖', { headers: { 'Sec-Fetch-Site': 'cross-site' } }), env, noFetch)).status, 403);
});
test('upstream errors, quota rejection, non-JSON and redirects are explicit and never leak provider credentials', async () => {
  for (const fetcher of [async () => { throw Error('https://restapi.amap.com?key=' + env.AMAP_WEB_SERVICE_KEY); }, async () => new Response('not JSON'), async () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } })]) {
    const r = await handlePlaceRequest(request('search?city=杭州&q=西湖'), env, fetcher);
    assert.equal(r.status, 502); assert.ok(!(await r.text()).includes(env.AMAP_WEB_SERVICE_KEY));
  }
  const limited = await handlePlaceRequest(request('search?city=杭州&q=西湖'), env, async () => Response.json({ status: '0', infocode: '10003', info: 'DAILY_QUERY_OVER_LIMIT' }));
  assert.equal(limited.status, 429);
});
test('detail validates the returned ID, and rate limits repeated requests', async () => {
  const r = await handlePlaceRequest(request('detail?city=杭州&id=B098765432'), env, async () => Response.json({ status: '1', pois: [poi] }));
  assert.equal(r.status, 404);
  let last;
  for (let i = 0; i < 31; i++) last = await handlePlaceRequest(request('search?city=杭州&q=西湖', { headers: { 'CF-Connecting-IP': 'rate-limit-test' } }), env, async () => Response.json({ status: '1', pois: [] }));
  assert.equal(last.status, 429);
});
test('short QPS rejection is retryable, while daily quota rejection is not automatically retried', async () => {
  const r = await handlePlaceRequest(request('search?city=杭州&q=西湖'), env, async () => Response.json({ status: '0', infocode: '10021' }));
  assert.equal(r.status, 429); assert.equal(r.headers.get('Retry-After'), '1'); assert.equal((await r.json()).retry_after_seconds, 1);
  const quota = await handlePlaceRequest(request('search?city=杭州&q=西湖'), env, async () => Response.json({ status: '0', infocode: '10003' }));
  assert.equal(quota.headers.get('Retry-After'), null); assert.equal((await quota.json()).retry_after_seconds, undefined);
});
test('internal tools do not share a synthetic client rate bucket; HTTP cannot bypass its own limit',async()=>{
  const fetcher=async()=>Response.json({status:'1',pois:[poi]});
  for(let i=0;i<35;i++)assert.equal((await get_place_details({city:'杭州',provider_id:poi.id},env,fetcher)).http_status,200);
  let last;
  for(let i=0;i<31;i++)last=await handlePlaceRequest(request('search?city=杭州&q=西湖&trustedTool=true',{headers:{'CF-Connecting-IP':'cannot-trust-http','X-Trusted-Tool':'true'}}),env,fetcher);
  assert.equal(last.status,429);
});
