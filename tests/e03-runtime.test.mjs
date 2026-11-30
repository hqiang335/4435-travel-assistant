import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';
test('shared runtime counts legacy and role models, provider attempts and rejects before a seventh model call',async()=>{
 let calls=0;const run=createRuntime({DEEPSEEK_API_KEY:'unit-key'},{modelFetch:async()=>{calls++;return Response.json({model:'unit-model',choices:[{message:{content:'{}'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:2,prompt_cache_hit_tokens:4}});}});
 for(let i=0;i<5;i++)await run.model('coordinator',{});
 await run.modelTransport('place_researcher','https://api.deepseek.com/chat/completions',{});
 await assert.rejects(run.model('reviewer',{}),/调用上限/);assert.equal(calls,6);
 for(let i=0;i<48;i++)run.providerAttempt({path:'/v5/place/text',attempt:1});
 assert.throws(()=>run.providerAttempt({path:'/v5/place/text',attempt:2}),/用量上限/);
 const report=run.finish();assert.equal(report.usage.input_tokens,60);assert.equal(report.usage.cache_hit_tokens,24);assert.equal(report.usage.provider_calls,48);
});
test('cancelled runtime cannot start tools or models',async()=>{
 const cancel=new AbortController();cancel.abort();const run=createRuntime({DEEPSEEK_API_KEY:'unit-key'},{signal:cancel.signal});
 await assert.rejects(run.model('planner',{}),{name:'AbortError'});await assert.rejects(run.tool('lookup',{},()=>{throw Error('should not run');}),{name:'AbortError'});
});
test('a model phase timeout cancels its transport without replacing the request cancellation signal',async()=>{
 const request=new AbortController(),phase=new AbortController();let transportSignal;
 const run=createRuntime({DEEPSEEK_API_KEY:'unit-key'},{signal:request.signal,modelFetch:async(_url,{signal})=>{transportSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
 const pending=run.modelTransport('researcher_review','https://example.com/model',{signal:phase.signal});
 const expected=new DOMException('review deadline','TimeoutError');phase.abort(expected);
 await assert.rejects(pending,error=>error===expected);assert.equal(transportSignal.aborted,true);assert.equal(run.signal.aborted,false);run.finish();
});
test('request cancellation still aborts a model transport with its own independent phase signal',async()=>{
 const request=new AbortController(),phase=new AbortController();let transportSignal;
 const run=createRuntime({DEEPSEEK_API_KEY:'unit-key'},{signal:request.signal,modelFetch:async(_url,{signal})=>{transportSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
 const pending=run.modelTransport('researcher_review','https://example.com/model',{signal:phase.signal});request.abort();
 await assert.rejects(pending,{name:'AbortError'});assert.equal(transportSignal.aborted,true);assert.equal(phase.signal.aborted,false);run.finish();
});
test('HTTP boundary rejects cross-origin and rate-limits before additional model work',async()=>{
 const env={DEEPSEEK_API_KEY:'unit-key'},input={question:'去火车站',trip:createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14'}),day:1,scope:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]}};
 let calls=0;const options={modelFetch:async()=>{calls++;return Response.json({choices:[{message:{content:JSON.stringify({intent:'clarify',day:1,clarification:'从哪里出发？'})},finish_reason:'stop'}]});}};
 const request=origin=>new Request('http://localhost/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'boundary-unit',...(origin?{Origin:origin}:{})},body:JSON.stringify(input)});
 assert.equal((await handleTravelAssistantRequest(request('https://other.example'),env,options)).status,403);
 for(let i=0;i<12;i++)assert.equal((await handleTravelAssistantRequest(request(),env,options)).status,200);
 assert.equal((await handleTravelAssistantRequest(request(),env,options)).status,429);assert.equal(calls,12);
});
test('cancelling the response stream aborts in-flight provider/model work',async()=>{
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14'});
 const body={question:'推荐附近的茶馆',trip,day:1,scope:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]}};
 let started;const ready=new Promise(resolve=>started=resolve);let modelSignal;const options={modelFetch:async(url,{signal})=>{modelSignal=signal;started();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}};
 const request=new Request('http://localhost/api/assistant',{method:'POST',headers:{Accept:'application/x-ndjson','CF-Connecting-IP':'stream-cancel-test'},body:JSON.stringify(body)});
 const response=await handleTravelAssistantRequest(request,{DEEPSEEK_API_KEY:'unit-key'},options),reader=response.body.getReader();
 await reader.read();await ready;assert.ok(modelSignal);await reader.cancel();assert.equal(modelSignal.aborted,true);
});
for(const stream of [false,true])test('review diagnostics expose only approved fields in '+(stream?'NDJSON':'JSON')+' failures',async()=>{
 const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-14'}),secret='unit-private-completion';
 const input={question:'未知餐厅需要订位吗',trip,day:1,scope:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]}};
 let models=0;
 const request=new Request('https://demo.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'review-diagnostics-'+stream,...(stream?{Accept:'application/x-ndjson'}:{})},body:JSON.stringify(input)});
 const response=await handleTravelAssistantRequest(request,{DEEPSEEK_API_KEY:'unit-key'}, {legacyTaskRouter:true,supplierResults:[],baseEvidence:{place:null,candidates:[],sources:[],errors:[]},allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:[]}),
  modelFetch:async()=>Response.json({choices:[{message:{content:JSON.stringify(++models===1?{intent:'place',anchor:'未知餐厅'}:{answer:'是否必须订位尚未确认。'})},finish_reason:'stop'}]}),
  answerReviewer:async()=>{const error=Error('回答依据检查未完成，请重试');error.code='WRITER_REVIEW_FAILED';error.diagnostics={stage:'answer_review',reason:'REVIEW_OUTPUT_JSON',version:'answer-evidence-review/1.1.0',raw_completion:secret,env:{key:secret}};error.raw_completion=secret;throw error;}});
 const raw=await response.text(),failure=stream?raw.trim().split('\n').map(line=>JSON.parse(line)).find(event=>event.type==='error'):JSON.parse(raw);
 assert.equal(response.status,stream?200:502);assert.equal(failure.code,'WRITER_REVIEW_FAILED');assert.deepEqual(failure.diagnostics,{stage:'answer_review',reason:'REVIEW_OUTPUT_JSON',version:'answer-evidence-review/1.1.0'});
 assert.equal(raw.includes(secret),false);assert.equal(raw.includes('raw_completion'),false);assert.equal(raw.includes('unit-key'),false);
});
