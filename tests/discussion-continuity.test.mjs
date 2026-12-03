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
