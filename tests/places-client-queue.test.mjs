import test from 'node:test';
import assert from 'node:assert/strict';
test('detail reads share in-flight work, reuse short session cache and prioritize foreground selection',async()=>{
 const original=globalThis.fetch, calls=[];
 globalThis.fetch=async url=>{const u=new URL(url,'https://local.test'),id=u.searchParams.get('id');calls.push(id);return Response.json({ok:true,place:{provider_id:id,city:u.searchParams.get('city')}});};
 try {
  const {fetchPlace}=await import('../public/demo/places-client.js?queue-test');
  const [first,same]=await Promise.all([fetchPlace('成都','B00001'),fetchPlace('成都','B00001')]);assert.equal(first,same);assert.deepEqual(calls,['B00001']);
  await fetchPlace('成都市','B00001');assert.equal(calls.length,1);
  const cancelled=new AbortController();
  const slow=fetchPlace('成都','B00002'),aborted=fetchPlace('成都','B00003',cancelled.signal);const rejected=assert.rejects(aborted,{name:'AbortError'});cancelled.abort();
  const foreground=fetchPlace('成都','B00004',undefined,{priority:'interactive'});
  await Promise.all([slow,foreground,rejected]);assert.deepEqual(calls,['B00001','B00004','B00002']);
  await fetchPlace('杭州','B00001');assert.equal(calls.length,4,'cache includes city');
 } finally {globalThis.fetch=original;}
});
