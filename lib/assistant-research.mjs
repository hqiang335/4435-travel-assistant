import {modelConfig} from './assistant-model.mjs';
import {skills, skillVersion} from './agent-skills.mjs';
import {queryTravelSupplier, configuredTravelSuppliers} from './travel-suppliers.mjs';
import {get_place_details, resolve_places} from './place-service.mjs';
import {createPlaceDiscovery, matchesKind} from './place-discovery.mjs';
import {researchPlace} from './place-research.mjs';
import {amapPlaceUrl, getPlaceOpenOptions} from './place-content.mjs';

const uniqueSources = values => [...new Map(values.filter(s => s?.id).map(s => [s.id, s])).values()];
const sourceMetadata = article => Object.fromEntries(Object.entries(article).filter(([key]) => key !== 'passage'));
const usable = r => r?.ok && (r.content?.text?.trim() || r.items?.length);
const topicsOf = task => [...new Set([...(task.topics || []), task.question].filter(Boolean))];
const configuredProviders = env => Object.entries(configuredTravelSuppliers(env)).filter(([,enabled])=>enabled).map(([provider])=>provider);
export const hasSupplierResearch = (env, options = {}) => Array.isArray(options.supplierResults) || configuredProviders(env).length > 0;
export function supplierAdviceBlocks(results = []) {
  return results.filter(r => r?.ok && r.content?.text?.trim()).map(r => ({type:'supplier_advice', provider:r.provider, queried_at:r.queried_at, text:r.content.text, sources:r.sources || []}));
}
export async function collectSupplierEvidence(task, env, options = {}) {
  if (Array.isArray(options.supplierResults)) return structuredClone(options.supplierResults);
  const providers = options.supplierProviders || configuredProviders(env);
  const query = options.supplierQuery || queryTravelSupplier;
  return Promise.all(providers.map(async provider => {
    const input = {provider, tool:'consult', question:task.question, city:task.city, visit_date:task.visit_date,
      scope:task.scope, entity:task.place ? {provider_id:task.place.provider_id, name:task.place.name, address:task.place.address} : task.entity,
      topics:task.topics || [], preferences:{budget:task.budget??null,kinds:task.kinds||[],keyword:task.keyword||'',exclude_terms:task.exclude_terms||[],exclude_ids:task.exclude_ids||[],excluded_places:task.excluded_places||[],memory:task.preferences||[],user_history:(task.history||[]).filter(item=>item.role==='user').map(item=>({role:'user',content:item.content}))}};
    const invoke = () => query(input, env, {supplierFetch:options.supplierFetch, signal:options.signal, timeoutMs:options.supplierTimeoutMs || 110000, report:options.report, onEvent:options.onSupplierEvent});
    try {
      const result = options.run ? await options.run.tool('supplier_'+provider, {city:task.city,scope:task.scope,topics:task.topics}, invoke) : await invoke();
      if (options.run) options.run.usage.supplier_calls += result.metrics?.requests || 0;
      options.onSupplierResult?.(result);
      return result;
    } catch {
      options.signal?.throwIfAborted();
      return {ok:false, status:'error', provider, tool:'consult', content:{text:''}, items:[], sources:[], error:{code:'upstream_error',message:'供应商查询未完成'}, metrics:{requests:0}, missing_fields:[]};
    }
  }));
}
export async function collectBaseEvidence(task, env, options = {}) {
  if (options.baseEvidence) return structuredClone(options.baseEvidence);
  let place = task.place || null, candidates = [], errors = [];
  try {
    if (!place && task.entity?.provider_id) {
      const result = await get_place_details({city:task.city,provider_id:task.entity.provider_id}, env, options.providerFetch);
      if (result.ok) place = result.place;
      else errors.push({stage:'place_identity',code:result.code || 'unavailable'});
    }
    if (!place && task.entity?.name) {
      const result = await resolve_places({city:task.city,text:task.entity.name},env,options.providerFetch);
      const exact = (result.candidates || []).filter(p => p.name.normalize('NFKC') === task.entity.name.normalize('NFKC'));
      if (exact.length === 1) place = exact[0];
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
  options.report?.('供应商资料还缺部分依据，正在补充查询');
  try {
    const articles = await researchPlace(target,gap.topic,env,{...options,idPrefix:'web-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7)});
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
function writingContext(input) {
  return {...input,
    candidates:(input.candidates || []).map(p => ({provider_id:p.provider_id,name:p.name,city:p.city,kind:p.kind,category:p.category,rating:p.rating,average_spend:p.average_spend,tags:p.tags,address:p.address,relation:p.relation,source_id:p.source_id || 'poi-'+p.provider_id})),
    supplier_results:(input.supplier_results || []).map(r => ({provider:r.provider,status:r.status,result_kind:r.result_kind,queried_at:r.queried_at,content:r.content,items:r.items,sources:r.sources,missing_fields:r.missing_fields,error:r.error,coverage:r.coverage})),
  };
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
    if(id==='source_id'||id==='供应商原文'||/^(?:supplier-(?:meituan|flyai)-|poi-|amap-|article-|web-|near-)[A-Za-z0-9_-]+$/.test(id))return '';
    return token;
  }).trim();
}
export async function writeEvidenceAnswer(input, env, options = {}) {
  const config = modelConfig(env);
  if (!config.apiKey) throw Error('MODEL_UNCONFIGURED');
  const sources = uniqueSources([...(input.sources || []),...(input.articles || []).map(sourceMetadata),...(input.supplier_results || []).flatMap(r=>r.sources || [])]);
  const citation_sources=sources.map((source,index)=>({number:index+1,id:source.id,citation:'['+source.id+']',label:source.label}));
  const context = writingContext({...input,sources,citation_sources}), started = Date.now();
  const messages = [{role:'system',content:skills.researcher},{role:'user',content:JSON.stringify(context)}];
  const parameters = {response_format:{type:'json_object'},...(config.provider==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false})};
  options.onWriterInput?.({messages,model:config.model,parameters});
  const request = {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages,...parameters}),signal:options.signal,redirect:'manual'};
  const response = options.run ? await options.run.modelTransport('researcher',config.baseURL+'/chat/completions',request) : await (options.modelFetch || fetch)(config.baseURL+'/chat/completions',request);
  if (!response.ok) throw Error('旅行助手暂时无法完成回答');
  const body = await response.json(), choice = body.choices?.[0];
  if (choice?.finish_reason === 'length') throw Error('回答未完整生成，请重试');
  let written;
  try {written=JSON.parse(choice.message.content.replace(/^```(?:json)?\s*|\s*```$/g,''));} catch {throw Error('回答结构未通过检查，请重试');}
  const cleanCitations = text => normalizeCitations(text,sources);
  let answer = typeof written.answer === 'string' ? written.answer : typeof written.intro === 'string' ? written.intro : '';
  answer = cleanCitations(answer);
  const tip = cleanCitations(typeof written.tip === 'string' ? written.tip : Array.isArray(written.tips) ? written.tips.filter(x=>typeof x==='string').join('\n') : '');
  if (tip && !answer.includes(tip)) answer += '\n\n**小贴士**\n'+tip;
  if (!answer) throw Error('回答尚未完整生成，请重试');
  return {answer,tip,selected:Array.isArray(written.selected)?written.selected:[],place_names:Array.isArray(written.place_names)?written.place_names:[],needs_research:Array.isArray(written.needs_research)?written.needs_research.filter(x=>typeof x==='string'):[],sources,
    trace:{role:'researcher',requested_model:config.model,returned_model:body.model || null,model_calls:1,usage:body.usage,milliseconds:Date.now()-started,skill_version:skillVersion}};
}
// Server-only orchestration: neither frozen evidence nor tool permissions are accepted from HTTP input.
export async function answerEvidenceTask(task, env, options = {}) {
  // A bound Amap ID alone is not meaningful to another supplier; resolve its name before asking.
  let base;
  if(!task.place&&task.entity){base=await collectBaseEvidence(task,env,options);task={...task,place:base.place};}
  const supplier_results = await collectSupplierEvidence(task,env,options);
  base ??= await collectBaseEvidence(task,env,options);
  let context = {...task,...base,supplier_results,articles:[]};
  let research = await supplementEvidence(context,env,options);
  context = {...context,articles:research.articles,sources:uniqueSources([...base.sources,...research.sources]),research_status:research};
  let written = await writeEvidenceAnswer(context,env,options);
  const writerTraces = [written.trace];
  let changed = false;
  if (!research.research_reason && written.needs_research.length && options.allowWebResearch !== false) {
    research = await supplementEvidence({...context,research_request:written.needs_research},env,options);
    if (research.articles.length) {context={...context,articles:research.articles,sources:uniqueSources([...context.sources,...research.sources]),research_status:research};changed=true;}
  }
  // Supplier prose is useful even when its places cannot be resolved. Only verified Amap IDs become map actions.
  const existing = new Set(context.candidates.map(p=>p.provider_id));
  const hinted = task.intent==='discover'&&task.scope==='city' ? [...supplier_results.flatMap(r=>r.items || []).filter(p=>p.name).map(p=>({name:p.name})),...written.place_names] : [];
  for (const hint of hinted.slice(0,4)) {
    if (typeof hint.name !== 'string' || !hint.name.trim() || context.candidates.some(p=>p.name===hint.name)) continue;
    try {
      const result = await resolve_places({city:task.city,text:hint.name},env,options.providerFetch);
      const exact = (result.candidates || []).filter(p=>p.name.normalize('NFKC')===hint.name.normalize('NFKC'));
      if (exact.length !== 1 || existing.has(exact[0].provider_id)) continue;
      const p = exact[0];
      if(task.kinds?.length&&!task.kinds.some(kind=>matchesKind(p,kind)))continue;
      if (task.budget != null && (p.average_spend == null || p.average_spend > task.budget)) continue;
      if ((task.exclude_ids || []).includes(p.provider_id) || (task.exclude_terms || []).some(t=>(p.name+' '+p.category+' '+p.tags).includes(t))) continue;
      p.source_id='poi-'+p.provider_id;
      context.candidates.push(p);existing.add(p.provider_id);
      context.sources.push({id:p.source_id,label:p.name+' · 高德地图',provider:'高德地图',url:amapPlaceUrl(p.provider_id)});changed=true;
    } catch {options.signal?.throwIfAborted();}
  }
  if (changed) {written = await writeEvidenceAnswer(context,env,options);writerTraces.push(written.trace);}
  const selected = written.selected.map(s=>{const p=context.candidates.find(p=>p.provider_id===s.id);return p?{...p,reason:typeof s.reason==='string'?s.reason:''}:null;}).filter(Boolean);
  const seen=new Set(),unique=[...selected,...context.candidates].filter(p=>{if(seen.has(p.provider_id))return false;seen.add(p.provider_id);return true;});
  const trace={...written.trace,model_calls:writerTraces.length,milliseconds:writerTraces.reduce((sum,item)=>sum+item.milliseconds,0),calls:writerTraces};
  return {ok:true,answer:written.answer,sources:written.sources,blocks:[...(unique.length?[{type:'places',places:unique}]:[]),...supplierAdviceBlocks(supplier_results)],
    supplier_results:supplier_results.map(r=>({provider:r.provider,status:r.status,error:r.error,metrics:r.metrics,request_id:r.request_id})),research_status:research,writer_trace:trace,trace,place:context.place,visit_date:task.visit_date||null,articles:context.articles.map(sourceMetadata),links:context.place?getPlaceOpenOptions(context.place):[]};
}
