import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {handleAccountRequest} from '../lib/account-workspace.mjs';
import {openAccountDatabase} from '../scripts/local-account-db.mjs';
import {localAccountAuth} from '../scripts/local-account-auth.mjs';
import {createTrip} from '../public/demo/trip.js';

const base = 'http://127.0.0.1:4206';
const local = localAccountAuth('127.0.0.1');
function request(db, path, {method='GET',identity={},body,headers={},auth=local,origin=base}={}) {
  return handleAccountRequest(new Request(origin+'/api/account/'+path,{method,
    headers:{'Content-Type':'application/json',...identity,...headers}, ...(body && {body:JSON.stringify(body)})}), db, auth);
}
async function register(db, username) {
  const r = await request(db,'register',{method:'POST',body:{username,password:'example-local-pass-2026'}});
  assert.equal(r.status,200);
  const {user} = await r.json();
  return {cookie:r.headers.get('set-cookie').split(';')[0], 'x-workspace-account':user.id};
}
function trip(city) { return createTrip({city,startDate:'2026-12-02',endDate:'2026-12-02'}); }
const update = (db, identity, n, changes) => request(db,'workspace',{method:'PUT',identity,body:{baseRevision:n,changes}});

test('guest, authenticated local sessions and origin protections have independent boundaries', async t => {
  const db=openAccountDatabase(':memory:'); t.after(()=>db.close());
  assert.deepEqual(await (await request(db,'session')).json(),{mode:'local',user:null,storage:'ready'});
  const a=await register(db,'local_alice');
  assert.equal((await request(db,'workspace')).status,401);
  assert.equal((await request(db,'workspace',{identity:{...a,'x-workspace-account':'local-other'}})).status,401);
  assert.equal((await request(db,'workspace',{identity:a})).status,200);
  const bad=await request(db,'login',{method:'POST',body:{username:'local_alice',password:'incorrect-password'}});
  assert.equal(bad.status,401);
  const foreign=await request(db,'logout',{method:'POST',identity:a,headers:{origin:'https://different.example'},body:{}});
  assert.equal(foreign.status,403);
  assert.equal((await request(db,'workspace',{identity:a})).status,200);
  const logout=await request(db,'logout',{method:'POST',identity:a,body:{}});
  assert.equal(logout.status,200);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await request(db,'workspace',{identity:a})).status,401);
});

test('two devices see the same trip, enforce grouped revisions and synchronize deletion', async t=>{
  const db=openAccountDatabase(':memory:'); t.after(()=>db.close());
  const a=await register(db,'local_owner');
  const b=await request(db,'login',{method:'POST',body:{username:'local_owner',password:'example-local-pass-2026'}});
  assert.match(b.headers.get('set-cookie'),/HttpOnly/);
  const otherDevice={...a,cookie:b.headers.get('set-cookie').split(';')[0]};
  const otherAccount=await register(db,'local_friend');
  const first=trip('广州'), second=trip('成都');
  const one='trip:'+first.id,two='trip:'+second.id;
  assert.equal((await update(db,a,0,{[one]:{trip:first},[two]:{trip:second}})).status,200);
  assert.deepEqual((await (await request(db,'workspace',{identity:otherDevice})).json()).documents[one].trip,first);
  assert.deepEqual(await (await request(db,'workspace?since=1',{identity:a})).json(),{revision:1,unchanged:true});
  assert.deepEqual(await (await request(db,'workspace',{identity:otherAccount})).json(),{revision:0,documents:{}});
  assert.equal((await update(db,otherDevice,0,{[one]:null,[two]:null})).status,409);
  assert.equal((await update(db,a,1,{[one]:null,[two]:{trip:{}}})).status,422);
  assert.deepEqual(Object.keys((await (await request(db,'workspace',{identity:a})).json()).documents).sort(),[one,two].sort());
  const results=await Promise.all([update(db,a,1,{[one]:null}),update(db,otherDevice,1,{[two]:null})]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const saved=await (await request(db,'workspace',{identity:otherDevice})).json();
  assert.equal(Object.keys(saved.documents).length,1); assert.equal(saved.revision,2);
  const remaining=Object.keys(saved.documents)[0];
  assert.equal((await update(db,otherDevice,2,{[remaining]:null})).status,200);
  assert.deepEqual(await (await request(db,'workspace',{identity:a})).json(),{revision:3,documents:{}});
});

test('local SQLite migration, accounts and records survive a process reopening', async t=>{
  const dir=mkdtempSync(join(tmpdir(),'manxing-account-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'saved.sqlite'); let db=openAccountDatabase(path);
  const a=await register(db,'persistent');
  const data=trip('杭州'),key='trip:'+data.id;
  await update(db,a,0,{[key]:{trip:data}});
  db.close(); db=openAccountDatabase(path); t.after(()=>db.close());
  assert.deepEqual((await (await request(db,'workspace',{identity:a})).json()).documents[key],{trip:data});
});

test('managed Sites and the standalone service authenticate through their own entry points', async t=>{
  const db=openAccountDatabase(':memory:'); t.after(()=>db.close());
  const origin='https://example.qohn.chatgpt.site';
  const headers={'oai-authenticated-user-id':'fixture-user','oai-authenticated-user-email':'example@invalid.test'};
  const managed=await (await request(db,'session',{auth:null,origin,headers})).json();
  assert.equal(managed.mode,'sites'); assert.match(managed.user.id,/^site-[a-f0-9]{64}$/);
  assert.equal((await (await request(db,'session',{headers})).json()).user,null);
  assert.deepEqual(await (await request(db,'workspace',{auth:null,origin,headers:{...headers,'x-workspace-account':managed.user.id}})).json(),{revision:0,documents:{}});
  assert.equal((await request(db,'login',{auth:null,origin,method:'POST',body:{}})).status,404);
  assert.equal((await request(db,'workspace',{auth:null,origin})).status,401);
  assert.equal((await request(db,'session',{auth:null,origin})).headers.get('cache-control'),'private, no-store');
});
