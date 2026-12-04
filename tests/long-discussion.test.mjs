import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrip } from '../public/demo/trip.js';
import { initialConversation, runConversation, conversationStateSchema } from '../lib/conversation-tools.mjs';
import { threadDocument } from '../public/demo/workspace-documents.js';

const record = (id, name) => ({provider_id:id,name,city:'成都',location:{longitude:104.05,latitude:30.65}});
const [panda, shrine, mountain, park] = [record('PANDA1','成都大熊猫繁育研究基地'),record('SHRINE1','成都武侯祠博物馆'),record('MTN001','青城山前山'),record('PARK01','成都欢乐谷')];
const places = [panda, shrine, mountain, park];
const table = rows => ['| 时间 | 安排 |','| --- | --- |',...rows.map(([at,name])=>`| ${at} | ${name} |`)].join('\n');
const full = [
  '## Day 1 · 12/5\n'+table([['09:00–12:00',panda.name],['12:00–13:15','午餐：餐馆待定']]),
  '## 第 2 天 · 12/6\n'+table([['09:30–11:45',shrine.name],['11:45–13:00','午餐：餐馆待定']]),
  '## DAY 3 · 12/7\n'+table([['10:00–13:00',mountain.name],['13:00–14:00','午餐：餐馆待定']]),
].join('\n\n');
const call=(name,args)=>({message:{role:'assistant',tool_calls:[{id:'dialogue-replay',type:'function',function:{name,arguments:JSON.stringify(args)}}]}});
const fakeRun = () => ({trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:22,tokens:120000},model:async role=>{
  if(role==='conversation_summary_review')return {edits:[]};
  if(role==='discussion_delivery_review')return {day_plan:false};
  if(role==='jchen_conversation')return {message:{content:'建议先讨论。'}};
  throw Error('Unexpected role: '+role);
}});
function conversation(){
  const trip=createTrip({city:'成都',startDate:'2026-12-05',endDate:'2026-12-07',party:2});
  const scope={type:'trip'},memory={revision:0,items:[],history:[]};
  let state;
  return {trip,get state(){return state;},async turn(question,answer,day=1,plan){
    const first=answer?call('finish',{message:answer,...plan&&{discussion_plan:plan}}):{message:{content:'这是资料说明。'}};
    const input={question,day,trip,scope,memory,conversation_state:state};
    state=initialConversation(input);
    const result=await runConversation({first,input,state,run:fakeRun(),context:{dialogue_policy:'jchen',trip,memory},
      lookup:async name=>({place:places.find(p=>p.name===name)}),readPlace:async id=>places.find(p=>p.provider_id===id)});
    state=conversationStateSchema.parse(threadDocument({id:'long-replay',tripId:trip.id,scope,updated:1,messages:[{id:'msg',role:'user',content:question}],events:[],memory,conversation_state:state}).conversation_state);
    return result;
  }};
}

test('a three-day reply keeps correctly separated schedules and later revision changes only the named day',async()=>{
  const c=conversation();
  const first=await c.turn('第一次去成都，按现有日期建议一份游览路线。',full,1,{day:1,visits:[{place_id:panda.provider_id,name:panda.name,minutes:180}],meals:[]});
  assert.deepEqual(first.blocks.find(b=>b.type==='itinerary_draft')?.days,[1,2,3]);
  assert.deepEqual(c.state.discussion_days.map(row=>[row.plan.day,row.plan.schedule[0].start,row.plan.visits.map(v=>v.place_id)]),[[1,540,['PANDA1']],[2,570,['SHRINE1']],[3,600,['MTN001']]]);
  for(let i=0;i<14;i++)await c.turn('补充资料 '+i,null,1+i%3);
  await c.turn('最后一天想去成都欢乐谷，乐园想玩满 5 小时', '## 第3天 · 12/7\n'+table([['约 12:00–17:00',park.name],['17:00–18:00','离园返回市区']]),3);
  assert.deepEqual(c.state.discussion_days.map(row=>[row.plan.day,row.plan.schedule[0].start,row.plan.visits.map(v=>v.place_id)]),[[1,540,['PANDA1']],[2,570,['SHRINE1']],[3,720,['PARK01']]]);
  assert.equal(c.trip.activities.length,0);
});

import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {isWorkspaceDocument} from '../public/demo/workspace-documents.js';
import {proposalControl} from '../public/demo/conversation-proposal.js';
import {plannerFixture,chengdu,routeTable} from './fixtures/long-discussion.mjs';

function replay(config, {startDate='2026-12-05',endDate='2026-12-07'}={}){
  let trip=createTrip({city:config.city,startDate,endDate,party:2});
  const fixture=plannerFixture(config);
  const scope={type:'trip'},id=crypto.randomUUID(),messages=[];
  let state,session;
  const send=async (path,payload)=>{
    const response=await handleTravelAssistantRequest(new Request('http://replay.test/api/assistant'+path,{
      method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':crypto.randomUUID()},body:JSON.stringify(payload),
    }),fixture.env,fixture.options);
    return {status:response.status,result:await response.json()};
  };
  return {fixture,get trip(){return trip;},get session(){return session;}, get state(){return state;},messages,
    async turn(q,day=1,extra={}){
      const memory={revision:0,items:[],summary:[],history:messages.slice(-12).map(({role,content})=>({role,content}))};
      const {status,result}=await send('',{question:q,trip,day,scope,memory,conversation_id:id,conversation_protocol:1,
        conversation_state:state,evidence_session:session,...extra});
      assert.equal(status,200,JSON.stringify(result));
      session=result.evidence_session;
      messages.push({id:crypto.randomUUID(),role:'user',scope,content:q},{id:crypto.randomUUID(),role:'assistant',scope,content:result.answer,blocks:result.blocks});
      const doc=threadDocument({id,tripId:trip.id,scope,updated:1,messages,events:[],memory,conversation_state:result.conversation_state});
      assert.ok(isWorkspaceDocument('thread:'+id,JSON.parse(JSON.stringify(doc))));
      state=JSON.parse(JSON.stringify(doc.conversation_state));
      return result;
    },
    async accept(proposal,{save=true}={}){
      const response=await send('/accept',{proposal,current:trip,memory_revision:0,
        conversation_id:id,current_preview_id:proposal.id,evidence_session:session});
      if(response.status===200&&save)trip=JSON.parse(JSON.stringify({...response.result.next,accepted_proposals:[...(trip.accepted_proposals||[]),proposal.id]}));
      return response;
    },
  };
}
const preview=result=>result.blocks.find(b=>b.type==='proposal')?.proposal;
const filler=async (c,count)=>{for(let i=0;i<count;i++)await c.turn('旁支资料 '+i,1+i%c.trip.days.length);};

test('Chengdu conversation preserves the new park time, invalidates the earlier offer and accepts two older days atomically',async()=>{
  const c=replay(chengdu);
  await c.turn(chengdu.firstQuestion);
  const earlier=await c.turn(chengdu.oldPark,1);
  const old=preview(earlier);
  assert.ok(old,earlier.answer);
  assert.equal(old.after[0].start,540);
  await filler(c,14);
  await c.turn(chengdu.revisedPark,1);
  assert.equal(c.state.pending.status,'cancelled');
  assert.equal((await c.accept(old)).status,409);
  const next=await c.turn(chengdu.chooseSupper,1);
  const revised=preview(next);
  assert.ok(revised,next.answer);
  assert.deepEqual(revised.after.filter(r=>!r.pending_place).map(r=>[r.start,r.duration]),[[720,300],[1260,75]]);
  assert.equal((await c.accept(revised)).status,200);
  await filler(c,13);
  const request='之前第一天第二天的行程也生成预览';
  let response=await c.turn(request,3),group=preview(response);
  assert.ok(group,response.answer);
  assert.deepEqual(group.scope_days,[1,2]);
  assert.deepEqual(group.after.filter(r=>r.name.includes('武侯祠')).map(r=>r.start),[570]);
  assert.equal(group.route_minutes,null);
  assert.equal(c.trip.activities.length,2);
  const previousGroup=group;
  const tampered={...group,scope_days:[1,3]};
  assert.equal((await c.accept(tampered,{save:false})).status,409);
  assert.equal(proposalControl({messages:[],memory:{revision:0}},c.trip,group,{now:group.expires_at+1}).refresh,true);
  response=await c.turn('重新核算刚才这份草案',3,{refresh_proposal:group.id});group=preview(response);
  assert.ok(group&&group.id!==previousGroup.id,response.answer);
  assert.equal((await c.accept(previousGroup)).status,409);
  assert.equal((await c.accept(group)).status,200);
  assert.equal((await c.accept(group)).status,409);
  assert.equal(c.trip.version,3);
  assert.deepEqual(c.trip.activities.filter(a=>a.day===3).map(a=>a.earliest_start),[720,1260]);
  assert.equal(c.trip.activities.filter(a=>a.pending_place).length,2);
  assert.equal(proposalControl({messages:[],memory:{revision:0}},c.trip,group).label,'已保存到行程');
});

test('a missing day falls back to an independent preview and keeps the other dated drafts',async()=>{
  const firstQuestion='给杭州三天路线';
  const fullDraft=['## 2026-12-05\n'+routeTable([['10:10–11:10','杭州西湖']]),
    '## 第3天 · 12/7\n'+routeTable([['11:20–12:05','杭州灵隐寺']])].join('\n\n');
  const c=replay({city:'杭州',firstQuestion,fullDraft,records:[['BXIHU01','杭州西湖'],['BLINGY1','杭州灵隐寺']]});
  const first=await c.turn(firstQuestion);
  assert.deepEqual(first.blocks.find(b=>b.type==='itinerary_draft')?.days,[1,3]);
  await filler(c,16);
  const missing=await c.turn('第一天第二天生成预览',3);
  const daily=preview(missing);
  assert.ok(daily,missing.answer);
  assert.deepEqual(daily.after.map(r=>[r.day,r.start,r.end]),[[1,610,670]]);
  assert.match(missing.answer,/第 2 天还缺/);
  assert.equal(c.trip.activities.length,0);
  const nextDay=await c.turn('第三天生成预览');
  assert.equal(preview(nextDay),undefined);
  assert.equal(c.state.pending.proposal_id,daily.id);
  const request='第一天最后一天都生成预览';
  const group=preview(await c.turn(request,2));
  assert.ok(group);
  assert.deepEqual(group.after.map(r=>[r.day,r.start]),[[1,610],[3,680]]);
  assert.equal(c.trip.activities.length,0);
  assert.equal((await c.accept(group)).status,200);
  assert.deepEqual(c.trip.activities.map(r=>r.day),[1,3]);
});

test('legacy multi-day Markdown can be recovered at preview time and unresolved identity blocks the group',async()=>{
  const c=replay({...chengdu,quota:true});
  const q='第一天第二天生成预览';
  const result=await c.turn(q,3,{discussion_reference:chengdu.fullDraft});
  assert.match(result.answer,/第 1 天还缺/);
  assert.equal(preview(result),undefined);
  assert.equal(c.trip.activities.length,0);
  const working=replay(chengdu);
  const latest=chengdu.turns[chengdu.revisedPark][0].args.message;
  const recovered=await working.turn(q,3,{discussion_references:[latest,chengdu.fullDraft]});
  assert.deepEqual(preview(recovered)?.scope_days,[1,2]);
  assert.equal(working.state.discussion_days.find(row=>row.plan.day===3).plan.schedule[0].start,720);
  assert.equal(working.trip.activities.length,0);
});

test('a joint preview inherits a previously edited pending day and supersedes its card only after all requested days pass',async()=>{
  const edit='第一天熊猫基地停留改成 160 分钟，其他保持。';
  const c=replay({...chengdu,turns:{...chengdu.turns,[edit]:[
    {name:'preview_changes',args:{day:1,deliver:true,changes:[{action:'update',activity_id:'local-discussion-1-0',minutes:160}]}},
    {name:'finish',args:{}},
  ]}});
  await c.turn(chengdu.firstQuestion);
  assert.ok(preview(await c.turn('第一天生成预览')));
  const modified=await c.turn(edit);
  const previous=preview(modified);
  assert.ok(previous,modified.answer);
  assert.equal(previous.after[0].duration,160);

  const invalid=await c.turn('第一天第四天生成预览');
  assert.ok(!preview(invalid));
  assert.equal(c.state.pending.proposal_id,previous.id);
  const separate=await c.turn('第 2 天生成预览');
  assert.ok(!preview(separate));
  assert.match(separate.answer,/处理这张卡后.*第 2 天生成预览/);
  assert.equal(c.state.pending.proposal_id,previous.id);
  assert.equal(c.trip.activities.length,0);

  const next=await c.turn('第一天第二天一起生成预览');
  const group=preview(next);
  assert.ok(group,next.answer);
  assert.deepEqual(group.scope_days,[1,2]);
  assert.equal(group.after[0].duration,160);
  assert.equal((await c.accept(previous)).status,409);

  const renewedResult=await c.turn('重新核算刚才这份草案',2,{refresh_proposal:group.id});
  const renewed=preview(renewedResult);
  assert.ok(renewed,renewedResult.answer);
  assert.equal(renewed.after[0].duration,160);
  assert.equal((await c.accept(group)).status,409);
  assert.equal((await c.accept(renewed)).status,200);
  assert.equal(c.trip.activities[0].duration,160);
  assert.deepEqual([...new Set(c.trip.activities.map(a=>a.day))],[1,2]);
});

test('when a joined timetable conflicts, each day can be confirmed from its latest revision and retains the preview times',async()=>{
  const firstQuestion='给杭州两天的路线草案';
  const revision='第二天灵隐寺改到十点半，停留 75 分钟';
  const day=(n,time,name)=>'## 第 '+n+' 天\n'+routeTable([[time,name]]);
  const c=replay({city:'杭州',firstQuestion,
    fullDraft:day(1,'09:30–10:30','杭州西湖')+'\n\n'+day(2,'16:30–17:30','杭州灵隐寺'),
    turns:{[revision]:[{name:'finish',args:{message:day(2,'10:30–11:45','杭州灵隐寺')}}]},
    records:[['BXIHU01','杭州西湖'],['BLINGY1','杭州灵隐寺']]},{endDate:'2026-12-06'});
  c.trip.days[1].end=960;
  await c.turn(firstQuestion);
  await filler(c,15);
  const combined=await c.turn('第一天第二天生成预览');
  const first=preview(combined);
  assert.ok(first,combined.answer);
  assert.match(combined.answer,/第 2 天需要继续核对/);
  assert.deepEqual(first.after.map(r=>[r.place,r.start,r.end]),[['amap-BXIHU01',570,630]]);
  assert.equal((await c.accept(first)).status,200);
  await c.turn(revision,2);
  await filler(c,8);
  const secondResult=await c.turn('第 2 天生成预览');
  const second=preview(secondResult);
  assert.ok(second,secondResult.answer);
  assert.deepEqual(second?.after.map(r=>[r.place,r.start,r.end]),[['amap-BLINGY1',630,705]]);
  assert.equal((await c.accept(second)).status,200);
  assert.deepEqual(c.trip.activities.map(a=>[a.day,a.place,a.earliest_start,a.duration]),[
    [1,'amap-BXIHU01',570,60],[2,'amap-BLINGY1',630,75],
  ]);
});
