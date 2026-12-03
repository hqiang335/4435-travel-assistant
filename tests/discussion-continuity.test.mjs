import test from 'node:test';
import assert from 'node:assert/strict';
import {discussionRows,locateDiscussionRows,inheritDiscussionSchedule} from '../lib/discussion-continuity.mjs';
import {threadDocument} from '../public/demo/workspace-documents.js';
import {memoryContext} from '../public/demo/assistant-memory.js';
import {initialConversation,conversationStateSchema} from '../lib/conversation-tools.mjs';

const city='成都';
const poi=(provider_id,name,extra={})=>({provider_id,name,city,location:{longitude:104.03,latitude:30.7},...extra});
const park=poi('PARK01','成都欢乐谷',{category:'游乐场'});
const ride=(id,name)=>poi(id,name,{parent_id:park.provider_id});
const first=ride('RIDE01','飞跃地中海(成都欢乐谷店)'),second=ride('RIDE02','大摆锤');
const ghost=ride('RIDE03','幽灵惊魂'),spin=ride('RIDE04','天旋地转');
const other=poi('WRONG1','大摆锤',{address:'成都欢乐谷对面'});
const answer=[
  '## 成都欢乐谷一日游草案', '| 时间 | 安排 |', '| --- | --- |',
  '| 10:30–11:20 | **飞跃地中海**（园内项目） |',
  '| 12:10–13:10 | 午餐：餐馆待定 |',
  '| 13:40–14:20 | **大摆锤** |',
  '| 15:00–15:40 | 天旋地转 或 幽灵惊魂 二选一 |',
].join('\n');
const seed={day:1,visits:[{place_id:park.provider_id,name:park.name,minutes:480}],meals:[]};
const look=async name=>({candidates:[first,second,other,ghost,spin].filter(p=>p.name.startsWith(name))});
const capture=()=>locateDiscussionRows(answer,seed,{places:[],lookup:look,readPlace:async()=>park,signal:new AbortController().signal});
test('a detailed draft verifies park rides by identity and keeps the planned lunch between them',async()=>{
  const {plan}=await capture();
  assert.deepEqual(plan.visits.map(v=>v.place_id),[first.provider_id,second.provider_id]);
  assert.equal(plan.anchor_id,park.provider_id);
  assert.equal(discussionRows(answer).length,4);
  const edit=inheritDiscussionSchedule(plan,{day:1,changes:[{action:'add',new_place_id:park.provider_id,minutes:480},{action:'add',new_place_id:ghost.provider_id}]},{activities:[]});
  assert.deepEqual(edit.changes.map(c=>[c.new_place_id||c.meal,c.not_before]),[[first.provider_id,'10:30'],['lunch','12:10'],[second.provider_id,'13:40'],[ghost.provider_id,'15:00']]);
  assert.equal(edit.changes[1].after_activity_id,edit.changes[0].key);
  assert.ok(!edit.changes.some(c=>c.new_place_id===spin.provider_id));
});
test('synchronized history keeps a draft on its day and pins the earlier complete reply beyond the rolling window',async()=>{
  const {plan,places}=await capture();
  const draftPins=places.filter(p=>p.provider_id!==park.provider_id);
  const state={trip_id:'test-trip',entities:[],candidate_order:[],last_place_id:null,pending:null,draft:null,discussion_plan:plan,draft_pins:draftPins};
  const scope={type:'day',day:1};
  const messages=[{id:'draft-1',role:'assistant',scope,content:answer},
    ...Array.from({length:15},(_,i)=>({id:'extra-'+i,role:'user',scope,content:'额外话题 '+i}))];
  const thread={id:'test-thread',tripId:'test-trip',updated:1,scope,messages,events:[],memory:{revision:0,tombstones:[],items:[]},conversation_state:state};
  const saved=threadDocument(thread);
  assert.deepEqual(saved.conversation_state.discussion_plan,plan);
  assert.equal(saved.conversation_state.draft_pins.length,4);
  assert.equal(memoryContext(thread).history[0].content,answer);
  const parsed=conversationStateSchema.parse(saved.conversation_state);
  assert.ok(initialConversation({trip:{id:'test-trip'},day:1,conversation_state:parsed}).discussion_plan);
  assert.equal(initialConversation({trip:{id:'test-trip'},day:2,conversation_state:parsed}).discussion_plan,undefined);
});

for(const invalid of [false,true])test('a complete user-facing table becomes a draft when its structured argument is '+(invalid?'unverified':'missing'),async()=>{
  const {runConversation}=await import('../lib/conversation-tools.mjs');
  const {createTrip}=await import('../public/demo/trip.js');
  const trip=createTrip({city:'成都',startDate:'2026-12-05',endDate:'2026-12-05',party:2});
  const input={trip,day:1,scope:{type:'day',day:1},question:'请帮我排一天的讨论草案',
    memory:{revision:0,items:[],history:[]}};
  const state=initialConversation(input);
  const discussion_plan=invalid?{...seed,visits:[{...seed.visits[0],place_id:'UNKNOWN1'}]}:undefined;
  const initial={message:{role:'assistant',tool_calls:[{id:'finish-1',type:'function',function:{name:'finish',arguments:JSON.stringify({message:answer,discussion_plan})}}]}};
  const result=await runConversation({first:initial,input,state,context:{dialogue_policy:'jchen',trip,memory:input.memory},
    lookup:async name=>name===park.name?{place:park}:look(name),readPlace:async id=>[park,first,second,ghost,spin].find(p=>p.provider_id===id),
    run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},
      model:async role=>{assert.equal(role,'conversation_summary_review');return {edits:[]};}}});
  assert.equal(result.discussion_draft,true);
  assert.deepEqual(state.discussion_plan.visits.map(v=>v.place_id),['RIDE01','RIDE02']);
  assert.equal(state.discussion_plan.meals[0].meal,'lunch');
  assert.equal(state.draft_pins.length,4);
  assert.equal(state.pending,null);
  assert.ok(!result.blocks.some(b=>b.type==='proposal'));
});

test('a day of already chosen facilities yields a draft and locations, or a text draft during map loss',async()=>{
  const {draftNamedVenueDay}=await import('../lib/discussion-continuity.mjs');
  const input={question:'第一次去成都欢乐谷。帮我排一天的讨论草案，上午优先飞跃地中海和云霄飞龙，中午留一小时吃饭，下午想玩大摆锤和旋转飞椅，先别排进正式行程。',
    day:1,trip:{days:[{day:1,start:540,end:1320}],activities:[]},memory:{items:[]}};
  const points=[first,ride('RIDE05','云霄飞龙'),second,ride('RIDE06','旋转飞椅')];
  const signal=new AbortController().signal;
  const liveLocations=await draftNamedVenueDay(input,{signal,readPlace:async()=>park,
    lookup:async name=>name===park.name?{place:park}:{candidates:points.filter(p=>p.name.startsWith(name))}});
  assert.equal(liveLocations.places.length,4);
  assert.equal(liveLocations.plan.meals[0].minutes,60);
  const unavailable=await draftNamedVenueDay(input,{signal,lookup:async()=>({place:null})});
  assert.match(unavailable.answer,/地点暂未核实/);
  assert.deepEqual(unavailable.places,[]);
  assert.equal(unavailable.plan,undefined);
});
