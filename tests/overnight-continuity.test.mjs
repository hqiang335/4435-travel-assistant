import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,isTrip,rescheduleTrip} from '../public/demo/trip.js';
import {setCandidate,setStay,dayMapPlaces} from '../public/demo/day-shortlists.js';
import {dayRouteStops,nightCandidates,compareHotel,overnightEndpoints} from '../public/demo/overnight.js';
import {schedule,validate} from '../public/demo/core.js';
import {moveGroupToDay,canChangeDay} from '../public/demo/trip-groups.js';
import {calendarRefs} from '../lib/travel-assistant.mjs';
import {researchVisitPlan,supportedVisitEstimate} from '../lib/itinerary-research.mjs';
import {planningPrompts} from '../public/demo/planning-prompts.js';
import {geographicOrders,validateAcrossDays} from '../lib/multi-day-planner.mjs';
import {acceptTripProposal,planTripChange,protectedActivity} from '../lib/trip-planner.mjs';
import {createDayEvaluator} from '../lib/day-transport.mjs';
import {overnightAdvice} from '../lib/overnight-advice.mjs';
import {writeSavedTrip,readSavedTrip,moveTripHistory} from '../public/demo/trip-store.js';

const env={AMAP_WEB_SERVICE_KEY:'route-fixture-only'};
function fixture(city='杭州'){
  const trip=createTrip({city,startDate:'2026-12-09',endDate:'2026-12-11',dayEnd:1380,lastDayEnd:1380});
  const names={A:'老城展馆',B:'滨江公园',C:'老街',D:'江畔展馆',H:'老城酒店',J:'江畔酒店',T:'出发车站',F:'园内展厅'};
  const x={A:0,B:.070,C:.005,D:.072,H:.002,J:.069,T:.08,F:.071},places={};
  for(const [id,name] of Object.entries(names)){
    trip.place_refs[id]={id,name,provider:'amap',providerId:'B0000'+id,city,coordinateSystem:'GCJ-02'};
    places[id]={name,provider_id:'B0000'+id,location:{longitude:110+x[id],latitude:30},city_code:'0571'};
  }
  trip.activities=['A','B','C','D'].map((id,i)=>({id:id.toLowerCase(),place:id,duration:60,day:i<2?1:2}));
  return {trip,places,day:1,question:'统筹前两天',memory:{revision:0,items:[]}};
}
const runtime=()=>({check(){},report(){},tool:(n,q,callback)=>callback(),model:async(role,data)=>role==='reviewer'?{pass:true,issues:[]}:{order:data.activities.map(a=>a.id)}});
const provider=async url=>{
  const u=new URL(url),t=u.pathname.includes('transit'),x=key=>Number(u.searchParams.get(key).split(',')[0]);
  const minutes=4+Math.round(Math.abs(x('origin')-x('destination'))*500)+(t?3:0);
  return Response.json({status:'1',route:{[t?'transits':'paths']:[{distance:'1000',cost:{duration:String(minutes*60)},...(t?{segments:[]}:{steps:[]})}]}});
};
const deps=input=>({providerFetch:provider,detail:async id=>input.places[id.at(-1)]});
const dayIds=(t,d)=>dayRouteStops(t,d).map(a=>a.place);

test('unselected lodging and meals stay off both days; choose, replace and cancel update both endpoints',()=>{
  const {trip:t}=fixture();setCandidate(t,1,'stay','H');setCandidate(t,1,'meal','J');
  assert.deepEqual(dayIds(t,1),['A','B']);assert.deepEqual(dayIds(t,2),['C','D']);
  setStay(t,1,2,'H');assert.deepEqual(dayIds(t,1),['A','B','H']);assert.deepEqual(dayIds(t,2),['H','C','D']);
  setStay(t,1,2,'J',true);assert.deepEqual(dayIds(t,1),['A','B','J']);assert.deepEqual(dayIds(t,2),['J','C','D']);
  delete t.days[0].overnight_place;assert.deepEqual(dayIds(t,2),['C','D']);assert.equal(t.activities.length,4);
});
test('old explicit arrival and departure are counted once; a round trip maps one hotel with both visits',()=>{
  const {trip:t}=fixture();setStay(t,1,3,'H');
  t.activities.splice(2,0,{id:'in',day:1,place:'H',duration:0,visit_kind:'stay'},{id:'out',day:2,place:'H',duration:0,visit_kind:'stay'});
  assert.deepEqual(dayIds(t,1),['A','B','H']);assert.deepEqual(dayIds(t,2),['H','C','D','H']);
  assert.equal(overnightEndpoints(t,1).last.place,'B');assert.equal(overnightEndpoints(t,1).first.place,'C');
  const pin=dayMapPlaces({rows:schedule(t,2),places:Object.values(t.place_refs)}).find(p=>p.id==='H');
  assert.equal(pin.visits.length,2);assert.ok(pin.labels.includes('宿'));
});
test('empty day supports same-hotel rest, hotel transfer, and last-day checkout',()=>{
  const {trip:t}=fixture();t.activities=t.activities.filter(a=>a.day!==2);setStay(t,1,3,'H');
  assert.deepEqual(dayIds(t,2),['H']);setStay(t,2,3,'J',true);
  assert.deepEqual(dayIds(t,2),['H','J']);assert.deepEqual(dayIds(t,3),['J']);
});
test('hotel comparison shows evening versus morning, missing leg, first train buffer and no candidate selection',async()=>{
  const {trip:t}=fixture('武汉');setCandidate(t,1,'stay','H');setCandidate(t,1,'stay','J');
  Object.assign(t.activities[2],{locked:true,fixed:590,arrival_buffer:30});
  const times={BH:4,HC:35,BJ:31,JC:6},calls=[];
  const lookup=async(a,b,day,at)=>{calls.push([a,b,day,at]);return {minutes:times[a+b],label:'公交'};};
  const [h,j]=await Promise.all(nightCandidates(t,1).map(id=>compareHotel(t,1,id,1030,lookup)));
  assert.deepEqual([h.evening.minutes,h.morning.minutes,h.total,h.lateBy],[4,35,39,15]);assert.equal(j.lateBy,0);
  assert.ok(calls.some(x=>x[2]===2&&x[3]===t.days[1].start));assert.ok(calls.some(x=>x[2]===1&&x[3]===1030));
  const missing=await compareHotel(t,1,'H',null,lookup);assert.equal(missing.evening,null);assert.equal(missing.total,null);
  assert.equal(t.days[0].overnight_place,undefined);
});
test('unknown lodging routes remain unknown, changing the hotel invalidates its old morning recommendation',()=>{
  const {trip:t}=fixture();setStay(t,1,2,'H');const old=dayRouteStops(t,2)[0].id;
  assert.equal(schedule(t,2)[1].start,null);setStay(t,1,2,'J',true);assert.notEqual(dayRouteStops(t,2)[0].id,old);
});
test('calendar and hotel locks reject date shifts, replacing or shortening a booked stay',()=>{
  const {trip:t}=fixture('上海');setStay(t,1,3,'H');t.days[1].overnight_locked=true;
  assert.throws(()=>setStay(t,1,3,'J',true),/锁定/);assert.throws(()=>setStay(t,1,2,'H'),/锁定/);
  assert.throws(()=>rescheduleTrip(t,'2026-12-10','2026-12-12'),/固定日期/);
  const n=structuredClone(t);n.days[1].overnight_place='J';assert.match(validate(n,t).join(),/住宿已锁定/);
});
test('a trip-wide proposal preserves paid events, restaurant candidates, booked hotel, long visits and author-selected dates',()=>{
  const {trip:t,places}=fixture('南京');setStay(t,1,2,'H');t.days[0].overnight_locked=true;
  setCandidate(t,2,'meal','T');t.activities[0].duration=220;t.activities[0].day_pinned=true;
  t.activities.push({id:'show',day:2,place:'T',duration:45,locked:true,fixed:1080,arrival_buffer:20});
  const candidates=geographicOrders(t,[1,2],places,['a']);
  assert.ok(candidates.length);for(const next of candidates){
    assert.deepEqual(validateAcrossDays(t,next,[1,2],['a']),[]);assert.deepEqual(next.days,t.days);
    assert.deepEqual(next.activities.find(a=>a.id==='a'),t.activities[0]);assert.deepEqual(next.activities.at(-1),t.activities.at(-1));
  }
  const wrong=structuredClone(t);wrong.activities[0].day=2;assert.ok(validateAcrossDays(t,wrong,[1,2],['a']).length);
  const booked=structuredClone(t);booked.activities.at(-1).fixed+=5;assert.ok(validateAcrossDays(t,booked,[1,2]).length);
  t.paid=[{activity:'b',amount:20}];const bad=structuredClone(t);bad.activities[1].day=2;assert.ok(validateAcrossDays(t,bad,[1,2]).length);
});
test('a scenic area and all of its children move together and a third date cannot be changed',()=>{
  const {trip:t,places}=fixture('成都');
  t.activities.splice(2,0,{id:'f',place:'F',day:1,parent_activity_id:'b',duration:30});t.activities.push({id:'rail',place:'T',day:3,duration:15,locked:true,fixed:1020});
  for(const n of geographicOrders(t,[1,2],places)){
    assert.deepEqual(validateAcrossDays(t,n,[1,2]),[]);const i=n.activities.findIndex(a=>a.id==='b');assert.equal(n.activities[i+1].id,'f');assert.equal(n.activities[i+1].day,n.activities[i].day);assert.deepEqual(n.activities.at(-1),t.activities.at(-1));
  }
  const wrong=structuredClone(t);wrong.activities.at(-1).day=2;assert.ok(validateAcrossDays(t,wrong,[1,2]).length);
});
test('arrival buffer catches missed flight check-in even when the flight itself is later',async()=>{
  const input=fixture('广州'),t=input.trip;setStay(t,1,2,'J');Object.assign(t.activities[2],{locked:true,fixed:575,arrival_buffer:30});
  const evaluate=createDayEvaluator({day:2,places:input.places,memory:[],env,run:runtime(),providerFetch:provider,protectedActivity});
  const checked=await evaluate(t);assert.ok(checked.errors.some(x=>x.includes('赶不上')));assert.equal(checked.rows[0].hotel_boundary,'departure');
});
test('signed multi-day preview is reversible, stale-safe, and repeated single/day-wide optimization keeps the lodging',async()=>{
  const input=fixture(),t=input.trip;setStay(t,1,2,'H');t.days[0].overnight_locked=true;setCandidate(t,1,'stay','J');
  const task={operation:'multi_day',day:1,planning_days:[1,2]}, plan=await planTripChange(input,task,env,runtime(),deps(input));
  const p=plan.blocks[0]?.proposal;assert.ok(p,plan.answer);assert.ok(p.before.some(r=>r.hotel_boundary));assert.ok(p.after.some(r=>r.day===2));
  assert.ok(p.next.activities.some(a=>t.activities.find(b=>b.id===a.id).day!==a.day));assert.equal(t.version,1);
  const accepted=(await acceptTripProposal({proposal:p,current:t,memory_revision:0},env)).next;
  assert.ok(isTrip(accepted));assert.deepEqual(accepted.days,t.days);
  await assert.rejects(acceptTripProposal({proposal:p,current:accepted,memory_revision:0},env),/已更新/);
  const changed=structuredClone(p);changed.scope_days=[1,3];await assert.rejects(acceptTripProposal({proposal:changed,current:t,memory_revision:0},env),/变化/);
  const mem=new Map(), storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
  writeSavedTrip(storage,t,null);writeSavedTrip(storage,accepted,t.version);
  assert.deepEqual(readSavedTrip(storage,t.id),accepted);const undo=await moveTripHistory(storage,t.id,'undo',accepted.version);
  assert.deepEqual(undo.state.activities,t.activities);assert.deepEqual((await moveTripHistory(storage,t.id,'redo',undo.state.version)).state.activities,accepted.activities);
  const nextInput={...input,trip:accepted}, repeat=await planTripChange(nextInput,task,env,runtime(),deps(input));
  assert.equal(repeat.blocks.length,0,repeat.answer);
  const single=await planTripChange(nextInput,{operation:'reorder',day:1},env,runtime(),deps(input));
  assert.deepEqual((single.blocks[0]?.proposal.next||accepted).activities.filter(a=>a.day===2),accepted.activities.filter(a=>a.day===2));
  assert.deepEqual((single.blocks[0]?.proposal.next||accepted).days,t.days);
});
test('missing route evidence or a failed review cannot become an accepted optimization',async()=>{
  const input=fixture(),task={operation:'multi_day',day:1},run=runtime();
  const unknown=await planTripChange(input,task,env,run,{...deps(input),providerFetch:async()=>Response.json({status:'1',route:{paths:[],transits:[]}})});
  assert.equal(unknown.blocks.length,0);assert.match(unknown.answer,/尚未|暂未/);
  run.model=async()=>({pass:false,issues:[{message:'请确认日期'}]});
  const rejected=await planTripChange(input,task,env,run,deps(input));assert.equal(rejected.blocks.length,0);
});
test('a hotel comparison in chat uses both ordinary sightseeing endpoints without a station and keeps the trip intact',async()=>{
  const input=fixture(),t=input.trip,task=()=>overnightAdvice(input,1,env,runtime(),deps(input));
  assert.match((await task()).answer,/滨江公园.*老街/);
  setCandidate(t,1,'stay','H');setCandidate(t,1,'stay','J');const original=structuredClone(t),r=await task();
  assert.match(r.answer,/老城酒店.*今晚到店.*明早出发.*合计/);assert.match(r.answer,/江畔酒店/);assert.deepEqual(t,original);
});
test('an actual ticket can be recorded at its exact departure even when the preceding activity already makes it late',()=>{
  const {trip:t}=fixture('西安');t.activities[0].duration=180;
  const next=structuredClone(t);
  Object.assign(next.activities[1],{appointment:true,locked:true,slot_locked:true,fixed:600,duration:0,arrival_buffer:30,reason:'用户固定的时段'});
  assert.ok(isTrip(next));assert.deepEqual(validate(next,t,true,'b'),[]);
  assert.ok(validate(next,next).some(v=>v.includes('晚于')));assert.throws(()=>rescheduleTrip(next,'2026-12-10','2026-12-12'),/固定日期/);
  const broken=structuredClone(next);broken.activities[0].duration=200;assert.ok(validate(broken,t,true,'b').length);
  const inserted=structuredClone(next);inserted.activities.unshift({id:'extra',day:1,place:'F',duration:30});assert.ok(validate(inserted,next).some(x=>x.includes('站序')));
});
test('multi-day compares both shortlisted hotel scenarios without promoting candidates or claiming unverified savings',async()=>{
  const input=fixture('苏州'),t=input.trip;
  setCandidate(t,1,'stay','J');setCandidate(t,1,'stay','H');
  const task={operation:'multi_day',day:1,planning_days:[1,2]}, result=await planTripChange(input,task,env,runtime(),deps(input));
  assert.ok(result.answer.includes('酒店'));
  if(result.blocks.length){assert.match(result.answer,/江畔酒店约.*老城酒店约/);assert.deepEqual(result.blocks[0].proposal.next.days,t.days);}
  const noHotelRoutes=async url=>{const p=new URL(url).searchParams;if([p.get('origin'),p.get('destination')].some(x=>x?.startsWith('110.069000')))return Response.json({status:'1',route:{paths:[],transits:[]}});return provider(url);};
  const missing=await planTripChange(input,task,env,runtime(),{...deps(input),providerFetch:noHotelRoutes});
  assert.equal(missing.blocks.length,0);assert.match(missing.answer,/江畔酒店.*无法确认/);assert.equal(t.days[0].overnight_place,undefined);
});
test('a booked hotel can be recorded despite an already impossible train transfer without silently changing any other stop',()=>{
  const {trip:t}=fixture();Object.assign(t.activities[2],{locked:true,fixed:545,arrival_buffer:10});
  const next=structuredClone(t);setStay(next,1,2,'J');next.days[0].overnight_locked=true;
  assert.deepEqual(validate(next,t,true,{stay:'J'}),[]);assert.ok(validate(next,next).some(x=>x.includes('晚于')));
  const wrong=structuredClone(next);wrong.activities[2].fixed=1000;assert.ok(validate(wrong,t,true,{stay:'J'}).length);
});
test('an explicit keep-on-this-day request survives acceptance and a later trip-wide shortcut',async()=>{
  const input=fixture();input.trip.activities[0].duration=200;
  const task={day:1,operation:'multi_day',planning_days:[1,2],keep_on_day:['a']};
  const first=await planTripChange(input,task,env,runtime(),deps(input)),p=first.blocks[0]?.proposal;
  assert.ok(p,first.answer);assert.match(p.summary,/固定游览日期/);
  const saved=(await acceptTripProposal({proposal:p,current:input.trip,memory_revision:0},env)).next;
  assert.equal(saved.activities.find(a=>a.id==='a').day_pinned,true);assert.equal(saved.activities.find(a=>a.id==='a').duration,200);
  const again=await planTripChange({...input,trip:saved},{day:1,operation:'multi_day'},env,runtime(),deps(input));
  const row=(again.blocks[0]?.proposal.next||saved).activities.find(a=>a.id==='a');assert.equal(row.day,1);assert.equal(row.day_pinned,true);
});
test('an empty rest day cannot absorb a distant visit to manufacture a shorter trip',()=>{
  const {trip,places}=fixture('北京');trip.days[2].rest_day=true;const candidates=geographicOrders(trip,[1,2,3],places);
  assert.ok(candidates.length);
  for(const candidate of candidates)assert.deepEqual(candidate.activities.filter(a=>a.day===3),[]);
});

test('a single pool uses empty days even when no guide sources are available, and the preview is signed',async()=>{
  const input=fixture('洛阳'),{trip}=input;
  trip.activities.forEach(a=>a.day=1);
  const original=structuredClone(trip),task={day:1,operation:'multi_day',planning_days:[1,2,3]};
  const answer=await planTripChange(input,task,env,runtime(),deps(input)),proposal=answer.blocks[0]?.proposal;
  assert.ok(proposal,answer.answer);assert.equal(new Set(proposal.next.activities.map(a=>a.day)).size,3);
  assert.ok(proposal.next.activities.every(a=>a.duration===60));assert.match(answer.answer,/用时待核实/);
  assert.deepEqual(trip,original);
  const accepted=await acceptTripProposal({proposal,current:original,memory_revision:0},env);
  assert.deepEqual(accepted.next.activities,proposal.next.activities);
  const tampered=structuredClone(proposal);tampered.next.activities[0].duration=320;
  await assert.rejects(acceptTripProposal({proposal:tampered,current:original,memory_revision:0},env),/提案内容已变化/);
});

test('guide durations on legacy and new activities protect manual values, prepayments and park groups',()=>{
  const {trip}=fixture();trip.activities.forEach(a=>a.day=1);
  const derived=structuredClone(trip);derived.activities[0].duration=180;derived.activities[0].duration_source='guide';
  const policy={updates:[{id:'a',minutes:180,source:'source1',quote:'建议游览三小时'}]};
  assert.deepEqual(validateAcrossDays(trip,derived,[1,2],[],policy),[]);
  for(const source of ['manual','guide']){
    const base=structuredClone(trip);base.activities[0].duration_source=source;
    assert.ok(validateAcrossDays(base,derived,[1,2],[],policy).length);
  }
  assert.ok(validateAcrossDays(trip,derived,[1,2],[],{...policy,keep_minutes:['a']}).length);
  assert.ok(validateAcrossDays(trip,derived,[1,2],[],{...policy,preserve_durations:true}).length);
  trip.paid=[{amount:20,activity:'a'}];assert.ok(validateAcrossDays(trip,derived,[1,2],[],policy).length);
});

test('a quoted time must belong to the activity and match the number, including Chinese and combined units',()=>{
  const p={id:'a',name:'福州老城展馆'},q={id:'b',name:'滨江公园'},visits=[p,q];
  const doc={id:'f',ids:['a','b'],label:'飞猪游览建议',excerpt:'老城展馆 建议参观三十至五十分钟。滨江公园 建议停留一小时四十五分。'};
  const accepted=(id,minutes,quote,subject)=>supportedVisitEstimate({minutes,quote,subject},doc,visits.find(v=>v.id===id),visits,'福州');
  assert.ok(accepted('a',40,'老城展馆 建议参观三十至五十分钟。'));
  assert.ok(accepted('b',105,'建议停留一小时四十五分。','滨江公园'));
  assert.equal(accepted('a',105,'建议停留一小时四十五分。','老城展馆'),false);
  assert.equal(accepted('a',45,'老城展馆 建议参观四十五分钟。'),false);
  assert.equal(accepted('a',100,'老城展馆 建议参观三十至五十分钟。'),false);
});

test('moving a parent to an empty day keeps children together, and an appointment or prepaid child protects its group',()=>{
  const {trip}=fixture();
  const child={id:'f',place:'F',day:1,duration:30,parent_activity_id:'a'};
  trip.activities.splice(1,0,child);
  const next=moveGroupToDay(trip,'a',3);
  assert.deepEqual(next.activities.filter(a=>a.day===3).map(a=>a.id),['a','f']);
  assert.ok(isTrip(next));assert.equal(trip.activities[0].day,1);
  assert.equal(canChangeDay(trip,'f'),false);
  child.planned_start=610;assert.throws(()=>moveGroupToDay(trip,'a',2));delete child.planned_start;
  trip.paid=[{activity_id:'f',amount:100}];assert.equal(canChangeDay(trip,'a'),false);
});

test('suggestions use the chosen scope, day occupancy and place name',()=>{
  const {trip}=fixture('西安');
  const prompts=scope=>planningPrompts(trip,scope);
  assert.ok(prompts({type:'trip'}).some(p=>p.action==='multi_day'));
  assert.ok(prompts({type:'day',day:2}).some(p=>p.label.includes('第 2 天')));
  assert.ok(prompts({type:'day',day:3}).some(p=>p.question.includes('第3天也用上')));
  trip.days[2].rest_day=true;assert.ok(!prompts({type:'day',day:3}).some(p=>p.action==='multi_day'));
  assert.ok(prompts({type:'place',name:'园内展厅'}).every(p=>p.question.includes('园内展厅')));
});

test('platform table ties time to its own row even when a later tip mentions another visit',async()=>{
  const input=fixture('南昌');input.memory.history=[];
  const visits=[{id:'a',name:'老城展馆',estimate:true},{id:'b',name:'滨江公园',estimate:true},{id:'c',name:'老街',estimate:false}];
  const supplierResults=[{ok:true,provider:'flyai',content:{text:'| 地点 | 典型游览时间 | 接续 |\n| 老城展馆 | **2–4 小时** | 建议上午前往；离开后可去滨江公园 |\n| 滨江公园 | 建议参观四十分钟 | 靠近老城展馆 |\n| 老街 | 一小时 | 回酒店 |'}}];
  const signal=new AbortController().signal;
  const run={signal,report(){},trace:[],model:async()=>({visits:[],days:[]})};
  const result=await researchVisitPlan(input,[1,2],visits,{}, {run,supplierResults});
  assert.deepEqual(result.updates.map(x=>[x.id,x.minutes]),[['a',180],['b',40]]);
  assert.equal(result.updates.every(x=>x.source==='guide-flyai'),true);
  assert.ok(!result.updates[0].quote.includes('滨江公园'));
  assert.deepEqual(result.timing.map(t=>[t.id,t.period]),[['a','morning']]);
});

test('a dated expense protects its own day and an unrelated date does not freeze another visit',()=>{
  const {trip}=fixture();trip.expenses=[{place_id:'A',date:trip.days[0].date}];
  assert.equal(canChangeDay(trip,'a'),false);assert.equal(protectedActivity(trip.activities[0],trip),true);
  trip.expenses[0].date=trip.days[1].date;assert.equal(canChangeDay(trip,'a'),true);
});

test('a day with a restaurant and a hotel shortlist still has room for sightseeing',async()=>{
  const input=fixture('宁波'),{trip}=input;
  trip.activities.forEach(a=>a.day=1);
  trip.activities.push({id:'lunch',day:2,place:'T',duration:45,visit_kind:'meal'});
  setCandidate(trip,2,'stay','H');
  const result=await planTripChange(input,{day:1,operation:'multi_day',planning_days:[1,2]},env,runtime(),deps(input));
  const plan=result.blocks[0]?.proposal.next;
  assert.ok(plan,result.answer);
  assert.equal(plan.activities.some(a=>a.day===2&&a.id!=='lunch'),true);
  assert.deepEqual(plan.days[1].candidates.stay,['H']);
});

test('unusable pooled evidence triggers a single-subject consultation and writes its own source',async()=>{
  const input=fixture('无锡');input.memory.history=[];
  const visits=[{id:'a',name:'老城展馆',estimate:true}];
  const calls=[],run={signal:new AbortController().signal,started:Date.now(),usage:{tool_calls:0,model_calls:0,supplier_calls:0},
    limits:{tools:32},report(){},trace:[],tool:(_n,_q,fn)=>fn(),model:async()=>({visits:[],days:[]})};
  const supplierQuery=async q=>{
    calls.push(q.entity?.name);
    return {ok:true,provider:'flyai',content:{text:q.entity?'老城展馆｜建议游览 2 至 4 小时｜推荐上午，适合参观常设藏品':'各地参观节奏因人而异。'},items:[],sources:[],metrics:{requests:1}};
  };
  const result=await researchVisitPlan(input,[1,2],visits,{}, {run,supplierProviders:['flyai'],supplierQuery});
  assert.deepEqual(calls,[undefined,'老城展馆']);
  assert.deepEqual(result.updates.map(u=>[u.minutes,u.source]),[[180,'visit-focus-0']]);
  assert.ok(result.blocks.some(b=>b.record_id==='visit-focus-0'&&b.text.includes('4 小时')));
});

test('calendar constraints use actual saved activities for arrays, day buckets, named places and multiple visits',()=>{
  const {trip}=fixture();
  assert.deepEqual(calendarRefs({'1':['a'],'2':[],'3':[]},trip),['a']);
  assert.deepEqual(calendarRefs({a:1,c:2},trip),['a','c']);
  assert.deepEqual(calendarRefs({[trip.days[0].date]:['老城展馆']},trip),['a']);
  assert.deepEqual(calendarRefs({id:'a'},trip),['a']);
  assert.deepEqual(calendarRefs(['not-an-activity'],trip),[null]);
  trip.activities.push({...trip.activities[0],id:'return',day:2});
  assert.deepEqual(calendarRefs(['老城展馆'],trip),[null]);
  assert.deepEqual(calendarRefs({'2':['老城展馆']},trip),['return']);
});
