import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createFlyaiBridgeHandler, executeFlyai, FLYAI_CLI_SHA1} from '../services/flyai-bridge/bridge.mjs';
import {SUPPLIER_REQUEST_LIMIT} from '../lib/travel-suppliers.mjs';

const cli = fileURLToPath(new URL('../services/flyai-bridge/node_modules/@fly-ai/flyai-cli/dist/flyai-bundle.cjs', import.meta.url));
const env = {FLYAI_API_KEY: 'test-flyai-provider-secret', FLYAI_BRIDGE_TOKEN: 'test-bridge-token-at-least-24-characters', FLYAI_CLI_PATH: cli};
const request = {provider: 'flyai', tool: 'consult', city: '成都', query: '有什么值得逛的地方？'};
const envelope = {version: 1, request_id: 'test-request-1', request};

async function invoke(handler, {body = envelope, method = 'POST', url = '/v1/flyai/query', token = env.FLYAI_BRIDGE_TOKEN, raw = false, disconnect} = {}) {
  const req = new PassThrough();
  Object.assign(req, {method, url, headers: {'content-type': 'application/json', authorization: 'Bearer ' + token}});
  if (!raw) req.body = body;
  const res = new EventEmitter();
  Object.assign(res, {headers: {}, writableEnded: false, destroyed: false, setHeader(key, val) { this.headers[key] = val; }, end(value) { this.body = JSON.parse(value); this.writableEnded = true; }});
  const pending = handler(req, res);
  disconnect?.addEventListener('abort', () => { res.destroyed = true; res.emit('close'); }, {once: true});
  if (raw) req.end(JSON.stringify(body));
  await pending;
  return res;
}

test('bridge authenticates before executing and its health check never contacts the supplier', async () => {
  let calls = 0;
  const handler = createFlyaiBridgeHandler({env, execute: async () => { calls++; return {ok: true, raw_response: {status: 0, data: '原文'}}; }});
  const unauthorized = await invoke(handler, {token: 'wrong'});
  assert.equal(unauthorized.statusCode, 401); assert.equal(calls, 0);
  const health = await invoke(handler, {method: 'GET', url: '/healthz'});
  assert.equal(health.body.configured, true); assert.equal(calls, 0);
  assert.ok(!JSON.stringify(health.body).includes(env.FLYAI_API_KEY));
  const result = await invoke(handler);
  assert.equal(result.statusCode, 200); assert.equal(result.body.request_id, envelope.request_id); assert.equal(calls, 1);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('standalone streams and serverless parsed bodies use the same protocol', async () => {
  const handler = createFlyaiBridgeHandler({env, execute: async input => ({ok: true, raw_response: {status: 0, data: input.query}})});
  const parsed = await invoke(handler), streamed = await invoke(handler, {raw: true});
  assert.deepEqual(parsed.body, streamed.body);
  const bad = await invoke(handler, {body: {...envelope, request: {...request, tool: 'exec', parameters: {command: 'echo bad'}}}});
  assert.equal(bad.statusCode, 400);
  const large = await invoke(handler, {body: {...envelope, extra: 'a'.repeat(SUPPLIER_REQUEST_LIMIT)}});
  assert.equal(large.statusCode, 413);
});

test('bridge preserves long Chinese history for parsed and streamed bodies and enforces the byte limit', async () => {
  const history = '不要辣，预算一百五十元。'.repeat(1000);
  const body = {...envelope,request:{...request,preferences:{user_history:[{role:'user',content:history}]}}};
  assert.ok(Buffer.byteLength(JSON.stringify(body)) > 32768);
  let calls = 0;
  const handler = createFlyaiBridgeHandler({env,execute:async input => {
    calls++; assert.equal(input.preferences.user_history[0].content,history);
    return {ok:true,raw_response:{status:0,data:'已接收偏好'}};
  }});
  for (const raw of [false,true]) {
    assert.equal((await invoke(handler,{body,raw})).statusCode,200);
    assert.equal((await invoke(handler,{body:{...envelope,extra:'中'.repeat(Math.ceil(SUPPLIER_REQUEST_LIMIT/3))},raw})).statusCode,413);
  }
  assert.equal(calls,2);
});

test('bridge concurrency is bounded and a completed request releases its slot', async () => {
  let release;
  const handler = createFlyaiBridgeHandler({env, maxConcurrent: 1, maxQueued: 0, execute: () => new Promise(resolve => { release = resolve; })});
  const first = invoke(handler);
  await new Promise(resolve => setImmediate(resolve));
  const second = await invoke(handler);
  assert.equal(second.statusCode, 429);
  release({ok: true, raw_response: {status: 0, data: 'ready'}});
  assert.equal((await first).statusCode, 200);
});

test('brief concurrent guides wait their turn, and a cancelled or expired wait never calls the supplier', async () => {
  const entered=[], release=[];
  const handler=createFlyaiBridgeHandler({env,maxConcurrent:1,maxQueued:2,queueWaitMs:80,
    execute:input=>{entered.push(input.query);return new Promise(resolve=>release.push(()=>resolve({ok:true,raw_response:{status:0}})));}});
  const send=(query,disconnect)=>invoke(handler,{body:{...envelope,request:{...request,query}},disconnect});
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const cancel=new AbortController();
  const first=send('第一个'),aborted=send('取消的问题',cancel.signal),queued=send('排队的问题');
  await tick();assert.deepEqual(entered,['第一个']);
  assert.equal((await send('超出队列')).statusCode,429);
  cancel.abort();await aborted;
  const expired=send('等候超时');release.shift()();await first;await tick();
  assert.deepEqual(entered,['第一个','排队的问题']);
  assert.equal((await expired).statusCode,429);release.shift()();assert.equal((await queued).statusCode,200);
  assert.deepEqual(entered,['第一个','排队的问题']);
});

test('missing credentials and CLI integrity mismatch stop before spawning', async () => {
  let spawned = false;
  const spawnImpl = () => { spawned = true; throw Error('must not run'); };
  assert.equal((await executeFlyai(request, {}, {spawnImpl})).error.code, 'not_configured');
  const result = await executeFlyai(request, env, {readFileImpl: async () => Buffer.from('modified bundle'), spawnImpl});
  assert.equal(result.error.code, 'cli_integrity'); assert.equal(spawned, false);
  assert.equal(FLYAI_CLI_SHA1.length, 40);
});

function fakeChild() {
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kills = []; child.kill = signal => { child.kills.push(signal); queueMicrotask(() => child.emit('close', null)); };
  return child;
}

test('verified CLI execution keeps Chinese across chunks, passes no shell, and redacts secrets', {skip: !existsSync(cli) && 'Install the pinned bridge package for the executable integrity fixture'}, async () => {
  const child = fakeChild();
  const result = await executeFlyai(request, env, {spawnImpl: (file, args, opts) => {
    assert.equal(file, process.execPath); assert.equal(args[0], cli); assert.equal(args[1], 'ai-search');
    assert.equal(opts.shell, false); assert.equal(opts.env.FLYAI_API_KEY, env.FLYAI_API_KEY);
    assert.equal(opts.env.FLYAI_BRIDGE_TOKEN, undefined); assert.equal(opts.env.HOME, undefined);
    queueMicrotask(() => {
      const bytes = Buffer.from(JSON.stringify({status: 0, data: '成都原文' + env.FLYAI_API_KEY}));
      for (let i = 0; i < bytes.length; i++) child.stdout.write(bytes.subarray(i, i + 1));
      child.emit('close', 0);
    });
    return child;
  }});
  assert.equal(result.ok, true); assert.match(result.raw_response.data, /成都原文/);
  assert.ok(!JSON.stringify(result).includes(env.FLYAI_API_KEY)); assert.equal(result.metrics.requests, 1);
});

test('verified CLI child is terminated on timeout or caller cancellation', {skip: !existsSync(cli) && 'Install the pinned bridge package for the executable integrity fixture'}, async () => {
  const child = fakeChild();
  const result = await executeFlyai(request, env, {timeoutMs: 5, spawnImpl: () => child});
  assert.equal(result.error.code, 'timeout'); assert.deepEqual(child.kills, ['SIGTERM']);
  const controller = new AbortController(), cancelledChild = fakeChild();
  const pending = executeFlyai(request, env, {signal: controller.signal, spawnImpl: () => { queueMicrotask(() => controller.abort()); return cancelledChild; }});
  assert.equal((await pending).error.code, 'aborted'); assert.deepEqual(cancelledChild.kills, ['SIGTERM']);
});
