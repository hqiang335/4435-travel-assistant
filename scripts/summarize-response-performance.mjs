// Descriptive distributions only. Keep failures out of success latency but
// alongside every denominator; do not silently turn errors into fast answers.
import {readFile,writeFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve('docs/verification/response-performance');
const quantile=(values,p)=>{const a=values.filter(Number.isFinite).sort((a,b)=>a-b);if(!a.length)return null;const i=(a.length-1)*p,lo=Math.floor(i);return +(a[lo]+(a[Math.ceil(i)]-a[lo])*(i-lo)).toFixed(3);};
const distribution=values=>({n:values.filter(Number.isFinite).length,p50:quantile(values,.5),p95:quantile(values,.95),min:quantile(values,0),max:quantile(values,1)});
const summarize=rows=>{
 const ok=rows.filter(r=>r.status==='ok'),observed=rows.filter(r=>r.observability),metrics={attempted:rows.length,completed:rows.filter(r=>r.status).length,ok:ok.length,failed:rows.filter(r=>r.status&&r.status!=='ok').length,
  first_status_seconds:distribution(rows.filter(r=>r.first_status_ms!=null).map(r=>r.first_status_ms/1000)),
  first_content_seconds:distribution(ok.filter(r=>r.first_content_ms!=null).map(r=>r.first_content_ms/1000)),
  complete_seconds:distribution(ok.map(r=>r.elapsed_ms/1000)),
  progressive_rows:ok.filter(r=>r.events?.some(e=>e.type==='answer'&&e.complete===false)).length,
  routes:[...new Set(observed.map(r=>r.observability.route||'unrecorded_baseline'))],
  usage_observed:observed.length,usage:{},evidence_cache:{observed:0,hits:0,misses:0},errors:rows.filter(r=>r.status&&r.status!=='ok').map(r=>({round:r.round,id:r.id,code:r.error?.code||r.status,reason:r.error?.diagnostics?.reason,message:r.error?.message,elapsed_ms:r.elapsed_ms}))};
 for(const key of ['model_calls','tool_calls','provider_calls','supplier_calls','web_calls','input_tokens','output_tokens','cache_hit_tokens'])metrics.usage[key]=distribution(observed.map(r=>r.observability.usage?.[key]));
 for(const row of observed){const cache=row.observability.evidence_cache;if(cache){metrics.evidence_cache.observed++;metrics.evidence_cache.hits+=cache.hits;metrics.evidence_cache.misses+=cache.misses;}}
 return metrics;
};
const report={generated_at:new Date().toISOString(),quantile:'Linear interpolation, index=(n-1)*p (type 7).',limitations:['Three observations per path. p95 is a descriptive sample tail, not an SLA.','Same hosted origin, deepseek-flash, itinerary date 2026-11-21 and party of two; sequential within each round.','Versions tested sequentially, not randomly interleaved; supplier contents and network conditions can vary.','Success latency excludes failed answers; all failed attempts remain counted and listed.','first_content excludes loading/progress; input/output tokens are model usage, cache_hit_tokens are provider prompt cache, evidence_cache is application raw-evidence reuse.','Desktop Chrome with mobile viewport is not a physical-device test.'],versions:{}};
for(const folder of ['baseline-v19-live','after-v20-live','after-v21-live','after-v22-live','after-v23-live']){
 const file=resolve(root,folder,'results.json');if(!await access(file).then(()=>true,()=>false))continue;
 const data=JSON.parse(await readFile(file,'utf8'));
 report.versions[folder]={label:data.label,source_file:folder+'/results.json',finished:Boolean(data.finished_at),started_at:data.started_at,finished_at:data.finished_at,overall:summarize(data.rows),cases:Object.fromEntries([...new Set(data.rows.map(r=>r.id))].map(id=>[id,summarize(data.rows.filter(r=>r.id===id))]))};
}
const recoveryFile=resolve(root,'transport-recovery-v23/results.json');
if(await access(recoveryFile).then(()=>true,()=>false)){
 const recovery=JSON.parse(await readFile(recoveryFile,'utf8'));
 report.recovery_observation={source:'transport-recovery-v23/results.json',separate_from_primary_comparison:true,...summarize(recovery.rows)};
}
await writeFile(resolve(root,'metrics.json'),JSON.stringify(report,null,2));
for(const [version,data] of Object.entries(report.versions)){
 console.log(version,JSON.stringify({ok:data.overall.ok,failed:data.overall.failed,progressive:data.overall.progressive_rows}));
 for(const [id,m] of Object.entries(data.cases))console.log(JSON.stringify({id,n:m.ok,errors:m.failed,first:m.first_content_seconds.p50,complete:m.complete_seconds.p50,p95:m.complete_seconds.p95,models:m.usage.model_calls.p50,input:m.usage.input_tokens.p50,web:m.usage.web_calls.p50,suppliers:m.usage.supplier_calls.p50,cache:m.evidence_cache.hits}));
}
