// Offline document-level ablation. Every previously recorded Search candidate and Fetch
// response is submitted independently, even if a live strategy would have stopped earlier.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {mock} from 'node:test';

const required=key=>{
  const i=process.argv.indexOf('--'+key);
  if(i<0||!process.argv[i+1])throw Error('Missing --'+key);
  return path.resolve(process.argv[i+1]);
};
const baseline=required('baseline'),candidate=required('candidate'),fiveCity=required('five-city');
const chimelong=required('chimelong'),out=required('output');
const digest=text=>createHash('sha256').update(text).digest('hex');
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const local=async(dir,name)=>import(pathToFileURL(path.join(dir,'lib',name+'.mjs')));
function visibleUrl(value){
  try{
    const u=new URL(value);
    for(const key of [...u.searchParams.keys()])if(/^(?:key|sig|token|access_token|cookie|user_?id|openid|auth|session_id)$/i.test(key))u.searchParams.delete(key);
    return u.href;
  }catch{return '';}
}
function brief(value,limit=320){
  return String(value||'').replace(/(?:\+86[ -]?)?1[3-9]\d{9}/g,'[mobile]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[email]').slice(0,limit);
}
// The historical parser exports blocks but no rejection reason. Annotate its
// four early-return sites in memory and verify that its public output is identical.
async function withLegacyReasons(dir){
  const file=path.join(dir,'lib','attraction-web-research.mjs');
  let source=await fs.readFile(file,'utf8');
  source=source.replace(/from '(\.\/[^']+)'/g,(_,p)=>"from '"+pathToFileURL(path.resolve(path.dirname(file),p)).href+"'");
  const markers=[
    ["if(!raw||","legacy_empty_blocked_user_page_or_unrelated_title"],
    ["if(!normalize(title+' '+raw.slice(0,1800))","legacy_full_name_missing_from_title_or_prefix"],
    ["if(city&&","legacy_generic_name_missing_city"],
    ["if(!normalize(title).includes(normalize(place.name))","legacy_name_not_in_focused_source"],
  ];
  source=source.split('\n').map(line=>{
    for(const [prefix,reason] of markers)if(line.trimStart().startsWith(prefix)&&line.endsWith('return [];'))
      return line.slice(0,-'return [];'.length)+"{arguments[4]?.reject('"+reason+"');return [];}";
    return line;
  }).join('\n');
  return (await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).attractionBlocks;
}
async function build(dir,isBaseline){
  const [web,tickets,places,officials]=await Promise.all(['attraction-web-research','ticket-presentation','place-service','official-document'].map(n=>local(dir,n)));
  return {...web,...tickets,...places,...officials,annotated:isBaseline?await withLegacyReasons(dir):null};
}
const versions={baseline:await build(baseline,true),candidate:await build(candidate,false)};
const files=(await fs.readdir(fiveCity)).filter(n=>n.endsWith('-ticket.json')).sort();
if(files.length!==5)throw Error('Expected exactly five recorded ticket cases');
const cases=[];
for(const f of files){
  const record=await read(path.join(fiveCity,f));
  cases.push({id:record.task.id,task:record.task,source:f,visit:record.visit_date,start:record.started_at,
    calls:record.calls.map(c=>({...c,body:c.response??c.response_text})),answer:record.result?.answer});
}
const snapPath=path.join(chimelong,'external-fixture-2026-11-26.json'),snap=await read(snapPath);
const original=await read(path.join(chimelong,'product-evidence.json'));
cases.push({id:'chimelong-ticket',task:{name:'广州长隆旅游度假区',city:'广州',question:snap.question},
  source:path.basename(snapPath),visit:snap.visit_date,start:original.live['live-off'].started_at,calls:snap.rows});
function rowSummary(e){
  return {entity:e.entity_name,product:e.product_name,label:e.label,amount:e.amount,currency:e.currency,unit:e.unit,
    selected_date:e.selected_date,price_kind:e.price_kind,from_price:e.from_price,availability:e.availability,
    conditions:brief(e.conditions,560),quote:brief(e.quote,560),source_id:e.source_id};
}
function evaluate(version,document,place,date,asOf){
  const source=version.attractionSource(document.url,place),discarded=[],reasons=[];
  const options={as_of_date:asOf,question:'票价信息',reject:r=>reasons.push(r),
    onDiscard:r=>discarded.push({...r,sample:brief(r.sample,180)})};
  const blocks=version.attractionBlocks(document,place,['ticket'],date,options);
  if(version.annotated){
    const checked=version.annotated(document,place,['ticket'],date,options);
    if(!isDeepStrictEqual(checked,blocks))throw Error('Instrumentation changed baseline output');
  }
  if(!blocks.length&&!reasons.length)reasons.push('no_surviving_price_or_topic_blocks');
  const article={id:document.id,url:document.url,label:document.title,entity_bound:true,entity_name:place.name,
    publisher_type:source.type,provider:source.provider,evidence_blocks:blocks};
  const result=version.buildTicketCatalog({place,visit_date:date,question:'票价信息',articles:[article]});
  return {article,diagnosis:{block_count:blocks.length,decision:blocks.length?'evidence_blocks_returned':'no_blocks',reasons,
    discarded,blocks:blocks.map(b=>({format:b.format,subject:b.product_entity,product:b.product_name,
      reason:b.date_check?.reason,date_status:b.date_check?.status,text:brief(b.text),text_sha256:digest(String(b.text||''))})),
    per_document_rows:result.entries.map(rowSummary),catalog_decisions:result.audit||null}};
}
const records=[];
for(const c of cases){
  mock.timers.enable({apis:['Date'],now:new Date(c.start)});
  try{
    const asOf=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    const map=c.calls.find(x=>x.kind==='map'&&x.body?.pois?.length);
    if(!map)throw Error('Missing stored place '+c.id);
    const place=versions.baseline.normalizePlace(map.body.pois[0],c.task.city,c.start);
    const calls=[],documents=[],articles={baseline:[],candidate:[]};
    for(const [callIndex,call] of c.calls.entries()){
      if(call.kind==='model')continue;
      const api=new URL(call.url),request=call.request||{};
      const type=call.kind==='map'?'place_detail':api.pathname.split('/').at(-1);
      calls.push({call:callIndex+1,kind:type,query:request.query,target:visibleUrl(request.url),status:call.status,
        returned:type==='search'?call.body?.results?.length:undefined});
      if(type==='place_detail')continue;
      const rows=type==='search'?(call.body?.results||[]):[{...(typeof call.body==='object'?call.body:{}),
        content:typeof call.body==='string'?call.body:call.body?.content,url:request.url||call.url}];
      for(const [idx,raw] of rows.entries()){
        const id='call-'+(callIndex+1)+'-'+(idx+1);
        const doc={id,url:visibleUrl(raw.url),title:raw.title||'',content:String(raw.content||''),date:raw.date};
        if(!doc.url)continue;
        const rec={id,call:callIndex+1,rank:type==='search'?idx+1:undefined,kind:type,title:doc.title,url:doc.url,
          status:call.status,search_query:request.query,utf16_length:doc.content.length,body_sha256:digest(doc.content)};
        for(const [name,v] of Object.entries(versions)){
          // An HTML fetch follows the production parseOfficialHtml path; Search
          // results stay in the supplied markdown/text representation.
          const parsed=type==='fetch'&&/<html|<body|<article/i.test(doc.content)
            ?{...doc,...v.parseOfficialHtml(doc.content,doc.url,['ticket'],c.visit)}:doc;
          const e=evaluate(v,parsed,place,c.visit,asOf);
          rec[name]=e.diagnosis;
          if(e.article.evidence_blocks.length)articles[name].push(e.article);
        }
        documents.push(rec);
      }
    }
    const combined={};
    for(const [name,v] of Object.entries(versions)){
      const result=v.buildTicketCatalog({place,visit_date:c.visit,question:'票价信息',articles:articles[name]});
      combined[name]={rows:result.entries.map(rowSummary),audit:result.audit||null};
    }
    const component_comparison={};
    for(const [extractor,sourceArticles] of Object.entries(articles)){
      for(const [catalogVersion,v] of Object.entries(versions)){
        const rows=v.buildTicketCatalog({place,visit_date:c.visit,question:'票价信息',articles:sourceArticles}).entries;
        component_comparison[extractor+'_extraction_'+catalogVersion+'_catalog']={
          articles:sourceArticles.length,blocks:sourceArticles.reduce((n,a)=>n+a.evidence_blocks.length,0),
          rows:rows.length,dated_rows:rows.filter(e=>e.selected_date===c.visit).length
        };
      }
    }
    records.push({id:c.id,venue:c.task.name,visit_date:c.visit,reference_as_of:asOf,recorded_at:c.start,artifact:c.source,
      identity:{id:place.provider_id,name:place.name,city:place.city,address:place.address,official_site:place.website},calls,documents,combined,component_comparison});
  }finally{mock.timers.reset();}
}
const result={kind:'offline_independent_document_and_catalog_diagnosis',network_requests:0,
  scope:'Every stored search occurrence and fetch body is considered even when a live strategy would skip it. Joined catalog rows are diagnostic; no new query, calendar selection, fresh sales or model answer was obtained. Public excerpts are truncated in the audit only; stored original documents are identified by source, call, rank and full-body SHA256.',records};
await fs.writeFile(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(records.map(r=>({id:r.id,docs:r.documents.length,
  old:r.combined.baseline.rows.length,new:r.combined.candidate.rows.length}))));
if(process.argv.includes('--trace')){
  const trace=required('trace');
  const labels={legacy_empty_blocked_user_page_or_unrelated_title:'空正文、受限页面、用户内容或非相关商品标题',
    legacy_full_name_missing_from_title_or_prefix:'标题及正文开头未含地点全名',legacy_generic_name_missing_city:'通用地点名缺少城市',
    legacy_name_not_in_focused_source:'价格附近未绑定所问地点',no_surviving_price_or_topic_blocks:'没有留下可用的票务块',
    outside_date:'适用日期不符',user_generated:'游记或用户内容',resale_or_news:'代抢、倒卖或相关报道',unattributed_publisher:'发布者缺乏票务归属',
    entity_unbound:'地点无法绑定',entity_address_mismatch:'地址核对不符',invalid_content:'正文不可解析',different_entity:'地点不符',
    source_not_eligible:'来源不适合作价目依据',product_or_price_not_eligible:'商品或金额无法作为本题报价',date_mismatch:'日期不符',
    equivalent_offer:'已合并等价记录',no_price_row:'缺少独立价格行',entity_alias_needs_address:'别称缺地址佐证',branch_mismatch:'分馆不符'};
  const esc=v=>String(v||'').replace(/\|/g,'／').replace(/\n/g,' ');
  const why=x=>[...new Set([...x.reasons,...x.discarded.map(d=>d.reason),...(x.catalog_decisions||[]).filter(d=>d.decision!=='keep').map(d=>d.reason)].filter(Boolean))].map(s=>labels[s]||s).join('、');
  const lines=['# 六景区历史网页逐条回放','','把每份历史 Search 返回和 Fetch 正文分别送入两版产品解析函数，再合并同批证据。该诊断不发网络请求、不调用模型、不重新选日。支持票价线索的行数与指定日正确报价分别评价。corpus.json 保存字段级结果、拒绝理由、证据摘要及原文哈希。',''];
  for(const r of records){
    lines.push('## '+r.venue,'','访问日 '+r.visit_date+'，按 '+r.reference_as_of+' 的业务时钟回放。共 '+r.documents.length+' 条历史网页响应。','');
    for(const c of r.calls){
      if(c.kind==='search')lines.push('- 原记录请求 '+c.call+' 搜索「'+c.query+'」，返回 '+c.returned+' 项。');
      else if(c.kind==='fetch')lines.push('- 原记录请求 '+c.call+' 读取 '+c.target+'，HTTP '+c.status+'。');
      else if(c.kind==='place_detail')lines.push('- 原记录请求 '+c.call+' 核对高德地点 '+r.identity.id+'。');
    }
    lines.push('','| 原请求与位次 | 页面 | 原版证据块／目录行 | 新版证据块／目录行 | 原版去留依据 | 新版去留依据 |',
      '| --- | --- | ---: | ---: | --- | --- |');
    for(const d of r.documents){
      const title=esc(d.title||'读取结果').replace(/[[\]]/g,'');
      lines.push('| '+d.call+(d.rank?' · '+d.rank:'')+' | ['+title+'](<'+d.url+'>) | '+d.baseline.block_count+'／'+d.baseline.per_document_rows.length+' | '+d.candidate.block_count+'／'+d.candidate.per_document_rows.length+' | '+esc(why(d.baseline)||'抽取后进入目录判断')+' | '+esc(why(d.candidate)||'抽取后进入目录判断')+' |');
    }
    lines.push('','整批合并后的目录行数为原版 '+r.combined.baseline.rows.length+' 行，新版 '+r.combined.candidate.rows.length+' 行。','');
  }
  await fs.writeFile(trace,lines.join('\n'),{flag:'wx'});
}
