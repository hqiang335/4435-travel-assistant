import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip} from '../public/demo/trip.js';
import {planTripChange,acceptTripProposal} from '../lib/trip-planner.mjs';
import {moveTripHistory,writeSavedTrip} from '../public/demo/trip-store.js';
import {newThread,memoryContext} from '../public/demo/assistant-memory.js';
import {applyPreferenceTurn} from '../public/demo/preference-records.js';
const env={AMAP_WEB_SERVICE_KEY:'unit-signing-secret'};
function example(){
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14'});
 for(const [i,id] of ['A','B','C'].entries())trip.place_refs[id]={id,name:'地点'+id,provider:'amap',providerId:'B0000'+id,city:'成都',coordinateSystem:'GCJ-02'};
 trip.activities=['A','B','C'].map(id=>({id:id.toLowerCase(),place:id,day:1,duration:60}));
 return {question:'优化第一天顺序，不删点',trip,day:1,memory:{revision:0,items:[]}};
}
function runtime(replies){return {repairUsed:false,signal:new AbortController().signal,check(){},report(){},tool:async(n,i,fn)=>fn(),model:async role=>{if(role==='reviewer')return {pass:true,issues:[]};return replies.shift()||{order:['a','c','b'],summary:'调整顺序'};}};}
const dependencies={detail:async id=>({provider_id:id,name:'地点'+id.at(-1),city:'成都',city_code:'028',location:{longitude:104+({A:0,B:0.02,C:0.01}[id.at(-1)]),latitude:30}}),providerFetch:async url=>{
 const u=new URL(url),from=Number(u.searchParams.get('origin').split(',')[0]),to=Number(u.searchParams.get('destination').split(',')[0]);
 return Response.json({status:'1',route:{paths:[{distance:'100',cost:{duration:String(Math.round(Math.abs(to-from)*60000))},steps:[]}]}});
}};
test('invalid planner deletion cannot be blessed by an approving reviewer',async()=>{
 const result=await planTripChange(example(),{day:1,operation:'reorder'},env,runtime([{order:['a','b']},{order:['a','b']}]),dependencies);
 assert.ok(!result.blocks.length);assert.match(result.answer,/原计划保留/);
});
test('signed proposal accepts once at its version; tampering, newer trip and changed memory fail',async()=>{
 const input=example(),result=await planTripChange(input,{day:1,operation:'reorder'},env,runtime([]),dependencies);
 const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(proposal);assert.deepEqual(proposal.next.activities.map(a=>a.id),['a','c','b']);
 const accepted=await acceptTripProposal({proposal,current:input.trip,memory_revision:0},env);assert.equal(accepted.next.version,2);
 await assert.rejects(acceptTripProposal({proposal,current:accepted.next,memory_revision:0},env),/行程已更新/);
 await assert.rejects(acceptTripProposal({proposal,current:input.trip,memory_revision:1},env),/偏好已改变/);
 const changed=structuredClone(proposal);changed.next.activities[0].duration=99;
 await assert.rejects(acceptTripProposal({proposal:changed,current:input.trip,memory_revision:0},env),/提案内容已变化/);
 const values=new Map(),storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
 writeSavedTrip(storage,input.trip,null);
 writeSavedTrip(storage,{...accepted.next,accepted_proposals:[proposal.id]},input.trip.version);
 const undone=await moveTripHistory(storage,input.trip.id,'undo',accepted.next.version);
 assert.deepEqual(undone.state.activities,input.trip.activities);
 await assert.rejects(acceptTripProposal({proposal,current:undone.state,memory_revision:0},env),/行程已更新/);
 const redone=await moveTripHistory(storage,input.trip.id,'redo',undone.state.version);
 assert.deepEqual(redone.state.accepted_proposals,[proposal.id]);
});
test('a cancelled/budget-exhausted run never returns an acceptable proposal',async()=>{
 const run=runtime([]);run.check=()=>{throw Error('RUN_BUDGET');};
 await assert.rejects(planTripChange(example(),{day:1,operation:'reorder'},env,run,dependencies),/RUN_BUDGET/);
});
test('a replacement that misses a reservation feeds back to research once and is reviewed again',async()=>{
 const input=example();input.question='把地点B换成餐馆，保留地点C预约';input.trip.activities[2]={...input.trip.activities[2],locked:true,fixed:720};
 const roles=[],tools=[];let searches=0;
 const run=runtime([]);run.model=async(role,data)=>{roles.push(role);if(role==='researcher')return {selected:[{id:searches===1?'B0000D':'B0000E'}]};if(role==='planner')return {order:['a','b','c']};return {pass:true,issues:[]};};
 run.tool=async(name,data,fn)=>{tools.push({name,data});return fn();};
 const deps={...dependencies,providerFetch:async(url,options)=>{
  const u=new URL(url);if(u.pathname.includes('/place/around')){searches++;return Response.json({status:'1',pois:[{id:searches===1?'B0000D':'B0000E',name:searches===1?'远餐馆':'近餐馆',type:'餐饮服务;中餐厅',typecode:'050100',cityname:'成都市',location:searches===1?'104.011,30':'104.0101,30',business:{cost:'60',rating:'4.5'}}]});}
  if((u.searchParams.get('origin')||'').startsWith('104.011')||(u.searchParams.get('destination')||'').startsWith('104.011'))return Response.json({status:'1',route:{paths:[{distance:'10000',cost:{duration:'7200'},steps:[]}]}});
  return dependencies.providerFetch(url,options);
 }};
 const result=await planTripChange(input,{day:1,operation:'replace',target:'地点B',kinds:['restaurant'],budget:80,exclude_terms:[]},env,run,deps);
 assert.equal(searches,2);assert.equal(run.repairUsed,true);assert.deepEqual(roles,['researcher','planner','researcher','reviewer']);
 assert.equal(tools.find(t=>t.name==='research_repair').data.latest_arrival,720);
 const p=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,result.answer);assert.equal(p.next.place_refs[p.next.activities[1].place].name,'近餐馆');assert.deepEqual(p.next.activities[2],input.trip.activities[2]);
});
test('optimization can repair an older flat park/tea itinerary using verified parent identity',async()=>{
 const input=example();input.trip.activities=[input.trip.activities[0],input.trip.activities[2],input.trip.activities[1]];
 const deps={...dependencies,detail:async id=>({...await dependencies.detail(id),...(id.endsWith('B')?{parent_id:'B0000A'}:{})})};
 const run=runtime([{order:['a','c','b']}]);
 const result=await planTripChange(input,{day:1,operation:'reorder'},env,run,deps),p=result.blocks.find(b=>b.type==='proposal')?.proposal;
 assert.ok(p,result.answer);assert.deepEqual(p.next.activities.map(a=>a.id),['a','b','c']);assert.equal(p.next.activities[1].parent_activity_id,'a');
 const accepted=await acceptTripProposal({proposal:p,current:input.trip,memory_revision:0},env);assert.equal(accepted.next.activities[1].parent_activity_id,'a');
});
test('an early morning preference still constrains actual scheduling after ten later messages',async()=>{
 const input=example();input.trip.days[0].start=600;input.trip.activities.forEach(a=>a.duration=90);
 const thread=newThread({trip:input.trip,day:1},{type:'place',place_id:'B0000C',day:1});
 for(const [i,content] of ['这站保留在上午',...Array(10).fill('附近还有什么可以看看')].entries()){
  const message={id:'morning-'+i,role:'user',content};thread.messages.push(message);
  if(i===0)applyPreferenceTurn(thread,message,{mode:'manage',operations:[{action:'save',scope:'trip',day:1,key:'morning_anchor',value:'B0000C',quote:content,text:content}]});
 }
 input.memory=memoryContext(thread);assert.ok(input.memory.items.some(m=>m.key==='morning_anchor'&&m.source_id==='morning-0'));
 // The model and an approving Reviewer cannot make the invalid noon arrival acceptable.
 const result=await planTripChange(input,{day:1,operation:'reorder'},env,runtime([{order:['a','b','c']}]),dependencies);
 const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(proposal,result.answer);
 assert.deepEqual(proposal.next.activities.map(a=>a.id),['a','c','b']);assert.ok(proposal.after.find(a=>a.id==='c').start<720);
});
test('planner and signed acceptance permit evening plans without an end constraint',async()=>{
 const input=example();input.trip.days[0].start=1020;input.trip.activities.forEach(a=>a.duration=90);
 assert.equal(input.trip.days[0].end,null);
 const result=await planTripChange(input,{day:1,operation:'reorder'},env,runtime([]),dependencies);
 const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(proposal,result.answer);
 assert.ok(proposal.after.at(-1).end>1080);
 const accepted=await acceptTripProposal({proposal,current:input.trip,memory_revision:0},env);
 assert.equal(accepted.next.days[0].end,null);
 input.trip.days[0].end=1080;
 const limited=await planTripChange(input,{day:1,operation:'reorder'},env,runtime([]),dependencies);
 assert.equal(limited.blocks.some(b=>b.type==='proposal'),false);
});
