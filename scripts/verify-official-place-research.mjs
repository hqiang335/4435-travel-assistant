// Live only with --live. Captures actual transports; no generated answers,
// supplier stubs or retries. The output directory is append-only per case.
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2),arg=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const places=[{id:'happy',provider:'amap',provider_id:'B001C80821',name:'成都欢乐谷',city:'成都'},
  {id:'panda',provider:'amap',provider_id:'B001C7WE5S',name:'成都大熊猫繁育研究基地',city:'成都'},
  {id:'museum',provider:'amap',provider_id:'B001C7Y7I2',name:'四川博物院',city:'成都'}];
const visit_date=arg('--visit-date','2026-11-18');
const topics=[
  {id:'ticket',question:`${visit_date}普通成人单次票价与优惠票种；区分官网公布价、当日可售价和余票。`},
  {id:'reservation',question:`${visit_date}预约购票渠道、提前天数、实名要求、入园时段及免预约例外。`},
  {id:'events',question:`${visit_date}仍有效的活动、展览或演出，给名称、日期和场地；排除已结束活动。`},
];
const cases=places.flatMap(place=>topics.map(topic=>({id:place.id+'-'+topic.id,place,...topic,case_id:place.id+'-'+topic.id})));
if(!args.includes('--live')){console.log(JSON.stringify({mode:'plan',network_requests:0,cases:cases.map(c=>({id:c.case_id,place:c.place.name,question:c.question}))},null,2));process.exit(0);}
const env={...process.env};
for(const line of (await readFile(resolve('.env.local'),'utf8')).split('\n')){const m=line.match(/^([A-Z_0-9]+)=(.*)$/);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}
const secrets=Object.entries(env).filter(([key,value])=>/KEY|TOKEN|SECRET/.test(key)&&value?.length>5).map(([,value])=>value);
const clean=value=>JSON.parse(JSON.stringify(value,(key,v)=>{
  if(key==='reasoning_content')return v?'[reasoning omitted]':v;
  if(typeof v==='string'){
    if(v.startsWith('data:image/'))return '[image bytes omitted; sha256='+createHash('sha256').update(v).digest('hex')+']';
    for(const secret of secrets)v=v.split(secret).join('[REDACTED]');
  }return v;
}));
const mode=arg('--mode','answer'),arm=arg('--arm','new'),root=resolve(arg('--module-root','.'));
const directory=resolve(arg('--output','docs/verification/official-place-research/'+arm));await mkdir(directory,{recursive:true});
const {researchPlace}=await import(pathToFileURL(resolve(root,'lib/place-research.mjs')));
const {answerPlaceQuestion}=await import(pathToFileURL(resolve(root,'lib/place-assistant.mjs')));
const {configuredTravelSuppliers}=await import(pathToFileURL(resolve(root,'lib/travel-suppliers.mjs')));
const selected=arg('--cases','').split(',').filter(Boolean),concurrency=Math.min(2,Math.max(1,Number(arg('--concurrency','1'))));
const jobs=cases.filter(c=>!selected.length||selected.includes(c.case_id));
let next=0;
await Promise.all(Array.from({length:concurrency},async()=>{
  while(next<jobs.length){const item=jobs[next++],id=item.case_id,path=resolve(directory,id+'.json');
    if(await access(path).then(()=>true,()=>false)){console.log(JSON.stringify({id,status:'existing evidence preserved'}));continue;}
    const started=Date.now(),row={id,arm,mode:mode==='retrieval'?'live_retrieval_only':'live_place_backend',started_at:new Date().toISOString(),visit_date,question:item.question,place:item.place,
      configured_suppliers:configuredTravelSuppliers(env),calls:[],phases:[],progress:[],official_events:[],limits:'Real local backend modules and network. No browser rendering, hosted routing or Coordinator overhead. No retries.'};
    console.log(JSON.stringify({id,arm,status:'started'}));
    const transport=kind=>async(url,opts={})=>{
      const at=Date.now(),call={kind,url,method:opts.method||'GET',started_ms:at-started};
      if(opts.body){try{call.request=JSON.parse(opts.body);}catch{call.request='[non-JSON omitted]';}}
      try{
        const response=await fetch(url,opts),copy=response.clone();call.http_status=response.status;call.content_type=response.headers.get('content-type');
        if(/json/.test(call.content_type||''))call.response=await copy.json();
        else if(/text\/html/.test(call.content_type||''))call.response_text=await copy.text();
        else {const bytes=new Uint8Array(await copy.arrayBuffer());call.response_bytes=bytes.length;call.response_sha256=createHash('sha256').update(bytes).digest('hex');}
        return response;
      }catch(error){call.error={name:error.name,code:error.code,message:error.message};throw error;}
      finally{call.milliseconds=Date.now()-at;row.calls.push(call);}
    };
    const options={signal:AbortSignal.timeout(150000),webFetch:transport('web'),modelFetch:transport('model'),providerFetch:transport('map'),supplierFetch:transport('supplier'),
      report:message=>row.progress.push({at_ms:Date.now()-started,message}),onResearchPhase:phase=>row.phases.push(phase),onOfficialEvent:event=>row.official_events.push(event),
      onWriterInput:input=>row.writer_input=input,onWriterFailure:failure=>row.writer_failure=failure,
      onReviewFailure:failure=>{row.review_failures??=[];row.review_failures.push(failure);},onResearchResult:result=>row.retrieval=result,
      onResearchEvidence:(evidence,{phase})=>{if(phase==='final')row.evidence=evidence;},visit_date};
    try{
      row.result=mode==='retrieval'?await researchPlace(item.place,item.question,env,options):await answerPlaceQuestion({city:item.place.city,provider_id:item.place.provider_id,question:item.question,visit_date},env,options);
      row.status='ok';
    }catch(error){row.status='error';row.error={name:error.name,code:error.code,message:error.message,diagnostics:error.diagnostics};}
    row.total_ms=Date.now()-started;await writeFile(path,JSON.stringify(clean(row),null,2)+'\n');
    console.log(JSON.stringify({id,arm,status:row.status,total_ms:row.total_ms,calls:row.calls.map(c=>({kind:c.kind,status:c.http_status,ms:c.milliseconds})),error:row.error?.code}));
  }
}));
