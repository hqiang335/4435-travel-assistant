import test from 'node:test';
import assert from 'node:assert/strict';
import {handleSupplierProbe} from '../lib/supplier-probe.mjs';
import {SUPPLIER_REQUEST_LIMIT} from '../lib/travel-suppliers.mjs';
const token='test-only-token-not-for-production'.repeat(2);
const request=(body,auth=token)=>new Request('https://test.invalid/api/suppliers/probe',{method:'POST',headers:{authorization:'Bearer '+auth},body:JSON.stringify(body)});

test('probe refuses unconfigured or wrong authorization before any supplier query',async()=>{
  const query=()=>{throw new Error('must not call');};
  assert.equal((await handleSupplierProbe(request({}),{}, {query})).status,401);
  assert.equal((await handleSupplierProbe(request({},'wrong'),{SUPPLIER_PROBE_TOKEN:token},{query})).status,401);
});
test('authorized probe cannot override upstream URL or execution options',async()=>{
  let actual;
  const response=await handleSupplierProbe(request({provider:'meituan',tool:'consult',city:'成都',query:'怎么玩',url:'https://evil.invalid',timeoutMs:999999,env:{TOKEN:'evil'}}),{SUPPLIER_PROBE_TOKEN:token},{query:async(task)=>{actual=task;return {status:'ok',provider:'meituan'};}});
  assert.equal(response.status,200);assert.equal(actual.city,'成都');assert.equal(actual.url,undefined);assert.equal(actual.env,undefined);
  assert.equal((await response.json()).evidence_mode,'live_hosted_supplier');
});
test('probe rejects oversized bodies and unknown tools',async()=>{
  const query=()=>{throw new Error('must not call');};
  assert.equal((await handleSupplierProbe(request({provider:'flyai',tool:'shell'}),{SUPPLIER_PROBE_TOKEN:token},{query})).status,400);
  const oversized={query:'中'.repeat(Math.ceil(SUPPLIER_REQUEST_LIMIT/3))};
  assert.equal((await handleSupplierProbe(request(oversized),{SUPPLIER_PROBE_TOKEN:token},{query})).status,413);
});
test('probe forwards long Chinese history without truncating under the shared byte limit',async()=>{
  const history='不要辣，预算一百五十元。'.repeat(1000),preferences={user_history:[{role:'user',content:history}]};
  let calls=0;
  const response=await handleSupplierProbe(request({provider:'flyai',tool:'consult',city:'成都',query:'换几家',preferences}),{SUPPLIER_PROBE_TOKEN:token},{query:async task=>{calls++;assert.deepEqual(task.preferences,preferences);return {status:'ok',provider:'flyai'};}});
  assert.equal(response.status,200);assert.equal(calls,1);
});
