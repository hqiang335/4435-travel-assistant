import test from 'node:test';
import assert from 'node:assert/strict';
import {openEvidenceSession,evidenceConditions,evidenceFreshness} from '../lib/assistant-evidence-cache.mjs';
import {selectedQuestionPlan,contextualReply,presentationRequest} from '../lib/assistant-fast-path.mjs';
import {readModelResponse,partialAnswer} from '../lib/model-stream.mjs';
import {parseModelJSON} from '../lib/model-json.mjs';
import {safeAnswerPrefix,reviewEvidenceAnswer,applyEvidenceReview} from '../lib/answer-evidence-review.mjs';
import {handleTravelAssistantRequest,answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';
import {safeMarkdown} from '../public/demo/assistant-blocks.js';
import {readAssistantStream} from '../public/demo/assistant-stream.js';
import {buildResearchEvidence,prepareWriterContext,expiredEvent,focusStatement} from '../lib/research-evidence.mjs';

const inputFor=question=>({question,trip:createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21'}),day:1,scope:{type:'place',place_id:'BMUSEUM01',name:'测试博物馆'},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[],exclude_ids:[]});
const env={DEEPSEEK_API_KEY:'unit-key',AMAP_WEB_SERVICE_KEY:'map-key'};
const model=value=>Response.json({choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}]});
const fakePlace={id:'BMUSEUM01',name:'测试博物馆',cityname:'成都市',address:'成都示例街',location:'104.01,30.01',type:'科教文化服务;博物馆',typecode:'140100',business:{tel:'028-12345678'}};
const encoder=new TextEncoder();
function streamed(text,type='text/event-stream',size=7){const bytes=encoder.encode(text);return new Response(new ReadableStream({start(controller){for(let i=0;i<bytes.length;i+=size)controller.enqueue(bytes.slice(i,i+size));controller.close();}}),{headers:{'content-type':type}});}

test('conversation evidence is isolated by random capability, trip and conversation; copies cannot poison cache',()=>{
 const one=openEvidenceSession({tripId:'trip-a',conversationId:'chat-a'});one.set('evidence','place',{raw:'original'});
 const same=openEvidenceSession({token:one.token,tripId:'trip-a',conversationId:'chat-a'});
 const value=same.get('evidence','place');value.raw='tampered';assert.equal(same.get('evidence','place').raw,'original');
 for(const binding of [{tripId:'trip-b',conversationId:'chat-a'},{tripId:'trip-a',conversationId:'chat-b'}]){
  const other=openEvidenceSession({token:one.token,...binding});assert.notEqual(other.token,one.token);assert.equal(other.get('evidence','place'),null);
 }
 const invented=openEvidenceSession({token:crypto.randomUUID(),tripId:'trip-a',conversationId:'chat-a'});assert.equal(invented.get('evidence','place'),null);
});

test('evidence condition changes and realtime availability force fresh retrieval; reads do not renew evidence age',()=>{
 const task={city:'成都',place:{provider_id:'B1'},visit_date:'2026-11-21',party_size:2,budget:100,scope:'place',intent:'place',preferences:{diet:'不吃内脏'}};
 for(const change of [{city:'南京'},{place:{provider_id:'B2'}},{visit_date:'2026-11-22'},{party_size:3},{budget:150},{preferences:{diet:'过敏'}}])assert.notEqual(evidenceConditions(task),evidenceConditions({...task,...change}));
 assert.equal(evidenceFreshness({question:'今天还有余票吗'}),0);assert.equal(evidenceFreshness({question:'门票多少钱'}),120000);
 assert.equal(evidenceFreshness({question:'2026年11月21日的门票多少钱'}),0);assert.equal(evidenceFreshness({question:'重新查一下票价'}),0);
 let time=0;const cache=openEvidenceSession({tripId:'expiry',conversationId:'a'},{now:()=>time});cache.set('evidence','a',{text:'raw'});
 time=110000;assert.ok(cache.get('evidence','a',120000));cache.set('evidence','a',{text:'raw'},{preserveAge:true});
 time=120000;assert.equal(cache.get('evidence','a',120000),null);assert.equal(cache.get('evidence','a',0),null);
 const oversized='字'.repeat(210000);cache.set('evidence','oversized',{text:oversized});assert.equal(cache.get('evidence','oversized'),null);
});

test('only simple bound-place questions bypass coordination; compound constraints keep original planner',()=>{
 for(const question of ['门票多少钱','大概逛多久？','有讲解或导览吗？','电话是多少'])assert.ok(selectedQuestionPlan(inputFor(question)),question);
 for(const question of ['介绍一下','长隆有什么玩的','有几个园区','门票多少钱，帮我删掉下午的行程','两个人不吃辣怎么安排','南京博物馆几点开门','有讲解和接送还要酒店吗'])assert.equal(selectedQuestionPlan(inputFor(question)),null,question);
 assert.equal(selectedQuestionPlan({...inputFor('门票多少钱'),scope:{type:'trip'}}),null);
 assert.equal(contextualReply({...inputFor('刚才说的第二家店叫什么？'),recent_places:[{name:'甲'},{name:'乙'}]}).answer,'刚才第二家是 **乙**。');
 assert.equal(presentationRequest('把上面的回答整理成表格'),'format');assert.equal(presentationRequest('把上面的回答整理成表格，再查明天的票价'),null);
});

test('greeting performs no model or provider requests even without API credentials',async()=>{
 const result=await answerTravelQuestion(inputFor('你好'),{}, {modelFetch:()=>{throw Error('unexpected model');},providerFetch:()=>{throw Error('unexpected provider');}});
 assert.equal(result.observability.route,'fast:greeting');assert.equal(result.observability.usage.model_calls,0);assert.equal(result.observability.usage.provider_calls,0);
});

test('known contact field skips all model calls and reuses its conversation map lookup',async()=>{
 const input=inputFor('电话是多少'),cache=openEvidenceSession({tripId:input.trip.id,conversationId:'phone'});let maps=0;
 const options={evidenceSession:cache,providerFetch:async()=>{maps++;return Response.json({status:'1',pois:[fakePlace]});},modelFetch:()=>{throw Error('unexpected model');}};
 const first=await answerTravelQuestion(input,env,options),second=await answerTravelQuestion(input,env,options);
 assert.match(first.answer,/028-12345678/);assert.equal(maps,1);assert.equal(first.observability.usage.model_calls,0);assert.equal(second.observability.evidence_cache.hits,1);
});

test('presentation transform uses server-owned answer and one model without new external retrieval',async()=>{
 const input=inputFor('把上面的回答整理成表格'),cache=openEvidenceSession({tripId:input.trip.id,conversationId:'format'});
 // Produce the prior trusted answer through the real field route.
 await answerTravelQuestion({...input,question:'电话是多少'},env,{evidenceSession:cache,providerFetch:async()=>Response.json({status:'1',pois:[fakePlace]})});
 const output=await answerTravelQuestion(input,env,{evidenceSession:cache,modelFetch:async()=>model({answer:'| 项目 | 信息 |\n| --- | --- |\n| 电话 | 028-12345678。[amap-place] |'}),providerFetch:()=>{throw Error('retrieved');}});
 assert.equal(output.observability.route,'fast:format');assert.equal(output.observability.usage.model_calls,1);assert.equal(output.observability.usage.provider_calls,0);
 await assert.rejects(answerTravelQuestion(input,env,{evidenceSession:cache,modelFetch:async()=>model({answer:'电话028-99999999。'})}),{code:'PRESENTATION_VALIDATION'});
});

test('related questions reuse raw supplier evidence but changed travel date invalidates the cache',async()=>{
 const input=inputFor('大概逛多久？'),cache=openEvidenceSession({tripId:input.trip.id,conversationId:'raw'});let suppliers=0;
 const options={evidenceSession:cache,supplierProviders:['flyai'],supplierQuery:async()=>{suppliers++;return {ok:true,status:'ok',provider:'flyai',tool:'consult',request_id:'duration-'+suppliers,queried_at:new Date().toISOString(),content:{text:'测试博物馆游览时长建议2小时。馆内有历史建筑和展厅，适合参观。'},sources:[],items:[],metrics:{requests:1}};},allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:[fakePlace]}),modelFetch:async(_url,request)=>{const prompt=JSON.parse(JSON.parse(request.body).messages[1].content);return model({answer:'可以参考两小时的游览节奏。['+prompt.sources[0].id+']'});}};
 const configured={...env,FLYAI_BRIDGE_URL:'https://bridge.example',FLYAI_BRIDGE_TOKEN:'unit'};
 const first=await answerTravelQuestion(input,configured,options),second=await answerTravelQuestion({...input,question:'参观多久？'},configured,options);
 assert.equal(suppliers,1);assert.equal(first.observability.usage.supplier_calls,1);assert.equal(second.observability.usage.supplier_calls,0);assert.equal(second.observability.usage.model_calls,1);
 assert.ok(second.supplier_results[0].cache.hit);assert.equal(second.blocks.find(b=>b.type==='supplier_advice').text,first.blocks.find(b=>b.type==='supplier_advice').text);
 const changed=structuredClone(input);changed.trip.days[0].date='2026-11-22';await answerTravelQuestion(changed,configured,options);assert.equal(suppliers,2);
});

test('review retry reuses retained official research and complete draft without reissuing writer or retrieval calls',async()=>{
 const input=inputFor('门票多少钱'),cache=openEvidenceSession({tripId:input.trip.id,conversationId:'resume'});let models=0,suppliers=0,reviews=0,webCalls=0;
 const options={evidenceSession:cache,supplierProviders:['flyai'],supplierQuery:async()=>{suppliers++;throw Error('ticket research must not query suppliers');},webFetch:async()=>{webCalls++;return Response.json({results:[{url:'https://museum.example/guide',title:'测试博物馆门票',content:'测试博物馆常设展免费，特展票价需要查官方售票渠道。'}]});},providerFetch:async()=>Response.json({status:'1',pois:[fakePlace]}),
  modelFetch:async(_url,request)=>{models++;const prompt=JSON.parse(JSON.parse(request.body).messages[1].content);return model({answer:'常设展免费，特展票价尚未确认。['+prompt.sources[0].id+']'});},
  answerReviewer:async answer=>{if(++reviews===1)throw Object.assign(Error('temporary review timeout'),{code:'WRITER_REVIEW_FAILED'});return {answer,trace:{model_calls:1}};}};
 const configured={...env,FLYAI_BRIDGE_URL:'https://bridge.example',FLYAI_BRIDGE_TOKEN:'unit'};
 await assert.rejects(answerTravelQuestion(input,configured,options),{code:'WRITER_REVIEW_FAILED'});
 const recovered=await answerTravelQuestion(input,configured,options);assert.equal(models,1);assert.equal(suppliers,0);assert.equal(webCalls,2);assert.equal(reviews,2);assert.equal(recovered.writer_trace.draft_cache_hit,true);
});

test('context pruning removes expired exhibition clutter while retaining user constraints and original evidence',()=>{
 assert.equal(expiredEvent('特展展期2026年4月30日至6月23日，票价50元。','2026-11-21'),true);
 assert.equal(expiredEvent('特展展期2026年11月1日至12月23日。','2026-11-21'),false);
 const task={question:'门票多少钱',visit_date:'2026-11-21',city:'成都',entity:{name:'测试博物馆'},topics:['ticket'],history:[{role:'user',content:'我们两人，不吃内脏，人均预算150元'},{role:'assistant',content:'过时的长篇酒店回答'}],articles:[{id:'web-old',url:'https://example.com',label:'旧展讯',passage:'测试博物馆特展展期2026年4月30日至6月23日，票价50元。'}]};
 const evidence=buildResearchEvidence(task),context=prepareWriterContext(task,evidence);
 assert.ok(context.material_selection.expired>0);assert.ok(context.history.some(m=>m.content.includes('预算150元')));assert.ok(!JSON.stringify(context).includes('过时的长篇酒店回答'));assert.ok(evidence.materials.some(m=>m.value.includes('50元')));
});

test('narrow follow-ups retain decision conditions without importing opening schedules or booking arithmetic',()=>{
 const duration='建议玩5–8小时，营业时间10:00–18:00；只玩重点项目可压缩到4–5小时，但排队长时难以玩全。';
 const focused=focusStatement(duration,['duration']);assert.match(focused,/5–8小时/);assert.match(focused,/排队长时难以玩全/);assert.doesNotMatch(focused,/10:00/);
 assert.equal(focusStatement('营业时间10:00–18:00，所以有效游玩时间8小时',['duration']),'');
 const price=focusStatement('门票价格：每日限流20000人，免费参观，需提前线上实名预约；预约周期14天，晚19:00开放第14天门票。',['ticket']);
 assert.match(price,/免费参观/);assert.match(price,/需提前线上实名预约/);assert.doesNotMatch(price,/20000|14天|19:00/);
 assert.equal(focusStatement(duration,['duration','opening']),duration);
 assert.equal(focusStatement('如果不看演出，4–6小时；带小朋友建议预留全天。',['duration']),'如果不看演出，4–6小时；带小朋友建议预留全天。');
});

test('SSE handles split UTF8 and usage-only final chunk and rejects incomplete finish',async()=>{
 const source='data: '+JSON.stringify({model:'unit',choices:[{delta:{content:'成都🙂'}}]})+'\r\n\r\n'+'data: '+JSON.stringify({choices:[{delta:{content:'好'},finish_reason:'stop'}]})+'\n\n'+'data: '+JSON.stringify({choices:[],usage:{prompt_tokens:7,completion_tokens:3}})+'\n\ndata: [DONE]\n\n';
 const deltas=[],result=await readModelResponse(streamed(source),{onDelta:delta=>deltas.push(delta)});
 assert.equal(result.choices[0].message.content,'成都🙂好');assert.deepEqual(deltas,['成都🙂','好']);assert.equal(result.usage.prompt_tokens,7);
 await assert.rejects(readModelResponse(streamed(source.replace('data: [DONE]',''))),{code:'WRITER_STREAM_INTERRUPTED'});
});

test('partial structured answer never reveals unrelated fields, broken escapes or JSON scaffolding',()=>{
 assert.equal(partialAnswer('{"selected":[{"answer":"wrong"}],"answer":"成都\\n\\n好\\u4e'),'成都\n\n好');
 assert.equal(partialAnswer('{"answer":"成都\\u4e2d'),'成都中');
 assert.equal(partialAnswer('{"tip":"\\"answer\\":\\"wrong\\""}'),'');
 assert.equal(partialAnswer('{"answer":"路线\\"甲\\"'),'路线"甲"');
});

test('literal newlines observed in a real JSON-mode completion are escaped without changing content or retrying',()=>{
 const raw='{"answer":"结论。\n\n### 选择\n- 第一个\n- 第二个","selected":[],"needs_research":[]}';
 const parsed=parseModelJSON(raw);assert.equal(parsed.syntax_repaired,true);assert.equal(parsed.value.answer,'结论。\n\n### 选择\n- 第一个\n- 第二个');
 assert.equal(parseModelJSON(JSON.stringify(parsed.value)).syntax_repaired,false);
 assert.throws(()=>parseModelJSON('{"answer":"断开\n没有结束'));
 assert.throws(()=>parseModelJSON('{"answer":"这里有"坏引号""}'));
});

test('progressive release buffers critical claims and isolated headings and never emits unsupported numbers',()=>{
 const evidence={sources:[{id:'record-a'}],materials:[{value:'街区有院落和茶馆。'}],claims:[],gaps:[]},context={place:{name:'街区'}};
 assert.equal(safeAnswerPrefix('适合慢慢逛院落。[record-a]\n\n### 门票\n\n免费，无需预约。[record-a]\n\n',{},evidence,context),'适合慢慢逛院落。[record-a]');
 assert.equal(safeAnswerPrefix('上午9点到最好。[record-a]\n\n',{},evidence,context),'');
 assert.equal(safeAnswerPrefix('门票230元。[record-a]\n\n',{},evidence,context),'');
 assert.equal(safeAnswerPrefix('没有依据却肯定断言。\n\n',{}, {sources:[]},context),'');
 assert.equal(safeAnswerPrefix('建议逛2小时。[record-a]\n\n',{}, {...evidence,materials:[{value:'建议逛2小时'}]},context),'建议逛2小时。[record-a]');
 assert.equal(safeAnswerPrefix('建议逛2小时。[record-a] 实际耗时会受排队和演出安排影响。\n\n',{}, {...evidence,materials:[{value:'建议逛2小时'}]},context),'建议逛2小时。[record-a] 实际耗时会受排队和演出安排影响。');
 assert.equal(safeAnswerPrefix('当天21点开始演出。[record-a]\n\n',{}, {...evidence,materials:[{value:'21点'}]},context),'');
 assert.equal(safeAnswerPrefix('只看重点表演也可以4–5小时。[record-a]\n\n',{}, {...evidence,materials:[{value:'4–5小时'}]},context),'只看重点表演也可以4–5小时。[record-a]');
 assert.equal(safeAnswerPrefix('表演时间21点。[record-a]\n\n',{}, {...evidence,materials:[{value:'21点'}]},context),'');
});

test('review accepts numbers from actual evidence arrays and bound contact fields, never invented numbers',()=>{
 const evidence={sources:[{id:'record-a'}],materials:[{value:'资料记为提前14天，19:00放票。'}],claims:[]},original='放票规则需核对。[record-a]';
 const review={edits:[{index:0,original,replacement:'资料记为提前14天、19:00放票；实际需向馆方028-12345678确认。[record-a]',source_ids:['record-a'],claim_ids:[],reason:'保留资料条件'}]};
 assert.match(applyEvidenceReview(original,review,evidence,{place:{phone:'028-12345678'}}).answer,/19:00/);
 assert.throws(()=>applyEvidenceReview(original,{edits:[{...review.edits[0],replacement:'门票300元。[record-a]'}]},evidence),/REVIEW_NEW_FACT/);
});

test('review touches only sensitive paragraphs, while reference failure has recoverable safe diagnostics',async()=>{
 const evidence={sources:[{id:'record-a'}],materials:[],claims:[],gaps:[]},answer='适合慢慢逛院落。[record-a]\n\n无需预约。[record-a]';let sent;
 const output=await reviewEvidenceAnswer(answer,{},evidence,{evidence_groups:[]},env,{reviewFetch:async(_url,request)=>{sent=JSON.parse(JSON.parse(request.body).messages[1].content);return model({edits:[{index:1,original:'无需预约。[record-a]',replacement:'预约规则尚未确认，请出发前核对。',source_ids:[],claim_ids:[],reason:'缺当前直接依据'}],citation_status:'covered'});}});
 assert.deepEqual(sent.paragraphs.map(p=>p.index),[1]);assert.ok(output.answer.startsWith('适合慢慢逛院落。[record-a]'));
 await assert.rejects(reviewEvidenceAnswer('电话028-99999999。[record-a]',{},evidence,{},env),error=>error.code==='WRITER_REVIEW_FAILED'&&error.diagnostics.reason==='REVIEW_PHONE_MISMATCH');
});

test('browser stream deduplicates sequence, preserves partial before disconnect, and accepts JSON fallback',async()=>{
 const events=[{type:'answer',sequence:1,answer:'先显示的段落'},{type:'answer',sequence:1,answer:'重复'},{type:'answer',sequence:2,answer:'先显示的段落\n\n下一段'},{type:'result',result:{ok:true,answer:'最终'}}];
 const received=[],result=await readAssistantStream(streamed(events.map(x=>JSON.stringify(x)).join('\n'),'application/x-ndjson',3),event=>received.push(event));
 assert.deepEqual(received.map(e=>e.sequence),[1,2]);assert.equal(result.answer,'最终');
 const partial=[];await assert.rejects(readAssistantStream(streamed(JSON.stringify(events[0]),'application/x-ndjson'),event=>partial.push(event)),/连接中断/);assert.equal(partial[0].answer,'先显示的段落');
 assert.deepEqual(await readAssistantStream(Response.json({ok:true,answer:'JSON'}),()=>{}),{ok:true,answer:'JSON'});
});

test('HTTP stream starts status immediately and delivers sequenced useful content before result',async()=>{
 const request=new Request('https://demo.test/api/assistant',{method:'POST',headers:{Accept:'application/x-ndjson','CF-Connecting-IP':'response-fast'},body:JSON.stringify(inputFor('你好'))});
 const response=await handleTravelAssistantRequest(request,{}),events=(await response.text()).trim().split('\n').map(line=>JSON.parse(line));
 assert.deepEqual(events.map(e=>e.type),['session','progress','answer','result']);assert.equal(events[2].sequence,1);assert.equal(events[2].answer,events[3].result.answer);assert.ok(events[3].result.evidence_session);
});

test('markdown hierarchy retains mixed lists, compact tables and safe citations without executing source HTML',()=>{
 const html=safeMarkdown('先看**结论**。\n\n### 怎么安排\n1. 先到院落\n   - 看建筑\n2. 再喝茶\n\n| 项目 | 建议 |\n| --- | --- |\n| 时长 | 半天[record-a] |\n\n<script>alert(1)</script> [危险](javascript:alert(1))',[{id:'record-a',record_id:'a',label:'来源'}]);
 assert.match(html,/<h3>怎么安排<\/h3>/);assert.match(html,/<ol><li>先到院落<ul>/);assert.match(html,/compact-table/);assert.match(html,/aria-label="查看依据 1/);assert.doesNotMatch(html,/<script|href="javascript/);
});
