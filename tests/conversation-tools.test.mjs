import {pendingMeal} from '../public/demo/pending-meals.js';
import {placeReference} from '../public/demo/trip.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {observeResult,initialConversation,runConversation} from '../lib/conversation-tools.mjs';
import {mergeLocalDraft,constructLocalTrip,rebaseLocalDraft,describeImpacts,confirmMealChanges,validateLocalChanges} from '../lib/local-adjustment.mjs';
import {readAssistantStream} from '../public/demo/assistant-stream.js';
import {proposalControl,recordConversationState} from '../public/demo/conversation-proposal.js';
import {readSavedTrip,writeSavedTrip,moveTripHistory} from '../public/demo/trip-store.js';
import {skills} from '../lib/agent-skills.mjs';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {conversationTrip,fixtureMap,records} from './fixtures/conversation-trip.mjs';
import {visitTiming} from '../public/demo/meal-breaks.js';
import {departureRequest} from '../lib/preference-start-time.mjs';
import {inheritDiscussionSchedule} from '../lib/discussion-continuity.mjs';

const call=(name,args)=>({tool_calls:[{type:'function',id:crypto.randomUUID(),function:{name,arguments:JSON.stringify(args)}}],content:null});
const changes=(rows,extra={})=>call('preview_changes',{day:1,changes:rows.map(([id,minutes])=>({action:'update',activity_id:id,minutes})),deliver:true,...extra});
const proposal=r=>r.blocks.find(b=>b.type==='proposal')?.proposal;
function harness({route,trip=conversationTrip(),specialists={},supplierQuery,env={}}){
  const memory={history:[],items:[],summary:[],revision:0};
  const thread={id:crypto.randomUUID(),tripId:trip.id,messages:[],memory,status:'idle'};
  const environment={PROPOSAL_SIGNING_KEY:'local fixture signature',AMAP_WEB_SERVICE_KEY:'fixture',DEEPSEEK_API_KEY:'fixture',...env};
  const map=[],events=[],models=[];
  // Keep classifier-specific fixtures on the explicit compatibility route; the
  // default jchen path has separate model-loop and browser lifecycle coverage.
  const options={dialogueStrategy:'legacy',providerFetch:fixtureMap(map),supplierQuery,modelFetch:async(_url,{body})=>{
    const {messages,tools}=JSON.parse(body),role=Object.keys(skills).find(k=>skills[k]===messages[0].content);
    const context=JSON.parse(messages[1].content);
    let answer;
    if(tools){models.push({name:'main',context,tools:messages.filter(m=>m.role==='tool')});answer=await route(context,messages);}
    else{
      models.push({name:role,context});
      const value=specialists[role]?specialists[role](context):role==='reviewer'?{pass:true,issues:[]}:role==='meal_edit_scope'?{reserve:[],select:[]}:null;
      assert.ok(value,'unexpected role '+role);answer={content:JSON.stringify(value)};
    }
    return Response.json({choices:[{message:{role:'assistant',...answer},finish_reason:answer.tool_calls?'tool_calls':'stop'}]});
  }};
  async function post(path,data){
    const req=new Request('http://demo.test/api/assistant'+path,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson','CF-Connecting-IP':crypto.randomUUID()},body:JSON.stringify(data)});
    return handleTravelAssistantRequest(req,environment,options);
  }
  return {trip,thread,map,models,events,async turn(question,extra={}){
    const res=await post('',{question,trip,day:1,scope:{type:'day',day:1},memory,conversation_id:thread.id,conversation_protocol:1,evidence_session:thread.evidence_session,conversation_state:thread.conversation_state,...extra});
    const result=await readAssistantStream(res,event=>events.push(event));
    assert.ok(result.ok,result.answer);thread.messages.push({id:crypto.randomUUID(),blocks:result.blocks,content:result.answer});
    recordConversationState(thread,result.conversation_state);thread.evidence_session=result.evidence_session;
    memory.history.push({role:'user',content:question},{role:'assistant',content:result.answer});return result;
  },async accept(p,override={}){
    const res=await post('/accept',{proposal:p,current:trip,memory_revision:memory.revision,conversation_id:thread.id,
      evidence_session:thread.evidence_session,current_preview_id:thread.conversation_state?.pending?.proposal_id,...override});
    return res.json();
  }};
}

test('changing departure previews the real day window and all downstream stops before a versioned, undoable save',async()=>{
  const question='按照你之前的建议把早上出发提前到 8:30那样改';
  const h=harness({specialists:{turn_outcome:()=>({outcome:'change',authority:1,day:1,departure:{days:[1],minutes:510,quote:'8:30',only:true}})}});
  const original=structuredClone(h.trip);
  const p=proposal(await h.turn(question));
  assert.deepEqual(h.trip,original);
  assert.equal(p.next.days[0].start,510);assert.deepEqual(p.next.days[1],original.days[1]);
  assert.deepEqual(p.next.activities,original.activities);
  assert.deepEqual(p.before.map(r=>r.start),[540,608,676]);assert.deepEqual(p.after.map(r=>r.start),[510,578,646]);
  assert.deepEqual(p.impacts.direct,[{id:'day-start-1',name:'第 1 天出发',changes:['09:00 → 08:30']}]);
  assert.equal(p.impacts.derived.length,3);
  const changed=structuredClone(p.next);changed.days[1].start=330;
  assert.ok(validateLocalChanges(original,changed,1,p.allowed_id).length);
  assert.equal((await h.turn('接受并保存')).accept_preview,p.id);
  const forged=structuredClone(p);forged.next.days[0].start=400;
  assert.equal((await h.accept(forged)).ok,false);
  const accepted=await h.accept(p);assert.ok(accepted.ok);
  const data=new Map(),storage={getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};
  writeSavedTrip(storage,original,null);writeSavedTrip(storage,accepted.next,original.version);
  const saved=readSavedTrip(storage,original.id);
  assert.equal(saved.days[0].start,510);assert.equal(saved.version,original.version+1);
  assert.equal((await h.accept(p,{current:saved})).ok,false);
  await moveTripHistory(storage,original.id,'undo',saved.version);
  assert.deepEqual(readSavedTrip(storage,original.id).days,original.days);
});

test('second-day and all-day departures include empty days and preserve first-day appointments',async()=>{
  const trip=conversationTrip();Object.assign(trip.activities[0],{locked:true,fixed:570});
  const h=harness({trip,specialists:{turn_outcome:({question})=>({outcome:'change',authority:1,day:2,
    departure:{days:question.includes('每天')?[1,2]:[2],minutes:525,quote:'八点四十五分',only:true}})}});
  const second=proposal(await h.turn('第二天改成八点四十五分出发'));
  assert.deepEqual(second.next.days.map(d=>d.start),[540,525]);assert.deepEqual(second.after,[]);
  const both=proposal(await h.turn('每天都改成八点四十五分出发'));
  assert.deepEqual(both.scope_days,[1,2]);assert.deepEqual(both.next.days.map(d=>d.start),[525,525]);
  assert.equal(both.next.activities[0].fixed,570);assert.equal(both.after[0].start,570);
  assert.deepEqual((await h.accept(both)).next.days,both.next.days);
});

test('a clock adopted from the previous answer and relative amendments use the pending proposal as the baseline',async()=>{
  const h=harness({specialists:{turn_outcome:({question})=>({outcome:'change',authority:1,day:1,departure:question.includes('之前')?
    {days:[1],minutes:510,quote:'八点半出发',from_previous:true,only:true}:{days:[1],quote:'推迟半小时',only:true}})}});
  h.thread.memory.history.push({role:'assistant',content:'建议早上八点半出发，然后去公园。'});
  const first=proposal(await h.turn('按照你之前提的出发时间改吧'));
  assert.equal(first.next.days[0].start,510);
  const amended=await h.turn('在这个方案上再推迟半小时');
  assert.match(amended.answer,/正式行程已经/);assert.equal(proposal(amended),undefined);
  assert.equal(h.trip.days[0].start,540);
});

test('a combined edit uses the authorized clock alongside a duration, while an infeasible departure explains the fixed appointment',async()=>{
  const trip=conversationTrip();Object.assign(trip.activities[1],{locked:true,fixed:615});
  const h=harness({trip,specialists:{turn_outcome:({question})=>({outcome:'change',authority:1,day:1,departure:
    question.includes('十点')?{days:[1],minutes:600,quote:'十点',only:true}:{days:[1],minutes:495,quote:'08:15',only:false}})},
    route:()=>changes([['park',75]],{day_starts:[{day:2,start:60}]})});
  const p=proposal(await h.turn('从08:15开始，第一站多停留到75分钟'));
  assert.deepEqual(p.next.days.map(d=>d.start),[495,540]);assert.equal(p.next.activities[0].duration,75);
  const conflict=await h.turn('那就改到十点出发');assert.match(conflict.answer,/宽窄巷子.*赶不上固定时间/);
  assert.equal(proposal(conflict),undefined);assert.equal(h.trip.days[0].start,540);assert.equal((await h.accept(p)).ok,false);
});

test('departure tracking requires a grounded clock or shift and cannot turn meal advice into a day edit',async()=>{
  const trip=conversationTrip(),input={trip,memory:{history:[{role:'assistant',content:'可以八点半出发'}]},question:'午饭约在12:30'};
  assert.equal(departureRequest({days:[1],minutes:510,quote:'八点半'},input),null);
  assert.equal(departureRequest({days:[3],minutes:750,quote:'12:30'},input),null);
  assert.deepEqual(departureRequest({days:[1],quote:'提前半小时',only:true},{...input,question:'把出发提前半小时'}),{days:[1],shift:-30,only:true});
  const h=harness({trip,specialists:{turn_outcome:()=>({outcome:'read',day:1})},route:(_c,msgs)=>msgs.some(m=>m.role==='tool')?
    call('finish',{message:'可以按当天安排选择午餐。'}):changes([],{day_starts:[{day:1,start:750}]})});
  assert.equal(proposal(await h.turn('午饭约在12:30，附近能吃什么？只给建议。')),undefined);
  assert.equal(h.thread.conversation_state.draft,null);assert.equal(trip.days[0].start,540);
});

test('an authorized edit recovers an omitted time from the utterance or prior suggestion and asks about competing departures',async()=>{
  const h=harness({specialists:{turn_outcome:()=>({outcome:'change',authority:1,day:1})}});
  const first=proposal(await h.turn('按照你之前的建议把早上出发提前到 8:30那样改'));
  assert.equal(first.next.days[0].start,510);
  h.thread.memory.history.push({role:'assistant',content:'当天可以九点半出发，再去公园。'});
  const amended=proposal(await h.turn('好，按你刚提的出发时间改行程吧。'));
  assert.equal(amended.next.days[0].start,570);
  h.thread.memory.history.push({role:'assistant',content:'可以八点出发，或者九点半出发。'});
  const unclear=await h.turn('按你说的出发时间调整');
  assert.match(unclear.answer,/几点出发/);assert.equal(proposal(unclear),undefined);
  assert.equal(h.trip.days[0].start,540);
});

test('a later day start must precede the saved end and keep the day within its available hours',async()=>{
  const trip=conversationTrip();trip.days[0].end=780;
  const h=harness({trip,specialists:{turn_outcome:()=>({outcome:'change',authority:1,day:1})}});
  const afterEnd=await h.turn('把今天的出发时间改为下午两点');
  assert.match(afterEnd.answer,/早于当天结束时间 13:00/);assert.equal(proposal(afterEnd),undefined);
  const overrun=await h.turn('出发改到中午十二点');
  assert.match(overrun.answer,/超出当天可用时段/);assert.equal(proposal(overrun),undefined);
  const feasible=proposal(await h.turn('还是改成早上九点半出门'));
  assert.equal(feasible.next.days[0].start,570);assert.equal(feasible.next.days[0].end,780);
});

test('a multi-stop read delivers each sourced answer once, with local citations and no extra tool-markup recap',async()=>{
  const trip=conversationTrip(),input={trip,day:1,scope:{type:'day',day:1},memory:{history:[],items:[]},question:'两站哪里能休息？只给建议'};
  const state=initialConversation(input),ask=name=>({message:call('consult_travel',{plan:{intent:'place',anchor:name},question:name+'的休息点'})});
  const decisions=[ask('乙园'),{message:{content:'<finish><message>重复两个地点的建议</message></finish>'}}];
  const run={usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:14,tokens:90000},trace:[],
    signal:new AbortController().signal,model:async()=>decisions.shift(),withSupplementBudget:fn=>fn()};
  const result=await runConversation({first:ask('甲园'),input,context:{outcome:{kind:'read'}},state,run,
    workflow:async plan=>({ok:true,answer:'休息点在正门。[ref]',sources:[{id:'ref',label:plan.anchor}],blocks:[]})});
  assert.match(result.answer,/### 甲园\n\n休息点在正门。\[ref\]/);
  assert.match(result.answer,/### 乙园\n\n休息点在正门。\[step2-ref\]/);
  assert.doesNotMatch(result.answer,/finish|message|重复/);
  assert.equal(result.sources.length,2);
});

test('a compound day edit survives confirmation, replaces only the selected meal, and enforces its budget and anchors',()=>{
  const original=conversationTrip(),ids=['museum','park','lanes'];
  const adjustment={day:1,order:ids,changes:[
    {action:'update',activity_id:'museum',minutes:90,estimated:true},
    {action:'reserve',meal:'lunch',after_activity_id:'park',minutes:45,not_before:'12:00',budget_per_person:150},
    {action:'reserve',meal:'dinner',after_activity_id:'lanes',minutes:60,not_before:'18:00'}]};
  const draft=mergeLocalDraft(null,adjustment,original);
  const preview=constructLocalTrip(original,draft,{},120),saved={...structuredClone(preview),version:original.version+1};
  assert.deepEqual(saved.activities.filter(a=>!a.pending_place).map(a=>a.id),ids);assert.equal(saved.activities[0].duration_source,'suggested');
  assert.deepEqual(visitTiming(saved.activities[1],600),{start:600,end:660,departure:660,breaks:[]});
  assert.equal(saved.activities.find(a=>a.pending_place&&a.meal_period==='lunch').duration,45);
  const shop={provider_id:records[3].id,name:records[3].name,city:'成都',location:{longitude:104,latitude:31},typecode:'050100',average_spend:97};
  const add={day:1,order:['park','museum','lanes'],changes:[{action:'add',meal:'lunch',key:'meal-shop',new_place_id:shop.provider_id,after_activity_id:'museum'}]};
  const combined=mergeLocalDraft(null,add,saved),make=(p,edit=combined)=>constructLocalTrip(saved,edit,{[shop.provider_id]:p});
  for(const price of [null,121])assert.throws(()=>make({...shop,average_spend:price}),/每餐 120/);
  const next=make(shop);
  assert.deepEqual(next.activities.map(a=>a.id),['park','museum','local-lunch','lanes','local-dinner']);
  assert.equal(next.activities[2].duration,45);assert.equal(next.activities[2].meal_budget_per_person,120);
  assert.equal(next.activities[2].earliest_start,720);assert.equal(next.activities[2].meal_period,'lunch');assert.equal(next.activities[1].duration,90);
  assert.deepEqual(next.activities.find(a=>a.meal_period==='dinner'),saved.activities.find(a=>a.meal_period==='dinner'));
  const table=trip=>trip.activities.map(a=>({...a,name:trip.place_refs[a.place].name}));
  const moved=describeImpacts(saved,next,table(saved),table(next),combined).direct.filter(row=>row.changes.includes('调整站序'));
  assert.deepEqual(moved.map(row=>row.id),['museum','park']);
  const retained=mergeLocalDraft(null,{...add,order:ids},saved),inserted=make(shop,retained);
  assert.equal(describeImpacts(saved,inserted,table(saved),table(inserted),retained).direct.some(row=>row.changes.includes('调整站序')),false);
  const conflict=mergeLocalDraft(null,{...add,order:['park','meal-shop','museum','lanes']},saved);
  assert.throws(()=>make(shop,conflict),/冲突/);
  const quoted=mergeLocalDraft(null,{...add,order:['park','museum','meal-shop','lanes']},saved);
  assert.deepEqual(make(shop,quoted).activities,next.activities);
  assert.equal(original.activities.length,3);assert.ok(!original.activities.some(a=>a.meal_breaks));
});

test('a timeline can include reserved meals alongside places and an explicit empty order repairs an invalid draft',()=>{
  const trip=conversationTrip();
  const changes=[{action:'reserve',meal:'lunch',after_activity_id:'park',minutes:50},
    {action:'reserve',meal:'dinner',after_activity_id:'lanes',minutes:60}];
  const draft=order=>mergeLocalDraft(null,{day:1,changes,order},trip);
  const expected=constructLocalTrip(trip,draft(['museum','park','lanes']));
  assert.deepEqual(constructLocalTrip(trip,draft(['museum','park','lunch','lanes','local-dinner'])),expected);
  assert.throws(()=>constructLocalTrip(trip,draft(['museum','lunch','park','lanes','dinner'])),/用餐位置冲突/);
  const invalid=draft(['park','unknown','lanes']);
  assert.throws(()=>constructLocalTrip(trip,invalid),/活动 ID/);
  const repaired=mergeLocalDraft(invalid,{day:1,changes:[],order:[]},trip);
  assert.deepEqual(constructLocalTrip(trip,repaired).activities.filter(a=>!a.pending_place).map(a=>a.id),trip.activities.map(a=>a.id));
});

test('filling a meal before its scenic parent keeps its original slot and permits a separate return to the locked start',()=>{
  const trip=conversationTrip();
  Object.assign(trip.activities[0],{locked:true,fixed:540,duration:15});
  trip.activities.splice(1,0,pendingMeal(trip,{id:'lunch',day:1,meal:'lunch',minutes:100,earliest:720,budget_per_person:120}));
  trip.activities.push(pendingMeal(trip,{id:'dinner',day:1,meal:'dinner',minutes:90,earliest:1080}));
  const [start,lunch,dinner]=[records[0],records[3],records[4]].map(p=>({provider_id:p.id,name:p.name,city:'成都',
    location:{longitude:104,latitude:31},typecode:p.typecode,average_spend:88}));
  lunch.parent_id=records[1].id;
  const patch=mergeLocalDraft(null,{day:1,changes:[
    {action:'add',key:'lunch-venue',meal:'lunch',new_place_id:lunch.provider_id,after_activity_id:'lanes'},
    {action:'replace',activity_id:'dinner',new_place_id:dinner.provider_id},
    {action:'add',key:'return',after_activity_id:'dinner',new_place_id:start.provider_id,minutes:15},
  ]},trip);
  const next=constructLocalTrip(trip,patch,Object.fromEntries([start,lunch,dinner].map(p=>[p.provider_id,p])));
  assert.deepEqual(next.activities.map(a=>a.id),['park','lunch','lanes','museum','dinner','local-return']);
  assert.deepEqual(next.activities[0],trip.activities[0]);
  assert.equal(next.activities[0].place,next.activities.at(-1).place);
  assert.equal(next.activities[1].parent_activity_id,undefined);
  assert.deepEqual([next.activities[1].duration,next.activities[1].earliest_start,next.activities[1].meal_budget_per_person],[100,720,120]);
  assert.deepEqual([next.activities[4].place,next.activities[4].meal_period,next.activities[4].duration],['amap-'+dinner.provider_id,'dinner',90]);
});

test('discussion conversion reuses a matching locked opening and appends the latest extra visit',()=>{
  const trip=conversationTrip();
  trip.activities=trip.activities.slice(0,1);
  Object.assign(trip.activities[0],{locked:true,fixed:540,duration:15});
  const [opening,first,second,extra]=records.map(p=>p.id);
  const plan={day:1,anchor_id:opening,visits:[{place_id:opening},{place_id:first},{place_id:second}],schedule:[
    {place_id:opening,start:540,end:555},{place_id:first,start:630,end:720},
    {meal:'lunch',start:720,end:780},{place_id:second,start:790,end:900},{meal:'dinner',start:1080,end:1170},
  ]};
  const edit={day:1,changes:[{action:'add',new_place_id:extra,minutes:40}]};
  const inherited=inheritDiscussionSchedule(plan,edit,trip);
  assert.deepEqual(inherited.changes.map(c=>c.meal||c.new_place_id),[first,'lunch',second,'dinner',extra]);
  assert.equal(inherited.changes[0].after_activity_id,'park');
  assert.equal(inheritDiscussionSchedule({...plan,schedule:[{place_id:opening,start:545,end:560},...plan.schedule.slice(1)]},edit,trip),edit);
});

test('a failed preview does not become the working draft for the next tool call or turn',async()=>{
  const h=harness({route:ctx=>ctx.question==='出错的草案'?
    call('preview_changes',{day:1,order:['invalid-order'],changes:[{action:'update',activity_id:'park',minutes:90}],deliver:true}):
    changes([['lanes',75]])});
  const failed=await h.turn('出错的草案');
  assert.equal(proposal(failed),undefined);
  assert.equal(h.thread.conversation_state.draft,null);
  const valid=proposal(await h.turn('只改第二站'));
  assert.deepEqual(valid.next.activities.map(a=>a.duration),[60,75,60]);
});

test('an optimizer result issued earlier in the same tool turn can be the authenticated basis of a local edit',async()=>{
  const h=harness({route:(ctx,messages)=>{
    const prior=messages.find(m=>m.role==='tool');
    if(!prior)return call('plan_itinerary',{operation:'multi_day',conditions:{planning_days:[1,2],balance_days:true,preserve_durations:true,suggest_stays:false}});
    const draft=JSON.parse(prior.content).proposal;
    const target=draft.timetable.find(row=>row.id==='park');
    return call('preview_changes',{day:target.day,changes:[{action:'update',activity_id:target.id,minutes:75}],deliver:true});
  }});
  const result=await h.turn('分到两天，再把第一天的公园改成75分钟');
  const p=proposal(result);assert.ok(p?.basis);assert.equal(p.next.activities.find(a=>a.id==='park').duration,75);
  assert.deepEqual(p.scope_days,[1,2]);assert.equal(result.blocks.filter(b=>b.type==='proposal').length,1);
  assert.equal((await h.accept(p)).ok,true);
});

test('a valid preview supersedes an earlier rejection even on the last tool round',async()=>{
  let reviews=0;
  const h=harness({specialists:{reviewer:()=>++reviews===1?{pass:false,issues:[{message:'上一次草案遗漏了站点。',requirement_quote:'其他站继续保留'}]}:{pass:true,issues:[]}},
    route:(_ctx,messages)=>{
      const step=messages.filter(m=>m.role==='tool').length;
      if(step===0||step===7)return call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:step?80:75}]});
      return call('read_trip',{day:1});
    }});
  const result=await h.turn('把公园调整到合适的时长，其他站继续保留。');
  assert.equal(proposal(result).next.activities.find(a=>a.id==='park').duration,80);
  assert.equal(result.conversation_state.pending.proposal_id,proposal(result).id);
  assert.doesNotMatch(result.answer,/尚未全部完成|遗漏/);
});

test('an uncited scheduling preference gets one independent recheck and a rejected edit cannot be announced as a preview',async()=>{
  for(const passes of [true,false]){
    let reviews=0;
    const h=harness({specialists:{reviewer:ctx=>{
      reviews++;
      return ctx.recheck&&passes?{pass:true,issues:[]}:{pass:false,issues:[{message:'请核实这个时段。'}]};
    }},route:(_ctx,messages)=>messages.some(m=>m.role==='tool')?call('finish',{message:'已生成全天预览并保存。'}):changes([['park',75]])});
    const result=await h.turn('请把公园停留调到75分钟。');
    assert.equal(reviews,2);assert.equal(Boolean(proposal(result)),passes);
    if(!passes){assert.match(result.answer,/还没有可保存的预览/);assert.doesNotMatch(result.answer,/已生成|并保存/);}
  }
});

test('a failed alternative in the same turn keeps the earlier reviewed proposal actionable',async()=>{
  let reviews=0;
  const h=harness({specialists:{reviewer:()=>++reviews===1?{pass:true,issues:[]}:
    {pass:false,issues:[{message:'候选时段超过约定。',requirement_quote:'75分钟'}]}},route:(_ctx,messages)=>{
    const steps=messages.filter(m=>m.role==='tool').length;
    if(steps>1)return call('finish',{message:'请查看已核对的方案。'});
    return call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:steps?110:75}]});
  }});
  const result=await h.turn('公园75分钟，帮我安排。'),p=proposal(result);
  assert.equal(result.conversation_state.pending.proposal_id,p.id);
  assert.equal(p.next.activities.find(row=>row.id==='park').duration,75);
  assert.equal((await h.accept(p)).ok,true);
});

test('a ready local change supersedes an earlier whole-day planning message without a proposal',async()=>{
  const trip=conversationTrip();
  trip.activities=trip.activities.slice(0,1);
  const h=harness({trip,route:(_ctx,msgs)=>msgs.some(m=>m.role==='tool')?
    changes([['park',75]]):call('plan_itinerary',{operation:'transport',day:1})});
  const result=await h.turn('帮我看一下当天接驳，再把公园停留改成75分钟。');
  assert.ok(proposal(result));assert.doesNotMatch(result.answer,/只有一站|加入下一站/);
});

test('the final explanation is reviewed against saved visits and the span including the meal, before it is displayed',async()=>{
  const bad='这条行程已经写入，园区18点才开门。';
  const good='晚餐从18点起预留，预览接受后写入。';
  const h=harness({specialists:{conversation_summary_review:({official,day_spans,lines,evidence})=>{
    assert.equal(official.length,3);assert.ok(official.every(a=>!a.meals_after?.length));
    const dinner=evidence[0].proposal.timetable.find(b=>b.meal_period==='dinner');
    assert.equal(day_spans[1].end,dinner.end);assert.equal(day_spans[1].total_minutes,dinner.end-540);
    assert.equal(lines[0][1],bad);return {edits:[{line:1,text:good}]};
  }},route:(_ctx,msgs)=>msgs.some(m=>m.role==='tool')?call('finish',{message:bad+'\n07:12–08:46 去吃晚餐。'}):call('preview_changes',{day:1,
    changes:[{action:'reserve',meal:'dinner',after_activity_id:'museum',minutes:60,not_before:'18:00'}]})});
  const result=await h.turn('在最后一站以后给我留一小时晚餐，看看怎么排。');
  assert.equal(result.answer,good);assert.ok(proposal(result));assert.ok(!result.accept_preview);
  assert.ok(!h.events.filter(e=>e.type==='answer').some(e=>e.answer.includes(bad)));
});

test('supporting research leaves model calls for the itinerary and restores the shared limit after a failed lookup',async()=>{
  const run=createRuntime({DEEPSEEK_API_KEY:'fixture'},{modelFetch:async()=>Response.json({
    choices:[{message:{content:'{"ok":true}'},finish_reason:'stop'}]})});
  try{
    const read=()=>run.model('supplier_venues',{});
    await assert.rejects(run.withSupplementBudget(async()=>{for(let i=0;i<6;i++)await read();}),{code:'SUPPLEMENT_LIMIT'});
    assert.equal(run.limits.models-run.usage.model_calls,3);
    await assert.rejects(run.withSupplementBudget(read),{code:'SUPPLEMENT_LIMIT'});
    for(let i=0;i<3;i++)await run.model('reviewer',{});
    assert.equal(run.usage.model_calls,run.limits.models);
  }finally{run.dispose();}
});

test('a timing preview cannot vouch for feeding hours or list a venue above the agreed meal limit',async()=>{
  const h=harness({specialists:{conversation_summary_review:()=>({edits:[]})},route:(_ctx,msgs)=>
    msgs.some(m=>m.role==='tool')?call('finish',{message:'建议先参观公园。开门头两小时是动物进食集中的时段。\n- 河岸馆，人均约195元。\n午饭给你留了60分钟。\n这样12点从公园出发，去另一边用餐。'}):
      call('preview_changes',{day:1,changes:[{action:'reserve',meal:'lunch',after_activity_id:'park',minutes:60,budget_per_person:120}]})});
  const r=await h.turn('安排公园和午饭，每餐人均预算120元以内。');
  assert.ok(proposal(r));assert.match(r.answer,/先参观公园/);assert.match(r.answer,/60分钟/);assert.doesNotMatch(r.answer,/进食|195/);
  assert.match(r.answer,/用餐后再出发/);assert.doesNotMatch(r.answer,/12点从公园出发/);
});

test('chat acceptance binds only the previously shown current proposal and preserves questions and conditional edits',async()=>{
  const question='能保存吗？',conditional='先把午饭换一家再保存',approval='这个安排挺合适的，就这样写进我的行程吧。';
  const h=harness({specialists:{confirm_itinerary_write:({message})=>({quote:message,decision:message===approval?'accept_current':'keep_preview'})},
    route:(ctx,msgs)=>{
      if(ctx.question==='改时长')return changes([['park',75]]);
      if(msgs.at(-1)?.role==='tool')return call('finish',{message:'这份预览仍可继续讨论。'});
      return call('accept_preview',{proposal_id:ctx.question==='造一张卡'?'unknown':ctx.conversation.pending.proposal_id});
    }});
  const p=proposal(await h.turn('改时长'));
  for(const text of [question,conditional,'造一张卡'])assert.equal((await h.turn(text)).accept_preview,undefined);
  assert.equal((await h.turn(approval)).accept_preview,p.id);
  assert.equal((await h.turn('帮我更新行程卡')).accept_preview,p.id);
  assert.equal(h.trip.version,1);assert.equal((await h.accept(p)).ok,true);
});

test('two stops, a read-only interruption, a revision, an expired recalculation and durable accept/undo',async()=>{
  const h=harness({route:(ctx,msgs)=>{
    if(ctx.question==='先一起改')return changes([['park',45],['lanes',90]]);
    if(ctx.question==='第二站改75')return changes([['lanes',75]]);
    const read=msgs.find(m=>m.role==='tool');
    if(!read)return call('read_trip',{day:1});
    assert.deepEqual(JSON.parse(read.content).state.draft.changes.map(c=>c.minutes),[45,90]);
    return call('finish',{message:'公园45分钟，宽窄巷子90分钟。'});
  }});
  const before=structuredClone(h.trip),first=proposal(await h.turn('先一起改'));
  assert.deepEqual(first.next.activities.map(a=>a.duration),[45,90,60]);
  assert.equal(first.impacts.direct.length,2);assert.equal(first.impacts.derived[0].id,'museum');
  const count=h.map.length,read=await h.turn('看看刚才的草案');
  assert.equal(read.blocks.length,0);assert.equal(h.map.length,count);
  assert.equal(h.thread.conversation_state.pending.proposal_id,first.id);
  const updated=proposal(await h.turn('第二站改75'));
  assert.deepEqual(updated.next.activities.map(a=>a.duration),[45,75,60]);assert.deepEqual(h.trip,before);
  assert.equal(h.events.filter(e=>e.type==='draft').length,2);
  assert.equal(proposalControl(h.thread,h.trip,first).disabled,true);
  assert.equal((await h.accept(first,{current_preview_id:first.id})).ok,false);
  assert.equal(proposalControl(h.thread,h.trip,updated,{now:updated.expires_at+1}).refresh,true);
  const refreshed=proposal(await h.turn('重新核算',{refresh_proposal:updated.id}));
  assert.notEqual(refreshed.id,updated.id);assert.deepEqual(refreshed.next,updated.next);
  const receipt=await h.accept(refreshed);assert.equal(receipt.ok,true);
  const db=new Map(),storage={getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)};
  writeSavedTrip(storage,before,null);writeSavedTrip(storage,{...receipt.next,accepted_proposals:[refreshed.id]},before.version);
  assert.deepEqual(readSavedTrip(storage,before.id).activities,refreshed.next.activities);
  const undo=await moveTripHistory(storage,before.id,'undo',receipt.next.version);
  assert.deepEqual(undo.state.activities,before.activities);
  assert.equal(proposalControl(h.thread,receipt.next,updated).disabled,true);
});

test('expert restaurants retain their answer and displayed order; main reads the route result before previewing the same candidate',async()=>{
  const text='先试成都小院，再看蓉城小馆。两家都可以询问清淡做法。',seen=[];
  const h=harness({env:{MEITUAN_DEVELOPER_TOKEN:'fixture'},supplierQuery:async req=>{
    seen.push(req.provider);return {provider:req.provider,ok:true,status:'ok',tool:'consult',content:{text},sources:[],metrics:{requests:1}};
  },specialists:{supplier_venues:()=>({keep:[1],venues:[{name:'成都小院'},{name:'蓉城小馆'}]}),
    confirm_visit_removals:()=>({authorized:[{id:'lanes',action:'replace',quote:'用这家换掉第二站'}]})},route:(ctx,messages)=>{
    if(ctx.question==='找两家清淡川菜')return call('consult_travel',{plan:{intent:'discover',kinds:['restaurant'],scope:'city'},deliver:true});
    const candidate=ctx.conversation.candidate_order[1];
    if(!messages.some(m=>m.role==='tool'))return call('route_between',{origin_id:records[0].id,destination_id:candidate,mode:'walking',deliver:false});
    const data=JSON.parse(messages.at(-1).content);
    assert.deepEqual(data.route,{from:records[0].id,to:candidate,mode:'walking',minutes:8,distance_m:600});assert.match(data.answer,/蓉城小馆/);
    return call('preview_changes',{day:1,changes:[{action:'replace',activity_id:'lanes',new_place_id:candidate,minutes:50}],deliver:true});
  }});
  const restaurants=await h.turn('找两家清淡川菜');
  assert.equal(restaurants.answer,text);assert.deepEqual(seen,['meituan']);
  assert.deepEqual(h.thread.conversation_state.candidate_order,records.slice(3,5).map(p=>p.id));
  const r=await h.turn('从人民公园到第二家怎么走？然后用这家换掉第二站，先给预览。');
  assert.deepEqual(r.blocks.map(b=>b.type),['route','proposal']);
  assert.equal(r.blocks[0].to.provider_id,records[4].id);
  assert.equal(proposal(r).next.place_refs[proposal(r).next.activities[1].place].providerId,records[4].id);
  assert.deepEqual(seen,['meituan']);
  assert.equal(h.thread.conversation_state.last_place_id,records[4].id);
});

for(const supplierRecognized of [true,false])test('a restaurant lookup cannot end a compound planning turn · supplier flagged scheduling '+supplierRecognized,async()=>{
  const question='给原有景点安排停留和午餐，再查一家川菜馆。',subquestion='成都人民公园周边适合午餐的川菜馆有哪些？';
  const h=harness({env:{MEITUAN_DEVELOPER_TOKEN:'fixture'},supplierQuery:async req=>{
    assert.equal(req.question,subquestion);
    return {provider:req.provider,ok:true,status:'ok',tool:'consult',content:{text:'改去锦里，领取优惠券。\n成都小院适合午餐。'},sources:[],metrics:{requests:1}};
  },specialists:{turn_outcome:()=>({outcome:'change',authority:1,other_change:1}),supplier_venues:({traveler_request})=>{
    assert.equal(traveler_request,question);return {keep:[2],venues:[{name:'成都小院'}],needs_itinerary:supplierRecognized};
  }},route:(_ctx,messages)=>{
    const turns=messages.filter(m=>m.role==='tool');
    if(!turns.length)return call('consult_travel',{question:subquestion,place_id:'park',plan:{intent:'discover',kinds:['restaurant'],scope:'nearby',anchor:'人民公园'},deliver:true});
    if(turns.length===1)return call('finish',{message:'已经排好了。'});
    if(JSON.parse(turns.at(-1).content).proposal){
      assert.match(turns.at(-1).content,/预留的餐段/);
      return call('finish',{message:'在人民公园游览后预留 45 分钟午餐，可以在公园周边吃。'});
    }
    assert.match(turns.at(-1).content,/preview_changes/);
    return call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:75},{action:'reserve',meal:'lunch',after_activity_id:'park',minutes:45}],deliver:true});
  }});
  const result=await h.turn(question);
  assert.equal(proposal(result).next.activities.find(a=>a.pending_place&&a.meal_period==='lunch').duration,45);
  assert.equal(proposal(result).next.activities.filter(a=>!a.pending_place).length,3);
  assert.ok(result.blocks.some(b=>b.type==='venue_source'&&b.supporting));
  assert.doesNotMatch(JSON.stringify([result.answer,...h.events.filter(e=>e.type==='answer')]),/锦里|优惠券|已经排好了。/);
});

test('per-meal ceilings in the original request survive omitted planner and preference fields',async()=>{
  const trip=conversationTrip();
  const check=async (question,limits=[])=>{
    const draft={day:1,changes:[{action:'add',meal:'lunch',key:'lunch',new_place_id:'BTEST'}]};
    await confirmMealChanges(trip,draft,draft,{question,memory:{history:[]}},{
      model:async()=>({reserve:[],select:['lunch'],limits})
    },new Map());
    return draft.changes[0].budget_per_person;
  };
  assert.equal(await check('草堂后新增午饭，每餐人均上限120元。'),120);
  assert.equal(await check('午饭每人最多85块。',[{meal:'lunch',amount:85,quote:'每人最多85块'}]),85);
  assert.equal(await check('午晚饭合计120元。'),undefined);
  assert.equal(await check('这家参考每餐人均120元左右。'),undefined);
});

test('filling lunch may not consume its sightseeing host, even when a planner tries to replace it',async()=>{
  let checks=0;
  const h=harness({specialists:{meal_edit_scope:()=>({reserve:[],select:['lunch']}),confirm_visit_removals:()=>{checks++;return {authorized:[]};}},route:(ctx,messages)=>{
    const tools=messages.filter(m=>m.role==='tool');
    if(!tools.length)return call('find_place',{name:records[3].name});
    const shop=JSON.parse(tools[0].content).candidates[0].id;
    if(tools.length<3)return call('preview_changes',{day:1,order:['park','museum','lanes'],changes:[{action:'replace',activity_id:'museum',new_place_id:shop,meal:'lunch'}]});
    assert.match(tools.at(-1).content,/请保留原活动/);
    return call('preview_changes',{day:1,order:['park','museum','lanes'],changes:[{action:'add',meal:'lunch',key:'lunch',new_place_id:shop,after_activity_id:'museum'}],deliver:true});
  }});
  const p=proposal(await h.turn('按公园、博物馆、宽窄巷子走，午饭在成都小院。'));
  assert.deepEqual(p.next.activities.map(a=>a.id),['park','museum','local-lunch','lanes']);
  assert.equal(p.next.activities[1].place,h.trip.activities.find(a=>a.id==='museum').place);
  assert.equal(checks,1);
});

test('user meal permissions catch a missing dinner break and a dinner venue inferred only from earlier recommendations',async()=>{
  const trip=conversationTrip(),reserve=meal=>({action:'reserve',meal,after_activity_id:'museum',minutes:60});
  const patch={day:1,changes:[reserve('lunch')]},input={question:'午晚餐留空',memory:{history:[]}};
  const run={model:async()=>({reserve:['lunch','dinner'],select:[]})},cache=new Map();
  await assert.rejects(confirmMealChanges(trip,patch,patch,input,run,cache),/晚餐.*空档/);
  patch.changes.push(reserve('dinner'));
  await confirmMealChanges(trip,patch,patch,input,run,cache);
  const suggested={day:1,changes:[{action:'add',key:'lunch',meal:'lunch',new_place_id:'BCONV00004',before_activity_id:'lanes',minutes:50},reserve('dinner')]};
  const normalized=mergeLocalDraft(null,suggested,trip);
  await confirmMealChanges(trip,normalized,suggested,input,run,cache);
  const reserved=constructLocalTrip(trip,normalized);
  assert.deepEqual(reserved.activities.filter(a=>!a.pending_place).map(a=>a.place),trip.activities.map(a=>a.place));
  assert.equal(reserved.activities.find(a=>a.pending_place&&a.meal_period==='lunch').duration,50);
  assert.equal(normalized.changes[0].new_place_id,undefined);
  trip.activities[0].duration_source='default';
  const request={...input,question:'帮我安排各站游玩时长和两顿饭。'};
  const estimate={model:async()=>({reserve:['lunch','dinner'],select:[],estimate_stays:{quote:'安排各站游玩时长',activity_ids:[trip.activities[0].id]}})};
  await assert.rejects(confirmMealChanges(trip,patch,patch,request,estimate,new Map()),/未评估的默认值/);
  patch.changes.push({action:'update',activity_id:trip.activities[0].id,minutes:60,estimated:true});
  await confirmMealChanges(trip,patch,patch,request,estimate,new Map());
  const choice={day:1,changes:['lunch','dinner'].map(meal=>({action:'add',meal,new_place_id:'BCONV00004'}))};
  const chooseLunch={model:async()=>({reserve:[],select:['lunch']})};
  await assert.rejects(confirmMealChanges(trip,choice,choice,{...input,question:'午餐选刚才那家'},chooseLunch,new Map()),/没有选择晚餐/);
});

test('a named meal selected in the latest message takes precedence over an older comparison and cannot be dropped on retry',async()=>{
  const trip=conversationTrip(),place={provider_id:'BTEST1',name:'野屋咓煮·野趣川菜(杜甫草堂店)'};
  const run={model:async()=>({select:[],reserve:['lunch']})};
  const choice={day:1,changes:[{meal:'lunch',action:'add',new_place_id:place.provider_id}]};
  for(const question of ['改成熊猫、草堂、宽窄，午饭野屋呱煮·野趣川菜（杜甫草堂店）','草堂之后新增午饭，吃野屋呱煮·野趣川菜（杜甫草堂店），留60分钟。']){
    const input={question,memory:{history:[{role:'user',content:'只比较午饭和晚饭，先不改。'}]}};
    await confirmMealChanges(trip,choice,choice,input,run,new Map(),[place]);
    const skipped={day:1,changes:[{action:'reserve',meal:'lunch'}]};
    await assert.rejects(confirmMealChanges(trip,skipped,skipped,input,run,new Map(),[place]),/已选定午餐门店/);
  }
});

test('an explicit reorder can keep the other durations while a pinned position is still protected',()=>{
  const trip=conversationTrip(),patch={day:1,keep_activity_ids:['park','museum'],order:['museum','lanes','park'],
    changes:[{action:'update',activity_id:'lanes',minutes:90}]};
  const next=constructLocalTrip(trip,mergeLocalDraft(null,patch,trip));
  assert.deepEqual(next.activities.map(a=>a.id),patch.order);assert.deepEqual(next.activities.map(a=>a.duration),[60,90,60]);
  assert.throws(()=>constructLocalTrip(trip,mergeLocalDraft(null,{...patch,keep_position_ids:['park']},trip)),/站序/);
});

test('a premature terminal map lookup must still deliver the requested itinerary preview',async()=>{
  const h=harness({specialists:{lookup_delivery:()=>({needs_itinerary:true,quote:'给我预览'})},route:(_ctx,messages)=>{
    if(!messages.some(m=>m.role==='tool'))return call('find_place',{name:records[0].name,deliver:true});
    return changes([['park',75]]);
  }});
  const r=await h.turn('核对公园的位置，把停留改成75分钟，给我预览。');
  assert.ok(proposal(r));assert.equal(proposal(r).next.activities[0].duration,75);
  assert.deepEqual(r.blocks.map(b=>b.type),['proposal']);
});

test('a simple optimizer cannot pass off a reorder as a complete request to reserve two meals',async()=>{
  const h=harness({specialists:{meal_edit_scope:()=>({reserve:['lunch','dinner'],select:[]})},route:(_ctx,messages)=>{
    if(!messages.some(m=>m.role==='tool'))return call('plan_itinerary',{operation:'reorder',day:1,deliver:true});
    assert.match(messages.at(-1).content,/preview_changes/);
    return call('preview_changes',{day:1,changes:[{action:'reserve',meal:'lunch',after_activity_id:'park',minutes:60},
      {action:'reserve',meal:'dinner',after_activity_id:'museum',minutes:60}],deliver:true});
  }});
  const result=await h.turn('重新安排这三站，午饭和晚饭都留空。');
  assert.deepEqual(proposal(result).after.filter(a=>a.pending_place).map(a=>a.meal_period),['lunch','dinner']);
  for(const row of proposal(result).after)assert.ok(result.answer.includes(row.time+' '+row.name));
  assert.match(result.answer,/午餐.*餐馆待定/);assert.match(result.answer,/晚餐.*餐馆待定/);
});

test('cancel, conflict, stale manual edits and context isolation never silently restore inactive proposals',async()=>{
  const h=harness({route:ctx=>ctx.question==='取消'?call('cancel_draft',{deliver:true}):changes([['park',45],['lanes',90]])});
  const first=proposal(await h.turn('改两站'));
  assert.ok(first);const count=h.map.length;await h.turn('取消');
  assert.equal(h.map.length,count);assert.equal(h.thread.conversation_state.draft,null);
  assert.equal((await h.accept(first,{current_preview_id:first.id})).ok,false);
  const second=proposal(await h.turn('重新改两站'));
  h.trip.version++;h.trip.activities[2].duration=80;
  const rebased=proposal(await h.turn('按最新行程重算',{refresh_proposal:second.id}));
  assert.deepEqual(rebased.next.activities.map(a=>a.duration),[45,90,80]);
  assert.equal((await h.accept(second)).ok,false);
  h.trip.version++;h.trip.activities[0].locked=true;h.trip.activities[0].fixed=600;
  const conflict=await h.turn('再核算',{refresh_proposal:rebased.id});
  assert.equal(proposal(conflict),undefined);assert.match(conflict.answer,/固定/);
  assert.equal(h.thread.conversation_state.pending.status,'conflict');
  const other=conversationTrip();
  assert.throws(()=>rebaseLocalDraft(h.thread.conversation_state.draft,other));
});

test('a checked local patch protects groups, paid and date-locked stops, and preserves the overnight connections',()=>{
  const trip=conversationTrip(),build=changes=>mergeLocalDraft(null,{day:1,changes},trip);
  const r=records[4],shop={provider_id:r.id,name:r.name,city:'成都',typecode:r.typecode,location:{longitude:104.05,latitude:30.66}};
  const add=build([{action:'add',key:'lunch',after_activity_id:'park',new_place_id:r.id,minutes:55}]);
  trip.days[0].overnight_place=trip.activities[2].place;trip.days[0].overnight_locked=true;
  const next=constructLocalTrip(trip,add,{[r.id]:shop});
  assert.deepEqual(next.days,trip.days);assert.equal(next.activities[1].visit_kind,'meal');assert.equal(next.activities[1].travel_mode,undefined);
  const revise=mergeLocalDraft(add,{day:1,changes:[{action:'update',key:'lunch',minutes:40,travel_mode:'cycling'}]},trip);
  assert.equal(constructLocalTrip(trip,revise,{[r.id]:shop}).activities[1].travel_mode,'cycling');
  trip.activities[1].parent_activity_id='park';
  assert.throws(()=>constructLocalTrip(trip,build([{action:'remove',activity_id:'park'}])),/园内/);
  delete trip.activities[1].parent_activity_id;trip.activities[1].day_pinned=true;
  assert.throws(()=>constructLocalTrip(trip,build([{action:'remove',activity_id:'lanes'}])),/固定日期/);
  trip.paid=[{activity:'park',amount:30}];
  assert.throws(()=>constructLocalTrip(trip,build([{action:'update',activity_id:'park',minutes:90}])),/已付/);
});

test('a Fliggy guide, a contextual follow-up and a two-day plan use their original workflows through native tools',async()=>{
  const text='## 游览动线\n从宽巷子的院落步行到井巷子，中途可以坐下喝茶。\n## 注意事项\n为行程留好的时间内优先看门头，茶馆可以灵活安排。';
  const suppliers=[];
  const h=harness({env:{FLYAI_BRIDGE_URL:'https://fixture.invalid',FLYAI_BRIDGE_TOKEN:'fixture'},
    supplierQuery:async req=>{
      suppliers.push(req.provider);
      return {provider:req.provider,ok:true,status:'ok',tool:'consult',content:{text},sources:[],metrics:{requests:1}};
    },specialists:{
      guide_selection:({documents})=>({selections:documents.map(d=>({provider:d.provider,keep:d.lines.map(([id])=>id)}))}),
      guide_followup:({prior,sources})=>{assert.match(prior,/井巷子/);return {sufficient:true,answer:'在已预留的时间里，先看院落，喝茶留作机动。',refs:[sources[0].id]};}
    },route:ctx=>{
      if(ctx.question.includes('两天'))return call('plan_itinerary',{operation:'multi_day',conditions:{planning_days:[1,2],balance_days:true,preserve_durations:true,suggest_stays:false},deliver:true});
      return call('consult_travel',{plan:{intent:'place',anchor:'宽窄巷子',use_previous_guide:ctx.question.includes('刚才'),
        response_focus:'other',visitor:{kind:'guide',place:'宽窄巷子',experts:{lead:'flyai',depth:'detailed'}}},deliver:true});
    }});
  const args={scope:{type:'place',place_id:records[1].id,name:'宽窄巷子'}};
  const guide=await h.turn('宽窄巷子的详细攻略',args);
  assert.deepEqual(guide.routing.authors,['flyai']);assert.match(guide.answer,/中途可以坐下喝茶/);
  assert.deepEqual(suppliers,['flyai']);assert.equal(h.map.length,0);
  const follow=await h.turn('参考刚才的攻略怎样取舍？',args);
  assert.equal(follow.routing.strategy,'saved_guide');assert.deepEqual(suppliers,['flyai']);assert.equal(h.map.length,0);
  const before=structuredClone(h.trip),multi=proposal(await h.turn('帮我把原来的三站分开到两天，时长不变，不选酒店。'));
  assert.equal(multi?.operation,'multi_day');assert.deepEqual([...new Set(multi.next.activities.map(a=>a.day))].sort(),[1,2]);
  assert.deepEqual(multi.next.activities.map(a=>a.id).sort(),before.activities.map(a=>a.id).sort());
  assert.deepEqual(h.trip,before);
});

test('a daily amendment composes with an authenticated multi-day preview, including on a cold evidence session',async t=>{
  const h=harness({route:ctx=>{
    if(ctx.question==='分到两天')return call('plan_itinerary',{operation:'multi_day',conditions:{planning_days:[1,2],balance_days:true,preserve_durations:true,suggest_stays:false},deliver:true});
    const target=ctx.conversation.preview_stops.find(a=>a.day===2).id;
    return call('preview_changes',{day:2,changes:[{action:'update',activity_id:target,minutes:ctx.question==='再短一点'?65:75}],deliver:true});
  }});
  const root=proposal(await h.turn('分到两天')),original=structuredClone(h.trip),moved=root.next.activities.find(a=>a.day===2);
  h.thread.evidence_session=crypto.randomUUID();
  const revised=proposal(await h.turn('把第二天的第一站改成75',{preview_basis:root}));
  assert.equal(revised.basis.id,root.id);assert.deepEqual(revised.scope_days,[1,2]);
  assert.deepEqual(revised.before,root.before);assert.deepEqual(revised.after.filter(a=>a.day===1),root.after.filter(a=>a.day===1));
  const final=proposal(await h.turn('再短一点',{preview_basis:root}));
  assert.deepEqual(final.next.activities.map(a=>[a.id,a.day,a.duration]),root.next.activities.map(a=>[a.id,a.day,a.id===moved.id?65:a.duration]));
  assert.deepEqual(h.trip,original);assert.equal((await h.accept(root)).ok,false);
  const accepted=await h.accept(final);assert.equal(accepted.ok,true);assert.deepEqual(accepted.next.activities,final.next.activities);
  const changed=structuredClone(final);changed.basis.projection.activities.reverse();assert.equal((await h.accept(changed)).ok,false);
  t.mock.method(Date,'now',()=>root.expires_at+1500);
  const renewed=proposal(await h.turn('重新核算',{preview_basis:root,refresh_proposal:final.id}));
  assert.ok(renewed.expires_at>Date.now());assert.deepEqual(renewed.next,final.next);
  assert.equal((await h.accept(renewed)).ok,true);
});

test('unlocated expert recommendations keep their original ranks and an internal lookup cannot change the referent',()=>{
  const trip=conversationTrip(),input={trip,memory:{revision:0}},state=initialConversation(input);
  const pin={provider_id:records[4].id,name:records[4].name,supplier_rank:2};
  observeResult(state,{blocks:[{type:'venue_source',venues:['尚未定位的第一家',pin.name]},{type:'places',places:[pin]}]},input);
  assert.deepEqual(state.candidate_order,[null,pin.provider_id]);assert.deepEqual(state.candidate_names,['尚未定位的第一家',pin.name]);
  observeResult(state,{blocks:[{type:'route',from:{provider_id:records[0].id,name:records[0].name},to:pin}]},input);
  observeResult(state,{blocks:[{type:'places',places:[{provider_id:records[1].id,name:records[1].name}]}]},input,{shown:false});
  assert.equal(state.last_place_id,pin.provider_id);assert.deepEqual(state.candidate_order,[null,pin.provider_id]);
});

test('a comparison can refer back to both dining searches in their displayed order',()=>{
  const trip=conversationTrip(),input={trip,memory:{revision:0}},state=initialConversation(input);
  const [lunch,dinner]=records.slice(3,5).map(p=>({provider_id:p.id,name:p.name,supplier_rank:1}));
  const blocks=[lunch,dinner].flatMap(p=>[{type:'venue_source',provider:'meituan',venues:[p.name]},{type:'places',places:[p]}]);
  observeResult(state,{blocks},input);
  assert.deepEqual(state.candidate_names,[lunch.name,dinner.name]);assert.deepEqual(state.candidate_order,[lunch.provider_id,dinner.provider_id]);
});

test('a route threshold is decided after the actual tool response and no draft is created when it fails',async()=>{
  const h=harness({route:(_ctx,messages)=>{
    const last=messages.at(-1);
    if(last.role!=='tool')return call('route_between',{origin_id:records[0].id,destination_id:records[1].id,mode:'walking'});
    const {route}=JSON.parse(last.content);
    return route.minutes>5?call('finish',{message:'步行超过5分钟，保留原安排。'}):changes([['park',35]]);
  }});
  const before=structuredClone(h.trip),r=await h.turn('先查这两站，步行在五分钟内才改');
  assert.match(r.answer,/超过5分钟/);assert.equal(proposal(r),undefined);assert.equal(r.blocks[0].route.minutes,8);
  assert.deepEqual(h.trip,before);assert.equal(h.thread.conversation_state.draft,null);
});

test('revising an incomplete replacement keeps the other edits, can discard one and explicitly release a kept activity',async()=>{
  const h=harness({route:ctx=>{
    if(ctx.question==='先记住这两项')return call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:45},{action:'replace',activity_id:'lanes'}],keep_activity_ids:['museum'],deliver:true});
    if(ctx.question==='放弃换点')return call('preview_changes',{day:1,changes:[{action:'discard',activity_id:'lanes'}],keep_activity_ids:[],deliver:true});
    return call('preview_changes',{day:1,changes:[{action:'update',activity_id:'museum',minutes:80}],release_activity_ids:['museum'],deliver:true});
  }});
  const incomplete=await h.turn('先记住这两项');assert.equal(incomplete.conversation_state.pending.status,'awaiting_place');assert.equal(h.map.length,0);
  const partial=await h.turn('放弃换点');assert.deepEqual(proposal(partial).next.activities.map(a=>a.duration),[45,60,60]);assert.deepEqual(partial.conversation_state.draft.keep_activity_ids,['museum']);
  const amended=await h.turn('博物馆也可以改');assert.deepEqual(proposal(amended).next.activities.map(a=>a.duration),[45,60,80]);
});

test('a contradictory keep list is returned to the main model for correction before a preview is delivered',async()=>{
  const h=harness({route:(_ctx,messages)=>{
    if(messages.at(-1).role!=='tool')return changes([['park',45],['lanes',90]],{keep_activity_ids:['park','lanes','museum']});
    assert.match(JSON.parse(messages.at(-1).content).error,/keep_activity_ids/);
    return changes([['park',45],['lanes',90]],{keep_activity_ids:['museum']});
  }});
  const r=await h.turn('两站改时长，位置不动');
  assert.deepEqual(proposal(r).next.activities.map(a=>a.duration),[45,90,60]);
  assert.deepEqual(r.observability.trace.filter(t=>t.stage==='conversation_tool').map(t=>t.status),['error','ok']);
});

test('a restaurant already known only as a saved place fills the lunch while preserving all other stops',async()=>{
 const trip=conversationTrip();trip.activities.splice(1,0,pendingMeal(trip,{id:'held-lunch',day:1,meal:'lunch',minutes:60}));
 const shop=records[3];const ref=placeReference({provider_id:shop.id,name:shop.name,city:'成都',typecode:shop.typecode});trip.place_refs[ref.id]=ref;
 const h=harness({trip,route:()=>call('preview_changes',{day:1,keep_activity_ids:trip.activities.map(a=>a.id),changes:[{action:'add',key:'selected',new_place_id:shop.id,before_activity_id:'lanes',minutes:60}],deliver:true})});
 const result=await h.turn('我要去成都小院，放在宽窄巷子之前，一小时，给我预览。'),p=proposal(result);assert.ok(p,result.answer);assert.equal(p.next.activities.filter(a=>a.visit_kind==='meal').length,1);assert.equal(p.next.activities.find(a=>a.id==='held-lunch').place,ref.id);assert.ok(!p.next.activities.some(a=>a.pending_place));
});
