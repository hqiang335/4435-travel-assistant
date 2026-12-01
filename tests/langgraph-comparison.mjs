// Opt-in comparison. Both versions receive the identical trip, question and history.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { conversationTrip, fixtureMap } from './fixtures/conversation-trip.mjs';
import { chengduDay } from './fixtures/chengdu-meals.mjs';
import { skills } from '../lib/agent-skills.mjs';
import { readAssistantStream } from '../public/demo/assistant-stream.js';

const mode=process.argv[2], output=process.env.EVIDENCE_FILE;
assert.ok(output&&['live','frozen','place'].includes(mode),'Use live, place or frozen and set EVIDENCE_FILE');
const memory={items:[],history:[],summary:[],revision:0};
function input(trip,question,scope={type:'day',day:1}){
  return {trip,question,scope,day:1,memory,conversation_protocol:1,conversation_id:crypto.randomUUID()};
}
function stats(times){
  const sorted=[...times].sort((a,b)=>a-b);
  const quantile=q=>Math.round(sorted[Math.ceil(q*sorted.length)-1]*100)/100;
  return {n:times.length,median_ms:quantile(.5),p95_ms:quantile(.95)};
}
function project(result){
  const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;
  return {kind:result.observability.trace.find(e=>e.stage==='turn_outcome')?.kind??null,
    strategy:result.routing?.strategy??null,authors:result.routing?.authors??[],blocks:result.blocks.map(b=>b.type),
    starts:proposal?.next.days.map(d=>d.start)??null,stops:proposal?.next.activities.map(a=>({id:a.id,minutes:a.duration,meal:a.meal_period??null}))??[],
    rests:proposal?.after.flatMap(a=>a.breaks||[]).map(b=>({kind:b.meal,minutes:b.minutes}))??[],
    model_calls:result.observability.usage.model_calls,tool_calls:result.observability.usage.tool_calls,
    first_content_ms:result.observability.first_content_ms,nodes:result.observability.trace.filter(e=>e.stage==='agent_graph').map(e=>e.node)};
}
async function compareFrozen(){
  const roots=[process.env.BASELINE_ROOT,process.env.CANDIDATE_ROOT];assert.ok(roots.every(Boolean));
  const implementations=await Promise.all(roots.map(root=>import(pathToFileURL(resolve(root,'lib/travel-assistant.mjs')))));
  const env={DEEPSEEK_API_KEY:'fixture',PROPOSAL_SIGNING_KEY:'fixture only',AMAP_WEB_SERVICE_KEY:'fixture'};
  const cases=['clarify','change_departure','fixed_conflict'];
  const samples=Object.fromEntries(cases.map(id=>[id,[[],[]]]));const outputs={};
  for(let repeat=0;repeat<22;repeat++)for(const id of cases){
    const trip=conversationTrip();trip.activities=trip.activities.slice(0,2);
    if(id==='fixed_conflict')Object.assign(trip.activities[0],{locked:true,fixed:510});
    const data=input(trip,id==='clarify'?'从哪里走方便？':'把第一天的出发改到上午十点。');
    if(id==='clarify')delete data.conversation_protocol;
    const pair=[];
    for(const i of repeat%2?[1,0]:[0,1]){
      const options={providerFetch:fixtureMap(),modelFetch:async(_url,{body})=>{
        const wire=JSON.parse(body),role=Object.keys(skills).find(k=>skills[k]===wire.messages[0].content);
        let value;
        if(role==='turn_outcome')value={outcome:'change',authority:1,departure:{days:[1],minutes:600,quote:'上午十点',only:true}};
        else if(role==='reviewer')value={pass:true,issues:[]};
        else if(role==='coordinator'&&id==='clarify')value={intent:'clarify',day:1,clarification:'从哪里出发？'};
        else throw Error('Unexpected model role '+role+' in '+id);
        return Response.json({model:'fixture',choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(value)}}]});
      }};
      const request=new Request('https://fixture.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':crypto.randomUUID()},body:JSON.stringify(data)});
      const start=performance.now();const res=await implementations[i].handleTravelAssistantRequest(request,env,options);
      const result=await res.json();assert.ok(res.ok&&result.ok,JSON.stringify(result.message));
      if(repeat>=2)samples[id][i].push(performance.now()-start);
      const contract=project(result);
      delete contract.nodes;
      delete contract.first_content_ms;
      pair[i]={...contract,answer:result.answer};
    }
    assert.deepEqual(pair[1],pair[0],id);
    if(id==='change_departure')assert.deepEqual(pair[1].starts,[600,540]);
    else assert.equal(pair[1].starts,null);
    outputs[id]=pair[1];
  }
  return Object.fromEntries(cases.map(id=>[id,{baseline:stats(samples[id][0]),candidate:stats(samples[id][1]),output:outputs[id]}]));
}

async function compareLive(){
  const urls=[process.env.BASELINE_URL,process.env.CANDIDATE_URL];assert.ok(urls.every(Boolean));
  const cases=[
    ['show','这一站爷爷想坐着听戏。里面哪家能看一整场，路过看和进去坐各怎么收费？'],
    ['paced','陪爸妈逛这三站，想走得轻松一些。中午在景点边上挑个餐馆，留出午饭和歇脚时间。下午在园里留一段能坐下歇会儿的时间，帮我更新行程。'],
    ['advice','先别动行程，只想看看这站里面值得停下来慢逛的地方，带长辈怎么走省力？'],
    ['departure','第一天照常，第二天出门改到上午十点，帮我把这个时间排进去。'],
  ];
  const rows=[];
  for(const [caseIndex,[id,question]] of cases.entries()){
    const trip=id==='departure'?conversationTrip():chengduDay();
    if(id!=='departure')trip.activities=[trip.activities[1],trip.activities[0],trip.activities[2]];
    const ref=trip.place_refs[trip.activities.at(-1).place];
    const scope=['show','advice'].includes(id)?{type:'place',name:ref.name,place_id:ref.providerId}:{type:'day',day:1};
    const data=input(trip,question,scope);
    for(const i of caseIndex%2?[1,0]:[0,1]){
      const row={case:id,question,version:i?'candidate':'baseline'},start=performance.now();
      try{
        const response=await fetch(urls[i]+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},
          body:JSON.stringify(data),signal:AbortSignal.timeout(230000)});
        const result=await readAssistantStream(response,()=>{});Object.assign(row,project(result));row.ms=Math.round(performance.now()-start);
        if(id==='show'){assert.equal(row.strategy,'expert_guide');assert.ok(row.authors.includes('flyai'));assert.match(result.answer,/堂会|蜀韵园/);assert.match(result.answer,/票|收费|消费/);assert.equal(row.starts,null);}
        if(id==='paced'){assert.ok(row.starts);assert.ok(row.stops.some(a=>a.meal==='lunch'&&a.minutes>=60));assert.ok(row.rests.some(b=>b.kind==='rest'));assert.ok(row.stops.filter(a=>!a.meal).some(a=>a.minutes>60));}
        if(id==='advice'){assert.equal(row.starts,null);assert.ok(result.sources.length);assert.ok(result.answer.length>30);}
        if(id==='departure')assert.deepEqual(row.starts,[540,600]);
        row.passed=true;
      }catch(error){row.passed=false;row.error=error.message;row.ms??=Math.round(performance.now()-start);}
      rows.push(row);console.log(id,row.version,row.passed,row.ms);await writeFile(output,JSON.stringify(rows,null,2)+'\n');
    }
  }
  return rows;
}
async function comparePlace(){
  const body={city:'成都',provider_id:'B001C7YCM4',visit_date:'2026-12-01',question:'这个景点在高德登记的地址是什么？'};
  const minimalEnv=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(DEEPSEEK_|QWEN_|AMAP_|LLM_PROVIDER$)/.test(key)));
  const rows=[];
  for(const [version,url,root] of [
    ['candidate',process.env.CANDIDATE_URL,process.env.CANDIDATE_ROOT],['baseline',process.env.BASELINE_URL,process.env.BASELINE_ROOT],
  ]){
    assert.ok(root&&url,'Set both roots and URLs for the place comparison');
    const {handlePlaceAssistantRequest}=await import(pathToFileURL(resolve(root,'lib/place-assistant.mjs')));
    for(const configuration of ['suppliers','model_and_map']){
      const row={version,configuration,question:body.question},start=performance.now();
      try{
        const request=new Request(new URL('/api/places/ask',url),{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(body),signal:AbortSignal.timeout(190000)});
        const response=configuration==='suppliers'?await fetch(request):await handlePlaceAssistantRequest(request,minimalEnv);
        const result=await response.json();assert.ok(response.ok&&result.ok,result.message||result.code);
        row.place={id:result.place?.provider_id,name:result.place?.name};
        row.sourceIds=result.sources.map(s=>s.id);row.modelCalls=result.trace?.model_calls;
        row.groundedAddress=/街|巷|路/.test(result.answer)&&result.answer.includes('[amap-place]');
        assert.equal(row.place.id,body.provider_id);assert.ok(row.groundedAddress&&row.sourceIds.includes('amap-place'));
        assert.ok(!result.blocks?.some(block=>block.type==='proposal'));
        if(configuration==='model_and_map'){
          row.tools=result.trace.tools;row.mutatesTrip=result.trace.mutates_trip;
          assert.equal(row.mutatesTrip,false);assert.equal(row.tools[0]?.name,'get_place_details');
          assert.equal(row.tools[0].status,'ok');assert.ok(row.modelCalls>=2&&row.modelCalls<=4);
        }
        row.passed=true;
      }catch(error){row.passed=false;row.error=error.message;}
      row.ms=Math.round(performance.now()-start);rows.push(row);console.log(version,configuration,row.passed,row.ms);
      await writeFile(output,JSON.stringify(rows,null,2)+'\n');
    }
  }
  return rows;
}
const result=await ({live:compareLive,place:comparePlace,frozen:compareFrozen})[mode]();
await writeFile(output,JSON.stringify(result,null,2)+'\n');
if(Array.isArray(result)&&result.some(row=>!row.passed))process.exitCode=1;
