// Real hosted requests, explicitly opt-in. Keep every failure; never silently retry.
import {mkdir,writeFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createTrip} from '../public/demo/trip.js';
const args=process.argv.slice(2),option=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const url=option('--url','https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site'),rounds=Number(option('--rounds','3'));
const plan=[['greeting','你好','museum'],['field','电话是多少','museum'],['ticket','门票多少钱','museum'],['repeat_ticket','门票多少钱','museum'],['summary','简短一点','museum'],['duration','大概逛多久？','park'],['overview','介绍一下','park']];
const chosen=option('--cases','').split(',').filter(Boolean),cases=chosen.length?plan.filter(([id])=>chosen.includes(id)):plan;
if(!args.includes('--live')){console.log(JSON.stringify({mode:'plan',requests:0,url,rounds,cases}));process.exit(0);}
const directory=resolve(option('--output','docs/verification/response-performance/live'));
await mkdir(directory,{recursive:true});if(await access(resolve(directory,'results.json')).then(()=>true,()=>false))throw Error('Output exists; preserve prior evidence');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href : 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage({serviceWorkers:'block'});
const report={mode:'real_hosted_browser_fetch',label:option('--label','unspecified'),url,rounds,started_at:new Date().toISOString(),network_mocking:false,physical_device:false,rows:[],notes:['Sequential paired question sequences; independent conversations per round.','Small-sample p95 is descriptive, not a stable population tail estimate.','First content excludes progress/status; baseline first content is the final result.']};
const redact=value=>Array.isArray(value)?value.map(redact):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([key])=>key!=='evidence_session').map(([key,item])=>[key,redact(item)])):value;
const save=()=>writeFile(resolve(directory,'results.json'),JSON.stringify(redact(report),null,2));
try{
 await page.goto(url,{waitUntil:'domcontentloaded'});
 const places={};for(const [key,q] of [['museum','成都博物馆'],['park','成都欢乐谷']]){
  const data=await page.evaluate(async q=>fetch('/api/places/search?city='+encodeURIComponent('成都')+'&q='+encodeURIComponent(q)).then(r=>r.json()),q);
  const candidates=data.candidates||data.places||[];places[key]=candidates.find(p=>p.name===q)||candidates[0];if(!places[key])throw Error('Place lookup failed: '+q);
 }
 report.places=places;
 for(let round=1;round<=rounds;round++){
  const trip=createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21',party:2}),conversation_id=crypto.randomUUID();let token,history=[],previous;
  for(const [id,question,key] of cases){
   const p=places[key],input={question,trip,day:1,scope:{type:'place',place_id:p.provider_id,name:p.name},memory:{revision:0,items:[],summary:[],history},conversation_id,evidence_session:token,recent_places:[],exclude_ids:[],previous};
   const row={round,id,question,started_at:new Date().toISOString()};report.rows.push(row);await save();
   console.log(JSON.stringify({stage:'start',round,id}));
   try{
    const actual=await page.evaluate(async input=>{
     const started=performance.now(),response=await fetch('/api/assistant',{method:'POST',headers:{'content-type':'application/json',accept:'application/x-ndjson'},body:JSON.stringify(input),signal:AbortSignal.timeout(240000)});
     const reader=response.body.getReader(),decoder=new TextDecoder(),events=[];let pending='',first_status_ms=null,first_content_ms=null;
     function accept(line){if(!line.trim())return;const event=JSON.parse(line);events.push({...event,received_ms:performance.now()-started});if(event.type==='progress'&&first_status_ms===null)first_status_ms=performance.now()-started;if((event.type==='answer'&&event.answer||event.type==='result'&&event.result?.answer)&&first_content_ms===null)first_content_ms=performance.now()-started;}
     while(true){const {value,done}=await reader.read();pending+=decoder.decode(value,{stream:!done});const lines=pending.split('\n');pending=lines.pop();for(const line of lines)accept(line);if(done)break;}if(pending.trim())accept(pending);
     return {http_status:response.status,elapsed_ms:performance.now()-started,first_status_ms,first_content_ms,events};
    },input);
    Object.assign(row,actual);const result=actual.events.find(e=>e.type==='result')?.result,error=actual.events.find(e=>e.type==='error');
    token=result?.evidence_session||actual.events.find(e=>e.type==='session')?.evidence_session||token;
    row.status=result?.ok?'ok':'error';row.error=error;row.answer=result?.answer;row.observability=result?.observability||error?.observability;row.writer_trace=result?.writer_trace;
    if(result?.ok){previous=result.task;history.push({role:'user',content:question},{role:'assistant',content:result.answer});}
   }catch(error){row.status='transport_error';row.error={message:error.message};}
   await save();console.log(JSON.stringify({stage:'complete',round,id,status:row.status,ms:row.elapsed_ms,first:row.first_content_ms,calls:row.observability?.usage?.model_calls,error:row.error?.code}));
  }
 }
}finally{report.finished_at=new Date().toISOString();await save();await browser.close();}
