import {containmentEvidence} from '../public/demo/place-containment.js';
import {officialProfile,inOfficialScope,publicHttpsUrl} from './official-sources.mjs';
import {selectOfficialBlocks,officialTextBlocks} from './official-document.mjs';
import {dateApplicability} from './place-fact-validation.mjs';

export function insideSight(context,p) {
  if(!context.kinds?.includes('visit') || !p || p.provider_id && p.provider_id===context.place?.provider_id)return false;
  return Boolean(containmentEvidence(p,context.place) ||
    ['inside','contained'].includes(context.scope) && ['inside','contained','area'].includes(p.relation?.kind));
}

export function datedMapHours(context,p) {
  if(!p?.opening_hours || insideSight(context,p))return undefined;
  if(!context.visit_date)return p.opening_hours;
  if(p.opening_date && p.opening_date!==context.visit_date && p.opening_hours===p.opening_today && !p.opening_week)return undefined;
  const value=p.opening_date && p.opening_date!==context.visit_date && p.opening_week?p.opening_week:p.opening_hours;
  const rows=String(value).split(/[;；。\n]|[，,、](?=\s*(?:(?:20\d{2}年)?\d{1,2}月|旺季|淡季|冬季|夏季))/).filter(row=>row.trim());
  const applicable=rows.filter(row=>{
    const check=dateApplicability(row,context.visit_date,{reference:context.visit_date});
    if(check.status==='outside'||check.reason==='calendar_exception_unresolved')return false;
    return !check.ranges?.some(r=>context.visit_date<r.start||context.visit_date>r.end);
  });
  return applicable.join('；')||undefined;
}

export function sightCard(context,p) {
  if(!insideSight(context,p)){
    if(context.deliverable!=='itinerary_draft')return p;
    const {opening_hours,opening_today,opening_week,...card}=p;
    const approved=datedMapHours(context,p);
    return {...card,opening_hours:approved,opening_today:context.visit_date===p.opening_date?approved:undefined};
  }
  // Map POI hours describe a feature and cannot establish public admission to its site.
  const {opening_hours,opening_today,opening_week,...card}=p;
  return card;
}

export function boundAccessRequest(raw, names) {
  if(!raw || typeof raw.site!=='string' || typeof raw.subject!=='string')return null;
  const site=raw.site.trim(),subject=raw.subject.trim();
  if(site.length<2 || subject.length<2 || site===subject || ![site,subject].every(term=>names.some(n=>typeof n==='string'&&n.includes(term))))return null;
  return {site,subject,inside:raw.inside===true};
}

const content=value=>String(value??'').normalize('NFKC').replace(/\s+/g,'');
const minutes=value=>{const m=/^(?:([01]?\d|2[0-3]):([0-5]\d)|24:(00))$/.exec(value||'');return m?(m[3]?1440:60*Number(m[1])+Number(m[2])):null;};
const format=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');

export function accessRows(input) {
  const access=input.access_request;if(!access)return [];
  const rows=[];
  for(const article of input.articles||[]){
    if(!article.entity_bound)continue;
    let government=false;
    try{const u=new URL(article.url);government=u.protocol==='https:' && u.hostname.endsWith('.gov.cn') &&
      ['read_content','fetch'].includes(article.retrieval_kind) && [access.site,access.subject].some(n=>(article.label||article.title||'').includes(n));}catch{}
    if(!(article.publisher_verified && article.source_kind==='official_document') && !government)continue;
    const blocks=article.evidence_blocks||[];
    const isSession=text=>/夜游.{0,25}(?:购票|票价|成人票|服务厅)|(?:夜场|晚场|专场).{0,12}(?:检票|入场)|独立入口/.test(text);
    const title=article.label||article.title||'';
    const titledSession=title.includes(access.subject) && blocks.some(b=>b.date_check?.status!=='outside' && isSession(b.text));
    const schedules=blocks.filter(b=>b.format==='opening_window');
    const selected=schedules.length?[...schedules,...blocks.filter(b=>b.format!=='opening_window' && isSession(b.text))]:blocks;
    for(const block of selected){
      if(!block.text)continue;
      const scope=dateApplicability(block.text,input.visit_date,{reference:input.visit_date});
      if([scope,block.date_check].some(check=>check?.status==='outside' || check?.reason==='calendar_exception_unresolved'))continue;
      const hasOwnNightEntry=block.text.includes(access.subject) && /每晚.{0,75}停止检票/.test(content(block.text));
      const separateSession=isSession(block.text) || hasOwnNightEntry || titledSession && !block.access_label;
      rows.push({id:rows.length,source_id:article.id,entity:article.entity_name,title,separateSession,access_label:block.access_label,text:block.text});
    }
  }
  return rows;
}

function clockInQuestion(quote,question){
  if(typeof quote!=='string' || !quote || !question.includes(quote))return null;
  const value=quote.normalize('NFKC').trim();
  const hm=minutes(value);
  if(hm!=null)return hm;
  const match=/^(凌晨|早上|上午|中午|下午|傍晚|晚上)?\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时](?:([0-5]?\d)分?|半)?$/.exec(value);
  if(!match)return null;
  const digit=c=>'零一二三四五六七八九'.indexOf(c?.replace('两','二'));
  const [a,b]=match[2].split('十');
  let h=/^\d+$/.test(match[2])?Number(match[2]):match[2].includes('十')?(a?digit(a):1)*10+(b?digit(b):0):digit(a);
  if(h<0 || h>23 || !match[1] && h<12)return null;
  if(['下午','傍晚','晚上'].includes(match[1]) && h<12)h+=12;
  if(match[1]==='凌晨' && h===12)h=0;
  return 60*h+(value.endsWith('半')?30:Number(match[3]||0));
}

function checkedWindow(raw,rows,access,date){
  const row=Number.isInteger(raw?.row)?rows[raw.row]:null;
  if(!row || !['site','subject','separate'].includes(raw.kind))return null;
  const excerpt=typeof raw.quote==='string' && raw.quote.trim() && content(row.text).includes(content(raw.quote))?raw.quote:row.text;
  const quote=content(excerpt);
  if(dateApplicability(row.text,date,{reference:date}).status==='outside')return null;
  const named=raw.kind==='site'?access.site:access.subject;
  if(!(row.entity===named || content(row.title).includes(content(named)) || quote.includes(content(named))))return null;
  // Do not promote a child's own published timetable into a site-wide gate rule.
  if(raw.kind==='site' && (row.separateSession || /园中园|园内各|馆内各|专场|夜游|每晚/.test(quote)))return null;
  if(raw.kind==='site' && !/公园|园门|大门|园区|全园|景区|入园|全馆|主入口/.test(quote) && !quote.includes(content(named)))return null;
  if(raw.kind==='separate' && !row.separateSession && !/夜游|夜场|晚场|专场|独立入口|单独入场/.test(quote+row.title))return null;
  const times={};
  for(const key of ['opens','closes','last_entry']){
    if(raw[key]==null)continue;
    const n=minutes(raw[key]);if(n===null)return null;
    const represented=[...quote.matchAll(/(?<!\d)([0-2]?\d):([0-5]\d)(?!\d)/g)].some(m=>+m[1]*60 + +m[2]===n);
    if(!represented)return null;
    if(key==='last_entry' && !/停止(?:检票|入|进|售票)|截止(?:检票|入|进)|最晚(?:入|进)|最后(?:入|进)/.test(quote))return null;
    times[key]=n;
  }
  if(times.opens==null && times.closes==null && times.last_entry==null)return null;
  if(times.closes!=null && (times.opens>times.closes||times.last_entry>times.closes))return null;
  return {...times,kind:raw.kind,id:row.source_id};
}

export async function visitAccessAnswer(input,run){
  const access=input.access_request;if(!access)return null;
  const rows=accessRows(input);
  let selected;
  if(rows.length)try{selected=await run.model('visit_windows',{question:input.question,access,visit_date:input.visit_date,rows});}
  catch{run.signal?.throwIfAborted();}

  const explicit=[];
  for(const row of rows){
    const bare=content(row.text),interval=bare.match(/([0-2]?\d:[0-5]\d)(?:[-—–~～]|至|到)([0-2]?\d:[0-5]\d)/);
    const last=bare.match(/([0-2]?\d:[0-5]\d)(?:后)?停止(?:检票|入园|进园|入场|入馆|进入)/);
    const label=content(row.access_label).split(/[(（]/)[0];
    const kind=row.separateSession && [row.title,row.text].some(v=>v.includes(access.subject))?'separate':
      label && (label===access.site || ['公园','园门','大门','园区大门','公园大门','景区大门','全馆','全园'].includes(label) && row.entity===access.site)?'site':
      label && label.includes(access.subject)?'subject':null;
    if(kind&&interval)explicit.push({row:row.id,kind,quote:row.text,opens:interval[1],closes:interval[2],last_entry:last?.[1]});
  }
  const predictions=(Array.isArray(selected?.windows)?selected.windows:[]).filter(w=>!explicit.some(e=>e.kind===w.kind));
  const windows=[...explicit,...predictions].map(w=>checkedWindow(w,rows,access,input.visit_date)).filter(Boolean);
  // Multiple candidate regimes for the same entity (e.g. peak/off-peak) must not be merged.
  const one=kind=>{
    const uniq=[...new Map(windows.filter(w=>w.kind===kind).map(w=>[JSON.stringify([w.opens,w.closes,w.last_entry]),w])).values()];
    return uniq.length===1?uniq[0]:null;
  };
  const site=one('site'),inner=one('subject'),special=one('separate');
  const text=[],ids=[];
  const question=input.question||'';
  // A single unambiguous time in the original question can also be used when
  // the reader fails. Multiple times may refer to different legs of the trip.
  const mentioned=question.match(/(?:凌晨|早上|上午|中午|下午|傍晚|晚上)\s*(?:\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时](?:[0-5]?\d分?|半)?|(?<!\d)(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)/g)||[];
  const at=clockInQuestion(selected?.arrival_quote,question)??(mentioned.length===1?clockInQuestion(mentioned[0],question):null);
  const cite=w=>{ids.push(w.id);return '['+w.id+']';};
  if(site){
    if(at!=null && ((site.closes!=null && at>=site.closes) || (!access.inside && site.last_entry!=null && at>=site.last_entry))){
      text.push('按普通游园安排，'+format(at)+(access.inside?' 已经闭园。':' 已经不能从园门入园。')+cite(site));
    }
    const info=[site.opens!=null && format(site.opens)+' 开门',site.last_entry!=null && format(site.last_entry)+' 停止入园',site.closes!=null && format(site.closes)+' 闭园'].filter(Boolean);
    text.push(access.site+'普通游览'+info.join('，')+'。'+cite(site));
  }
  if(inner && site){
    const open=Math.max(site.opens??0,inner.opens??0),ends=[site.closes,inner.closes].filter(x=>x!=null);
    const end=ends.length?Math.min(...ends):null;
    if(end!=null){
      if(open>=end)text.push('这两个普通开放时段没有交集。'+cite(inner));
      else text.push((access.inside?'已经入园的话，':'从普通园门进入后，')+access.subject+(open?'最早 '+format(open)+' 开始参观，':'')+'最迟 '+format(end)+' 结束参观。'+cite(inner));
    }
    if(inner.last_entry!=null)text.push(access.subject+'自身 '+format(inner.last_entry)+' 停止进入。'+cite(inner));
  } else if(inner){
    const bounds=[inner.opens!=null&&format(inner.opens)+' 开放',inner.closes!=null&&format(inner.closes)+' 结束',inner.last_entry!=null&&format(inner.last_entry)+' 停止进入'].filter(Boolean);
    text.push(access.subject+'公布的普通时段为'+bounds.join('，')+'。'+cite(inner)+' 当天从外围园门能否进入仍需核实。');
  } else if(!special){
    text.push(site?access.subject+'自身的参观时段还没核实，普通游览仍受园门时间限制。':'还没核实普通园门与'+access.subject+'在这一天同时开放的时段。');
  }
  if(special){
    const interval=[special.opens!=null&&format(special.opens),special.closes!=null&&format(special.closes)].filter(Boolean).join('–');
    const within=at!=null && special.opens!=null && special.last_entry!=null && at>=special.opens && at<special.last_entry;
    const after=at!=null && (special.last_entry!=null&&at>=special.last_entry || special.closes!=null&&at>=special.closes);
    const before=at!=null && special.opens!=null && at<special.opens;
    const verdict=within?' 还在专场检票时间内。':after?' 已经过了专场入场时间。':before?' 专场尚未开始。':'';
    text.push((verdict?'按公布时段，'+format(at)+verdict:'')+access.subject+'有单独公布的专场'+(interval?'，时段 '+interval:'')+(special.last_entry!=null?'，'+format(special.last_entry)+' 停止检票':'')+'，请按该专场的入场安排。'+cite(special));
  }
  run.trace?.push({stage:'visit_access_evidence',rows:rows.length,accepted:windows.map(w=>({role:w.kind,source:w.id}))});
  return {answer:text.join('\n\n'),ids:[...new Set(ids)]};
}

// Return statements from the reviewed answer. A Markdown heading can carry the
// entity name while the next sentence contains its description and citation.
export async function conciseSights(answer,input,run) {
  const snippets=[],norm=s=>content(s).replace(/[·()（）-]/g,'');
  let section='';
  for(const paragraph of answer.split(/\n+/).filter(Boolean)){
    const refs=[...new Set(paragraph.match(/\[[^\]\n]+\]/g)||[])];
    const plain=paragraph.replace(/\[[^\]\n]+\]/g,'').replace(/\*\*/g,'').replace(/^\s*(?:[-*#]+|\d+[.、)])\s*/,'').trim();
    const markedHeading=/^\s*(?:#{1,6}\s|(?:\d+[.、)]\s*)?\*\*[^*]+\*\*\s*[:：]?\s*$)/.test(paragraph);
    if(!refs.length){
      section=(markedHeading || plain.length>=2 && plain.length<=40 && !/[。！？：，；]/.test(plain))?plain:'';
      continue;
    }
    const inline=/^([^。！？：:，,；;、]{2,36})\s*(?:[：:]|——)\s*(\S.*)$/.exec(plain);
    const label=inline?.[1]?.trim()||'';
    for(const value of plain.split(/[。！？]/).map(s=>s.trim())){
      if(value.length<6 || value.length>300 || /(?:营业时间|闭馆|开门|开放时间|停止入园|全天开放|24\s*小时|[0-2]?\d[:：]\d{2})/.test(value))continue;
      snippets.push({id:'s'+snippets.length,heading:section,label,value,refs});
    }
  }
  if(!snippets.length)return null;
  let modelChoices=[];
  try{
    const decision=await run.model('inside_sights',{question:input.question,count:input.requested_count,snippets:snippets.map(({id,heading,label,value})=>({id,heading,label,value}))});
    if(Array.isArray(decision?.choices))modelChoices=decision.choices;
  }catch{run.signal?.throwIfAborted();}
  const choices=[],used=new Set();
  const take=(row,name,phrase,fromModel)=>{
    if(!row || typeof name!=='string')return;
    name=name.trim();
    if(name.length<2 || name.length>48 || /[/／、+＋]/.test(name) || used.has(norm(name)) || choices.some(c=>c.id===row.id) ||
      ![row.heading,row.label,row.value].some(v=>norm(v).includes(norm(name))))return;
    let value=typeof phrase==='string' && phrase.length>=6 && row.value.includes(phrase)?phrase:row.value;
    if(!norm(value).includes(norm(name)))value=name+'，'+value;
    if(fromModel || row.heading===name){choices.push({...row,name,value});used.add(norm(name));}
  };
  for(const c of modelChoices){
    const proposed=snippets.find(r=>r.id===c?.id);
    if(!proposed || typeof c?.name!=='string')continue;
    const hasName=r=>[r.heading,r.label,r.value].some(t=>norm(t).includes(norm(c.name)));
    // Re-anchor to an explicitly named statement if the selected sentence
    // loses its referent. Its citation and description must travel together.
    const actual=hasName(proposed)?proposed:snippets.find(r=>hasName(r) && r.refs.some(ref=>proposed.refs.includes(ref)));
    take(actual,c.name,actual===proposed?c.phrase:null,true);
    if(choices.length===input.requested_count)break;
  }
  // Clearly labelled and cited sections can still be used when model selection
  // misses an ID. Do not infer a feature's identity from an anonymous sentence.
  if(choices.length<input.requested_count)for(const row of snippets){
    if(row.heading)take(row,row.heading,null,false);
    if(choices.length===input.requested_count)break;
  }
  run.trace?.push({stage:'sight_evidence_selection',requested:input.requested_count,statements:snippets.length,offered:modelChoices.map(c=>({id:c?.id,name:c?.name})),selected:choices.map(c=>({id:c.id,name:c.name}))});
  if(choices.length!==input.requested_count)return null;
  return {answer:choices.map(c=>'- '+c.value+'。'+c.refs.join('')).join('\n\n'),names:choices.map(c=>c.name)};
}

// Retrieve the operator or its public authority when commercial landing pages
// have hours but do not establish gate or special-session eligibility.
export async function searchAccessNotices(context,env,options,existing){
  const {site,subject}=context.access_request;
  const verifiedOrigin=officialProfile({name:site,city:context.city},options.officialDirectory);
  const documents=[];
  const call=async(type,data)=>{
    const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(6500)]);
    const response=await (options.webFetch||fetch)('https://api.deepseek.com/v1/tools/'+type,{method:'POST',
      headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},redirect:'manual',signal,body:JSON.stringify(data)});
    if(!response.ok)return {};
    const body=await response.json();
    options.run?.trace.push({phase:'web_evidence',operation:'access_'+type,query:data.query,url:data.url,count_returned:body.results?.length,body_chars:body.content?.length});
    return body;
  };
  if(!env.DEEPSEEK_API_KEY)return documents;
  const readSet=new Set();
  for(const term of [site,subject]){
    if(existing.concat(documents).some(a=>a.publisher_verified&&a.entity_bound&&a.entity_name===term&&a.evidence_blocks?.some(b=>b.topics?.includes('opening'))))continue;
    const query=[context.city,term,term===site?'园门 开放时间 停止入园':'开放时间 检票 专场','site:gov.cn'].join(' ');
    let found;try{found=await call('search',{query,count:5,need_content:true});}catch{options.signal?.throwIfAborted();continue;}
    let reads=0;
    for(const candidate of found.results||[]){
      const url=publicHttpsUrl(candidate.url);if(!url || readSet.has(term+'|'+url))continue;
      const authority=new URL(url).hostname.endsWith('.gov.cn') || verifiedOrigin&&inOfficialScope(url,verifiedOrigin);
      if(!authority)continue;
      readSet.add(term+'|'+url);
      let body=candidate.content||'',title=candidate.title||'',retrieval='read_content';
      if(!title.includes(term) && !body.includes(term))continue;
      if((!body.includes(term)||!/\d{1,2}[:：]\d{2}/.test(body)) && reads<2){
        reads++;
        try{const page=await call('fetch',{url});body=page.content||body;title=page.title||title;retrieval='fetch';}
        catch{options.signal?.throwIfAborted();}
      }
      if(!body.includes(term) || /访问验证|captcha|verify you are human/i.test(title))continue;
      const parts=selectOfficialBlocks(officialTextBlocks(body,['opening'],context.visit_date,{reference:context.as_of_date}));
      // On a multi-venue directory only keep a block that actually names the target.
      const single=title.includes(term);
      const blocks=parts.filter(b=>(single||b.text.includes(term))&&b.date_check?.status!=='outside'&&/\d{1,2}[:：]\d{2}/.test(b.text));
      if(!blocks.length)continue;
      documents.push({id:'public-access-'+documents.length,label:title,url,provider:new URL(url).hostname,entity_name:term,entity_bound:true,publisher_verified:true,publisher_type:'official',source_kind:'official_document',retrieval_kind:retrieval,checked_at:new Date().toISOString(),passage:blocks.map(b=>b.text).join('\n'),evidence_blocks:blocks});
      break;
    }
  }
  return documents;
}
