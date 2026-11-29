import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';
import {answerVisitor} from '../lib/visitor-answer.mjs';
import {relevantClauses} from '../lib/writer-materials.mjs';
import {safeMarkdown,renderBlocks} from '../public/demo/assistant-blocks.js';

const entry='https://garden.example.org/visit';
const first='溪谷园由石景园与湿地园两座主题园组成，湖畔展馆另属展览设施。';
const text=first.repeat(5);
async function answer(names,body=text){
  const trace=[],calls=[];
  const run={trace,signal:new AbortController().signal,usage:{supplier_calls:0},report(){},setRoute(){},async tool(n,input,work){return work();},
    async model(role){
      if(role==='visitor_sources')return {read:[{id:'web-1',role:'场馆发布',reason:'园方介绍给出名称'}]};
      assert.equal(role,'visitor_answer');
      return {groups:[{title:'主题园',names,complete:true,refs:['web-1']}]};
    }};
  const result=await answerVisitor({city:'溪城',name:'溪谷园',question:'有几个？',history:[{role:'user',content:'票价呢？'}],visitor:{kind:'directory',search:[],requirements:[]}},
    {DEEPSEEK_API_KEY:'fixture'}, {run,supplierResults:[],async webFetch(url,opts){
      calls.push({url,input:JSON.parse(opts.body)});
      if(url.endsWith('/search'))return Response.json({results:[{url:entry,title:'溪谷园官方导览',content:body}]});
      return Response.json({content:body});
    }});
  return {result,trace,calls};
}
test('directory total is calculated from cited names and equal URLs are read once across queries',async()=>{
  const {result,trace,calls}=await answer(['石景园','湿地园','石景园']);
  assert.match(result.answer,/主题园\*\*（2个）/);
  assert.doesNotMatch(result.answer,/票价|库存/);
  assert.equal(result.sources[0].url,entry);
  assert.equal(calls.filter(c=>c.url.endsWith('/fetch')).length,1);
  assert.equal(trace.filter(e=>e.stage==='visitor_search').length,3);
  assert.ok(trace.find(e=>e.stage==='visitor_read').original_chars>=text.length);
});
test('a complete numbered directory requires a page that lists its named members',async()=>{
  const {result}=await answer(['石景园','湿地园'],'只介绍石景园。'.repeat(25));
  assert.doesNotMatch(result.answer,/（2个）/);
});
test('a relevant section near the end of a long document reaches the guide writer',()=>{
  const target='滨水步道的无障碍入口在游客服务站旁。';
  const input='商店介绍和演出通告。'.repeat(760)+'\n'+target;
  const out=relevantClauses(input,'滨水步道 无障碍入口',180);
  assert.ok(out.includes(target));assert.ok(out.length<=180);
});
test('travel supplier notes display safe Markdown in their expandable original',()=>{
  const html=renderBlocks({content:'一条建议',blocks:[{type:'supplier_advice',provider:'meituan',record_id:'src',text:'**看点**\n\n- 湖边慢走\n<script>test()</script>'}]});
  assert.match(html,/<strong>看点<\/strong>/);assert.match(html,/<li>湖边慢走/);assert.doesNotMatch(html,/<script>/);
  assert.doesNotMatch(safeMarkdown('[恶意链接](javascript:alert)'),/href="javascript:/);
});

test('a read and selected booking entry survives a writer citing only the policy',async()=>{
  const origin='https://operator.example.org';
  const body='官方个人预约页面的扫码入口。实名参观须知，先选日期和时段。'.repeat(4);
  const run={trace:[],signal:new AbortController().signal,usage:{supplier_calls:0},setRoute(){},report(){},async model(role){
    if(role==='visitor_sources')return {entry_id:'web-2',read:[{id:'web-1'},{id:'web-2'}]};
    if(role==='visitor_answer')return {lead:{text:'上午余量没有公开显示，请在场馆小程序选日。',type:'fact',refs:['web-1']}};
    throw Error(role);
  }};
  const response=await answerVisitor({name:'溪谷展馆',city:'新城',question:'能约两张吗？预约入口在哪？',visitor:{kind:'booking',search:[],requirements:[]}},
    {DEEPSEEK_API_KEY:'fixture'},{run,async webFetch(url){
      return Response.json(url.endsWith('/search')?{results:[{title:'参观须知',url:origin+'/rules',content:body},{title:'网上预约',url:origin+'/book',content:body}]}:{content:body});
    }});
  assert.match(response.answer,/前往官方预约页面/);
  assert.equal(response.sources.find(s=>s.id==='web-2')?.url,origin+'/book');
});

test('a visitor request survives a read-only specialist name in the coordinator intent field',async()=>{
  const trip=createTrip({city:'湖城',startDate:'2026-12-01',endDate:'2026-12-02'});
  const body={question:'我想独行，朋友想睡到自然醒，怎样会合？',trip,day:1,scope:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]}};
  const completions=[
    {intent:'coordinate',visitor:{kind:'coordinate',local_details:false,requirements:['会合']}},
    {lead:{type:'advice',text:'各自出发，朋友醒来再在约好的早餐店会合。',refs:[]}}
  ];
  const request=new Request('http://localhost/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'visitor-coordination-test'},body:JSON.stringify(body)});
  const response=await handleTravelAssistantRequest(request,{DEEPSEEK_API_KEY:'fixture'},{
    modelFetch:async()=>Response.json({choices:[{message:{content:JSON.stringify(completions.shift()||{})},finish_reason:'stop'}]})});
  const result=await response.json();
  assert.equal(response.status,200);assert.equal(result.task.visitor.kind,'coordinate');assert.match(result.answer,/早餐店会合/);
  assert.equal(completions.length,0);
});
