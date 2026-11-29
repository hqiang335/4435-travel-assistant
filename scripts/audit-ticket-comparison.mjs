// Compare the normal chat entry in two isolated runtime trees. Historical transport never falls back to the network.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';

const args=process.argv.slice(2);
function arg(key, fallback) {const i=args.indexOf('--'+key);return i<0?fallback:args[i+1];}
const mode=arg('mode'),runtime=resolve(arg('runtime','.')),out=resolve(arg('out')),suite=arg('revision','baseline');
if(!['history','live'].includes(mode)||!['baseline','candidate'].includes(suite))throw Error('Invalid mode or revision');
const load=async path=>JSON.parse(await fs.readFile(path,'utf8'));
const moduleFile=async name=>import(pathToFileURL(join(runtime,name)));
const {answerTravelQuestion}=await moduleFile('lib/travel-assistant.mjs');
const {normalizePlace}=await moduleFile('lib/place-service.mjs');
const {attractionBlocks}=await moduleFile('lib/attraction-web-research.mjs');
const {createTrip}=await moduleFile('public/demo/trip.js');
const env=mode==='history'?{DEEPSEEK_API_KEY:'offline-model',AMAP_WEB_SERVICE_KEY:'offline-map'}:{...process.env};
if(mode==='live'){
  for(const line of (await fs.readFile(arg('env-file'),'utf8')).split('\n')){
    const match=/^([A-Z_0-9]+)=(.*)$/.exec(line);
    if(match&&!Object.hasOwn(env,match[1]))env[match[1]]=match[2].trim().replace(/^['"]|['"]$/g,'');
  }
}
env.DEEPSEEK_REASONING_EFFORT='off';
const secrets=Object.entries(env).filter(([k,v])=>/KEY|TOKEN|SECRET|PASSWORD/.test(k)&&v?.length>5).map(([,v])=>v);
const fingerprint=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value??null)).digest('hex');
function safeUrl(value) {
  try{const u=new URL(value);u.hash='';u.username='';u.password='';for(const key of [...u.searchParams.keys()])if(/^(?:key|token|signature|sig|session|sid|userinfo|userid|openid|password|auth|access_token|api_key|jscode|fromUser)$/i.test(key))u.searchParams.delete(key);u.searchParams.sort();return u.href;}catch{return '';}
}
function redact(text) {
  let s=String(text??'');for(const secret of secrets)s=s.replaceAll(secret,'[redacted]');
  return s.replace(/(?:Bearer\s+|sk-)[A-Za-z0-9_.-]{12,}/gi,'[credential]').replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g,'[mobile]');
}
function safe(value){
  return JSON.parse(JSON.stringify(value,(key,v)=>{
    if(/^(reasoning_content|reasoning|analysis|system_fingerprint|evidence_session|cookie|authorization|api_key|token)$/i.test(key))return undefined;
    if(typeof v==='string'){if(/^https?:\/\/\S+$/.test(v))return safeUrl(v);return redact(v);}
    return v;
  }));
}
const clock=Date;
const transportKey=(kind,url,body)=>kind+' '+safeUrl(url)+' '+fingerprint(kind==='web'&&body?.url?{...body,url:safeUrl(body.url)}:body??null);
const archiveRoot=arg('five-archive'),chimelongRoot=arg('chimelong-archive');
await fs.mkdir(out,{recursive:true});
const pastSources=mode==='history'?await load(join(archiveRoot,'cases.json')):[];
const allTasks=mode==='history'?[...pastSources,{id:'chimelong',city:'广州',name:'广州长隆旅游度假区',provider_id:'B0FFFYPEE9'}]:await load(arg('cases'));
const tasks=allTasks.filter(t=>!arg('only')||arg('only').split(',').includes(t.case_id||t.id));
const replayPolicy=arg('replay-policy','strict');
if(!['strict','phase'].includes(replayPolicy))throw Error('Invalid replay policy');
const realFetch=globalThis.fetch;
let browser;
let browserRead;
if(mode==='live'&&arg('browser-module')){
  const {chromium}=await import(pathToFileURL(resolve(arg('browser-module'))));
  const {publicCalendarReader}=await import('../services/ticket-calendar/reader.mjs');
  browserRead=async(task,options)=>{
    browser??=await chromium.launch({executablePath:arg('chromium'),headless:true,args:['--disable-background-networking','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
    return publicCalendarReader(browser)(task,options);
  };
}
async function archive(task){
  if(task.id!=='chimelong'){
    const r=await load(join(archiveRoot,task.id+'-ticket.json'));
    return {rows:r.calls.map(c=>({...c,body:c.response,text:c.response_text})),input:r.input,visit_date:r.visit_date,asOf:r.started_at,answer:r.result?.answer};
  }
  const f=await load(join(chimelongRoot,'external-fixture-2026-11-26.json'));
  const log=(await load(join(chimelongRoot,'product-evidence.json'))).live['live-off'];
  return {rows:f.rows,visit_date:f.visit_date,asOf:log.started_at,answer:log.answer};
}
function basicInput(task,visitDate) {
  return {question:task.question||'票价信息',trip:createTrip({city:task.city,startDate:visitDate,endDate:visitDate,party:task.party_size||2}),day:1,
    scope:task.provider_id?{type:'place',place_id:task.provider_id,name:task.name}:{type:'day',day:1},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[],exclude_ids:[],conversation_id:'ticket-audit-'+task.id};
}
function candidateSummary(row){
  const content=String(row.content||'');
  return {title:row.title,url:safeUrl(row.url),characters:content.length,body_sha256:fingerprint(content),
    excerpt:content.slice(0,180),amount_hints:(content.match(/(?:HK\$|RMB|[¥￥])\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:元|港币)|免费(?:开放|参观)/g)||[]).slice(0,10),truncated:row.truncated??null};
}
async function run(task){
  const id=task.case_id||task.id,file=join(out,suite+'-'+id+'.json');
  try{await fs.access(file);console.log('preserved',suite,id);return;}catch{}
  const calls=[],events=[],suppliers=[],pages=[],articles=[],catalogs=[],evidence=[],writers=[],misses=[],phases=[],fixtures=new Map();let currentMap;
  const history=mode==='history'?await archive(task):null;
  const asOf=history?new clock(new clock(history.asOf).getTime()+8*3600000).toISOString().slice(0,10):new clock(clock.now()+8*3600000).toISOString().slice(0,10);
  const visitDate=history?.visit_date||task.visit_date;
  if(mode==='live'&&(!(visitDate>asOf)||task.sale_verified!==true))throw Error('Live requires independently verified future sale date: '+id);
  for(const c of history?.rows||[]){const k=transportKey(c.kind,c.url,c.request);const q=fixtures.get(k)||[];q.push(c);fixtures.set(k,q);}
  if(history){
    const offset=new clock(history.asOf).getTime()-clock.now();
    globalThis.Date=class extends clock{constructor(...values){super(...(values.length?values:[clock.now()+offset]));}static now(){return clock.now()+offset;}};
    globalThis.fetch=async()=>{throw Error('HISTORICAL_NETWORK_DISABLED');};
  }
  const servedStage=new Set();
  function transport(kind){return async(url,options={})=>{
    const raw=String(url),start=clock.now();let body;
    if(options.body){try{body=JSON.parse(options.body);}catch{}}
    const tool=new URL(raw).pathname.split('/').pop();
    const row={n:calls.length+1,kind,tool,url:safeUrl(raw),start_ms:start-started,input:kind==='model'?{model:body?.model,role_prompt_hash:fingerprint(body?.messages?.[0]?.content),visible_context_hash:fingerprint(body?.messages?.at(-1)?.content),schema:body?.response_format,tools:body?.tools?.map(t=>t.function?.name)}:body||null};
    calls.push(row);
    try{
      let response;
      if(history){
        const key=transportKey(kind,raw,body);
        let record=fixtures.get(key)?.shift();
        if(!record&&replayPolicy==='phase'&&kind==='web'&&tool==='search'){
          const stage=body.query.includes('site:')?'platform':'general';
          if(!servedStage.has(stage)){
            servedStage.add(stage);
            record=history.rows.find(r=>r.kind==='web'&&new URL(r.url).pathname.endsWith('/search')&&r.request?.query?.includes('site:')===(stage==='platform'));
            if(record)row.search_response_reused_from={query:record.request.query,stage};
          }
        }
        if(!record){row.fixture_miss=true;misses.push({kind,tool,query:body?.query,url:safeUrl(body?.url||raw)});throw Error('FROZEN_FIXTURE_MISS');}
        const t=record.contentType||(record.text?.trimStart().startsWith('data:')?'text/event-stream':'application/json');
        response=new Response(record.text??JSON.stringify(record.body??{}),{status:record.status||200,headers:{'content-type':t}});
      }else response=await realFetch(url,options);
      row.status=response.status;
      if(kind==='map'||kind==='web'){
        const clone=response.clone(),type=clone.headers.get('content-type')||'';
        let data={};if(type.includes('json')){try{data=await clone.json();}catch{}}
        else if(type.includes('text')){const text=await clone.text();data={content:text};}
        if(kind==='map'){row.return=(data.pois||[]).map(p=>({id:p.id,name:p.name,city:p.cityname,address:p.address,has_website:!!p.website}));if(tool==='detail'&&data.pois?.[0])currentMap=normalizePlace(data.pois[0],task.city);}
        else if(Array.isArray(data.results)){row.return=data.results.map(candidateSummary);data.results.forEach(p=>pages.push({call:row.n,...p}));}
        else if(data.content){const p={...data,url:body?.url||raw};row.return=candidateSummary(p);pages.push({call:row.n,...p});}
        else row.return={error:data.error?.type||data.error?.message||data.code,content_type:type};
      }
      return response;
    }catch(e){row.error=String(e.cause?.code||e.message);throw e;}finally{row.ms=clock.now()-start;}
  };}
  const started=clock.now();
  let input=history?.input||basicInput(task,visitDate),result,error;
  try{
    result=await answerTravelQuestion(input,env,{providerFetch:transport('map'),webFetch:transport('web'),modelFetch:transport('model'),supplierFetch:transport('supplier'),
      onSupplierResult:r=>suppliers.push({provider:r.provider,tool:r.tool,status:r.status,error:r.error?.code,request:r.request_context?.question,topics:r.request_context?.topics,request_count:r.metrics?.requests,elapsed_ms:r.metrics?.elapsed_ms,text:r.content?.text?.slice(0,1800),sources:r.sources?.map(s=>({url:s.url,title:s.title})),missing_fields:r.missing_fields}),
      ...(history?{supplierResults:[],as_of_date:asOf}:{}),signal:AbortSignal.timeout(90000),
      ...(browserRead?{readTicketCalendar:async(target,options)=>{
        const at=clock.now();const record={n:calls.length+1,kind:'browser',tool:'select_date',url:safeUrl(target.url),input:target,start_ms:at-started};
        calls.push(record);try{const response=await browserRead(target,options);record.return=response;return response;}finally{record.ms=clock.now()-at;}
      }}:{}),
      onWebResearchEvent:e=>events.push(e),onResearchPhase:p=>phases.push(p),onResearchResult:r=>articles.push(...(r.articles||[])),
      onResearchEvidence:(e,p)=>evidence.push({phase:p.phase,claims:e.claims?.map(c=>({id:c.id||c.claim_id,text:c.text||c.value,source_id:c.source_id})),excluded:e.excluded,gaps:e.gaps,source_ids:e.sources?.map(s=>s.id)}),
      onTicketCatalog:c=>catalogs.push(c),
      onWriterInput:v=>{const ctx=JSON.parse(v.messages[1].content);writers.push({question:ctx.question,visit_date:ctx.visit_date,source_ids:ctx.sources?.map(s=>s.id),evidence_groups:ctx.material_selection,context_keys:Object.keys(ctx)});}
    });
  }catch(e){error={message:e.message,code:e.code,trace:e.observability?.trace};}
  const place=currentMap||{city:task.city,name:task.name};
  const diagnostics=pages.map(p=>{let blocks=[];try{blocks=attractionBlocks(p,place,['ticket'],visitDate);}catch{}return {call:p.call,title:p.title,url:safeUrl(p.url),parsed_in_isolation:blocks.map(b=>({text:b.text,product:b.product_name,currency:b.currency})),accepted_article_url:articles.some(a=>safeUrl(a.url)===safeUrl(p.url))};});
  const log=safe({id,suite,mode,replay_policy:history?replayPolicy:null,as_of:asOf,visit_date:visitDate,input:{question:input.question,scope:input.scope,party_size:input.trip.party},city:task.city,name:task.name,started_at:new clock(started).toISOString(),elapsed_ms:clock.now()-started,
    calls,events,suppliers,phases,fixture_misses:misses,raw_archive_answer:history?.answer,answer:result?.answer,error,trace:result?.observability,writer:result?.writer_trace,writer_inputs:writers,evidence,catalogs,
    articles:articles.map(a=>({id:a.id,url:a.url,entity:a.entity_name,label:a.label,blocks:a.evidence_blocks?.map(b=>({text:b.text,product:b.product_name,selected_date:b.selected_date,currency:b.currency}))})),sources:result?.sources,diagnostics});
  globalThis.Date=clock;globalThis.fetch=realFetch;
  await fs.writeFile(file,JSON.stringify(log,null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({suite,id,mode,ms:log.elapsed_ms,requests:calls.length,articles:articles.length,rows:catalogs.at(-1)?.entries?.length,misses:misses.length,error:error?.message}));
}
try{for(const task of tasks)await run(task);}finally{if(browser)await browser.close();}
