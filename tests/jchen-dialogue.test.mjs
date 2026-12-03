import test from 'node:test';
import assert from 'node:assert/strict';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {runConversation,initialConversation} from '../lib/conversation-tools.mjs';
import {skills} from '../lib/agent-skills.mjs';
import {conversationTrip} from './fixtures/conversation-trip.mjs';
import {resolveMapName,placeNameQueries} from '../lib/place-name-resolution.mjs';
const call=(name,args)=>({role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]});
const memory=()=>({revision:0,items:[],summary:[],history:[]});
const env={DEEPSEEK_API_KEY:'fixture-only',AMAP_WEB_SERVICE_KEY:'fixture-only'};
function inputFor(question){
  const trip=conversationTrip();trip.days=trip.days.slice(0,1);trip.activities=[];trip.place_refs={};
  return {trip,day:1,scope:{type:'day',day:1},question,memory:memory(),conversation_protocol:1};
}
test('current UI protocol starts with the jchen model and can ask a grounded question without a classifier or map call',async()=>{
  const input=inputFor('帮我规划一天的行程'),roles=[];
  const result=await answerTravelQuestion(input,env,{modelFetch:async(_url,{body})=>{
    const data=JSON.parse(body),role=Object.keys(skills).find(k=>skills[k]===data.messages[0].content);roles.push(role);
    assert.equal(role,'jchen_conversation');assert.ok(data.tools.some(t=>t.function.name==='ask_preferences'));
    return Response.json({choices:[{finish_reason:'tool_calls',message:call('ask_preferences',{question:'成都这天更想看历史建筑还是自然风光？想轻松逛还是多走几站？',topics:['interest','pace'],choices:['历史与街区，轻松逛','自然风光，多看几站']})}]});
  },providerFetch:()=>{throw Error('No map request before preferences');}});
  assert.deepEqual(roles,['jchen_conversation']);assert.match(result.answer,/成都/);assert.doesNotMatch(result.answer,/两个已有日期/);
  assert.equal(result.observability.route,'conversation:jchen');assert.equal(input.trip.version,1);
});
test('the same model reads complete preferences and answers carried across turns without mandatory tool calls',async()=>{
  const input=inputFor('按刚才说的安排，先给建议');
  input.memory.items=[{active:true,key:'interest',value:['历史文化','建筑'],scope:{type:'trip',trip_id:input.trip.id},text:'这趟看历史建筑'}];
  input.memory.history=[{role:'user',content:'我喜欢建筑，带父母，少走路'},{role:'assistant',content:'那以历史建筑和轻松节奏为主。'}];
  const roles=[];
  const result=await answerTravelQuestion(input,env,{modelFetch:async(_url,{body})=>{
    const data=JSON.parse(body),context=JSON.parse(data.messages[1].content);
    roles.push(Object.keys(skills).find(k=>skills[k]===data.messages[0].content));
    assert.deepEqual(context.saved_preferences[0].value,['历史文化','建筑']);
    assert.ok(context.history.some(m=>m.content.includes('带父母')));
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'按你带父母、喜欢建筑和少走路的要求，我先比较紧凑片区，等查清地点再给具体建议。'}}]});
  }});
  assert.deepEqual(roles,['jchen_conversation']);assert.match(result.answer,/带父母/);
});
test('an explicit no-edit instruction blocks a wrong model tool even without an intent interpreter',async()=>{
  const input={...inputFor('假设下雨有什么室内选择？先不要改行程。'),trip:conversationTrip()};
  const state=initialConversation(input);let count=0;
  const result=await runConversation({input,state,context:{dialogue_policy:'jchen',trip:input.trip,memory:input.memory},
    first:{message:call('preview_changes',{day:1,changes:[],deliver:true})},preview:()=>{count++;throw Error('Forbidden');},
    run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},
      model:async role=>{assert.equal(role,'jchen_conversation');return {message:call('finish',{message:'先比较室内选择，当前行程和草案保持。'})};}}});
  assert.equal(count,0);assert.match(result.answer,/保持/);
});
test('departure changes are grounded when the main model directly calls the adapted preview tool',async()=>{
  const trip=conversationTrip(),input={...inputFor('第一天十点出发，其他保持。'),trip},state=initialConversation(input);let patch;
  const result=await runConversation({input,state,context:{dialogue_policy:'jchen',trip,memory:input.memory},
    first:{message:call('preview_changes',{day:1,changes:[],day_starts:[{day:1,start:600}],departure:{days:[1],quote:'第一天十点出发',minutes:600},deliver:true})},
    preview:async draft=>{patch=draft;return {ok:true,answer:'这是十点出发的预览，等待接受。',sources:[],blocks:[{type:'proposal',proposal:{id:'p-1',day:1,operation:'local',after:[]}}]};},
    run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},model:async role=>role==='jchen_conversation'?{message:call('finish',{})}:{reserve:[],select:[]}}});
  assert.equal(patch.day_starts[0].start,600);assert.match(result.answer,/等待接受/);assert.equal(trip.version,1);
});
test('failed full names recover a scenic name variant without accepting an arbitrary unique result',async()=>{
  const queries=[],p={provider_id:'BSCENE01',name:'宽窄巷子景区',city:'成都市',city_match:true};
  const result=await resolveMapName('宽窄巷子',{city:'成都',search:async query=>{queries.push(query);return {ok:true,candidates:[p]};}});
  assert.equal(result.place.provider_id,p.provider_id);
  const wrong=await resolveMapName('宽窄巷子',{city:'成都',search:async()=>({ok:true,candidates:[{...p,name:'宽窄巷子停车场'}]})});
  assert.equal(wrong.place,null);assert.equal(wrong.candidates.length,1);
  const recovered=await resolveMapName('青禾小馆（湖滨店）',{city:'杭州',search:async query=>({ok:true,candidates:query==='青禾小馆'?[
    {provider_id:'BSHOP01',name:'青禾小馆(湖滨店)',city:'杭州'}]:[]})});
  assert.equal(recovered.place.provider_id,'BSHOP01');assert.ok(recovered.queries.length>=2);
});
test('bounded name queries preserve branch qualifiers and never bind another city or merely similar outlet',async()=>{
  assert.ok(placeNameQueries('宽席·我家小院（熊猫基地店）',{city:'成都',brand:'宽席'}).length<=4);
  const p={provider_id:'BSHOP01',name:'青禾小馆(湖滨店)',city:'杭州'};
  const result=await resolveMapName('青禾小馆(湖滨店)',{city:'成都',search:async()=>({ok:true,candidates:[p]})});assert.equal(result.place,null);
  const branches=await resolveMapName('青禾小馆',{city:'杭州',search:async()=>({ok:true,candidates:[p,{...p,provider_id:'BSHOP02',name:'青禾小馆(西湖店)'}]})});
  assert.equal(branches.place,null);assert.equal(branches.candidates.length,2);
});

test('a discussion draft has its own tool, meaningful follow-ups, cards and no signed preview or state mutation',async()=>{
  const input={...inputFor('喜欢历史和建筑，不赶时间，先来一份一天草案。'),trip:conversationTrip()},before=structuredClone(input.trip),state=initialConversation(input);
  state.pending={status:'preview',proposal_id:'existing-preview',base_version:1,memory_revision:0,operation:'local'};
  const pending=structuredClone(state.pending),trace=[];
  const result=await runConversation({input,state,context:{dialogue_policy:'jchen',trip:input.trip,memory:input.memory},
    first:{message:call('create_itinerary_draft',{day:1})},
    workflow:async(plan,args)=>{
      trace.push({plan,args});assert.equal(plan.intent,'draft');assert.equal(args.deliver,false);
      return {ok:true,answer:'上午看历史建筑，中午留一小时用餐，下午逛特色街区。这是草案，暂按九点开始，酒店接驳尚未核算。',sources:[],
        blocks:[{type:'places',places:[{provider_id:'BDRAFT01',name:'已核对的历史街区'}]}]};
    },
    run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0,input_tokens:0,output_tokens:0},limits:{models:24,tokens:140000},model:async(_role,_ctx,{history})=>{
      assert.equal(JSON.parse(history.at(-1).content).draft_only,true);
      return {message:call('finish',{follow_up:['你会从哪家酒店出发？知道起点后可以核对第一段接驳。']})};
    }}});
  assert.equal(trace.length,1);assert.equal(result.discussion_draft,true);assert.ok(result.blocks.some(b=>b.type==='itinerary_draft'));
  assert.ok(!result.blocks.some(b=>b.type==='proposal'));assert.deepEqual(state.pending,pending);assert.deepEqual(input.trip,before);
  assert.match(result.answer,/酒店.*第一段接驳/);
  const {renderBlocks}=await import('../public/demo/assistant-blocks.js');
  const html=renderBlocks({id:'draft-answer',content:result.answer,blocks:result.blocks,sources:[]});
  assert.match(html,/行程草案/);assert.match(html,/尚未排入行程/);assert.ok(!html.includes('data-accept-proposal'));
});

test('multiline supplier headings retain attraction names for map binding, including museums and science centres',async()=>{
  const {buildResearchEvidence}=await import('../lib/research-evidence.mjs');
  const e=buildResearchEvidence({question:'给历史文化一日游草案',city:'成都',intent:'discover',scope:'city',kinds:['visit'],topics:['itinerary'],
    supplier_results:[{provider:'flyai',tool:'consult',ok:true,status:'ok',content:{text:'**人民公园**\n适合散步与休息。\n\n**成都博物馆**\n可了解成都历史。\n\n**四川科技馆**\n可参观科普展览。'},sources:[]}]});
  assert.ok(e.text_candidates.some(p=>p.name==='人民公园'));assert.ok(e.text_candidates.some(p=>p.name==='成都博物馆'));
  assert.ok(e.text_candidates.some(p=>p.name==='四川科技馆'));
});

test('current-position recommendations read coarse area and saved meal budget, then named map lookup with radius discovery',async()=>{
  const {createTripFieldTools}=await import('../lib/trip-field-tools.mjs');
  const {fieldPosition,mapFixture}=await import('./fixtures/trip-field-tools.mjs');
  const trip=conversationTrip(),input={trip,day:1,scope:{type:'day',day:1},question:'推荐我附近的餐馆',location_context:fieldPosition(),memory:memory()};
  input.memory.items=[{active:true,key:'dining_budget',value:80,amount_scope:'per_person',scope:{type:'trip',trip_id:trip.id}}];
  const order=[],queries=[],baseMap=mapFixture(),run={signal:new AbortController().signal,trace:[],usage:{supplier_calls:0},
    setRoute(){},publish(){},report(){},providerAttempt(){},tool:(_n,_a,work)=>work(),
    model:async(role,context)=>{assert.equal(role,'supplier_venues');return {keep:context.lines.map(([id])=>id),venues:[{name:'成都家常菜馆'}]};}};
  const tool=createTripFieldTools(input,{AMAP_WEB_SERVICE_KEY:'fixture',MEITUAN_DEVELOPER_TOKEN:'fixture',MEITUAN_ENABLED:'1'},run,{
    supplierQuery:async req=>{
      order.push('recommendation');assert.equal(req.preferences.budget,80);assert.ok(req.entity.name.includes('青羊区'));
      assert.ok(!JSON.stringify(req).includes(String(input.location_context.longitude)));
      return {provider:'meituan',tool:'consult',ok:true,status:'ok',content:{text:'成都家常菜馆\n适合本地家常菜，参考人均67元。'},sources:[],metrics:{requests:1}};
    },
    providerFetch:async(url,opts)=>{
      const path=new URL(url).pathname;queries.push(path);
      if(path.endsWith('/regeo'))return Response.json({status:'1',regeocode:{addressComponent:{city:'成都市',citycode:'028',district:'青羊区',township:'少城街道',streetNumber:{street:'长顺街',number:'999号'}}}});
      if(path.includes('/place/'))order.push('map_lookup');
      return baseMap(url,opts);
    }});
  const result=await tool('search_nearby_location',{kinds:['restaurant'],max_walk_minutes:15});
  assert.deepEqual(order.slice(0,2),['recommendation','map_lookup']);
  // 地图优先流程会先做半径发现检索（/around），再按店名定位。
  assert.ok(queries.some(path=>path.endsWith('/around')));
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].name,'成都家常菜馆');
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].walking_minutes,7);
});
