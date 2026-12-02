// Explicit, real-provider smoke probe. Uses generated trips, never an account,
// location, saved itinerary or purchase. No recorded price is an expected value.
import {createTrip} from '../public/demo/trip.js';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const cases={
  resort:{city:'广州',question:'帮我看看长隆的票价，以及长隆有几个主题乐园，分别是玩什么的'},
  wildlife:{city:'广州',question:'长隆野生世界的门票多少钱，帮我核对12月3日成人票和旅游平台购票链接'},
  panda:{city:'成都',question:'帮我看看熊猫基地的票价，12月3日成人票多少钱，在哪里预订'},
  happy:{city:'成都',question:'成都欢乐谷12月3日的成人票多少钱，看看官网和旅游平台现在展示的价格与购票链接'},
  performance:{city:'成都',question:'宽窄巷子附近蜀风雅韵12月3日川剧演出几点开始，门票多少钱，帮我找购票页面'},
  holdout:{city:'上海',question:'上海迪士尼乐园12月3日成人一日票多少钱？帮我查官方和旅游平台当前的价格与购票链接'},
};
const key=process.argv[2]||'resort',spec=cases[key];
if(!spec)throw Error('Unknown case: '+key);
const base=process.env.DEMO_URL||'http://127.0.0.1:48624',out=resolve(process.env.EVIDENCE_DIR||'evidence/assistant-recovery/realtime-2026-12-02');
const trip=createTrip({city:spec.city,startDate:'2026-12-03',endDate:'2026-12-03',party:2});
const input={trip,question:spec.question,day:1,scope:{type:'day',day:1},memory:{revision:0,items:[],history:[],summary:[]},conversation_protocol:1};
const started=Date.now(),response=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(190000)});
const result=await response.json(),ms=Date.now()-started;
const summary={key,mode:'real HTTP/model/search/platform-page reads; generated trip; no account or saved-trip writes',status:response.status,ms,
  ok:result.ok,route:result.observability?.route,live_status:result.live_status,booking_entries:result.booking_entries,
  sources:result.sources?.map(s=>({label:s.label,url:s.url})),answer:result.answer,
  tools:result.observability?.trace?.filter(t=>t.stage==='conversation_tool'||t.stage==='live_information'||t.stage==='ticket_scope'),
  web:result.observability?.trace?.filter(t=>t.phase==='web_evidence')};
await mkdir(out,{recursive:true});const file=resolve(out,'live-'+key+'-'+Date.now()+'.json');
await writeFile(file,JSON.stringify({input,result,summary},null,2)+'\n');
console.log(JSON.stringify({file,...summary}));
if(!response.ok||result.ok===false)process.exitCode=1;
