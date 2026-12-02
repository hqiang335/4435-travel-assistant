import test from 'node:test';
import assert from 'node:assert/strict';
import {interpretTravelTurn,expertPlan} from '../lib/turn-outcome.mjs';
import {planPacedDay} from '../lib/paced-day.mjs';
import {explicitDayAllocation,geographicOrders,validateAcrossDays} from '../lib/multi-day-planner.mjs';
import {createTrip} from '../public/demo/trip.js';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {skills} from '../lib/agent-skills.mjs';
import {acceptTripProposal} from '../lib/trip-planner.mjs';
import {normalizePlace} from '../lib/place-service.mjs';
import {validMealTimes,visitTiming} from '../public/demo/meal-breaks.js';
import {chengduDay,chengduPlaces} from './fixtures/chengdu-meals.mjs';
import {fixtureMap} from './fixtures/conversation-trip.mjs';

const env={PROPOSAL_SIGNING_KEY:'fixture signing only',AMAP_WEB_SERVICE_KEY:'fixture',DEEPSEEK_API_KEY:'fixture'};
const scope={type:'day',day:1};
const memory={items:[],history:[],summary:[],revision:0};
function twoDays(){
  const trip=chengduDay();
  return {...createTrip({city:trip.city,startDate:'2026-12-01',endDate:'2026-12-02'}),activities:trip.activities,place_refs:trip.place_refs};
}
test('a complete two-day allocation binds unique place names and cannot turn preserved durations into date pins',()=>{
  const trip=twoDays();
  const allocation=explicitDayAllocation('请帮我把已有三站分成两天，第一天熊猫基地，第二天草堂和宽窄巷子。保留现有时长，不增删景点，给我可接受的两日行程方案。',trip);
  assert.deepEqual(allocation,[{day:1,ids:['panda']},{day:2,ids:['cottage','lanes']}]);
  const policy={requested_days:allocation,preserve_durations:true};
  const [next]=geographicOrders(trip,[1,2],{},[],false,policy);
  assert.deepEqual(next.activities.map(a=>[a.id,a.day,a.duration]),[['panda',1,60],['cottage',2,60],['lanes',2,60]]);
  assert.deepEqual(validateAcrossDays(trip,next,[1,2],[],policy),[]);
  assert.ok(validateAcrossDays(trip,trip,[1,2],[],policy).length);
  trip.activities.find(a=>a.id==='cottage').day_pinned=true;
  assert.deepEqual(geographicOrders(trip,[1,2],{},[],false,policy),[]);
});
test('generic day assignment handles other cities and leaves ambiguous, conditional or extra requirements to the planner',()=>{
  const trip=twoDays(),names=['苏州博物馆','拙政园','狮子林'];
  trip.activities.forEach((a,i)=>{trip.place_refs[a.place].name=names[i];});
  const q='第1天拙政园，第2天狮子林与苏州博物馆，停留时间照旧';
  assert.deepEqual(explicitDayAllocation(q,trip),[{day:1,ids:['panda']},{day:2,ids:['lanes','cottage']}]);
  for(const extra of ['，只给建议','，顺便帮我订个酒店','，给午餐多留点时间']){
    assert.equal(explicitDayAllocation(q+extra,trip),null);
  }
  assert.equal(explicitDayAllocation(q.replace('第1天','如果第1天'),trip),null);
  assert.equal(explicitDayAllocation(q.replace('狮子林','拙政园'),trip),null);
  trip.place_refs[trip.activities[0].place].name='苏州狮子林博物馆';
  assert.equal(explicitDayAllocation(q,trip),null);
});
function interpret(question,decisions,discussion=scope){
  const trip=chengduDay(),trace=[],calls=[];
  const stops=trip.activities.map(a=>({...a,name:trip.place_refs[a.place].name}));
  const run={trace,signal:new AbortController().signal,model:async(role,data)=>{
    assert.equal(role,'turn_outcome');calls.push(data);return decisions[calls.length-1];
  }};
  const result=interpretTravelTurn({trip,day:1,question,scope:discussion,memory},{trip:{activities:stops},conversation:{}},run);
  return {result,calls,trace};
}

test('an edit is bound to the traveler’s own clause, not an invented rewrite or an inferred morning host',async()=>{
  const q='陪爸妈慢慢逛，中午我们自己挑店，下午在园子里歇脚，帮我排进去';
  const {result,calls}=interpret(q,[{outcome:'change',authority:'请改计划'},
    {outcome:'change',authority:4,companions:1,pace:1,lunch:'reserve',lunch_quote:2,rest_quote:3,rest_host:'panda',rest_place_quote:'园子'}]);
  const decision=await result;
  assert.ok(calls[1].correction);assert.equal(decision.kind,'paced_day');
  assert.equal(decision.authority,'帮我排进去');assert.equal(decision.rest_host,null);assert.equal(decision.lunch,'reserve');
});

test('negated consent stays read only and a scoped prohibition can coexist with a separate authorized change',async()=>{
  const no=await interpret('有遮雨的茶座吗，先别改行程',[{outcome:'change',authority:2}]).result;
  assert.equal(no.kind,'read');
  const advice=await interpret('跟老人走这三站，有哪些能坐着歇脚的地方？只给建议，先不要动行程。',[{outcome:'other'}]).result;
  assert.equal(advice.kind,'read');
  const yes=await interpret('请不要改前两站并取消最后一站',[{outcome:'change',authority:1,other_change:1}]).result;
  assert.equal(yes.kind,'change');
  const malformed=await interpret('比较一下两个方案',[{outcome:'change',authority:4},{outcome:'change',authority:9}]).result;
  assert.equal(malformed,null);
});

test('an omitted lunch clause receives an independent semantic check before starting the day planner',async()=>{
  const question='带父母放慢点，中午选附近人均120元的川菜馆，下午留出休息，帮我排进今天';
  const trip=chengduDay(),roles=[];
  const run={signal:new AbortController().signal,trace:[],model:async(role,data)=>{
    roles.push(role);assert.equal(data.question,question);
    return role==='turn_outcome'?{outcome:'paced_day',authority:4,pace:1,rest_quote:3,food_constraint:'川菜'}:{select:['lunch'],reserve:[]};
  }};
  const decision=await interpretTravelTurn({trip,question,scope,day:1,memory},{trip:{activities:[]},conversation:{}},run);
  assert.deepEqual(roles,['turn_outcome','meal_edit_scope']);assert.equal(decision.lunch,'choose');
  assert.equal(decision.lunch_quote,'中午选附近人均120元的川菜馆');
});

test('a venue performance question can inherit the selected stop and hands the actual fee question to the guide',async()=>{
  const question='里头有没有戏看，要不要另外买票';
  const discussion={type:'place',name:'宽窄巷子景区',place_id:'B001C7YCM4'};
  const choice=await interpret(question,[{outcome:'guide',place:'虚构指代',focus:'performances',depth:'brief'}],discussion).result;
  assert.equal(choice.name,discussion.name);assert.equal(expertPlan(choice).visitor.experts.lead,'flyai');
  assert.equal(expertPlan(choice).visitor.focus,'performances');
});

test('an explicit midday venue, self-selected meal and lunchtime museum visit remain distinct if both models omit the meal',async()=>{
  const trip=chengduDay();
  for(const [middle,expected] of [['中午选步行近的人均120元以内的川菜馆','choose'],
    ['中午留吃饭时间，店我们自己挑','reserve'],['中午找个展馆慢慢看',null]]){
    const question='带父母放慢点，'+middle+'，下午歇脚，更新行程';
    const run={trace:[],signal:new AbortController().signal,model:async role=>role==='turn_outcome'?
      {outcome:'paced_day',authority:'更新行程',pace:1,rest_quote:'下午歇脚'}:{select:[],reserve:[]}};
    const decision=await interpretTravelTurn({trip,question,scope,day:1,memory},{trip:{activities:[]},conversation:{}},run);
    assert.equal(decision.lunch,expected);
  }
});

test('a general change with duplicate clause assignments still fulfills the complete paced day, while a real additional removal stays with the general planner',async()=>{
  const trip=chengduDay(),context={trip:{activities:[]},conversation:{}};
  const raw='带父母把这三站安排得轻松点，中午选步行近的人均120元以内的川菜馆，饭后歇歇，下午在园里留一处休息，排进今天的行程';
  for(const other of [null,1,2,3,4,5,[2,5]]){
    const run={trace:[],signal:new AbortController().signal,model:async role=>role==='turn_outcome'?
      {outcome:other==null?'read':'change',authority:other==null?null:5,other_change:other}:{reserve:['lunch'],select:[]}};
    const result=await interpretTravelTurn({trip,question:raw,scope,day:1,memory},context,run);
    assert.equal(result.kind,'paced_day');assert.equal(result.lunch,'choose');assert.match(result.rest,/下午/);assert.equal(result.meal_budget,120);assert.equal(result.food_constraint,'川菜');
    if(other==null)continue;
    const removal=await interpretTravelTurn({trip,question:raw+'，另外取消最后一站',scope,day:1,memory},context,run);
    assert.equal(removal.kind,'change');
  }
});

test('a pause counts once inside the visit and reserved meals stay chronological for an older or reordered card',()=>{
  const rest={meal:'rest',minutes:30,earliest:780};
  const row={duration:120,meal_breaks:[rest]};
  const timing=visitTiming(row,800);
  assert.deepEqual([timing.start,timing.breaks[0].start,timing.breaks[0].end,timing.end,timing.departure],[800,860,890,950,950]);
  assert.deepEqual(visitTiming({duration:120},800),{start:800,end:920,breaks:[],departure:920});
  assert.ok(validMealTimes(row));assert.equal(validMealTimes({visit_kind:'meal',meal_period:'rest'}),false);
  const withLunch=visitTiming({duration:60,meal_breaks:[rest,{meal:'lunch',minutes:75,earliest:690}]},660);
  assert.deepEqual(withLunch.breaks.map(b=>[b.meal,b.start,b.end]),[['lunch',720,795],['rest',795,825]]);
});

const lunchName='熊猫小馆',teaName='草堂园外茶座';
const newPoi=(id,name,location,typecode,cost,address)=>({
  ...chengduPlaces[3],id,name,location,typecode,address,business:{cost,rating:'4.5'}
});
const places=[...chengduPlaces,
  newPoi('BTESTLUNCH',lunchName,'104.146,30.738','050100','80','熊猫大道测试段'),
  newPoi('BTESTTEA01',teaName,'104.028,30.661','050600','40','成都杜甫草堂博物馆北门外')
];
async function pacedFixture({budget=100,sourceAvailable=true,reserve=false}={}){
  const trip=chengduDay();
  trip.activities=[trip.activities[1],trip.activities[0],trip.activities[2]];
  trip.activities[2].duration=65;trip.activities[2].duration_source='manual';
  const before=structuredClone(trip);
  const input={trip,day:1,scope,memory,question:'带长辈慢慢走，中午请选附近的川菜或留时间，下午在园内找茶座歇脚，帮我更新行程。'};
  const quote=sourceAvailable?['成都大熊猫繁育研究基地｜建议游览 150 分钟｜老人走短线。',
    '成都杜甫草堂博物馆｜建议游览 120 分钟｜下午慢走。',
    '宽窄巷子景区｜建议游览 120 分钟｜傍晚游览。'].join('\n'):'';
  const calls=[];
  const run=createRuntime(env,{modelFetch:async(_url,init)=>{
    const {messages}=JSON.parse(init.body);
    const role=Object.keys(skills).find(key=>skills[key]===messages[0].content),data=JSON.parse(messages[1].content);
    let value;
    if(role==='reviewer')value={pass:true,issues:[]};
    else if(role==='multi_day_guide'||role==='visit_duration_rows')value={visits:[]};
    else if(role==='supplier_venues')value={keep:data.lines.map(([i])=>i),venues:[{name:data.scope==='inside'?teaName:lunchName}]};
    else throw Error('Unexpected fixture role '+role);
    return Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
  }});
  const options={run,state:{},signal:run.signal,providerFetch:fixtureMap([],places),webFetch:async()=>Response.json({results:[]}),
    detail:async id=>{const raw=places.find(p=>p.id===id);return raw?normalizePlace(raw,'成都'):null;},
    supplierQuery:async query=>{
      calls.push(query);
      const text=query.provider==='flyai'?quote:query.scope==='inside'?teaName+'在博物馆北门外。':lunchName+'为川菜餐厅，参考人均80元。';
      return {provider:query.provider,tool:'consult',ok:!!text,status:text?'ok':'error',content:{text},items:[],sources:[],metrics:{requests:1}};
    }};
  try{
    const result=await planPacedDay(input,{day:1,kind:'paced_day',pace:'慢慢走',companions:'带长辈',lunch:reserve?'reserve':'choose',
      meal_budget:budget,food_constraint:'川菜',lunch_quote:'中午请选附近的川菜或留时间',rest:'下午在园内找茶座歇脚'},env,options);
    assert.deepEqual(trip,before);
    const plan=result.blocks.find(b=>b.type==='proposal')?.proposal;
    assert.ok(plan,result.answer);
    const receipt=await acceptTripProposal({proposal:plan,current:before,memory_revision:0},env);
    return {trip:receipt.next,plan,answer:result.answer,calls};
  } finally {run.dispose();}
}

test('one signed day uses sourced durations, a verified nearby lunch, an on-site slot and the existing manual visit',async()=>{
  const {trip,plan,answer,calls}=await pacedFixture();
  assert.deepEqual(trip.activities.map(a=>a.id),['panda','local-lunch-1','cottage','lanes']);
  assert.deepEqual(trip.activities.map(a=>a.duration),[150,75,120,65]);
  const lunch=trip.activities[1],host=trip.activities[2];
  assert.equal(trip.place_refs[lunch.place].name,lunchName);assert.equal(lunch.meal_budget_per_person,100);
  assert.equal(host.meal_breaks[0].meal,'rest');assert.equal(host.meal_breaks[0].venue,undefined);
  assert.match(answer,/园内位置尚待确认/);
  assert.ok(plan.after[2].breaks[0].start>=plan.after[1].end);
  assert.ok(calls.some(c=>c.provider==='flyai'&&c.question.includes('带长辈')));
  assert.deepEqual(calls.filter(c=>c.provider==='meituan').map(c=>c.scope).sort(),['inside','nearby']);
});

test('over-budget lunch and absent duration evidence produce real time slots with honest unresolved details',async()=>{
  const {trip,answer}=await pacedFixture({budget:45,sourceAvailable:false});
  assert.equal(trip.activities.filter(a=>!a.pending_place).length,3);assert.deepEqual(trip.activities.filter(a=>!a.pending_place).map(a=>a.duration),[60,60,65]);
  assert.ok(trip.activities.some(s=>s.pending_place&&s.meal_period==='lunch'&&s.duration===75));assert.match(answer,/尚未取得/);
  assert.match(answer,/没有核到满足要求的附近餐馆/);
});

test('when the traveler chooses their own lunch, no restaurant lookup or extra map pin is made',async()=>{
  const {calls,trip}=await pacedFixture({reserve:true});
  assert.ok(!calls.some(c=>c.provider==='meituan'&&c.scope==='nearby'));
  assert.deepEqual(trip.activities.filter(a=>!a.pending_place).map(a=>a.id),['panda','cottage','lanes']);
});
