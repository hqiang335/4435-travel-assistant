// Opt-in real model/supplier/page acceptance. Generated trips only; no account,
// location or purchase, no mocked network and no fixed expected live fares.
import {mkdir,writeFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createTrip} from '../public/demo/trip.js';
import {travelStabilityCases} from './fixtures/travel-stability-cases.mjs';
if(!process.argv.includes('--live')){console.log('Pass --live for real service acceptance.');process.exit(0);}
const base=process.env.DEMO_URL||'http://127.0.0.1:48626';
const phase=process.env.PHASE||'baseline',out=resolve(process.env.EVIDENCE_DIR||'evidence/assistant-recovery/generalization-2026-12-02',phase);
await mkdir(out,{recursive:true});
const requested=process.env.CASES?.split(','),cases=requested?requested.map(id=>travelStabilityCases.find(c=>c.id===id)).filter(Boolean):travelStabilityCases;
let lastStart=0;
async function gate(){const now=Date.now(),at=Math.max(now,lastStart+5500);lastStart=at;if(at>now)await new Promise(r=>setTimeout(r,at-now));}
async function check(spec){
  const path=resolve(out,spec.id+'.json');
  if(process.env.RESUME==='1'){try{await access(path);console.log(JSON.stringify({id:spec.id,skipped_existing:true}));return;}catch{}}
  const trip=createTrip({city:spec.city,startDate:spec.date||'2026-12-03',endDate:spec.date||'2026-12-03',party:2});
  const input={trip,question:spec.question,day:1,scope:{type:'day',day:1},conversation_id:crypto.randomUUID(),conversation_protocol:1,memory:{revision:0,items:[],history:[],summary:[]}};
  const record={...spec,phase,mode:'real_model_suppliers_fetch_and_map',mocking:false,input,started_at:new Date().toISOString()};
  await gate();const started=Date.now();console.log(JSON.stringify({stage:'start',id:spec.id}));
  try{
    const response=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(input),signal:AbortSignal.timeout(240000)});
    const body=await response.text();
    const events=body.trim().split('\n').map(line=>JSON.parse(line));
    const result=events.findLast(e=>e.type==='result')?.result||(events.length===1&&events[0].ok!==undefined?events[0]:null);
    Object.assign(record,{http_status:response.status,elapsed_ms:Date.now()-started,result,events:result?undefined:events});
    const trace=result?.observability?.trace||[],rows=(result?.live_lookups||[result?.live_status]).filter(Boolean).flatMap(s=>s.price_observations||[]);
    const issues=[];
    if(!response.ok||!result?.ok||!result.answer?.trim())issues.push('request_or_answer_failed');
    if(result?.blocks?.some(b=>b.type==='proposal')||result?.accept_preview)issues.push('unexpected_itinerary_edit');
    if(result?.answer_review?.complete===false)issues.push('main_review_incomplete');
    if(/供应商(?:资料|建议|行程线索)|<\/?(?:finish|message)>|tool▁call/.test(result?.answer||''))issues.push('internal_presentation_leak');
    record.summary={issues,answer_chars:result?.answer?.length||0,source_count:result?.sources?.length||0,
      tools:trace.filter(t=>t.stage==='conversation_tool').map(t=>t.tool),
      searches:trace.filter(t=>t.phase==='web_evidence'&&t.operation==='search').length,
      suppliers:trace.filter(t=>t.tool?.startsWith('supplier_')).map(t=>({provider:t.tool,subject:t.input?.subject,status:t.status})),
      prices:rows.map(r=>({entity:r.entity,product:r.product,prices:r.prices,kind:r.price_kinds,source_class:r.source_class})),
      missing:result?.live_status?.missing||[],review:result?.answer_review||null};
    record.status=issues.length?'needs_review':'structural_checks_passed';
  }catch(error){Object.assign(record,{elapsed_ms:Date.now()-started,status:'failed',error:error.stack});}
  await writeFile(path,JSON.stringify(record,null,2)+'\n');
  console.log(JSON.stringify({stage:'done',id:spec.id,status:record.status,ms:record.elapsed_ms,summary:record.summary,error:record.error}));
}
const concurrency=Number(process.env.CONCURRENCY)||2;
for(let i=0;i<cases.length;i+=concurrency)await Promise.all(cases.slice(i,i+concurrency).map(check));
