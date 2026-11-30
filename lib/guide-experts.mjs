import {namedLinks} from '../public/demo/markdown-links.js';
import {collectSupplierEvidence} from './assistant-research.mjs';
import {supplierRecordId} from './research-evidence.mjs';
import {cleanSupplierAnswer,configuredTravelSuppliers} from './travel-suppliers.mjs';
import {visitorPages} from './visitor-sources.mjs';
import {matchesOfficialDocument,officialProfile} from './official-sources.mjs';
import {ticketQueryDate} from './ticket-query-date.mjs';

const names={flyai:'飞猪',meituan:'美团'};
const normalize=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
const placeKey=value=>normalize(value).replace(/(?:风景名胜区|风景区|景区)$/u,'');
const other=provider=>provider==='flyai'?'meituan':'flyai';

export function scheduledVisit(trip,name,city,day,scope) {
  if(city!==trip.city||!placeKey(name))return null;
  const matches=trip.activities.filter(activity=>{
    const place=trip.place_refs[activity.place];
    return placeKey(place?.name)===placeKey(name) &&
      !(scope?.place_id && placeKey(scope.name)===placeKey(name) && place?.providerId && place.providerId!==scope.place_id);
  });
  const today=matches.filter(activity=>activity.day===day);
  const selected=today.find(activity=>activity.id===scope?.activity_id);
  const activity=selected||(today.length===1?today[0]:matches.length===1?matches[0]:null);
  if(!activity)return null;
  return {name:trip.place_refs[activity.place].name,day:activity.day,date:trip.days[activity.day-1].date,
    minutes:activity.duration,duration_source:activity.duration_source||null,locked:!!activity.locked};
}

// Keep platform URLs and formatting for display. Long, opaque booking URLs do not
// belong in the model's reading copy; the original line numbers bind both views.
function readingCopy(line) {
  let text='',at=0;
  for(const link of namedLinks(line)){text+=line.slice(at,link.start)+link.label;at=link.end;}
  return text+line.slice(at);
}

// A guide is attributed advice. Operating timetables and live sale claims need
// their own dated evidence, even when a selector accidentally keeps the line.
function requiresSeparateEvidence(text,verification) {
  const clock=/\d{1,2}[:：]\d{2}|\d{1,2}\s*点(?:整|半|钟)?/;
  const operating=/开放时间|营业|开门|闭馆|闭园|停(?:止|售)|入场|散场|开演|演出时间|场次|全天开放|末班/;
  return clock.test(text)&&operating.test(text)
    || /(?:正常|照常|恢复)(?:对外)?(?:开放|营业|通行)|(?:没有|暂无|暂未|未查到|未找到).{0,32}(?:封闭|闭馆|闭园|停运|限流)(?:的)?(?:通知|公告)/u.test(text)
    || !!verification&&/全天开放|全年开放|临时(?:封闭|关闭|闭馆|闭园|管控|停运)|实时(?:库存|余量)|余票充足|有房可订/u.test(text)
    || /(?:官方|馆方|园方)(?:建议|推荐).{0,14}(?:时长|游览|分钟|小时)/.test(text)
    || /(?:保证|确保|一定|肯定)(?:有票|有房|有位|能订|不含过敏原)|(?:目前|现在|实时|当天)(?:尚有|还有|剩余|可订|有现房)\s*(?:\d|客房|票|房|座)/.test(text);
}

function requestedFragment(value,question) {
  const phrase=typeof value==='string'?value.trim():'';
  return phrase.length>=2 && phrase.length<=180 && normalize(question).includes(normalize(phrase))?phrase:null;
}

function clauseReference(value,clauses,question) {
  if(!Array.isArray(value))return requestedFragment(value,question);
  const selected=new Set(value.filter(Number.isInteger));
  return clauses.filter(([id])=>selected.has(id)).map(([,words])=>words).join('，')||null;
}

async function guideAssignment(task,clauses,run) {
  const provided=task.visitor.experts;
  let brief=provided;
  if(!brief){
    try {
      brief=await run.model('guide_assignment',{question:task.question,clauses,place:task.name,city:task.city,kind:task.visitor.kind,history:task.history?.slice(-3)});
    }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'guide_assignment_failed',code:error.code||error.name});}
  }
  const lead=Object.hasOwn(names,brief?.lead)?brief.lead:task.visitor.kind==='order'?'meituan':'flyai';
  return {lead,depth:brief?.depth||null,complement:clauseReference(brief?.complement,clauses,task.question),
    verify:clauseReference(brief?.verify,clauses,task.question),referent:clauseReference(brief?.referent,clauses,task.question)};
}

async function selectSections(blocks,task,assignment,clauses,run) {
  const documents=blocks.map(block=>{
    const lines=block.text.replace(/\r\n?/g,'\n').split('\n');
    const reading=lines.flatMap((line,index)=>{
      const text=readingCopy(line);
      return text.trim()&&!requiresSeparateEvidence(text,assignment.verify)?[[index+1,text]]:[];
    });
    return {block,lines,reading};
  }).filter(doc=>doc.reading.length);
  if(!documents.length)return {sections:[]};
  try{
    const selection=await run.model('guide_selection',{question:task.question,clauses,place:task.name,city:task.city,
      as_of_date:task.as_of_date,requirements:task.visitor.requirements,history:task.history?.slice(-4),
      preferences:task.preferences,scheduled_visit:task.scheduled_visit,assignment,
      documents:documents.map(({block,reading})=>({provider:block.provider,lines:reading}))});
    const verify=clauseReference(selection?.verify,clauses,task.question);
    const sections=[];
    for(const {block,lines,reading} of documents){
      const keep=Array.isArray(selection?.selections)?selection.selections.find(s=>s?.provider===block.provider)?.keep:null;
      if(!Array.isArray(keep))continue;
      const available=new Set(reading.filter(([,text])=>!verify||!requiresSeparateEvidence(text,verify)).map(([id])=>id));
      const chosen=new Set(keep.filter(id=>available.has(id)));
      const ids=[...chosen].sort((a,b)=>a-b);
      if(!ids.length)continue;
      const parts=[];
      for(const [index,id] of ids.entries()){
        if(index && id!==ids[index-1]+1)parts.push('');
        parts.push(lines[id-1]);
      }
      sections.push({provider:block.provider,record_id:block.record_id,ids,text:parts.join('\n')});
    }
    return {sections,verify,complement:clauseReference(selection?.complement,clauses,task.question)};
  }catch(error){
    run.signal.throwIfAborted();
    run.trace.push({stage:'guide_selection_failed',code:error.code||error.name});
    return {sections:[]};
  }
}

async function checkGuideFact(task,question,env,options) {
  const {run}=options;
  const date=task.as_of_date?ticketQueryDate(question,task.scheduled_visit?[task.scheduled_visit]:[],task.as_of_date).date:null;
  const lookup=[question,date,'官方公告'].filter(Boolean).join(' ');
  const pages=await visitorPages({...task,visitor:{...task.visitor,lookup}},env,options);
  const profile=officialProfile({name:task.name,city:task.city});
  const eligible=pages.filter(p=>p.source==='page'&&p.page_text&&(!profile||matchesOfficialDocument({url:p.url,title:p.label,content:p.page_text},profile)));
  if(eligible.length){
    try {
      const fact=await run.model('guide_fact_check',{question,original_question:task.question,place:task.name,city:task.city,date,as_of_date:task.as_of_date,
        pages:eligible.map(p=>({id:p.id,url:p.url,title:p.label,publisher:p.publisher,text:p.page_excerpt}))});
      const page=eligible.find(p=>p.id===fact.id);
      const quote=typeof fact.quote==='string'?fact.quote.trim():'';
      if(page&&quote.length>=4&&page.page_text.includes(quote)){
        const id='checked-'+page.id;
        return {answer:'**核对结果**　'+quote+' ['+id+']',source:{id,label:page.label,url:page.url,checked_at:page.checked_at,kind:'page'}};
      }
    }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'guide_fact_check_failed',code:error.code||error.name});}
  }
  return {answer:'**待核实**　关于“'+question+'”，这次没有查到能确认的适用公告或商品资料。',source:null};
}

export async function expertGuide(task,query,env,options) {
  const {run}=options;
  const clauses=task.question.split(/[，,。！？!?；;\n]+/u).map(s=>s.trim()).filter(Boolean).map((s,i)=>[i+1,s]);
  const assignment=await guideAssignment(task,clauses,run);
  const primary=assignment.lead,secondary=other(primary);
  const refers=assignment.referent;
  const prior=refers?(task.previous_guide||task.history?.findLast(m=>m.role==='assistant')?.content):null;
  const available=new Set(Array.isArray(options.supplierResults)?options.supplierResults.map(r=>r.provider):
    Object.entries(configuredTravelSuppliers(env)).filter(([,enabled])=>enabled).map(([provider])=>provider));
  const attempted=[],results=[];
  let blocks=[];
  async function consult(providers) {
    const active=providers.filter(p=>available.has(p)&&!attempted.includes(p));
    attempted.push(...active);
    const batches=await Promise.all(active.map(provider=>{
      const complementary=provider===secondary&&assignment.complement;
      const delegated=[!complementary&&assignment.complement,assignment.verify].filter(Boolean);
      const phrases=delegated.flatMap(part=>part.split(/[，,。！？!?；;\n]+/u).map(s=>s.trim()).filter(Boolean));
      const remaining=clauses.flatMap(([,words])=>{
        const rest=phrases.reduce((text,phrase)=>text.replace(phrase,''),words).trim();
        return rest&&(rest===words||rest.length>2)?[rest]:[];
      });
      const split=!!(assignment.complement||assignment.verify);
      const focus=complementary||(!split?task.question:remaining.join('，'))||
        (provider==='flyai'?'请介绍这里的游玩建议。':'请介绍这里的餐饮选择。');
      const history=split?query.history?.filter(m=>m.role!=='user'||normalize(m.content)!==normalize(task.question)):query.history;
      return collectSupplierEvidence({...query,question:focus,history,guide_assignment:{depth:assignment.depth,focus,
        ...(assignment.complement?{separate_domains:true}:{}),
        ...(prior?{previous_advice:readingCopy(prior),refers_to:refers}:{})}},
        env,{...options,supplierProviders:[provider],supplierTimeoutMs:Math.min(options.supplierTimeoutMs||75000,75000)});
    }));
    results.push(...batches.flat());
    blocks=results.filter(r=>r.ok&&r.content?.text).map(r=>({provider:r.provider,queried_at:r.queried_at,record_id:supplierRecordId(r),text:cleanSupplierAnswer(r.content.text)}));
  }
  const initial=assignment.complement?[primary,secondary]:[primary];
  await consult(initial);
  let selection=await selectSections(blocks,task,assignment,clauses,run);
  assignment.complement||=selection.complement||null;
  assignment.verify||=selection.verify||null;
  if((!selection.sections.length||assignment.complement)&&available.has(secondary)&&!attempted.includes(secondary)){
    await consult([secondary]);
    const expanded=await selectSections(blocks,task,assignment,clauses,run);
    if(expanded.sections.length)selection=expanded;
    assignment.verify||=expanded.verify||null;
  }
  const metadata=results.map(({provider,tool,status,metrics,error})=>({provider,tool,status,metrics,error}));
  const routing={domain:task.visitor.kind,strategy:'expert_guide',requested_lead:primary,initial_providers:attempted.filter(p=>initial.includes(p)),
    consulted:attempted,authors:selection.sections.map(s=>s.provider),verification:assignment.verify};
  run.trace.push({stage:'guide_handoff',...routing,selected:selection.sections.map(({provider,ids})=>({provider,lines:ids}))});
  if(!selection.sections.length){
    const fact=assignment.verify?await checkGuideFact(task,assignment.verify,env,options):null;
    return {fallback:true,metadata,routing,fact};
  }
  const sections=selection.sections;
  const readable=blocks.map(b=>({entity:{name:task.name},field:'guide',value:b.text,source_ids:[b.record_id]}));
  options.onResearchEvidence?.({materials:readable,excluded:[]},{phase:'readable'});
  const sources=sections.map(s=>({id:s.record_id,record_id:s.record_id,kind:'supplier_record',label:names[s.provider]+'攻略原文',
    checked_at:blocks.find(b=>b.record_id===s.record_id).queried_at,url:null}));
  const answer=sections.map(s=>sections.length===1?s.text:'**'+names[s.provider]+'建议**\n\n'+s.text);
  if(assignment.complement&&!sections.some(s=>s.provider===primary)){
    answer.unshift(names[primary]+'这次没有提供适用于这里的攻略。下面是'+names[secondary]+'对“'+assignment.complement+'”的建议。');
  }
  if(assignment.complement&&!sections.some(s=>s.provider===secondary)){
    answer.push('关于“'+assignment.complement+'”，这次没有取得'+names[secondary]+'可用的补充建议。');
  }
  const byline={type:'guide_source',authors:routing.authors,visit:task.scheduled_visit||null};
  const publicBlocks=[byline,...sections.map(s=>({type:'supplier_advice',id:s.record_id,record_id:s.record_id,
    provider:s.provider,queried_at:blocks.find(b=>b.record_id===s.record_id).queried_at,text:s.text,reviewed_excerpt:true}))];
  if(assignment.verify){
    run.publish?.({answer:answer.join('\n\n'),sources,blocks:publicBlocks,complete:false});
    run.report('正在核对“'+assignment.verify+'”');
    const fact=await checkGuideFact(task,assignment.verify,env,options);
    answer.push(fact.answer);if(fact.source)sources.push(fact.source);
    routing.verification_status=fact.source?'sourced':'unconfirmed';
    byline.verified=!!fact.source;
    run.publish?.({answer:answer.join('\n\n'),sources,blocks:publicBlocks,complete:true});
  }
  const materials=sections.map(s=>({entity:{name:task.name},field:'guide',value:s.text,source_ids:[s.record_id]}));
  const excluded=readable.filter(row=>!sources.some(source=>source.id===row.source_ids[0])).map(row=>({id:row.source_ids[0],reason:'not_selected'}));
  options.onResearchEvidence?.({materials,excluded},{phase:'final'});
  return {ok:true,answer:answer.join('\n\n'),sources,blocks:publicBlocks,supplier_results:metadata,routing,
    evidence_summary:{claims:materials.length,excluded_count:excluded.length},writer_trace:{presentation:'expert_sections',authors:routing.authors},links:[]};
}
