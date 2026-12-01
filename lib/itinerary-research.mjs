import {collectSupplierEvidence} from './assistant-research.mjs';
import {publicHttpsUrl} from './official-sources.mjs';
import {namedLinks} from '../public/demo/markdown-links.js';
import {relevantClauses} from './writer-materials.mjs';

const compact=value=>String(value??'').normalize('NFKC').replace(/[\s*_]/g,'');
const guideTopics='建议游玩时长 游览时间 参观多久 半天 小时 分钟 推荐游览时段';
const labels={flyai:'飞猪',meituan:'美团'};
export const blankBrief=()=>({updates:[],order:[],timing:[],sources:[],blocks:[],notes:[]});

function numeral(value){
  const digits='零一二三四五六七八九', digit=c=>digits.indexOf(c==='两'?'二':c);
  let total=0,n=0;
  for(const c of value){if(c==='十'||c==='百'){total+=(n||1)*(c==='十'?10:100);n=0;}else n=digit(c);}
  return String(total+n);
}
function visibleGuide(text){
  let plain=text;
  for(const link of namedLinks(text).reverse())plain=plain.slice(0,link.start)+link.label+plain.slice(link.end);
  return plain;
}
function durationRanges(quote){
  const text=compact(quote).replace(/(?<=\d)h(?:ours?)?\b/ig,'小时').replace(/(?<=\d)min(?:utes?)?\b/ig,'分钟').replace(/[零一二两三四五六七八九十百]+/g,numeral)
    .replace(/(\d+(?:\.\d+)?)个?半小时/g,(_,h)=>String(Number(h)+0.5)+'小时').replace(/半个?小时/g,'0.5小时')
    .replace(/(\d+(?:\.\d+)?)个?小时(?:又|零)?(\d+)分(?:钟)?/g,(_,h,m)=>String(Number(h)*60+Number(m))+'分钟');
  const ranges=[];
  for(const m of text.matchAll(/(\d+(?:\.\d+)?)(?:个?(小时|分钟)(?=[到至~～—–－-]))?(?:[到至~～—–－-](\d+(?:\.\d+)?))?个?(小时|分钟)/g)){
    const first=Number(m[1])*((m[2]||m[4])==='小时'?60:1),last=m[3]?Number(m[3])*(m[4]==='小时'?60:1):first;
    ranges.push([Math.min(first,last),Math.max(first,last)]);
  }
  if(/半天|半日/.test(text))ranges.push([180,300]);
  if(/整天|全天(?:游|玩)|1天|1日游|整日/.test(text))ranges.push([360,540]);
  return ranges;
}

// A number in a multi-place platform answer must belong to this subject.
export function supportedVisitEstimate(item,doc,visit,visits,city){
  if(!doc?.ids.includes(visit.id)||!Number.isInteger(item.minutes)||item.minutes<15||item.minutes>720)return false;
  const quote=compact(item.quote), excerpt=compact(doc.excerpt);
  if(!quote||quote.length>480||!excerpt.includes(quote)||!durationRanges(quote).some(([l,h])=>l<=item.minutes&&item.minutes<=h))return false;
  const base=name=>{const full=compact(name),local=full.replace(city,'');return local.length>=2?local:full;};
  const names=visits.map(v=>({id:v.id,name:base(v.name),short:base(v.name).replace(/(?:步行街|博物馆|风景区|景区)$/,'')}));
  const other=names.filter(v=>v.id!==visit.id);
  const own=names.find(v=>v.id===visit.id);
  const labels=[compact(visit.name),own.name,own.short].filter(n=>n.length>=2);
  const subject=base(item.subject||'');
  let position=0;
  for(const char of subject){
    position=own.name.indexOf(char,position);
    if(position===-1)break;
    position++;
  }
  if(subject.length>=2&&!['酒店','街区','园区','乐园','博物馆','基地','景区','景点'].includes(subject)&&
     position>0&&!other.some(v=>v.name.includes(subject)))labels.push(subject);
  const anyOther=text=>other.some(v=>[v.name,v.short].some(name=>name.length>=2&&text.includes(name)));
  if(anyOther(quote))return false;
  if(labels.some(name=>quote.includes(name)))return true;
  for(let pos=excerpt.indexOf(quote);pos>=0;pos=excerpt.indexOf(quote,pos+1)){
    const prefix=excerpt.slice(Math.max(0,pos-350),pos);
    const ownPos=Math.max(...labels.map(name=>prefix.lastIndexOf(name)));
    if(ownPos>=0&&!anyOther(prefix.slice(ownPos)))return true;
  }
  return doc.ids.length===1&&labels.some(name=>compact(doc.label).includes(name))&&!anyOther(doc.label);
}

// Give the model citable rows. A copied Markdown table row often differs in
// punctuation from generated text even when the model chose the correct time.
function visitPassages(doc){
  const rows=[];
  for(const line of doc.excerpt.split(/\n+|(?<=[。！？])/u)){
    let text=line.trim();
    if(!text||!durationRanges(text).length)continue;
    // Keep the factual cells of a table row. The final itinerary-tip column
    // frequently mentions the next attraction and is about another decision.
    const bar=text.includes('｜')?'｜':'|',cells=text.split(bar);
    if(cells.length>=2){
      const timeCell=cells.findIndex(c=>durationRanges(c).length);
      if(timeCell>0)text=cells.slice(0,timeCell+1).join(bar).trim();
    }
    for(const part of text.length>400?text.split(/(?<=[；;，,])/u):[text]){
      if(part.length<=450&&durationRanges(part).length)rows.push({id:doc.id+'#'+(rows.length+1),text:part,doc});
    }
  }
  return rows;
}

// A recommendation such as “宜清晨” affects the comparison between feasible
// schedules. Opening hours and booked time slots have different meanings.
function suggestedPeriods(doc,visits,city){
  const hints=[];
  for(const line of doc.excerpt.split(/\n/)){
    const cells=line.split(/[|｜]/).map(c=>c.trim()).filter(Boolean);
    const duration=cells.findIndex(c=>durationRanges(c).length);
    if(duration<1||!cells[duration+1])continue;
    const named=cells.slice(0,duration).join(' '),at=cells[duration+1].split(/[；;。]/)[0];
    if(at.length>150||/或|不限|均可|营业时间|开放时间/.test(at))continue;
    const periods=[['morning',/清晨|上午|早上|早晨/],['afternoon',/下午|午后/],['late',/傍晚|黄昏|夜间|日落/]].filter(([,time])=>time.test(at)).map(([p])=>p);
    if(!periods.length||periods.includes('morning')&&periods.length>1)continue;
    const match=visits.filter(v=>doc.ids.includes(v.id)&&[v.name,v.name.replace(city,'')].some(n=>n.length>=2&&compact(named).includes(compact(n))));
    if(match.length===1)hints.push({id:match[0].id,period:periods.includes('afternoon')?'afternoon':periods[0],source:doc.id,quote:at});
  }
  return hints;
}

async function guideWeb(trip,visits,env,options){
  if(!env.DEEPSEEK_API_KEY||!visits.length)return [];
  const {run}=options;
  // One result set per subject for small trips. On longer trips pair names in
  // batches and keep the quotes bound to the actual activity in synthesis.
  const batchSize=Math.ceil(visits.length/6), batches=[];
  for(let i=0;i<visits.length;i+=batchSize)batches.push(visits.slice(i,i+batchSize));
  const groups=await Promise.all(batches.map(async(batch,i)=>{
    const query=[trip.city,...batch.map(v=>v.name),'游玩攻略 建议游玩时长 游览顺序'].join(' ');
    try{
      const response=await run.tool('search_visit_guides',{query},()=>{
        run.usage.web_calls++;
        return (options.webFetch||fetch)('https://api.deepseek.com/v1/tools/search',{method:'POST',redirect:'manual',
          headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({query,count:4,need_content:true}),
          signal:AbortSignal.any([run.signal,AbortSignal.timeout(14000)])});
      });
      if(!response.ok)return [];
      const data=await response.json();
      return (data.results||[]).flatMap((r,j)=>{
        const url=publicHttpsUrl(String(r.url||'').replace(/^http:/,'https:'));
        const excerpt=relevantClauses(r.content||r.snippet||r.summary||r.description,guideTopics+' '+batch.map(p=>p.name).join(' '),950);
        return url&&excerpt?[{id:'guide-'+(i+1)+'-'+(j+1),label:String(r.title||new URL(url).host).slice(0,150),url,excerpt,ids:batch.map(v=>v.id)}]:[];
      }).slice(0,3);
    }catch{run.signal.throwIfAborted();return [];}
  }));
  return groups.flat();
}

export async function researchVisitPlan(input,days,visits,env,options){
  const {trip}=input,{run}=options,brief=blankBrief();
  if(!options.run.signal||!visits.length)return brief;
  run.report('正在向飞猪、美团和游览攻略核对各站玩法与停留时间');
  const names=visits.map(v=>v.name).join('、'), dates=days.map(n=>trip.days[n-1].date);
  const weekdays=dates.map(iso=>iso+'（周'+'日一二三四五六'[new Date(iso+'T12:00:00Z').getUTCDay()]+'）');
  const question='为'+weekdays.join('、')+'的旅行规划这批已有景点：'+names+'。'+(options.separateRest?'午餐与另留的园内茶歇已独立安排，请给出不含这两段的游览用时，标明适合同行者的短线选择。':'')+'请每个地点单独给一行，依次为上列完整地点名｜建议在这个地点游览多少小时或分钟｜适合何时游览及理由。一行只写这个地点，时长不含跨景点交通和排队。不要加地点。个人需求供选取节奏时参考：'+input.question;
  const [suppliers,web]=await Promise.all([collectSupplierEvidence({intent:'draft',question,city:trip.city,visit_date:dates[0],scope:'city',kinds:['visit'],topics:['攻略','游览时长','分天安排'],preferences:input.memory.items,history:input.memory.history},env,{...options,supplierTimeoutMs:Math.min(options.supplierTimeoutMs||55000,55000)}),guideWeb(trip,visits,env,options)]);
  const documents=[...web];
  for(const r of suppliers){
    if(!r.ok||!r.content?.text?.trim())continue;
    const id='guide-'+r.provider, label=labels[r.provider]+'游览建议';
    documents.push({id,label,record_id:id,ids:visits.map(v=>v.id),excerpt:relevantClauses(visibleGuide(r.content.text),guideTopics+' '+names,5500)});
    brief.blocks.push({type:'supplier_advice',provider:r.provider,record_id:id,text:r.content.text,queried_at:r.queried_at,sources:r.sources||[]});
  }
  if(!documents.length)return brief;
  const passages=documents.flatMap(visitPassages);
  const baseInput={question:input.question,history:input.memory.history?.slice(-5),preferences:input.memory.items,city:trip.city,
    days:days.map(d=>trip.days[d-1])};
  const evidence=documents.map(({id,label,excerpt,ids})=>({id,label,excerpt,for_visits:ids,
    rows:passages.filter(p=>p.doc.id===id).map(p=>({id:p.id,text:p.text}))}));
  const used=new Set();
  function record(items){
    for(const item of Array.isArray(items)?items:[]){
      const v=visits.find(v=>v.estimate&&v.id===item?.id);
      if(!v||brief.updates.some(u=>u.id===v.id))continue;
      const picked=passages.find(p=>p.id===item.row||p.id===item.source);
      const doc=picked?.doc||documents.find(d=>d.id===item.source);
      const candidates=picked?[picked,...(item.quote?[{doc, text:item.quote}]:[])]:
        [{doc,text:item.quote},...passages.filter(p=>p.doc===doc)];
      const found=candidates.find(p=>supportedVisitEstimate({...item,quote:p.text},p.doc,v,visits,trip.city));
      if(!found)continue;
      brief.updates.push({id:v.id,minutes:item.minutes,source:found.doc.id,quote:found.text.trim()});used.add(found.doc.id);
    }
  }
  let result={};
  try{
    result=await run.model('multi_day_guide',{...baseInput,visits,evidence});
    record(result.visits);
  }catch{run.signal.throwIfAborted();}
  const missing=visits.filter(v=>v.estimate&&!brief.updates.some(u=>u.id===v.id));
  if(missing.length&&passages.length&&(!run.usage||run.usage.model_calls<5)){
    const local=passages.filter(p=>missing.some(v=>p.doc.ids.includes(v.id)));
    try{
      const retry=await run.model('visit_duration_rows',{...baseInput,visits:missing,
        evidence:local.map(p=>({row:p.id,title:p.doc.label,text:p.text,for_visits:p.doc.ids}))});
      record(retry.visits);
    }catch{run.signal.throwIfAborted();}
  }
  // Prefer the model's chosen length within a verified interval. A source
  // with an explicit touring-time field can also supply a typical midpoint.
  function selectQuotedTime(v,rows,preferred){
    for(const row of rows){
      const cells=row.text.split(/[|｜]/).map(c=>c.trim()).filter(Boolean);
      const timeCell=cells.find(c=>durationRanges(c).length);
      const labelled=/(?:游玩|游览|建议参观|建议停留|参观时长|建议用时|推荐用时)(?:时间|时长|用时)?[：:\s约为是需]*([零一二两三四五六七八九十半整全\d][^，。；|｜、]{0,30})/.exec(row.text)?.[1];
      const duration=labelled||(row.doc.record_id&&cells.length>=2&&/^[*\s约建议推荐至少大概零一二两三四五六七八九十半全整\d]/.test(timeCell||'')?timeCell:null);
      if(!duration||/车程|交通|通勤|排队|开放|营业/.test(duration))continue;
      const range=durationRanges(duration)[0];if(!range)continue;
      const [low,high]=range;
      const minutes=Number.isInteger(preferred)&&low<=preferred&&preferred<=high?preferred:
        Math.max(low,Math.min(high,Math.round((low+high)/30)*15));
      if(!supportedVisitEstimate({quote:row.text,minutes},row.doc,v,visits,trip.city))continue;
      brief.updates.push({id:v.id,minutes,source:row.doc.id,quote:row.text});used.add(row.doc.id);return true;
    }
    return false;
  }
  const preferredFor=v=>(Array.isArray(result.visits)?result.visits:[]).find(x=>x?.id===v.id)?.minutes;
  for(const v of missing.filter(v=>!brief.updates.some(u=>u.id===v.id))){
    const rows=passages.filter(row=>row.doc.ids.includes(v.id)).sort((a,b)=>Number(!a.doc.record_id)-Number(!b.doc.record_id));
    selectQuotedTime(v,rows,preferredFor(v));
  }
  // An unresolvable multi-place table should trigger a targeted lookup, not
  // leave a confirmed intention to spend the day at an attraction at 60 min.
  const remaining=visits.filter(v=>v.estimate&&!brief.updates.some(u=>u.id===v.id));
  if(remaining.length&&!options.supplierResults&&(env.FLYAI_BRIDGE_TOKEN||env.FLYAI_API_KEY||options.supplierQuery)&&
      run.usage.tool_calls<run.limits.tools-6&&Date.now()-run.started<125000){
    run.report('正在逐站补查尚未核到的游览时长');
    const focused=await Promise.all(remaining.slice(0,4).map(async v=>{
      const question='地点 '+trip.city+'的'+v.name+'，出行日期 '+dates.join('、')+'。只查这一个地点的典型纯游览时长。请返回一行：'+v.name+'｜建议游览 X 至 Y 小时或分钟｜适用玩法。不含路上或排队时间。缺少依据请明说。';
      const [source]=await collectSupplierEvidence({intent:'place',question,city:trip.city,entity:{name:v.name},scope:'city',kinds:['visit'],topics:['攻略','游览时长'],visit_date:dates[0]},env,{...options,supplierProviders:['flyai'],supplierTimeoutMs:20000});
      return {v,source};
    }));
    for(const {v,source} of focused){
      if(!source?.ok||!source.content?.text)continue;
      const text=visibleGuide(source.content.text),name=compact(v.name),short=name.replace(trip.city,'');
      if(!compact(text).includes(name)&&!(short.length>=2&&compact(text).includes(short)))continue;
      const id='visit-focus-'+visits.indexOf(v),doc={id,label:'飞猪 · '+v.name,ids:[v.id],record_id:id,excerpt:relevantClauses(text,v.name+' '+guideTopics,1700)};
      if(!selectQuotedTime(v,visitPassages(doc),preferredFor(v)))continue;
      documents.push(doc);
      brief.blocks.push({type:'supplier_advice',provider:'flyai',record_id:id,text:source.content.text,queried_at:source.queried_at,sources:source.sources||[]});
    }
  }
  for(const doc of documents){
    for(const hint of suggestedPeriods(doc,visits,trip.city)){
      if(!brief.timing.some(old=>old.id===hint.id)){brief.timing.push(hint);used.add(doc.id);}
    }
  }
  brief.order=Array.isArray(result.days)?result.days:[];
  brief.sources=documents.filter(d=>used.has(d.id)).map(({id,label,url,record_id})=>({id,label,...(url?{url}:{record_id})}));
  run.trace?.push({stage:'visit_guide_evidence',sources:documents.map(d=>({id:d.id,label:d.label,url:d.url})),estimates:brief.updates,proposed:(Array.isArray(result.visits)?result.visits:[]).filter(Boolean).map(({id,source,row,subject,minutes})=>({id,source,row,subject,minutes})),unresolved:visits.filter(v=>v.estimate&&!brief.updates.some(u=>u.id===v.id)).map(v=>v.id)});
  return brief;
}
