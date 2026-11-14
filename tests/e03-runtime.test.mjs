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
 let modelSignal;const options={modelFetch:async(url,{signal})=>{modelSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}};
 const request=new Request('http://localhost/api/assistant',{method:'POST',headers:{Accept:'application/x-ndjson','CF-Connecting-IP':'stream-cancel-test'},body:JSON.stringify(body)});
 const response=await handleTravelAssistantRequest(request,{DEEPSEEK_API_KEY:'unit-key'},options),reader=response.body.getReader();
 await reader.read();assert.ok(modelSignal);await reader.cancel();assert.equal(modelSignal.aborted,true);
});
