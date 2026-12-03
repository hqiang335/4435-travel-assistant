import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {modelResponse} from './langchain-chat.mjs';
import {compactWriterContext} from './writer-materials.mjs';
import {reservationSourceExcerpt,removeUnsupportedDraftClosures} from './visit-fact-recovery.mjs';
import {chooseDiningPlace,supplierDiningChoice} from './dining-choice.mjs';
import {conciseFacts,conciseItinerary} from './concise-facts.mjs';
import {venueDecisionRows,composeVenueDecision} from './venue-choice.mjs';
import {officialSourceDirectory,referencedVenueProfiles} from './official-sources.mjs';
import {readOfficialEvidence} from './official-research.mjs';
import {modelConfig} from './assistant-model.mjs';
import {enforceOfficialAnswerBounds} from './official-answer-check.mjs';
import {skills, skillVersion} from './agent-skills.mjs';
import {queryTravelSupplier, configuredTravelSuppliers, redactSupplierSecrets} from './travel-suppliers.mjs';
import {get_place_details, resolve_places} from './place-service.mjs';
import {resolveMapName} from './place-name-resolution.mjs';
import {createPlaceDiscovery, matchesKind, metersBetween} from './place-discovery.mjs';
import {researchPlace} from './place-research.mjs';
import {amapPlaceUrl, getPlaceOpenOptions} from './place-content.mjs';
import {planSupplierRoute, decideSupplierSupplement} from './supplier-routing.mjs';
import {buildResearchEvidence, prepareWriterContext, requiredEvidenceTopics} from './research-evidence.mjs';
import {conciseSights,insideSight,sightCard,visitAccessAnswer,searchAccessNotices} from './visit-access.mjs';
import {reviewEvidenceAnswer,safeAnswerPrefix} from './answer-evidence-review.mjs';
import {partialAnswer,readModelResponse} from './model-stream.mjs';
import {parseModelJSON,preservesDraftReferences} from './model-json.mjs';
import {cacheKey,evidenceConditions,evidenceFreshness} from './assistant-evidence-cache.mjs';
import {buildTicketCatalog,renderSessionComparison,renderTicketCatalog} from './ticket-presentation.mjs';
import {supplierPageLeads} from './supplier-page-leads.mjs';
import {linkedPageAnswer} from './linked-page-answer.mjs';
import {normalizeResponseCitations} from './response-citations.mjs';
import {bookingEntries,liveEvidenceStatus,withBookingEntries,mineTicketReference} from './live-travel-evidence.mjs';

const uniqueSources = values => [...new Map(values.filter(s => s?.id).map(s => [s.id, s])).values()];
const sourceMetadata = article => Object.fromEntries(Object.entries(article).filter(([key]) => !['passage','evidence_blocks'].includes(key)));
const usable = r => r?.ok && (r.content?.text?.trim() || r.items?.length);
const topicsOf = task => [...new Set([...(task.topics || []), task.question].filter(Boolean))];
const configuredProviders = env => Object.entries(configuredTravelSuppliers(env)).filter(([,enabled])=>enabled).map(([provider])=>provider);
export const hasSupplierResearch = (env, options = {}) => Array.isArray(options.supplierResults) || configuredProviders(env).length > 0;
export function supplierAdviceBlocks(results, evidence) {
  return (results||[]).filter(r=>r?.ok).flatMap(result=>{
    const record=evidence.records.find(item=>item.provider===result.provider&&(result.request_id?item.request_id===result.request_id:item.queried_at===result.queried_at));
    if(!record)return [];
    const topics=new Set(evidence.required_topics);
    if(topics.has('overview'))for(const topic of ['features','activities'])topics.add(topic);
    const selected=evidence.materials.filter(m=>m.raw_record_id===record.record_id&&!m.conflict_ids?.length&&
      (!topics.size||m.topics.some(topic=>topics.has(topic))));
    const excerpts=[...new Set(selected.map(m=>m.support?.quote).filter(Boolean))];
    if(!excerpts.length)return [];
    const text=excerpts.join('\n');
    const sources=(result.sources||[]).filter(s=>text.includes(s.url)||selected.some(m=>m.source_ids.includes(s.id)));
    const full_text=redactSupplierSecrets(String(result.content?.text||''));
    if(!text&&!full_text)return [];
    return [{type:'supplier_advice',id:record.record_id,record_id:record.record_id,provider:result.provider,queried_at:result.queried_at,text,full_text,sources,reviewed_excerpt:true}];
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
    input.preferences.traveler_request=task.traveler_request||task.question;
    if(task.trip_context)input.preferences.current_trip={trip_id:task.trip_context.id,version:task.trip_context.version,
      city:task.trip_context.city,party:task.trip_context.party,days:task.trip_context.days,day:task.trip_context.day,
      activities:(task.trip_context.activities||[]).map(({id,name,day,duration,time_labels,meal_period,meal_breaks,locked,done})=>({id,name,day,duration,time_labels,meal_period,meal_breaks,locked,done})),
      status:'正式已保存行程。历史问答中的其他时间表、未接受草案均未保存；安排时刻以此处为准。'};
    if(task.guide_assignment)input.preferences.guide={...task.guide_assignment,scheduled_visit:task.scheduled_visit||null};
    if(task.venue_provider){
      delete input.preferences.user_history;
      input.preferences.recommendation_domain=task.venue_provider==='flyai'?'lodging':'dining';
      input.preferences.stay=task.stay||null;
      input.preferences.requested_count=task.requested_count??null;
      input.preferences.previous_recommendations=task.previous_recommendations||[];
    }
    if(!task.venue_provider&&provider==='flyai'&&task.kinds?.includes('hotel')&&entity?.name&&task.stay){
      input.tool='hotel';input.expected_kind='hotel';
      input.parameters={poi_name:entity.name,...task.stay,...(task.budget>0?{max_price:task.budget}:{})};
    }
    const key=JSON.stringify(input),cache=options.supplierRequestCache;
    if(cache?.has(key)){
      const cached=await cache.get(key);options.signal?.throwIfAborted();
      return {...structuredClone(cached),metrics:{...cached.metrics,requests:0},cache:{hit:true,scope:'request'}};
    }
    const progress=task.guide_assignment?'正在请'+(provider==='flyai'?'飞猪':'美团')+'整理游玩建议':task.venue_provider?(provider==='flyai'?'正在请飞猪推荐住宿':'正在请美团推荐餐馆'):task.intent==='discover'?(/餐|吃|美食|火锅/.test(task.question)?'正在查找合适餐厅':'正在查找合适地点'):'正在核对门店与景点资料';
    const invoke = () => {options.report?.(progress);return query(input, env, {supplierFetch:options.supplierFetch, signal:options.signal, timeoutMs:options.supplierTimeoutMs || 110000, report:()=>{}, onEvent:options.onSupplierEvent});};
    const pending=(async()=>{
    try {
      const raw = options.run ? await options.run.tool('supplier_'+provider, {city:task.city,scope:task.scope,topics:task.topics,subject:entity?.name,question:input.question?.slice(0,600)}, invoke) : await invoke();
      const result={...raw,...(input.tool==='hotel'?{stay:task.stay}:{}),queried_topics:task.required_topics||requiredEvidenceTopics(task)};
      options.signal?.throwIfAborted();
      if (options.run) options.run.usage.supplier_calls += result.metrics?.requests || 0;
      options.onSupplierResult?.(result);
      return result;
    } catch {
      options.signal?.throwIfAborted();
      return {ok:false, status:'error', provider, tool:input.tool, content:{text:''}, items:[], sources:[], error:{code:'upstream_error',message:'供应商查询未完成'}, metrics:{requests:0}, missing_fields:[]};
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
    const facilities=context.question?.match(/轮椅|童车|婴儿车|无障碍入口|母婴室|寄存柜/g);
    if(facilities?.length)return {reason:'visitor_facilities',terms:[...new Set(facilities)],topic:[...new Set(facilities),'借用 服务中心 入口 游客服务'].join(' '),topics:['overview','itinerary']};
    // A general itinerary can be sound while a service it relies on is seasonal.
    if(context.visit_date&&context.required_topics?.includes('itinerary')){
      const services=new Set(context.question?.match(/游船|渡船|轮渡|索道|缆车|接驳车|摆渡车/g)||[]);
      for(const material of context.evidence.materials||[]){
        for(const service of String(material.value).match(/游船|渡船|轮渡|索道|缆车|接驳车|摆渡车/g)||[])services.add(service);
      }
      if(services.size)return {reason:'itinerary_service_schedule',terms:[...services],topic:[context.visit_date,...services,'运营 停运 公告'].join(' '),topics:['itinerary']};
    }
    if(!relevant.length&&context.scope==='inside'&&context.intent==='discover'&&context.kinds?.some(k=>['restaurant','food','cafe','tea'].includes(k))&&!context.evidence.materials.some(m=>['official_document','web_passage'].includes(m.source_kind)&&m.topics.includes('recommendations'))){
      return {reason:'inside_dining_locations',topic:'园内餐饮 餐厅 美食 主题区 分布 游园指南',topics:['recommendations']};
    }
    if(context.kinds?.includes('hotel')&&context.stay&&!context.evidence.materials?.some(m=>m.field==='hotel_offer')){
      const names=(context.candidates||[]).slice(0,2).map(p=>p.name);
      return {reason:'missing_room_offer',topic:[...names,context.stay.check_in_date+' 入住',context.stay.check_out_date+' 退房','酒店 房型 预订'].join(' '),topics:['price']};
    }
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
  const gap = options.plannedGap||researchGap(context);
  if (options.allowWebResearch === false || !gap) return {articles:[],sources:[],research_reason:null,errors:[]};
  if (!env.DEEPSEEK_API_KEY) return {articles:[],sources:[],research_reason:gap.reason,errors:[{stage:'web',code:'not_configured'}]};
  const target = gap.venue ? (context.candidates?.find(p=>p.name===gap.venue)||{name:gap.venue,city:context.city}) : context.place || {name:context.entity?.name || context.city,city:context.city};
  try {
    const hotel=context.kinds?.includes('hotel');
    const lookup=hotel&&context.candidates?.length?context.candidates[0]:target;
    // Published tariffs (museums, heritage sites) live on the official site, not
    // the fliggy product calendar. Read official columns in parallel with the web
    // research so 公示价 is not limited to 飞猪起价 without adding serial latency.
    const officialPromise=(!hotel&&target?.name&&['ticket','reservation','opening','activities'].some(t=>gap.topics?.includes(t)))
      ? readOfficialEvidence({name:target.name,city:target.city},gap.topic,env,{...options,
          researchTopics:(gap.topics||[]).filter(t=>['ticket','reservation','opening','activities'].includes(t)),
          visit_date:context.visit_date,as_of_date:context.as_of_date,idPrefix:'official-'+Date.now().toString(36)}).catch(error=>{options.signal?.throwIfAborted();return null;})
      : Promise.resolve(null);
    const [found,official]=await Promise.all([
      researchPlace(lookup,gap.topic,env,{...options,sourceLeads:options.sourceLeads||supplierPageLeads(context.supplier_results,target),venueVerification:!!gap.venue,discoveryResearch:!gap.venue&&(context.intent==='discover'||!!gap.terms),serviceTerms:gap.terms,serviceKind:gap.reason,onWebResearchEvent:event=>{
        options.onWebResearchEvent?.(event);
        if(options.run) {
          const {phase,query,url,entity,action,reason,status,count_returned,body_chars,body_clipped,truncated,output_blocks,received_rows}=event;
          options.run.trace.push({phase:'web_evidence',operation:phase,query,url,entity,action,reason,status,count_returned,body_chars,body_clipped,truncated,output_blocks,received_rows});
        }
      },liveLookup:context.live_lookup,researchTopics:gap.venue?gap.topics:context.required_topics||gap.topics,researchNeeds:context.research_needs||[],ordinaryAdmission:context.single_adult_admission===true&&!context.check_inventory,checkInventory:context.check_inventory,visit_date:context.visit_date,as_of_date:context.as_of_date||options.as_of_date,historical_ticket:!!(context.as_of_date&&context.visit_date<context.as_of_date),idPrefix:'web-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7)}),
      officialPromise,
    ]);
    let articles=found;
    if(official?.articles?.length)articles=uniqueSources([...articles,...official.articles]);
    if(gap.venue){
      articles=articles.map(article=>({...article,research_subject:gap.venue}));
      const related=gap.backup_venue||context.place?.name||context.entity?.name;
      if(related&&related!==gap.venue){
        const comparison=await readOfficialEvidence({name:related,city:context.city},gap.topic,env,{...options,researchTopics:gap.topics,
          visit_date:context.visit_date,idPrefix:(articles[0]?.id||'venue')+'-related'});
        articles.push(...comparison.articles.map(article=>({...article,research_subject:related})));
      }
    }
    if(context.access_request && !articles.some(a=>a.entity_name===context.access_request.site && a.publisher_verified && a.evidence_blocks?.some(b=>b.topics?.includes('opening')))){
      const site=context.access_request.site;
      const official=await readOfficialEvidence({name:site,city:context.city},context.question,env,{...options,researchTopics:['opening'],visit_date:context.visit_date,as_of_date:context.as_of_date,idPrefix:'access-'+encodeURIComponent(site)});
      articles=uniqueSources([...articles,...official.articles.map(a=>({...a,research_subject:site}))]);
    }
    if(context.access_request)articles.push(...await searchAccessNotices(context,env,options,articles));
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
const normalizeCitations=(text,sources)=>normalizeResponseCitations(text,sources).trim();
export async function writeEvidenceAnswer(input, env, options = {}) {
  const config = modelConfig(env);
  if (!config.apiKey) throw Error('MODEL_UNCONFIGURED');
  const evidence=options.evidence||buildResearchEvidence(input);
  const sources=uniqueSources([...(evidence.sources||[]),...(input.articles||[]).map(article=>article.booking_channel).filter(Boolean)]);
  if(input.lodging_access&&options.run?.model){
    const {answer,sources:mapSources}=input.lodging_access;
    const records=evidence.materials.filter(m=>m.source_kind==='supplier_ai' && m.field==='statement' && m.scope_status!=='outside' && m.source_ids?.length)
      .map(m=>({text:String(m.value),source:m.source_ids[0]}));
    let lead='',origin,areaMap;
    if(records.length)try{
      const chosen=await options.run.model('lodging_area_evidence',{question:input.question,rows:records.map((r,index)=>({index,text:r.text}))});
      const clean=s=>s.normalize('NFKC').replace(/[*_\s]/g,'');
      const area=typeof chosen.area==='string'?clean(chosen.area):'';
      const matches=r=>area.length>=2 && area.length<=30 && clean(r.text).includes(area);
      origin=Number.isInteger(chosen.row)&&records[chosen.row]&&matches(records[chosen.row])?records[chosen.row]:records.find(matches);
      if(origin){
        areaMap={id:'lodging-area-map',label:'在高德地图查看'+area,url:'https://uri.amap.com/search?'+new URLSearchParams({keyword:area,city:input.city||'',src:'manxing',callnative:'0'})};
        lead='想在晚上散步，可以先看**'+area+'**。['+origin.source+'] 查看这一区域的地图。[lodging-area-map]\n\n';
      }
    }catch{options.signal?.throwIfAborted();}
    return {answer:lead+answer,sources:[...mapSources,...(lead?[...sources.filter(s=>s.id===origin.source),areaMap]:[])],selected:[],place_names:[],tip:'',needs_research:[],trace:{role:'researcher',presentation:'lodging_access_partial'}};
  }
  if(input.access_request&&options.run?.model){
    const result=await visitAccessAnswer(input,options.run);
    const used=new Set(result.ids);
    const cited=uniqueSources([...sources,...(input.articles||[]).map(sourceMetadata)]).filter(s=>used.has(s.id));
    return {answer:result.answer,sources:cited,selected:[],place_names:[],tip:'',needs_research:[],trace:{role:'researcher',presentation:'visit_access'}};
  }
  const pickSights=['inside','contained'].includes(input.scope) && input.kinds?.includes('visit') &&
    Number.isInteger(input.requested_count) && !input.required_topics?.some(t=>['opening','ticket','reservation','itinerary','duration'].includes(t));
  const singleDining=input.intent==='discover'&&input.requested_count===1&&!input.deliverable
    &&input.kinds?.length&&input.kinds.every(kind=>['restaurant','food','tea','cafe'].includes(kind));
  if(singleDining&&options.run?.model){
    let choice;
    const diningContext=prepareWriterContext(input,evidence);
    const noMap=input.scope!=='inside'&&!diningContext.candidates.some(p=>p.provider_id);
    try{choice=await (noMap?supplierDiningChoice:chooseDiningPlace)(input,diningContext,evidence,options.run);}
    catch{options.signal?.throwIfAborted();}
    if(choice){
      if(choice.extra_sources)sources.push(...choice.extra_sources);
      options.run.publish({answer:choice.answer,sources,blocks:[],complete:true});
      return {...choice,sources,selection_complete:true,tip:'',place_names:[],needs_research:[],trace:{role:'researcher',presentation:'dining_choice',model_calls:1,composition_calls:1}};
    }
  }
  const singleVisit=input.intent==='discover'&&input.scope==='city'&&input.requested_count===1&&input.kinds?.includes('visit');
  if(options.run?.model&&(singleVisit||input.compared_venues?.length>1)){
    const rows=venueDecisionRows(input);
    if(rows.length){
      let choice;
      try{choice=await composeVenueDecision(input,rows,options.run);}catch{options.signal?.throwIfAborted();}
      if(choice){
        const linked=uniqueSources([...sources,...input.articles.filter(a=>choice.sources.includes(a.id)).map(sourceMetadata)]);
        const candidate=input.candidates?.find(p=>p.name===choice.venue);
        options.run.publish({answer:choice.answer,sources:linked,blocks:[],complete:true});
        return {answer:choice.answer,sources:linked,selection_complete:true,selected:candidate?[{id:candidate.provider_id}]:[],place_names:[],tip:'',needs_research:[],
          trace:{role:'researcher',presentation:'venue_choice',model_calls:1,composition_calls:1}};
      }
    }
  }

  const pricedRooms=evidence.materials.filter(m=>m.field==='hotel_offer'&&m.offer_price);
  if(input.intent==='discover'&&input.stay&&input.kinds?.includes('hotel')&&pricedRooms.length){
    // The dated hotel tool returns offers separately from map POIs. Choosing map
    // cards alone must never turn actual priced offers into "no price found".
    const requestedAmenities=[...new Set(input.question.replace(/含早|包早|双早|单早/g,'早餐').replace(/可退|能退|免费退/g,'取消').match(/早餐|取消|无障碍|轮椅|电梯|亲子房|家庭房|双床|停车|宠物|连通房|安静|隔音|浴缸/g)||[])];
    const wantsTransit=/地铁|轨交/.test(input.question);
    const limit=/(?:哪|选|推荐|比较|看)(?:三|3)家/.test(input.question)?3:2;
    const transit=offer=>/地铁站|轨道交通/.test(offer.entity.name+offer.offer_address);
    const ranked=[...pricedRooms].sort((a,b)=>(wantsTransit?Number(transit(b))-Number(transit(a)):0)||Number(a.offer_price.slice(1))-Number(b.offer_price.slice(1)));
    const chosen=[];
    const seen=new Set();
    for(const offer of ranked){
      if(seen.has(offer.entity.name))continue;
      seen.add(offer.entity.name);
      chosen.push(offer);
      if(chosen.length===limit)break;
    }
    const lines=chosen.map(offer=>{
      const address=offer.offer_address.trim().replace(/[。，；;、.\s]+$/u,'');
      return '- **'+offer.entity.name+'** '+offer.offer_price+(address?'，'+address:'')+'。['+offer.source_ids[0]+']';
    });
    const terms=requestedAmenities.length?'这批报价未注明'+requestedAmenities.join('、')+'，可点开房型确认。':'下单前再看房型、早餐和取消条件。';
    const answer=[input.stay.check_in_date+' 入住、'+input.stay.check_out_date+' 退房，飞猪显示以下报价：','',...lines,'',terms].join('\n');
    const selected=(input.candidates||[]).filter(p=>seen.has(p.name)).map(p=>({id:p.provider_id}));
    options.run?.publish({answer,sources,blocks:supplierAdviceBlocks(input.supplier_results,evidence),complete:true});
    return {answer,sources,selected,selection_complete:true,place_names:[],needs_research:[],trace:{role:'researcher',presentation:'dated_hotel_offers',priced_offers:pricedRooms.length,model_calls:0,composition_calls:0}};
  }
  const comparison=renderSessionComparison(input,evidence);
  if(comparison){
    options.run?.publish({answer:comparison,sources,blocks:[],complete:true});
    return {answer:comparison,sources,selection_complete:true,selected:[],place_names:[],needs_research:[],trace:{role:'researcher',presentation:'session_price_comparison',model_calls:0,composition_calls:0}};
  }
  const linked=linkedPageAnswer(input);
  if(linked){
    options.onTicketCatalog?.(linked.catalog);
    return {answer:linked.answer,sources,selection_complete:true,selected:[],place_names:[],needs_research:[],
      trace:{role:'researcher',presentation:'linked_page_fields',ticket_rows:linked.catalog.entries.length,model_calls:0,composition_calls:0}};
  }
  const catalog=buildTicketCatalog(input),ticketAnswer=renderTicketCatalog(catalog,input);
  options.onTicketCatalog?.(catalog);
  if(ticketAnswer){
    const bounds=enforceOfficialAnswerBounds(ticketAnswer,input,evidence);
    options.run?.publish({answer:bounds.answer,sources,blocks:[],complete:true});
    return {answer:bounds.answer,tip:'',selection_complete:true,selected:[],place_names:[],needs_research:[],sources,
      trace:{role:'researcher',presentation:'ticket_catalog',ticket_rows:catalog.entries.length,model_calls:0,composition_calls:0,milliseconds:0,composition_milliseconds:0,official_checks:bounds.checks,skill_version:skillVersion}};
  }
  const citation_sources=sources.map((source,index)=>({...evidence.citation_sources?.find(s=>s.id===source.id),number:index+1,id:source.id,citation:'['+source.id+']',label:source.label}));
  // The composer needs source nature and support, not marketing/provider labels.
  // Full attribution stays in the response and the source drawer.
  const context = compactWriterContext({...prepareWriterContext(input,evidence),sources:sources.map(({id,kind,record_id})=>({id,kind,record_id})),citation_sources:citation_sources.map(source=>Object.fromEntries(Object.entries(source).filter(([key])=>key!=='label')))},input.question,options.run), started = Date.now();
  const priceTask=input.required_topics?.includes('ticket');
  const priceFormat='本轮使用票务短答格式。只报所问票种的金额、必要限定和支持该句的引用。问多园逐园一行，问是否可订才写有无选日库存；没有对应证据就说该项未核实。相同结论只出现一次。普通成人团体预算给适用的单价、人数和合计。人数不明确时只给适用单价。原文含有与目标日无关的促销、团体安排或非适用人群，直接省略。无需单独撰写“来源”段，引用即链接。禁止“已读取资料”“根据现有资料”“本次检索”等过程用语。无已读来源时不补常识。答票务时answer必须填写可直接展示的简明正文。也可以在同一个JSON对象中给出result_items数组，表示该正文按问题拆分后的结论。每项只含一个所问事项的text（直接回答的短句）和source_ids（支持这句话的实际来源ID数组）。完全不写总述、清单以外的提醒或另列来源。只输出每个问题的答案一次，开头不要另加一遍总结。用户没问时省略预约提前天数、截止时刻、联络方式、特展提醒和地址。可以直接用“基本陈列免费。[ID] 入馆须实名预约，当天有名额才能补约。[ID]”这样的写法。引用能直接支持所述事实的来源，有同等直接支持时优先场馆本身。';
  const shortList=input.intent==='discover'&&input.kinds?.some(kind=>['hotel','restaurant','food','tea','cafe'].includes(kind))&&!/所有|全部|详细列|完整清单/.test(input.question);
  const choiceFormat='这是手机上的一次选店。按 requested_count 和原话选，用户要一家就只写一家，未指定数量才选少量有区别的候选，每个选择一句，给名称或分区、适合情况、就近的真实引用。一句实用提醒仅在帮助决定时加上。不要另写总述、分组说明、评分、逐店限制或总结。供应商给出的1XX、3XX等占位数没有报价意义，不得引用或比较。地图上的直线距离不能当步行距离。酒店的地图地址和所在路口可用，stay才是旅客明确的入住与退房日，visit_date是行程日期，不得说旅客给了入住日；没有两日就不报房价。如果用户问是否有座、是否有正餐、是否能吃热食，而只有店名、标签或一般平台建议，给出适合询问的候选并保留该项未知，不能承诺有座、供应热食或断定全园没有正餐。没有身份、口味或儿童等偏好时按条件说“如果…”，不擅自给旅客设定身份。没有门店定位时可说平台建议找某个主题区的某类餐食。selected只选正文推荐的地图点。';
  const areaOnly=input.area_only===true&&input.kinds?.includes('hotel');
  const areaFormat='游客现在要选择住宿片区。先给一个街区或地铁站和它如何兼顾两项需求；不同出发站或早班车会改变选择时，才给一个有条件的备选。没有经过实际出发站绑定与线路核验时，不推荐任何具体返程站点，不将常用站当默认前提或据此推荐片区，只保留可证实的选区依据；需要时补问实际离开本城的车站。不列酒店、房型或房价。selected留空。只用资料支持的交通关系，不凭空估计班次和进站时间。';
  const simpleFact=!!options.run?.model&&(areaOnly||input.intent==='place'&&!input.check_inventory&&input.required_topics?.length===1&&['opening','reservation','duration'].includes(input.required_topics[0]));
  const draftItinerary=input.deliverable==='itinerary_draft';
  const countedChoices=input.intent==='discover'&&input.deliverable!=='itinerary_draft'&&Number.isInteger(input.requested_count);
  const countedFormat='按请求数量返回 JSON choices 数组，每个元素只含一个推荐对象：{text:名称、选择理由和实际出处标记写在一起,id:对应地图候选ID或null}。选最合适的靠前，每项只写这一个地点。候选少也可以。若没有可用选择，用空数组并在 answer 里说明可做什么。不要另给备选、路线表或未选地点。若用户只问园内看点，只给名称和各自一项看点；不加地图营业时间，园内设施字段不能证明园门通行。';
  const focusRules='venue_notices 是馆方原文，决定展览归属与是否可去时先读这些段落。若首选常规闭馆，用已核对的同城开放馆或其他合适的室内空间。事实材料含常规开放日时，与 fact_constraints.weekday 对照后才推荐。目标日常规闭馆时，换有开放依据的合适去处；若用户点名展馆，明确分开展品在哪、这天能否参观、可改到哪天。只能提示真实存在的例外，不能用泛泛的“请核实”覆盖已知的闭馆。需要一个地点时，选一个最匹配的对象，删除其余与本题无关的信息。普通预约、开门和时长问题首句给结果，仅附直接有用的条件和入口；同行人数不代表旅客年龄。按 requested_count 与用户原话控制正文和 selected 的候选数量。首句直接回答，合适时给推荐地点能打开的证据。机构、分馆与展览分别核实；同一供应商的笼统介绍或未读链接不足以证明哪一馆在该日期展出什么。只有与馆区、日期一致的已读场馆公告才可承诺具体展陈。缺此证据可以给有依据的室内场所和稳定特色，省略未经核实的展览。';
  const draftRules=input.deliverable==='itinerary_draft'?'这是可讨论的行程草案。给一条有先后顺序的时间安排，建议每站停留、午晚餐空档和未核实接驳的假设；建议时段可估计，但不能冒充真实路线或开放时间。用户指定的站数和停留优先，未指定时再按节奏取舍。想轻松的一天把上午、午休、下午连接成能执行的一条短线，留出能坐下的空档，每半天给一个主要去处。需要远距离往返或排队很久的点留给另一天。想多逛时可另给一个提前结束或延长的选择，正文和卡片都不要再列完整第二套行程。可给安排建议，不要声称已保存，也不要要求游客先加地点。':'';
  const messages = [{role:'system',content:skills.researcher+focusRules+draftRules+'\n路线先给能够独立完成的短线和折返点。交通、季节设施或表演只有直接资料支持目标日期才能排成必经环节；仅当资料与当季相符才提作可选；查到停运公告就写停运并推荐独立于该设施的路线。只作短线、折返点和关键提醒，其余按追问补充。同一用餐回答首句和最后一句对座位、热食、园内位置的把握应一致。'+(priceTask?'\n'+priceFormat:areaOnly?'\n'+areaFormat:shortList?'\n'+choiceFormat:'')+(countedChoices?'\n'+countedFormat:'')},{role:'user',content:JSON.stringify(context)}];
  const parameters = {response_format:{type:'json_object'},...(options.run?{stream:true,stream_options:{include_usage:true}}:{}),...config.reasoning};
  options.onWriterInput?.({messages,model:config.model,parameters});
  const request = {method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:config.model,messages,...parameters}),signal:options.signal,redirect:'manual'};
  const fail=(code,stage,body,message)=>{
    const secrets=Object.entries(env).filter(([key])=>/KEY|TOKEN|SECRET/.test(key)).map(([,value])=>value);
    try{options.onWriterFailure?.(redactSupplierSecrets({code,stage,model:config.model,finish_reason:body?.choices?.[0]?.finish_reason,usage:body?.usage,raw_completion:body?.choices?.[0]?.message?.content??null},secrets));}catch{/* diagnostics cannot replace the actual failure */}
    const error=Error(message);error.code=code;throw error;
  };
  const draftKey=cacheKey([evidenceConditions(input),input.question,evidence.version,sources.map(s=>s.id),config.provider,config.model,config.reasoning.reasoning_effort||'off']);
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
  try{response=options.run?await options.run.modelTransport('researcher',config.baseURL+'/chat/completions',request,{onDelta:(_delta,text)=>!countedChoices&&!pickSights&&!simpleFact&&!draftItinerary&&publish(safeAnswerPrefix(normalizeCitations(partialAnswer(text),sources),input,evidence,context))}):await modelResponse(options.modelFetch||fetch,config.baseURL+'/chat/completions',request,{role:'researcher'});}catch(error){options.signal?.throwIfAborted();if(error.code==='WRITER_STREAM_INTERRUPTED')throw error;fail('WRITER_TRANSPORT','transport',null,'旅行助手暂时无法完成回答，已取得的资料保留。');}
  if(!response.ok)fail('WRITER_HTTP','transport',null,'旅行助手暂时无法完成回答');
  try{body=await readModelResponse(response,{signal:options.signal});}catch{fail('WRITER_RESPONSE_JSON','response_json',null,'回答结构未通过检查，已取得的资料保留。');}
  }
  const choice=body.choices?.[0];
  if(choice?.finish_reason==='length')fail('WRITER_INCOMPLETE','generation',body,'回答未完整生成，请重试');
  let written,syntaxRepaired=false;
  try {
    const parsed=parseModelJSON(choice.message.content);written=parsed.value;syntaxRepaired=parsed.syntax_repaired;
    if(!written||Array.isArray(written)||typeof written!=='object')throw Error();
  }catch{
    written=undefined;syntaxRepaired=false;
    const raw=choice?.message?.content;
    if(!publishedPrefix&&options.run?.model&&typeof raw==='string'&&raw.trim()){
      options.run.trace?.push({stage:'structured_output_retry',role:'researcher',reason:'invalid_json'});
      try{
        const repaired=await options.run.model('json_format',{draft:raw});
        if(preservesDraftReferences(raw,repaired)){written=repaired;syntaxRepaired=true;}
      }catch{options.signal?.throwIfAborted();}
    }
    if(!syntaxRepaired)fail('WRITER_OUTPUT_JSON','output_parse',body,'回答结构未通过检查，请重试');
  }
  const cleanCitations = text => normalizeCitations(text,sources);
  let answer = typeof written.answer === 'string' ? written.answer : typeof written.intro === 'string' ? written.intro : '';
  if(countedChoices&&Array.isArray(written.choices)&&written.choices.length){
    const choices=written.choices.filter(item=>typeof item?.text==='string'&&item.text.trim()).slice(0,input.requested_count);
    if(choices.length){
      answer=choices.map(item=>item.text.trim()).join('\n\n');
      written.selected=choices.filter(item=>context.candidates.some(p=>p.provider_id===item.id)).map(item=>({id:item.id}));
      written.tip='';written.tips=[];
    }
  }
  if(priceTask&&Array.isArray(written.result_items)&&written.result_items.length){
    const known=new Set(sources.map(s=>s.id)),seen=new Set(),lines=[];
    for(const item of written.result_items){
      if(typeof item?.text!=='string'||!item.text.trim()||!Array.isArray(item.source_ids))continue;
      const refs=item.source_ids.map(id=>{
        const key=String(id).replace(/^\[|\]$/g,'');
        return known.has(key)?key:/^[1-9]\d*$/.test(key)?sources[Number(key)-1]?.id:null;
      });
      if(refs.some(id=>!id))continue;
      const text=item.text.trim();
      if(seen.has(text))continue;
      seen.add(text);
      lines.push(text+[...new Set(refs)].map(id=>text.includes('['+id+']')?'':'['+id+']').join(''));
    }
    if(lines.length&&(lines.length===written.result_items.length||!answer))answer=lines.join('\n\n');
  }
  answer = cleanCitations(answer);
  let tip = cleanCitations(typeof written.tip === 'string' ? written.tip : Array.isArray(written.tips) ? written.tips.filter(x=>typeof x==='string').join('\n') : '');
  const normalizedProse=value=>value.replace(/\[[^\]\n]+\]/g,'').replace(/[\p{P}\p{S}\s]/gu,'');
  if(tip&&normalizedProse(answer).includes(normalizedProse(tip)))tip='';
  if(tip)answer+='\n\n**小贴士**\n'+tip;
  if(!answer)fail('WRITER_EMPTY','answer_validation',body,'回答尚未完整生成，请重试');
  options.evidenceSession?.set('draft',draftKey,{body},{preserveAge:!!cachedDraft});
  if(!pickSights&&!simpleFact&&!draftItinerary)publish(safeAnswerPrefix(answer+'\n\n',input,evidence,context));
  const compositionMs=cachedDraft?0:Date.now()-started;
  answer=removeUnsupportedDraftClosures(answer,input);
  let reviewed;
  try{reviewed=await(options.answerReviewer||reviewEvidenceAnswer)(answer,input,evidence,context,env,{...options,onReviewFailure:failure=>{
    const secrets=Object.entries(env).filter(([key])=>/KEY|TOKEN|SECRET/.test(key)).map(([,value])=>value);
    options.onReviewFailure?.(redactSupplierSecrets(failure,secrets));
  }});}catch(error){
    options.signal?.throwIfAborted();
    const excerpt=error.code==='WRITER_REVIEW_FAILED'&&reservationSourceExcerpt(input);
    if(!excerpt||!sources.some(s=>s.id===excerpt.id))throw error;
    reviewed={answer:excerpt.answer,trace:{needed:true,recovered_with:'official_verbatim',code:error.diagnostics?.reason}};
  }
  const bounds=enforceOfficialAnswerBounds(removeUnsupportedDraftClosures(reviewed.answer,input),input,evidence);
  answer=cleanCitations(bounds.answer);
  if(pickSights && options.run?.model){
    try{
      const concise=await conciseSights(answer,input,options.run);
      if(!concise){
        const relevant=answer.split(/\n+/).filter(line=>!/(?:24\s*小时营业|停止入园|[0-2]?\d[:：]\d{2})/.test(line));
        if(relevant.some(line=>line.includes('[')))answer=relevant.join('\n\n');
      }else{
        answer=concise.answer;
        const places=input.candidates||[];
        written.selected=places.filter(p=>{
          const local=p.name.replace(input.place?.name||'','').replace(/^[-·]/,'');
          return concise.names.includes(p.name)||concise.names.includes(local);
        }).map(p=>({id:p.provider_id}));
        options.run.trace?.push({stage:'sight_selection',names:concise.names});
      }
    }catch{options.signal?.throwIfAborted();}
  }
  if(draftItinerary && options.run?.model){
    try {
      const outline=await conciseItinerary(answer,input,options.run);
      if(outline){
        answer=outline.answer;
        const chosen=(input.candidates||[]).filter(p=>outline.places.some(n=>p.name===n||p.name.endsWith(n)));
        written.selected=chosen.map(p=>({id:p.provider_id}));
        written.place_names=outline.places;
        options.run.trace?.push({stage:'itinerary_outline',places:outline.places});
      }
    }catch{options.signal?.throwIfAborted();}
  }
  if(simpleFact){try{answer=await conciseFacts(answer,input,options.run);}catch{options.signal?.throwIfAborted();}}
  if(publishedPrefix&&!answer.startsWith(publishedPrefix)){const error=Error('已显示内容与最终回答不一致，已保留先前内容。');error.code='WRITER_PUBLICATION_MISMATCH';throw error;}
  options.evidenceSession?.delete('draft',draftKey);
  options.run?.publish({answer,sources,blocks:supplierAdviceBlocks(input.supplier_results,evidence),complete:true});
  tip=answer.includes('**小贴士**')?answer.split('**小贴士**').at(-1).trim():'';
  return {answer,tip,selection_complete:simpleFact||draftItinerary||pickSights||countedChoices,selected:Array.isArray(written.selected)?written.selected:[],place_names:Array.isArray(written.place_names)?written.place_names:[],needs_research:Array.isArray(written.needs_research)?written.needs_research.filter(x=>typeof x==='string'):[],sources,
    trace:{role:'researcher',requested_model:config.model,returned_model:body.model || null,model_calls:(cachedDraft?0:1)+(reviewed.trace?.model_calls||0),composition_calls:cachedDraft?0:1,draft_cache_hit:!!cachedDraft,syntax_repaired:syntaxRepaired,usage:cachedDraft?null:body.usage,milliseconds:Date.now()-started,composition_milliseconds:compositionMs,review:reviewed.trace,official_checks:bounds.checks,material_selection:context.material_selection,skill_version:skillVersion}};
}
// Server-only orchestration: neither frozen evidence nor tool permissions are accepted from HTTP input.
// A complete geocoded place is still useful when prose generation or review fails.
function verifiedDraftFallback(task,failure){
  if(task.deliverable!=='itinerary_draft'||!String(failure.code||'').startsWith('WRITER_'))return null;
  const places=(task.candidates||[]).filter(p=>p.provider_id&&p.name&&p.location&&p.city_match!==false&&matchesKind(p,'visit'));
  const first=places[0];if(!first)return null;
  const next=places.slice(1).filter(p=>p.name!==first.name&&p.provider_id!==first.provider_id&&p.parent_id!==first.provider_id&&first.parent_id!==p.provider_id)
    .map(p=>({p,distance:metersBetween(first,p)})).filter(x=>Number.isFinite(x.distance)).sort((a,b)=>a.distance-b.distance)[0]?.p;
  const selected=[first,next].filter(Boolean);
  const sources=selected.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}));
  const morning='**上午**　从'+first.name+'开始，留半天慢逛。['+sources[0].id+']';
  const lunch='**午间**　在'+first.name+'附近吃午饭、坐一会儿，给下午留点体力。';
  const later=next?'**下午**　去'+next.name+'，把它当作今天最后一站。想早点休息就直接返程。['+sources[1].id+']':'**下午**　喜欢这里就继续逛，累了便原路返回，余下时间留白。';
  return {answer:[morning,lunch,later].join('\n\n'),sources,selected:selected.map(p=>({id:p.provider_id})),selection_complete:true,
    place_names:selected.map(p=>p.name),tip:'',needs_research:[],trace:{role:'researcher',presentation:'verified_place_draft',reason:failure.code}};
}

const evidenceStep = name => (state, config) => config.context.turn()[name](state);
export const evidenceGraph = new StateGraph(Annotation.Root({
  task:Annotation(), base:Annotation(), route:Annotation(), cached:Annotation(), reusedProviders:Annotation(),
  supplier_results:Annotation(), context:Annotation(), evidence:Annotation(), routing:Annotation(),
  research:Annotation(), written:Annotation(), result:Annotation(),
}))
  .addNode('primary_sources', evidenceStep('primary'))
  .addNode('check_gaps', evidenceStep('enrich'))
  .addNode('compose_and_review', evidenceStep('write'))
  .addNode('present', evidenceStep('present'))
  .addEdge(START, 'primary_sources').addEdge('primary_sources', 'check_gaps')
  .addEdge('check_gaps', 'compose_and_review').addEdge('compose_and_review', 'present')
  .addEdge('present', END).compile({name:'travel_evidence'});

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
    (task.kinds?.includes('hotel')||task.budget==null||p.average_spend!=null&&p.average_spend<=task.budget)&&
    !(task.exclude_ids||[]).includes(p.provider_id)&&!(task.exclude_terms||[]).some(term=>term&&(p.name+' '+p.category+' '+p.tags).includes(term))&&
    (task.scope!=='inside'||['inside','area'].includes(p.relation?.kind));
  const supplierOptions=providers=>({...options,supplierProviders:providers,supplierRequestCache:cache,supplierTimeoutMs:Math.max(1,Math.min(options.supplierTimeoutMs||110000,remaining()-reserve))});
  const remember=(task,base,supplier_results,context,cached)=>options.evidenceSession?.set('evidence',evidenceConditions(task),{base,supplier_results:[...new Map([...(cached?.supplier_results||[]),...supplier_results].map(result=>[cacheKey([result.provider,result.request_id,result.queried_at]),result])).values()],articles:context.articles,web_topics:context.web_topics||cached?.web_topics||[]},{preserveAge:!!cached});
  async function primary({task}) {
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
    remember(task,base,supplier_results,context,cached);
    let evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
    options.onResearchEvidence?.(evidence,{phase:'primary'});
    return {task,base,route,cached,reusedProviders,supplier_results,context,evidence};
  }
  async function enrich({task,base,route,cached,reusedProviders,supplier_results,context,evidence}) {
    const supplement=route.domain==='lodging'&&route.secondary_provider&&!supplier_results.some(usable)?
      {provider:route.secondary_provider,reason:'primary_supplier_unavailable',topics:route.required_topics}:decideSupplierSupplement(route,evidence);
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
    let gap=route.official_facts?{reason:'official_facts',topic:task.question,topics:route.required_topics}:researchGap({...context,evidence});
    const mayRefine=!route.official_facts&&!task.kinds?.includes('hotel')&&
      (task.answer_kind==='guide'||task.intent==='discover'||task.required_topics.includes('dishes'));
    if(mayRefine&&options.run?.model&&env.DEEPSEEK_API_KEY&&options.allowWebResearch!==false&&
       !Array.isArray(options.supplierResults)&&remaining()>reserve+14000&&options.run.usage?.model_calls<=2){
      const facts=evidence.materials.filter(m=>!['name','category','rating'].includes(m.field))
        .sort((a,b)=>Number(b.source_kind==='supplier_ai')-Number(a.source_kind==='supplier_ai'))
        .slice(0,26).map(m=>({entity:m.entity.name,kind:m.source_kind,field:m.field,value:String(m.value).slice(0,360),scope:m.scope_status}));
      // Generated words are used as a search query only. Only a retrieved passage
      // can add a fact or support a citation in the final answer.
      try{
        const decision=await options.run.model('research_editor',{question:task.question,place:context.place?.name||context.entity?.name,visit_date:task.visit_date,scope:task.scope,requested_count:task.requested_count,candidates:context.candidates?.map(p=>({name:p.name,opening:insideSight(context,p)?undefined:p.opening_hours})),facts});
        if(decision.search===true&&typeof decision.terms==='string'&&decision.terms.trim()&&!/https?:|www\./i.test(decision.terms)){
          const topic=decision.terms.trim().slice(0,85);
          const terms=Array.isArray(decision.service_terms)?decision.service_terms.filter(v=>typeof v==='string'&&v.length>1&&v.length<=12).slice(0,3):[];
          const venue=typeof decision.venue==='string'?decision.venue.trim().slice(0,100):'';
          const knownVenue=name=>typeof name==='string'&&name.trim().length>=2&&name.length<=100&&
            (facts.some(f=>[f.entity,f.value].some(value=>String(value).includes(name)))||context.candidates?.some(p=>p.name===name));
          const mentioned=knownVenue(venue);
          const backup=typeof decision.backup_venue==='string'?decision.backup_venue.trim():'';
          if(mentioned&&task.kinds?.includes('visit'))gap={reason:'venue_verification',topic,topics:['activities','opening'],terms,venue,backup_venue:knownVenue(backup)?backup:null};
          else if(!gap?.terms?.length)gap={reason:'traveller_question_gap',topic,topics:route.required_topics,terms};
          options.run.trace.push({phase:'web_evidence',operation:'coverage_review',action:'search',reason:String(decision.condition||'').slice(0,100),query:gap.topic});
        }
      }catch{options.signal?.throwIfAborted();}
    }
    if(task.access_request)gap={reason:'public_access_windows',topic:task.question,topics:['opening'],venue:task.access_request.site,backup_venue:task.access_request.subject};
    // Previously examined pages are reusable; a different ticket, venue or policy still needs research.
    const webCoverage=gap&&cacheKey([gap.reason,gap.venue,gap.backup_venue,gap.topic,...gap.topics]);
    const webReused=gap&&cached?.web_topics?.includes(webCoverage);
    if(gap&&options.allowWebResearch!==false&&!webReused){
      if(remaining()>reserve+1000){
        const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(Math.max(1,Math.floor(remaining()-reserve)))]);
        research=await phase('web_supplement',async()=>{
          try{return await supplementEvidence({...context,evidence:route.official_facts?{...evidence,gaps:route.required_topics.map(topic=>({topic,kind:'basis'}))}:evidence},env,{...options,signal,plannedGap:gap});}
          catch{options.signal?.throwIfAborted();return {articles:[],sources:[],research_reason:gap.reason,errors:[{stage:'web',code:'phase_timeout'}]};}
        },{reason:gap.reason,topics:gap.topics});
      }else research={...research,research_reason:gap.reason,errors:[{stage:'web',code:'skipped_budget'}]};
    }
    // A dated venue choice depends on its published calendar even when a supplier
    // considers its own recommendation complete. Look up only identities already
    // present in the question, candidates or evidence for the current city.
    const comparisons=referencedVenueProfiles(task.city,task.question,'',options.officialDirectory).map(p=>p.name);
    if(comparisons.length>1)context.compared_venues=comparisons;
    const needsVenueHours=task.visit_date&&task.kinds?.includes('visit')&&!task.deliverable&&
      (comparisons.length>1||task.intent==='discover'&&task.scope==='city'||task.required_topics.includes('activities'));
    if(needsVenueHours&&env.DEEPSEEK_API_KEY&&options.allowWebResearch!==false&&!Array.isArray(options.supplierResults)&&remaining()>reserve+1500){
      const names=[task.entity?.name,task.place?.name,...(task.research_needs||[]).map(n=>n.entity),...context.candidates.map(p=>p.name),...evidence.materials.map(m=>m.value),...research.articles.map(a=>a.passage)].filter(Boolean).join('\n').normalize('NFKC');
      for(const article of research.articles)if(article.publisher_verified&&article.entity_bound&&article.source_kind==='official_document')article.research_subject=article.entity_name;
      const known=[...(cached?.articles||[]),...research.articles];
      const singleCityChoice=task.intent==='discover'&&task.scope==='city'&&task.requested_count===1;
      const directory=options.officialDirectory||officialSourceDirectory;
      const mentioned=referencedVenueProfiles(task.city,task.question,names,directory,singleCityChoice);
      // A supplier may nominate only a closed attraction. Other first-party city
      // guides provide alternatives; the semantic selector still checks suitability.
      const remainingGuides=singleCityChoice?directory.filter(p=>p.city.replace(/市$/,'')===task.city?.replace(/市$/,'')&&
        p.columns.some(c=>c.topics.includes('opening'))):[];
      const profiles=[...new Set([...mentioned,...remainingGuides])].filter(p=>!known.some(a=>a.publisher_verified&&a.entity_name===p.name&&a.evidence_blocks?.some(b=>b.topics?.includes('opening')))).slice(0,3);
      const readProfile=async profile=>{
        const signal=AbortSignal.any([...(options.signal?[options.signal]:[]),AbortSignal.timeout(Math.max(1,Math.min(8000,remaining()-reserve)))]);
        try{
          const result=await readOfficialEvidence({name:profile.name,city:task.city},task.question,env,{...options,signal,visit_date:task.visit_date,
            as_of_date:task.as_of_date,researchTopics:['opening','activities'],idPrefix:'guide-'+encodeURIComponent(profile.name).replaceAll('%','')+'-'+Date.now().toString(36),
            onOfficialEvent:e=>options.run?.trace.push({phase:'web_evidence',operation:e.phase,status:e.status,url:e.url,entity:profile.name})});
          return result.articles.map(article=>({...article,research_subject:profile.name}));
        }catch{options.signal?.throwIfAborted();return [];}
      };
      research.articles.push(...(await Promise.all(profiles.map(readProfile))).flat());
    }
    const articles=[...new Map([...(cached?.articles||[]),...research.articles].map(a=>[cacheKey([a.entity_name,a.url||a.id]),a])).values()];
    context={...context,articles,sources:uniqueSources([...base.sources,...articles.map(sourceMetadata)]),research_status:research,
      web_topics:[...new Set([...(cached?.web_topics||[]),...(gap&&!research.errors.length&&!webReused?[webCoverage]:[])])]};
    // Do not make a transient upstream failure a cached absence of evidence.
    remember(task,base,supplier_results,context,cached);
    evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
    // 票务缺口兜底：证据里没有任何票价时，用公开搜索整理参考价，
    // 让作者给出"参考价+时效+仅供参考+购票入口"的降级输出，而不是查不到就结束。
    const ticketTopic=(task.required_topics||task.topics||[]).includes('ticket');
    const hasTicketFacts=context.articles.some(a=>(a.evidence_blocks||[]).some(b=>b.ticket_facts?.length))
      ||evidence.claims?.some(c=>c.ticket_facts?.length);
    if(ticketTopic&&!hasTicketFacts&&env.DEEPSEEK_API_KEY&&options.allowWebResearch!==false
      &&!Array.isArray(options.supplierResults)&&remaining()>reserve+4000){
      try{
        const mined=await mineTicketReference({name:context.place?.name||context.entity?.name||task.place?.name,city:task.city},env,{signal:options.signal});
        if(mined){
          const referenceText=mined.text;
          context.articles=[...context.articles,{id:'reference-price-'+Date.now().toString(36),
            label:mined.source_label+' · 公开参考价',publisher:mined.source_label,url:mined.source_url,source:'search',
            entity_name:mined.entity,entity_bound:true,publisher_verified:false,checked_at:new Date().toISOString(),
            excerpt:referenceText,passage:referenceText,
            evidence_blocks:[{topics:['ticket'],text:referenceText,source_quote:referenceText,
              ticket_facts:mined.amounts.map(({amount})=>({amount,currency:'CNY',price_kind:'reported_reference',product:null,
                conditions:'公开搜索参考价，票种与当日价格以购票页为准',source_quote:referenceText})),
              date_check:{status:'not_applicable'}}]}];
          evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
          options.run?.trace.push({phase:'web_evidence',operation:'reference_price',status:'mined',query:mined.query,amounts:mined.amounts.map(a=>a.amount)});
        }
      }catch{options.signal?.throwIfAborted();}
    }
    // Eligible text can be useful without a map ID. Bind only exact map matches,
    // before composition, and never discard the text merely because lookup fails.
    if(task.intent==='discover'&&(task.scope==='city'||options.recommendationFirst)&&remaining()>reserve+1000){
      const names=new Set(),existing=new Set(context.candidates.map(p=>p.provider_id));
      const hints=(evidence.text_candidates||[]).filter(hint=>hint.scope_status!=='outside'&&hint.entity_status!=='mismatch'&&typeof hint.name==='string'&&hint.name.trim());
      await phase('candidate_binding',async()=>{
        await Promise.all(hints.slice(0,4).map(async hint=>{
          const name=hint.name.normalize('NFKC');
          if(names.has(name)||context.candidates.some(p=>p.name.normalize('NFKC')===name)||remaining()<reserve+1000)return;
          names.add(name);
          try{
            const found=await resolveMapName(hint.name,{city:task.city,signal:options.signal,search:query=>{
              const key=task.city+'|'+query;
              if(!mapCache.has(key))mapCache.set(key,resolve_places({city:task.city,text:query},env,options.providerFetch));
              return mapCache.get(key);
            }});
            if(!found.place||existing.has(found.place.provider_id)||!candidateAllowed(found.place))return;
            const p={...found.place,supplier_name:hint.name,source_id:'poi-'+found.place.provider_id};existing.add(p.provider_id);context.candidates.push(p);
            context.sources.push({id:p.source_id,label:p.name+' · 高德地图',provider:'高德地图',url:amapPlaceUrl(p.provider_id)});
          }catch{options.signal?.throwIfAborted();}
        }));
      });
      evidence=await phase('evidence_selection',()=>buildResearchEvidence(context));
    }
    options.onResearchEvidence?.(evidence,{phase:'final'});
    return {supplier_results,context,evidence,routing,research};
  }
  async function write({context,evidence}) {
    if(options.draftEvidenceOnly)return {written:{answer:'已取得规划资料，请由主对话模型结合实际行程编排讨论时间表。',sources:evidence.sources,selected:[],trace:{mode:'main_model_composes'}}};
    let written;
    try {written=await phase('writer',()=>writeEvidenceAnswer(context,env,{...options,evidence}));}
    catch(error){
      options.signal?.throwIfAborted();
      written=verifiedDraftFallback(context,error);
      if(!written&&context.live_lookup)written={answer:'这轮查询只取得部分资料，尚未完成所需日期、票种与价格的核对。'+(bookingEntries(context.articles).length?'已保留查到的购票页面，可继续核对所选日期。':''),sources:evidence.sources,selected:[],trace:{presentation:'live_partial',reason:error.code||'writer_unavailable'}};
      if(!written)throw error;
      options.run?.trace.push({stage:'verified_draft_fallback',reason:error.diagnostics?.reason||error.code,source_ids:written.sources.map(s=>s.id)});
    }
    return {written};
  }
  function present({task,context,evidence,written,research,routing,supplier_results}) {
    if(options.draftEvidenceOnly)return {result:{ok:true,answer:written.answer,sources:evidence.sources,
      draft_evidence:compactWriterContext(prepareWriterContext(context,evidence),task.question,options.run),
      blocks:[...(context.candidates.length?[{type:'places',places:context.candidates.map(p=>sightCard(context,p))}]:[]),...supplierAdviceBlocks(supplier_results,evidence)],
      supplier_results:supplier_results.map(r=>({provider:r.provider,status:r.status,error:r.error})),research_status:research,routing,phase_timings:phases}};
    // The reviewed prose carries the rationale. Cards retain structured fields;
    // do not reintroduce an unreviewed, duplicated model explanation there.
    const selected = written.selected.map(s=>{const p=context.candidates.find(p=>p.provider_id===s.id);return p?{...p,reason:''}:null;}).filter(p=>{
      if(!p)return false;
      if(!insideSight(context,p) || !task.requested_count)return true;
      const bare=(p.name||'').replace(context.place?.name||'','').replace(/^[-·]/,'').trim();
      return bare.length>1 && written.answer.includes(bare);
    });
    const seen=new Set(),unique=(selected.length||written.selection_complete||task.requested_count?selected:context.candidates).filter(p=>{if(seen.has(p.provider_id))return false;seen.add(p.provider_id);return true;});
    const trace={...written.trace,calls:[written.trace]};
    const cards=task.area_only||task.access_request?[]:(task.requested_count?unique.slice(0,task.requested_count):unique).map(p=>sightCard(context,p));
    const supplier_entries=supplier_results.flatMap(r=>{
      const provider=r.provider==='flyai'?'飞猪':r.provider==='meituan'?'美团':r.provider||'平台';
      return (r.sources||[]).filter(s=>s?.url&&s.kind==='supplier_link').map(s=>({
        booking_entry:{label:provider+' · 门票页',url:s.url,provider:r.provider,checked_at:s.checked_at,read_status:'not_checked',availability:'not_checked'}}));
    });
    const booking_entries=bookingEntries([...context.articles,...supplier_entries]);
    const live_status=task.live_lookup?liveEvidenceStatus(task,context.articles,{calendarConfigured:!!(options.readTicketCalendar||env.TICKET_CALENDAR?.fetch)}):undefined;
    if(live_status)options.run?.trace.push({stage:'live_information',status:live_status.status,missing:live_status.missing,calendar_reader:live_status.calendar_reader,visit_date:task.visit_date,booking_entries:booking_entries.length});
    const sources=uniqueSources([...written.sources,...context.articles.filter(a=>a.booking_entry).map(sourceMetadata)]);
    return {result:{ok:true,answer:withBookingEntries(written.answer,booking_entries),sources,booking_entries,...(live_status&&{live_status}),blocks:[...(cards.length?[{type:'places',places:cards}]:[]),...supplierAdviceBlocks(supplier_results,evidence)],
      supplier_results:supplier_results.map(r=>({provider:r.provider,tool:r.tool,status:r.status,item_count:r.items?.length??0,error:r.error,metrics:r.metrics,request_id:r.request_id,cache:r.cache})),research_status:research,routing,phase_timings:phases,evidence_summary:{version:evidence.version,claims:evidence.claims?.length||0,gaps:evidence.gaps,excluded_count:evidence.excluded?.length||0},writer_trace:trace,trace,place:context.place,visit_date:task.visit_date||null,articles:context.articles.map(sourceMetadata),links:context.place?getPlaceOpenOptions(context.place):[]}};
  }
  const stages={primary,enrich,write,present};
  const final=await evidenceGraph.invoke({task},{context:{turn:()=>stages},signal:options.signal});
  return final.result;
}
