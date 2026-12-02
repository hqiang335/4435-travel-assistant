import {collectSupplierEvidence,supplierAdviceBlocks} from './assistant-research.mjs';
import {buildResearchEvidence} from './research-evidence.mjs';
import {expertGuide} from './guide-experts.mjs';
import {visitorPages} from './visitor-sources.mjs';
import {relevantClauses} from './writer-materials.mjs';
import {amapPlaceUrl} from './place-content.mjs';

const guideKinds=new Set(['guide','directory','exhibits','flexible_walk','order']);
const practical=new Set(['booking','access','admission']);
const label={meituan:'美团',flyai:'飞猪'};
const clean=v=>typeof v==='string'?v.trim():'';
const maxAdviceMs=52000;
function formatSection(part,records,strict){
  if(!part||typeof part!=='object')return null;
  const text=clean(part.text).replace(/\[[^\]\n]+\]\([^\n)]*\)|https?:\/\/\S+|\[(?:web-|record-|map-|supplier-)[^\]\n]+\]/g,'').trim();
  if(!text)return null;
  const used=[...new Set((Array.isArray(part.refs)?part.refs:[]).filter(id=>records.some(r=>r.id===id)))];
  if(strict && part.type==='fact'&&!used.length)return null;
  return {text,used,topic:clean(part.title).replace(/[#*\n]/g,''),style:part.style};
}
const mark=s=>s.used.map(id=>'['+id+']').join('');
function layout(result,rows,kind){
  if(kind==='directory'){
    const used=new Set(),namesSeen=new Set(),parts=[];
    for(const g of Array.isArray(result?.groups)?result.groups:[]){
      if(!g || !Array.isArray(g.names))continue;
      const names=[...new Set(g.names.map(clean).filter(n=>n&&!namesSeen.has(n)))];
      const section=formatSection({text:clean(g.title),refs:g.refs,type:'fact'},rows,true);
      if(!section||!names.length)continue;
      for(const id of section.used)used.add(id);
      for(const name of names)namesSeen.add(name);
      const normalize=text=>text.normalize('NFKC').replace(/[\s　·・]/g,'');
      const linkedPages=rows.filter(r=>section.used.includes(r.id)&&['page','search'].includes(r.source));
      const enumerated=linkedPages.some(r=>{
        const material=normalize(r.excerpt);
        return names.every(name=>material.includes(normalize(name)));
      });
      parts.push('**'+section.text+'**'+(g.complete===true&&enumerated?'（'+names.length+'个）':'')+'　'+names.join('、')+'。'+mark(section));
    }
    return parts.length?{answer:parts.join('\n\n'),used}:null;
  }
  const strict=practical.has(kind);
  const first=formatSection(result?.lead,rows,strict);
  const points=(Array.isArray(result?.points)?result.points:[]).map(v=>formatSection(v,rows,strict)).filter(Boolean);
  const tip=formatSection(result?.tip,rows,strict);
  const used=new Set([first,...points,tip].flatMap(x=>x?.used||[]));
  if(!first||strict&&rows.length&&!used.size||rows.length&&guideKinds.has(kind)&&!used.size)return null;
  const body=[first.text+mark(first)];
  if(points.length){
    if(kind!=='guide'&&result.heading&&points.length>1)body.push('### '+clean(result.heading).replace(/[#*\n]/g,''));
    body.push(points.map(s=>'- '+(s.topic?'**'+s.topic+'**　':'')+s.text+mark(s)).join('\n'));
  }
  if(tip)body.push((tip.topic?'**'+tip.topic+'**　':'')+tip.text+mark(tip));
  return {answer:body.join('\n\n'),used};
}
function rescue(rows,kind) {
  const advice=rows.filter(r=>r.source==='supplier').map(row=>({row,text:row.excerpt.split(/\n+/).map(s=>s.trim()).filter(s=>s.length>14&&!/^(?:如果您还|如果你还|希望以上|为[您你]推荐以下)/.test(s)).slice(0,4).join('\n\n') })).find(r=>r.text);
  if(guideKinds.has(kind)&&kind!=='directory'&&advice)return {answer:advice.text+' ['+advice.row.id+']',used:new Set([advice.row.id])};
  const r=rows.find(r=>r.source==='page')||rows[0];
  return {answer:r?'可以先看《'+r.label+'》，其中有和这次问题相关的说明。['+r.id+']':'这次连接未能读到这个地点的资料。',used:new Set(r?[r.id]:[])};
}
export async function answerVisitor(task,env,options) {
  const {run}=options,kind=task.visitor.kind;
  const wantsGuide=guideKinds.has(kind);
  const needsSources=wantsGuide||practical.has(kind)||kind==='coordinate'&&task.visitor.local_details;
  const needsPlatform=wantsGuide||kind==='coordinate'&&task.visitor.local_details;
  run.setRoute('visitor:'+kind);
  const query={...task,entity:{name:task.name,city:task.city},intent:'place',scope:'place',kinds:kind==='order'?['food']:['visit'],topics:[kind],required_topics:[kind],visit_date:task.scheduled_visit?.date||task.visit_date||null};
  const useExperts=['guide','flexible_walk','order'].includes(kind)&&!task.route_unverified&&options.routingStrategy!=='dual';
  let handoff;
  if(useExperts){
    handoff=await expertGuide(task,query,env,options);
    if(!handoff.fallback)return handoff;
  }
  if(needsSources)run.report(wantsGuide?'正在找场馆介绍、游玩攻略和实地体验':'正在查找场馆的参观服务和办理入口');
  const [articles,suppliers,mapped]=await Promise.all([
    needsSources?visitorPages({...task,visitor:{...task.visitor,kind:kind==='coordinate'?'flexible_walk':kind}},env,options):[],
    needsPlatform&&!useExperts?collectSupplierEvidence(query,env,{...options,supplierTimeoutMs:Math.min(options.supplierTimeoutMs||maxAdviceMs,maxAdviceMs)}):[],
    (!useExperts&&kind==='order'||kind==='access')&&options.detail?options.detail().catch(()=>null):null
  ]);
  const pool=buildResearchEvidence({...query,supplier_results:suppliers,articles:[],candidates:[]});
  const blocks=supplierAdviceBlocks(suppliers,pool);
  const rows=articles.slice();
  for(const b of blocks){
    if(!b.record_id)continue;
    rows.push({id:b.record_id,record_id:b.record_id,label:(label[b.provider]||'平台')+'旅行建议',source:'supplier',excerpt:relevantClauses(b.text,task.question,2300),checked_at:b.queried_at});
  }
  if(mapped){
    const v=[mapped.name,mapped.phone||mapped.telephone||mapped.tel,mapped.average_spend!=null?'平台参考人均：'+mapped.average_spend+'元':'',mapped.address].filter(Boolean).join('，');
    rows.push({id:'map-place',label:mapped.name+' · 高德地点信息',url:amapPlaceUrl(mapped.provider_id),source:'map',excerpt:v});
  }
  const history=(task.history||[]).slice(-6).map(x=>({role:x.role,content:relevantClauses(x.content,task.question,550)}));
  const data={question:task.question,kind,as_of_date:task.as_of_date,city:task.city,place:task.name,history,preferences:task.preferences,trip_context:task.trip_context,
    user_needs:task.visitor.requirements,requested_count:task.requested_count,route_unverified:task.route_unverified,records:rows.map(({id,label,source,publisher,role,url,excerpt,booking_entry})=>({id,label,source,publisher,role,url,excerpt,booking_entry}))};
  let written;
  if(handoff&&!rows.length){
    written={answer:'这次没有读到足以给出这份游玩攻略的资料。',used:new Set()};
  }else{
    try{
      run.report(wantsGuide?'正在挑适合你的看点与玩法':'正在整理给你的建议');
      const result=await run.model('visitor_answer',{...data,...(handoff?.fact?{separately_checked:handoff.routing.verification}:{})});
      written=layout(result,rows,kind);
      if(!written && kind==='directory' && rows.length){
        const list=await run.model('visitor_directory',data);
        written=layout(list,rows,kind);
        run.trace.push({stage:'visitor_directory_recovery',decision:written?'enumerated':'no_complete_list'});
      }
      if(written && ['guide','exhibits','flexible_walk'].includes(kind) && (task.visitor.requirements||[]).length){
        const material=rows.filter(r=>written.used.has(r.id)).map(r=>({id:r.id,label:r.label,source:r.source,
          excerpt:relevantClauses(r.excerpt,task.question+' '+(task.visitor.requirements||[]).join(' '),640)}));
        try{
          const edit=await run.model('visitor_editor',{question:task.question,place:task.name,requirements:task.visitor.requirements,
            history,kind,draft:result,material});
          const revised=edit.keep===true?null:layout(edit,rows,kind);
          if(revised)written=revised;
          run.trace.push({stage:'visitor_advice_review',decision:revised?'revised':'kept'});
        }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'visitor_advice_review',decision:'kept',code:error.code||error.name});}
      }
    }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'visitor_writer',status:'unavailable',code:error.code||error.name});}
  }
  written??=rescue(rows,kind);
  const entry=kind==='booking'&&rows.find(r=>r.booking_entry);
  if(entry && !written.used.has(entry.id)){
    written.answer+='\n\n**前往官方预约页面**　'+entry.label+'。['+entry.id+']';
    written.used.add(entry.id);
  }
  const sources=rows.filter(r=>written.used.has(r.id)).map(({id,label,url,record_id,checked_at,source})=>({id,label,url:url||null,record_id,checked_at,kind:source==='supplier'?'supplier_record':source}));
  if(handoff?.fact){
    written.answer+='\n\n'+handoff.fact.answer;
    if(handoff.fact.source)sources.push(handoff.fact.source);
    handoff.routing.verification_status=handoff.fact.source?'sourced':'unconfirmed';
  }
  const evidence=rows.map(r=>({entity:{name:task.name},field:r.source,value:r.excerpt,source_ids:[r.id]}));
  options.onResearchEvidence?.({materials:evidence,excluded:[]},{phase:'readable'});
  const decisions=rows.map(r=>({id:r.id,source:r.source,decision:written.used.has(r.id)?'用于正文':'已读，未用于正文'}));
  run.trace.push({stage:'visitor_answer',kind,decisions});
  options.onResearchEvidence?.({materials:evidence.filter(m=>written.used.has(m.source_ids[0])),excluded:decisions.filter(s=>!written.used.has(s.id))},{phase:'final'});
  return {ok:true,answer:written.answer,sources,blocks,supplier_results:handoff?.metadata||suppliers.map(r=>({provider:r.provider,tool:r.tool,status:r.status,metrics:r.metrics,error:r.error})),
    evidence_summary:{claims:evidence.length,excluded_count:decisions.filter(s=>!written.used.has(s.id)).length},
    routing:handoff?{...handoff.routing,strategy:'web_guide_fallback',authors:['main']}:{domain:kind,required_topics:task.visitor.requirements},writer_trace:{presentation:handoff?'web_guide_fallback':kind},links:[]};
}
