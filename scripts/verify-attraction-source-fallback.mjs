// Explicit --live only; preserves failures and never overwrites an earlier run.
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {answerPlaceQuestion} from '../lib/place-assistant.mjs';
import {researchPlace} from '../lib/place-research.mjs';
const args=process.argv.slice(2),arg=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const cases=[['zoo','B001C8MXRO','票价信息'],['happy','B001C80821','欢乐谷票价'],['panda','B001C7WE5S','票价信息'],['museum','B001C7Y7I2','票价信息'],['panda-reservation','B001C7WE5S','需要预约吗'],['museum-events','B001C7Y7I2','2026年11月18日有哪些展览活动']];
if(!args.includes('--live')){console.log(JSON.stringify({network_requests:0,cases}));process.exit(0);}
const env={...process.env};for(const line of (await fs.readFile('.env.local','utf8')).split('\n')){const m=line.match(/^([A-Z_0-9]+)=(.*)$/);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');}
const secrets=Object.entries(env).filter(([k,v])=>/KEY|TOKEN|SECRET/.test(k)&&v?.length>5).map(([,v])=>v);
const clean=value=>JSON.parse(JSON.stringify(value,(_key,v)=>{if(typeof v!=='string')return v;if(v.startsWith('data:image/'))return '[image data omitted]';for(const secret of secrets)v=v.split(secret).join('[REDACTED]');return v;}));
const directory=resolve(arg('--output','docs/verification/attraction-source-fallback/platform-first'));await fs.mkdir(directory,{recursive:true});
const selected=arg('--cases','').split(',').filter(Boolean);
for(const [id,provider_id,question] of cases.filter(c=>!selected.length||selected.includes(c[0]))){
  const path=resolve(directory,id+'.json');if(await fs.access(path).then(()=>true,()=>false)){console.log(id+' evidence preserved');continue;}
  const started=Date.now(),row={mode:'live_local_backend',id,question,visit_date:'2026-11-18',started_at:new Date().toISOString(),calls:[],phases:[],progress:[]};
  const transport=kind=>async(url,opts={})=>{const at=Date.now(),c={kind,url};if(opts.body){try{c.request=JSON.parse(opts.body);}catch{}}
    try{const response=await fetch(url,opts);c.status=response.status;const type=response.headers.get('content-type')||'';
      if(type.includes('json'))c.response=await response.clone().json();else if(type.includes('text'))c.response_text=await response.clone().text();else c.response_bytes=(await response.clone().arrayBuffer()).byteLength;return response;
    }catch(e){c.error=e.message;throw e;}finally{c.ms=Date.now()-at;row.calls.push(c);}};
  try{row.result=await answerPlaceQuestion({city:'成都',provider_id,question,visit_date:row.visit_date},env,{webFetch:transport('web'),modelFetch:transport('model'),providerFetch:transport('map'),signal:AbortSignal.timeout(65000),report:message=>row.progress.push(message),onResearchResult:value=>row.retrieval=value,onResearchPhase:p=>row.phases.push(p)});}catch(e){row.error={message:e.message,code:e.code};}
  row.total_ms=Date.now()-started;await fs.writeFile(path,JSON.stringify(clean(row),null,2)+'\n');console.log(JSON.stringify(clean({id,total_ms:row.total_ms,error:row.error,answer:row.result?.answer,calls:row.calls.map(c=>({kind:c.kind,url:c.url,ms:c.ms}))})));
}
if(!selected.length||selected.includes('without-website')){
  const path=resolve(directory,'without-website.json');if(!await fs.access(path).then(()=>true,()=>false)){
    const start=Date.now(),calls=[],place={name:'成都动物园',city:'成都',website:null};
    const articles=await researchPlace(place,'票价信息',env,{officialDirectory:[],visit_date:'2026-11-18',webFetch:async(url,opts)=>{calls.push({url,request:JSON.parse(opts.body)});return fetch(url,opts);},signal:AbortSignal.timeout(20000)});
    await fs.writeFile(path,JSON.stringify({mode:'live_network_with_website_configuration_removed',limits:'This tests missing configuration, not a claim that the venue has no website.',place,articles,calls,total_ms:Date.now()-start},null,2)+'\n');console.log(JSON.stringify({id:'without-website',total_ms:Date.now()-start,articles:articles.length,calls:calls.length}));
  }
}
