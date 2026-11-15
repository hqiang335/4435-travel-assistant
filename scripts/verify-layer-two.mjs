// Layer-two verification: dry run by default; frozen writer replay is never a UI or latency test.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,access,readdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {fixedCases,GROUPS,collectSnapshots,validateReplay,redact} from './verify-supplier-integration.mjs';
import {createBrowserProbeFetch,checkedBackend,SITE_ORIGIN} from './verify-suppliers-browser.mjs';

export const BASELINE_COMMIT='da9e4bda46e431ad70b8bd4eea1143b4cc0d8828';
const clone=value=>structuredClone(value);
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const now=()=>new Date().toISOString();
const safeError=error=>({name:error?.name||'Error',code:error?.code||null,message:String(error?.message||'Verification failed')});
export function newCases(visitDate='2026-11-21') {
  fixedCases(visitDate); // Validate dates with the existing six-case protocol.
  const common={city:'成都',visit_date:visitDate,preferences:{party_size:4}};
  return [
    {...common,id:'zifei_reservation',scope:'place',intent:'place',answer_kind:'dining',topics:['reservation'],entity:{name:'子非(宽窄巷子店)',address:'宽巷子25号',city:'成都',kind:'restaurant'},question:'成都宽窄巷子的子非餐厅需要订位吗？'},
    {...common,id:'kuanzhai_dining',scope:'inside',intent:'discover',answer_kind:'dining',topics:['restaurants','reasons'],kinds:['restaurant'],entity:{name:'宽窄巷子景区',city:'成都',kind:'place'},question:'宽窄巷子里面有什么好吃的推荐？按用餐场景给选择，不要混入景区外的店。'},
  ];
}

export function parseArgs(argv){
  const flags=new Set(),values={};
  const flagNames=new Set(['--live','--collect-new','--compare','--domain-comparison','--help']);
  const valueNames=new Set(['--baseline-root','--snapshot','--extra-snapshot','--output','--env-file','--backend-url','--cases','--groups','--versions','--timeout-ms','--visit-date']);
  for(let i=0;i<argv.length;i++){
    if(flagNames.has(argv[i]))flags.add(argv[i]);
    else if(valueNames.has(argv[i])&&argv[i+1]&&!argv[i+1].startsWith('--'))values[argv[i]]=argv[++i];
    else throw Error('UNKNOWN_OR_INCOMPLETE_OPTION');
  }
  if(flags.has('--collect-new')&&flags.has('--compare'))throw Error('SELECT_ONE_STAGE');
  const groups=(values['--groups']||'R5').split(',');
  if(groups.some(group=>!GROUPS[group]))throw Error('UNKNOWN_GROUP');
  const cases=values['--cases']?.split(','),known=[...fixedCases(),...newCases()].map(task=>task.id);
  if(cases?.some(id=>!known.includes(id)))throw Error('UNKNOWN_CASE');
  const timeoutMs=Number(values['--timeout-ms']||180000);
  if(!Number.isInteger(timeoutMs)||timeoutMs<1000||timeoutMs>300000)throw Error('INVALID_TIMEOUT');
  const versions=values['--versions']?.split(',')||(flags.has('--domain-comparison')?['baseline','new','domain']:['baseline','new']);
  if(!versions.length||new Set(versions).size!==versions.length||versions.some(version=>!['baseline','new','domain'].includes(version)))throw Error('UNKNOWN_VERSION');
  return {live:flags.has('--live'),help:flags.has('--help'),domainComparison:flags.has('--domain-comparison'),mode:flags.has('--collect-new')?'collect':flags.has('--compare')?'compare':'plan',
    baselineRoot:resolve(values['--baseline-root']||'/private/tmp/manxing-layer-two-baseline-da9e4bd'),
    snapshot:resolve(values['--snapshot']||'docs/verification/supplier-integration/hosted-v14/snapshots.json'),extraSnapshot:values['--extra-snapshot']?resolve(values['--extra-snapshot']):null,
    output:resolve(values['--output']||'docs/verification/layer-two/pending-run'),envFile:values['--env-file'],backend:values['--backend-url'],cases,groups,versions,timeoutMs,visitDate:values['--visit-date']||'2026-11-21'};
}

// Reuses the production pure routing/evidence functions. This isolates source
// removal from Search variability; it is not an end-to-end orchestration replay.
export function domainInput(input,{planSupplierRoute,decideSupplierSupplement,buildResearchEvidence}){
  const routeTask={...input,intent:input.intent||(input.scope==='city'?'discover':'place')};
  const route=planSupplierRoute(routeTask,{strategy:'domain',configuredProviders:[...new Set(input.supplier_results.map(item=>item.provider))]});
  const primary=input.supplier_results.filter(item=>route.initial_providers.includes(item.provider));
  const decisionContext={...routeTask,required_topics:route.required_topics,supplier_results:primary,articles:[]};
  const evidence=buildResearchEvidence(decisionContext),supplement=decideSupplierSupplement(route,evidence);
  const retained=[...route.initial_providers,...(supplement.provider?[supplement.provider]:[])];
  const filtered={...clone(input),supplier_results:input.supplier_results.filter(item=>retained.includes(item.provider))};
  const fullEvidence=buildResearchEvidence({...decisionContext,supplier_results:input.supplier_results});
  const retainedEvidence=buildResearchEvidence({...decisionContext,supplier_results:filtered.supplier_results});
  // Supplier array indices change when the first provider is removed. Compare
  // provenance+content, not index-dependent claim IDs, to find actual losses.
  const materialKey=item=>hash([item.raw_record_id,item.raw_ref?.collection,item.raw_ref?.field,item.raw_ref?.start,item.raw_ref?.end,item.field,item.value,item.entity,item.source_kind]);
  const retainedKeys=new Set(retainedEvidence.materials.map(materialKey));
  return {input:filtered,routing:{...route,supplement,retained_providers:retained,excluded_providers:route.available_providers.filter(provider=>!retained.includes(provider)),
    route_intent:routeTask.intent,route_intent_origin:input.intent?'frozen_task':'evaluation_normalization_city_discover_other_place',
    primary_material_count:evidence.materials.length,primary_gaps:evidence.gaps,retained_material_count:retainedEvidence.materials.length,full_material_count:fullEvidence.materials.length,
    removed_materials:fullEvidence.materials.filter(item=>!retainedKeys.has(materialKey(item))),
    note:'Production pure routing functions; frozen Search is shared after selection. No new retrieval or map-resolution calls.'}};
}

export function frozenInput(entry,group='R5'){
  if(!GROUPS[group])throw Error('UNKNOWN_GROUP');
  const selected=entry.supplier_results.filter(row=>GROUPS[group].providers.includes(row.request.provider));
  if(GROUPS[group].providers.some(provider=>!selected.some(row=>row.request.provider===provider)))throw Error('MISSING_SUPPLIER_CAPTURE');
  const supplement=GROUPS[group].search?entry.supplements?.[group]?.result:null;
  if(GROUPS[group].search&&!supplement)throw Error('MISSING_SEARCH_CAPTURE');
  return clone({...entry.task,...entry.base,place:entry.base.place||null,candidates:entry.base.candidates||[],supplier_results:selected.map(row=>row.result),
    articles:supplement?.articles||[],sources:[...(entry.base.sources||[]),...(supplement?.sources||[])],research_status:supplement||null});
}

async function environment(file){
  const env={...process.env};
  if(file)for(const raw of (await readFile(file,'utf8')).split(/\r?\n/)){
    const match=raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
    if(match&&!Object.hasOwn(env,match[1]))env[match[1]]=match[2].replace(/^(['"])(.*)\1$/,'$2');
  }
  return env;
}
async function json(file,value,env={}){await mkdir(dirname(file),{recursive:true});await writeFile(file,JSON.stringify(redact(value,env),null,2)+'\n');}
async function unusedOutput(output){await mkdir(output,{recursive:true});for(const name of ['snapshots.json','comparison.json','browser-transport.json'])if(await access(resolve(output,name)).then(()=>true,()=>false))throw Error('OUTPUT_ALREADY_HAS_EVIDENCE');}
async function writer(root){return import(pathToFileURL(resolve(root,'lib/assistant-research.mjs')).href);}
async function codeHashes(roots){
  const result={};
  for(const root of roots){
    const files=(await readdir(resolve(root,'lib'))).filter(file=>file.endsWith('.mjs')&&!file.includes(' 2.')).map(file=>'lib/'+file);
    files.push('public/demo/place-containment.js');
    for(const file of files)result[resolve(root,file)]=hash(await readFile(resolve(root,file),'utf8'));
  }
  return result;
}

export async function compareFrozen(entries,env,versions,{groups=['R5'],timeoutMs=180000,fetchImpl=fetch,checkpoint=async()=>{},onProgress=()=>{},mode='live'}={}){
  const report={protocol:'layer-two-frozen-writer-v1',started_at:now(),evidence_mode:mode==='live'?'real_response_replay':'synthetic_test',model_execution:mode,
    deployed_application_verified:false,live_research_allowed:false,supplier_requests:0,search_requests:0,baseline_commit:BASELINE_COMMIT,rows:[],requests:[],
    notes:['Each writer receives identical frozen evidence for its paired comparison.','No supplier, Amap, or Search calls during replay; needs_research is retained as an unmet request.','Replay times measure generation and validation only, not product end-to-end latency.','Failures are preserved without automatic retry. Manual assessment is required.']};
  for(const entry of entries)for(const group of groups){
    const pool=frozenInput(entry,group),poolHash=hash(pool);
    for(const version of versions){
      const prepared=version.prepareInput?version.prepareInput(clone(pool)):null,input=prepared?.input||clone(pool);
      const row={case:entry.task.id,group,version:version.label,task:clone(entry.task),agent_input:clone(input),agent_input_sha256:hash(input),source_pool_sha256:poolHash,routing:prepared?.routing||null,actual_writer_inputs:[],review_inputs:[],review_results:[],review_failures:[],actual_model_requests:[],raw_model_responses:[],writer_failures:[],status:'running',manual_assessment:{status:'pending'}};
      report.rows.push(row);onProgress({case:row.case,group,version:row.version,stage:'writer_started'});
      const started=Date.now();let activePhase='composition';const rowRequests=[];
      const forbidden=async()=>{throw Error('LIVE_RESEARCH_FORBIDDEN_IN_FROZEN_REPLAY');};
      const modelFetch=async(url,options)=>{
        const parsed=new URL(typeof url==='string'?url:url.toString());
        if(!parsed.pathname.endsWith('/chat/completions'))throw Error('NON_MODEL_REQUEST_FORBIDDEN');
        if(typeof options?.body==='string'){
          try{const body=JSON.parse(options.body);row.actual_model_requests.push({phase:activePhase,model:body.model,messages:body.messages,parameters:Object.fromEntries(Object.entries(body).filter(([key])=>!['model','messages'].includes(key)))});}
          catch{row.actual_model_requests.push({phase:activePhase,capture_error:'MODEL_REQUEST_JSON_INVALID'});}
        }
        const request={case:row.case,group,version:row.version,phase:activePhase,host:parsed.host,path:parsed.pathname,started_at:now()};report.requests.push(request);rowRequests.push(request);
        const start=Date.now();
        try{const response=await fetchImpl(url,options);request.http_status=response.status;
          const raw=await response.clone().text();row.raw_model_responses.push({phase:activePhase,http_status:response.status,body:raw,received_at:now()});return response;
        }catch(error){request.error=safeError(error);throw error;}finally{request.duration_ms=Date.now()-start;}
      };
      try{
        row.output=await version.writeEvidenceAnswer(clone(input),env,{signal:AbortSignal.timeout(timeoutMs),modelFetch,reviewFetch:modelFetch,providerFetch:forbidden,supplierFetch:forbidden,webFetch:forbidden,allowWebResearch:false,
          onWriterInput:actual=>{activePhase='composition';row.actual_writer_inputs.push(clone(actual));},onWriterFailure:failure=>row.writer_failures.push(clone(failure)),
          onReviewInput:actual=>{activePhase='review';row.review_inputs.push(clone(actual));},onReviewResult:result=>row.review_results.push(clone(result)),onReviewFailure:failure=>row.review_failures.push(clone(failure))});
        row.status=typeof row.output?.answer==='string'&&row.output.answer.trim()?'answer_returned_requires_review':'empty_answer';
      }catch(error){row.status='writer_error';row.error=safeError(error);}
      row.duration_ms=Date.now()-started;row.writer_input_observed=row.actual_writer_inputs.length>0;
      row.actual_input_characters=row.actual_writer_inputs.map(request=>(request.messages||[]).reduce((sum,message)=>sum+(typeof message.content==='string'?message.content.length:JSON.stringify(message.content||'').length),0));
      row.all_model_input_characters=row.actual_model_requests.map(request=>(request.messages||[]).reduce((sum,message)=>sum+(typeof message.content==='string'?message.content.length:JSON.stringify(message.content||'').length),0));
      row.model_work=summarizeModelWork(row,rowRequests);
      await checkpoint(redact(report,env));
    }
  }
  report.finished_at=now();report.visible_model_requests=report.requests.length;
  const modelConfigs=report.rows.flatMap(row=>row.actual_writer_inputs).map(({model,parameters})=>hash({model,parameters}));
  report.same_model_configuration=modelConfigs.length>0&&report.rows.every(row=>row.writer_input_observed)&&new Set(modelConfigs).size===1;
  return redact(report,env);
}

export function summarizeModelWork(row,requests){
  const phases={};
  for(const phase of ['composition','review']){
    const attempts=requests.filter(request=>request.phase===phase),responses=row.raw_model_responses.filter(response=>response.phase===phase),usages=[];
    for(const response of responses){try{const body=JSON.parse(response.body);if(body.usage)usages.push(body.usage);}catch{/* Preserve malformed body; usage is unknown. */}}
    const sum=key=>usages.length?usages.reduce((total,usage)=>total+(Number(usage[key])||0),0):null;
    phases[phase]={model_requests:attempts.length,response_count:responses.length,network_and_body_ms:attempts.reduce((sum,request)=>sum+(request.duration_ms||0),0),
      runtime_stage_ms:phase==='composition'?row.output?.trace?.composition_milliseconds??null:row.output?.trace?.review?.milliseconds??row.review_failures.at(-1)?.milliseconds??null,
      prompt_tokens:sum('prompt_tokens'),completion_tokens:sum('completion_tokens'),total_tokens:sum('total_tokens'),usage_response_count:usages.length,usage_complete:usages.length===attempts.length};
  }
  const values=Object.values(phases),known=values.some(phase=>phase.usage_response_count);
  return {phases,total_model_requests:requests.length,total_prompt_tokens:known?values.reduce((sum,phase)=>sum+(phase.prompt_tokens||0),0):null,
    total_completion_tokens:known?values.reduce((sum,phase)=>sum+(phase.completion_tokens||0),0):null,total_tokens:known?values.reduce((sum,phase)=>sum+(phase.total_tokens||0),0):null,
    usage_complete:values.every(phase=>phase.usage_complete),total_work_ms:row.duration_ms,notes:'Composition and bounded evidence review are separate model calls; this total is not pure composition or UI end-to-end latency.'};
}

export function comparisonMarkdown(report){
  const out=['# 第二层同证据回答对照','','本文件为自动保存的完整答案，人工结论另记。回放不证明线上路由和等待时间。耗时包含成稿及实际触发的审校；各阶段调用和用量见 JSON 的 model_work。','','| 案例 | 资料组 | Writer | 状态 | 成稿＋审校耗时 |','| --- | --- | --- | --- | --- |'];
  for(const row of report.rows)out.push(`| ${row.case} | ${row.group} | ${row.version} | ${row.status} | ${row.duration_ms} ms |`);
  for(const row of report.rows)out.push('',`## ${row.case} / ${row.group} / ${row.version}`,'',row.task.question,'',row.output?.answer||`未取得完整回答：${row.error?.message||row.status}`,'',`资料 SHA256：${row.agent_input_sha256}`);
  return out.join('\n')+'\n';
}

export async function main(argv=process.argv.slice(2),{print=console.log,loadWriter=writer,loadEnvironment=environment,launchBrowser}={}){
  const options=parseArgs(argv),tasks=newCases(options.visitDate).filter(task=>!options.cases||options.cases.includes(task.id));
  if(!options.live||options.mode==='plan'||options.help){const plan={protocol:'layer-two-frozen-writer-v1',mode:options.mode,network_requests:0,credentials_read:false,new_cases:tasks.map(task=>task.id),groups:options.groups,versions:options.versions,domain_comparison:options.domainComparison,output:options.output};print(JSON.stringify(plan));return plan;}
  await unusedOutput(options.output);
  const env=await loadEnvironment(options.envFile),baseline=await loadWriter(options.baselineRoot);
  if(options.mode==='collect'){
    if(!options.backend)throw Error('EXISTING_HOSTED_PROBE_REQUIRED');
    if(!tasks.length)throw Error('NO_NEW_CASES_SELECTED');
    const endpoint=checkedBackend(options.backend);
    const browser=launchBrowser?await launchBrowser():await (await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH,'index.mjs')).href:'playwright')).chromium.launch({channel:'chrome',headless:true});
    const transport={mode:'normal_chrome_same_origin_hosted_probe',started_at:now(),site_origin:SITE_ORIGIN,credentials_persisted:false,requests:[]};
    try{
      const page=await browser.newPage();const response=await page.goto(SITE_ORIGIN,{waitUntil:'domcontentloaded',timeout:30000});
      if(response.status()!==200)throw Error('BROWSER_SITE_UNAVAILABLE');
      const supplierFetch=createBrowserProbeFetch(page,endpoint,{onRequest:request=>transport.requests.push({...request,at:now()})});
      const supplier=await import(pathToFileURL(resolve(options.baselineRoot,'lib/travel-suppliers.mjs')).href);
      const report=await collectSnapshots(tasks,env,{...baseline,...supplier,fetch:supplierFetch},{groups:['R5'],timeoutMs:options.timeoutMs,mode:'live',backendUrl:endpoint,onProgress:progress=>print(JSON.stringify(progress)),checkpoint:report=>json(resolve(options.output,'snapshots.json'),report,env)});
      report.collection_scope='explicit_correct_entity_module_collection_not_ui';report.baseline_commit=BASELINE_COMMIT;
      report.task_origin='Human-defined cases; no Coordinator output is used. Zifei branch address comes from the preserved v15 Search passage.';
      await json(resolve(options.output,'snapshots.json'),report,env);return report;
    }finally{transport.finished_at=now();await json(resolve(options.output,'browser-transport.json'),transport,env);await browser.close();}
  }
  const paths=[options.snapshot,...(options.extraSnapshot?[options.extraSnapshot]:[])],entries=[],provenance=[];
  for(const file of paths){const raw=await readFile(file,'utf8'),snapshot=validateReplay(JSON.parse(raw));entries.push(...snapshot.cases);provenance.push({file,sha256:hash(raw),captured_at:snapshot.captured_at});}
  const selected=entries.filter(entry=>!options.cases||options.cases.includes(entry.task.id));
  if(!selected.length||new Set(selected.map(entry=>entry.task.id)).size!==selected.length)throw Error('EMPTY_OR_DUPLICATE_CASES');
  const currentRoot=fileURLToPath(new URL('..',import.meta.url)),current=await loadWriter(currentRoot);
  const versions=[];
  if(options.versions.includes('baseline'))versions.push({label:'baseline-da9e4bd',writeEvidenceAnswer:baseline.writeEvidenceAnswer});
  if(options.versions.includes('new'))versions.push({label:'layer-two-working-tree',writeEvidenceAnswer:current.writeEvidenceAnswer});
  if(options.versions.includes('domain')){
    const routing={...await import('../lib/supplier-routing.mjs'),...await import('../lib/research-evidence.mjs')};
    versions.push({label:'layer-two-domain-frozen',writeEvidenceAnswer:current.writeEvidenceAnswer,prepareInput:input=>domainInput(input,routing)});
  }
  const code=await codeHashes([options.baselineRoot,currentRoot]);
  const result=await compareFrozen(selected,env,versions,{groups:options.groups,timeoutMs:options.timeoutMs,onProgress:progress=>print(JSON.stringify(progress)),checkpoint:report=>json(resolve(options.output,'comparison.json'),{...report,source_snapshots:provenance,code_sha256:code},env)});
  result.source_snapshots=provenance;result.code_sha256=code;
  result.code_sha256_after=await codeHashes([options.baselineRoot,currentRoot]);
  result.code_unchanged_during_run=JSON.stringify(result.code_sha256_after)===JSON.stringify(code);
  await json(resolve(options.output,'comparison.json'),result,env);await writeFile(resolve(options.output,'comparison.md'),comparisonMarkdown(result));
  print(JSON.stringify({stage:'complete',output:options.output,rows:result.rows.length,visible_model_requests:result.visible_model_requests}));return result;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(JSON.stringify({ok:false,code:/^[A-Z_]+$/.test(error?.message||'')?error.message:'LAYER_TWO_VERIFICATION_FAILED'}));process.exitCode=1;});
