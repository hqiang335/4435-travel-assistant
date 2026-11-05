import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const origin = 'https://app.test';
const keyOf = key => typeof key === 'string' ? key : key.url;
function harness({ providerFetch = async () => new Response('network content'), delayedOpen = Promise.resolve(), rejectWrite = false } = {}) {
  const listeners = new Map(), stored = new Map(), tasks = [], calls = [];
  const caches = {
    async open() {
      await delayedOpen;
      return { async put(key, response) {
        if (rejectWrite) throw Error('QuotaExceededError');
        stored.set(keyOf(key), await response.text());
      } };
    },
    async match(key) { const body = stored.get(keyOf(key)); return body === undefined ? undefined : new Response(body); },
  };
  vm.runInNewContext(source, {
    self: { location: { origin }, addEventListener: (name, callback) => listeners.set(name, callback) },
    caches, URL, Response, fetch: async request => { calls.push(request.url); return providerFetch(request); },
  });
  return {
    stored, calls,
    request(path, { mode = 'cors', method = 'GET' } = {}) {
      let response;
      listeners.get('fetch')({ request: { url: new URL(path, origin).href, mode, method }, respondWith: value => { response = Promise.resolve(value); }, waitUntil: value => tasks.push(value) });
      return response;
    },
    async finish() { await Promise.all(tasks); },
  };
}
for (const mode of ['navigate', 'cors']) {
  test(`cache clone survives browser consuming the ${mode} response before cache storage opens`, async () => {
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const h = harness({ delayedOpen: gate }), path = mode === 'navigate' ? '/' : '/demo/core.js';
    const response = await h.request(path, { mode });
    assert.equal(await response.text(), 'network content');
    release();
    await h.finish();
    assert.equal(h.stored.get(mode === 'navigate' ? '/' : origin + path), 'network content');
  });
}
test('cache write failure does not reject a successful online response or leave an unhandled task', async () => {
  const h = harness({ rejectWrite: true });
  assert.equal(await (await h.request('/demo/core.js')).text(), 'network content');
  await assert.doesNotReject(() => h.finish());
  assert.equal(h.stored.size, 0);
});
test('offline navigation and own assets use saved content; missing content produces a network error', async () => {
  const h = harness({ providerFetch: async () => { throw Error('offline'); } });
  h.stored.set('/', 'saved shell'); h.stored.set(origin + '/demo/core.js', 'saved module');
  assert.equal(await (await h.request('/', { mode: 'navigate' })).text(), 'saved shell');
  assert.equal(await (await h.request('/demo/core.js')).text(), 'saved module');
  assert.equal((await h.request('/demo/missing.js')).type, 'error');
});
test('provider, API and non-GET requests bypass the cache; unsuccessful responses are not saved', async () => {
  const h = harness({ providerFetch: async () => new Response('not found', { status: 404 }) });
  for (const path of ['/api/places/search?city=杭州&q=西湖', '/_AMapService/v3/place/text', 'https://restapi.amap.com/v3/place/text']) assert.equal(h.request(path), undefined);
  assert.equal(h.request('/demo/core.js', { method: 'POST' }), undefined);
  assert.equal(h.calls.length, 0);
  assert.equal((await h.request('/demo/core.js')).status, 404);
  await h.finish(); assert.equal(h.stored.size, 0);
});
