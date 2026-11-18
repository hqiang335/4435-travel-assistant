import test from 'node:test';
import assert from 'node:assert/strict';
import { createCityLocator } from '../public/demo/city-location.js';

function sdk(answer, calls) {
  return { plugin(name, done) { assert.equal(name, 'AMap.DistrictSearch'); done(); },
    DistrictSearch: class {
      constructor(options) { assert.equal(options.subdistrict, 0); }
      search(city, done) { calls.push(city); queueMicrotask(() => done('complete', { districtList: answer(city) })); }
    } };
}
test('city lookup uses provider coordinates for arbitrary cities and shares cached/in-flight queries', async () => {
  const calls = []; let now = 0;
  const locator = createCityLocator(sdk(city => [{ name: city.replace(/市$/, '') + '市', level: 'city', adcode: '123456', center: { lng: 120, lat: 31 } }], calls), { now: () => now, cacheMs: 50 });
  const [a, b] = await Promise.all([locator.resolve('苏州'), locator.resolve('苏州市')]);
  assert.deepEqual(a.center, [120, 31]); assert.deepEqual(a, b); assert.equal(calls.length, 1);
  await locator.resolve('合肥'); assert.equal(calls.length, 2);
  await locator.resolve('苏州'); assert.equal(calls.length, 2);
  now = 51; await locator.resolve('苏州'); assert.equal(calls.length, 3);
});
test('unmatched or invalid provider locations fail explicitly and remain retryable', async () => {
  const calls = []; let fixed = false;
  const locator = createCityLocator(sdk(() => fixed ? [{ name: '合肥市', center: [117, 31], level: 'city' }] : [{ name: '合肥市', center: { lng: 999, lat: 31 } }], calls));
  await assert.rejects(locator.resolve('合肥'), /未能确定/);
  fixed = true; assert.deepEqual((await locator.resolve('合肥')).center, [117, 31]);
  await assert.rejects(locator.resolve('不存在的城市'), /未能确定/);
  assert.equal(calls.length, 3);
});
