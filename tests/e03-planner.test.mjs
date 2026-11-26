import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip} from '../public/demo/trip.js';
import {planTripChange,acceptTripProposal} from '../lib/trip-planner.mjs';
import {newThread,rememberUser,memoryContext} from '../public/demo/assistant-memory.js';
import {makeArrangement} from '../public/demo/arrangements.js';
import {withoutLocks} from '../public/demo/activity-policy.js';
const env={AMAP_WEB_SERVICE_KEY:'unit-signing-secret'};
function example(){
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14',dayStart:540});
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
 const accepted=await acceptTripProposal({proposal,current:input.trip,memory_revision:0},env);assert.equal(accepted.next.version,2);assert.ok(accepted.next.accepted_proposals.includes(proposal.id));
 await assert.rejects(acceptTripProposal({proposal,current:accepted.next,memory_revision:0},env),/行程已更新/);
 await assert.rejects(acceptTripProposal({proposal,current:input.trip,memory_revision:1},env),/偏好已改变/);
 const changed=structuredClone(proposal);changed.next.activities[0].duration=99;
 await assert.rejects(acceptTripProposal({proposal:changed,current:input.trip,memory_revision:0},env),/提案内容已变化/);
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
 assert.equal(searches,2);assert.equal(run.repairUsed,true);assert.deepEqual(roles,['researcher','researcher','reviewer']);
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
  const message={id:'morning-'+i,role:'user',content};thread.messages.push(message);rememberUser(thread,message);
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

test('targeted hotel/reservation/arrival stay edits keep their real time and support relative requests',async()=>{
 for(const [kind,question,expected] of [['hotel','地点B多停留1小时',120],['reservation','地点B少停留15分钟',45],['station_arrival','地点A改成1小时30分钟',90]]) {
  const input=example(),index=kind==='station_arrival'?0:1,target=input.trip.activities[index];
  Object.assign(target,makeArrangement(kind,index?660:540,index?720:undefined,undefined,''));
  input.question=question;input.trip=withoutLocks(input.trip);
  const result=await planTripChange(input,{day:1,operation:'duration',target:'地点'+target.place,minutes:60},env,runtime([]),dependencies);
  const p=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,result.answer);
  assert.equal(p.next.activities[index].duration,expected);
  assert.deepEqual({...p.next.activities[index],duration:target.duration},input.trip.activities[index]);
  assert.deepEqual(p.next.activities.filter(a=>a.id!==target.id),input.trip.activities.filter(a=>a.id!==target.id));
  const accepted=await acceptTripProposal({proposal:p,current:input.trip,memory_revision:0},env);assert.equal(accepted.next.activities[index].duration,expected);
 }
});

test('manual start is retained during a stay edit; a downstream deadline rejects the candidate',async()=>{
 const input=example();input.question='地点B多留1小时';input.trip.activities[1].planned_start=660;
 Object.assign(input.trip.activities[2],makeArrangement('reservation',750,760,undefined,''));
 const result=await planTripChange(input,{day:1,operation:'duration',target:'地点B',minutes:60},env,runtime([]),dependencies);
 assert.equal(result.blocks.length,0);assert.match(result.answer,/地点C.*最晚到达/);assert.equal(input.trip.activities[1].duration,60);
});

test('completed activity and departure buffer cannot become a normal stay edit',async()=>{
 for(const done of [false,true]){
  const input=example();input.question='地点C多留一小时';
  Object.assign(input.trip.activities[2],done?{done:true,start:750}:makeArrangement('station_departure',840,undefined,30,''));
  const result=await planTripChange(input,{day:1,operation:'duration',target:'地点C',minutes:60},env,runtime([]),dependencies);
  assert.equal(result.blocks.length,0);assert.match(result.answer,done?/已经完成/:/缓冲/);
 }
});
for(const mode of ['walking','cycling','transit','driving'])test(`reorder uses ${mode} costs and preserves each activity transport and duration`,async()=>{
 const input=example();input.trip.activities.forEach(a=>a.travel_mode=mode);const queries=[];
 const deps={...dependencies,providerFetch:async raw=>{const u=new URL(raw);queries.push(u);const from=Number(u.searchParams.get('origin').split(',')[0]),to=Number(u.searchParams.get('destination').split(',')[0]),duration=String(Math.round(Math.abs(to-from)*60000));return Response.json({status:'1',route:{paths:[{distance:'100',cost:{duration},duration,steps:[]}],transits:[{cost:{duration,transit_fee:'2'},duration,distance:'100',segments:[]}]}});}};
 const result=await planTripChange(input,{day:1,operation:'reorder',structured_task:true},env,runtime([]),deps),p=result.blocks.find(b=>b.type==='proposal')?.proposal;
 assert.ok(p,result.answer);assert.equal(p.after.length,3);assert.deepEqual(p.next.activities.map(a=>a.id),['a','c','b']);assert.ok(p.next.activities.every(a=>a.travel_mode===mode&&a.duration===60));assert.ok(queries.every(q=>q.pathname.includes(mode==='transit'?'transit':mode==='cycling'?'bicycling':mode)));
 if(mode==='transit')assert.ok(queries.every(q=>q.searchParams.get('date')==='2026-11-14'&&q.searchParams.get('time')));
 input.trip.activities=p.next.activities;const stable=await planTripChange(input,{day:1,operation:'reorder',structured_task:true},env,runtime([{order:['a','c','b']}]),deps);assert.equal(stable.blocks.some(b=>b.type==='proposal'),false);assert.match(stable.answer,/顺路|不调整|无需/);
});

test('review repair cannot publish a slower reorder over a valid original schedule',async()=>{
 const input=example(),run=runtime([]);let reviews=0;
 run.model=async role=>role==='reviewer'?{pass:++reviews>1,issues:[{message:'unit repair'}]}:{order:reviews?['c','a','b']:['a','c','b']};
 const result=await planTripChange(input,{day:1,operation:'reorder',structured_task:true},env,run,dependencies);
 assert.equal(result.blocks.some(b=>b.type==='proposal'),false);assert.equal(result.task.status,'unchanged');assert.match(result.answer,/保留原行程/);
});
