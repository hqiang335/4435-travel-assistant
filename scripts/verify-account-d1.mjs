import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {getPlatformProxy} from 'wrangler';
import {handleAccountRequest} from '../lib/account-workspace.mjs';
import {createTrip} from '../public/demo/trip.js';

// Real local D1, with two fixture identities at the boundary normally supplied by Sites dispatch.
const runtime=await getPlatformProxy({configPath:'dist/server/wrangler.json',persist:false});
try {
  const db=runtime.env.DB;
  const journal=JSON.parse(await readFile(new URL('../drizzle/meta/_journal.json',import.meta.url),'utf8'));
  for(const {tag} of journal.entries){
    const sql=await readFile(new URL('../drizzle/'+tag+'.sql',import.meta.url),'utf8');
    await db.batch(sql.split('--> statement-breakpoint').map(s=>s.trim()).filter(Boolean).map(s=>db.prepare(s)));
  }
  async function call(visitor,path,{id,method='GET',body}={}){
    const headers={'oai-authenticated-user-id':visitor,'oai-authenticated-user-email':visitor+'@example.test','content-type':'application/json'};
    if(id)headers['x-workspace-account']=id;
    return handleAccountRequest(new Request('https://acceptance.chatgpt.site/api/account/'+path,{headers,method,body:body&&JSON.stringify(body)}),db);
  }
  const a=(await (await call('first','session')).json()).user.id;
  const b=(await (await call('second','session')).json()).user.id;
  const trip=createTrip({city:'广州',startDate:'2026-12-01',endDate:'2026-12-01'}),key='trip:'+trip.id;
  const save=(baseRevision,changes)=>call('first','workspace',{id:a,method:'PUT',body:{baseRevision,changes}});
  assert.equal((await save(0,{[key]:{trip}})).status,200);
  assert.deepEqual((await (await call('first','workspace',{id:a})).json()).documents[key],{trip});
  assert.deepEqual((await (await call('second','workspace',{id:b})).json()).documents,{});
  assert.equal((await call('second','workspace',{id:a})).status,401);
  assert.equal((await save(0,{[key]:null})).status,409);
  assert.deepEqual(await (await call('first','workspace?since=1',{id:a})).json(),{revision:1,unchanged:true});
  assert.equal((await save(1,{[key]:null})).status,200);
  assert.deepEqual(await (await call('first','workspace',{id:a})).json(),{revision:2,documents:{}});
  console.log('D1 verification passed: migrations, two owners, saved readback, conditional polling, stale-write protection and deletion.');
} finally { await runtime.dispose(); }
