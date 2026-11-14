// Bounded diagnostic comparison on frozen real POI and itinerary evidence.
// This is not a production fallback and cannot bypass the production Reviewer.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRuntime} from '../lib/agent-runtime.mjs';
const env={};for(const line of (await readFile('.env.local','utf8')).split('\n')){const i=line.indexOf('=');if(i>0&&!line.trim().startsWith('#'))env[line.slice(0,i).trim()]=line.slice(i+1).trim().replace(/^['"]|['"]$/g,'');}
const data=JSON.parse(await readFile('docs/verification/e03/data/results.json','utf8'));
const trip=JSON.parse(await readFile('docs/verification/e03/planning/original.json','utf8'));
const candidates=data.checks.find(x=>x.name==='budget80').places.map(p=>({provider_id:p.provider_id,name:p.name,kind:p.kind,category:p.category,rating:p.rating,average_spend:p.average_spend,tags:p.tags,relation:p.relation}));
const activities=trip.activities.map(a=>({...a,name:trip.place_refs[a.place].name,protected:!!a.locked}));
const dir='docs/verification/e03/comparison';await mkdir(dir,{recursive:true});const rows=[];
function cost(report,model){const r=model==='deepseek-v4-pro'?{hit:.022,miss:.66,out:1.98}:{hit:.003,miss:.15,out:.6},u=report.usage;return {currency:'USD',off_peak_estimate:(u.cache_hit_tokens*r.hit+(u.input_tokens-u.cache_hit_tokens)*r.miss+u.output_tokens*r.out)/1e6,peak_estimate:(u.cache_hit_tokens*r.hit+(u.input_tokens-u.cache_hit_tokens)*r.miss+u.output_tokens*r.out)*2/1e6};}
async function record(model,name,work){const run=createRuntime({...env,LLM_PROVIDER:'deepseek',DEEPSEEK_MODEL:model});let output,error;try{output=await work(run);}catch(e){error=e.message;}const report=run.finish();rows.push({model,name,output,error,...report,cost:cost(report,model)});await writeFile(dir+'/results.json',JSON.stringify({at:new Date().toISOString(),method:'Frozen real evidence; one run per variant. Diagnostic only; no statistical model ranking.',pricing_source:'https://api-docs.deepseek.com/quick_start/pricing/',pricing_checked:'2026-11-14',amap_calls:0,amap_cost:'not billed by this frozen-evidence comparison',rows},null,2));console.log(name,model,error||'ok',report.usage.model_calls,report.elapsed_ms);}
for(const model of ['deepseek-flash','deepseek-v4-pro']){
 for(const rich of [false,true])await record(model,rich?'rich-data-recommendation':'basic-poi-only',async run=>{
  const answer=await run.model('researcher',{question:'宽窄巷子附近人均80元以内的正餐和茶馆，帮我挑几家。不要甜品。',conditions:{budget:80,kinds:['restaurant','tea'],exclude_terms:['甜品']},anchor:{name:data.kuan.name},candidates:rich?candidates:[]});
  return {answer,valid_ids:(answer.selected||[]).every(s=>candidates.some(p=>p.provider_id===s.id)),selected_count:answer.selected?.length||0};
 });
 await record(model,'single-context-planner',async run=>{
  const answer=await run.model('planner',{question:'优化第一天顺序，保留全部景点、时长、固定首站。',operation:'reorder',day:trip.days[0],activities});
  return {answer,preserves_all:new Set(answer.order).size===activities.length&&activities.every(a=>answer.order.includes(a.id)),preserves_fixed:answer.order?.[0]===activities[0].id};
 });
 await record(model,'coordinator-planner-reviewer',async run=>{
  const question='帮我优化第一天排的各个景点顺序，保留全部景点和停留时间。';
  const task=await run.model('coordinator',{question,trip:{...trip,activities},active_day:1,selected:{name:'人民公园'},memory:{items:[],history:[]}});
  const answer=await run.model('planner',{question,operation:task.operation,day:trip.days[0],activities});
  const ordered=(answer.order||[]).map(id=>activities.find(a=>a.id===id)).filter(Boolean);
  const preserved=ordered.length===activities.length&&new Set(answer.order).size===activities.length;
  const review=await run.model('reviewer',{question,original:activities,candidate:ordered,program_errors:preserved?[]:['漏了原有景点'],note:'本项只测意图和完整性，没有路线数据，不得声称节省时间'});
  return {task,answer,review,preserves_all:preserved,correct_intent:task.intent==='optimize'&&task.day===1};
 });
 await record(model,'reviewer-rejects-injected-missing-stop',async run=>{
  const review=await run.model('reviewer',{question:'优化DAY1，保留全部景点',original:activities,candidate:activities.slice(0,-1),program_errors:['候选漏掉成都博物馆'],constraints:[]});
  return {review,rejected:review.pass===false};
 });
}
