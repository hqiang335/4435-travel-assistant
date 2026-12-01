// Read-only live audit. No product configuration, source directory or prices are changed.
// --live is mandatory for network; every run keeps its original raw evidence.
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {resolve_places,get_place_details} from '../lib/place-service.mjs';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';

const args=process.argv.slice(2),arg=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const date=arg('--date','2026-11-18'),directory=resolve(arg('--output','docs/verification/attraction-generalization-2026-11-18'));
const seeds=[
  {id:'summer-palace',city:'北京',query:'颐和园'},
  {id:'disney',city:'上海',query:'上海迪士尼乐园'},
  {id:'hongshan',city:'南京',query:'红山森林动物园'},
  {id:'suzhou-museum',city:'苏州',query:'苏州博物馆'},
  {id:'xiaohe',city:'杭州',query:'小河直街'},
];
const questions=[['ticket','票价信息'],['reservation','需要预约吗？提前几天、通过什么渠道预约？'],['activities',`${date}有哪些活动或展览？请注明日期和地点。`]];
if(!args.includes('--live')){console.log(JSON.stringify({network_requests:0,date,seeds,questions}));process.exit(0);}
const env={...process.env};
for(const line of (await fs.readFile('.env.local','utf8')).split('\n')){const m=/^([A-Z_0-9]+)=(.*)$/.exec(line);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}
const secrets=Object.entries(env).filter(([k,v])=>/KEY|TOKEN|SECRET/.test(k)&&v?.length>5).map(([,v])=>v);
function sanitize(value){return JSON.parse(JSON.stringify(value,(key,v)=>{
  if(key==='evidence_session')return '[session omitted]';
  if(typeof v!=='string')return v;if(v.startsWith('data:image/'))return '[image bytes omitted]';
  for(const s of secrets)v=v.split(s).join('[REDACTED]');return v;
}));}
await fs.mkdir(directory,{recursive:true});
const write=async(name,data)=>fs.writeFile(resolve(directory,name),JSON.stringify(sanitize(data),null,2)+'\n',{flag:'wx'});
if(args.includes('--discover')){
  for(const seed of seeds){
    const name=seed.id+'-discovery.json';if(await fs.access(resolve(directory,name)).then(()=>true,()=>false))continue;
    const start=Date.now(),found=await resolve_places({city:seed.city,text:seed.query},env,fetch);
    const candidates=found.candidates||[];await write(name,{seed,elapsed_ms:Date.now()-start,...found});
    console.log(JSON.stringify({seed,candidates:candidates.map(p=>({provider_id:p.provider_id,name:p.name,address:p.address,website:p.website}))}));
  }
  process.exit(0);
}
const manifest=JSON.parse(await fs.readFile(resolve(directory,'cases.json'),'utf8'));
const selection=arg('--cases','').split(',').filter(Boolean),tasks=manifest.flatMap(p=>questions.map(([topic,question])=>({...p,topic,question,id:p.id+'-'+topic}))).filter(t=>!selection.length||selection.includes(t.id));
const commit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
async function run(task){
  const filename=task.id+'.json';if(await fs.access(resolve(directory,filename)).then(()=>true,()=>false)){console.log(task.id+' evidence preserved');return;}
  const row={mode:args.includes('--online')?'live_deployed_api':'live_local_full_assistant',implementation_commit:commit,task,visit_date:date,started_at:new Date().toISOString(),calls:[],progress:[],phases:[]};
  const transport=kind=>async(url,opts={})=>{
    const at=Date.now(),call={kind,url};if(opts.body){try{call.request=JSON.parse(opts.body);}catch{}}
    try{const response=await fetch(url,opts);call.status=response.status;const type=response.headers.get('content-type')||'';
      if(type.includes('json'))call.response=await response.clone().json();else if(type.includes('text'))call.response_text=await response.clone().text();else call.response_bytes=(await response.clone().arrayBuffer()).byteLength;return response;
    }catch(e){call.error={name:e.name,message:e.message};throw e;}finally{call.ms=Date.now()-at;row.calls.push(call);}
  };
  const trip=createTrip({city:task.city,startDate:date,endDate:date,party:2});
  const input={question:task.question,trip,day:1,scope:{type:'place',place_id:task.provider_id,name:task.name},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[],exclude_ids:[],conversation_id:'audit-'+task.id+'-'+Date.now()};
  row.input=input;const started=Date.now();
  try{
    if(args.includes('--online')){
      row.endpoint='https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site/api/assistant';
      const response=await fetch(row.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(input),signal:AbortSignal.timeout(65000)});
      row.http_status=response.status;
      row.content_type=response.headers.get('content-type');
      if(!row.content_type?.includes('application/x-ndjson')){
        const body=await response.text();
        if(row.content_type?.includes('application/json'))row.result=JSON.parse(body);
        else row.error={message:'Non-JSON response',body_preview:body.slice(0,300)};
      }
      else{
        const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
        const accept=line=>{if(!line.trim())return;const event=JSON.parse(line),ms=Date.now()-started;
          if(event.type==='result')row.result=event.result;
          if(event.type==='error')row.error={message:event.message,code:event.code};
          if((event.type==='answer'&&event.answer||event.type==='result'&&event.result?.answer)&&row.first_answer_ms===undefined)row.first_answer_ms=ms;
          if(event.type==='progress'){if(row.first_progress_ms===undefined)row.first_progress_ms=ms;row.progress.push({ms,event});}
        };
        while(true){const {done,value}=await reader.read();pending+=decoder.decode(value,{stream:!done});const lines=pending.split('\n');pending=lines.pop();lines.forEach(accept);if(done){accept(pending);break;}}
      }
    }else row.result=await answerTravelQuestion(input,env,{providerFetch:transport('map'),webFetch:transport('web'),modelFetch:transport('model'),signal:AbortSignal.timeout(65000),report:message=>row.progress.push(message),onResearchResult:r=>{row.retrieval=r;},onResearchPhase:p=>row.phases.push(p)});
  }catch(e){row.error={name:e.name,message:e.message,code:e.code,observability:e.observability};}
  row.total_ms=Date.now()-started;await write(filename,row);
  console.log(JSON.stringify(sanitize({id:task.id,total_ms:row.total_ms,error:row.error?.message,answer:row.result?.answer,source_count:row.result?.sources?.length,usage:row.result?.observability?.usage})));
}
// Two bounded workers avoid turning the audit into a provider load test.
let index=0;await Promise.all(Array.from({length:Math.min(2,tasks.length)},async()=>{while(index<tasks.length){const task=tasks[index++];await run(task);}}));
if(args.includes('--details'))for(const place of manifest){const name=place.id+'-detail.json';if(!await fs.access(resolve(directory,name)).then(()=>true,()=>false))await write(name,await get_place_details(place,env,fetch));}
