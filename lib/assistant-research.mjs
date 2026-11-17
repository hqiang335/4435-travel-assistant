import {modelConfig} from './assistant-model.mjs';
import {enforceOfficialAnswerBounds} from './official-answer-check.mjs';
import {skills, skillVersion} from './agent-skills.mjs';
import {queryTravelSupplier, configuredTravelSuppliers, redactSupplierSecrets} from './travel-suppliers.mjs';
import {get_place_details, resolve_places} from './place-service.mjs';
import {createPlaceDiscovery, matchesKind} from './place-discovery.mjs';
import {researchPlace} from './place-research.mjs';
import {amapPlaceUrl, getPlaceOpenOptions} from './place-content.mjs';
import {planSupplierRoute, decideSupplierSupplement} from './supplier-routing.mjs';
import {buildResearchEvidence, prepareWriterContext, requiredEvidenceTopics} from './research-evidence.mjs';
import {reviewEvidenceAnswer,safeAnswerPrefix} from './answer-evidence-review.mjs';
import {partialAnswer,readModelResponse} from './model-stream.mjs';
import {parseModelJSON} from './model-json.mjs';
import {cacheKey,evidenceConditions,evidenceFreshness} from './assistant-evidence-cache.mjs';
import {buildTicketCatalog,renderTicketCatalog} from './ticket-presentation.mjs';

const uniqueSources = values => [...new Map(values.filter(s => s?.id).map(s => [s.id, s])).values()];
const sourceMetadata = article => Object.fromEntries(Object.entries(article).filter(([key]) => !['passage','evidence_blocks'].includes(key)));
const usable = r => r?.ok && (r.content?.text?.trim() || r.items?.length);
const topicsOf = task => [...new Set([...(task.topics || []), task.question].filter(Boolean))];
const configuredProviders = env => Object.entries(configuredTravelSuppliers(env)).filter(([,enabled])=>enabled).map(([provider])=>provider);
export const hasSupplierResearch = (env, options = {}) => Array.isArray(options.supplierResults) || configuredProviders(env).length > 0;
export function supplierAdviceBlocks(results = [], evidence = {}) {
  return results.filter(r => r?.ok && r.content?.text?.trim()).map(r => {
    const record=(evidence.records||[]).find(item=>item.provider===r.provider&&(r.request_id?item.request_id===r.request_id:item.queried_at===r.queried_at));
    return {type:'supplier_advice',id:record?.record_id||record?.id,record_id:record?.record_id||record?.id,provider:r.provider,queried_at:r.queried_at,text:r.content.text,sources:r.sources||[]};
  });
}
export async function collectSupplierEvidence(task, env, options = {}) {
  const frozen=Array.isArray(options.supplierResults);
  const providers=[...new Set(options.supplierProviders||(frozen?options.supplierResults.map(r=>r.provider):configuredProviders(env)))];
  if(frozen)return structuredClone(options.supplierResults.filter(r=>providers.includes(r.provider)));
  const query = options.supplierQuery || queryTravelSupplier;
  return Promise.all(providers.map(async provider => {
    const entity=task.place||task.entity;
    const input = {provider, tool:'consult', question:task.question, city:task.city, visit_date:task.visit_date,
      // Foreign Amap IDs are never presented as supplier-owned entity IDs.
      scope:task.scope,...(entity?.name?{entity:{name:entity.name,address:entity.address,city:entity.city||task.city}}:{}),
      topics:task.topics || [], preferences:{budget:task.budget??null,kinds:task.kinds||[],keyword:task.keyword||'',exclude_terms:task.exclude_terms||[],exclude_ids:task.exclude_ids||[],excluded_places:task.excluded_places||[],memory:task.preferences||[],user_history:(task.history||[]).filter(item=>item.role==='user').map(item=>({role:'user',content:item.content}))}};
    const key=JSON.stringify(input),cache=options.supplierRequestCache;
    if(cache?.has(key)){
      const cached=await cache.get(key);options.signal?.throwIfAborted();
      return {...structuredClone(cached),metrics:{...cached.metrics,requests:0},cache:{hit:true,scope:'request'}};
    }
    const progress=task.intent==='discover'?(/餐|吃|美食|火锅/.test(task.question)?'正在查找合适餐厅':'正在查找合适地点'):'正在核对门店与景点资料';
    const invoke = () => {options.report?.(progress);return query(input, env, {supplierFetch:options.supplierFetch, signal:options.signal, timeoutMs:options.supplierTimeoutMs || 110000, report:()=>{}, onEvent:options.onSupplierEvent});};
    const pending=(async()=>{
    try {
      const raw = options.run ? await options.run.tool('supplier_'+provider, {city:task.city,scope:task.scope,topics:task.topics}, invoke) : await invoke();
      const result={...raw,queried_topics:task.required_topics||requiredEvidenceTopics(task)};
      options.signal?.throwIfAborted();
      if (options.run) options.run.usage.supplier_calls += result.metrics?.requests || 0;
      options.onSupplierResult?.(result);
      return result;
    } catch {
      options.signal?.throwIfAborted();
      return {ok:false, status:'error', provider, tool:'consult', content:{text:''}, items:[], sources:[], error:{code:'upstream_error',message:'供应商查询未完成'}, metrics:{requests:0}, missing_fields:[]};
    }
    })();
    cache?.set(key,pending);
    return pending;
  }));
}
function uniqueScenicAreaAlias(task,candidates=[]) {
  if(task.intent!=='discover'||task.scope!=='inside'||!task.entity?.name)return null;
  const nameKey=value=>String(value||'').normalize('NFKC').replace(/\s/g,'').replace(/(?:风景名胜区|风景区|景区)$/,'');
  const expected=nameKey(task.entity.name);
  if(expected.length<2)return null;
  const matches=candidates.filter(place=>place.provider_id&&place.location&&place.city_match!==false&&nameKey(place.name)===expected&&
    !/地铁站|公交车站|停车场|游客中心|售票|检票|出入口|[东南西北]门$/.test(place.name)&&
    (String(place.typecode||'').split(/[|;,]/).some(code=>/^11\d{4}$/.test(code.trim()))||/风景名胜|旅游景点|风景区|公园广场/.test(place.category||'')));
  return matches.length===1?matches[0]:null;
}
export async function collectBaseEvidence(task, env, options = {}) {
  // Only the current request's server-owned resolution may fill this explicit
  // area alias. Frozen base evidence otherwise remains untouched and offline.
  const resolvedArea=uniqueScenicAreaAlias(task,options.resolvedAreaCandidates);
  if(options.baseEvidence&&!resolvedArea)return structuredClone(options.baseEvidence);
  let place = task.place || resolvedArea || null, candidates = [], errors = [];
  try {
    if (!place && task.entity?.provider_id) {
      const result = await get_place_details({city:task.city,provider_id:task.entity.provider_id}, env, options.providerFetch);
      if (result.ok) place = result.place;
      else errors.push({stage:'place_identity',code:result.code || 'unavailable'});
    }
    if (!place && task.entity?.name) {
      const result = await resolve_places({city:task.city,text:task.entity.name},env,options.providerFetch);
      const exact = (result.candidates || []).filter(p => p.name.normalize('NFKC') === task.entity.name.normalize('NFKC'));
      const areaAlias=uniqueScenicAreaAlias(task,result.candidates);
      if (exact.length === 1) place = exact[0];
      else if(areaAlias)place=areaAlias;
      else errors.push({stage:'place_identity',code:result.candidates?.length?'ambiguous':'unavailable'});
    }
    if (task.scope === 'city' || task.intent === 'discover' && place) {
      const discovery = createPlaceDiscovery(env,options);
      const found = await discovery.search({city:task.city,anchor:place,scope:task.scope || 'nearby',kinds:task.kinds?.length?task.kinds:['restaurant'],keyword:task.keyword || '',budget:task.budget??null,exclude_terms:task.exclude_terms || [],exclude_ids:task.exclude_ids || []});
      candidates = found.candidates;
    }
  } catch {
    options.signal?.throwIfAborted();
    errors.push({stage:'base_evidence',code:'unavailable'});
  }
  const sources = uniqueSources([
    ...(place ? [{id:'amap-place',label:place.name+' · 高德地图',provider:'高德地图',url:amapPlaceUrl(place.provider_id),checked_at:place.source?.fetched_at},...(place.content?.sources || [])] : []),
    ...candidates.map(p => ({id:p.source_id || 'poi-'+p.provider_id,label:p.name+' · 高德地图',provider:'高德地图',url:amapPlaceUrl(p.provider_id)})),
  ]);
  return {place,candidates,sources,errors};
}
export function researchGap(context) {
  if(context.evidence){
    const gaps=context.evidence.gaps||[];
    const relevant=gaps.filter(gap=>['basis','conflict'].includes(gap.kind)||gap.kind==='content');
    if(!relevant.length)return null;
    const kinds=new Set(relevant.map(gap=>gap.kind)),topics=[...new Set(relevant.map(gap=>gap.topic))];
    return {reason:kinds.has('conflict')?'conflict_verification':kinds.has('basis')?'basis_verification':'content_gap',topic:context.question,topics};
  }
  const topics = topicsOf(context).join(' ');
  if (/预约|订位|订座|入场|门票|票价|reservation|admission/.test(topics)) return {reason:'policy_verification',topic:context.question};
  if (/推荐菜|招牌菜|菜单|点什么|dishes|menu/.test(topics)) return {reason:'menu_verification',topic:context.question};
  if (context.research_request?.length) return {reason:'topic_gap',topic:context.research_request.join(' ')};
  if (!(context.supplier_results || []).some(usable) && !context.place?.content?.summary && !context.candidates?.length) return {reason:'supplier_unavailable',topic:context.question};
  return null;
}
export async function supplementEvidence(context, env, options = {}) {
  const gap = researchGap(context);
  if (options.allowWebResearch === false || !gap) return {articles:[],sources:[],research_reason:null,errors:[]};
  if (!env.DEEPSEEK_API_KEY) return {articles:[],sources:[],research_reason:gap.reason,errors:[{stage:'web',code:'not_configured'}]};
  const target = context.place || {name:context.entity?.name || context.city,city:context.city};
  try {
    const articles = await researchPlace(target,gap.topic,env,{...options,visit_date:context.visit_date,idPrefix:'web-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7)});
    const sources = articles.map(sourceMetadata);
    const result = {articles,sources,research_reason:gap.reason,errors:articles.length?[]:[{stage:'web',code:'no_matching_content'}]};
    options.onResearchResult?.(result);
    return result;
  } catch {
    options.signal?.throwIfAborted();
    const result = {articles:[],sources:[],research_reason:gap.reason,errors:[{stage:'web',code:'unavailable'}]};
    options.onResearchResult?.(result);
    return result;
  }
}
function normalizeCitations(text,sources) {
  const known=new Set(sources.map(source=>source.id));
  return text.replace(/\[([^\]\n]+)\](?!\()/g,(token,value)=>{
    const id=value.trim();
    if(known.has(id))return '['+id+']';
    const prefixed=/^(?:source_id|citation|source)\s*[:：]\s*(.+)$/i.exec(id);
    if(prefixed){
      const reference=prefixed[1].trim();
      if(known.has(reference))return '['+reference+']';
      return /^[1-9]\d*$/.test(reference)&&sources[Number(reference)-1]?'['+sources[Number(reference)-1].id+']':'';
    }
    if(/^供应商-(?:meituan|flyai)-[A-Za-z0-9_-]+$/.test(id)){
      const translated=id.replace(/^供应商-/,'supplier-');
      return known.has(translated)?'['+translated+']':'';
    }
    if(/^[1-9]\d*$/.test(id)&&sources[Number(id)-1])return '['+sources[Number(id)-1].id+']';
    // Remove only recognizable internal citation placeholders. Ordinary bracketed
    // prose, such as [素食] or [vegan], must remain unchanged.
    if(id==='source_id'||id==='供应商原文'||/^(?:supplier-(?:meituan|flyai)-|record-|claim-|poi-|amap-|article-|web-|near-)[A-Za-z0-9_-]+$/.test(id))return '';
    return token;
  }).trim();
}
export async function writeEvidenceAnswer(input, env, options = {}) {
  const config = modelConfig(env);
  if (!config.apiKey) throw Error('MODEL_UNCONFIGURED');
  const evidence=options.evidence||buildResearchEvidence(input);
  const sources=uniqueSources(evidence.sources||[]);
  const catalog=buildTicketCatalog(input),ticketAnswer=renderTicketCatalog(catalog,input);
  if(ticketAnswer){
    const bounds=enforceOfficialAnswerBounds(ticketAnswer,input,evidence);
    options.run?.publish({answer:bounds.answer,sources,blocks:[],complete:true});
    return {answer:bounds.answer,tip:'',selected:[],place_names:[],needs_research:[],sources,
      trace:{role:'researcher',presentation:'ticket_catalog',ticket_rows:catalog.entries.length,model_calls:0,composition_calls:0,milliseconds:0,composition_milliseconds:0,official_checks:bounds.checks,skill_version:skillVersion}};
  }
  const citation_sources=sources.map((source,index)=>({...evidence.citation_sources?.find(s=>s.id===source.id),number:index+1,id:source.id,citation:'['+source.id+']',label:source.label}));
  // The composer needs source nature and support, not marketing/provider labels.
  // Full attribution stays in the response and the source drawer.
  const context = {...prepareWriterContext(input,evidence),sources:sources.map(({id,kind,record_id})=>({id,kind,record_id})),citation_sources:citation_sources.map(source=>Object.fromEntries(Object.entries(source).filter(([key])=>key!=='label')))}, started = Date.now();
  const messages = [{role:'system',content:skills.researcher},{role:'user',content:JSON.stringify(context)}];
  const parameters = {response_format:{type:'json_object'},...(options.run?{stream:true,stream_options:{include_usage:true}}:{}),...(config.provider==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false})};
  options.onWriterInput?.({messages,model:config.model,parameters});
  const request = {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages,...parameters}),signal:options.signal,redirect:'manual'};
  const fail=(code,stage,body,message)=>{
    const secrets=Object.entries(env).filter(([key])=>/KEY|TOKEN|SECRET/.test(key)).map(([,value])=>value);
    try{options.onWriterFailure?.(redactSupplierSecrets({code,stage,model:config.model,finish_reason:body?.choices?.[0]?.finish_reason,usage:body?.usage,raw_completion:body?.choices?.[0]?.message?.content??null},secrets));}catch{/* diagnostics cannot replace the actual failure */}
    const error=Error(message);error.code=code;throw error;
  };
  const draftKey=cacheKey([evidenceConditions(input),input.question,evidence.version,sources.map(s=>s.id)]);
  const cachedDraft=options.evidenceSession?.get('draft',draftKey,evidenceFreshness(input));
  let publishedPrefix='';
  const publish=answer=>{
    if(!answer||answer===publishedPrefix)return;
    if(publishedPrefix&&!answer.startsWith(publishedPrefix))return;
    publishedPrefix=answer;options.run?.publish({answer,sources,blocks:supplierAdviceBlocks(input.supplier_results,evidence),complete:false});
  };
  let response,body;
  if(cachedDraft){body=cachedDraft.body;options.run?.trace.push({phase:'writer_resume',status:'cache_hit',milliseconds:0});options.report?.('正在继续核对上次回答');}
  else{
  options.report?.('正在整理与你的问题相关的答案');
  try{response=options.run?await options.run.modelTransport('researcher',config.baseURL+'/chat/completions',request,{onDelta:(_delta,text)=>publish(safeAnswerPrefix(normalizeCitations(partialAnswer(text),sources),input,evidence,context))}):await (options.modelFetch||fetch)(config.baseURL+'/chat/completions',request);}catch(error){options.signal?.throwIfAborted();if(error.code==='WRITER_STREAM_INTERRUPTED')throw error;fail('WRITER_TRANSPORT','transport',null,'旅行助手暂时无法完成回答，已取得的资料保留。');}
  if(!response.ok)fail('WRITER_HTTP','transport',null,'旅行助手暂时无法完成回答');
  try{body=await readModelResponse(response,{signal:options.signal});}catch{fail('WRITER_RESPONSE_JSON','response_json',null,'回答结构未通过检查，已取得的资料保留。');}
  }
  const choice=body.choices?.[0];
  if(choice?.finish_reason==='length')fail('WRITER_INCOMPLETE','generation',body,'回答未完整生成，请重试');
  let written,syntaxRepaired=false;
  try {const parsed=parseModelJSON(choice.message.content);written=parsed.value;syntaxRepaired=parsed.syntax_repaired;if(!written||typeof written!=='object')throw Error();} catch {fail('WRITER_OUTPUT_JSON','output_parse',body,'回答结构未通过检查，请重试');}
  const cleanCitations = text => normalizeCitations(text,sources);
  let answer = typeof written.answer === 'string' ? written.answer : typeof written.intro === 'string' ? written.intro : '';
  answer = cleanCitations(answer);
  let tip = cleanCitations(typeof written.tip === 'string' ? written.tip : Array.isArray(written.tips) ? written.tips.filter(x=>typeof x==='string').join('\n') : '');
  const normalizedProse=value=>value.replace(/\[[^\]\n]+\]/g,'').replace(/[\p{P}\p{S}\s]/gu,'');
  if(tip&&normalizedProse(answer).includes(normalizedProse(tip)))tip='';
  if(tip)answer+='\n\n**小贴士**\n'+tip;
  if(!answer)fail('WRITER_EMPTY','answer_validation',body,'回答尚未完整生成，请重试');
  options.evidenceSession?.set('draft',draftKey,{body},{preserveAge:!!cachedDraft});
  publish(safeAnswerPrefix(answer+'\n\n',input,evidence,context));
  const compositionMs=cachedDraft?0:Date.now()-started;
  const reviewed=await(options.answerReviewer||reviewEvidenceAnswer)(answer,input,evidence,context,env,{...options,onReviewFailure:failure=>{
    const secrets=Object.entries(env).filter(([key])=>/KEY|TOKEN|SECRET/.test(key)).map(([,value])=>value);
    options.onReviewFailure?.(redactSupplierSecrets(failure,secrets));
  }});
  const bounds=enforceOfficialAnswerBounds(reviewed.answer,input,evidence);
  answer=bounds.answer;
  if(publishedPrefix&&!answer.startsWith(publishedPrefix)){const error=Error('已显示内容与最终回答不一致，已保留先前内容。');error.code='WRITER_PUBLICATION_MISMATCH';throw error;}
  options.evidenceSession?.delete('draft',draftKey);
  options.run?.publish({answer,sources,blocks:supplierAdviceBlocks(input.supplier_results,evidence),complete:true});
  tip=answer.includes('**小贴士**')?answer.split('**小贴士**').at(-1).trim():'';
  return {answer,tip,selected:Array.isArray(written.selected)?written.selected:[],place_names:Array.isArray(written.place_names)?written.place_names:[],needs_research:Array.isArray(written.needs_research)?written.needs_research.filter(x=>typeof x==='string'):[],sources,
    trace:{role:'researcher',requested_model:config.model,returned_model:body.model || null,model_calls:(cachedDraft?0:1)+(reviewed.trace?.model_calls||0),composition_calls:cachedDraft?0:1,draft_cache_hit:!!cachedDraft,syntax_repaired:syntaxRepaired,usage:cachedDraft?null:body.usage,milliseconds:Date.now()-started,composition_milliseconds:compositionMs,review:reviewed.trace,official_checks:bounds.checks,material_selection:context.material_selection,skill_version:skillVersion}};
}
// Server-only orchestration: neither frozen evidence nor tool permissions are accepted from HTTP input.
export async function answerEvidenceTask(task, env, options = {}) {
  const started=Date.now(),phases=[],cache=options.supplierRequestCache||new Map(),mapCache=new Map();
  const deadline=options.deadline??180000,reserve=options.writerReserveMs??30000;
  const remaining=()=>deadline-(Date.now()-(options.run?.started||started));
  const phase=async(name,work,extra={})=>{
    options.signal?.throwIfAborted();const at=Date.now();let status='ok';
    try{return await work();}catch(error){status=error.code||'failed';throw error;}finally{
      const entry={phase:name,start_ms:at-started,milliseconds:Date.now()-at,status,...extra};phases.push(entry);options.onResearchPhase?.(entry);options.run?.trace.push(entry);
    }
  };
  const available=Array.isArray(options.supplierResults)?options.supplierResults.map(r=>r.provider):configuredProviders(env);
  const candidateAllowed=p=>(!task.kinds?.length||task.kinds.some(kind=>matchesKind(p,kind)))&&
    (task.budget==null||p.average_spend!=null&&p.average_spend<=task.budget)&&
    !(task.exclude_ids||[]).includes(p.provider_id)&&!(task.exclude_terms||[]).some(term=>term&&(p.name+' '+p.category+' '+p.tags).includes(term))&&
    (task.scope!=='inside'||['inside','area'].includes(p.relation?.kind));
  const supplierOptions=providers=>({...options,supplierProviders:providers,supplierRequestCache:cache,supplierTimeoutMs:Math.max(1,Math.min(options.supplierTimeoutMs||110000,remaining()-reserve))});
  // Only a bare Amap ID needs a prerequisite lookup. With a name, independent
  // source research and map checks can run together without asserting identity.
  let base;
  if(!task.place&&task.entity?.provider_id&&!task.entity.name){base=await phase('identity',()=>collectBaseEvidence(task,env,options));task={...task,place:base.place};}
  // A bare map ID carries no domain information. Classify only after its
  // prerequisite lookup, so a restaurant's generic question uses dining sources.
  const route=planSupplierRoute(task,{strategy:options.routingStrategy||'domain',configuredProviders:options.supplierProviders||available});
  task={...task,required_topics:route.required_topics};
  const session=options.evidenceSession,evidenceKey=evidenceConditions(task),freshness=evidenceFreshness(task);
  const cached=session?.get('evidence',evidenceKey,freshness);
  const reusable=(route.official_facts?[]:cached?.supplier_results||[]).filter(result=>{
    if(!usable(result))return false;
    // Incidental words in a duration answer do not cover a new overview/menu
    // question. Reuse only topics the original lookup actually requested.
    if(result.queried_topics&&!route.required_topics.every(topic=>result.queried_topics.includes(topic)))return false;
    const pool=buildResearchEvidence({...task,...cached.base,supplier_results:[result],articles:[]});
    return route.required_topics.every(topic=>pool.materials.some(m=>m.topics.includes(topic)||topic==='overview'&&['features','activities','overview'].some(t=>m.topics.includes(t))));
  });
  const reusedProviders=new Set(reusable.map(r=>r.provider));
  const missingProviders=route.initial_providers.filter(p=>!reusedProviders.has(p));
  const [collected,suppliers]=await Promise.all([
    base?Promise.resolve(base):cached?.base?Promise.resolve(structuredClone(cached.base)):phase('base_evidence',()=>collectBaseEvidence(task,env,options)),
    missingProviders.length?phase('primary_suppliers',()=>collectSupplierEvidence(task,env,supplierOptions(missingProviders)),{providers:missingProviders}):Promise.resolve([]),
  ]);
  base={...collected,candidates:(collected.candidates||[]).filter(candidateAllowed)};
  let supplier_results=[...reusable.map(r=>({...r,metrics:{...r.metrics,requests:0},cache:{hit:true,scope:'conversation'}})),...suppliers],context={...task,...base,supplier_results,articles:cached?.articles||[]};
  const remember=()=>session?.set('evidence',evidenceKey,{base,supplier_results:[...new Map([...(cached?.supplier_results||[]),...supplier_results].map(result=>[cacheKey([result.provider,result.request_id,result.queried_at]),result])).values()],articles:context.articles,web_topics:context.web_topics||cached?.web_topics||[]},{preserveAge:!!cached});
  remember();
  let evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
  options.onResearchEvidence?.(evidence,{phase:'primary'});
  const supplement=decideSupplierSupplement(route,evidence);
  const routing={...route,evidence_mode:Array.isArray(options.supplierResults)?'frozen':'live',supplement:{...supplement,status:'not_needed'}};
  if(supplement.provider&&!reusedProviders.has(supplement.provider)){
    if(remaining()>reserve+1000){
      const additions=await phase('complementary_supplier',()=>collectSupplierEvidence({...task,topics:supplement.topics},env,supplierOptions([supplement.provider])),{provider:supplement.provider,reason:supplement.reason});
      supplier_results=[...supplier_results,...additions];context={...context,supplier_results};
      const before=evidence.claims?.length||0;
      evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
      routing.supplement={...supplement,status:'queried',added_claims:Math.max(0,(evidence.claims?.length||0)-before)};
    }else routing.supplement={...supplement,status:'skipped_budget'};
  }
  let research={articles:[],sources:[],research_reason:null,errors:[]};
  const gap=route.official_facts?{reason:'official_facts',topic:task.question,topics:route.required_topics}:researchGap({...context,evidence});
  const webReused=gap&&cached?.web_topics?.includes(cacheKey([gap.reason,...gap.topics]));
  if(gap&&options.allowWebResearch!==false&&!webReused){
    if(remaining()>reserve+1000){
      const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(Math.max(1,Math.floor(remaining()-reserve)))]);
      research=await phase('web_supplement',async()=>{
        try{return await supplementEvidence({...context,evidence:route.official_facts?{...evidence,gaps:route.required_topics.map(topic=>({topic,kind:'basis'}))}:evidence},env,{...options,signal});}
        catch{options.signal?.throwIfAborted();return {articles:[],sources:[],research_reason:gap.reason,errors:[{stage:'web',code:'phase_timeout'}]};}
      },{reason:gap.reason,topics:gap.topics});
    }else research={...research,research_reason:gap.reason,errors:[{stage:'web',code:'skipped_budget'}]};
  }
  const articles=[...new Map([...(cached?.articles||[]),...research.articles].map(a=>[a.url||a.id,a])).values()];
  context={...context,articles,sources:uniqueSources([...base.sources,...articles.map(sourceMetadata)]),research_status:research,
    web_topics:[...new Set([...(cached?.web_topics||[]),...(gap&&!research.errors.length&&!webReused?[cacheKey([gap.reason,...gap.topics])]:[])])]};
  // Do not make a transient upstream failure a cached absence of evidence.
  remember();
  evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
  // Eligible text can be useful without a map ID. Bind only exact map matches,
  // before composition, and never discard the text merely because lookup fails.
  if(task.intent==='discover'&&task.scope==='city'&&remaining()>reserve+1000){
    const names=new Set(),existing=new Set(context.candidates.map(p=>p.provider_id));
    const hints=(evidence.text_candidates||[]).filter(hint=>hint.scope_status!=='outside'&&hint.entity_status!=='mismatch'&&typeof hint.name==='string'&&hint.name.trim());
    await phase('candidate_binding',async()=>{
      await Promise.all(hints.slice(0,4).map(async hint=>{
        const name=hint.name.normalize('NFKC');
        if(names.has(name)||context.candidates.some(p=>p.name.normalize('NFKC')===name)||remaining()<reserve+1000)return;
        names.add(name);
        try{
          const key=task.city+'|'+name;
          if(!mapCache.has(key))mapCache.set(key,resolve_places({city:task.city,text:hint.name},env,options.providerFetch));
          const found=await mapCache.get(key),exact=(found.candidates||[]).filter(p=>p.name.normalize('NFKC')===name);
          if(exact.length!==1||existing.has(exact[0].provider_id)||!candidateAllowed(exact[0]))return;
          const p={...exact[0],source_id:'poi-'+exact[0].provider_id};existing.add(p.provider_id);context.candidates.push(p);
          context.sources.push({id:p.source_id,label:p.name+' · 高德地图',provider:'高德地图',url:amapPlaceUrl(p.provider_id)});
        }catch{options.signal?.throwIfAborted();}
      }));
    });
    evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
  }
  options.onResearchEvidence?.(evidence,{phase:'final'});
  const written=await phase('writer',()=>writeEvidenceAnswer(context,env,{...options,evidence}));
  // The reviewed prose carries the rationale. Cards retain structured fields;
  // do not reintroduce an unreviewed, duplicated model explanation there.
  const selected = written.selected.map(s=>{const p=context.candidates.find(p=>p.provider_id===s.id);return p?{...p,reason:''}:null;}).filter(Boolean);
  const seen=new Set(),unique=[...selected,...context.candidates].filter(p=>{if(seen.has(p.provider_id))return false;seen.add(p.provider_id);return true;});
  const trace={...written.trace,calls:[written.trace]};
  return {ok:true,answer:written.answer,sources:written.sources,blocks:[...(unique.length?[{type:'places',places:unique}]:[]),...supplierAdviceBlocks(supplier_results,evidence)],
    supplier_results:supplier_results.map(r=>({provider:r.provider,status:r.status,error:r.error,metrics:r.metrics,request_id:r.request_id,cache:r.cache})),research_status:research,routing,phase_timings:phases,evidence_summary:{version:evidence.version,claims:evidence.claims?.length||0,gaps:evidence.gaps,excluded_count:evidence.excluded?.length||0},writer_trace:trace,trace,place:context.place,visit_date:task.visit_date||null,articles:context.articles.map(sourceMetadata),links:context.place?getPlaceOpenOptions(context.place):[]};
}
