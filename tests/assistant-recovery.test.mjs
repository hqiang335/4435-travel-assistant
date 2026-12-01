import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmMealChanges,mergeLocalDraft,constructLocalTrip} from '../lib/local-adjustment.mjs';
import {runConversation,initialConversation} from '../lib/conversation-tools.mjs';
import {interpretTravelTurn} from '../lib/turn-outcome.mjs';
import {resolveDeparture} from '../lib/preference-start-time.mjs';
import {requestedVisitGoal} from '../lib/edit-goals.mjs';
import {validateLocalChanges} from '../lib/local-adjustment.mjs';
import {conversationTrip} from './fixtures/conversation-trip.mjs';

const named=[{provider_id:'BMEAL0001',name:'宽席·我家小院(熊猫基地店)'},{provider_id:'BMEAL0002',name:'陈有才江湖菜·自贡头牌火爆菜(太古里店)'}];
const mealPatch=()=>({day:1,changes:[{action:'add',key:'lunch',meal:'lunch',new_place_id:named[0].provider_id,after_activity_id:'park'},
  {action:'add',key:'dinner',meal:'dinner',new_place_id:named[1].provider_id,after_activity_id:'museum'}]});
const memory=()=>({history:[],items:[],revision:0});
test('the actual parallel meal shorthand grounds both choices even if a semantic checker misses dinner',async()=>{
  const patch=mealPatch();
  await confirmMealChanges(conversationTrip(),structuredClone(patch),patch,{question:'午餐选宽席、晚餐选陈有才',memory:memory()},
    {model:async()=>({reserve:[],select:['lunch']})},new Map(),named);
  assert.deepEqual(patch.changes.map(c=>c.new_place_id),named.map(p=>p.provider_id));
});
test('short brands cannot choose between branches and an advice question grants no fallback authority',async()=>{
  for(const [question,places] of [
    ['晚餐选陈有才',[...named,{provider_id:'BMEAL0003',name:'陈有才江湖菜(另一店)'}]],
    ['晚餐选陈有才还是别家？先不改',named],
    ['晚餐不要选陈有才',named]
  ]){
    const patch={day:1,changes:[mealPatch().changes[1]]};
    await assert.rejects(()=>confirmMealChanges(conversationTrip(),structuredClone(patch),patch,{question,memory:memory()},
      {model:async()=>({reserve:[],select:[]})},new Map(),places),/没有选择/);
  }
});
test('an assistant estimate cannot silently become a meal spending limit',async()=>{
  const patch={day:1,changes:[{action:'reserve',meal:'lunch',key:'lunch',minutes:60,after_activity_id:'park',budget_per_person:80}]};
  const draft=structuredClone(patch);
  await confirmMealChanges(conversationTrip(),draft,patch,{question:'午餐留一小时，店先不定',memory:memory()},
    {model:async()=>({reserve:['lunch'],select:[]})},new Map());
  assert.equal(draft.changes[0].budget_per_person,undefined);assert.equal(patch.changes[0].budget_per_person,undefined);
});
test('unique place names and provider references resolve to activity anchors, preserving all outside rows',()=>{
  const trip=conversationTrip();
  const patch={day:1,keep_activity_ids:['人民公园'],changes:[{action:'add',key:'new-a',new_place_id:'BMEAL0001',after_activity_id:'宽窄巷子'},
    {action:'add',key:'new-b',new_place_id:'BMEAL0002',after_activity_id:'new-a'}]};
  const draft=mergeLocalDraft(null,patch,trip);
  assert.deepEqual(draft.keep_activity_ids,['park']);assert.equal(draft.changes[0].after_activity_id,'lanes');
  const places=Object.fromEntries(named.map((p,i)=>[p.provider_id,{...p,city:'成都',typecode:'050100',kind:'餐馆',location:{longitude:104.05+i*.01,latitude:30.66},source:{provider:'amap'}}]));
  const next=constructLocalTrip(trip,draft,places);
  assert.deepEqual(next.activities.map(a=>a.id),['park','lanes','local-new-a','local-new-b','museum']);
  assert.deepEqual(next.activities.find(a=>a.id==='park'),trip.activities[0]);
  assert.deepEqual(next.activities.find(a=>a.id==='museum'),trip.activities[2]);
  const byProvider=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:trip.place_refs[trip.activities[1].place].providerId,minutes:75}]},trip);
  assert.equal(byProvider.changes[0].activity_id,'lanes');
});
test('ambiguous activity aliases never modify a coincidentally first visit',()=>{
  const trip=conversationTrip();trip.activities.push({...trip.activities[1],id:'lanes-again'});
  assert.throws(()=>mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:'宽窄巷子',minutes:75}]},trip),/多个|不唯一|歧义/);
});

const call=(name,args)=>({message:{role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]}});
async function toolHarness({first,question='帮我做旅游攻略',outcome={kind:'change',day:1},choose,preview=async()=>{throw Error('Unexpected preview');}}){
  const trip=conversationTrip();trip.days=trip.days.slice(0,1);trip.activities=[];trip.place_refs={};
  const input={trip,day:1,question,memory:memory(),scope:{type:'day',day:1}},state=initialConversation(input),calls=[];
  const run={trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},
    model:async(role,context,{history}={})=>{calls.push({role,history:structuredClone(history)});return choose(role,context,history);}};
  const result=await runConversation({first,input,context:{outcome,trip:{...trip,activities:[]},memory:input.memory},state,run,
    lookup:async()=>{throw Error('Unexpected lookup');},workflow:async()=>{throw Error('Inapplicable workflow must not execute');},preview});
  return {result,state,calls};
}
test('a mistaken two-day tool in a blank one-day trip can repair to a useful preference question',async()=>{
  const {result,calls}=await toolHarness({first:call('plan_itinerary',{operation:'multi_day',day:1,deliver:true}),choose:()=>call('ask_preferences',
    {question:'这天更想看人文历史、自然景观，还是以美食为主？节奏想轻松一点还是多走几站？',topics:['interest','pace']})});
  assert.equal(calls.length,1);assert.match(calls[0].history.at(-1).content,/单日|一天/);
  assert.match(result.answer,/人文历史/);assert.doesNotMatch(result.answer,/至少两个已有日期/);
  assert.equal(result.clarification.topics.length,2);
});
test('an advisory read label cannot prohibit an explicitly requested conditional preview',async()=>{
  const input={trip:conversationTrip(),day:1,question:'假设下午下雨，请帮我改成室内组合并给预览。',memory:memory(),scope:{type:'day',day:1}};
  const state=initialConversation(input);let previews=0;
  const p={id:'rain-preview',operation:'local',after:[]};
  const result=await runConversation({first:call('preview_changes',{day:1,changes:[{action:'update',activity_id:'lanes',minutes:75}],deliver:true}),
    input,state,context:{outcome:{kind:'read',day:1},trip:input.trip,memory:input.memory},run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000}},
    preview:async()=>{previews++;return {ok:true,answer:'这是按下雨假设核算的预览，等待接受。',sources:[],blocks:[{type:'proposal',proposal:p}]};}});
  assert.equal(previews,1);assert.equal(result.blocks[0].proposal.id,'rain-preview');
});
test('an explicit no-edit clause stays a hard boundary despite an incorrect model tool',async()=>{
  let previews=0;
  const {result}=await toolHarness({question:'假设下雨会怎样？先不要改行程。',outcome:{kind:'read',day:1,read_only:true},
    first:call('preview_changes',{day:1,changes:[],deliver:true}),choose:()=>call('finish',{message:'可以先比较室内备选，现有草案保持。'}),
    preview:async()=>{previews++;}});
  assert.equal(previews,0);assert.match(result.answer,/保持/);
});
test('the turn interpreter exposes grounded read-only intent separately from an advisory label',async()=>{
  const trip=conversationTrip(),question='假设下雨会怎样？先不要改行程。';
  const outcome=await interpretTravelTurn({trip,question,day:1,scope:{type:'day',day:1},memory:memory()},
    {trip:{activities:trip.activities},conversation:{pending:null}}, {trace:[],signal:new AbortController().signal,model:async()=>({outcome:'read',day:1})});
  assert.equal(outcome.kind,'read');assert.equal(outcome.read_only,true);
});
test('a correctly grounded departure cannot hide other edits even when the classifier says only',()=>{
  const question='按你的判断选三站，九点开始，午餐留一个小时，餐馆先不定，给我完整预览。';
  const input={question,trip:conversationTrip(),memory:memory()};
  const departure=resolveDeparture({days:[1],minutes:540,quote:'九点开始',only:true},input,1,question.split('，'));
  assert.equal(departure.minutes,540);assert.equal(departure.only,false);
});
test('a preserved appointment clock is not a request to change the day departure',()=>{
  const question='假设下午下雨，把下午两站换成两个室内场馆。上午人民公园九点的固定安排保持。';
  const input={question,trip:conversationTrip(),memory:memory()};input.trip.days[0].start=480;
  assert.equal(resolveDeparture({days:[1],minutes:540,quote:'九点',only:true},input,1,question.split('。')),null);
  const meal='午餐推迟半小时，其他照旧';
  assert.equal(resolveDeparture({days:[1],quote:'推迟半小时',only:true},{...input,question:meal},1,meal.split('，')),null);
});
test('an unchanged failed tool is stopped after two repair opportunities rather than consuming the whole loop',async()=>{
  const first=call('plan_itinerary',{operation:'multi_day',day:1,deliver:true});
  const {result,calls}=await toolHarness({first,choose:()=>first});
  assert.equal(calls.length,2);assert.ok(!result.blocks.length);assert.doesNotMatch(result.answer,/至少两个已有日期/);
});
test('two named lookups retain both selectable cards when the main model writes a joint explanation',async()=>{
  const trip=conversationTrip(),input={trip,day:1,question:'核对两家店，先不要改行程',memory:memory(),scope:{type:'day',day:1}},state=initialConversation(input);
  let step=0;
  const run={trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},
    model:async()=>++step===1?call('find_place',{name:named[1].name,deliver:false}):call('finish',{message:'两家门店都已核对，可继续比较后再决定。'})};
  const result=await runConversation({first:call('find_place',{name:named[0].name,deliver:false}),input,state,context:{outcome:{kind:'read',read_only:true},trip,memory:input.memory},run,
    lookup:async name=>({place:named.find(p=>p.name===name)})});
  assert.deepEqual(result.blocks.flatMap(b=>b.type==='places'?b.places.map(p=>p.provider_id):[]).sort(),named.map(p=>p.provider_id).sort());
  assert.match(result.answer,/两家门店/);
});
test('an explicit three-visit goal survives retries and cannot be silently reduced to two',()=>{
  const trip=conversationTrip();trip.days=trip.days.slice(0,1);
  const next=structuredClone(trip);next.activities.pop();
  const empty={...trip,activities:[]},goal=requestedVisitGoal({trip:empty,day:1,question:'按你的判断选三站，午饭留一小时'});
  assert.equal(goal.count,3);
  const draft=mergeLocalDraft(null,{day:1,changes:[]},empty);draft.visit_goal=goal;
  assert.ok(validateLocalChanges(empty,next,1,draft).some(e=>e.includes('3 站')));
  assert.equal(requestedVisitGoal({trip:empty,day:1,question:'改成两站就好'}).count,2);
  assert.equal(requestedVisitGoal({trip:empty,day:1,question:'午饭两家比较一下'}),null);
});
test('replacing two visits with two indoor venues does not authorize an extra sightseeing stop',()=>{
  const trip=conversationTrip(),goal=requestedVisitGoal({trip,day:1,question:'假设下雨，把下午两站换成两个室内场馆，上午预约保持。'});
  assert.equal(goal.count,3);
  const draft=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:'lanes',minutes:90}]},trip);draft.visit_goal=goal;
  const extra=structuredClone(trip);extra.activities.push({...trip.activities[1],id:'unrequested-extra'});
  assert.ok(validateLocalChanges(trip,extra,1,draft).some(e=>e.includes('3 站')));
  assert.equal(requestedVisitGoal({trip,day:1,question:'把两站换成两个室内场馆，另外加一家茶社'}),null);
});
