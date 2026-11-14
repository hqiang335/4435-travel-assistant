// A bounded same-evidence check of the answer writer. App end-to-end traces are recorded separately.
import { readFile, writeFile } from 'node:fs/promises';
import { modelConfig } from '../lib/place-assistant.mjs';
import { get_place_details } from '../lib/place-service.mjs';
import { researchPlace, researchInstructions } from '../lib/place-research.mjs';
import { getOfficialPlaceFacts } from '../lib/place-content.mjs';

if (!process.argv.includes('--live')) { console.log('Use --live for sixteen model replies and three place snapshots.'); process.exit(0); }
const env={...process.env};
for(const raw of (await readFile('.env.local','utf8')).split('\n')){
 const i=raw.indexOf('=');
 if(i>0 && !raw.trimStart().startsWith('#')) env[raw.slice(0,i).trim()]=raw.slice(i+1).trim().replace(/^['"]|['"]$/g,'');
}
const config=modelConfig({...env,LLM_PROVIDER:'deepseek'});
const places=[];
for(const [city,id] of [['成都','B0FFH4YYGC'],['杭州','B023B0253E'],['成都','B001C8O6WT']]){
 const res=await get_place_details({city,provider_id:id},env);
 if(!res.ok)throw Error('Place snapshot failed');
 places.push(res.place); await new Promise(r=>setTimeout(r,700));
}
const routeTrace=JSON.parse(await readFile('docs/verification/e02-product/round2-turns.json','utf8')).turns.at(-1).pois;
const tasks=[
 {p:places[0],q:'鹤鸣茶社值得为什么体验留一站？',topic:'竹椅 盖碗茶 现场'},
 {p:places[0],q:'半小时以内往返，可以去哪一个地方？',routes:routeTrace},
 {p:places[1],q:'11月在这里可以看什么？',topic:'曲院风荷 秋季 水杉 残荷'},
 {p:places[2],q:'四个人今晚一定要提前订座吗？',topic:'同店 订位 规则'},
];
const snapshots=[];
for(const t of tasks){
 const p=t.p;
 const core={id:'amap-place',name:p.name,city:p.city,category:p.category,address:p.address,average:p.average_spend,phone:p.phone,hours:p.opening_hours};
 const extra=t.routes ? t.routes.map((r,i)=>({...r,source:'near-'+(i+1)})) : (await researchPlace(p,t.topic,env)).map(a=>({source:a.id,title:a.label,day:a.published_at,body:a.passage}));
 const vetted=getOfficialPlaceFacts({provider_id:p.provider_id,city:p.city});
 if (vetted.summary) extra.push(vetted.summary,...vetted.facts);
 snapshots.push({question:t.q,core,extra});
}
const results=[];
for(const snapshot of snapshots)for(const variant of ['details','expanded'])for(const model of ['deepseek-flash','deepseek-v4-pro']){
 const started=Date.now();
 const r=await fetch(config.baseURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+config.apiKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),
  body:JSON.stringify({model,thinking:{type:'disabled'},max_tokens:400,messages:[{role:'system',content:researchInstructions+' 已经完成查询。只引用随消息提供的资料。'},{role:'user',content:JSON.stringify({question:snapshot.question,place:snapshot.core,evidence:variant==='expanded'?snapshot.extra:[]})}]})});
 if(!r.ok) throw Error('Reply HTTP '+r.status);
 const b=await r.json();results.push({question:snapshot.question,variant,model,answer:b.choices[0].message.content,ms:Date.now()-started,tokens:b.usage.total_tokens});
 console.log(results.length,model,variant);
}
await writeFile('docs/verification/e02-product/evidence-comparison.json',JSON.stringify({protocol:'Four questions × two actual models × two evidence sets. Fixed snapshots per question. Answer writer only; no agent tool choice. 400-token output cap, thinking disabled. No independent blind rater.',samples:snapshots.map(x=>({question:x.question,name:x.core.name,extraFacts:x.extra.length})),results},null,2));
