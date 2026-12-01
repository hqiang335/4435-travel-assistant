import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scryptSync} from 'node:crypto';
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
async function register(db, name) {
  const r = await request(db,'register',{method:'POST',body:{email:name+'@example.test',password:'example-local-pass-2026'}});
  assert.equal(r.status,200);
  const {user} = await r.json();
  return {cookie:r.headers.get('set-cookie').split(';')[0], 'x-workspace-account':user.id};
}
function trip(city) { return createTrip({city,startDate:'2026-12-02',endDate:'2026-12-02'}); }
const update = (db, identity, n, changes) => request(db,'workspace',{method:'PUT',identity,body:{baseRevision:n,changes}});

test('Studio email sessions survive the embedded page and expire in the same cookie partition', async t => {
  const db = openAccountDatabase(':memory:');
  t.after(() => db.close());
  const origin = 'https://travel-example.ms.show';
  const body = {email:'studio@example.test',password:'test-studio-password'};
  const signup = await request(db,'register',{method:'POST',origin,headers:{origin},body});
  assert.equal(signup.status,200);
  const header = signup.headers.get('set-cookie');
  assert.match(header,/^__Host-manxing_studio_session=/);
  for (const flag of ['Path=/','HttpOnly','Secure','SameSite=None','Partitioned']) assert.ok(header.split('; ').includes(flag));
  const identity = {cookie:header.split(';')[0]};
  const session = await (await request(db,'session',{origin,identity})).json();
  assert.equal(session.user.name,body.email);
  const logout = await request(db,'logout',{method:'POST',origin,headers:{origin},identity,body:{}});
  assert.match(logout.headers.get('set-cookie'),/Partitioned; Max-Age=0/);
  assert.equal((await (await request(db,'session',{origin,identity})).json()).user,null);
  const standalone = await request(db,'login',{method:'POST',origin:'https://travel.example.test',body});
  assert.match(standalone.headers.get('set-cookie'),/^manxing_local_session=.*SameSite=Lax; Secure/);
  assert.doesNotMatch(standalone.headers.get('set-cookie'),/Partitioned/);
});

test('guest, authenticated local sessions and origin protections have independent boundaries', async t => {
  const db=openAccountDatabase(':memory:'); t.after(()=>db.close());
  assert.deepEqual(await (await request(db,'session')).json(),{mode:'local',user:null,storage:'ready'});
  const a=await register(db,'local_alice');
  assert.equal((await request(db,'workspace')).status,401);
  assert.equal((await request(db,'workspace',{identity:{...a,'x-workspace-account':'local-other'}})).status,401);
  assert.equal((await request(db,'workspace',{identity:a})).status,200);
  const bad=await request(db,'login',{method:'POST',body:{email:'local_alice@example.test',password:'incorrect-password'}});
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
  const b=await request(db,'login',{method:'POST',body:{email:'local_owner@example.test',password:'example-local-pass-2026'}});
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

test('standalone email login normalizes addresses, keeps old owners and works behind HTTPS', async t => {
  const db=openAccountDatabase(':memory:'); t.after(()=>db.close());
  const origin='https://travel.example.test', password='example-local-pass-2026';
  const submit=(path,body)=>request(db,path,{origin,method:'POST',headers:{origin},body:{...body,password}});
  for (const email of ['classmate','user@','a@.cn','a..b@qq.com','ab@foo-.cn','a'.repeat(65)+'@qq.com'])
    assert.equal((await submit('register',{email})).status,400);
  const create=await submit('register',{email:'  Class+Tour@QQ.COM  '});
  assert.equal(create.status,200); assert.match(create.headers.get('set-cookie'),/; Secure/);
  const first=(await create.json()).user;
  assert.equal(first.name,'class+tour@qq.com');
  assert.equal((await submit('register',{email:first.name})).status,409);
  assert.deepEqual((await (await submit('login',{identifier:'CLASS+TOUR@qq.com'})).json()).user,first);

  // This row has the historical schema and password format from the username-only classroom release.
  const salt='legacy-salt';
  const hash=scryptSync(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024});
  db.prepare('INSERT INTO local_users(username,owner,salt,password_hash) VALUES (?,?,?,?)').bind('旧同学','local-legacy',salt,hash.toString('hex')).run();
  const original=await submit('login',{username:'旧同学'});
  assert.equal((await original.json()).user.id,'local-legacy');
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

test('two simultaneous email registrations create one owner', async t => {
  const db = openAccountDatabase(':memory:');
  t.after(() => db.close());
  const submit = () => request(db,'register',{method:'POST',body:{email:'same-person@example.test',password:'classroom-test-pass'}});
  const results = await Promise.all([submit(),submit()]);
  assert.deepEqual(results.map(r => r.status).sort(),[200,409]);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM local_users').first().n,1);
});

function checkpointFixture(t) {
  const parent = mkdtempSync(join(tmpdir(),'manxing-cloud-test-'));
  const directory = join(parent,'checkpoints');
  t.after(() => rmSync(parent,{recursive:true,force:true}));
  const open = () => openAccountDatabase(undefined,{snapshotDirectory:directory});
  return {directory,open};
}

test('a new instance restores accounts, edits, and revoked sessions from closed snapshots', async t => {
  const {directory,open} = checkpointFixture(t);
  let db = open();
  const owner = await register(db,'cloud-owner');
  const other = await register(db,'cloud-other');
  const data = trip('广州'), key = 'trip:'+data.id;
  assert.equal((await update(db,owner,0,{[key]:{trip:data}})).status,200);
  db.close();
  db = open();
  assert.deepEqual((await (await request(db,'workspace',{identity:owner})).json()).documents[key],{trip:data});
  assert.deepEqual((await (await request(db,'workspace',{identity:other})).json()).documents,{});
  assert.equal((await request(db,'logout',{method:'POST',identity:owner,body:{}})).status,200);
  db.close();
  db = open();
  t.after(() => db.close());
  assert.equal((await request(db,'workspace',{identity:owner})).status,401);
  assert.equal((await request(db,'workspace',{identity:other})).status,200);
  assert.equal(readdirSync(directory).length,2);
});

test('a truncated newest snapshot falls back to its predecessor and an unreadable store cannot start empty', async t => {
  const {directory,open} = checkpointFixture(t);
  const db = open();
  const owner = await register(db,'restore');
  const data = trip('成都'), key = 'trip:'+data.id;
  await update(db,owner,0,{[key]:{trip:data}});
  await update(db,owner,1,{[key]:null});
  db.close();
  const [newest,previous] = readdirSync(directory).sort().reverse();
  writeFileSync(join(directory,newest),'interrupted');
  const restored = open();
  assert.deepEqual((await (await request(restored,'workspace',{identity:owner})).json()).documents[key],{trip:data});
  restored.close();
  writeFileSync(join(directory,previous),'interrupted');
  assert.throws(open,/无法校验/);
});

test('writes are acknowledged only after the persistent directory accepts them; retry preserves the version', async t => {
  const {directory,open} = checkpointFixture(t);
  const db = open();
  const owner = await register(db,'retry');
  const data = trip('广州'), key = 'trip:'+data.id;
  renameSync(directory,directory+'-offline');
  assert.equal((await update(db,owner,0,{[key]:{trip:data}})).status,503);
  assert.equal((await request(db,'workspace',{identity:owner})).status,503);
  renameSync(directory+'-offline',directory);
  assert.equal((await update(db,owner,0,{[key]:{trip:data}})).status,409);
  db.close();
  const restored = open();
  t.after(() => restored.close());
  assert.deepEqual(await (await request(restored,'workspace',{identity:owner})).json(),{revision:1,documents:{[key]:{trip:data}}});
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
