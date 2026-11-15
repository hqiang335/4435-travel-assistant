import test from 'node:test';
import assert from 'node:assert/strict';
import {main,newCases,parseArgs,frozenInput,compareFrozen,domainInput} from '../scripts/verify-layer-two.mjs';
import {supplierRequests} from '../scripts/verify-supplier-integration.mjs';
import {normalizeSupplierRequest} from '../lib/travel-suppliers.mjs';
import {planSupplierRoute,decideSupplierSupplement} from '../lib/supplier-routing.mjs';
import {buildResearchEvidence} from '../lib/research-evidence.mjs';

test('all plan-only paths read no credentials, import no runtime, launch no browser, and send no requests',async()=>{
  const fail=()=>{throw Error('External access forbidden in this test');};
  for(const args of [[],['--collect-new'],['--compare','--env-file','/must-not-read']]){
    const plan=await main(args,{print:()=>{},loadWriter:fail,loadEnvironment:fail,launchBrowser:fail});
    assert.equal(plan.network_requests,0);assert.equal(plan.credentials_read,false);
  }
});

test('new fixed tasks preserve a restaurant entity and a contained dining task under real supplier contracts',()=>{
  const tasks=newCases();assert.equal(tasks.length,2);
  assert.match(tasks[0].entity.name,/子非/);assert.equal(tasks[0].entity.kind,'restaurant');
  assert.equal(tasks[1].scope,'inside');assert.equal(tasks[1].intent,'discover');assert.deepEqual(tasks[1].kinds,['restaurant']);
  const requests=tasks.flatMap(supplierRequests);assert.equal(requests.length,4);
  for(const request of requests){const actual=normalizeSupplierRequest(request);assert.equal(actual.tool,'consult');assert.equal(actual.query,request.question);}
  assert.throws(()=>newCases('2026-02-30'));assert.throws(()=>parseArgs(['--collect-new','--compare']));assert.throws(()=>parseArgs(['--groups','R9']));
  assert.deepEqual(parseArgs(['--compare','--versions','domain']).versions,['domain']);assert.throws(()=>parseArgs(['--versions','new,new']));
});

test('composition and review capture separate prompts, raw responses, hooks, tokens, and preserved review failure',async()=>{
  let calls=0;
  const version={label:'review-fixture',writeEvidenceAnswer:async(input,_env,options)=>{
    options.onWriterInput({model:'synthetic',messages:[{role:'user',content:input.question}],parameters:{}});
    await options.modelFetch('https://model.example/chat/completions',{body:JSON.stringify({model:'synthetic',messages:[{role:'user',content:'SYNTHETIC COMPOSITION'}]})});
    options.onReviewInput({model:'synthetic',messages:[{role:'user',content:'SYNTHETIC REVIEW'}],parameters:{}});
    await options.reviewFetch('https://model.example/chat/completions',{body:JSON.stringify({model:'synthetic',messages:[{role:'user',content:'SYNTHETIC REVIEW'}]})});
    options.onReviewResult({answer:'SYNTHETIC REVISED ANSWER',edited_paragraphs:1});
    options.onReviewFailure({code:'SYNTHETIC_PATCH_FAILURE',raw_completion:'SYNTHETIC REVIEW BODY',milliseconds:15});
    throw Object.assign(Error('SYNTHETIC REVIEW FAILED'),{code:'WRITER_REVIEW_FAILED'});
  }};
  const result=await compareFrozen([entry()],{},[version],{mode:'synthetic_test',fetchImpl:async()=>{calls++;return Response.json({choices:[{message:{content:'SYNTHETIC'},finish_reason:'stop'}],usage:{prompt_tokens:calls*10,completion_tokens:calls,total_tokens:calls*11}});}});
  const row=result.rows[0];assert.equal(calls,2);assert.equal(row.error.code,'WRITER_REVIEW_FAILED');
  assert.equal(row.actual_writer_inputs.length,1);assert.equal(row.review_inputs.length,1);assert.equal(row.review_results.length,1);assert.equal(row.review_failures.length,1);
  assert.deepEqual(row.actual_model_requests.map(request=>request.phase),['composition','review']);assert.deepEqual(row.raw_model_responses.map(response=>response.phase),['composition','review']);
  assert.equal(row.model_work.total_tokens,33);assert.equal(row.model_work.total_prompt_tokens,30);assert.equal(row.model_work.phases.composition.model_requests,1);assert.equal(row.model_work.phases.review.model_requests,1);
  assert.equal(row.model_work.phases.review.runtime_stage_ms,15);assert.equal(row.model_work.usage_complete,true);assert.equal(result.visible_model_requests,2);
});

function entry(){return {task:newCases()[0],base:{place:null,candidates:[],sources:[{id:'amap'}]},supplier_results:[
  {request:{provider:'meituan'},result:{provider:'meituan',status:'ok',content:{text:'SYNTHETIC A'}}},
  {request:{provider:'flyai'},result:{provider:'flyai',status:'empty',content:{text:''}}},
],supplements:{R5:{result:{articles:[{id:'web',passage:'SYNTHETIC ARTICLE'}],sources:[{id:'web'}]}}}};}

test('paired writers receive identical frozen evidence; empty captures stay empty and missing captures reject',()=>{
  const source=entry(),input=frozenInput(source,'R5');
  assert.equal(input.supplier_results.length,2);assert.equal(input.supplier_results[1].status,'empty');assert.equal(input.articles[0].passage,'SYNTHETIC ARTICLE');
  input.supplier_results[0].content.text='mutation';assert.equal(source.supplier_results[0].result.content.text,'SYNTHETIC A');
  assert.throws(()=>frozenInput({...source,supplier_results:[]},'R5'),/MISSING_SUPPLIER_CAPTURE/);
  assert.throws(()=>frozenInput({...source,supplements:{}},'R5'),/MISSING_SEARCH_CAPTURE/);
  assert.equal(frozenInput(source,'R3').supplier_results[0].provider,'flyai');assert.equal(frozenInput(source,'R3').articles.length,0);
});

test('raw model failures remain observable without retries; later paired writer still runs with original input',async()=>{
  let fetches=0;const calls=[];
  const invoke=async(input,env,options)=>{
    calls.push(structuredClone(input));options.onWriterInput({model:'synthetic',messages:[{role:'user',content:JSON.stringify(input)}],parameters:{}});
    const response=await options.modelFetch('https://model.example/chat/completions',{headers:{Authorization:env.MODEL_API_KEY}});
    const body=await response.json();if(!body.answer)throw Error('MODEL_JSON_INVALID');
    input.supplier_results[0].content.text='mutated after request';return {answer:body.answer,needs_research:['SYNTHETIC GAP']};
  };
  const report=await compareFrozen([entry()],{MODEL_API_KEY:'private-synthetic-key'},[{label:'old',writeEvidenceAnswer:invoke},{label:'new',writeEvidenceAnswer:invoke}],{
    mode:'synthetic_test',fetchImpl:async()=>{fetches++;return Response.json(fetches===1?{raw_failed_response:true}:{answer:'SYNTHETIC ANSWER'});},
  });
  assert.equal(fetches,2);assert.equal(report.rows[0].status,'writer_error');assert.equal(report.rows[1].status,'answer_returned_requires_review');
  assert.match(report.rows[0].raw_model_responses[0].body,/raw_failed_response/);assert.deepEqual(calls[0],calls[1]);
  assert.equal(report.rows[0].agent_input_sha256,report.rows[1].agent_input_sha256);assert.equal(report.live_research_allowed,false);
  assert.deepEqual(report.rows[1].output.needs_research,['SYNTHETIC GAP']);assert.equal(report.search_requests,0);assert.equal(report.supplier_requests,0);
  assert.doesNotMatch(JSON.stringify(report),/private-synthetic-key|Authorization/);
});

test('replay dependencies block attempted live research and do not label an empty output as a pass',async()=>{
  const report=await compareFrozen([entry()],{},[{label:'attempt-research',writeEvidenceAnswer:async(_input,_env,options)=>options.webFetch('https://search.example')},{label:'empty',writeEvidenceAnswer:async()=>({answer:''})}],{mode:'synthetic_test',fetchImpl:async()=>{throw Error('Unexpected network');}});
  assert.equal(report.rows[0].error.message,'LIVE_RESEARCH_FORBIDDEN_IN_FROZEN_REPLAY');assert.equal(report.rows[1].status,'empty_answer');assert.equal(report.requests.length,0);
});

test('domain ablation uses production decisions and does not count reindexed retained passages as lost',()=>{
  const input={question:'宽窄巷子逛多久？',city:'成都',scope:'place',intent:'place',required_topics:['duration'],entity:{name:'宽窄巷子'},candidates:[],articles:[],sources:[],supplier_results:[
    {provider:'meituan',ok:true,status:'ok',request_id:'synthetic-a',content:{text:'宽窄巷子建议停留3小时。'}},
    {provider:'flyai',ok:true,status:'ok',request_id:'synthetic-b',content:{text:'宽窄巷子建议停留2小时。'}},
  ]};
  const selected=domainInput(input,{planSupplierRoute,decideSupplierSupplement,buildResearchEvidence});
  assert.deepEqual(selected.routing.retained_providers,['flyai']);assert.equal(selected.input.supplier_results.length,1);
  assert.ok(selected.routing.removed_materials.length>0);assert.ok(selected.routing.removed_materials.every(item=>item.channel==='meituan'));
  assert.equal(input.supplier_results.length,2);
});
