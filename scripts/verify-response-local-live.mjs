// Explicitly live module smoke using the existing authenticated supplier probe.
// This is not hosted-product or end-to-end browser latency evidence.
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createTrip} from '../public/demo/trip.js';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {openEvidenceSession} from '../lib/assistant-evidence-cache.mjs';
import {queryHostedSupplier,redact} from './verify-supplier-integration.mjs';
import {createBrowserProbeFetch,SITE_ORIGIN} from './verify-suppliers-browser.mjs';
const args=process.argv.slice(2),option=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
if(!args.includes('--live')){console.log(JSON.stringify({mode:'plan_only',network_requests:0}));process.exit(0);}
const directory=resolve(option('--output','docs/verification/response-performance/local-live-smoke'));
await mkdir(directory,{recursive:true});if(await access(resolve(directory,'results.json')).then(()=>true,()=>false))throw Error('Evidence already exists');
const env={...process.env};for(const line of (await readFile('.env.local','utf8')).split('\n')){const m=line.match(/^([A-Z_0-9]+)=(.*)$/);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href : 'playwright'),browser=await chromium.launch({channel:'chrome',headless:true}),page=await browser.newPage();
const report={mode:'live_local_modules_with_hosted_supplier_probe',mocking:false,hosted_product:false,started_at:new Date().toISOString(),rows:[]};
const save=()=>writeFile(resolve(directory,'results.json'),JSON.stringify(redact(report,env),null,2));
try{
 await page.goto(SITE_ORIGIN,{waitUntil:'domcontentloaded'});const backendUrl=SITE_ORIGIN+'/api/suppliers/probe',supplierFetch=createBrowserProbeFetch(page,backendUrl);
 const places=JSON.parse(await readFile('docs/verification/response-performance/baseline-v19-live/results.json','utf8')).places;
 const trip=createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21',party:2}),session=openEvidenceSession({tripId:trip.id,conversationId:crypto.randomUUID()});
 const cases=[['museum_ticket','门票多少钱','museum'],['museum_repeat','门票多少钱','museum'],['museum_guide','有讲解或导览吗？','museum'],['park_duration','大概逛多久？','park'],['park_overview','介绍一下','park'],['park_ticket','门票多少钱','park']];
 let history=[];const selected=option('--cases','').split(',').filter(Boolean);
 for(const [id,question,key] of cases.filter(c=>!selected.length||selected.includes(c[0]))){
  const row={id,question,started_at:new Date().toISOString(),events:[]};report.rows.push(row);console.log(JSON.stringify({stage:'start',id}));
  const p=places[key],input={question,trip,day:1,scope:{type:'place',place_id:p.provider_id,name:p.name},memory:{revision:0,items:[],summary:[],history},recent_places:[],exclude_ids:[]},started=Date.now();
  try{row.result=await answerTravelQuestion(input,env,{evidenceSession:session,supplierProviders:['meituan','flyai'],supplierQuery:(input,settings,opts)=>queryHostedSupplier({...input,query:input.question},settings,{...opts,backendUrl,supplierFetch}),emit:event=>row.events.push({...event,at_ms:Date.now()-started}),onWriterFailure:failure=>row.writer_failure=failure,onReviewFailure:failure=>{row.review_failures??=[];row.review_failures.push(failure);},onWriterInput:input=>row.writer_input=input});row.status='ok';history.push({role:'user',content:question},{role:'assistant',content:row.result.answer});delete row.result.evidence_session;}
  catch(error){row.status='error';row.error={message:error.message,code:error.code,diagnostics:error.diagnostics,observability:error.observability};}
  row.elapsed_ms=Date.now()-started;await save();console.log(JSON.stringify({id,status:row.status,ms:row.elapsed_ms,first:row.events[0]?.at_ms,models:row.result?.observability?.usage?.model_calls,cache:row.result?.observability?.evidence_cache?.hits,error:row.error?.code}));
 }
}finally{report.finished_at=new Date().toISOString();await save();await browser.close();}
