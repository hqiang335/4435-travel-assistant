import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createTrip,placeReference} from '../public/demo/trip.js';
import {containmentEvidence} from '../public/demo/place-containment.js';
import {findParentActivity,insertActivity} from '../public/demo/trip-groups.js';
import {resolveRequestedPlace,requestedPlaceName} from '../lib/place-identity.mjs';
import {planTripChange,validateChanges,acceptTripProposal} from '../lib/trip-planner.mjs';
import {newThread,memoryContext} from '../public/demo/assistant-memory.js';
import {applyPreferenceTurn} from '../public/demo/preference-records.js';
const places=JSON.parse(await readFile('docs/verification/e03/feedback2/places.json','utf8'));
const evidence=JSON.parse(await readFile('docs/verification/e03/feedback2/containment-results.json','utf8'));
const env={AMAP_WEB_SERVICE_KEY:'feedback2-unit-key'},records=Object.fromEntries(Object.values(places).map(p=>['amap-'+p.provider_id,p]));
const tripFor=ids=>{const trip=createTrip({city:'成都',startDate:'2026-11-15',endDate:'2026-11-15',dayEnd:1300});for(const [i,id] of ids.entries()){const p=places[id],ref=placeReference(p,trip.city);trip.place_refs[ref.id]=ref;trip.activities.push({id:'a'+i,place:ref.id,day:1,duration:60});}return trip;};
test('real multi-city pairs use the same evidence for manual grouping and discovery; neighbours stay separate',()=>{
 for(const c of evidence.results){
  assert.equal(!!containmentEvidence(places[c.child],places[c.parent],places),c.expected,c.name);
  const trip=tripFor([c.parent]);trip.city=places[c.parent].city;
  assert.equal(!!findParentActivity(trip,places[c.child],1,records),c.expected,c.name);
 }
 assert.equal(containmentEvidence(places.B0FFGHAK5B,places.B0FFF6X49V,places).basis,'explicit_site_address');
 const trip=tripFor(['B0FFF6X49V','B001C7X8QA']),child={id:'book',place:'book',day:1,duration:45};
 insertActivity(trip,child,places.B0FFGHAK5B,records);assert.deepEqual(trip.activities.map(a=>a.id),['a0','book','a1']);assert.equal(child.parent_activity_id,'a0');
});
test('bounded ancestor chains work but nearby, station references and a distant namesake do not',()=>{
 const parent=places.B0FFF6X49V,child=places.B0FFGHAK5B;
 const middle={...places.B0FFFVUIQJ,parent_id:parent.provider_id};
 assert.equal(containmentEvidence({...child,address:''},parent,{middle}).basis,'provider_ancestry');
 for(const address of ['成都太古里附近','成都太古里对面','成都太古里地铁站旁','纱帽街8号(成都太古里地铁站步行100米)'])assert.equal(containmentEvidence({...child,address},parent),null,address);
 assert.equal(containmentEvidence({...child,location:{longitude:105,latitude:31}},parent),null);
 assert.equal(containmentEvidence({...child,city:'广州'},parent),null);
});
test('named addition resolves the requested shop and never substitutes an unrelated nearby result',async()=>{
 assert.equal(requestedPlaceName('想去方所书店，帮我安排一下'),'方所书店');assert.equal(requestedPlaceName('帮我加一家餐馆'),null);
 for(const q of ['想去一个人均80元的餐馆','加一家适合喝茶的店铺','加太古里附近的茶馆'])assert.equal(requestedPlaceName(q),null,q);
 let query;const dependencies={search:async q=>(query=q,{candidates:[places.B0FFGHAK5B]}),detail:async id=>places[id]};
 let r=await resolveRequestedPlace('太古里的方所书店',dependencies);assert.equal(r.place.provider_id,'B0FFGHAK5B');assert.equal(query,'太古里 方所书店');
 r=await resolveRequestedPlace('方所书店',{...dependencies,search:async()=>({candidates:[places.B001C00869]})});assert.equal(r.place,null);assert.equal(r.candidates.length,0);
 r=await resolveRequestedPlace('方所书店',{...dependencies,search:async()=>({candidates:[places.B0FFGHAK5B,{...places.B0FFGHAK5B,provider_id:'B00000OTHER',name:'方所(另一分店)'}]})});assert.equal(r.place,null);assert.equal(r.candidates.length,2);
});
function run(){return {signal:new AbortController().signal,repairUsed:false,check(){},report(){},tool:async(n,i,fn)=>fn(),model:async(role,data)=>role==='reviewer'?{pass:true,issues:[]}:{order:data.activities.map(a=>a.id)}};}
const deps={detail:async id=>places[id]||null,providerFetch:async url=>{assert.ok(!new URL(url).pathname.includes('/place/around'),'named addition must not use nearby category search');return Response.json({status:'1',route:{paths:[{distance:'300',cost:{duration:'300'},steps:[]}]}});},resolveRequested:async()=>({place:places.B0FFGHAK5B})};
test('named addition keeps the requested POI, inserts into its site and survives signed acceptance',async()=>{
 const trip=tripFor(['B0FFF6X49V','B001C7X8QA']),input={question:'加太古里的方所书店',trip,day:1,memory:{revision:0,items:[]}};
 const result=await planTripChange(input,{day:1,operation:'add',new_place:'太古里的方所书店',kinds:['visit'],minutes:45},env,run(),deps);
 const p=result.blocks[0]?.proposal;assert.ok(p,result.answer);const child=p.next.activities[1];assert.equal(p.next.place_refs[child.place].providerId,'B0FFGHAK5B');assert.equal(child.parent_activity_id,'a0');
 const saved=await acceptTripProposal({proposal:p,current:trip,memory_revision:0},env);assert.equal(saved.next.activities[1].duration,45);
});
test('first stop is a hard requirement for every candidate and acceptance, including fixed conflicts',async()=>{
 const trip=tripFor(['B0FFF6X49V','B001C7X8QA','B001C7YCM4']),input={question:'人民公园第一站',trip,day:1,memory:{revision:0,items:[]}};
 assert.ok(validateChanges(trip,trip,1,'reorder',null,{},'a1').some(s=>s.includes('第一站')));
 const runtime=run();runtime.model=async(role,data)=>role==='reviewer'?{pass:true,issues:[]}:{order:['a1','a0','a2']};
 let r=await planTripChange(input,{day:1,operation:'reorder',first_stop:'人民公园'},env,runtime,deps),p=r.blocks[0]?.proposal;assert.ok(p,r.answer);assert.equal(p.next.activities[0].id,'a1');
 const saved=await acceptTripProposal({proposal:p,current:trip,memory_revision:0},env);assert.equal(saved.next.activities[0].id,'a1');
 trip.activities[0]={...trip.activities[0],locked:true,fixed:540};r=await planTripChange(input,{day:1,operation:'reorder',first_stop:'人民公园'},env,run(),deps);assert.equal(r.blocks.length,0);assert.match(r.answer,/固定/);
});
test('reordering a previously flat bookstore groups it under Taikoo Li and preserves the remembered first stop',async()=>{
 const trip=tripFor(['B0FFF6X49V','B001C7X8QA','B0FFGHAK5B']),thread=newThread({trip,day:1}),msg={id:'source',role:'user',content:'第一站改成人民公园'};
 thread.messages.push(msg);
 applyPreferenceTurn(thread,msg,{mode:'manage',operations:[{action:'save',scope:'trip',day:1,key:'first_stop',value:'人民公园',text:msg.content,quote:msg.content}]});
 const memory=memoryContext(thread).items;
 assert.equal(memory[0].value,'人民公园');assert.equal(memory[0].scope.day,1);
 const input={question:'再优化一下，保留前面的要求',trip,day:1,memory:{revision:1,items:memory}};
 const runtime=run();runtime.model=async(role,data)=>role==='reviewer'?{pass:true,issues:[]}:{order:['a1','a0','a2']};
 const result=await planTripChange(input,{day:1,operation:'reorder'},env,runtime,deps),p=result.blocks[0]?.proposal;assert.ok(p,result.answer);
 assert.equal(p.next.activities[0].id,'a1');assert.equal(p.next.activities[2].parent_activity_id,'a0');
 const saved=await acceptTripProposal({proposal:p,current:trip,memory_revision:1},env);assert.equal(saved.next.activities[2].parent_activity_id,'a0');assert.equal(trip.activities[2].parent_activity_id,undefined);
});
