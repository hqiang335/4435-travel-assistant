import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,placeReference} from '../public/demo/trip.js';
import {makeArrangement} from '../public/demo/arrangements.js';
import {bindEditTask,matchingActivities,pendingReply} from '../lib/assistant-edit-task.mjs';
import {answerLegacyTravelQuestion as answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {resolveRequestedPlace,requestedPlaceName} from '../lib/place-identity.mjs';
import {acceptTripProposal} from '../lib/trip-planner.mjs';
import {openLibrary,writeSavedTrip} from '../public/demo/trip-store.js';

function scenario(city='成都') {
 const names=city==='杭州'?['武林广场','杭州西湖风景名胜区-断桥残雪','浙江自然博物院(杭州馆)','西湖文化广场']:['天府丽都喜来登饭店','人民公园','宽窄巷子景区','瑞幸咖啡(数字金融大厦店)'];
 const trip=createTrip({city,startDate:'2026-11-28',endDate:'2026-11-28'});
 const pois=names.map((name,i)=>({id:'B0000'+String(i),name,cityname:city+'市',citycode:'028',type:i===3&&city!=='杭州'?'餐饮服务;咖啡厅':'风景名胜',location:`${104+i*.001},30`,address:'测试地址',business:{rating:'4.5',opentime_today:'08:00-22:00'}}));
 pois.slice(0,3).forEach((p,i)=>{const ref=placeReference({provider_id:p.id,name:p.name},city);trip.place_refs[ref.id]=ref;trip.activities.push({id:'stop'+i,place:ref.id,day:1,duration:i?60:30,travel_mode:'driving',...(i===0?{planned_start:600}:{})});});
 if(city==='成都'){delete trip.activities[0].planned_start;Object.assign(trip.activities[0],makeArrangement('hotel',600,660,undefined,''));}
 return {trip,pois,day:1,question:'',scope:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[]};
}
const raw={intent:'discover',operation:'reorder',day:1,kinds:['visit'],scope:'nearby',keyword:'',exclude_terms:[]};
function deps(input,coordinator,extra={}) {
 const roles=[];
 return {roles,providerFetch:async url=>{
  const u=new URL(url);
  if(u.pathname.includes('direction'))return Response.json({status:'1',route:{paths:[{distance:'500',cost:{duration:'300'},steps:[]}]}});
  const pois=u.pathname.endsWith('/detail')?input.pois.filter(p=>p.id===u.searchParams.get('id')):input.pois.slice(3);
  return Response.json({status:'1',pois});
 },modelFetch:async(_url,options)=>{
  const body=JSON.parse(options.body),system=body.messages[0].content;
  const role=system.includes('任务协调者')?'coordinator':system.includes('独立的旅行提案')?'reviewer':system.includes('旅行资料研究者')?'researcher':'planner';roles.push(role);
  const result=role==='coordinator'?coordinator:role==='reviewer'?(extra.review||{pass:true,issues:[]}):role==='researcher'?{selected:[{id:input.pois[3].id}]}:{order:['stop0','stop1','stop2']};
  return Response.json({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]});
 }};
}
const env={DEEPSEEK_API_KEY:'unit-model-key',AMAP_WEB_SERVICE_KEY:'unit-map-key'};

for(const scope of ['trip','day','place'])for(const [word,minutes] of [['20分钟',20],['30分钟',30],['半小时',30]])test(`add cafe ${word}, scope ${scope}: even a wrong duration coordinator cannot change hotel`,async()=>{
 const input=scenario();input.scope=scope==='place'?{type:'place',day:1,activity_id:'stop0',place_id:'B00000',name:input.pois[0].name}:{type:scope,day:1};
 input.question=`在这家酒店附近找一家咖啡馆，安排在酒店之后，咖啡馆停留${word}。酒店本身的停留不要改`;
 const before=structuredClone(input.trip),options=deps(input,{...raw,intent:'optimize',operation:'duration',target:input.pois[0].name,after:'酒店',anchor:'酒店',minutes});
 const result=await answerTravelQuestion(input,env,options),p=result.blocks.find(b=>b.type==='proposal')?.proposal;
 assert.ok(p,result.answer);assert.equal(result.task.operation,'add');assert.deepEqual(input.trip,before);
 assert.equal(p.next.activities.length,4);assert.equal(p.next.activities[1].duration,minutes);assert.equal(p.next.activities[1].travel_mode,'driving');
 assert.deepEqual(p.next.activities.filter(a=>before.activities.some(b=>b.id===a.id)),before.activities);
 assert.ok(!options.roles.includes('planner'),'minimal change must not invent a new order');
});

test('original long first-turn request inserts between explicit hotel and park, without changing existing stops',async()=>{
 const input=scenario();input.question='在成都天府丽都喜来登饭店附近找一家咖啡馆，加在酒店之后、人民公园之前。保留现有三个地点及其停留时长，先给调整预览，不要直接修改行程';
 const result=await answerTravelQuestion(input,env,deps(input,{...raw,after:'酒店',before:'人民公园',anchor:'酒店'}));
 const p=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,result.answer);assert.equal(p.next.activities[2].id,'stop1');assert.equal(input.trip.version,1);
});

test('explicit replacement prefers the plaza over subway and retains activity identity and duration',async()=>{
 const input=scenario('杭州');input.question='把第1天的断桥残雪替换成西湖文化广场。其他地点、顺序和各站停留时长保留，必要时重算后续交通和时间。先给预览，不要直接保存';
 input.pois.push({...input.pois[3],id:'B00004',name:'西湖文化广场(地铁站)',type:'交通设施;地铁站'});
 const result=await answerTravelQuestion(input,env,deps(input,{...raw,target:'断桥残雪',new_place:'西湖文化广场'}));
 const p=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,result.answer);assert.equal(p.next.activities.length,3);assert.equal(p.next.activities[1].id,'stop1');assert.equal(p.next.activities[1].duration,60);assert.equal(p.next.place_refs[p.next.activities[1].place].providerId,'B00003');
});

test('negated old attraction is an existing activity, not a requested new POI with a trailing particle',async()=>{
 const input=scenario('杭州');input.question='我不想去断桥残雪了，请在武林广场到浙江自然博物院杭州馆这一带找一个适合短暂停留的地方替换它。其他安排尽量保持，先让我看看候选或调整预览。';
 assert.equal(requestedPlaceName(input.question),null);assert.equal(matchingActivities(input.trip,1,'断桥残雪')[0].id,'stop1');
 const result=await answerTravelQuestion(input,env,deps(input,{...raw,target:'断桥残雪',new_place:'断桥残雪了'}));
 assert.ok(result.blocks.some(b=>b.type==='proposal'),result.answer);assert.equal(result.task.operation,'replace');
});

test('branch ambiguity resumes original replacement on first choice and preserves constraints',async()=>{
 const input=scenario('杭州');input.pois[3].name='城市咖啡(甲店)';input.pois.push({...input.pois[3],id:'B00004',name:'城市咖啡(乙店)'});
 input.question='把断桥残雪换成城市咖啡，其他安排不动';
 const first=await answerTravelQuestion(input,env,deps(input,{...raw,target:'断桥残雪',new_place:'城市咖啡'}));assert.equal(first.task.status,'awaiting_place');assert.equal(first.task.candidates.length,2);
 input.previous=first.task;input.question='第一个';const second=await answerTravelQuestion(input,env,deps(input,{...raw,intent:'clarify',clarification:'请确认分店'}));
 const p=second.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,second.answer);assert.equal(p.next.place_refs[p.next.activities[1].place].providerId,'B00003');assert.equal(p.next.activities.length,3);
});

test('cancel and conflict explanation do not call a model, change trip or trigger optimization',async()=>{
 const input=scenario(),before=structuredClone(input.trip);input.previous={...raw,operation:'add',status:'conflict',issue:'南京南站预计14:10到达，最晚13:00，晚70分钟'};
 input.question='那有哪些条件可以由我选择调整？先列出来，不要替我改。';const explain=await answerTravelQuestion(input,env,{modelFetch:()=>{throw Error('not needed');}});assert.match(explain.answer,/14:10/);assert.match(explain.answer,/取消/);
 input.question='保持原返程安排，取消这次新增，原行程不变。';const cancelled=await answerTravelQuestion(input,env,{modelFetch:()=>{throw Error('not needed');}});assert.equal(cancelled.task.status,'cancelled');assert.deepEqual(input.trip,before);
});

test('review failure explains specific reason instead of asking which original stops to keep',async()=>{
 const input=scenario();input.question='酒店后面加入一家咖啡馆，停留20分钟';const result=await answerTravelQuestion(input,env,deps(input,{...raw,after:'酒店'},{review:{pass:false,issues:[{code:'SCOPE',message:'检索中心尚未明确'}]}}));assert.equal(result.blocks.length,0);assert.match(result.answer,/检索中心尚未明确/);assert.doesNotMatch(result.answer,/优先保留哪一站/);
});

test('signed add accepts, reads back identically, reloads, rejects stale proposal and supports undo',async()=>{
 const input=scenario();input.question='酒店后面加入一家咖啡馆，停留20分钟';const r=await answerTravelQuestion(input,env,deps(input,{...raw,after:'酒店'})),proposal=r.blocks.find(b=>b.type==='proposal').proposal;
 const accepted=await acceptTripProposal({proposal,current:input.trip,memory_revision:0},env);
 const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};writeSavedTrip(storage,input.trip,null,null);writeSavedTrip(storage,accepted.next,{state:input.trip,expected:accepted.next.version},1);
 const loaded=openLibrary(storage);assert.deepEqual(loaded.state,accepted.next);assert.deepEqual(loaded.undo.state,input.trip);
 await assert.rejects(acceptTripProposal({proposal,current:accepted.next,memory_revision:0},env),/行程已更新/);
});

test('new explicit replacement is not overwritten by a preceding pending addition',()=>{
 const input=scenario('杭州');input.previous={...raw,operation:'add',status:'awaiting_place',after_id:'stop0',minutes:20,new_place:'咖啡馆'};
 input.question='请把断桥残雪换成西湖文化广场，其他不变';
 const p=bindEditTask(input,{...raw,operation:'replace',target:'断桥残雪',new_place:'西湖文化广场'});assert.equal(p.target_id,'stop1');assert.equal(p.operation,'replace');assert.equal(p.new_place,'西湖文化广场');
});

test('new-place duration is attributed separately from the hotel original duration',()=>{
 const input=scenario();input.question='酒店原来停留30分钟不要改，酒店后面加入一家咖啡馆，咖啡馆停留20分钟';
 const p=bindEditTask(input,{...raw,after:'酒店',minutes:20});assert.equal(p.operation,'add');assert.equal(p.minutes,20);
});

test('ambiguous hotel insertion asks a concrete question instead of silently appending',async()=>{
 const input=scenario();const ref=placeReference({provider_id:'B00009',name:'另一个酒店'},input.trip.city);input.trip.place_refs[ref.id]=ref;input.trip.activities.push({id:'hotel2',place:ref.id,day:1,duration:30,travel_mode:'driving',...makeArrangement('hotel',1020,1080,undefined,'')});
 input.pois.push({...input.pois[0],id:'B00009',name:ref.name});input.question='在酒店之后加入一家咖啡馆';
 const r=await answerTravelQuestion(input,env,deps(input,{...raw,after:'酒店',anchor:'酒店'}));assert.equal(r.blocks.length,0);assert.match(r.answer,/明确选择/);assert.equal(input.trip.activities.length,4);
});

test('a new unrelated read question clears pending edit operation',()=>{
 // This check exercises the request router rather than inventing pending edits.
 const input=scenario();input.previous={...raw,operation:'add',status:'awaiting_place',after_id:'stop0'};input.question='酒店有什么特色？';
 const p=bindEditTask(input,{...raw,intent:'place',operation:'reorder',anchor:'酒店'});assert.equal(p.operation,'reorder');
});

test('find a new cafe and place it before the park cannot become a park duration change',async()=>{
 const input=scenario();input.question='找一家酒店附近的咖啡馆，放在人民公园前面，停留半小时，别改酒店的时间。';
 const r=await answerTravelQuestion(input,env,deps(input,{...raw,intent:'optimize',operation:'duration',target:'人民公园',before:'人民公园',anchor:'酒店',minutes:30}));
 const p=r.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(p,r.answer);assert.equal(r.task.operation,'add');assert.equal(p.next.activities[1].duration,30);assert.equal(p.next.activities[2].duration,60);
});

test('reviewer receives actual route and POI evidence and rechecks the same immutable proposal',async()=>{
 const input=scenario();input.question='酒店之后加入咖啡馆，停留20分钟';const options=deps(input,{...raw,after:'酒店'}),original=options.modelFetch;let checks=0,firstCandidate;
 options.modelFetch=async(url,request)=>{
  const body=JSON.parse(request.body);if(!body.messages[0].content.includes('独立的旅行提案'))return original(url,request);
  const data=JSON.parse(body.messages[1].content);assert.ok(data.route_evidence.length);assert.equal(data.route_evidence[0].alternatives[0].minutes,5);assert.ok(data.selected_place.category.includes('咖啡'));
  checks++;if(checks===1)firstCandidate=data.candidate;else {assert.deepEqual(data.candidate,firstCandidate);assert.ok(data.previous_review);}
  return Response.json({choices:[{message:{content:JSON.stringify(checks===1?{pass:false,issues:[{message:'请确认路线证据'}]}:{pass:true,issues:[]})},finish_reason:'stop'}]});
 };
 const r=await answerTravelQuestion(input,env,options);assert.equal(checks,2);assert.ok(r.blocks.some(b=>b.type==='proposal'),r.answer);
});
