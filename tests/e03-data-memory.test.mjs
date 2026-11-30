import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizePlace} from '../lib/place-service.mjs';
import {normalizeRoutes} from '../lib/route-service.mjs';
import {createPlaceDiscovery,matchesKind,belonging} from '../lib/place-discovery.mjs';
import {newThread,forgetMemory,memoryContext} from '../public/demo/assistant-memory.js';
import {applyPreferenceTurn} from '../public/demo/preference-records.js';
import {safeMarkdown} from '../public/demo/assistant-blocks.js';
import {createTrip} from '../public/demo/trip.js';
import {validateChanges} from '../lib/trip-planner.mjs';
test('real POI replay retains business and nested transit station data',async()=>{
 const samples=JSON.parse(await readFile('docs/verification/e03/data/samples.json','utf8'));
 let count=0;
 for(const s of samples.filter(s=>s.path.includes('/place/')))for(const raw of (s.body.pois||[]).slice(0,9)){
  const p=normalizePlace(raw,'成都');
  if(raw.business?.rating){assert.equal(p.rating,Number(raw.business.rating));count++;}
  if(raw.business?.cost)assert.equal(p.average_spend,Number(raw.business.cost));
  if(raw.business?.tel)assert.equal(p.phone,raw.business.tel);
  if(typeof raw.parent==='string')assert.equal(p.parent_id,raw.parent||null);
 }
 assert.ok(count>=9);
 const s=samples.find(s=>s.path.includes('/transit/'));
 const result=normalizeRoutes(s.body,{mode:'transit'},s.path),step=result.alternatives[0].steps.find(s=>s.mode==='transit');
 assert.equal(step.entrance,'B口');assert.equal(step.exit,'东出口');assert.equal(step.stop_count,8);assert.equal(step.alighting_stop,'成都东客站');
});
test('place query cache includes category, budget, exclusions and anchor; keywords never erase types',async()=>{
 let calls=0;
 const anchor={provider_id:'B00001',name:'测试园',city:'成都',location:{longitude:104,latitude:30},children:[]};
 const fetcher=async url=>{calls++;const u=new URL(url);assert.ok(u.searchParams.get('types'));assert.equal(u.searchParams.get('show_fields'),'business,children,indoor,navi,photos');return Response.json({status:'1',pois:[{id:'B00002',name:'测试菜馆',cityname:'成都',type:'餐饮服务;中餐厅',typecode:'050100',location:'104.001,30',business:{rating:'4.5',cost:'60'}}]});};
 const discovery=createPlaceDiscovery({AMAP_WEB_SERVICE_KEY:'fake'},{providerFetch:fetcher});
 const input={anchor,city:'成都',kinds:['restaurant'],keyword:'川菜'};
 assert.equal((await discovery.search(input)).candidates.length,1);await discovery.search(input);assert.equal(calls,1);
 assert.equal((await discovery.search({...input,budget:50})).candidates.length,0);assert.equal(calls,2);
 assert.equal((await discovery.search({...input,exclude_ids:['B00002']})).candidates.length,0);assert.equal(calls,3);
 assert.equal(matchesKind({name:'某茶叶专卖店',category:'购物;茶叶专卖',typecode:'061200'},'tea'),false);
 assert.equal(belonging({provider_id:'B00002',parent_id:'B00001'},anchor).kind,'inside');assert.equal(belonging({provider_id:'B00003',address:'隔壁街'},anchor).kind,'nearby');
});
test('constraints retain source beyond six turns, accumulate dislikes and forget cannot re-enter summary',()=>{
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14'}),thread=newThread({trip,day:1});
 for(const [i,q] of ['不要火锅','人均80元以内','不要甜品',...Array(9).fill('附近还有什么')].entries()){
  const m={id:'u'+i,role:'user',content:q};thread.messages.push(m);
  const entry=[['exclude_food',['火锅']],['dining_budget',80],['exclude_food',['甜品']]][i];
  if(entry)applyPreferenceTurn(thread,m,{mode:'answer',operations:[{action:'save',key:entry[0],value:entry[1],scope:'trip',quote:q,text:q}]});
 }
 let context=memoryContext(thread);assert.equal(context.items.length,3);assert.ok(context.summary.some(s=>s.source_id==='u0'));assert.equal(context.items[1].value,80);
 const oldRevision=thread.memory.revision;forgetMemory(thread,thread.memory.items[0].id);context=memoryContext(thread);
 assert.ok(thread.memory.revision>oldRevision);assert.ok(!context.items.some(x=>x.source_id==='u0'));assert.ok(!context.summary.some(x=>x.source_id==='u0'));
 assert.ok(!context.history.some(x=>x.content==='不要火锅'));
});
test('safe legacy markdown renders emphasis and refuses executable markup or source links',()=>{
 const html=safeMarkdown('**茶馆**\n\n- 第一项\n- 第二项\n\n<script>alert(1)</script>[evil]',[{id:'evil',url:'javascript:alert(1)'}]);
 assert.ok(html.includes('<strong>茶馆</strong>'));assert.ok(html.includes('<ul>'));assert.ok(!html.includes('<script>'));assert.ok(!html.includes('href="javascript:'));
});
test('deterministic reviewer rejects deleted stops, fixed edits, cross-day mutations and changed accounts',()=>{
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-15'});
 for(const id of ['A','B','C'])trip.place_refs[id]={id,name:id,provider:'amap',providerId:'B0000'+id,city:'成都',coordinateSystem:'GCJ-02'};
 trip.activities=[{id:'a',place:'A',day:1,duration:60,locked:true,fixed:540},{id:'b',place:'B',day:1,duration:60},{id:'c',place:'C',day:2,duration:60}];
 const change=fn=>{const next=structuredClone(trip);fn(next);return validateChanges(trip,next,1,'reorder');};
 assert.ok(change(t=>t.activities.splice(1,1)).length);assert.ok(change(t=>t.activities[0].duration=30).length);assert.ok(change(t=>t.activities[2].day=1).length);assert.ok(change(t=>t.paid.push({amount:30,scope:'person'})).length);
 assert.deepEqual(validateChanges(trip,structuredClone(trip),1,'reorder'),[]);
});
