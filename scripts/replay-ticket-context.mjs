// Compare three readers over the exact stored pages. Only --mode record permits
// network access, and only to the configured official DeepSeek inference endpoint.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {mock} from 'node:test';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const keys=['mode','baseline','candidate','five-city','chimelong','original','out','fixture','env-file','model','ledger','delta'];
const {values:args}=parseArgs({options:Object.fromEntries(keys.map(k=>[k,{type:'string'}]))});
for(const name of ['baseline','candidate','five-city','chimelong','original','out','fixture']){
  if(!args[name])throw Error('Missing --'+name);
}
const mode=args.mode||'replay';
assert(['record','replay'].includes(mode));
const json=async f=>JSON.parse(await fs.readFile(f,'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
async function save(file,value){
  await fs.mkdir(path.dirname(file),{recursive:true});
  const temp=file+'.'+process.pid+'.tmp';
  await fs.writeFile(temp,JSON.stringify(value,null,2)+'\n');
  await fs.rename(temp,file);
}
const at=async(dir,name)=>import(pathToFileURL(path.resolve(dir,'lib',name+'.mjs')));
const load=async dir=>Object.assign({},...await Promise.all(['attraction-web-research','ticket-presentation','place-service','official-document'].map(name=>at(dir,name))));
const before=await load(args.baseline),after=await load(args.candidate);
const {createTicketContextJudge}=await at(args.candidate,'ticket-context-model');
const {reviewTicketDocuments}=await at(args.candidate,'ticket-context-review');
const old=await json(args.original);
const env={LLM_PROVIDER:'deepseek',DEEPSEEK_MODEL:args.model||'deepseek-flash',DEEPSEEK_REASONING_EFFORT:'off'};
const networkFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('Page and general network access disabled during corpus replay');};
if(mode==='record'){
  if(!args['env-file'])throw Error('Recording needs --env-file');
  const line=(await fs.readFile(args['env-file'],'utf8')).split(/\r?\n/).find(l=>l.startsWith('DEEPSEEK_API_KEY='));
  env.DEEPSEEK_API_KEY=line?.slice('DEEPSEEK_API_KEY='.length).trim().replace(/^['"]|['"]$/g,'');
  if(!env.DEEPSEEK_API_KEY)throw Error('Missing DeepSeek credentials');
}
let fixture={};
try{fixture=await json(args.fixture);}catch(e){if(mode!=='record'||e.code!=='ENOENT')throw e;}
const requests=[];
async function judge(context){
  const replay=await createTicketContextJudge(env,{contextReplay:fixture})(context);
  let result=replay,transport='stored_model';
  if(replay.status==='replay_miss'&&mode==='record'){
    transport='model_api';
    result=await createTicketContextJudge(env,{
      modelFetch:async(url,request)=>{
        assert.equal(url,'https://api.deepseek.com/chat/completions');
        return networkFetch(url,{...request,redirect:'error'});
      },
      recordContextJudgment:async r=>{
        fixture[r.request_sha256]={status:r.status,decisions:r.decisions,model:r.model,usage:r.usage};
        await save(args.fixture,fixture);
      }
    })(context);
  }
  requests.push({venue:context.place.name,documents:context.documents.map(d=>d.id),transport,model:result.model,
    request_sha256:result.request_sha256,usage:result.usage,status:result.status,reason:result.reason});
  if(result.status!=='ok')throw Error('Context judgment '+result.status+' '+(result.reason||'')+' for '+context.place.name+' '+result.request_sha256);
  return result;
}
function publicUrl(value){
  try{const u=new URL(value);for(const k of [...u.searchParams.keys()])if(/^(?:key|sig|token|access_token|cookie|user_?id|openid|auth|session_id)$/i.test(k))u.searchParams.delete(k);return u.href;}catch{return '';}
}
const files=(await fs.readdir(args['five-city'])).filter(n=>n.endsWith('-ticket.json')).sort();
assert.equal(files.length,5);
const cases=[];
for(const file of files){
  const c=await json(path.join(args['five-city'],file));
  cases.push({id:c.task.id,city:c.task.city,start:c.started_at,visit:c.visit_date,calls:c.calls.map(q=>({...q,body:q.response??q.response_text}))});
}
const snap=await json(path.join(args.chimelong,'external-fixture-2026-11-26.json'));
const run=await json(path.join(args.chimelong,'product-evidence.json'));
cases.push({id:'chimelong-ticket',city:'广州',start:run.live['live-off'].started_at,visit:snap.visit_date,calls:snap.rows});

function sourcePages(c,reference){
  const pages=[];
  for(const [index,call] of c.calls.entries()){
    if(call.kind==='model'||call.kind==='map')continue;
    const req=call.request||{},kind=new URL(call.url).pathname.split('/').at(-1);
    const values=kind==='search'?call.body?.results||[]:[{...(typeof call.body==='object'?call.body:{}),
      content:typeof call.body==='string'?call.body:call.body?.content,url:req.url||call.url}];
    for(const [i,raw] of values.entries()){
      const doc={id:'call-'+(index+1)+'-'+(i+1),url:publicUrl(raw.url),title:raw.title||'',content:String(raw.content||''),date:raw.date,kind};
      if(!doc.url)continue;
      const saved=reference.documents[pages.length];
      assert.deepEqual([doc.id,doc.url,hash(doc.content),doc.content.length],[saved.id,saved.url,saved.body_sha256,saved.utf16_length]);
      pages.push(doc);
    }
  }
  assert.equal(pages.length,reference.documents.length);
  return pages;
}
const price=(e)=>({entity:e.entity_name,product:e.product_name,label:e.label,amount:e.amount,currency:e.currency,unit:e.unit,
  selected_date:e.selected_date,price_kind:e.price_kind,from_price:e.from_price,availability:e.availability,
  conditions:e.conditions||'',quote:e.quote||'',source_id:e.source_id,source_url:e.source_url,source_type:e.source_type,
  extraction:e.extraction,source_attribution:e.context_attribution||e.attribution,entry_rules:e.entry_rules});
const parsed=(v,doc,date)=>doc.kind==='fetch'&&/<html|<body|<article/i.test(doc.content)
  ?{...doc,...v.parseOfficialHtml(doc.content,doc.url,['ticket'],date)}:doc;
function extract(v,doc,ctx){
  const reasons=[],discarded=[];
  const blocks=v.attractionBlocks(doc,ctx.place,['ticket'],ctx.visit_date,{as_of_date:ctx.as_of,question:ctx.question,
    reject:r=>reasons.push(r),onDiscard:r=>discarded.push(r)});
  const source=v.attractionSource(doc.url,ctx.place);
  return {reasons,discarded,article:{id:doc.id,url:doc.url,label:doc.title,entity_bound:true,entity_name:ctx.place.name,
    publisher_type:source.type,provider:source.provider,publisher_verified:false,evidence_blocks:blocks}};
}
function catalog(v,ctx,articles){
  const c=v.buildTicketCatalog({...ctx,articles});return {rows:c.entries.map(price),audit:c.audit||[]};
}
function assess(v,extracted,ctx){
  const {article,reasons,discarded}=extracted;
  // The actual route short-circuits when no blocks survive; do not convert an
  // empty upstream article into a fictitious downstream publisher decision.
  return {extraction_reasons:reasons,discarded,source_type:article.publisher_type,block_count:article.evidence_blocks.length,
    blocks:article.evidence_blocks.map(b=>({format:b.format,text:b.text,conditions:b.conditions,price_kind:b.context_price_kind,
      extraction:b.extraction,product:b.product_name,date_check:b.date_check})),
    catalog:article.evidence_blocks.length?catalog(v,ctx,[article]):{rows:[],audit:[],status:'not_reached'}};
}
function assertPrior(computed,saved){
  assert.equal(computed.length,saved.length,'Before row count diverges');
  for(const [i,r] of computed.entries()){
    const s=saved[i];
    for(const k of ['entity','product','label','amount','currency','unit','selected_date','price_kind','from_price','availability','source_id'])
      assert.equal(r[k],s[k],'Before row drift at '+r.source_id+' '+k);
    for(const k of ['conditions','quote']){
      const brief=r[k].replace(/(?:\+86[ -]?)?1[3-9]\d{9}/g,'[mobile]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[email]').slice(0,560);
      assert.equal(brief,s[k],'Before excerpt drift '+k);
    }
  }
}
const records=[];
for(const c of cases){
  const ref=old.records.find(r=>r.id===c.id);
  const map=c.calls.find(x=>x.kind==='map'&&x.body?.pois?.length);
  const place=before.normalizePlace(map.body.pois[0],c.city,c.start);
  const ctx={question:'票价信息',place,as_of:ref.reference_as_of,visit_date:c.visit};
  const docs=sourcePages(c,ref);
  const candidates=docs.map(d=>parsed(after,d,c.visit));
  const assessment=await reviewTicketDocuments(candidates,ctx,env,{ticketContextJudge:judge});
  const selected=new Map(assessment.documents.map(v=>[v.id,v]));
  const buckets={before:[],rules:[],hybrid:[]};
  const documents=[];
  mock.timers.enable({apis:['Date'],now:new Date(c.start)});
  try{
    for(const [i,d] of docs.entries()){
      const first=extract(before,parsed(before,d,c.visit),ctx);
      const next=extract(after,candidates[i],ctx);
      const evaluation=selected.get(d.id);
      const semantic={...next,article:{...next.article,evidence_blocks:[...next.article.evidence_blocks,...(evaluation?.blocks||[])]}};
      const byArm={before:first,rules:next,hybrid:semantic},details={};
      for(const [label,x] of Object.entries(byArm)){
        details[label]=assess(label==='before'?before:after,x,ctx);
        if(x.article.evidence_blocks.length)buckets[label].push(x.article);
      }
      assert.equal(first.article.evidence_blocks.length,ref.documents[i].candidate.block_count);
      assertPrior(details.before.catalog.rows,ref.documents[i].candidate.per_document_rows);
      documents.push({id:d.id,url:d.url,title:d.title,kind:d.kind,utf16_length:d.content.length,body_sha256:hash(d.content),arms:details,
        model_review:evaluation||{decision:'not_requested'}});
    }
    const combined={};
    for(const [label,articles] of Object.entries(buckets))combined[label]=catalog(label==='before'?before:after,ctx,articles);
    assertPrior(combined.before.rows,ref.combined.candidate.rows);
    records.push({id:c.id,venue:place.name,visit_date:c.visit,as_of:ctx.as_of,review_status:assessment.status,documents,combined});
    console.log(c.id,docs.length,...Object.values(combined).map(x=>x.rows.length));
  }finally{mock.timers.reset();}
}
assert.equal(records.reduce((n,r)=>n+r.documents.length,0),66);
const moduleFiles=['lib/attraction-web-research.mjs','lib/attraction-ticket-scope.mjs','lib/ticket-page-context.mjs',
  'lib/ticket-context-model.mjs','lib/ticket-context-review.mjs','lib/ticket-presentation.mjs','lib/official-document.mjs'];
const revisions={};
for(const [arm,dir] of [['before',args.baseline],['after',args.candidate]]){
  revisions[arm]={};
  for(const f of moduleFiles){
    try{revisions[arm][f]=hash(await fs.readFile(path.join(dir,f)));}
    catch(e){if(e.code!=='ENOENT')throw e;}
  }
}
const summary={mode,question:'票价信息',page_network_requests:0,model:env.DEEPSEEK_MODEL,reasoning:'off',
  original_corpus_sha256:hash(await fs.readFile(args.original)),revisions,
  scope:'Independent parsing of every stored occurrence, with an additional bounded context pass. Counts and order of separate search, fetch, browser, writing and final-answer interactions are not tested by this experiment.',
  requests,records};
await save(args.out,summary);
function difference(oldRows,newRows){
  // Preserve a changed qualification, source, unit or attribution as a changed record.
  // This intentionally does not conflate multiple products merely because prices coincide.
  const key=r=>JSON.stringify([r.source_id,r.entity,r.product,r.label,r.amount,r.currency,r.unit,r.price_kind,
    r.from_price,r.selected_date,r.availability,r.conditions,r.entry_rules,r.extraction,r.source_attribution]);
  const oldKeys=new Set(oldRows.map(key)),newKeys=new Set(newRows.map(key));
  return {gained:newRows.filter(r=>!oldKeys.has(key(r))),lost:oldRows.filter(r=>!newKeys.has(key(r))),
    unchanged:newRows.filter(r=>oldKeys.has(key(r))).length};
}
if(args.delta){
  const diffs=records.map(r=>({id:r.id,venue:r.venue,
    rules:difference(r.combined.before.rows,r.combined.rules.rows),
    hybrid:difference(r.combined.before.rows,r.combined.hybrid.rows),
    model_increment:difference(r.combined.rules.rows,r.combined.hybrid.rows)}));
  await save(args.delta,diffs);
}
if(args.ledger){
  const esc=s=>String(s??'').replaceAll('|','／').replace(/\s+/g,' ').trim();
  const diag=a=>a.block_count
    ?a.block_count+' 块，'+a.catalog.rows.length+' 行'+(a.catalog.rows.length?'':'，'+[...new Set(a.catalog.audit.map(x=>x.reason))].join('、'))
    :'0 块，'+(a.extraction_reasons.join('、')||'无适用证据')+'，未进入目录';
  const heading=['# 66 份历史网页逐条对照','','同一份响应按调用和原位次登记。一次搜索可返回多份响应；多次出现同一 URL 均保留。只向模型提交已保存的网页片段，未联网重搜。表内记录各阶段实际处理结果，局部证据的拒绝理由和原文引文见对应 JSON。',''];
  for(const r of records){
    heading.push('## '+r.venue,'','游玩日 '+r.visit_date+'，共 '+r.documents.length+' 份响应。','','| 调用及位次 | 页面 | 改前 | 新规则 | 模型判读及校验 | 新规则加模型 |','|---|---|---|---|---|---|');
    for(const d of r.documents){
      const m=d.model_review,review=[m.decision,m.reason,m.model_reason,...(m.rejected||[]).map(x=>x.reason)].filter(Boolean).join(' · ');
      heading.push('| '+d.id+' | ['+esc(d.title||d.kind).replace(/[\[\]]/g,'')+'](<'+d.url+'>) | '+esc(diag(d.arms.before))+' | '+esc(diag(d.arms.rules))+' | '+esc(review)+' | '+esc(diag(d.arms.hybrid))+' |');
    }
    heading.push('');
  }
  await fs.mkdir(path.dirname(args.ledger),{recursive:true});
  await fs.writeFile(args.ledger,heading.join('\n')+'\n');
}
