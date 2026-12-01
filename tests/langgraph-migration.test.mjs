import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { HumanMessage } from '@langchain/core/messages';
import { TravelChatModel, modelResponse } from '../lib/langchain-chat.mjs';
import { travelGraph } from '../lib/travel-assistant.mjs';
import { venueGraph } from '../lib/venue-recommendations.mjs';
import { guideGraph } from '../lib/guide-experts.mjs';
import { evidenceGraph } from '../lib/assistant-research.mjs';
import { conversationGraph } from '../lib/conversation-tools.mjs';
import { pacedDayGraph } from '../lib/paced-day.mjs';
import { planReviewGraph } from '../lib/trip-planner.mjs';
import { interpretTravelTurn } from '../lib/turn-outcome.mjs';
import { conversationTrip } from './fixtures/conversation-trip.mjs';

const completion = content => ({choices:[{message:{role:'assistant',content},finish_reason:'stop'}]});
const configuration = turn => ({context:{turn:()=>turn}});

test('all six workflow graphs and main graph expose actual execution edges',()=>{
  for(const [graph,from,to] of [
    [travelGraph,'intent','pace_day'],[venueGraph,'recommend_and_locate','request_locatable_shops'], [guideGraph,'check_coverage','read_secondary'],
    [evidenceGraph,'check_gaps','compose_and_review'], [conversationGraph,'execute_tools','coordinator'],
    [pacedDayGraph,'nearby_lunch','schedule_and_review'], [planReviewGraph,'repair','review'],
  ]) assert.ok(graph.getGraph().edges.some(e=>e.source===from&&e.target===to),from+' → '+to);
});

test('parallel trips wait for all three branches and never mix their sources',async()=>{
  const run=async id=>{
    const started=new Set(),wait=Promise.withResolvers();
    const read=async kind=>{started.add(kind);if(started.size===3)wait.resolve();await wait.promise;return id+'-'+kind;};
    const turn={durations:()=>read('visits'),lunch:()=>read('lunch'),rest:()=>read('rest'),
      schedule:({guide,lunch,tea})=>[guide,lunch,tea]};
    const final=await pacedDayGraph.invoke({day:1},configuration(turn));return final.result;
  };
  const results=await Promise.all(['A','B','C'].map(run));
  assert.deepEqual(results,['A','B','C'].map(id=>['visits','lunch','rest'].map(v=>id+'-'+v)));
});

test('a rejected candidate receives at most one repair and cannot overwrite the last decision',async()=>{
  for(const [acceptRepair,expected] of [[true,true],[false,false]]){
    const visited=[];
    const opts=configuration({canRepair:()=>true,review:c=>{visited.push(c);return {pass:c===2&&acceptRepair};},repair:()=>2});
    const state=await planReviewGraph.invoke({candidate:1,repaired:false},opts);
    assert.deepEqual(visited,[1,2]);assert.equal(state.verdict.pass,expected);
  }
  const opts=configuration({canRepair:()=>true,review:()=>({pass:false}),repair:()=>null});
  const rejected=await planReviewGraph.invoke({candidate:1},opts);
  assert.equal(rejected.candidate,null);assert.equal(rejected.verdict.pass,false);
});

test('a supplementary source outage does not repeat the lead or foreign-city workflow',async()=>{
  const track=[];
  const stages={primary:()=>{track.push('lead');return {selection:'first',retry:true};},
    retry:()=>{track.push('retry');return {selection:'retried'};},
    coverage:()=>({needsSecondary:true}),secondary:({selection})=>{track.push('supplement');return {selection};},
    publish:({selection})=>({result:selection})};
  const final=await guideGraph.invoke({retry:false},configuration(stages));
  assert.equal(final.result,'retried');assert.deepEqual(track,['lead','retry','supplement']);
});

test('provider settings, private reasoning, usage and tool correlation survive LangChain transport',async()=>{
  const raw={model:'fixture',thinking:{type:'enabled'},reasoning_effort:'high',messages:[
    {role:'user',content:'继续'}, {role:'assistant',content:null,reasoning_content:'private',tool_calls:[
      {id:'lookup-7',type:'function',function:{name:'lookup',arguments:'{"day":2}'}}]},
    {role:'tool',tool_call_id:'lookup-7',content:'{}'}]};
  let sent;const output={...completion('done'),usage:{prompt_tokens:41,completion_tokens:2}};
  const response=await modelResponse(async(_url,init)=>{sent=JSON.parse(init.body);return Response.json(output);},
    'https://example.test/model',{body:JSON.stringify(raw)});
  assert.deepEqual(sent,raw);assert.deepEqual(await response.json(),output);
  let bound;
  const model=new TravelChatModel(async(_messages,settings)=>{bound=settings.tools;return completion('done');});
  await model.bindTools([tool(async()=>1,{name:'lookup',description:'lookup day',schema:z.object({day:z.number()})})]).invoke([new HumanMessage('go')]);
  assert.equal(bound[0].function.name,'lookup');assert.ok(bound[0].function.parameters.properties.day);
});

test('cancellation before graph entry issues no provider request',async()=>{
  const c=new AbortController();c.abort();let calls=0;
  await assert.rejects(modelResponse(async()=>{calls++;return Response.json(completion('x'));},
    'https://example.test',{signal:c.signal,body:JSON.stringify({messages:[{role:'user',content:'x'}]})}));
  assert.equal(calls,0);
});

const subject={type:'place',name:'古城景区'};
for(const [question,scope,expected] of [
  ['这一站想坐着听戏，堂内和街上看各怎么收费？',subject,'guide'],
  ['这里逛累了坐下来能看什么演出？',subject,'guide'],
  ['这里看戏，今晚八点还有余票吗？',subject,'read'],
  ['这里看戏之后附近哪家餐馆好？',subject,'read'],
  ['这里看戏之后怎么去车站？',subject,'read'],
  ['这座城市哪里可以看戏？',{type:'day',day:1},'read'],
]){
  test('scoped read intent · '+question,async()=>{
    const value=await interpretTravelTurn({trip:conversationTrip(),day:1,question,scope,memory:{history:[]}},
      {trip:{activities:[]},conversation:{}},{signal:new AbortController().signal,trace:[],model:()=>({outcome:'read'})});
    assert.equal(value.kind,expected);
    if(expected==='guide')assert.equal(value.focus,'performances');
  });
}

test('explicit advice across several stops survives a misclassified, invalid or unavailable guide',async()=>{
  const data={trip:conversationTrip(),day:1,question:'这三站哪里能坐一会？只给建议，先不要动行程。',scope:{type:'day',day:1},memory:{history:[]}};
  for(const model of [()=>({outcome:'guide'}),()=>({outcome:'missing'}),()=>{throw Error('upstream');}]){
    const result=await interpretTravelTurn(data,{trip:{activities:[]},conversation:{}},{model,trace:[],signal:new AbortController().signal});
    assert.deepEqual(result,{kind:'read',day:1});
  }
});

test('an incomplete merchant list can request one alternative and keeps the better verified set',async()=>{
  const first={pins:['A']};
  for(const replacement of [[],['A','B']]){
    let queries=0;
    const work={lookup:()=>{queries++;return first;},needsMore:r=>r.pins.length<2,
      alternative:()=>{queries++;return {pins:replacement};},
      better:(a,b)=>a.pins.length<b.pins.length?b:a};
    const last=await venueGraph.invoke({retry:false},configuration(work));
    assert.equal(queries,2);assert.deepEqual(last.result.pins,replacement.length?replacement:first.pins);
  }
});

test('a full lunch quote and a short cuisine quote give the same budgeted plan while extra dietary conditions survive',async()=>{
  const clause='中午选步行近的人均120元以内的川菜馆';
  const decision=async(food,extra='')=>{
    const question=['带父母安排得轻松点',clause,extra,'下午在园里留一处休息','帮我更新行程'].filter(Boolean).join('，');
    return interpretTravelTurn({trip:conversationTrip(),day:1,question,scope:{type:'day',day:1},memory:{history:[]}},
      {trip:{activities:[]},conversation:{}},{trace:[],signal:new AbortController().signal,
        model:()=>({outcome:'paced_day',authority:'帮我更新行程',pace:1,lunch:'choose',lunch_quote:2,
          rest_quote:'下午在园里留一处休息',food_constraint:food})});
  };
  for(const quote of [clause,'川菜',null]){
    const result=await decision(quote);
    assert.equal(result.lunch,'choose');assert.equal(result.meal_budget,120);assert.equal(result.food_constraint,'川菜');
  }
  const allergy=await decision('川菜','同行人花生过敏');
  assert.match(allergy.food_constraint,/花生过敏/);
});
