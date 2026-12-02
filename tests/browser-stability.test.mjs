import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeResponseCitations} from '../lib/response-citations.mjs';
import {readingTimetable} from '../lib/trip-reading-context.mjs';
import {scheduledVisit} from '../lib/guide-experts.mjs';
import {missingPreviewMeals,previewTimetable} from '../lib/discussion-plan.mjs';
import {runConversation,initialConversation} from '../lib/conversation-tools.mjs';
import {mergeLocalDraft} from '../lib/local-adjustment.mjs';
import {planSupplierRoute} from '../lib/supplier-routing.mjs';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {conversationTrip} from './fixtures/conversation-trip.mjs';
import {renderBlocks} from '../public/demo/assistant-blocks.js';

const call=(name,args)=>({message:{role:'assistant',tool_calls:[{id:crypto.randomUUID(),function:{name,arguments:JSON.stringify(args)}}]}});
function harness(question){
  const trip=conversationTrip(),input={trip,day:1,scope:{type:'day',day:1},question,memory:{revision:0,items:[],history:[],summary:[]}};
  const state=initialConversation(input),context={dialogue_policy:'jchen',trip,memory:input.memory};
  const run={trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000}};
  return {trip,input,state,context,run};
}
test('internal evidence placeholders disappear without stripping ordinary brackets or inventing a citation',()=>{
  const answer=normalizeResponseCitations('建议[1] [citation_sources] [curated_summary: relation.nearby; average_spend] [amap-route] [素食] [vegan] [店](https://example.com)',[{id:'record-live'}]);
  assert.equal(answer.replace(/\s+/g,' '),'建议[record-live] [素食] [vegan] [店](https://example.com)');
  assert.equal(normalizeResponseCitations('资料[飞猪攻略原文]',[{id:'record-live',label:'飞猪攻略原文'}]),'资料[record-live]');
  assert.equal(normalizeResponseCitations('来自 record-live 的建议[record-live]',[{id:'record-live',label:'飞猪生成资料',kind:'supplier_record'}]),'来自 飞猪生成资料 的建议[record-live]');
});
test('displayed manual itinerary times reach read-only context without changing saved visits',()=>{
  const trip=conversationTrip(),before=structuredClone(trip);
  const displayed=[{activity_id:'park',day:1,start:540,end:600,departure:600},{activity_id:'lanes',day:1,start:636,end:696,departure:696}];
  const rows=readingTimetable(trip,displayed);
  assert.equal(rows.find(r=>r.activity_id==='lanes').time_labels.start,'10:36');
  assert.equal(scheduledVisit(trip,'宽窄巷子','成都',1,{},displayed).time_labels.end,'11:36');
  assert.deepEqual(trip,before);
});
test('a stale or inconsistent display snapshot cannot change a duration or a fixed start',()=>{
  const trip=conversationTrip();trip.activities[0].planned_start=600;
  const rows=readingTimetable(trip,[{activity_id:'park',day:1,start:540,end:660,departure:660},{activity_id:'lanes',day:1,start:700,end:820,departure:820}]);
  assert.equal(rows[0].time_labels.start,'10:00');assert.notEqual(rows[1].start,700);
});
test('meal coverage uses actual preview breaks and selected restaurant rows, including the final dinner slot',()=>{
  const rows=[{day:1,start:540,end:750,departure:810,breaks:[{meal:'lunch'}]},{day:1,start:840,end:1140}];
  assert.deepEqual(missingPreviewMeals({after:rows}),[{day:1,meal:'dinner'}]);
  rows.push({day:1,start:1140,end:1200,meal_period:'dinner'});
  assert.deepEqual(missingPreviewMeals({after:rows}),[]);
});
test('the main model delivers its discussion table and retains the existing unaccepted preview',async()=>{
  const h=harness('先给我一份轻松的讨论草案'),pending={status:'preview',proposal_id:'old',base_version:1,memory_revision:0};
  h.state.pending=pending;
  const text='| 时间 | 安排 |\n| --- | --- |\n| 09:00–10:00 | 人民公园 |\n| 12:00–13:00 | 午餐 |\n| 14:00–15:00 | 宽窄巷子 |\n| 18:00–19:00 | 晚餐 |';
  const result=await runConversation({...h,first:call('create_itinerary_draft',{day:1}),workflow:async()=>({ok:true,answer:'旧专家框架不能替换主模型正文',draft_evidence:{facts:[]},sources:[],blocks:[]}),
    run:{...h.run,model:async role=>role==='conversation_summary_review'?{edits:[]}:call('finish',{message:text,discussion_plan:{day:1,visits:[{place_id:'B001C7X8QA',name:'人民公园',minutes:60},{place_id:'B001C7YCM4',name:'宽窄巷子',minutes:60}],meals:[{meal:'lunch',minutes:60,after_place_id:'B001C7X8QA'},{meal:'dinner',minutes:60,after_place_id:'B001C7YCM4'}]}})}});
  assert.equal(result.answer,text);assert.equal(h.state.discussion_plan.visits.length,2);assert.deepEqual(h.state.pending,pending);
  assert.ok(!result.blocks.some(b=>b.type==='proposal'));
});
test('only explicitly selected map candidates are appended, rather than all lookup results',async()=>{
  const h=harness('推荐一个公园');let round=0;
  const candidates=[{provider_id:'BSCENE01',name:'城市公园'},{provider_id:'BSTATION01',name:'城市公园(地铁站)'}];
  const result=await runConversation({...h,first:call('find_place',{name:'城市公园'}),lookup:async()=>({candidates}),
    run:{...h.run,model:async()=>++round===1?call('show_places',{place_ids:['BSCENE01']}):call('finish',{message:'可考虑城市公园。'})}});
  assert.deepEqual(result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>p.provider_id)),['BSCENE01']);
});
test('a venue-free meal add is normalized to a reservation and reaches preview computation',async()=>{
  const h=harness('午餐留一小时，给预览');let computed;
  const result=await runConversation({...h,first:call('preview_changes',{day:1,changes:[{action:'add',key:'lunch',meal:'lunch',minutes:60,after_activity_id:'park'}]}),
    preview:async draft=>{computed=draft;return {ok:true,answer:'已核算午餐空档',sources:[],blocks:[]};},
    run:{...h.run,model:async role=>role==='meal_edit_scope'?{reserve:['lunch'],select:[]}:call('finish',{})}});
  assert.equal(computed.changes[0].action,'reserve');assert.match(result.answer,/已核算/);
});
test('selected-place nearby food does not call GPS and lets the model recover with a place anchor',async()=>{
  const h=harness('帮我推荐附近的吃的');h.input.scope={type:'place',name:'宽窄巷子',place_id:'B001C7YCM4'};let fields=0,consults=0;
  await runConversation({...h,first:call('search_nearby_location',{kinds:['restaurant']}),fieldTool:()=>{fields++;},
    workflow:async plan=>{consults++;assert.equal(plan.anchor,'宽窄巷子');return {ok:true,answer:'按宽窄巷子查询',blocks:[],sources:[]};},
    run:{...h.run,withSupplementBudget:fn=>fn(),model:async(_role,_context,{history})=>history.some(m=>m.role==='tool'&&m.content.includes('按宽窄'))?call('finish',{}):call('consult_travel',{plan:{intent:'discover',scope:'nearby',anchor:'宽窄巷子',kinds:['restaurant']}})}});
  assert.equal(fields,0);assert.equal(consults,1);
});
test('source disclosure preserves the full supplier table and clearly labels admitted excerpts',()=>{
  const full='| 地点 | 交通 |\n| --- | --- |\n| 车站 | 换乘 |\n\n没有被摘录的结尾';
  const html=renderBlocks({id:'source',content:'建议',sources:[],blocks:[{type:'supplier_advice',provider:'flyai',queried_at:'2026-12-02T00:00:00Z',text:'核对摘录',full_text:full,reviewed_excerpt:true}]});
  assert.match(html,/平台完整返回/);assert.match(html,/本次采用的资料摘录/);assert.match(html,/没有被摘录的结尾/);assert.match(html,/<table/);
});

test('a delegated afternoon preview is repaired within the turn before any unacceptable morning option is delivered',async()=>{
  const h=harness('下午换两个室内去处，你决定，给预览'),before=structuredClone(h.trip);let attempts=0,reviews=0,choices=0;
  const result=await runConversation({...h,first:call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:90}]}),
    preview:async()=>{attempts++;return {ok:true,answer:'当前预览',sources:[],blocks:[{type:'proposal',proposal:{id:'p'+attempts,day:1,operation:'local',
      after:[{id:'park',place:h.trip.activities[0].place,name:'甲展馆',day:1,start:attempts===1?600:840,end:attempts===1?690:930},
        {id:'lanes',place:h.trip.activities[1].place,name:'乙展馆',day:1,start:attempts===1?700:940,end:attempts===1?760:1000}],next:h.trip}}]};},
    run:{...h.run,model:async role=>{
      if(role==='itinerary_choice_review')return ++reviews===1?{issues:[{quote:'下午',reason:'两个室内去处实际排在上午'}]}:{issues:[]};
      if(role==='jchen_conversation')return ++choices===1?call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:90}]}):call('finish',{});
      return {edits:[]};
    }}});
  assert.equal(attempts,2);assert.deepEqual(h.trip,before);
  assert.deepEqual(result.blocks.filter(b=>b.type==='proposal').map(b=>b.proposal.id),['p2']);
});

test('a generated dining question cannot turn a daily budget into a new meal cap',async()=>{
  const h=harness('推荐这里附近吃的');h.trip.budget=600;let lookups=0,turns=0;
  const result=await runConversation({...h,first:call('consult_travel',{plan:{intent:'discover',scope:'nearby',kinds:['restaurant'],anchor:'宽窄巷子'},question:'人均不超过300元的两家餐厅'}),
    workflow:async()=>{lookups++;return {ok:true,answer:'已按真实要求查询',sources:[],blocks:[]};},
    run:{...h.run,withSupplementBudget:fn=>fn(),model:async()=>++turns===1?call('consult_travel',{plan:{intent:'discover',scope:'nearby',kinds:['restaurant'],anchor:'宽窄巷子'},question:'宽窄巷子附近适合坐下来吃饭的餐厅'}):call('finish',{message:'已按你实际所问的地点查询。'})}});
  assert.equal(lookups,1);assert.match(result.answer,/实际所问/);
  assert.ok(h.run.trace.some(t=>t.tool==='consult_travel'&&t.status==='error'));
});
test('a composed answer owns its prose and only selected specialist cards remain visible',async()=>{
  const h=harness('推荐附近两家川菜馆');let turn=0;
  const result=await runConversation({...h,first:call('consult_travel',{plan:{intent:'discover',scope:'nearby',kinds:['restaurant'],anchor:'宽窄巷子'}}),
    workflow:async()=>({ok:true,answer:'专家长答不应和最终回答重复展示。',sources:[{id:'record-food'}],blocks:[{type:'places',places:[{provider_id:'BSHOP01',name:'甲店'},{provider_id:'BSHOP02',name:'乙店'},{provider_id:'BSHOP03',name:'未精选店'}]}]}),
    run:{...h.run,withSupplementBudget:fn=>fn(),model:async role=>role==='conversation_summary_review'?{edits:[]}:++turn===1?call('show_places',{place_ids:['BSHOP01','BSHOP02']}):call('finish',{message:'选甲店和乙店。[record-food]'})}});
  assert.equal(result.answer,'选甲店和乙店。[record-food]');
  assert.deepEqual(result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>p.provider_id)),['BSHOP01','BSHOP02']);
});

test('the delivered formal timetable contains every computed meal even when the model omitted it',()=>{
  const table=previewTimetable({after:[{day:1,name:'熊猫基地',start:540,end:735,duration:195,breaks:[{meal:'lunch',start:750,end:810,minutes:60}]},
    {day:1,name:'太古里',start:1020,end:1110,duration:90,breaks:[{meal:'dinner',start:1110,end:1170,minutes:60}]}]});
  assert.match(table,/12:30–13:30 \| 午餐空档 \| 60/);assert.match(table,/18:30–19:30 \| 晚餐空档 \| 60/);
});

test('multiple draft research tools still require and retain the main discussion outline without internal prose',async()=>{
  const h=harness('给我讨论草案，也看看吃什么'),text='| 时间 | 安排 |\n| --- | --- |\n| 09:00–10:00 | 人民公园 |\n| 12:00–13:00 | 午餐 |\n| 14:00–15:00 | 宽窄巷子 |\n| 18:00–19:00 | 晚餐 |';let turn=0;
  const result=await runConversation({...h,first:call('create_itinerary_draft',{day:1}),workflow:async plan=>plan.intent==='draft'?{ok:true,answer:'请主模型综合',draft_evidence:{facts:[]},blocks:[],sources:[]}:{ok:true,answer:'餐饮资料',needs_itinerary:true,blocks:[],sources:[]},
    run:{...h.run,withSupplementBudget:fn=>fn(),model:async role=>{
      if(role==='conversation_summary_review')return {edits:[]};
      return ++turn===1?call('consult_travel',{plan:{intent:'discover',kinds:['restaurant'],scope:'nearby',anchor:'人民公园'}}):call('finish',{message:text,discussion_plan:{day:1,
        visits:[{place_id:'B001C7X8QA',name:'人民公园',minutes:60},{place_id:'B001C7YCM4',name:'宽窄巷子',minutes:60}],
        meals:[{meal:'lunch',minutes:60,after_place_id:'B001C7X8QA'},{meal:'dinner',minutes:60,after_place_id:'B001C7YCM4'}]}});
    }}});
  assert.equal(result.answer,text);assert.equal(result.discussion_draft,true);assert.equal(h.state.discussion_plan.visits.length,2);
});

test('replacement aliases keep the original activity identity for ordering and follow-up anchors',()=>{
  const trip=conversationTrip();
  const draft=mergeLocalDraft(null,{day:1,changes:[{action:'replace',activity_id:'lanes',key:'exhibition',new_place_id:'BINDOOR01'}],order:['park','exhibition','museum']},trip);
  assert.deepEqual(draft.order,['park','lanes','museum']);
  const next=mergeLocalDraft(draft,{day:1,changes:[{action:'update',activity_id:'local-exhibition',minutes:75}],order:['park','BINDOOR01','museum']},trip);
  assert.equal(next.changes.find(c=>c.activity_id==='lanes').minutes,75);
  assert.deepEqual(next.order,['park','lanes','museum']);
});

test('a failed revision keeps the preceding reviewed preview and reports that the new calculation failed',async()=>{
  const h=harness('换个室内场馆，给预览'),pending={status:'preview',proposal_id:'reviewed-before',base_version:h.trip.version,memory_revision:0,operation:'local'};
  h.state.pending=structuredClone(pending);h.state.draft=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:'park',minutes:75}]},h.trip);
  const savedDraft=structuredClone(h.state.draft);
  const result=await runConversation({...h,first:call('preview_changes',{day:1,changes:[{action:'update',activity_id:'park',minutes:85}]}),
    preview:async()=>{throw Error('本轮路线暂不可用');},run:{...h.run,model:async()=>call('finish',{message:'已经改好了'})}});
  assert.deepEqual(h.state.pending,pending);assert.deepEqual(h.state.draft,savedDraft);
  assert.match(result.answer,/还没有可保存的预览.*先前的有效预览仍保留/);assert.ok(!result.blocks.some(b=>b.type==='proposal'));
});

test('an unresolved new place does not revoke a preceding valid preview',async()=>{
  const h=harness('换个室内去处，还没选具体场馆，给预览');
  const pending={status:'preview',proposal_id:'old-valid',base_version:h.trip.version,memory_revision:0,operation:'local'};
  h.state.pending=structuredClone(pending);h.state.draft=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:'park',minutes:75}]},h.trip);
  await runConversation({...h,first:call('preview_changes',{day:1,changes:[{action:'replace',activity_id:'lanes'}]}),
    run:{...h.run,model:async role=>role==='confirm_visit_removals'?{allowed:[]}:call('finish',{})}});
  assert.deepEqual(h.state.pending,pending);
  assert.equal(h.state.draft.changes.length,1);
});

test('same-name draft geography is checked against real detail before the outline can be delivered',async()=>{
  const h=harness('市区喝茶逛老街，先给讨论草案');let chosen=0,reviews=0;
  h.state.entities.push({provider_id:'BSUBURB01',name:'人民公园'});
  const table='| 时间 | 安排 |\n| --- | --- |\n| 09:00–10:00 | 人民公园 |\n| 14:00–15:00 | 宽窄巷子 |';
  await runConversation({...h,first:call('create_itinerary_draft',{day:1}),workflow:async()=>({ok:true,answer:'已查得资料',draft_evidence:{},blocks:[],sources:[]}),
    readPlace:async id=>({provider_id:id,name:id==='B001C7YCM4'?'宽窄巷子':'人民公园',address:id==='BSUBURB01'?'另一县公园街':'市区少城路',location:{longitude:id==='BSUBURB01'?104.55:104.05,latitude:30.66}}),
    run:{...h.run,model:async role=>{
      if(role==='conversation_summary_review')return {edits:[]};
      if(role==='discussion_identity_review'){reviews++;return reviews===1?{issues:[{id:'BSUBURB01',reason:'同名但位于另一县，不能当作市区喝茶的公园'}]}:{issues:[]};}
      return call('finish',{message:table,discussion_plan:{day:1,visits:[{place_id:++chosen===1?'BSUBURB01':'B001C7X8QA',name:'人民公园',minutes:60},{place_id:'B001C7YCM4',name:'宽窄巷子',minutes:60}],meals:[{meal:'lunch',minutes:60,after_place_id:'B001C7X8QA'}].filter(()=>chosen>1)}});
    }}});
  assert.equal(h.state.discussion_plan.visits[0].place_id,'B001C7X8QA');assert.ok(reviews>=1);
});

test('a new discussion built from reused research still updates its outline and actual map cards',async()=>{
  const h=harness('复用资料，重新给一版讨论路线');let turn=0;
  const table='| 时间 | 安排 |\n| --- | --- |\n| 09:00–10:00 | 人民公园 |\n| 10:10–11:10 | 宽窄巷子 |';
  const result=await runConversation({...h,first:call('find_place',{name:'人民公园'}),
    readPlace:async id=>({provider_id:id,name:id==='B001C7X8QA'?'人民公园':'宽窄巷子',address:'市区少城路',location:{longitude:104.05,latitude:30.66}}),
    run:{...h.run,model:async role=>{
      if(role==='discussion_delivery_review')return {day_plan:true};
      if(role==='conversation_summary_review')return {edits:[]};
      return call('finish',{message:table,...(++turn>1&&{discussion_plan:{day:1,visits:[{place_id:'B001C7X8QA',name:'人民公园',minutes:60},{place_id:'B001C7YCM4',name:'宽窄巷子',minutes:60}],meals:[]}})});
    }}});
  assert.equal(result.discussion_draft,true);assert.equal(h.state.discussion_plan.visits.length,2);
  assert.deepEqual(result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>p.provider_id)),['B001C7X8QA','B001C7YCM4']);
});

test('showing a known saved place loads its real detail instead of repeating a lookup loop',async()=>{
  const h=harness('把宽窄巷子的卡片给我');
  const result=await runConversation({...h,first:call('show_places',{place_ids:['B001C7YCM4']}),
    readPlace:async id=>({provider_id:id,name:'宽窄巷子',address:'少城街道'}),run:{...h.run,model:async role=>role==='conversation_summary_review'?{edits:[]}:call('finish',{message:'这是宽窄巷子。'})}});
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].address,'少城街道');
  assert.deepEqual(h.state.candidate_order,['B001C7YCM4']);
});

test('a direct answer that reuses selected map cards still receives fact review and resolvable sources',async()=>{
  const h=harness('不吃内脏，按原顺序推荐两家');let reviewed=0;
  const result=await runConversation({...h,first:call('show_places',{place_ids:['B001C7X8QA']}),
    readPlace:async id=>({provider_id:id,name:'已知门店',address:'已核对的地址',tags:['鳝丝'],average_spend:82}),
    run:{...h.run,model:async role=>role==='conversation_summary_review'?(reviewed++,{edits:[{line:1,text:'参考人均82元，点单时说明不吃内脏；菜品做法再向店员确认。[poi-B001C7X8QA]'}]}):call('finish',{message:'你不吃内脏，所以不要鳝鱼。[poi-B001C7X8QA]'})}});
  assert.equal(reviewed,1);assert.doesNotMatch(result.answer,/不要鳝鱼/);
  assert.equal(result.sources[0].id,'poi-B001C7X8QA');assert.match(result.sources[0].url,/amap/);
});

test('a dietary category cannot silently expand into an unrelated food blacklist',async()=>{
  const h=harness('不吃内脏，推荐这里的川菜');
  h.input.memory.items=[{key:'exclude_food',value:['内脏'],original:'不吃内脏',active:true}];
  const result=await runConversation({...h,first:call('show_places',{place_ids:['B001C7X8QA']}),readPlace:async id=>({provider_id:id,name:'门店',address:'市区'}),
    run:{...h.run,model:async role=>role==='dietary_claim_review'?{unsupported:[{line:1,claim:'不要鳝鱼'},{line:3,claim:'不要兔肉'}]}:role==='conversation_summary_review'?{edits:[]}:call('finish',{message:'需要跳过：不要鳝鱼。\n\n不要兔肉。'})}});
  assert.match(result.answer,/不吃内脏/);assert.doesNotMatch(result.answer,/鳝鱼|兔肉/);assert.match(result.answer,/店员确认/);
  assert.equal(result.answer.match(/点单时向店员说明/g).length,1);
});

test('a first direct prose reply cannot bypass dietary review or publish unresolved source tokens',async()=>{
  const h=harness('重述推荐，不吃内脏');h.input.memory.items=[{key:'exclude_food',value:['内脏'],original:'不吃内脏',active:true}];
  const result=await runConversation({...h,first:{message:{role:'assistant',content:'不要鳝鱼。[poi-BGUESSED01]'}},
    run:{...h.run,model:async role=>role==='dietary_claim_review'?{unsupported:[{line:1,claim:'不要鳝鱼'}]}:{edits:[]}}});
  assert.doesNotMatch(result.answer,/鳝鱼|BGUESSED01/);assert.match(result.answer,/不吃内脏/);
});

test('a researched place remains known for the whole turn after more than thirty later candidates',async()=>{
  const h=harness('湖边加老街，给讨论草案');let turns=0;
  const result=await runConversation({...h,first:call('create_itinerary_draft',{day:1}),workflow:async()=>({ok:true,answer:'资料已取得',draft_evidence:{},blocks:[],sources:[]}),
    lookup:async name=>({candidates:Array.from({length:10},(_,i)=>({provider_id:'B'+String(Number(name.slice(1))*10+i).padStart(9,'0'),name:'景点'+name+'-'+i,address:'已查地址'}))}),
    run:{...h.run,model:async role=>{
      if(role==='conversation_summary_review')return {edits:[]};
      if(++turns===1)return {message:{role:'assistant',tool_calls:[0,1,2,3].map(i=>call('find_place',{name:'q'+i}).message.tool_calls[0])}};
      return call('finish',{message:'| 时间 | 安排 |\n| --- | --- |\n| 09:00–09:30 | 景点q0-0 |',discussion_plan:{day:1,visits:[{place_id:'B000000000',name:'景点q0-0',minutes:30}],meals:[]}});
    }}});
  assert.equal(result.discussion_draft,true);assert.equal(h.state.discussion_plan.visits[0].place_id,'B000000000');
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].provider_id,'B000000000');
});

test('an incomplete new draft cannot fall back to displaying unrelated selected hotel or dining cards',async()=>{
  const h=harness('先讨论整天');h.run.usage.model_calls=1;
  h.state.discussion_plan={day:1,visits:[{place_id:'B001C7X8QA',name:'旧草案公园',minutes:60}],meals:[]};
  const first={message:{role:'assistant',tool_calls:[call('create_itinerary_draft',{day:1}),call('show_places',{place_ids:['B001C7YCM4']})].flatMap(c=>c.message.tool_calls)}};
  const result=await runConversation({...h,first,readPlace:async id=>({provider_id:id,name:'餐宿备选'}),
    workflow:async()=>({ok:true,answer:'取得资料',draft_evidence:{},sources:[],blocks:[]}),run:{...h.run,limits:{models:1,tokens:140000}}});
  assert.match(result.answer,/尚未完成完整时间安排/);assert.ok(!result.blocks.some(b=>b.type==='places'));
});

test('a server-owned day discussion requests itinerary research even when meals and an unknown hotel are mentioned',()=>{
  const route=planSupplierRoute({intent:'discover',deliverable:'itinerary_draft',kinds:['visit'],question:'酒店和餐馆没定，湖边加老街的一天，含两餐的讨论草案'}, {configuredProviders:['flyai','meituan']});
  assert.equal(route.domain,'attraction');assert.deepEqual(route.initial_providers,['flyai']);
});

test('a nested lookup cannot replace the conversation deadline with a legacy fifty-five-second timer',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
  const run=createRuntime({});run.conversationCapacity();run.classify('place');t.mock.timers.tick(55001);
  assert.equal(run.signal.aborted,false);run.dispose();
  const legacy=createRuntime({});legacy.classify('place');t.mock.timers.tick(55001);assert.equal(legacy.signal.aborted,true);legacy.dispose();
});

test('a busy meal provider is not re-queried at another anchor while a complete day draft is still owed',async()=>{
  const h=harness('湖边和老街，完整讨论草案'),text='| 时间 | 安排 |\n| --- | --- |\n| 09:00–10:00 | 人民公园 |';let turn=0,mealQueries=0;
  const result=await runConversation({...h,first:call('create_itinerary_draft',{day:1}),workflow:async plan=>{
    if(plan.intent==='draft')return {ok:true,answer:'取得资料',draft_evidence:{},sources:[],blocks:[]};
    mealQueries++;return {ok:true,answer:'来源繁忙',sources:[],blocks:[{type:'venue_source',provider:'meituan',status:'unavailable',reason:'upstream_busy'}]};
  },run:{...h.run,withSupplementBudget:fn=>fn(),model:async role=>{
    if(role==='conversation_summary_review')return {edits:[]};
    if(++turn<=2)return call('consult_travel',{plan:{intent:'discover',kinds:['restaurant'],scope:'nearby',anchor:turn===1?'湖边':'老街'}});
    return call('finish',{message:text,discussion_plan:{day:1,visits:[{place_id:'B001C7X8QA',name:'人民公园',minutes:60}],meals:[]}});
  }}});
  assert.equal(mealQueries,1);assert.match(result.answer,/09:00/);assert.equal(result.discussion_draft,true);
});
