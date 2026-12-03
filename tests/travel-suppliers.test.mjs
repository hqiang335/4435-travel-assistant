import test from 'node:test';
import assert from 'node:assert/strict';
import {queryTravelSupplier, configuredTravelSuppliers, normalizeSupplierRequest, buildFlyaiArguments, MEITUAN_QUERY_URL, SUPPLIER_PREFERENCES_LIMIT} from '../lib/travel-suppliers.mjs';

const env = {MEITUAN_DEVELOPER_TOKEN: 'test-meituan-secret-server-only', MEITUAN_ENABLED: '1', FLYAI_BRIDGE_URL: 'https://bridge.example/api/query', FLYAI_BRIDGE_TOKEN: 'test-bridge-secret-server-only'};
const input = {provider: 'meituan', tool: 'consult', city: '成都', question: '整个成都有哪些值得吃的餐厅？', visit_date: '2026-11-21', scope: 'city'};
const never = () => { throw Error('Unexpected network request'); };
const flyaiFetch = raw => async (_url, options) => {
  const sent = JSON.parse(options.body);
  return Response.json({version: 1, request_id: sent.request_id, ok: true, raw_response: raw});
};

test('long Chinese history reaches each supplier intact while oversized preferences send no requests', async () => {
  const history = '不要辣，预算一百五十元。'.repeat(1000);
  const preferences = {user_history:[{role:'user',content:history}]};
  assert.ok(JSON.stringify(preferences).length > 8000);
  for (const provider of ['meituan','flyai']) {
    let calls = 0;
    const result = await queryTravelSupplier({...input,provider,preferences},env,{supplierFetch:async (_url, options) => {
      calls++;
      const sent = JSON.parse(options.body);
      if (provider === 'flyai') {
        assert.equal(sent.request.preferences.user_history[0].content,history);
        return Response.json({version:1,request_id:sent.request_id,ok:true,raw_response:{status:0,data:'已接收偏好'}});
      }
      assert.ok(sent.query.includes(history));
      return Response.json({code:0,data:'已接收偏好'});
    }});
    assert.equal(result.ok,true); assert.equal(calls,1);
  }
  const boundary = {history:'中'.repeat(SUPPLIER_PREFERENCES_LIMIT - JSON.stringify({history:''}).length)};
  assert.equal(JSON.stringify(boundary).length,SUPPLIER_PREFERENCES_LIMIT);
  assert.deepEqual(normalizeSupplierRequest({...input,preferences:boundary}).preferences,boundary);
  const oversized = await queryTravelSupplier({...input,preferences:{history:boundary.history+'中'}},env,{supplierFetch:never});
  assert.equal(oversized.error.code,'invalid_request'); assert.equal(oversized.metrics.requests,0);
});

test('missing or unsafe configuration sends no requests; invalid inputs never reach a provider', async () => {
  assert.deepEqual(configuredTravelSuppliers({}), {meituan: false, flyai: false});
  // 美团开关：有 token 但未显式启用时默认关闭。
  assert.equal(configuredTravelSuppliers({MEITUAN_DEVELOPER_TOKEN: 'x'}).meituan, false);
  assert.equal(configuredTravelSuppliers({MEITUAN_DEVELOPER_TOKEN: 'x', MEITUAN_ENABLED: '1'}).meituan, true);
  assert.equal(configuredTravelSuppliers({MEITUAN_DEVELOPER_TOKEN: 'x', MEITUAN_ENABLED: '0'}).meituan, false);
  for (const request of [input, {...input, provider: 'flyai'}]) {
    const result = await queryTravelSupplier(request, {}, {supplierFetch: never});
    assert.equal(result.error.code, 'not_configured'); assert.equal(result.metrics.requests, 0);
  }
  for (const patch of [{tool: 'shell'}, {city: ''}, {visit_date: '2026-02-30'}, {url: 'https://evil.example'}, {parameters: {argv: ['help']}}]) {
    const result = await queryTravelSupplier({...input, ...patch}, env, {supplierFetch: never});
    assert.equal(result.error.code, 'invalid_request'); assert.equal(result.metrics.requests, 0);
  }
  assert.equal(configuredTravelSuppliers({...env, FLYAI_BRIDGE_URL: 'http://remote.example'}).flyai, false);
  assert.equal(configuredTravelSuppliers({...env, FLYAI_BRIDGE_URL: 'https://user:pass@remote.example'}).flyai, false);
  assert.equal(configuredTravelSuppliers({...env, FLYAI_BRIDGE_URL: 'http://127.0.0.1:8789'}).flyai, true);
});

test('Meituan uses the observed HTTP contract and retains complete prose, provenance and platform hint', async () => {
  const prose = '景区可以慢慢逛。\n'.repeat(300) + '\n[店铺](https://dpurl.cn/example)';
  let events = 0;
  const result = await queryTravelSupplier(input, env, {onEvent: () => events++, supplierFetch: async (url, opts) => {
    assert.equal(url, MEITUAN_QUERY_URL); assert.equal(opts.redirect, 'manual');
    assert.equal(opts.headers.Authorization, env.MEITUAN_DEVELOPER_TOKEN);
    const body = JSON.parse(opts.body);
    assert.equal(body.city, '成都'); assert.equal(body.channel, 'default'); assert.equal(body.originQuery, body.query);
    assert.match(body.query, /2026-11-21/); assert.match(body.query, /整个成都/); assert.match(body.query, /不下单/);
    return Response.json({code: 0, data: prose, result: 'success', agentHint: '平台提示', msg: 'success'});
  }});
  assert.equal(result.ok, true); assert.equal(result.content.text, prose); assert.equal(result.raw_response.data, prose);
  assert.equal(result.content.system_message, '平台提示'); assert.equal(result.result_kind, 'supplier_advice');
  assert.equal(result.sources[0].url, 'https://dpurl.cn/example'); assert.equal(result.sources[0].verified, false);
  assert.match(result.sources[0].id, /^supplier-meituan-/); assert.equal(events, 1);
  assert.equal(result.metrics.requests, 1); assert.equal(result.coverage.original_reviews, false);
});

test('success responses and diagnostics cannot echo configured credentials', async () => {
  const result = await queryTravelSupplier(input, env, {supplierFetch: async () => Response.json({code: 0,
    data: `provider echoed ${env.MEITUAN_DEVELOPER_TOKEN}`, token: env.MEITUAN_DEVELOPER_TOKEN})});
  assert.equal(result.ok, true); assert.doesNotMatch(JSON.stringify(result), /test-meituan-secret/);
  const failed = await queryTravelSupplier(input, env, {supplierFetch: async () => { throw Error(env.MEITUAN_DEVELOPER_TOKEN); }});
  assert.equal(failed.error.code, 'upstream_error'); assert.doesNotMatch(JSON.stringify(failed), /test-meituan-secret/);
});

test('FlyAI bold Markdown links retain the encoded destination without closing formatting', async () => {
  // Shape observed in the real 2026-11-14 capture; the original response stays unchanged.
  const link='https://router.feizhu.com/multi/webview?url=https%3A%2F%2Fmarket.m.taobao.com%2Fws%2F2BHNxS';
  const prose='预订入口：**[查看飞猪商品]('+link+')**。';
  const result=await queryTravelSupplier({...input,provider:'flyai'},env,{supplierFetch:async(_url,opts)=>{
    const sent=JSON.parse(opts.body);
    return Response.json({version:1,request_id:sent.request_id,ok:true,raw_response:{status:0,data:prose}});
  }});
  assert.equal(result.ok,true);assert.equal(result.content.text,prose);assert.equal(result.raw_response.data,prose);
  assert.deepEqual(result.sources.map(s=>s.url),[link]);
});

test('Markdown destinations stop before adjacent Chinese prose and preserve legal URL parentheses',async()=>{
  const ticket='https://router.feizhu.com/multi/webview?url=https%3A%2F%2Frouter.feizhu.com%2Fws%2F0FhCDm';
  const balanced='https://example.com/Attraction_(District)';
  // First shape is the real v14 青羊宫 response that previously swallowed prose.
  const prose='**[青羊宫喝茶]('+ticket+')**，建议停留约 1 小时）\n'
    +'[景点]('+balanced+')，这里有介绍。另见 https://example.com/guide，建议先看规则。\n'
    +'[括号](https://example.com/Path_\\(Name\\))；裸链接 https://example.com/Place_(West))。';
  const result=await queryTravelSupplier(input,env,{supplierFetch:async()=>Response.json({code:0,data:prose})});
  assert.equal(result.content.text,prose);assert.equal(result.raw_response.data,prose);
  assert.deepEqual(result.sources.map(s=>s.url),[ticket,balanced,'https://example.com/guide','https://example.com/Path_(Name)','https://example.com/Place_(West)']);
  assert.ok(result.sources.every(s=>!s.url.includes('建议')&&!s.url.includes('%E5%BB%BA%E8%AE%AE')));
});

test('Vercel automation bypass is bridge-only and removed if an upstream response echoes it', async () => {
  const config = {...env, FLYAI_VERCEL_BYPASS_TOKEN: 'test-vercel-automation-secret'};
  await queryTravelSupplier(input, config, {supplierFetch: async (_url, opts) => {
    assert.equal(opts.headers['x-vercel-protection-bypass'], undefined);
    assert.ok(!opts.body.includes(config.FLYAI_VERCEL_BYPASS_TOKEN));
    return Response.json({code: 0, data: '美团资料'});
  }});
  const result = await queryTravelSupplier({...input, provider: 'flyai'}, config, {supplierFetch: async (_url, opts) => {
    assert.equal(opts.headers['x-vercel-protection-bypass'], config.FLYAI_VERCEL_BYPASS_TOKEN);
    const sent = JSON.parse(opts.body);
    return Response.json({version: 1, request_id: sent.request_id, ok: true, raw_response: {status: 0, data: config.FLYAI_VERCEL_BYPASS_TOKEN}});
  }});
  assert.equal(result.content.text, '[REDACTED]'); assert.ok(!JSON.stringify(result).includes(config.FLYAI_VERCEL_BYPASS_TOKEN));
  const failed = await queryTravelSupplier({...input, provider: 'flyai'}, config, {supplierFetch: async () => { throw Error(config.FLYAI_VERCEL_BYPASS_TOKEN); }});
  assert.equal(failed.error.code, 'bridge_unavailable'); assert.ok(!JSON.stringify(failed).includes(config.FLYAI_VERCEL_BYPASS_TOKEN));
});

test('FlyAI requests the configured handler and preserves free/unknown distinctions and unmapped coordinates', async () => {
  const request = {...input, provider: 'flyai', tool: 'poi', entity: {name: '四川博物院'}, expected_kind: 'place'};
  const data = {itemList: [{id: '1132', name: '四川博物院', address: '青华路5号', freePoiStatus: 'FREE', ticketInfo: null,
    latitude: '30.66', longitude: '104.03', jumpUrl: 'https://router.feizhu.com/example'}]};
  const result = await queryTravelSupplier(request, env, {supplierFetch: async (url, opts) => {
    assert.equal(url, env.FLYAI_BRIDGE_URL); assert.equal(opts.headers.Authorization, 'Bearer ' + env.FLYAI_BRIDGE_TOKEN);
    const payload = JSON.parse(opts.body);
    assert.equal(payload.version, 1); assert.equal(payload.request.tool, 'poi');
    assert.ok(!opts.body.includes(env.FLYAI_BRIDGE_TOKEN));
    return Response.json({version: 1, request_id: payload.request_id, ok: true, raw_response: {status: 0, message: 'success', data}});
  }});
  assert.equal(result.ok, true); assert.equal(result.items[0].provider_id, '1132');
  assert.equal(result.items[0].coordinate_system, 'unknown'); assert.equal(result.items[0].location, undefined);
  assert.equal(result.items[0].raw.ticketInfo, null); assert.equal(result.content.data.itemList[0].freePoiStatus, 'FREE');
  assert.equal(result.request_context.visit_date, input.visit_date);
});

test('empty successful business responses remain empty, while wrong products retain diagnostic evidence', async () => {
  const request = {...input, provider: 'flyai', tool: 'keyword', expected_kind: 'restaurant'};
  const empty = await queryTravelSupplier(request, env, {supplierFetch: flyaiFetch({status: 0, message: 'empty', data: null})});
  assert.equal(empty.status, 'empty'); assert.equal(empty.ok, false); assert.equal(empty.raw_response.message, 'empty');
  const mismatch = await queryTravelSupplier(request, env, {supplierFetch: flyaiFetch({status: 0, data: {itemList: [{pk: 'hotel_123', title: '测试酒店', price: '200'}]}})});
  assert.equal(mismatch.error.code, 'wrong_result_type'); assert.equal(mismatch.items[0].result_kind, 'hotel');
  assert.equal(mismatch.raw_response.data.itemList[0].title, '测试酒店');
});

test('authentication, rate limits, bridge errors and malformed payloads remain distinct', async () => {
  for (const [http, expected] of [[401, 'unauthorized'], [403, 'unauthorized'], [429, 'rate_limited'], [502, 'upstream_error'], [504, 'timeout']]) {
    const result = await queryTravelSupplier(input, env, {supplierFetch: async () => new Response('do not return this diagnostic', {status: http})});
    assert.equal(result.error.code, expected); assert.equal(result.raw_response, null);
  }
  for (const response of [new Response('not JSON'), Response.json({data: 'missing code'})]) {
    const result = await queryTravelSupplier(input, env, {supplierFetch: async () => response});
    assert.equal(result.ok, false);
  }
  const request = {...input, provider: 'flyai'};
  const wrongId = await queryTravelSupplier(request, env, {supplierFetch: async () => Response.json({version: 1, request_id: 'other', ok: true, raw_response: {status: 0, data: 'hello'}})});
  assert.equal(wrongId.error.code, 'invalid_response');
  const unavailable = await queryTravelSupplier(request, env, {supplierFetch: async () => new Response('', {status: 502})});
  assert.equal(unavailable.error.code, 'bridge_unavailable');
});

test('cancellation and timeout are bounded even when a test transport ignores AbortSignal', async () => {
  const controller = new AbortController(); controller.abort();
  const cancelled = await queryTravelSupplier(input, env, {signal: controller.signal, supplierFetch: never});
  assert.equal(cancelled.error.code, 'aborted'); assert.equal(cancelled.metrics.requests, 0);
  const timeout = await queryTravelSupplier(input, env, {timeoutMs: 10, supplierFetch: () => new Promise(() => {})});
  assert.equal(timeout.error.code, 'timeout'); assert.equal(timeout.metrics.requests, 1);
  const mid = new AbortController();
  const pending = queryTravelSupplier(input, env, {signal: mid.signal, supplierFetch: () => new Promise(() => {})});
  mid.abort();
  assert.equal((await pending).error.code, 'aborted');
});

test('oversized responses fail instead of silently truncating a successful answer', async () => {
  const result = await queryTravelSupplier(input, env, {supplierFetch: async () => Response.json({code: 0, data: 'x'.repeat(1024 * 1024)})});
  assert.equal(result.error.code, 'invalid_response'); assert.equal(result.content.text, null);
});

test('CLI arguments are a fixed read-only mapping, not user-supplied commands', () => {
  const request = normalizeSupplierRequest({...input, provider: 'flyai', tool: 'poi', parameters: {keyword: '博物院; touch /tmp/not-run'}});
  assert.deepEqual(buildFlyaiArguments(request), ['search-poi', '--city-name', '成都', '--keyword', '博物院; touch /tmp/not-run']);
  assert.throws(() => normalizeSupplierRequest({...input, provider: 'flyai', tool: 'poi', parameters: {argv: ['--help']}}));
  assert.throws(() => normalizeSupplierRequest({...input, provider: 'flyai', tool: 'hotel', parameters: {poi_name: '天府广场', check_in_date: '2026-11-21', check_out_date: '2026-11-20'}}));
  const train = normalizeSupplierRequest({...input, provider: 'flyai', tool: 'train', parameters: {destination: '乐山', seat_class_name: '二等座', sort_type: 3}});
  assert.ok(buildFlyaiArguments(train).includes('search-train'));
});
