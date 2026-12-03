import test from 'node:test';
import assert from 'node:assert/strict';
import {planSupplierRoute,decideSupplierSupplement} from '../lib/supplier-routing.mjs';
import {answerEvidenceTask as productionAnswerEvidenceTask,collectSupplierEvidence,writeEvidenceAnswer as productionWriteEvidenceAnswer} from '../lib/assistant-research.mjs';

// Routing tests explicitly isolate semantic review; dedicated review tests use
// the actual review transport and do not report this stub as a model call.
const answerReviewer=async answer=>({answer,trace:{needed:false,model_calls:0,isolation:'routing-test'}});
const answerEvidenceTask=(input,env,options)=>productionAnswerEvidenceTask(input,env,{...options,answerReviewer});
const writeEvidenceAnswer=(input,env,options)=>productionWriteEvidenceAnswer(input,env,{...options,answerReviewer});

const providers=['meituan','flyai'];
const env={DEEPSEEK_API_KEY:'unit-model-secret',AMAP_WEB_SERVICE_KEY:'unit-amap-secret'};
const base={place:null,candidates:[],sources:[],errors:[]};
const task={question:'测试餐厅推荐怎么点菜',city:'成都',intent:'place',scope:'place',entity:{name:'测试餐厅'},answer_kind:'dishes'};
const result=(provider,text)=>({ok:true,status:'ok',provider,request_id:'test-'+provider,queried_at:'2026-11-14T12:00:00Z',content:{text},items:[],sources:[],metrics:{requests:1}});
const complete=answer=>Response.json({model:'unit-returned-model',choices:[{message:{content:JSON.stringify({answer,needs_research:['不应触发成稿后重写']})},finish_reason:'stop'}]});

test('domain policy routes food, attraction and compound tasks without requiring an anchor',()=>{
 assert.deepEqual(planSupplierRoute(task,{configuredProviders:providers}).initial_providers,['meituan']);
 assert.deepEqual(planSupplierRoute({question:'青羊宫有哪些看点，怎么游览',intent:'place'},{configuredProviders:providers}).initial_providers,['flyai']);
 assert.deepEqual(planSupplierRoute({question:'宽窄巷子怎么玩和吃什么',intent:'discover'},{configuredProviders:providers}).initial_providers,['flyai','meituan']);
 assert.deepEqual(planSupplierRoute({question:'全成都餐厅推荐',scope:'city',intent:'discover'},{configuredProviders:providers}).initial_providers,['meituan']);
 assert.deepEqual(planSupplierRoute({question:'餐厅地址和电话',intent:'place'},{configuredProviders:providers}).initial_providers,[]);
 assert.deepEqual(planSupplierRoute(task,{configuredProviders:providers,strategy:'dual'}).initial_providers,providers);
 assert.throws(()=>planSupplierRoute(task,{strategy:'client-pick-anything'}),/INVALID/);
});

test('only relevant content gaps justify a complementary AI; basis and conflict require independent evidence',()=>{
 const route=planSupplierRoute(task,{configuredProviders:providers});
 assert.equal(decideSupplierSupplement(route,{gaps:[{topic:'dishes',kind:'content'}]}).provider,'flyai');
 for(const gap of [{topic:'dishes',kind:'basis'},{topic:'booking',kind:'content'},{topic:'reservation',kind:'conflict'}])assert.equal(decideSupplierSupplement(route,{gaps:[gap]}).provider,null);
});

test('a selected introduction does not require an unasked itinerary or a second supplier',async()=>{
 const input={question:'介绍一下',city:'成都',intent:'place',scope:'place',entity:{name:'测试景区'},answer_kind:'guide',topics:['overview']},calls=[];
 assert.deepEqual(planSupplierRoute(input,{configuredProviders:providers}).required_topics,['overview']);
 assert.ok(planSupplierRoute({...input,question:'怎么玩，有什么游览顺序'},{configuredProviders:providers}).required_topics.includes('itinerary'));
 const output=await answerEvidenceTask(input,env,{baseEvidence:base,supplierProviders:providers,allowWebResearch:false,
  supplierQuery:async request=>{calls.push(request.provider);return result(request.provider,'测试景区以古建筑和院落文化为特色。');},modelFetch:async()=>complete('可看古建筑与院落。')});
 assert.deepEqual(calls,['flyai']);assert.equal(output.routing.supplement.status,'not_needed');
});

test('inside discovery eating questions request shops, while an explicit menu request still requests dishes',()=>{
 const discover={question:'宽窄巷子里面吃什么',intent:'discover',scope:'inside',kinds:['restaurant']};
 assert.deepEqual(planSupplierRoute(discover,{configuredProviders:providers}).required_topics,['recommendations']);
 assert.deepEqual(planSupplierRoute({...discover,answer_kind:'dishes'},{configuredProviders:providers}).required_topics,['recommendations']);
 assert.deepEqual(planSupplierRoute({...discover,topics:['推荐菜']},{configuredProviders:providers}).required_topics,['recommendations']);
 assert.ok(planSupplierRoute({...discover,question:'宽窄巷子有哪些餐厅推荐，有什么招牌菜'},{configuredProviders:providers}).required_topics.includes('dishes'));
});

test('inside shop discovery with useful primary recommendations does not query a second supplier for menus',async()=>{
 const calls=[];
 const output=await answerEvidenceTask({question:'宽窄巷子里面吃什么',city:'成都',intent:'discover',scope:'inside',entity:{name:'宽窄巷子'},kinds:['restaurant']},env,{baseEvidence:base,supplierProviders:providers,allowWebResearch:false,
  supplierQuery:async request=>{calls.push(request.provider);return result(request.provider,'**测试餐厅**\n位于宽窄巷子景区内，适合朋友聚餐。');},modelFetch:async()=>complete('可以按朋友聚餐场景选择餐厅。')});
 assert.deepEqual(calls,['meituan']);assert.deepEqual(output.routing.required_topics,['recommendations']);assert.equal(output.routing.supplement.status,'not_needed');
});

test('sufficient primary material goes through one writer and retains raw records separately',async()=>{
 const calls=[],phases=[];let writer;
 const output=await answerEvidenceTask(task,env,{baseEvidence:base,supplierProviders:providers,allowWebResearch:false,
  supplierQuery:async request=>{calls.push(request.provider);return result(request.provider,'测试餐厅推荐菜有回锅肉和麻婆豆腐，具体菜单仍需核对。');},
  onResearchPhase:p=>phases.push(p),modelFetch:async(_url,{body})=>{writer=JSON.parse(JSON.parse(body).messages[1].content);return complete('可把回锅肉作为候选，当前菜单尚未确认。[1]');}});
 assert.deepEqual(calls,['meituan']);assert.equal(output.writer_trace.model_calls,1);assert.equal(phases.filter(p=>p.phase==='writer').length,1);
 assert.equal(writer.supplier_results,undefined);assert.ok(writer.evidence_groups.some(m=>m.source_kind==='supplier_ai'));assert.ok(writer.citation_sources[0].claim_ids.length);
 assert.equal(output.sources[0].kind,'supplier_record');assert.equal(output.sources[0].url,null);assert.equal(output.blocks[0].record_id,output.sources[0].id);
 assert.equal(output.routing.supplement.status,'not_needed');
});

test('failed primary retains diagnostics while a complementary provider contributes missing content',async()=>{
 const calls=[];let writer;
 const output=await answerEvidenceTask(task,env,{baseEvidence:base,supplierProviders:providers,allowWebResearch:false,
  supplierQuery:async request=>{calls.push(request.provider);return request.provider==='meituan'?{ok:false,status:'error',provider:'meituan',error:{code:'timeout'},content:{text:''},items:[],sources:[],metrics:{requests:1}}:result('flyai','测试餐厅推荐菜有麻婆豆腐。');},
  modelFetch:async(_url,{body})=>{writer=JSON.parse(JSON.parse(body).messages[1].content);return complete('麻婆豆腐可作为点菜参考。');}});
 assert.deepEqual(calls,['meituan','flyai']);assert.ok(output.routing.supplement.added_claims>0);assert.equal(output.supplier_results[0].error.code,'timeout');
 assert.equal(writer.errors,undefined);assert.equal(writer.supplier_results,undefined);
 const record=output.sources.find(s=>s.provider==='flyai'&&s.kind==='supplier_record');assert.ok(record);assert.equal(record.url,null);
 assert.deepEqual(writer.sources.find(s=>s.id===record.id),{id:record.id,kind:'supplier_record',record_id:record.record_id});
});

test('policy basis search occurs before composition, with no second supplier or second writer',async()=>{
 const sequence=[];
 const output=await answerEvidenceTask({...task,question:'测试餐厅需要订位吗',answer_kind:'policy'},env,{baseEvidence:base,supplierProviders:providers,
  supplierQuery:async request=>{sequence.push(request.provider);return result(request.provider,'测试餐厅建议提前订位，但未确认门店规则。');},
  webFetch:async()=>{sequence.push('web');return Response.json({results:[{url:'https://example.com/booking',title:'测试餐厅订位',content:'测试餐厅订位请联系门店，当前是否强制预订尚未说明。'}]});},
  modelFetch:async()=>{sequence.push('writer');return complete('是否必须订位仍未确认。');}});
 assert.equal(sequence.filter(p=>p==='meituan').length,1);assert.equal(sequence.includes('flyai'),false);assert.ok(sequence.indexOf('web')<sequence.indexOf('writer'));
 assert.equal(sequence.filter(p=>p==='writer').length,1);assert.equal(output.research_status.research_reason,'basis_verification');
});

test('frozen single-source comparison cannot silently query another configured supplier',async()=>{
 const output=await answerEvidenceTask(task,{...env,MEITUAN_DEVELOPER_TOKEN:'unit-a',MEITUAN_ENABLED:'1',FLYAI_BRIDGE_URL:'https://example.com',FLYAI_BRIDGE_TOKEN:'unit-b'},{baseEvidence:base,supplierProviders:providers,supplierResults:[result('meituan','未找到该餐厅菜单。')],allowWebResearch:false,
  supplierQuery:async()=>assert.fail('frozen evidence must not call supplier'),modelFetch:async()=>complete('尚未确认门店菜单。')});
 assert.equal(output.routing.evidence_mode,'frozen');assert.deepEqual(output.supplier_results.map(r=>r.provider),['meituan']);
});

test('base identity work and supplier work start independently and preserve text on map failure',async()=>{
 let releaseMap;const supplierStarted=new Promise(resolve=>releaseMap=resolve),sequence=[];
 const output=await answerEvidenceTask(task,env,{supplierProviders:['meituan'],allowWebResearch:false,
  providerFetch:async()=>{sequence.push('map-start');await supplierStarted;sequence.push('map-end');return Response.json({status:'1',pois:[]});},
  supplierQuery:async request=>{sequence.push('supplier');releaseMap();return result(request.provider,'测试餐厅推荐菜有回锅肉。');},modelFetch:async()=>complete('可以将回锅肉作为候选菜。')});
 assert.ok(sequence.indexOf('supplier')<sequence.indexOf('map-end'));assert.equal(output.place,null);assert.ok(output.blocks.some(b=>b.type==='supplier_advice'));assert.ok(!output.blocks.some(b=>b.type==='places'));
});

test('a bare restaurant map ID is identified before routing a generic reservation question',async()=>{
 const sequence=[],requests=[];
 const output=await answerEvidenceTask({question:'需要预约吗？',city:'成都',intent:'place',scope:'place',entity:{provider_id:'BRESTA01'}},env,{supplierProviders:providers,allowWebResearch:false,
  providerFetch:async()=>{sequence.push('identity');return Response.json({status:'1',pois:[{id:'BRESTA01',name:'测试餐厅',cityname:'成都市',location:'104,30',typecode:'050100',type:'餐饮服务;中餐厅'}]});},
  supplierQuery:async request=>{sequence.push(request.provider);requests.push(request);return result(request.provider,'测试餐厅是否必须预约尚未确认。');},
  modelFetch:async()=>{sequence.push('writer');return complete('是否必须预约尚未确认，可联系门店核对。');}});
 assert.deepEqual(sequence,['identity','meituan','writer']);assert.equal(output.routing.domain,'food');assert.equal(requests[0].entity.name,'测试餐厅');assert.equal(requests[0].entity.provider_id,undefined);
 assert.equal(output.place.provider_id,'BRESTA01');assert.equal(output.phase_timings.filter(p=>p.phase==='identity').length,1);
});

test('request-local supplier cache deduplicates simultaneous identical input and isolates changed conditions',async()=>{
 const cache=new Map();let calls=0;const options={supplierProviders:['meituan'],supplierRequestCache:cache,supplierQuery:async()=>{calls++;return result('meituan','测试餐厅推荐菜。');}};
 const [a,b]=await Promise.all([collectSupplierEvidence(task,env,options),collectSupplierEvidence(task,env,options)]);
 assert.equal(calls,1);assert.equal(a[0].metrics.requests+b[0].metrics.requests,1);assert.equal(b[0].cache.hit,true);
 await collectSupplierEvidence({...task,budget:150},env,options);assert.equal(calls,2);
 await collectSupplierEvidence(task,env,{...options,supplierRequestCache:new Map()});assert.equal(calls,3);
});

test('abort cancels the research run and never becomes a fallback answer',async()=>{
 const controller=new AbortController();let models=0;
 await assert.rejects(answerEvidenceTask(task,env,{baseEvidence:base,supplierProviders:providers,signal:controller.signal,allowWebResearch:false,
  supplierQuery:async()=>{controller.abort();throw controller.signal.reason;},modelFetch:async()=>{models++;return complete('不应成稿');}}),{name:'AbortError'});
 assert.equal(models,0);
});

test('invalid writer JSON retains an internal redacted failure record and no public raw completion',async()=>{
 let failure;
 await assert.rejects(writeEvidenceAnswer(task,env,{onWriterFailure:x=>failure=x,modelFetch:async()=>Response.json({choices:[{message:{content:'invalid '+env.DEEPSEEK_API_KEY},finish_reason:'stop'}]})}),{code:'WRITER_OUTPUT_JSON'});
 assert.equal(failure.stage,'output_parse');assert.equal(failure.raw_completion.includes(env.DEEPSEEK_API_KEY),false);
});

test('unknown internal record references are removed while normal brackets and exact duplicate tips remain safe',async()=>{
 const output=await writeEvidenceAnswer(task,env,{modelFetch:async()=>complete('可选[vegan]菜品。[record-meituan-missing][claim-123]')});
 assert.equal(output.answer,'可选[vegan]菜品。');
 const repeated=await writeEvidenceAnswer(task,env,{modelFetch:async()=>Response.json({choices:[{message:{content:JSON.stringify({answer:'建议先联系门店，核对订位。',tip:'建议先联系门店；核对订位！'})},finish_reason:'stop'}]})});
 assert.equal(repeated.tip,'');assert.equal(repeated.answer,'建议先联系门店，核对订位。');
});
