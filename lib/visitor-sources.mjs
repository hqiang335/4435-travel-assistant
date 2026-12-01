import {publicHttpsUrl,inOfficialScope} from './official-sources.mjs';
import {relevantClauses} from './writer-materials.mjs';

const lanes={
  guide:['官方网站 景区介绍 特色 看点 游览导览','第一次去 游玩攻略 游记 体验 路线'],
  directory:['官网 景区概况 组成 园区或展区一览','游览导图 景点介绍 分区'],
  exhibits:['官网 基本陈列 展厅 展品 馆藏','展览参观攻略 展品看点'],
  flexible_walk:['街区 步行 可中途离开 本地生活','散步 游记 路线 公共交通'],
  order:['茶馆 餐厅 店内菜单 特色 人均','点单 实拍 游记 消费体验'],
  admission:['官方网站 门票价目 门票包含 游客须知','官方 参观指南 联票 单独购票'],
  booking:['官网 官方个人预约 预约入口 参观时段','官方 参观预约 小程序 网上售票'],
  access:['官方 无障碍 参观指南 游客服务 联系电话','游客服务设施 入口 服务台 借用 咨询电话']
};
const clean=v=>String(v??'').trim();
function safe(raw) {
  try { const u=new URL(raw);if(u.protocol==='http:')u.protocol='https:';return publicHttpsUrl(u.href); }catch{return null;}
}
function dedupUrl(url) {
  const u=new URL(url);
  for(const key of [...u.searchParams.keys()])if(/^(utm_|from$|source$|spm$|isappinstalled$)/i.test(key))u.searchParams.delete(key);
  return u.href;
}
function short(value,limit){return [...clean(value)].slice(0,limit).join('');}
function articleText(row){return clean(row.content||row.snippet||row.summary||row.description);}
function audit(options,event){options.onOfficialEvent?.(event);options.run.trace.push(event);}
function groupedPreferred(groups){
  const ranked=[];for(let i=0;i<5;i++)for(const group of groups)if(group[i]&&!ranked.includes(group[i]))ranked.push(group[i]);
  return ranked;
}
export async function visitorPages(task,env,options){
  if(!env.DEEPSEEK_API_KEY)return [];
  const focus=task.visitor.kind,identity=[task.city,task.name].filter((x,i,a)=>x&&a.indexOf(x)===i).join(' ');
  const plans=lanes[focus];if(!plans)return [];
  const hints=(task.visitor.search||[]).map(s=>short(s,70));
  const targeted=clean(task.visitor.lookup);
  const queries=targeted?[short([identity,targeted].join(' '),220)]:plans.map((shape,i)=>short([identity,hints[i]||'',shape].join(' '),128));
  const reading=focus==='booking'||focus==='access'||focus==='admission';
  const subject=[targeted||task.question,task.name,...(targeted?[]:hints)].join(' ');
  const call=async(kind,args)=>{
    const requestSignal=AbortSignal.any([options.run.signal,AbortSignal.timeout(kind==='search'?12000:10000)]);
    try {
      const response=await options.webFetch('https://api.deepseek.com/v1/tools/'+kind,{method:'POST',redirect:'manual',signal:requestSignal,
        headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(args)});
      if(!response.ok)throw Error('HTTP_'+response.status);
      return await response.json();
    }catch(error){options.run.signal.throwIfAborted();audit(options,{stage:'visitor_web',operation:kind,...args,status:'unavailable',code:error.message.slice(0,50)});return {};}
  };
  if(!targeted&&(reading||focus==='directory'||focus==='exhibits')){
    const official=focus==='booking'?'官方 预约 个人 入口':focus==='access'?'参观服务 咨询电话':focus==='exhibits'?'官方网站 常设展 展品':focus==='directory'?'官网 介绍':'官网 参观票价';
    queries.push(short([task.name,official].join(' '),128));
  }
  const results=await Promise.all(queries.map(query=>call('search',{query,count:6,need_content:true})));
  const rows=[],keys=new Map(),groups=[];
  for(const [i,result] of results.entries()){
    const group=[];const offered=[];
    for(const raw of result.results||[]){
      const url=safe(raw.url);if(!url){offered.push({title:raw.title,decision:'invalid_public_url'});continue;}
      const key=dedupUrl(url),text=articleText(raw);
      let row=keys.get(key);
      if(!row){
        row={id:'web-'+(rows.length+1),url,title:short(raw.title||raw.site_name||new URL(url).host,100),publisher:short(raw.site_name,60),text,source:'search',input_length:text.length};
        rows.push(row);keys.set(key,row);
      }else if(text.length>row.text.length){row.text=text;row.input_length=text.length;}
      if(!group.includes(row))group.push(row);
      offered.push({id:row.id,title:row.title,url,chars:text.length});
    }
    groups.push(group);
    audit(options,{stage:'visitor_search',query:queries[i],results:offered});
  }
  const column=options.officialColumn;
  if(!rows.length&&!column)return [];
  let picked=[],discarded=[];
  try{
    const result=await options.run.model('visitor_sources',{kind:focus,place:identity,question:targeted||task.question,
      candidates:rows.map(({id,title,url,publisher,text})=>({id,title,url,publisher,excerpt:relevantClauses(text,subject,310)}))});
    for(const choice of Array.isArray(result.read)?result.read:[]){
      const row=rows.find(x=>x.id===choice.id);
      if(row && focus==='booking' && row.id===result.entry_id)row.bookingEntry=true;
      if(row&&!picked.includes(row)&&picked.length<4){row.role=short(choice.role,32);row.reason=short(choice.reason,110);picked.push(row);}
    }
    discarded=Array.isArray(result.skip)?result.skip:[];
  }catch{options.run.signal.throwIfAborted();}
  if(!picked.length)picked=groupedPreferred(groups).slice(0,4);
  // A search may select a mirror, mini-program or mobile copy. Read the
  // verified venue's published column when no selected URL is in scope.
  if(column&&!picked.some(row=>inOfficialScope(row.url,options.officialProfile))){
    const original=rows.find(row=>dedupUrl(row.url)===dedupUrl(column.url));
    picked.push(original||{id:'official-column',url:column.url,title:column.label,publisher:task.name,
      text:'',input_length:0,role:'场馆官方栏目',reason:'从该场馆已核实的栏目核对原文'});
  }
  const rejected=rows.filter(r=>!picked.includes(r)).map(r=>({id:r.id,title:r.title,reason:short(discarded.find(x=>x.id===r.id)?.reason||'其余候选优先阅读',100)}));
  audit(options,{stage:'visitor_selection',selected:picked.map(r=>({id:r.id,title:r.title,reason:r.reason||'两路检索优先结果'})),discarded:rejected});
  const pages=await Promise.all(picked.map(async row=>{
    const result=await call('fetch',{url:row.url});
    const fetched=clean(result.content);
    const blocked=/(验证码|访问验证|安全验证|系统维护中|访问过于频繁|系统正在维护|access denied|captcha|verify you are human)/i.test(fetched.slice(0,180))&&fetched.length<1100;
    const source=fetched.length>=65&&!blocked?'page':row.text.length>=40?'search':'unread';
    const page=source==='page'?fetched:row.text;
    const selected=relevantClauses(page,subject+' '+row.title,reading?2600:2100);
    const indexed=source==='page'&&row.text.length>60?relevantClauses(row.text,subject,540):'';
    const excerpt=[selected,indexed&&!selected.includes(indexed)?'检索索引另载：'+indexed:''].filter(Boolean).join('\n');
    audit(options,{stage:'visitor_read',id:row.id,url:row.url,title:row.title,source,original_chars:page.length,selected_chars:selected.length,
      index_chars:row.input_length,compressed:selected.length<page.length,decision:excerpt?'保留相关段落':'未读到正文',excerpt});
    return excerpt?{id:row.id,label:row.title,url:row.url,publisher:row.publisher,source,role:row.role||'待判断',booking_entry:row.bookingEntry===true && source==='page',excerpt,...(targeted&&source==='page'?{page_text:fetched,page_excerpt:selected}:{}),checked_at:new Date().toISOString()}:null;
  }));
  return pages.filter(Boolean);
}
