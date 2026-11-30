import test from 'node:test';import assert from 'node:assert/strict';
import {createTrip,isTrip} from '../public/demo/trip.js';
import {rescheduleTrip} from '../public/demo/reschedule.js';
import {shareSnapshot} from '../public/demo/sharing.js';
import {normalizePreferences,preferenceChoices} from '../public/demo/trip-preferences.js';
import {displayCandidates} from '../lib/place-candidates.mjs';
import {rememberRoute,cachedRoute,fetchRoute,clearRouteCache} from '../public/demo/route-cache.js';
import {createRuntime} from '../lib/agent-runtime.mjs';
test('date shift retains day count, real ledger dates and amounts, and excludes historical dates from sharing',()=>{
 const t=createTrip({city:'杭州',startDate:'2026-12-05',endDate:'2026-12-07'});t.expenses=[{id:'expense',place_id:null,name:'已付酒店',date:'2026-12-05',category:'住宿',amount_fen:9900}];const n=rescheduleTrip(t,'2026-12-20');assert.equal(isTrip(n),true);assert.deepEqual(n.expenses,t.expenses);assert.deepEqual(n.days.map(d=>d.date),['2026-12-20','2026-12-21','2026-12-22']);assert.equal(n.version,t.version);assert.ok(!JSON.stringify(shareSnapshot(n,'view')).includes('expense_dates'));assert.equal(t.days[0].date,'2026-12-05');
});
test('all preference categories retain custom text up to 500 characters and new presets',()=>{
 const p=normalizePreferences(Object.fromEntries(['interests','tastes','avoids','spending','pace'].map(k=>['custom_'+k,'文'.repeat(501)])));for(const k of ['interests','tastes','avoids','spending','pace'])assert.equal(p['custom_'+k].length,500);assert.ok(preferenceChoices.interests.includes('美术展览'));assert.ok(!preferenceChoices.interests.includes('美食'));assert.ok(preferenceChoices.tastes.includes('咸鲜'));
});
test('displayed search candidates dedupe IDs and omit transit and child facilities of a returned parent',()=>{
 const main={provider_id:'MAIN1',name:'玄武湖景区',category:'风景名胜'},bus={provider_id:'BUS11',name:'玄武湖公园(公交站)',category:'交通设施服务;公交车站'},child={provider_id:'CHILD',name:'售票处',parent_id:'MAIN1'};assert.deepEqual(displayCandidates([main,bus,child,main]).map(p=>p.provider_id),['MAIN1']);assert.deepEqual(displayCandidates([bus],bus.name),[bus]);
});
test('stale successful route remains visible during refresh and failed refresh, with retries coalesced',async()=>{
 clearRouteCache();const now=Date.now,at=now();Date.now=()=>at;const q={city:'杭州',origin:'120,30',destination:'120.1,30.1',mode:'walking'};rememberRoute(q,{ok:true,alternatives:[{minutes:9}]});Date.now=()=>at+300001;
 try{assert.equal(cachedRoute(q).alternatives[0].minutes,9);assert.equal(cachedRoute(q).stale,true);let calls=0;const load=async()=>{calls++;await new Promise(r=>setTimeout(r,5));throw Error('offline');};await Promise.all([fetchRoute(q,load),fetchRoute(q,load)]);assert.equal(calls,1);assert.equal(cachedRoute(q).refresh_failed,true);assert.equal(cachedRoute(q).alternatives[0].minutes,9);assert.equal(cachedRoute({...q,destination:'121,31'}),null);}finally{Date.now=now;clearRouteCache();}
});
test('transient model limit automatically retries and records provider rate limit separately',async()=>{
 let calls=0;const run=createRuntime({DEEPSEEK_API_KEY:'unit'},{modelFetch:async()=>++calls===1?Response.json({},{status:429}):Response.json({choices:[{message:{content:'完成'},finish_reason:'stop'}],usage:{}})});await run.modelTransport('conversation','https://example.com',{});assert.equal(calls,2);assert.ok(run.trace.some(t=>t.status==='retry'&&t.http_status===429));run.finish();
});
