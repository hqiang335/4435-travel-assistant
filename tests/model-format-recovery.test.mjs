import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {preservesDraftReferences} from '../lib/model-json.mjs';
import {writeEvidenceAnswer} from '../lib/assistant-research.mjs';
const env={DEEPSEEK_API_KEY:'fixture'};
const response=raw=>Response.json({choices:[{finish_reason:'stop',message:{content:raw}}]});

test('a malformed coordinator decision gets one fresh decision from the original visitor context',async()=>{
  const prompts=[];
  const run=createRuntime(env,{modelFetch:async(_,req)=>{
    prompts.push(JSON.parse(req.body).messages);
    return response(prompts.length===1?'{"intent":"calculate",}':'{"intent":"calculate"}');
  }});
  try{
    const original={question:'备用金扣完后，两个人平分'};
    assert.equal((await run.model('coordinator',original)).intent,'calculate');
    assert.equal(prompts.length,2);
    assert.deepEqual(prompts.map(p=>JSON.parse(p[1].content)),[original,original]);
    assert.equal(run.usage.tool_calls,0);
  }finally{run.dispose();}
});

test('repair of a complete draft preserves its words, numbers and citations and still goes through review',async()=>{
  const raw='{"answer":"建议参观“木作展”，展厅16:30停止入场。",}';
  const revised={answer:'建议参观“木作展”，展厅16:30停止入场。'};
  assert.equal(preservesDraftReferences(raw,revised),true);
  assert.equal(preservesDraftReferences(raw,{answer:revised.answer.replace('16:30','17:30')}),false);
  assert.equal(preservesDraftReferences(raw,{answer:revised.answer.replace('停止','允许')}),false);
  assert.equal(preservesDraftReferences('普通门今天不开。[venue]',{answer:'普通门今天不开。[venue]'}),true);
  assert.equal(preservesDraftReferences('普通门今天不开。[venue]',{answer:'普通门今天开。[venue]'}),false);
  const trace=[],roles=[];let reviewed=0;
  const run={trace,publish:()=>{},modelTransport:async()=>response(raw),model:async(role)=>{roles.push(role);return revised;}};
  const result=await writeEvidenceAnswer({question:'这里有何特色？',city:'江城',intent:'place',place:{name:'木作馆'},candidates:[],articles:[],sources:[]},env,
    {run,answerReviewer:async answer=>{reviewed++;return {answer,trace:{needed:false}};}});
  assert.equal(result.answer,revised.answer);
  assert.deepEqual(roles,['json_format']);assert.equal(reviewed,1);
});
