import {Annotation, END, START, StateGraph} from '@langchain/langgraph';
import {dateApplicability} from './place-fact-validation.mjs';
import {namedLinks} from '../public/demo/markdown-links.js';
import {collectSupplierEvidence,answerEvidenceTask} from './assistant-research.mjs';
import {supplierPageLeads} from './supplier-page-leads.mjs';
import {officialTopics} from './official-sources.mjs';
import {supplierRecordId} from './research-evidence.mjs';
import {cleanSupplierAnswer,configuredTravelSuppliers} from './travel-suppliers.mjs';
import {visitorPages} from './visitor-sources.mjs';
import {matchesOfficialDocument,officialProfile,inOfficialScope} from './official-sources.mjs';
import {ticketQueryDate} from './ticket-query-date.mjs';
import {readingTimetable} from './trip-reading-context.mjs';
import {normalizeResponseCitations} from './response-citations.mjs';

const names={flyai:'飞猪',meituan:'美团'};
const normalize=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
const placeKey=value=>normalize(value).replace(/(?:风景名胜区|风景区|景区)$/u,'');
const other=provider=>provider==='flyai'?'meituan':'flyai';

export function scheduledVisit(trip,name,city,day,scope,displayed=[]) {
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
  const row=readingTimetable(trip,displayed).find(row=>row.activity_id===activity.id);
  return {name:trip.place_refs[activity.place].name,day:activity.day,date:trip.days[activity.day-1].date,
    minutes:activity.duration,duration_source:activity.duration_source||null,locked:!!activity.locked,
    ...(row&&{time_labels:row.time_labels})};
}

// Keep platform URLs and formatting for display. Long, opaque booking URLs do not
// belong in the model's reading copy; the original line numbers bind both views.
function readingCopy(line) {
  let text='',at=0;
  for(const link of namedLinks(line)){text+=line.slice(at,link.start)+link.label;at=link.end;}
  return text+line.slice(at);
}

function keepNamedLinks(excerpt,original) {
  const shown=new Set(namedLinks(excerpt).map(link=>link.label));
  const relevant=new Map();
  for(const link of namedLinks(original)){
    const label=link.label;
    if(shown.has(label)||label.length<2||label.length>80||!excerpt.includes(label)||
      /^(?:官网|详情|原文|链接|预订|购票|查看详情|点击查看)$/u.test(label))continue;
    try{
      const url=new URL(link.url);
      if(url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='dpurl.cn'))continue;
    }catch{continue;}
    const match=relevant.get(label);
    if(match===undefined)relevant.set(label,link);
    else if(match&&match.url!==link.url)relevant.set(label,null);
  }
  const links=[...relevant.values()].filter(Boolean).map(link=>original.slice(link.start,link.end));
  return links.length?excerpt+'\n\n'+links.join(' · '):excerpt;
}

// A guide is attributed advice. Operating timetables and live sale claims need
// their own dated evidence, even when a selector accidentally keeps the line.
function requiresSeparateEvidence(text,verification) {
  const clock=/\d{1,2}[:：]\d{2}|\d{1,2}\s*点(?:整|半|钟)?/;
  const operating=/开放时间|营业|开门|闭馆|闭园|停(?:止|售)|入场|散场|开演|演出时间|场次|全天开放|末班|服务时间|全天可进|全天可入/;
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

// General ticketing for a performance belongs with the venue description.
function verificationFor(task,words){
  if(task.visitor.focus==='performances'&&!/(?:\d|今天|明天|当天|今晚|本周|周[一二三四五六日]|具体场次|排期|几点|票价|多少钱|余票|预约|预订|售罄|票种|实名|免票政策)/u.test(task.question))return null;
  if(task.visitor.focus==='performances'&&/^(?:一般|通常)?(?:需要|要不要|要|需不需要|用不用)(?:另行|另外|单独|提前)?(?:买票|购票|门票|收费)(?:吗|么)?$/u.test(words||''))return null;
  if(words){
    // A model-picked clause can drop a specialty keyword the full question carries
    // (eval T15: Songcheng "演出" vanished from the verify clause, so the ticket
    // product filter wrongly excluded the show). Ticket product scoping reads this
    // string, so keep the traveler's complete semantic scope for ticket checks
    // instead of the truncated clause. Non-ticket verifications keep their clause.
    if(/门票|买票|购票|票价|票种|免票|余票|预约|收费|多少钱/.test(words))return task.question.trim();
    return words;
  }
  // An explicit request for ticket information needs its own evidence even if
  // both models leave the verification field empty in a combined guide.
  for(const clause of task.question.split(/[，,。！？!?；;\n]/u)){
    if(/(?:不(?:用|需要|必)|不要|别).{0,8}(?:门票|票价|票务|票种|余票|预约政策)/u.test(clause))continue;
    const ticket=clause.match(/门票(?:信息|价格|费用|政策|多少钱|怎么买|套餐)|票务(?:信息|规则)|票价|票种|免票政策|余票|实名预约规则|园内项目(?:价格|收费)|开放(?:时间|信息)|营业时间|当前活动/u);
    if(ticket)return clause.trim();
  }
  return null;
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
    verify:verificationFor(task,clauseReference(brief?.verify,clauses,task.question)),referent:clauseReference(brief?.referent,clauses,task.question)};
}

async function selectSections(blocks,task,assignment,clauses,run) {
  const documents=blocks.map(block=>{
    const lines=block.text.replace(/\r\n?/g,'\n').split('\n');
    let operatingTable=false,separateTicketSection=false;
    const reading=lines.flatMap((line,index)=>{
      const text=readingCopy(line);
      if(/^\s*#{1,6}\s+/.test(text)){
        separateTicketSection=!!assignment.verify&&/门票|票价|收费|票种/.test(assignment.verify)&&/门票|票价|票种/.test(text);
        // The supplement replaces this section, including its old "price not
        // returned" paragraph. Keeping both caused the final model to repeat
        // the same price or revive the expert's obsolete missing-price claim.
        if(separateTicketSection||/开放时间|营业时间/.test(text))return [];
      }
      if(separateTicketSection)return [];
      if(/^\s*\|/u.test(text)){
        if(/开园|开馆|清园|入园|开演|散场|停止入场|营业时间|开放时间|演出场次/u.test(text))operatingTable=true;
        if(operatingTable)return [];
      }else operatingTable=false;
      // A supplier search is a list of candidates, not a complete venue register.
      const claimsComplete=task.visitor.focus==='performances'&&/(?:只有|仅有|唯一(?:的)?|仅此)\s*[一1两二三四五六七八九\d]*\s*(?:家|处|个场所|个场馆)/u.test(text);
      return text.trim()&&!claimsComplete&&!requiresSeparateEvidence(text,assignment.verify)?[[index+1,text]]:[];
    });
    return {block,lines,reading};
  }).filter(doc=>doc.reading.length);
  if(!documents.length)return {sections:[]};
  try{
    const selection=await run.model('guide_selection',{question:task.question,clauses,place:task.name,city:task.city,
      as_of_date:task.as_of_date,requirements:task.visitor.requirements,history:task.history?.slice(-4),
      preferences:task.preferences,scheduled_visit:task.scheduled_visit,assignment,
      documents:documents.map(({block,reading})=>({provider:block.provider,lines:reading}))});
    const verify=verificationFor(task,clauseReference(selection?.verify,clauses,task.question));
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
      sections.push({provider:block.provider,record_id:block.record_id,ids,text:keepNamedLinks(parts.join('\n'),block.text)});
    }
    return {sections,verify,complement:clauseReference(selection?.complement,clauses,task.question)};
  }catch(error){
    run.signal.throwIfAborted();
    run.trace.push({stage:'guide_selection_failed',code:error.code||error.name});
    return {sections:[]};
  }
}

async function checkGuideFact(task,question,env,options,expertResults=[]) {
  const {run}=options;
  const date=(task.as_of_date?ticketQueryDate(question,task.scheduled_visit?[task.scheduled_visit]:[],task.as_of_date).date:null)||task.scheduled_visit?.date||task.visit_date||null;
  const lookup=[question,date,'官方公告'].filter(Boolean).join(' ');
  const profile=officialProfile({name:task.name,city:task.city});
  const topic=/门票|买票|免票|票价|收费/.test(question)?'ticket':/预约|预订/.test(question)?'reservation':/开门|开放|营业|闭馆/.test(question)?'opening':null;
  const place={name:task.name,city:task.city},sourceLeads=supplierPageLeads(expertResults,place);
  if(sourceLeads.length){
    const topics=officialTopics(question);
    const result=await answerEvidenceTask({intent:'place',scope:'place',place,entity:place,city:task.city,question,
      required_topics:topics.length?topics:[topic||'opening'],visit_date:date,as_of_date:task.as_of_date,
      live_lookup:true,history:task.history,preferences:task.preferences||[]},env,{...options,sourceLeads,
      supplierResults:[],baseEvidence:{place,candidates:[],sources:[],errors:[]},
      // The guide and this supplement are one deliverable, reviewed together
      // by the main flow; do not publish an unrelated intermediate answer.
      run:{...run,publish(){}}});
    return {answer:result.answer,sources:result.sources,blocks:result.blocks,booking_entries:result.booking_entries,
      live_status:result.live_status,articles:result.articles,source:result.sources?.find(s=>s.url)};
  }
  const column=topic&&profile?.columns.find(c=>c.topics.includes(topic)&&inOfficialScope(c.url,profile));
  const pages=await visitorPages({...task,visitor:{...task.visitor,lookup}},env,{...options,officialColumn:column,officialProfile:profile});
  const eligible=pages.filter(p=>p.source==='page'&&p.page_text&&(!profile||matchesOfficialDocument({url:p.url,title:p.label,content:p.page_text},profile)));
  if(eligible.length){
    try {
      const fact=await run.model('guide_fact_check',{question,original_question:task.question,place:task.name,city:task.city,date,as_of_date:task.as_of_date,
        pages:eligible.map(p=>({id:p.id,url:p.url,title:p.label,publisher:p.publisher,text:p.page_excerpt}))});
      const page=eligible.find(p=>p.id===fact.id);
      const quote=typeof fact.quote==='string'?fact.quote.trim():'';
      const aboutTickets=/票|收费|免费|价钱|价格/.test(question);
      const aboutHours=/几点|时段|场次|排期|开演/.test(question);
      if(page&&quote.length>=4&&quote.length<=450&&page.page_text.includes(quote)&&
        (!aboutTickets||/票|收费|免费|免收|元|价格|实名预约/.test(quote))&&
        (!aboutHours||/\d{1,2}[：:点时]|暂停|停演|全天|每[周日天]|场次/.test(quote))&&
        (!date||dateApplicability(quote,date,{reference:task.as_of_date}).status!=='outside')){
        const id='checked-'+page.id;
        return {answer:'**核对结果**　'+quote+' ['+id+']',source:{id,label:page.label,url:page.url,checked_at:page.checked_at,kind:'page'}};
      }
    }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'guide_fact_check_failed',code:error.code||error.name});}
  }
  return {answer:'**待核实**　关于“'+question+'”，这次没有查到能确认的适用公告或商品资料。',source:null};
}

const guideNode = name => (state, config) => config.context.turn()[name](state);
export const guideGraph = new StateGraph(Annotation.Root({
  selection:Annotation(), retry:Annotation(), needsSecondary:Annotation(), result:Annotation(),
}))
  .addNode('read_primary',guideNode('primary'))
  .addNode('retry_primary',guideNode('retry'))
  .addNode('check_coverage',guideNode('coverage'))
  .addNode('read_secondary',guideNode('secondary'))
  .addNode('publish',guideNode('publish'))
  .addEdge(START,'read_primary')
  .addConditionalEdges('read_primary',s=>s.retry?'retry':'checked',{retry:'retry_primary',checked:'check_coverage'})
  .addEdge('retry_primary','check_coverage')
  .addConditionalEdges('check_coverage',s=>s.needsSecondary?'supplement':'done',{supplement:'read_secondary',done:'publish'})
  .addEdge('read_secondary','publish').addEdge('publish',END)
  .compile({name:'expert_guide'});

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
  async function consult(providers,followup) {
    const active=providers.filter(p=>available.has(p)&&(followup||!attempted.includes(p)));
    for(const p of active)if(!attempted.includes(p))attempted.push(p);
    const batches=await Promise.all(active.map(provider=>{
      const complementary=provider===secondary&&assignment.complement;
      const delegated=[!complementary&&assignment.complement].filter(Boolean);
      const phrases=delegated.flatMap(part=>part.split(/[，,。！？!?；;\n]+/u).map(s=>s.trim()).filter(Boolean));
      const remaining=clauses.flatMap(([,words])=>{
        const rest=phrases.reduce((text,phrase)=>text.replace(phrase,''),words).trim();
        return rest&&(rest===words||rest.length>2)?[rest]:[];
      });
      const split=!!assignment.complement;
      const focus=followup||complementary||(!split?task.question:remaining.join('，'))||
        (provider==='flyai'?'请介绍这里的游玩建议。':'请介绍这里的餐饮选择。');
      const history=split?query.history?.filter(m=>m.role!=='user'||normalize(m.content)!==normalize(task.question)):query.history;
      return collectSupplierEvidence({...query,question:focus,history,guide_assignment:{depth:assignment.depth,focus,subject:task.visitor.focus,
        ...(assignment.complement?{separate_domains:true}:{}),
        ...(prior?{previous_advice:readingCopy(prior),refers_to:refers}:{})}},
        env,{...options,supplierProviders:[provider],supplierTimeoutMs:Math.min(options.supplierTimeoutMs||75000,75000)});
    }));
    for(const result of batches.flat()){
      const prior=results.findIndex(r=>r.provider===result.provider);
      if(prior<0)results.push(result);
      else if(result.ok)results[prior]=result;
    }
    blocks=results.filter(r=>r.ok&&r.content?.text).map(r=>({provider:r.provider,queried_at:r.queried_at,record_id:supplierRecordId(r),text:cleanSupplierAnswer(r.content.text)}));
  }
  const initial=assignment.complement?[primary,secondary]:[primary];
  async function readPrimary(){
    await consult(initial);
    const selection=await selectSections(blocks,task,assignment,clauses,run);
    const primaryResult=results.find(r=>r.provider===primary);
    const retry=(task.visitor.focus==='performances'||primaryResult?.error?.code==='invalid_response')&&primaryResult&&!selection.sections.some(s=>s.provider===primary)&&
     !['rate_limited','unauthorized','not_configured','invalid_request'].includes(primaryResult.error?.code)&&
     !options.supplierResults&&(!run.started||Date.now()-run.started<65000);
    return {selection,retry:!!retry};
  }
  async function retryPrimary(){
    const primaryResult=results.find(r=>r.provider===primary);
    run.trace.push({stage:'guide_primary_retry',provider:primary,reason:primaryResult.error?.code||'no_usable_sections'});
    const focus=task.visitor.focus==='performances'?'请从能定位到的剧场或茶座中选取有依据的演出地点，给出店名、在景区内的位置线索与通常的进场方式。':
      '请提供有出处的园内看点和按本轮同行条件实际可走的游览顺序。';
    await consult([primary],task.name+'。'+task.question+' '+focus);
    return {selection:await selectSections(blocks,task,assignment,clauses,run)};
  }
  function checkCoverage({selection}){
    assignment.complement||=selection.complement||null;
    assignment.verify||=selection.verify||null;
    return {needsSecondary:!!((!selection.sections.length||assignment.complement)&&available.has(secondary)&&!attempted.includes(secondary))};
  }
  async function readSecondary({selection}){
    await consult([secondary]);
    const expanded=await selectSections(blocks,task,assignment,clauses,run);
    assignment.verify||=expanded.verify||null;
    return {selection:expanded.sections.length?expanded:selection};
  }
  async function publish({selection}){
    const metadata=results.map(({provider,tool,status,metrics,error})=>({provider,tool,status,metrics,error}));
    const routing={domain:task.visitor.kind,strategy:'expert_guide',requested_lead:primary,initial_providers:attempted.filter(p=>initial.includes(p)),
      consulted:attempted,authors:selection.sections.map(s=>s.provider),verification:assignment.verify};
    run.trace.push({stage:'guide_handoff',...routing,selected:selection.sections.map(({provider,ids})=>({provider,lines:ids}))});
    if(!selection.sections.length){
      const fact=assignment.verify?await checkGuideFact(task,assignment.verify,env,options,results):null;
      return {fallback:true,metadata,routing,fact};
    }
    const sections=selection.sections;
    const readable=blocks.map(b=>({entity:{name:task.name},field:'guide',value:b.text,source_ids:[b.record_id]}));
    options.onResearchEvidence?.({materials:readable,excluded:[]},{phase:'readable'});
    const sources=sections.map(s=>({id:s.record_id,record_id:s.record_id,kind:'supplier_record',label:names[s.provider]+'攻略原文',
      checked_at:blocks.find(b=>b.record_id===s.record_id).queried_at,url:null}));
    const answer=sections.map(s=>normalizeResponseCitations(sections.length===1?s.text:'**'+names[s.provider]+'建议**\n\n'+s.text,sources));
    if(assignment.complement&&!sections.some(s=>s.provider===primary)){
      answer.unshift(names[primary]+'这次没有提供适用于这里的攻略。下面是'+names[secondary]+'对“'+assignment.complement+'”的建议。');
    }else if(!sections.some(s=>s.provider===primary)){
      answer.unshift(names[primary]+'这次没有返回可采用的场所资料。以下游玩建议来自'+names[secondary]+'。');
    }
    if(assignment.complement&&!sections.some(s=>s.provider===secondary)){
      answer.push('关于“'+assignment.complement+'”，这次没有取得'+names[secondary]+'可用的补充建议。');
    }
    const byline={type:'guide_source',authors:routing.authors,visit:task.scheduled_visit||null};
    const publicBlocks=[byline,...sections.map(s=>({type:'supplier_advice',id:s.record_id,record_id:s.record_id,
      provider:s.provider,queried_at:blocks.find(b=>b.record_id===s.record_id).queried_at,text:s.text,
      full_text:blocks.find(b=>b.record_id===s.record_id).text,reviewed_excerpt:true}))];
    let fact;
    if(assignment.verify){
      run.report('正在核对“'+assignment.verify+'”');
      fact=await checkGuideFact(task,assignment.verify,env,options,results);
      // Put the concrete answer before the long guide. The main flow then
      // reviews both in full and only rewrites the lines that need integration.
      answer.unshift(fact.answer);sources.push(...(fact.sources||[fact.source]).filter(Boolean));
      routing.verification_status=fact.source?'sourced':'unconfirmed';
      byline.verified=!!fact.source;
    }
    const materials=sections.map(s=>({entity:{name:task.name},field:'guide',value:s.text,source_ids:[s.record_id]}));
    const excluded=readable.filter(row=>!sources.some(source=>source.id===row.source_ids[0])).map(row=>({id:row.source_ids[0],reason:'not_selected'}));
    options.onResearchEvidence?.({materials,excluded},{phase:'final'});
    return {ok:true,answer:answer.join('\n\n'),sources,blocks:publicBlocks,supplier_results:metadata,routing,
      ...(fact?.live_status&&{live_status:fact.live_status,booking_entries:fact.booking_entries||[],articles:fact.articles||[]}),
      evidence_summary:{claims:materials.length,excluded_count:excluded.length},writer_trace:{presentation:'expert_sections',authors:routing.authors},links:[]};
  }
  const stages={primary:readPrimary,retry:retryPrimary,coverage:checkCoverage,secondary:readSecondary,
    publish:async state=>({result:await publish(state)})};
  const final=await guideGraph.invoke({retry:false},{context:{turn:()=>stages},signal:run.signal});
  return final.result;
}
