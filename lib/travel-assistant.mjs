import {containmentEvidence} from '../public/demo/place-containment.js';
import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import {readingTimetable} from './trip-reading-context.mjs';
import {effectivePreferences} from '../public/demo/preference-records.js';
import {interpretTravelTurn,expertPlan} from './turn-outcome.mjs';
import {planPacedDay,researchDayDurations} from './paced-day.mjs';
import {explicitDayAllocation} from './multi-day-planner.mjs';
import {locationSchema} from './location-service.mjs';
import {createTripFieldTools,nearbyInput,locationRouteInput} from './trip-field-tools.mjs';
import {routeModes,selectedRoute,transportLabel} from '../public/demo/leg-transport.js';
import {discussionChoices,resolveDiscussion,sameDiscussion} from '../public/demo/assistant-scope.js';
import {accommodationConnections} from './accommodation-connections.mjs';
import {budgetNumbers,groundedNumber,selectedBudgetNumbers,spendingAnswer} from './travel-amounts.mjs';
import {boundAccessRequest} from './visit-access.mjs';
import {walkingAdvice} from './walking-advice.mjs';
import {chinaDate,validDate} from './place-fact-validation.mjs';
import {hotelStayPeriod,ticketQueryDate} from './ticket-query-date.mjs';
import {scheduledVisit} from './guide-experts.mjs';
import {answerVisitor} from './visitor-answer.mjs';
import {answerEvidenceTask, hasSupplierResearch} from './assistant-research.mjs';
import {venueProvider,answerVenueRecommendations} from './venue-recommendations.mjs';
import {resolveMapName,canonicalPlaceName} from './place-name-resolution.mjs';
import {z} from 'zod';
import {preferenceIntent} from './travel-preference-intent.mjs';
import {amapFetch, conversationMapReader, publicMapQuery} from './amap-fetch.mjs';
import {isTrip} from '../public/demo/trip.js';
import {budgetContext} from '../public/demo/budget.js';
import {navigationUrl} from '../public/demo/navigation.js';
import {answerPlaceQuestion} from './place-assistant.mjs';
import {get_place_details,resolve_places,placeFromReceipt} from './place-service.mjs';
import {get_routes} from './route-service.mjs';
import {createPlaceDiscovery,point} from './place-discovery.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {createRuntime} from './agent-runtime.mjs';
import {overnightAdvice} from './overnight-advice.mjs';
import {planTripChange,acceptTripProposal,readPlanningBasis,readLocalProposalDrafts} from './trip-planner.mjs';
import {resolveRequestedPlace,requestedPlaceName} from './place-identity.mjs';
import {openEvidenceSession,evidenceFreshness,cacheKey} from './assistant-evidence-cache.mjs';
import {contextualReply,selectedQuestionPlan,fieldReply,presentationRequest} from './assistant-fast-path.mjs';
import {draftPin,isDraftPreviewRequest,locateDiscussionRows,discussionRows,requestedDiscussionPreview,requestsDiscussionDraft,discussionAnchor,draftNamedVenueDay,discussionSections,discussionPreviewDays,inheritDiscussionSchedule,referencedDiscussionDays,draftParkAdditions} from './discussion-continuity.mjs';
import {conversationTools,conversationStateSchema,discoveryKinds,discoveryScope,initialConversation,observeResult,runConversation,asksToAcceptPreview,recordDiscussionPlan} from './conversation-tools.mjs';
import {rebaseLocalDraft,confirmVisitRemovals,mergeLocalDraft,pendingMealSelections} from './local-adjustment.mjs';
import {missingPreviewMeals} from './discussion-plan.mjs';

const nullableText=z.string().max(120).nullable().optional();
// Search hints aid retrieval. An unusable hint must not cancel a valid user question.
const keywords=z.preprocess(value=>Array.isArray(value)?value.filter(v=>typeof v==='string').join(' '):value,z.string().max(220));
const researchNeed=z.object({
  topic:z.enum(['ticket','reservation','opening','activities']),
  entity:z.string().max(100).nullish().transform(value=>value||''),terms:keywords
});
const numberQuote=z.object({value:z.number().finite().min(0),quote:z.string().trim().min(1).max(160)});
const spending=z.object({total:numberQuote,deductions:z.array(numberQuote).max(30).default([]),per_person:z.boolean(),per_day:z.boolean(),people:numberQuote.nullish(),days:numberQuote.nullish()});
const walkingRequest=z.object({type:z.enum(['entrance','short_tour']),gates:z.array(z.string().min(1).max(50)).max(5).default([]),stops:z.array(z.string().min(1).max(60)).max(6).default([]),minutes_quote:z.string().max(65).nullish(),minutes:z.number().int().min(1).max(300).nullish()});
const visitorBrief=z.object({
  focus:z.enum(['visit','practical','performances']).optional(),kind:z.enum(['guide','directory','exhibits','flexible_walk','coordinate','packing','order','admission','booking','access']),
  search:z.array(z.string().max(110)).max(3).optional().catch([]),requirements:z.array(z.string().max(160)).max(8).optional().catch([]),
  experts:z.object({lead:z.enum(['flyai','meituan']),depth:z.enum(['brief','detailed']).catch('brief'),
    referent:z.string().max(120).nullish(),complement:z.string().max(180).nullish(),verify:z.string().max(180).nullish()}).nullish().catch(null),
  place:z.string().max(90).nullish(),local_details:z.boolean().catch(false)
});
const taskSchema=z.object({map_fallback:z.boolean().optional(),use_previous_guide:z.boolean().optional().catch(false),visitor:visitorBrief.nullish().catch(null),itinerary_style:z.enum(['brief','detailed']).nullish().catch(null),response_focus:z.enum(['visit_duration','other']).optional().catch(undefined),onward_transfer:z.boolean().nullish().catch(null),access_window:z.object({site:z.string().max(80),subject:z.string().max(80),inside:z.boolean().default(false),date_quote:z.string().max(50).nullish()}).nullish().catch(null),walk:walkingRequest.nullish().catch(null),spending:spending.nullish().catch(null),admission_group:numberQuote.nullish().catch(null),area_only:z.boolean().catch(false),single_adult_admission:z.boolean().catch(false),check_inventory:z.boolean().catch(false),research_needs:z.preprocess(value=>Array.isArray(value)?value.slice(0,6).flatMap(item=>{
    const result=researchNeed.safeParse(item);
    return result.success?[result.data]:[];
  }):[],z.array(researchNeed)),city:z.string().trim().min(1).max(30).optional(),answer_kind:z.enum(['brief','recommendations','guide','policy','dishes']).optional(),topics:z.array(z.string().max(80)).max(12).default([]),requested_count:z.number().int().min(1).max(30).nullish().catch(null),intent:z.enum(['discover','navigate','draft','optimize','place','clarify','calculate']),day:z.number().int().min(1).max(14).default(1),anchor:nullableText,
  kinds:discoveryKinds.default(['visit']),scope:discoveryScope.default('nearby'),keyword:z.string().max(80).default(''),
  budget:z.number().min(0).max(10000).nullable().optional(),exclude_terms:z.array(z.string().max(30)).max(12).default([]),change_choices:z.boolean().default(false),
  origin:nullableText,destination:nullableText,mode:z.enum(['auto','fastest',...routeModes]).default('auto'),planning_days:z.array(z.number().int().min(1).max(14)).max(14).nullish(),rest_days:z.array(z.number().int().min(1).max(14)).max(14).nullish().catch(null),keep_minutes:z.array(z.string().min(1).max(120)).max(80).nullish(),preserve_durations:z.boolean().nullish().catch(null),suggest_stays:z.boolean().nullish().catch(null),balance_days:z.boolean().nullish().catch(null),hotel_nightly_budget:z.number().positive().max(100000).nullish().catch(null),keep_on_day:z.array(z.string().min(1).max(120)).max(80).nullish(),operation:z.enum(['multi_day','compare_stays','reorder','transport','transport_advice','duration','add','replace']).default('reorder'),target:nullableText,new_place:nullableText,first_stop:nullableText,minutes:z.number().int().min(15).max(600).nullable().optional(),clarification:nullableText,resolved_question:z.string().max(1000).nullable().optional()});
// The coordinator returns one shape for several intents. Only the planner can
// apply an itinerary edit. An unused edit field cannot invalidate a read request.
// The model may group retained activities by day, use a single reference,
// or quote an actual POI name. Resolve only an unambiguous saved activity.
export function calendarRefs(value,trip){
  const resolve=(entry,within)=>{
    const ref=typeof entry==='object'&&entry?entry.activity_id||entry.id||entry.name:entry;
    const rows=trip.activities.filter(a=>(!within||a.day===within)&&[a.id,a.place,trip.place_refs[a.place]?.name].includes(ref));
    return rows.length===1?rows[0].id:null;
  };
  const list=v=>Array.isArray(v)?v:v==null?[]:[v];
  if(value==null)return value;
  if(Array.isArray(value)||typeof value!=='object'||value.id||value.activity_id||value.name)return list(value).map(v=>resolve(v));
  return Object.entries(value).flatMap(([key,selected])=>{
    const bucket=trip.days.find(d=>String(d.day)===key||d.date===key);
    if(bucket)return list(selected).map(v=>resolve(v,bucket.day));
    if(selected===false||selected==null)return [];
    return [resolve(key,Number.isInteger(selected)?selected:undefined)];
  });
}
function parseCoordinatorPlan(raw,day,trip){
  if(!raw || typeof raw!=='object' || Array.isArray(raw))return taskSchema.safeParse(raw);
  // An itinerary preview has its own small contract. Descriptive fields for a
  // place search (for example an unsupported POI kind) are irrelevant to it.
  const plan=raw.intent==='optimize'&&raw.operation==='multi_day'
    ?Object.fromEntries(['intent','operation','day','planning_days','rest_days','keep_minutes','preserve_durations','keep_on_day','balance_days','suggest_stays','hotel_nightly_budget'].filter(k=>raw[k]!=null).map(k=>[k,raw[k]]))
    :{...raw};
  if(plan.operation==='multi_day'){
    for(const key of ['keep_on_day','keep_minutes']){
      if(trip&&plan[key]!=null)plan[key]=[...new Set(calendarRefs(plan[key],trip))];
    }
    for(const key of ['planning_days','rest_days']){
      if(plan[key]!=null)plan[key]=(Array.isArray(plan[key])?plan[key]:[plan[key]]).map(d=>typeof d==='string'&&/^\d+$/.test(d)?Number(d):d);
    }
  }
  for(const [key,value] of Object.entries({day,kinds:['visit'],topics:[],scope:'nearby',keyword:'',exclude_terms:[],change_choices:false,mode:'auto',operation:'reorder'})){
    if(plan[key]==null)plan[key]=value;
  }
  for(const key of ['city','answer_kind'])if(plan[key]===null)delete plan[key];
  if(plan.answer_kind==='recommendation')plan.answer_kind='recommendations';
  if(Array.isArray(plan.kinds))plan.kinds=[...new Set(plan.kinds)];
  if(plan.visitor && typeof plan.visitor==='object' && !plan.visitor.experts && plan.experts)plan.visitor={...plan.visitor,experts:plan.experts};
  const initial=taskSchema.safeParse(plan);
  if(initial.success || plan.intent==='optimize')return initial;
  // A valid read-only visitor request can be dispatched even if the model used
  // its specialist name in the top-level intent field. It never authorizes edits.
  if(initial.error.issues.every(issue=>issue.path[0]==='intent') && visitorBrief.safeParse(plan.visitor).success){
    return taskSchema.safeParse({...plan,intent:'place'});
  }
  const irrelevant=new Set(['operation','minutes','first_stop','new_place','target']);
  if(plan.intent!=='navigate')irrelevant.add('mode');
  if(plan.intent==='place')for(const key of ['answer_kind','scope','kinds','keyword'])irrelevant.add(key);
  let corrected=false;
  for(const issue of initial.error.issues){
    const field=issue.path[0];
    if(irrelevant.has(field) && Object.hasOwn(plan,field)){delete plan[field];corrected=true;}
  }
  return corrected?taskSchema.safeParse(plan):initial;
}
export function isTicketChoiceRequest(question){
  return /(?:看|买|选|推荐|考虑)(?:哪种|哪些|哪张|什么)(?:门|入园)?票/.test(question)&&!/行程|加入|改成|排到/.test(question);
}
export function isVisitGuideRequest(question){
  const visit=/怎么(?:样)?(?:走|逛|玩|游)|怎样(?:走|逛|玩|游)|走法|逛法|游览路线|游玩路线|园内路线|比较省力|少走路/.test(question);
  const edit=/行程(?!攻略)|调整|重排|替换|换成|加进|放到|加入|排到|第一站|延长|缩短/.test(question);
  return visit&&!edit;
}
const inputSchema=z.object({location_context:locationSchema.optional(),
  location_status:z.object({available:z.boolean(),source:z.enum(['manual','device']).optional(),age_ms:z.number().nonnegative().optional(),revision:z.string().max(96).optional()}).optional(),
  nearby_query:nearbyInput.optional(),position_route:locationRouteInput.optional(),question:z.string().trim().min(1).max(1000),trip:z.unknown().refine(isTrip),day:z.number().int().min(1).max(14),scope:z.object({type:z.enum(['trip','day','place']),day:z.number().optional(),activity_id:z.string().regex(/^[A-Za-z0-9_-]{1,96}$/).optional(),place_id:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional(),name:z.string().max(100).optional()}),
  memory:z.object({revision:z.number().int().min(0),items:z.array(z.unknown()).max(100),summary:z.array(z.unknown()).max(40),summary_state:z.unknown().optional(),history:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().max(100000),scope:z.unknown().optional()})).max(12)}),
  current_timetable:z.array(z.object({activity_id:z.string().max(96),day:z.number().int().min(1).max(14),start:z.number().int().nullable(),end:z.number().int().nullable(),departure:z.number().int().nullable()})).max(120).optional(),
  conversation_id:z.string().max(100).optional(),conversation_protocol:z.literal(1).optional(),evidence_session:z.string().uuid().optional(),conversation_state:conversationStateSchema.optional(),refresh_proposal:z.string().max(96).optional(),preview_basis:z.object({id:z.string().max(96)}).passthrough().optional(),
  discussion_reference:z.string().max(14000).optional(),discussion_references:z.array(z.string().max(14000)).max(4).optional(),planning_action:z.enum(['multi_day','reorder']).optional(),previous:z.unknown().optional(),recent_places:z.array(z.object({provider_id:z.string().regex(/^[A-Z0-9]{5,32}$/i),name:z.string().max(120)})).max(6).default([]),exclude_ids:z.array(z.string().regex(/^[A-Z0-9]{5,32}$/i)).max(30).default([]),selected_destination:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional()});
const compactPlace=p=>({provider_id:p.provider_id,name:p.name,city:p.city,kind:p.kind,category:p.category,typecode:p.typecode,rating:p.rating,average_spend:p.average_spend,tags:p.tags,relation:p.relation,address:p.address});
function contextTrip(trip,displayed=[]){
  const rows=readingTimetable(trip,displayed);
  return {...trip,...budgetContext(trip),budget_source:undefined,expenses:undefined,paid:trip.paid.map(x=>({activity:x.activity,amount:x.amount})),
    activities:trip.activities.map(a=>{const row=rows.find(r=>r.activity_id===a.id);return {...a,name:trip.place_refs[a.place]?.name,
      time_labels:row?.time_labels||null};})};
}
function reply(content,extra={}) {return {ok:true,answer:content,blocks:[],sources:[],...extra};}
async function resolveNamed(name,input,env,run,fetcher,{strict=false,purpose=null,mode=null}={}) {
  if(!name)return {place:null};
  const known=Object.values(input.trip.place_refs).filter(p=>(strict?p.name===name:canonicalPlaceName(p.name)===canonicalPlaceName(name))&&p.providerId);
  if(known.length===1){const r=await run.tool('resolve_saved_place',{provider_id:known[0].providerId},()=>get_place_details({city:input.trip.city,provider_id:known[0].providerId},env,fetcher));if(r.ok)return {place:r.place};}
  const data=await resolveMapName(name,{city:input.trip.city,signal:run.signal,
    search:text=>run.tool('resolve_places',{city:input.trip.city,text},()=>resolve_places({city:input.trip.city,text},env,fetcher))});
  const auxiliary=/停车|出入口|检票|售票|游客中心|(?:公园|景区)?门$|地铁站|公交站|公交车站|[(（][A-Z]\d*口[)）]$/u;
  const wantsAuxiliary=auxiliary.test(name);
  const candidates=(data.candidates||[]).filter(p=>wantsAuxiliary||!auxiliary.test(p.name));
  const literal=candidates.filter(p=>p.name===name);
  const exact=literal.length===1?literal:candidates.filter(p=>canonicalPlaceName(p.name)===canonicalPlaceName(name)&&(!/地铁站|公交车站/.test(p.category||'')||/地铁|公交/.test(name)));
  // A unique exact entity can resolve automatically. Branches of a brand require selection.
  const chosen=strict?(literal.length===1?literal[0]:null):data.place|| (exact.length===1?exact[0]:null);
  if(purpose&&candidates.length>1&&(!chosen||mode==='subway')){
    const choices=candidates.filter(p=>p.provider_id&&p.location&&p.city_match!==false);
    if(choices.length){
      const result=await run.model('place_resolver',{question:input.question,history:input.memory.history.slice(-4),name,purpose,mode,
        candidates:choices.map(p=>({id:p.provider_id,name:p.name,category:p.category,address:p.address,location:p.location}))});
      const selected=choices.find(p=>p.provider_id===result.provider_id);
      if(selected)return {place:selected};
      if(!chosen)return {place:null,candidates:choices.slice(0,5)};
    }
  }
  if(!chosen)return {place:null,candidates:candidates.slice(0,5)};
  return {place:chosen};
}
export async function answerTravelQuestion(input,env,options={}) {
  const run=createRuntime(env,options);
  try{return await executeTravelQuestion(input,env,options,run);}
  catch(error){error.observability={...run.finish(),evidence_cache:options.evidenceSession?.stats()};error.partial=run.published;throw error;}
  finally{run.dispose();}
}
function delivered(result) { return { next: 'done', result }; }

async function executeTravelQuestion(input, env, options, run) {
  const services = { input, env, options, run };
  const frame = await travelGraph.invoke({ next:'context' }, {context:{turn:()=>services}, signal:run.signal});
  return frame.result;
}

async function prepareTravelContext(_, services) {
  const { input, env, options, run } = services;
  const session=options.evidenceSession;
  const delegated=options.workflow;
  // Protocol 1 is the current UI conversation contract. Pre-protocol clients
  // keep their JSON planner API; only explicit comparison runs use legacy routing.
  const modelLed=!delegated&&input.conversation_protocol===1&&!input.planning_action&&options.dialogueStrategy!=='legacy';
  const state=delegated?.state||initialConversation(input);
  const setCurrentPreview=!delegated&&session?.beginTurn?.(),initialPending=JSON.stringify(state.pending);
  const answerConditions=cacheKey([input.trip.id,input.trip.days,input.trip.party,input.memory.revision]);
  const complete=(result,observed=false)=>{
    if(delegated)return delivered(result);
    if(!observed||result.blocks?.filter(b=>b.type==='venue_source').length>1)observeResult(state,result,input);
    const preview=result.blocks?.find(b=>b.type==='proposal')?.proposal;
    if(preview)session?.set('proposal',preview.id,preview);
    if(setCurrentPreview&&JSON.stringify(state.pending)!==initialPending)setCurrentPreview(state.pending?.status==='preview'?state.pending.proposal_id:null);
    if(!run.published&&result.answer)run.publish({answer:result.answer,sources:result.sources||[],blocks:result.blocks||[],complete:true});
    if(session&&result.ok&&result.answer&&!result.needs_location&&!result.blocks?.some(b=>b.from?.origin_type==='current_location'||b.places?.some(p=>p.location_origin)))session.set('answer','latest',{answer:result.answer,sources:result.sources||[],blocks:result.blocks||[],scope:input.scope,conditions:answerConditions,trip_version:input.trip.version,task:result.task});
    return delivered({...result,conversation_state:state,observability:{...run.finish(),evidence_cache:session?.stats()},memory_revision:input.memory.revision,evidence_session:session?.token});
  };
  let cachedPrevious;
  const previousInScope=()=>{
    if(cachedPrevious===undefined){
      const previous=session?.get('answer','latest');
      cachedPrevious=previous&&cacheKey(previous.scope)===cacheKey(input.scope)?previous:null;
      // Earlier threads stored the POI alone. Its saved guide still belongs to
      // the selected visit when the itinerary uniquely identifies that stop.
      if(!cachedPrevious&&previous?.scope?.type==='place'&&input.scope?.type==='place'){
        const choices=discussionChoices(input.trip);
        if(sameDiscussion(resolveDiscussion(previous.scope,choices),resolveDiscussion(input.scope,choices)))cachedPrevious=previous;
      }
    }
    return cachedPrevious;
  };
  const contextualAnswer=()=>{
    const previous=previousInScope();
    return previous?.conditions===answerConditions&&(previous.trip_version===undefined||previous.trip_version===input.trip.version)?previous:null;
  };
  const direct=!delegated&&!modelLed&&contextualReply(input);
  if(direct){run.setRoute('fast:'+direct.route);return complete(reply(direct.answer));}
  const presentation=!delegated&&presentationRequest(input.question);
  if(presentation){
    const previous=contextualAnswer();
    // A format request may transform the conversation, but it cannot upgrade
    // untrusted/truncated client history to externally verified evidence.
    if(previous){
      run.setRoute('fast:'+presentation);run.report('正在整理上一条回答');
      const written=await run.model('presenter',{operation:presentation,request:input.question,answer:previous.answer});
      const answer=typeof written.answer==='string'?written.answer:'';
      const facts=value=>[...value.matchAll(/\[[^\]\n]+\]|\d+(?:[.:]\d+)*|https?:\/\/[^\s)]+/g)].map(m=>m[0]);
      const allowed=new Set(facts(previous.answer));
      if(!answer||facts(answer).some(fact=>!allowed.has(fact)))throw Object.assign(Error('整理后的数字或引用未通过检查，原回答保留。'),{code:'PRESENTATION_VALIDATION'});
      const blocks=previous.blocks.filter(b=>b.type==='supplier_advice');
      const guide=previous.blocks.find(b=>b.type==='guide_source'||b.type==='guide_followup_source');
      if(guide)blocks.unshift({type:'guide_followup_source',visit:guide.visit});
      return complete(reply(answer,{sources:previous.sources,blocks,task:previous.task}));
    }
    run.setRoute('fast:format_context_missing');return complete(reply('上一条完整回答暂时不可用。请重新发送需要整理的内容。'));
  }
  const onMapEvent=event=>run.trace.push(event);
  const providerFetch=delegated?.providerFetch||conversationMapReader((url,opts)=> {
    const bound={...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])};
    if(options.providerFetch){run.providerAttempt({...publicMapQuery(url),attempt:1});return options.providerFetch(url,bound);}
    return amapFetch(url,{...bound,onAttempt:run.providerAttempt,onMapEvent});
  },{session,freshness:evidenceFreshness({question:input.question}),onMapEvent});
  const details=new Map();
  const detail=delegated?.detail||(id=>{if(!details.has(id))details.set(id,(async()=>{
    const key=cacheKey([input.trip.city,id]),cached=session?.get('place',key,evidenceFreshness({question:input.question}));if(cached)return cached;
    const verified=placeFromReceipt(options.placeReceipt,input.trip.city,id,evidenceFreshness({question:input.question}));
    if(verified){
      run.trace.push({stage:'map_read',state:'detail_receipt',path:'/v5/place/detail',params:{id}});
      session?.set('place',key,verified);return verified;
    }
    const result=await run.tool('get_place_details',{city:input.trip.city,provider_id:id},()=>get_place_details({city:input.trip.city,provider_id:id},env,providerFetch));
    if(result.ok){session?.set('place',key,result.place);return result.place;}return null;
  })());return details.get(id);});
  const fieldTool=createTripFieldTools(input,env,run,{...options,destination:async(id,city)=>{
    const result=await get_place_details({provider_id:id,city},env,providerFetch);
    return result.ok?result.place:null;
  }});
  if(!delegated && (input.nearby_query||input.position_route)){
    run.setRoute('field:location');
    return complete(input.nearby_query?await fieldTool('search_nearby_location',input.nearby_query):await fieldTool('route_from_location',input.position_route));
  }
  const asOf=options.as_of_date||chinaDate();
  const requested=ticketQueryDate(options.workflow?.liveLookup?options.workflow.travelerRequest||input.question:input.question,input.trip.days,asOf);
  const deterministicPlan=delegated||modelLed?null:selectedQuestionPlan({...input,question:requested.stripped});
  const selectedId=input.scope.place_id;
  const selectedName=input.scope.name?.trim();
  // A client selection supplies search terms, not verified geographic facts.
  let selected=selectedId&&(!selectedName||deterministicPlan?.topics.includes('contact'))?await detail(selectedId):null;
  const selectionHint=selected||(!selectedName?null:{provider_id:selectedId,name:selectedName,city:input.trip.city});
  run.report(deterministicPlan?'已收到，正在查看相关资料':'正在理解这次旅行安排');
  const matchesScope=(x,day=null)=>x?.scope&&(x.scope.type==='global'||x.scope.type==='city'&&x.scope.city===input.trip.city||x.scope.trip_id===input.trip.id&&(x.scope.type!=='party'||x.scope.party===input.trip.party)&&(day===null||x.scope.type!=='day'||x.scope.day===day)&&(x.scope.type!=='place'||x.scope.place_id===input.scope.place_id));
  const relevantMemory={...input.memory,items:input.memory.items.filter(x=>matchesScope(x))};
  if(relevantMemory.summary_state?.decisions)relevantMemory.summary_state={...relevantMemory.summary_state,decisions:relevantMemory.summary_state.decisions.filter(d=>input.trip.accepted_proposals?.includes(d.proposal_id))};
  const previousAnswer=deterministicPlan||input.planning_action?null:contextualAnswer();
  const previousGuide=previousAnswer?.blocks?.some(block=>block.type==='guide_source'||block.type==='guide_followup_source')?previousAnswer:null;
  async function readBasis(id,issued){
    const p=issued||session?.get('proposal',id)||input.preview_basis;
    if(p?.id!==id||p.operation==='local'||p.conversation_id!==input.conversation_id)throw Error('找不到这段对话的原预览，请按最新行程重新规划');
    // Verify the originating proposal without committing its state or increasing the trip version.
    const basis=await readPlanningBasis(p,{...input,memory:relevantMemory},env,run,{detail,providerFetch});
    if(issued||basis!==p)session?.set('proposal',id,basis);
    return basis;
  }
  async function currentLocalDrafts({rebase=false}={}){
    const id=state.pending?.proposal_id;
    const p=session?.get('proposal',id)||input.preview_basis;
    if(!id||p?.id!==id)throw Error('找不到这张待接受卡片，请从历史打开原卡重新核算');
    return readLocalProposalDrafts(p,{...input,memory:relevantMemory},env,{rebase});
  }
  if(input.refresh_proposal&&!delegated){
    if(state.pending?.proposal_id===input.refresh_proposal&&state.pending.operation==='local_group'&&
      ['preview','stale'].includes(state.pending.status)&&!state.draft){
      try{
        const previous=await currentLocalDrafts({rebase:state.pending.status==='stale'});
        for(const draft of previous)await confirmVisitRemovals(input.trip,draft,input,run);
        return complete(await previewDiscussedDays(previous.map(d=>d.day),{...input,memory:relevantMemory},state,env,run,{detail,providerFetch},previous));
      }catch(error){run.signal.throwIfAborted();return complete(reply('无法重新核算这张卡。'+error.message));}
    }
    if(state.pending?.proposal_id!==input.refresh_proposal||!['preview','stale'].includes(state.pending.status)||!state.draft)
      return complete(reply('这份预览已被更新或取消，请查看当前草案。'));
    let draft,basis;
    try{
      basis=state.draft.basis_id?await readBasis(state.draft.basis_id):null;
      draft=rebaseLocalDraft(state.draft,basis?.next||input.trip);
      await confirmVisitRemovals(basis?.next||input.trip,draft,input,run);
    }catch(error){return complete(reply(error.message));}
    const previous=state.draft;state.draft=draft;
    state.pending={status:'conflict',operation:'local',base_version:input.trip.version,memory_revision:input.memory.revision};
    return complete(await planTripChange({...input,memory:relevantMemory},{operation:'local',day:draft.day,local_draft:draft,
      previous_draft:previous,patch:{changes:[]},basis},env,run,{detail,providerFetch}));
  }
  const planContext={previous_guide_available:!!previousGuide,preference_priority:'当前原话优先，其次本次行程要求，再考虑长期偏好。涉及同一事项时优先应用更具体的范围。手写偏好和对话偏好都有效。',question:input.question,trip:contextTrip(input.trip,input.current_timetable),active_day:input.day,selected: selectionHint?compactPlace(selectionHint):null,recent_places:input.recent_places||[],memory:relevantMemory,previous_task:input.previous||null};
  planContext.conversation=state;
  planContext.clock={as_of_date:asOf,time_zone:'Asia/Shanghai',relative_date_rule:'今天、明天按 as_of_date 解释；行程日日期单独读取，不能把行程日期当成今天。'};
  planContext.location_status=input.location_status||{available:false};
  const actionPlan=input.planning_action?{intent:'optimize',operation:input.planning_action,day:input.day,anchor:null}:null;
  const priorConstraints=input.planning_action==='multi_day'&&(relevantMemory.items.some(m=>m.active)||
    relevantMemory.history.some(m=>m.role==='user'&&m.content!==input.question));
  if(modelLed){
    planContext.dialogue_policy='jchen';
    planContext.saved_preferences=relevantMemory.items.filter(p=>p.active!==false);
    planContext.selected_focus=input.scope;
    planContext.entities=state.entities;
    planContext.history=relevantMemory.history;
    planContext.candidate_order=state.candidate_order;
    planContext.candidate_names=state.candidate_names;
    planContext.pending=state.pending;
    planContext.draft=state.draft;
    planContext.last_place_id=state.last_place_id;
    run.conversationCapacity();
  }
  Object.assign(services, { session, delegated, state, complete, detail, providerFetch, fieldTool, asOf, requested, deterministicPlan, selectedId, selectedName, selected, matchesScope, relevantMemory, previousGuide, readBasis, currentLocalDrafts, planContext, actionPlan, priorConstraints, setCurrentPreview, previousInScope, contextualAnswer });
  return { next: modelLed?'conversation':'intent' };
}

async function interpretTravelGoal(_, services) {
  const { input, run, delegated, state, complete, deterministicPlan, relevantMemory, planContext, actionPlan } = services;
  const confirmsPreview=!delegated&&!actionPlan&&input.conversation_protocol===1&&state.pending?.status==='preview'&&asksToAcceptPreview(input.question);
  const outcome=!delegated&&!actionPlan&&!deterministicPlan&&!confirmsPreview&&input.conversation_protocol===1?
    await interpretTravelTurn({...input,memory:relevantMemory},planContext,run):null;
  services.confirmsPreview = confirmsPreview;
  if (outcome?.clarify_departure) return complete(reply('上条建议里有几个出发时间。你想按几点出发？'));
  if (outcome) planContext.outcome = outcome;
  if (outcome?.kind === 'change' && !outcome.departure && !state.draft && state.pending?.status !== 'preview') {
    const allocation = explicitDayAllocation(input.question, input.trip);
    if (allocation) return { next:'allocate_days', outcome, allocation };
  }
  return { next:outcome?.kind === 'paced_day' ? 'pace_day' : 'choose_action', outcome };
}

async function allocateTravelDays({outcome, allocation}, services) {
  const { input, env, run, complete, detail, providerFetch, relevantMemory } = services;
  const plan={intent:'optimize',operation:'multi_day',day:outcome.day,planning_days:allocation.map(row=>row.day),
    requested_days:allocation,preserve_durations:true,suggest_stays:false};
  run.setRoute('planner:explicit_days');
  const result=await planTripChange({...input,memory:relevantMemory},plan,env,run,{detail,providerFetch});
  return complete({...result,task:plan});
}

async function paceTravelDay({outcome}, services) {
  const { input, env, options, run, state, complete, detail, providerFetch, matchesScope, relevantMemory } = services;
  run.conversationCapacity();
  const scoped={...input,memory:{...relevantMemory,items:relevantMemory.items.filter(x=>matchesScope(x,outcome.day))}};
  return complete(await planPacedDay(scoped,outcome,env,{...options,run,signal:run.signal,report:run.report,state,detail,providerFetch}));
}

async function chooseTravelAction({outcome}, services) {
  const { input, env, options, run, delegated, state, deterministicPlan, relevantMemory, previousGuide, planContext, actionPlan, priorConstraints, confirmsPreview } = services;
  if(outcome?.kind==='change'&&outcome.duration_quote&&input.trip.days.length===1&&!state.draft){
    run.conversationCapacity();
    const scoped={...input,memory:relevantMemory};
    const guide=await researchDayDurations(scoped,outcome.day,outcome.duration_quote,env,{...options,run,signal:run.signal,report:run.report}).catch(error=>{
      run.signal.throwIfAborted();run.trace.push({stage:'visit_duration_unavailable',reason:error.code||error.name});return null;
    });
    if(guide?.updates.length){
      planContext.visit_estimates=guide.updates;
      planContext.duration_sources=guide.sources;
    }
  }
  const readPlan=outcome?.kind==='guide'?expertPlan(outcome):
    outcome?.kind==='previous'&&previousGuide?{intent:'place',day:input.day,use_previous_guide:true}:null;
  const directTool=(name,args)=>({message:{role:'assistant',tool_calls:[{id:name,type:'function',function:{name,arguments:JSON.stringify(args)}}]}});
  // 多地点营业时间：逐个直读高德详情一次答完（计划流程入口；模型对话入口在 runTravelConversation）。
  if(!delegated&&!services.selected&&/营业时间|开放时间|几点(?:开门|关门|营业)/.test(input.question)){
    const fast=await multiVenueOpeningAnswer(input,env,options,run,services.detail).catch(error=>{run.signal.throwIfAborted();return null;});
    if(fast)return services.complete(fast);
  }
  const confirmedPlan=confirmsPreview?directTool('accept_preview',{proposal_id:state.pending.proposal_id}):null;
  const departurePlan=outcome?.departure?.only?directTool('preview_changes',{day:state.draft?.day??outcome.departure.days[0],changes:[],deliver:true}):null;
  let rawPlan=priorConstraints?{...await run.model('coordinator',planContext),...actionPlan,planning_days:input.trip.days.map(d=>d.day)}:
    delegated?.plan||actionPlan||confirmedPlan||deterministicPlan||readPlan||departurePlan||await run.model('coordinator',planContext,{tools:conversationTools,requireTool:input.conversation_protocol===1});
  // JSON shortcuts and compatible model replies share the same repair path as
  // tool calls, rather than publishing an unrelated multi-day validation error.
  if(!delegated&&rawPlan?.operation==='multi_day'&&input.trip.days.length<2)
    rawPlan=directTool('plan_itinerary',{operation:'multi_day',day:input.day,conditions:rawPlan});
  services.readPlan = readPlan;
  return { next: !delegated && rawPlan?.message?.tool_calls?.length ? 'conversation' : 'normalize', decision:rawPlan };
}

// 多地点营业时间（"核实 A、B 和 C 的营业时间"）：逐个直读高德详情一次答完。
// 返回完整 answer 或 null（不匹配/没取到就照常走研究）。
async function multiVenueOpeningAnswer(input,env,options,run,detail){
  const head=(input.question.split(/的?(?:营业时间|开放时间)/)[0]||'').replace(/^(?:帮我|请|麻烦|劳驾)?(?:核实|查|看看|确认)/,'');
  const clean=n=>n.replace(/这?(?:两|三|四|五)?处(?:的)?(?:今天|当日)?$/,'').replace(/今天|当日|分别是多少|分别是多少$/,'').trim();
  const names=[...new Set(head.split(/[、，,和及与]/).map(clean).filter(s=>s.length>=2&&s.length<=40))];
  if(!(names.length>1&&names.length<=4))return null;
  const rows=[];
  for(const name of names){
    try{
      const found=await resolve_places({city:input.trip.city,text:name},env,options.providerFetch);
      const bare=name.replace(/[（(].*$/,'');
      const exact=(found.candidates||[]).find(p=>[p.name,name].some(n=>n.replace(/[（(].*$/,'').normalize('NFKC')===bare.normalize('NFKC')));
      const place=exact?await detail(exact.provider_id):null;
      const rawHours=place?.opening_today||place?.opening_week;
      const segments=/全天|24小时/.test(String(rawHours||''))?['全天开放']:
        rawHours?[...new Set(String(rawHours).match(/\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/g)||[])]:[];
      rows.push({name,segments,phone:place?.phone,provider_id:place?.provider_id});
    }catch{run.signal.throwIfAborted();rows.push({name,segments:[]});}
  }
  if(!rows.some(r=>r.segments.length))return null;
  const lines=rows.map(r=>'- **'+r.name+'**：'+(r.segments.length?r.segments.join('、')+(r.phone?'；电话 '+r.phone:'')+'。':'本轮资料未收录，建议直接联系门店确认。'));
  const text=lines.join('\n')+'\n\n以上为高德平台信息（非门店当天公告），出发前如有临时调整以门店当天公示为准。';
  const sources=rows.filter(r=>r.provider_id).map(r=>({id:'amap-'+r.provider_id,label:r.name+' · 高德地图',url:amapPlaceUrl(r.provider_id)}));
  run.setRoute('fast:place_fields');
  return reply(text,{sources});
}

function nextDayPreview(days,trip){
  const day=days.find(d=>trip.days.some(row=>row.day===d)&&!trip.activities.some(a=>a.day===d));
  return day?'接下来可说「第 '+day+' 天生成预览」，接着核算那天的草案。':'';
}

function savedReturnEdit(question,trip,day,preview=[]){
  const match=question.trim().match(/^(?:请(?:帮我)?)?(.+?)(?:去)?(?:看完|逛完|玩完|游览完|参观完|结束)(?:之后|以后|后)\s*(?:就|再|直接)?(?:返回|回到|回)\s*([^?？！，,。；;]+)[。！!]?$/u);
  if(!match)return null;
  const localName=name=>canonicalPlaceName(name).replace(/[()]/g,'');
  const official=trip.activities.filter(a=>a.day===day);
  const rows=preview.length?preview:official.map(a=>({...a,name:trip.place_refs[a.place].name}));
  const anchors=rows.filter(a=>localName(a.name)===localName(match[1]));
  const destinations=new Set(official.map(a=>trip.place_refs[a.place])
    .filter(ref=>ref.providerId&&localName(ref.name)===localName(match[2])).map(ref=>ref.providerId));
  if(anchors.length!==1||destinations.size!==1)return null;
  const [anchor]=anchors,[destination]=destinations;
  const index=rows.indexOf(anchor),following=rows[index+1];
  if(following&&localName(following.name)===localName(match[2]))return null;
  const endOfGroup=official.findLast(a=>a.parent_activity_id===anchor.id&&!a.within_parent);
  let key='return-'+destination;
  for(let suffix=2;rows.some(a=>a.id==='local-'+key)||trip.activities.some(a=>a.id==='local-'+key);suffix++)key='return-'+destination+'-'+suffix;
  return {action:'add',key,new_place_id:destination,after_activity_id:endOfGroup?.id||anchor.id,minutes:15,estimated:true};
}

export async function previewDiscussedDays(days,input,state,env,run,{detail,providerFetch},previous=[],{allowDaily=false}={}){
  const unavailable=reason=>reply('尚未生成第 '+days.join('、')+' 天的'+(days.length>1?'联合':'')+'预览。'+reason);
  if(!days.length)return reply('没有可重新核算的日期，请从草案指定日期。');
  const invalid=days.find(day=>!input.trip.days.some(d=>d.day===day));
  if(invalid)return unavailable('第 '+invalid+' 天不在当前旅行内。');
  const drafts=[],problems=[];
  for(const day of days){
    const current=previous.find(d=>d.day===day);
    if(current){drafts.push(current);continue;}
    const label='第 '+day+' 天';
    const plan=state.discussion_days?.find(row=>row.plan.day===day)?.plan;
    if(!plan?.schedule?.some(r=>r.place_id))problems.push(label+'还缺可核对的草案站点。');
    else if(plan.unmapped?.length)problems.push(label+'仍有地点待核实，包括'+plan.unmapped.join('、')+'。');
    else if(plan.schedule.some(r=>r.options?.length))problems.push(label+'有备选地点，请先选定。');
    else if(input.trip.activities.some(a=>a.day===day))problems.push(label+'已经有正式行程，请指定要修改的站点。');
    else{
      const edit=inheritDiscussionSchedule(plan,{day,changes:[]},input.trip);
      if(edit.changes.length)drafts.push(mergeLocalDraft(null,edit,input.trip));
      else problems.push(label+'的草案还不能排程。');
    }
  }
  async function calculate(items){
    const [first]=items;
    const task=items.length===1?{operation:'local',day:first.day,local_draft:first,patch:first}:
      {operation:'local_group',day:first.day,local_drafts:items};
    const result=await planTripChange(input,task,env,run,{detail,providerFetch});
    const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
    if(!proposal)return result;
    if(missingPreviewMeals(proposal).length)return unavailable('请先补充跨过用餐时段的餐段，可以保留餐馆待定。');
    const ids=[...new Set(proposal.after.filter(r=>!r.hotel_boundary&&!r.pending_place).map(r=>proposal.next.place_refs[r.place]?.providerId).filter(Boolean))];
    state.preview_pins=(await Promise.all(ids.slice(0,24).map(async id=>{
      try{return draftPin(await detail(id));}catch{run.signal.throwIfAborted();return null;}
    }))).filter(Boolean);
    state.draft=items.length===1?first:null;
    return result;
  }
  const hasProposal=result=>result.blocks.some(b=>b.type==='proposal');
  const allowFallback=allowDaily&&days.length>1&&drafts.length>0;
  let result;
  try{
    result=problems.length?unavailable(problems.join('')):await calculate(drafts);
  }catch(error){
    run.signal.throwIfAborted();
    if(!allowFallback)throw error;
    result=unavailable(error.message);
  }
  if(hasProposal(result)||!allowFallback)return result;
  const first=drafts[0];
  try{
    const daily=await calculate([first]);
    if(hasProposal(daily)){
      const next=nextDayPreview([...drafts.slice(1).map(d=>d.day),...days.filter(d=>!drafts.some(item=>item.day===d))],input.trip);
      return {...daily,answer:result.answer+'\n\n已先核算第 '+first.day+' 天。'+daily.answer+(next?'\n\n接受这张卡后，'+next:'')};
    }
    result.answer+='\n\n第 '+first.day+' 天单独核算也未完成。'+daily.answer;
  }catch(error){
    run.signal.throwIfAborted();
    result.answer+='\n\n本轮暂时无法继续核算。';
  }
  result.answer+='\n\n'+nextDayPreview(drafts.map(d=>d.day),input.trip);
  return result;
}

async function runTravelConversation({decision:rawPlan, outcome}, services) {
  const { input, env, options, run, state, complete, detail, providerFetch, fieldTool, relevantMemory, readBasis, currentLocalDrafts, planContext, setCurrentPreview } = services;
  const modelLed=planContext.dialogue_policy==='jchen';
  run.setRoute(modelLed?'conversation:jchen':'conversation');
  const scoped={...input,memory:relevantMemory};
  // 多地点营业时间：逐个直读高德详情一次答完，不再逐个进研究绕大弯。
  if(modelLed&&!rawPlan&&!services.selected&&/营业时间|开放时间|几点(?:开门|关门|营业)/.test(input.question)){
    const fast=await multiVenueOpeningAnswer(input,env,options,run,detail).catch(error=>{run.signal.throwIfAborted();return null;});
    if(fast)return complete(fast);
  }
  const draftSite=modelLed&&requestsDiscussionDraft(input.question)?discussionAnchor('',input.question):null;
  let venueLookup;
  const lookup=async(name,anchor)=>{
    if(!anchor&&draftSite&&canonicalPlaceName(name)!==canonicalPlaceName(draftSite)){
      venueLookup??=resolveNamed(draftSite,input,env,run,providerFetch);
      anchor=(await venueLookup).place;
    }
    if(!anchor)return resolveNamed(name,input,env,run,providerFetch);
    const found=await run.tool('resolve_draft_place',{name,site:anchor.name},()=>resolve_places({city:input.trip.city,text:anchor.name+' '+name},env,providerFetch));
    const candidates=(found.candidates||[]).filter(p=>containmentEvidence(p,anchor));
    return {candidates};
  };
  const showOnMap=/(?:草案|方案|刚才|前面|上面).{0,35}(?:地图|标出来)|(?:地图|标出来).{0,20}(?:草案|方案)/u.test(input.question)&&
    !isDraftPreviewRequest(input.question);
  const references=input.discussion_references||[input.discussion_reference].filter(Boolean);
  const prior=references[0];
  if(modelLed&&prior&&(showOnMap||isDraftPreviewRequest(input.question))){
    const visited=new Set();
    for(const section of references.flatMap(text=>discussionSections(text,input.trip.days))){
      if(visited.has(section.day))continue;
      visited.add(section.day);
      if(state.discussion_days?.some(row=>row.plan.day===section.day&&row.plan.schedule&&!row.legacy))continue;
      const recovered=await locateDiscussionRows(section.text,{day:section.day,visits:[],meals:[]},
        {lookup,readPlace:detail,signal:run.signal,places:[]});
      if(recovered.plan.schedule?.some(r=>r.place_id))recordDiscussionPlan(state,recovered.plan,recovered.places);
    }
    const current=state.discussion_days?.find(row=>row.plan.day===input.day);
    if(current){state.discussion_plan=current.plan;state.draft_pins=current.pins;}
  }
  if(modelLed&&prior&&(showOnMap||isDraftPreviewRequest(input.question))&&!state.discussion_plan?.schedule&&
    !discussionSections(prior,input.trip.days).length&&
    discussionRows(prior).some(row=>row.name)){
    const title=discussionAnchor(prior,input.question);
    const anchored=title?await lookup(title).catch(()=>null):null;
    run.signal.throwIfAborted();
    const seed=state.discussion_plan||{day:input.day,visits:anchored?.place?[{place_id:anchored.place.provider_id,name:anchored.place.name,minutes:60}]:[],meals:[]};
    const recovered=await locateDiscussionRows(prior,seed,{lookup,readPlace:detail,signal:run.signal,places:[anchored?.place].filter(Boolean)});
    if(recovered.plan.visits.length){
      const ids=new Set(recovered.plan.visits.map(v=>v.place_id));
      for(const id of recovered.plan.schedule?.flatMap(r=>(r.options||[]).map(p=>p.place_id))||[])ids.add(id);
      recordDiscussionPlan(state,recovered.plan,recovered.places.filter(p=>ids.has(p.provider_id)));
      state.entities=[...new Map([...state.entities,...state.draft_pins].map(({provider_id,name})=>[provider_id,{provider_id,name}])).values()].slice(-30);
    }
  }
  const mention=referencedDiscussionDays(input.question,input.trip.days);
  const mapDay=state.discussion_days?.find(row=>row.plan.day===(mention.length===1?mention[0]:input.day));
  if(modelLed&&showOnMap&&mapDay?.pins.length){
    const places=mapDay.pins;
    const missing=mapDay.plan.unmapped||[];
    return complete(reply('已在地图标出这份草案中核实的地点。'+(missing.length?'位置待核实：'+missing.join('、')+'。':''),
      {blocks:[{type:'places',places}]}));
  }
  const revisionDay=mention.length===1?mention[0]:input.day;
  const parkEdit=modelLed&&!rawPlan&&!state.draft&&state.pending?.status!=='preview'&&
    draftParkAdditions(input.question,mapDay?.plan,input.trip,revisionDay);
  if(parkEdit){
    if(!parkEdit.changes.length)return complete(reply('草案中的设施已在第 '+parkEdit.day+' 天的园区时段内，可以在地图和行程列表查看。'));
    rawPlan={message:{role:'assistant',tool_calls:[{id:'park-schedule',type:'function',
      function:{name:'preview_changes',arguments:JSON.stringify({...parkEdit,deliver:true})}}]}};
  }
  const dates=modelLed&&!rawPlan&&discussionPreviewDays(input.question,input.trip.days,input.day);
  if(dates&&input.scope.type==='trip'){
    // Do not rebuild an already pending date from an older discussion table.
    const pendingDays=state.pending?.days||(state.draft?[state.draft.day]:[]);
    const pending=state.pending;
    const activeLocal=pendingDays.length&&['local','local_group'].includes(pending?.operation);
    const covered=pending?.status==='preview'?dates.filter(day=>pendingDays.includes(day)):[];
    const keepCard=remaining=>{
      const next=nextDayPreview(remaining,input.trip);
      return '第 '+pendingDays.join('、')+' 天的预览仍保留。'+(next?'处理这张卡后，'+next:'');
    };
    if(activeLocal&&(pending.status==='stale'&&state.draft||pending.status==='preview'&&!covered.length)){
      return complete(reply('请先确认当前预览，或在卡片上重新核算。'+keepCard(dates.filter(d=>!pendingDays.includes(d)))));
    }
    if(covered.length){
      const remaining=dates.filter(day=>!covered.includes(day));
      if(!remaining.length)return complete(reply('第 '+covered.join('、')+' 天已有待接受的预览。可以继续修改，或在对应卡片上接受。'));
      try{
        const previous=await currentLocalDrafts();
        const union=[...new Set([...dates,...previous.map(d=>d.day)])].sort((a,b)=>a-b);
        const result=await previewDiscussedDays(union,scoped,state,env,run,{detail,providerFetch},previous);
        if(!result.blocks.some(b=>b.type==='proposal'))result.answer+='\n\n'+keepCard(remaining);
        return complete(result);
      }catch(error){run.signal.throwIfAborted();return complete(reply('暂时无法把第 '+remaining.join('、')+' 天加入当前预览。'+error.message+'\n\n'+keepCard(remaining)));}
    }
    return complete(await previewDiscussedDays(dates,scoped,state,env,run,{detail,providerFetch},[],{allowDaily:true}));
  }
  const seedPreview=modelLed&&!rawPlan&&!state.draft&&(!state.pending||['cancelled','accepted'].includes(state.pending.status))&&!input.trip.activities.some(a=>a.day===input.day)
    ?requestedDiscussionPreview(input.question,state.discussion_plan):null;
  if(seedPreview){
    rawPlan={message:{role:'assistant',tool_calls:[{id:'discussion-preview',type:'function',
      function:{name:'preview_changes',arguments:JSON.stringify({day:input.day,changes:seedPreview,deliver:true})}}]}};
  }
  let groundedLocalEdit=false;
  if(modelLed&&!rawPlan&&(!state.pending||['accepted','cancelled','preview'].includes(state.pending.status))){
    const currentPreview=state.pending?.status==='preview'?state.preview_stops?.filter(a=>a.day===revisionDay):[];
    const returning=savedReturnEdit(input.question,input.trip,revisionDay,currentPreview);
    const choices=returning?[returning]:!state.draft&&pendingMealSelections(input.question,input.trip,revisionDay,state.entities);
    if(choices){
      groundedLocalEdit=true;
      rawPlan={message:{role:'assistant',tool_calls:[{id:'confirmed-local-edit',type:'function',
        function:{name:'preview_changes',arguments:JSON.stringify({day:revisionDay,changes:choices,deliver:true})}}]}};
    }
  }
  if(draftSite&&!rawPlan&&!state.discussion_plan&&!state.pending){
    const named=await draftNamedVenueDay(scoped,{lookup,readPlace:detail,signal:run.signal}).catch(()=>{
      run.signal.throwIfAborted();return null;
    });
    if(named){
      if(named.plan){
        recordDiscussionPlan(state,named.plan,named.places);
      }
      run.setRoute('discussion:named_venue');
      const sources=named.places.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}));
      return complete(reply(named.answer,{discussion_draft:true,suggestions:named.plan?['生成预览']:[],sources,
        blocks:[{type:'itinerary_draft',day:input.day},...(named.places.length?[{type:'places',places:named.places}]:[])]}));
    }
  }
  if(modelLed&&!rawPlan&&!state.discussion_plan&&!state.pending&&requestsDiscussionDraft(input.question)){
    rawPlan={message:{role:'assistant',tool_calls:[{id:'discussion-draft',type:'function',
      function:{name:'create_itinerary_draft',arguments:JSON.stringify({day:input.day,question:input.question})}}]}};
  }
  if(modelLed&&!rawPlan)rawPlan=await run.model('jchen_conversation',planContext,{tools:conversationTools});
  const result=await runConversation({first:rawPlan,input:scoped,context:planContext,state,run,fieldTool,
    checkpoint:value=>{setCurrentPreview?.(null);options.emit?.({type:'draft',state:value});},
    lookup,readPlace:detail,discussionPreview:!!seedPreview,groundedLocalEdit,
    readBasis,preview:(draft,patch,previous,basis)=>planTripChange(scoped,{operation:'local',day:draft.day,local_draft:draft,patch,previous_draft:previous,basis},env,run,{detail,providerFetch}),
    workflow:(plan,args)=>{
      const named=args.place&&(state.entities.find(p=>p.provider_id===args.place)||Object.values(input.trip.place_refs).find(p=>p.providerId===args.place));
      const turn={...input,question:args.question?.trim()||input.question,planning_action:undefined,selected_destination:args.destination||input.selected_destination,
        scope:args.place?{type:'place',place_id:args.place,name:named?.name||input.scope.name}:input.scope};
      const canPublish=!modelLed&&args.deliver&&(outcome?.kind!=='change'||plan.intent==='optimize');
      return executeTravelQuestion(turn,env,{...options,workflow:{plan,state,detail,providerFetch,origin:args.origin,travelerRequest:input.question,draftEvidenceOnly:args.draftEvidenceOnly,liveLookup:args.liveLookup}},canPublish?run:{...run,publish(){}});
    }});
  return complete(result,true);
}

async function normalizeTravelPlan({decision:rawPlan}, services) {
  const { env, options, run, complete, detail, deterministicPlan, selectedName, matchesScope, relevantMemory, previousGuide, planContext, actionPlan, readPlan, previousInScope } = services;
  let { input, selected } = services;
  run.setRoute(actionPlan?'planner:shortcut':deterministicPlan?'standard:selected_place':'coordinator');
  if(deterministicPlan?.topics.includes('contact')&&selected){
    const answer=fieldReply(input.question,selected);
    if(answer){run.setRoute('fast:place_field');return complete(reply(answer,{sources:[{id:'amap-place',label:selected.name+' · 高德地图',url:amapPlaceUrl(selected.provider_id),checked_at:selected.source?.fetched_at}],task:deterministicPlan}));}
  }
  if(deterministicPlan?.topics.includes('opening')&&selected){
    // 营业时间直答：高德详情已有 opening_today/opening_week，重复时段去重后直接回答（零模型调用）。
    const raw=selected.opening_today||selected.opening_week;
    const segments=raw?[...new Set(String(raw).match(/\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/g)||[])]:[];
    if(segments.length){
      const hours=segments.join('、');
      const text=`**${selected.name}** 在高德地图标注的营业时间为 **${hours}**（${selected.opening_today?'今天':'常规'}·平台信息，非门店当天公告）${selected.phone?`；电话 ${selected.phone}`:''}。出发前如有临时调整，以门店当天公告为准。[amap-place]`;
      run.setRoute('fast:place_field');return complete(reply(text,{sources:[{id:'amap-place',label:selected.name+' · 高德地图',url:amapPlaceUrl(selected.provider_id),checked_at:selected.source?.fetched_at}],task:deterministicPlan}));
    }
  }
  const hasCalendar=input.trip.days.length>1&&input.trip.activities.length>0;
  let schedulingDecision;
  async function readSchedulingDecision(){
    if(schedulingDecision)return schedulingDecision;
    const choice=await run.model('trip_planning_request',{question:input.question,history:relevantMemory.history.slice(-5),constraints:relevantMemory.items,
      day:input.day,scope:input.scope,dates:input.trip.days.map(({day,date,start,end,rest_day})=>({day,date,start,end,rest_day})),
      activities:input.trip.activities.map(a=>({id:a.id,name:input.trip.place_refs[a.place].name,day:a.day,duration:a.duration,
        locked:a.locked||a.day_pinned,manual:a.duration_source==='manual'}))});
    schedulingDecision={schedule:choice?.deliverable==='schedule'};
    if(schedulingDecision.schedule)schedulingDecision.plan=parseCoordinatorPlan({...choice,intent:'optimize',operation:'multi_day',day:input.day},input.day,input.trip);
    return schedulingDecision;
  }
  let parsedPlan=parseCoordinatorPlan(rawPlan,input.day,input.trip);
  if(!parsedPlan.success&&!actionPlan&&!deterministicPlan&&hasCalendar){
    run.trace.push({stage:'coordinator_validation',fields:parsedPlan.error.issues.map(issue=>({field:issue.path.join('.'),reason:issue.code}))});
    try{const choice=await readSchedulingDecision();if(choice.plan?.success)parsedPlan=choice.plan;}
    catch{run.signal.throwIfAborted();}
  }
  if(!parsedPlan.success&&!deterministicPlan){
    const errors=parsedPlan.error.issues.map(issue=>({field:issue.path.join('.'),reason:issue.code,allowed:issue.options}));
    run.trace.push({stage:'coordinator_validation',fields:errors});
    try {
      const revised=await run.model('coordinator',{...planContext,invalid_plan:rawPlan,validation_errors:errors,instruction:'修正上一次结构中的无效字段，按原话重新给出完整查询安排。'});
      parsedPlan=parseCoordinatorPlan(revised,input.day,input.trip);
    } catch { run.signal.throwIfAborted(); }
  }
  if(!parsedPlan.success && !deterministicPlan){
    try{
      const brief=visitorBrief.safeParse(await run.model('visitor_intent',{question:input.question,place:selectedName,
        city:input.trip.city,history:relevantMemory.history.slice(-5)}));
      if(brief.success){
        parsedPlan=parseCoordinatorPlan({intent:'place',visitor:brief.data},input.day);
        run.trace.push({stage:'visitor_plan_recovery',kind:brief.data.kind});
      }
    }catch{run.signal.throwIfAborted();}
  }
  // A visitor brief can also describe compromises between people. Ask about
  // the requested deliverable before turning that advice into an editable plan.
  if(!actionPlan&&hasCalendar&&parsedPlan.data?.visitor?.kind==='coordinate'&&parsedPlan.data.intent!=='optimize'){
    try{const choice=await readSchedulingDecision();if(choice.plan?.success)parsedPlan=choice.plan;}
    catch{run.signal.throwIfAborted();}
  }
  if(!parsedPlan.success){const error=Error('助手这次未能生成有效的查询安排，请重试；行程没有改变。');error.code='COORDINATOR_SCHEMA';error.diagnostics={stage:'coordinator',reason:'TASK_SCHEMA',fields:[...new Set(parsedPlan.error.issues.map(issue=>(issue.path.join('.')||'$')+':'+issue.code))]};throw error;}
  const plan=parsedPlan.data;
  if(plan.intent==='discover'&&plan.budget==null&&plan.kinds?.length&&plan.kinds.every(k=>['restaurant','cafe','tea','food'].includes(k))){
    const saved=effectivePreferences(relevantMemory.items.filter(m=>m.active!==false)).findLast(m=>m.key==='dining_budget'&&m.amount_scope!=='group')?.value;
    const budget=input.trip.meal_budget_per_person??Number(saved);
    if(Number.isFinite(budget)&&budget>0)plan.budget=budget;
  }
  if(previousGuide && plan.use_previous_guide && plan.intent==='place' && !actionPlan && !plan.walk &&
    !plan.check_inventory && !plan.research_needs.length && !plan.visitor?.experts?.verify && !plan.visitor?.experts?.complement){
    const sources=previousGuide.sources||[];
    const visit=previousGuide.blocks.find(b=>b.visit&&['guide_source','guide_followup_source'].includes(b.type))?.visit||null;
    const trip=contextTrip(input.trip,input.current_timetable);
    trip.activities=trip.activities.map(a=>({...a,locked:!!a.locked,day_pinned:!!a.day_pinned}));
    try{
      const advice=await run.model('guide_followup',{question:input.question,prior:previousGuide.answer,
        sources:sources.map(({id,label})=>({id,label})),trip,saved_visit:visit,active_day:input.day,
        preferences:relevantMemory.items.filter(m=>m.active!==false&&matchesScope(m,plan.day)),history:input.memory.history.slice(-4)});
      if(advice.sufficient===true&&typeof advice.answer==='string'&&advice.answer.trim()){
        const used=Array.isArray(advice.refs)?sources.filter(source=>advice.refs.includes(source.id)):[];
        const originals=previousGuide.blocks.filter(b=>b.type==='supplier_advice'&&used.some(s=>s.record_id===b.record_id));
        run.setRoute('context:guide_followup');
        return complete(reply(advice.answer.trim(),{sources:used,blocks:[{type:'guide_followup_source',visit},...originals],task:plan,
          routing:{domain:'followup',strategy:'saved_guide',authors:['main']},writer_trace:{presentation:'guide_followup'}}));
      }
    }catch(error){run.signal.throwIfAborted();run.trace.push({stage:'guide_followup_failed',code:error.code||error.name});}
  }
  if (plan.intent === 'optimize' && ['multi_day','compare_stays'].includes(plan.operation)) return { next:'multi_day', plan };
  const travelerText=[input.question,...input.memory.history.filter(m=>m.role==='user').slice(-4).map(m=>m.content)];
  const stated=name=>typeof name==='string'&&name.trim().length>=2&&travelerText.some(text=>text.includes(name.trim()));
  if(!selectedName&&!plan.anchor&&plan.intent==='place'&&!['coordinate','packing','flexible_walk'].includes(plan.visitor?.kind)){
    const explicit=[...new Set([plan.visitor?.place,...plan.research_needs.map(n=>n.entity)].filter(stated))];
    if(explicit.length===1)plan.anchor=explicit[0];
    else try{
      const subject=await run.model('visitor_referent',{question:input.question,prior_user_messages:travelerText.slice(1),city:input.trip.city});
      if(stated(subject.name))plan.anchor=subject.name.trim();
    }catch{run.signal.throwIfAborted();}
  }
  // Some coordinators omit the brief. Resolve it against the original turn before
  // generic research can reinterpret a recommendation as a dated opening query.
  const conflictingGuide=plan.visitor?.kind==='guide' && (plan.walk||plan.minutes||(!selectedName&&!plan.anchor)||plan.research_needs.some(n=>n.topic==='ticket'));
  const bookingConflict=plan.visitor?.kind==='admission' && plan.check_inventory;
  const entranceConflict=plan.walk?.type==='short_tour' && stated(plan.origin) && Boolean(plan.destination);
  // The main dialogue already chose a discussion draft; do not reclassify it
  // into a city introduction or a single-site visitor brief.
  if(!options.workflow?.liveLookup && options.workflow?.plan?.intent!=='draft' && !deterministicPlan && !readPlan && (conflictingGuide||bookingConflict||entranceConflict||!plan.visitor && (plan.intent==='draft' ||
    plan.intent==='place' && (plan.answer_kind==='guide'||plan.research_needs.length||plan.topics.length) ||
    plan.intent==='discover' && selectedName && plan.kinds.every(kind=>kind==='visit')))){
    try{
      const interpreted=await run.model('visitor_intent',{question:input.question,place:selectedName||plan.anchor,
        city:input.trip.city,history:input.memory.history.slice(-5)});
      const checked=visitorBrief.safeParse(interpreted);
      if(checked.success){plan.visitor=checked.data;plan.walk=null;}
      if(interpreted?.kind==='walk'){
        const walk=walkingRequest.safeParse(interpreted.walk);
        if(walk.success){
          plan.walk=walk.data;plan.visitor=null;
          if(walk.data.type==='entrance' && stated(interpreted.origin||plan.origin)){
            plan.intent='navigate';plan.origin=stated(interpreted.origin)?interpreted.origin:plan.origin;
            plan.destination=plan.destination||selectedName||plan.anchor;
          }
        }
      }else if(interpreted?.kind==='other'&&(conflictingGuide||bookingConflict)){plan.visitor=null;}

    }catch{run.signal.throwIfAborted();}
  }
  if(!options.workflow?.liveLookup && !deterministicPlan && selectedName && ['place','discover'].includes(plan.intent) && !plan.requested_count && !(plan.visitor?.experts && ['guide','flexible_walk','order'].includes(plan.visitor.kind)) &&
     (!plan.kinds.length||plan.kinds.every(k=>k==='visit')) && !plan.response_focus){
    try {
      const choice=await run.model('visit_focus',{question:input.question,place:selectedName,history:input.memory.history.slice(-4)});
      if(choice?.focus==='visit_duration')plan.response_focus=choice.focus;
    }catch{run.signal.throwIfAborted();}
  }
  if(plan.response_focus==='visit_duration' && ['place','discover'].includes(plan.intent)){
    plan.intent='place';plan.answer_kind='brief';plan.topics=['duration'];
  }
  if(plan.intent==='discover'&&plan.scope==='city'&&!plan.visitor)plan.anchor=null;
  const suppliersEnabled=hasSupplierResearch(env,options)&&!plan.map_fallback;
  // A containing district is not the restaurant. Preserve an explicit dining
  // target even if the Coordinator mistook its surrounding attraction as anchor.
  const diningMention=input.question.match(/的([^的，。！？?]{2,40}?(?:餐厅|餐馆|火锅店|茶馆|咖啡店))(?=需要|要|能|可以|有什么|推荐|怎么|是否|\s|[，。！？?]|$)/);
  const namedDining=diningMention?.[1],cityName=input.trip.city.replace(/市$/,'');
  const diningPrefix=diningMention?input.question.slice(0,diningMention.index).split(/[，。！？?]/).at(-1).replace(/^(?:请问|想问|我想问|位于|在)/,'').trim():'';
  const container=diningPrefix.startsWith(cityName)?diningPrefix.slice(cityName.length).replace(/^市/,''):diningPrefix;
  const mistakenContainer=container&&plan.anchor&&canonicalPlaceName(plan.anchor)===canonicalPlaceName(container);
  if(namedDining&&(!plan.anchor||mistakenContainer)&&['place','clarify'].includes(plan.intent)&&/订位|订座|预订|预约|推荐菜|菜单|点菜/.test(input.question)){plan.intent='place';plan.anchor=namedDining+(container?'（'+container+'）':'');plan.clarification=null;}
  if(plan.intent==='optimize'&&['add','replace'].includes(plan.operation))plan.new_place=requestedPlaceName(input.question)||plan.new_place;
  const ordinal=input.question.match(/第([一二三四五六1-6])(?:个|家|间)/),booking=/预约|预订|订位|订座|排队/.test(input.question);
  let placeQuestion=input.question;
  if(plan.intent==='place'&&ordinal&&booking){const index='一二三四五六'.includes(ordinal[1])?'一二三四五六'.indexOf(ordinal[1]):Number(ordinal[1])-1;
    const blocks=previousInScope()?.blocks||[],venueList=blocks.find(b=>b.type==='venue_source')?.venues;
    const original=venueList?.[index];
    const ref=venueList?blocks.find(b=>b.type==='places')?.places.find(p=>p.supplier_name===original):input.recent_places?.[index];
    if(original&&!ref){plan.anchor=original;placeQuestion=input.question.replace(ordinal[0],original);}
    if(ref){const actual=await detail(ref.provider_id);if(actual){selected=actual;plan.intent='place';plan.anchor=actual.name;plan.operation='reorder';plan.clarification=null;placeQuestion=input.question.replace(ordinal[0],actual.name);}}
  }else if(plan.intent==='place'&&/^(是的|对|嗯|没错|是这家)[。！! ]*$/.test(input.question)&&plan.resolved_question)placeQuestion=plan.resolved_question;
  // A semantic edit cannot be dispatched as a read-only place question just because
  // the preceding turn discussed that place. Missing parameters are checked by Planner.
  // A route through the selected attraction can be answered before it is on a trip.
  // Only redirect a visit guide; explicit additions and changes keep the planner.
  if(plan.intent==='optimize'&&!['transport','transport_advice'].includes(plan.operation)&&selectedName&&isVisitGuideRequest(input.question)){
    plan.intent='place';
    plan.anchor=selectedName;
    plan.answer_kind='guide';
    plan.operation='reorder';
    plan.topics=[...new Set([...plan.topics,'itinerary'])];
  }
  // Preserve the coordinator's entity and individual research needs on a
  // compound ticket question. Intervene only when it would change a trip.
  if(plan.intent==='optimize'&&selectedName&&isTicketChoiceRequest(input.question)){
    plan.intent='place';
    plan.anchor=selectedName;
    plan.answer_kind='policy';
    plan.operation='reorder';
    plan.topics=[...new Set([...plan.topics,'ticket'])];
  }
  run.classify(plan.intent,{research:plan.intent==='draft'||suppliersEnabled&&['discover','place'].includes(plan.intent)});
  input={...input,memory:{...input.memory,items:input.memory.items.filter(x=>matchesScope(x,plan.day))}};
  if(['optimize','navigate'].includes(plan.intent))run.setRoute(plan.intent==='optimize'?'deep:itinerary':'standard:navigation');
  run.trace.push({stage:'resolved_task',intent:plan.intent,operation:plan.operation,scope:plan.scope,origin:plan.origin,destination:plan.destination,mode:plan.mode,
    anchor:plan.anchor,kinds:plan.kinds,requested_count:plan.requested_count,single_adult_admission:plan.single_adult_admission});
  Object.assign(services, {input, selected, suppliersEnabled, placeQuestion, stated});
  return {next:'resolve_visit', plan};
}

async function scheduleMultipleDays({plan}, services) {
  const { input, env, options, run, complete, detail, providerFetch, relevantMemory } = services;
  const scoped={...input,memory:relevantMemory};
  const result=plan.operation==='multi_day'?await planTripChange(scoped,plan,env,run,{detail,providerFetch,researchOptions:{...options,signal:run.signal,run,report:run.report}}):await overnightAdvice(scoped,plan.day,env,run,{detail,providerFetch});
  return complete({...result,task:plan});
}

async function resolveVisitPolicy({plan}, services) {
  const { input, env, options, run, session, complete, detail, providerFetch, asOf, requested, deterministicPlan, selectedId, selectedName, previousGuide, placeQuestion, suppliersEnabled, contextualAnswer } = services;
  const finish=result=>complete({...result,task:plan});
  const userWords=[...(input.memory.history||[]).filter(m=>m.role==='user').map(m=>m.content),input.question];
  const quotedParty=plan.admission_group;
  const confirmedSize=n=>n&&Number.isInteger(n.value)&&n.value>1&&n.value<=100&&groundedNumber(n,userWords)?n.value:null;
  let groupSize=confirmedSize(quotedParty);
  // A read-only traveller brief uses the current turn and its referents before a ticket,
  // map or itinerary workflow adds a date, a checkout step or a full-day layout.
  // A verified standard admission quote has an eligibility and unit-price contract.
  // Preserve that contract if a second planner tagged the same request as ticket coverage.
  const purchaseQuote=Boolean(plan.visitor) && plan.single_adult_admission && !plan.check_inventory &&
    (plan.visitor.kind==='admission' || groupSize && plan.answer_kind==='policy' && plan.research_needs.some(n=>n.topic==='ticket'));
  if(purchaseQuote){plan.visitor=null;plan.intent='place';}
  const guideWithSubtasks=['guide','flexible_walk','order'].includes(plan.visitor?.kind) &&
    (plan.visitor.experts?.complement||plan.visitor.experts?.verify);
  if(plan.visitor && !['optimize','navigate'].includes(plan.intent) && !plan.area_only &&
    (guideWithSubtasks||!plan.kinds.includes('hotel')&&!venueProvider(plan))){
    const name=plan.visitor.place||plan.anchor||selectedName||input.trip.city;
    const freshWeb=(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{
      run.usage.web_calls++;
      return (options.webFetch||fetch)(url,{...opts,signal:AbortSignal.any([opts.signal,run.signal])});
    });
    return finish(await answerVisitor({question:plan.visitor.kind==='guide'?options.workflow?.travelerRequest||input.question:input.question,visitor:plan.visitor,city:plan.city||input.trip.city,name,
      as_of_date:asOf,visit_date:requested.date||input.trip.days[(plan.day||input.day)-1]?.date,requested_count:plan.requested_count,history:input.memory.history,preferences:input.memory.items.filter(m=>m.active!==false),
      previous_guide:previousGuide?.answer,
      scheduled_visit:scheduledVisit(input.trip,name,plan.city||input.trip.city,plan.day,input.scope,input.current_timetable),
      trip_context:contextTrip(input.trip,input.current_timetable)},env,{...options,run,signal:run.signal,
      report:run.report,webFetch:freshWeb,detail:selectedId?()=>detail(selectedId):null}));
  }
  if(plan.intent==='calculate' && !groundedNumber(plan.spending?.total,userWords)){
    // A trip budget is not an operand supplied by the traveler. Distinguish paying
    // for an unpriced product from allocating known funds before asking for amounts.
    const previous=contextualAnswer();
    let purpose;
    try {
      purpose=await run.model('spending_purpose',{question:input.question,selected:selectedName,
        history:input.memory.history.slice(-5),previous_verified:previous?{answer:previous.answer,intent:previous.task?.intent}:null});
    }catch{run.signal.throwIfAborted();}
    if(purpose?.kind==='repeat_purchase' && previous?.task?.single_adult_admission && previous.sources?.length &&
        previous.task.admission_group && previous.answer.split(/\n+/).filter(Boolean).length<=2){
      run.setRoute('standard:verified_purchase_followup');
      return complete(reply(previous.answer,{sources:previous.sources,blocks:previous.blocks,task:previous.task}));
    }
    if((purpose?.kind==='admission' || purpose?.kind==='repeat_purchase' || !purpose?.kind && groupSize) && (selectedName||plan.anchor)){
      plan.intent='place';plan.anchor=selectedName||plan.anchor;plan.topics=['ticket'];
      groupSize=confirmedSize(purpose?.party)||groupSize;
      if(groupSize)plan.admission_group=purpose?.party&&confirmedSize(purpose.party)?purpose.party:quotedParty;
      plan.single_adult_admission=Boolean(groupSize);plan.spending=null;
      run.trace.push({stage:'spending_scope',operation:'price_product',grounded_group:groupSize});
    }
  }
  if(plan.intent==='calculate'){
    run.setRoute('standard:budget');
    let answer=spendingAnswer(plan.spending,userWords);
    if(!answer){
      try {
        const numbers=budgetNumbers(userWords);
        const roles=await run.model('budget_operands',{question:input.question,prior_user_messages:userWords.slice(-4,-1),numbers});
        const corrected=selectedBudgetNumbers(roles,numbers);
        answer=spendingAnswer(corrected,userWords);
        if(answer)plan.spending=corrected;
      } catch { run.signal.throwIfAborted(); }
    }
    return finish(reply(answer||plan.clarification||'还需要核对预算分摊的数额。请补充总额、已付或预留的费用，以及要按几人几天分摊。'));
  }
  if(plan.intent==='clarify')return finish(reply(plan.clarification||'你想从哪里出发？可以输入地点名称。'));
  const researchOptions={...options,run,signal:run.signal,report:run.report,providerFetch,
    webFetch:(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{run.usage.web_calls++;return (options.webFetch||fetch)(url,{...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])});})};
  const isTicket=plan.intent==='place'&&(plan.research_needs?.some(n=>n.topic==='ticket')||/门票|票价|成人票|入场费|标准票|购票/.test(placeQuestion)||plan.topics.some(t=>/ticket|门票|票价/.test(t)));
  if(isTicket&&!groupSize&&!plan.check_inventory&&!deterministicPlan){
    try{
      const party=await run.model('admission_party',{question:placeQuestion,prior_user_messages:userWords.slice(-4,-1)});
      if(party?.kind==='group')groupSize=confirmedSize(party);
    }catch{run.signal.throwIfAborted();}
  }
  if(groupSize&&isTicket&&!plan.check_inventory)plan.single_adult_admission=true;
  if(isTicket&&requested.ambiguous)return finish(reply('请给出要查询的一个有效游玩日期，以便核对该日对应的票种。'));
  const tripDate=(input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1])?.date;
  const accessRequest=boundAccessRequest(plan.access_window,[selectedName,...userWords]);
  const opening=Boolean(accessRequest)||plan.topics.includes('opening')||plan.research_needs?.some(n=>n.topic==='opening');
  const boundDate=quote=>{
    if(typeof quote!=='string'||!quote.trim()||!userWords.some(v=>v.includes(quote)))return null;
    const parsed=ticketQueryDate(quote,input.trip.days,asOf);
    return parsed.ambiguous?null:parsed.date;
  };
  let accessDate=accessRequest?boundDate(plan.access_window.date_quote):null;
  if(accessRequest&&requested.ambiguous&&!accessDate){
    try{
      const chosen=await run.model('access_date',{question:input.question,history:userWords.slice(0,-1)});
      if(typeof chosen.quote==='string'&&input.question.includes(chosen.quote))accessDate=boundDate(chosen.quote);
    }catch{run.signal.throwIfAborted();}
  }
  if(opening&&requested.ambiguous&&!accessDate)return finish(reply('你想核对哪一天的开放时段？给我一个参观日期，我可以把园门和设施的时间对上。'));
  const requestedDate=(isTicket||opening)?requested.date||accessDate:null;
  const liveDate=options.workflow?.liveLookup?.date;
  if(liveDate&&!validDate(liveDate))return finish(reply('请提供有效的游玩日期。'));
  const visitDate=requestedDate||liveDate||tripDate;
  const dateSource=requestedDate?'user':liveDate?'dialogue':'itinerary';
  const lodging=plan.kinds.includes('hotel');
  const stay=lodging?hotelStayPeriod(placeQuestion,input.trip.days,asOf):null;
  if(lodging&&!plan.area_only&&plan.answer_kind!=='recommendations'&&!plan.requested_count&&plan.budget==null&&!stay?.check_in_date&&!deterministicPlan){
    try {
      const scope=await run.model('lodging_scope',{question:input.question,history:userWords.slice(-4,-1)});
      plan.area_only=scope?.scope==='area';
    } catch { run.signal.throwIfAborted(); }
  }
  let partialLodging;
  if(lodging&&plan.area_only){
    try {
      const stayKey=cacheKey([input.trip.city,input.scope,tripDate]);
      const priorStay=session?.get('lodging_connection',stayKey);
      const result=await accommodationConnections({priorStay,question:input.question,history:userWords.slice(0,-1),city:input.trip.city,date:tripDate,tripDays:input.trip.days,activeDay:input.trip.days[input.day-1]?.date,run,
        area:plan.anchor||selectedName||null,onwardTransfer:plan.onward_transfer,
        itinerary:contextTrip(input.trip,input.current_timetable).activities.map(a=>({day:a.day,date:input.trip.days.find(d=>d.day===a.day)?.date,name:a.name,description:[a.title,a.note,a.notes].filter(v=>typeof v==='string').join(' ')})),
        search:text=>run.tool('resolve_places',{city:input.trip.city,text},()=>resolve_places({city:input.trip.city,text},env,providerFetch)),
        route:query=>run.tool('get_routes',query,()=>get_routes(query,env,providerFetch))});
      if(result?.stayContext)session?.set('lodging_connection',stayKey,result.stayContext);
      if(result?.needs_area && suppliersEnabled)partialLodging=result;
      else if(result){run.setRoute('standard:lodging_connections');return finish(reply(result.answer,{sources:result.sources}));}
    } catch(error){
      run.signal.throwIfAborted();run.trace.push({stage:'lodging_access',state:'unavailable',reason:error.code||error.name});
      if(plan.onward_transfer)partialLodging={answer:'还没核实前往你实际出发站的接驳，暂不能估算赶车用时。',sources:[]};
    }
  }
  const researchTask=extra=>({...(options.workflow?.liveLookup?{live_lookup:true,required_topics:options.workflow.liveLookup.topics}:{}),traveler_request:options.workflow?.travelerRequest||input.question,trip_context:contextTrip(input.trip,input.current_timetable),question:placeQuestion,access_request:accessRequest,city:plan.city||input.trip.city,party_size:input.trip.party,...(lodging?{stay}:{}),visit_date:lodging?stay?.check_in_date||null:visitDate,as_of_date:asOf,date_source:dateSource,intent:plan.intent,scope:plan.scope,requested_count:plan.requested_count,answer_kind:plan.answer_kind,topics:plan.topics,...(plan.intent==='place'&&plan.response_focus==='visit_duration'?{required_topics:['duration']}:{}),research_needs:plan.research_needs||[],single_adult_admission:plan.single_adult_admission,admission_count:groupSize,area_only:plan.area_only,check_inventory:plan.check_inventory,kinds:plan.kinds,keyword:plan.keyword,budget:plan.budget??null,exclude_terms:plan.exclude_terms,exclude_ids:plan.change_choices?input.exclude_ids:[],excluded_places:plan.change_choices?input.recent_places.filter(p=>input.exclude_ids.includes(p.provider_id)):[],history:input.memory.history,preferences:input.memory.items.filter(x=>x.active!==false).map(({key,value,text,scope,currency,amount_scope,includes})=>({key,value,text,scope,currency,amount_scope,includes})),...extra});
  Object.assign(services, {finish, researchTask, researchOptions, visitDate, isTicket, lodging, stay, partialLodging, accessRequest, tripDate, userWords, dateSource});
  return {next:'visit_services'};
}

async function runVisitServices({plan}, services) {
  const { input, env, options, run, delegated, detail, providerFetch, selectedId, selectedName, suppliersEnabled, finish, researchTask, researchOptions, partialLodging, accessRequest, userWords, previousInScope } = services;
  const specialist=venueProvider(plan);
  if(plan.intent==='discover'&&plan.kinds?.every(k=>k==='visit')&&suppliersEnabled&&plan.scope!=='along_route'){
    run.setRoute('research:recommendation_first');
    return finish(await answerEvidenceTask(researchTask({entity:plan.anchor?{name:plan.anchor,city:plan.city||input.trip.city}:null,
      traveler_request:delegated?.travelerRequest||input.question}),env,{...researchOptions,recommendationFirst:true,
      baseEvidence:{place:null,candidates:[],sources:[],errors:[]}}));
  }
  if(specialist && suppliersEnabled && options.routingStrategy!=='dual'){
    const name=plan.scope==='city'?null:plan.anchor||selectedName;
    const entity=name?{name,city:plan.city||input.trip.city,...(selectedId&&name===selectedName?{provider_id:selectedId}:{})}:null;
    if(!name&&plan.scope!=='city')return finish(reply('你想在哪个地点或片区附近找？'));
    const previous=previousInScope();
    const previousNames=previous?.blocks?.find(b=>b.type==='venue_source'&&b.provider===specialist)?.venues;
    const task=researchTask({entity,traveler_request:delegated?.travelerRequest||input.question,scheduled_stops:input.trip.activities.filter(a=>a.day===plan.day).map(a=>input.trip.place_refs[a.place].name),previous_recommendations:previousNames||[]});
    const resolveVenueAnchor=async()=>{
      if(entity?.provider_id){
        const confirmed=await detail(entity.provider_id);
        return confirmed?.name===entity.name?confirmed:null;
      }
      if(!entity?.name)return null;
      const lookupInput={...input,trip:{...input.trip,city:task.city}};
      return (await resolveNamed(entity.name,lookupInput,env,run,providerFetch,{strict:true})).place;
    };
    return finish(await answerVenueRecommendations(task,specialist,env,{...researchOptions,resolveVenueAnchor}));
  }
  if(partialLodging){
    run.setRoute('standard:lodging_connections');
    const entity={name:plan.anchor||selectedName||input.trip.city};
    return finish(await answerEvidenceTask(researchTask({entity,intent:'discover',scope:'nearby',lodging_access:partialLodging}),env,
      {...researchOptions,baseEvidence:{place:null,candidates:[],sources:[],errors:[]}}));
  }
  if(accessRequest && suppliersEnabled){
    run.setRoute('standard:visit_access');
    return finish(await answerEvidenceTask(researchTask({entity:{name:accessRequest.site},intent:'place',scope:'place',topics:['opening'],kinds:['visit']}),
      env,{...researchOptions,baseEvidence:{place:null,candidates:[],sources:[],errors:[]}}));
  }
  if(plan.walk&&(plan.walk.type==='entrance'&&plan.intent==='navigate'||plan.walk.type==='short_tour'&&(selectedName||plan.anchor)&&['discover','place','draft'].includes(plan.intent))){
    const parkName=plan.walk.type==='short_tour'?(selectedName||plan.anchor):(plan.destination||selectedName);
    const park=parkName&&selectedName===parkName&&selectedId?await detail(selectedId):parkName?(await resolveNamed(parkName,input,env,run,providerFetch)).place:null;
    const origin=plan.walk.type==='entrance'&&plan.origin?(await resolveNamed(plan.origin,input,env,run,providerFetch,{purpose:'origin',mode:'walking'})).place:null;
    const d=input.trip.days.find(x=>x.day===plan.day)||input.trip.days[input.day-1];
    if(park){
      const timeWord=plan.walk.minutes_quote;
      if(plan.walk.minutes&&!groundedNumber({value:plan.walk.minutes,quote:timeWord},userWords)&&
         !(typeof timeWord==='string'&&userWords.some(q=>q.includes(timeWord))&&((/半(?:个)?小时/.test(timeWord)&&plan.walk.minutes===30)||(/一刻钟/.test(timeWord)&&plan.walk.minutes===15))))plan.walk.minutes=null;
      const result=await walkingAdvice({request:plan.walk,park,origin,city:input.trip.city,departure:d.date+'T09:00:00+08:00',run,
        search:text=>run.tool('resolve_places',{city:input.trip.city,text},()=>resolve_places({city:input.trip.city,text},env,providerFetch)),
        route:query=>run.tool('get_routes',query,()=>get_routes(query,env,providerFetch))});
      if(result){run.setRoute('standard:verified_walk');return finish(reply(result.answer,{sources:result.sources,blocks:result.blocks}));}
    }
    if(plan.walk.type==='short_tour'&&parkName&&run.config.apiKey){
      run.trace.push({stage:'walk_advice_fallback',state:'no_verified_connected_route',place:parkName});
      return finish(await answerVisitor({question:input.question,city:input.trip.city,name:parkName,history:input.memory.history,
        preferences:input.memory.items,requested_count:plan.requested_count,route_unverified:true,
        visitor:{kind:'guide',search:plan.research_needs.map(n=>n.terms).filter(Boolean),requirements:[input.question]}},env,researchOptions));
    }
    if(plan.walk.type==='short_tour'&&park)return finish(reply('这次没有核实到从游客入口连接两个看点的省力步行路线。先在'+park.name+'入口确认近处看点和休息位置，再决定走多远。',{sources:[{id:'park',label:park.name+' · 高德地图',url:amapPlaceUrl(park.provider_id)}]}));
    if(plan.walk.type==='entrance'){
      if(!origin)return finish(reply('你想从哪里出发去园门？'));
      return finish(reply('从'+origin.name+'出发，这次未能核实一个能步行到达的游客入口。'));
    }
  }
  if(plan.intent==='draft'){
    run.setRoute('research:itinerary_draft');
    return finish(await answerEvidenceTask(researchTask({intent:'discover',scope:'city',answer_kind:'guide',deliverable:'itinerary_draft',
      kinds:['visit'],topics:[...new Set([...plan.topics,'itinerary'])],trip_context:{day:plan.day,style:plan.itinerary_style,activities:contextTrip(input.trip,input.current_timetable).activities.filter(a=>a.day===plan.day)}}),env,
      {...researchOptions,draftEvidenceOnly:delegated?.draftEvidenceOnly,recommendationFirst:true,baseEvidence:{place:null,candidates:[],sources:[],errors:[]}}));
  }
  if(plan.intent==='discover'&&plan.scope==='city') {
    const result=await answerEvidenceTask(researchTask({}),env,researchOptions);
    return finish(result);
  }
  return {next:plan.intent === 'optimize' ? 'plan_day' : 'resolve_place'};
}

async function scheduleTravelDay({plan}, services) {
  const { input, env, run, detail, providerFetch, finish } = services;
  if(input.trip.route_source==='fixture')return finish(reply('先把示例另存为你的旅行并核对地点，我就能按真实路线帮你调整。'));
  const resolveRequested=name=>resolveRequestedPlace(name,{search:text=>run.tool('resolve_requested_place',{city:input.trip.city,text},()=>resolve_places({city:input.trip.city,text},env,providerFetch),'已查找你指定的地点'),detail});
  return finish(await planTripChange(input,plan,env,run,{providerFetch,detail,resolveRequested}));
}

async function resolveTravelPlace({plan}, services) {
  const { input, env, options, run, session, delegated, detail, providerFetch, asOf, selectedId, selectedName, suppliersEnabled, finish, researchTask, researchOptions, visitDate, isTicket, dateSource } = services;
  let { selected } = services;
  const researchName=plan.anchor||selected?.name||selectedName;
  const specificName=researchName&&researchName.length>=3&&!/^(?:这里|这个景区|博物馆|动物园|欢乐谷|历史街区|主题公园|游乐园|海洋馆|科技馆|本馆)$/.test(researchName);
  if((isTicket||options.workflow?.liveLookup)&&specificName&&suppliersEnabled&&plan.topics.every(t=>!/地址|电话|导航|contact/.test(t))){
    const sameSelection=selectedId&&(!plan.anchor||plan.anchor===selectedName||plan.anchor===selected?.name);
    const entity={name:researchName,...(sameSelection?{provider_id:selectedId}:{})};
    const known=sameSelection?(selected||session?.get('place',cacheKey([input.trip.city,selectedId]),evidenceFreshness({question:input.question}))):null;
    let verified=known?.name===researchName?known:null;
    // 高德详情是营业时间、评分、电话等常规字段的现成来源：先直读（单次亚秒级），
    // 把地图事实作为基础证据回填，常规字段不再进票务/网页研究绕大弯。
    if(!verified){
      try{
        const resolved=sameSelection?await detail(selectedId):await resolveNamed(researchName,{...input,trip:{...input.trip,city:plan.city||input.trip.city}},env,run,providerFetch).then(found=>found.place?detail(found.place.provider_id):null);
        if(resolved?.name===researchName)verified=resolved;
      }catch{run.signal.throwIfAborted();}
    }
    const resolveTicketIdentity=sameSelection||options.workflow?.liveLookup?async()=>{
      const place=sameSelection?await detail(selectedId):await resolveNamed(researchName,{...input,trip:{...input.trip,city:plan.city||input.trip.city}},env,run,providerFetch).then(found=>found.place?detail(found.place.provider_id):null);
      return place?.name===researchName?place:null;
    }:undefined;
    run.trace.push({stage:'ticket_scope',entity:researchName,visit_date:visitDate,date_source:dateSource,as_of_date:asOf,map:verified?'verified_context':'deferred'});
    return finish(await answerEvidenceTask(researchTask({entity,place:verified,scope:'place'}),env,{
      ...researchOptions,resolveTicketIdentity,
      ...(!verified?{baseEvidence:{place:null,candidates:[],sources:[],errors:[]}}:{})
    }));
  }
  if(!selected&&selectedId&&!(plan.intent==='navigate'&&delegated?.origin)&&(!plan.anchor||plan.anchor===selectedName))selected=await detail(selectedId);
  let anchor=selected;
  const strictResearchIdentity=suppliersEnabled&&['place','discover'].includes(plan.intent);
  if(plan.intent!=='navigate'&&plan.anchor && (!anchor || (strictResearchIdentity?plan.anchor!==anchor.name:canonicalPlaceName(plan.anchor)!==canonicalPlaceName(anchor.name)))) {
    const found=await resolveNamed(plan.anchor,input,env,run,providerFetch,{strict:suppliersEnabled&&['place','discover'].includes(plan.intent),purpose:plan.intent==='discover'&&plan.scope==='nearby'?'search_area':null});
    if(!found.place){
      // Read-only research can use the user's named entity without asserting an
      // Amap identity. Text discovery inside a named area is also read-only;
      // ambiguous map candidates never become navigation or itinerary actions.
      if(suppliersEnabled&&(plan.intent==='place'||plan.intent==='discover'&&(['inside','nearby'].includes(plan.scope)||!found.candidates?.length))) return finish(await answerEvidenceTask(researchTask({entity:{name:plan.anchor},scope:plan.intent==='place'?'place':plan.scope}),env,{...researchOptions,
        ...(plan.intent==='discover'&&plan.scope==='inside'?{resolvedAreaCandidates:found.candidates||[]}:{}),
        baseEvidence:{place:null,candidates:[],sources:[],errors:[{stage:'place_identity',code:found.candidates?.length?'ambiguous':'unavailable'}]}}));
      return finish(reply('你指的是哪一个地点？点开卡片核对分店后继续。',{blocks:found.candidates?.length?[{type:'places',places:found.candidates}]:[]}));
    }
    anchor=await detail(found.place.provider_id)||found.place;
  }
  services.anchor = anchor;
  return { next:plan.intent === 'navigate' ? 'navigate' : 'place_answer' };
}

async function navigateTravelLeg({plan}, services) {
  const { input, env, run, delegated, detail, providerFetch, finish, anchor } = services;
  const from=delegated?.origin?{place:await detail(delegated.origin)}:plan.origin?await resolveNamed(plan.origin,input,env,run,providerFetch,{purpose:'origin',mode:plan.mode}):{place:anchor};
  if(!from.place){
    const blocks=from.candidates?.length?[{type:'places',places:from.candidates}]:[];
    return finish(reply('你从哪里出发？输入起点名称，我会给出具体乘车步骤。',{blocks}));
  }
  const to=input.selected_destination?{place:await detail(input.selected_destination)}:await resolveNamed(plan.destination,input,env,run,providerFetch,{purpose:'destination',mode:plan.mode});
  if(!to.place) {
    return finish(reply('你想去哪个分店或景区？先确认终点。',{blocks:to.candidates?.length?[{type:'places',places:to.candidates}]:[]}));
  }
  const d=input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1];
  const departure=d.date+'T'+String(Math.floor(d.start/60)).padStart(2,'0')+':'+String(d.start%60).padStart(2,'0')+':00+08:00';
  const query={city:input.trip.city,city_code:from.place.city_code,origin:point(from.place),destination:point(to.place),coordinate_system:'GCJ-02',mode:plan.mode,departure_at:departure};
  const routes=await run.tool('get_routes',query,()=>get_routes(query,env,providerFetch),'已核对起终点与路线');
  const route=selectedRoute(routes);
  if(!route){
    const link=['auto','fastest'].includes(plan.mode)?{label:'在高德查看终点',url:amapPlaceUrl(to.place.provider_id)}:
      {label:plan.mode==='cycling'?'手机高德骑行导航':'打开高德导航',url:navigationUrl(from.place,to.place,plan.mode,plan.mode==='cycling')};
    return finish(reply('这次未能查到可用路线。起终点已确认，可以打开高德查看。',{sources:[{id:'navigation',...link}]}));
  }
  const rides=(route.steps||[]).filter(step=>step.mode==='transit');
  const steps=rides.map(step=>[step.boarding_stop&&'在'+step.boarding_stop+'上车',step.line,step.direction&&'往'+step.direction+'方向',step.alighting_stop&&'到'+step.alighting_stop+'下车'].filter(Boolean).join('，'));
  const summary=['从'+from.place.name+'到'+to.place.name+'，'+transportLabel(route)+'约 '+route.minutes+' 分钟。',...steps,rides.length===1?'乘车段无需换乘。':''].filter(Boolean).join('\n');
  const cycling=route.mode==='cycling', nav=navigationUrl(from.place,to.place,route.mode,cycling);
  return finish(reply(summary,{blocks:[{type:'route',from:from.place,to:to.place,route,navigation_url:nav}],sources:[{id:'route',label:(cycling?'手机高德骑行导航':'高德路线')+' · '+d.date,url:nav}]}));
}

async function answerTravelPlace({plan}, services) {
  const { input, env, options, run, providerFetch, placeQuestion, suppliersEnabled, finish, researchTask, researchOptions, visitDate, anchor } = services;
  if(!anchor)return finish(reply('想了解哪个景区或哪一带？给我一个地点名称，就能继续帮你找。'));
  if(plan.intent==='place'&&suppliersEnabled) return finish(await answerEvidenceTask(researchTask({place:anchor,entity:{provider_id:anchor.provider_id,name:anchor.name},scope:'place'}),env,researchOptions));
  if(plan.intent==='place') {
    const result=await answerPlaceQuestion({city:input.trip.city,provider_id:anchor.provider_id,visit_date:visitDate,question:placeQuestion,preferences:input.memory.items,history:input.memory.history.slice(-6)},env,{...options,providerFetch,modelFetch:(url,opts)=>run.modelTransport('place_researcher',url,opts,{managedModel:true}),webFetch:(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{run.usage.web_calls++;return (options.webFetch||fetch)(url,{...opts,signal:run.signal});}),signal:run.signal,report:run.report});
    run.trace.push(...(result.trace?.tools||[]).map(t=>({...t,legacy_tool:true})));run.usage.tool_calls+=result.trace?.tools?.length||0;run.check();
    return finish(reply(result.answer,{sources:result.sources,blocks:[...(result.recommendations?.length?[{type:'places',places:result.recommendations}]:[]),...(result.phone?[{type:'contact',name:anchor.name,phone:result.phone}]:[])],legacy_observability:result.trace}));
  }
  if(suppliersEnabled&&plan.intent==='discover'&&['inside','nearby'].includes(plan.scope))return finish(await answerEvidenceTask(researchTask({place:anchor}),env,researchOptions));
  const discovery=createPlaceDiscovery(env,{providerFetch,signal:run.signal,report:run.report});
  const query={city:input.trip.city,anchor,kinds:plan.kinds.length?plan.kinds:['visit'],scope:plan.scope,keyword:plan.keyword,budget:plan.budget??null,exclude_terms:plan.exclude_terms,exclude_ids:plan.change_choices?input.exclude_ids:[]};
  let found;
  if(plan.scope==='along_route'){
    const from=plan.origin?await resolveNamed(plan.origin,input,env,run,providerFetch):{place:anchor},to=await resolveNamed(plan.destination,input,env,run,providerFetch);
    if(!from.place||!to.place)return finish(reply('你想在哪两个地点之间顺路找？确认起点和终点后，我会沿实际步行路线筛选。'));
    const routeQuery={city:input.trip.city,origin:point(from.place),destination:point(to.place),mode:'walking',coordinate_system:'GCJ-02'};
    const routes=await run.tool('discovery_route',routeQuery,()=>get_routes(routeQuery,env,providerFetch),'已查沿途步行路线');
    const route=routes.alternatives?.find(r=>r.polylines?.length);
    if(!route)return finish(reply('起终点已确认，但这次没有取到沿途路线。可以分别查看两端附近的选择。'));
    found=await run.tool('discover_along_route',{from:from.place.provider_id,to:to.place.provider_id},()=>discovery.alongRoute({...query,anchor:from.place},route));
  }else found=await run.tool('discover_places',{...query,anchor:anchor.provider_id},()=>discovery.search(query));
  if(suppliersEnabled) return finish(await answerEvidenceTask(researchTask({place:anchor}),env,{...researchOptions,baseEvidence:{place:anchor,candidates:found.candidates,sources:found.candidates.map(p=>({id:p.source_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)})),errors:[]}}));
  if(!found.candidates.length)return finish(reply('这组条件下暂时没有合适的选择。可以稍微扩大范围，或放宽人均预算。'));
  let written={};
  try{
    written=await run.model('researcher',{question:input.question,conditions:plan,preferences:input.memory.items,anchor:compactPlace(anchor),candidates:found.candidates.map(compactPlace)});
  }catch(error){
    run.signal.throwIfAborted();
    run.trace.push({stage:'map_recommendations',presentation:'verified_places',reason:error.code||error.name});
  }
  const selections=Array.isArray(written.selected)?written.selected:[];
  const ordered=selections.map(s=>{const p=found.candidates.find(p=>p.provider_id===s.id);return p?{...p,reason:typeof s.reason==='string'?s.reason:''}:null;}).filter(Boolean);
  const seen=new Set(),unique=[...ordered,...found.candidates].filter(p=>{if(seen.has(p.provider_id))return false;seen.add(p.provider_id);return true;});
  const intro=(typeof written.answer==='string'?written.answer:typeof written.intro==='string'?written.intro:'这几处值得比较，按你的偏好选一处。')+(typeof written.tip==='string'&&written.tip.trim()?'\n\n**小贴士**\n'+written.tip:'');
  return finish(reply(intro,{blocks:[{type:'places',places:unique}],anchor:{id:anchor.provider_id,name:anchor.name},sources:unique.map(p=>({id:p.source_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}))}));
}

// Only graph data crosses edges. Live services (including fetch, cache and credentials)
// stay in the invocation context and are never written to a checkpoint.
const node = (name, execute) => async (frame, config) => {
  const services = config.context.turn();
  services.run.trace.push({stage:'agent_graph', graph:'travel', node:name});
  return execute(frame, services);
};
const next = state => state.next;
export const travelGraph = new StateGraph(Annotation.Root({
  next:Annotation(), outcome:Annotation(), allocation:Annotation(), decision:Annotation(), plan:Annotation(), result:Annotation(),
}))
  .addNode('context', node('context', prepareTravelContext))
  .addNode('intent', node('intent', interpretTravelGoal))
  .addNode('allocate_days', node('allocate_days', allocateTravelDays))
  .addNode('pace_day', node('pace_day', paceTravelDay))
  .addNode('choose_action', node('choose_action', chooseTravelAction))
  .addNode('conversation', node('conversation', runTravelConversation))
  .addNode('normalize', node('normalize', normalizeTravelPlan))
  .addNode('multi_day', node('multi_day', scheduleMultipleDays))
  .addNode('resolve_visit', node('resolve_visit', resolveVisitPolicy))
  .addNode('visit_services', node('visit_services', runVisitServices))
  .addNode('plan_day', node('plan_day', scheduleTravelDay))
  .addNode('resolve_place', node('resolve_place', resolveTravelPlace))
  .addNode('navigate', node('navigate', navigateTravelLeg))
  .addNode('place_answer', node('place_answer', answerTravelPlace))
  .addEdge(START, 'context')
  .addConditionalEdges('context', next, {done:END, intent:'intent', conversation:'conversation'})
  .addConditionalEdges('intent', next, {done:END, choose_action:'choose_action', allocate_days:'allocate_days', pace_day:'pace_day'})
  .addEdge('allocate_days', END)
  .addEdge('pace_day', END)
  .addConditionalEdges('choose_action', next, {done:END, conversation:'conversation', normalize:'normalize'})
  .addEdge('conversation', END)
  .addConditionalEdges('normalize', next, {done:END, multi_day:'multi_day', resolve_visit:'resolve_visit'})
  .addEdge('multi_day', END)
  .addConditionalEdges('resolve_visit', next, {done:END, visit_services:'visit_services'})
  .addConditionalEdges('visit_services', next, {done:END, plan_day:'plan_day', resolve_place:'resolve_place'})
  .addEdge('plan_day', END)
  .addConditionalEdges('resolve_place', next, {done:END, navigate:'navigate', place_answer:'place_answer'})
  .addEdge('navigate', END)
  .addEdge('place_answer', END)
  .compile({name:'travel_assistant'});

const limits=new Map();
function failureMessage(error) {
  if(error.name==='AbortError')return '已停止查询，已显示的内容保留。';
  if(error.name==='TimeoutError')return '这次查询超时，已显示内容和取得的资料保留。可以重试继续。';
  const reason=error.diagnostics?.reason;
  if(error.code==='WRITER_REVIEW_FAILED'){
    if(['REVIEW_TIMEOUT','REVIEW_TRANSPORT','REVIEW_HTTP'].includes(reason))return '资料已取得，但关键条件的检查连接未完成。可以重试继续检查。';
    if(['REVIEW_OUTPUT_JSON','REVIEW_FORMAT','REVIEW_PATCH_MISMATCH','REVIEW_SCOPE_INVALID'].includes(reason))return '答案检查返回的格式异常。资料和已确认内容保留，重试将继续检查。';
    return '部分内容与来源未能对应，暂未显示这些结论。已确认内容保留，可重试继续核对。';
  }
  return error.message;
}
function safeFailureDetails(error) {
  const codes=new Set(['COORDINATOR_SCHEMA','WRITER_TRANSPORT','WRITER_HTTP','WRITER_RESPONSE_JSON','WRITER_INCOMPLETE','WRITER_OUTPUT_JSON','WRITER_EMPTY','WRITER_REVIEW_FAILED','WRITER_STREAM_INTERRUPTED','WRITER_PUBLICATION_MISMATCH','PRESENTATION_VALIDATION']);
  const reasons=new Set(['REVIEW_FORMAT','REVIEW_PATCH_MISMATCH','REVIEW_SOURCE_INVALID','REVIEW_SUPPORT_INVALID','REVIEW_CITATION_INVALID','REVIEW_NEW_FACT','REVIEW_EMPTY','REVIEW_NO_CITATIONS','REVIEW_PHONE_MISMATCH','REVIEW_HTTP','REVIEW_INCOMPLETE','REVIEW_OUTPUT_JSON','REVIEW_TIMEOUT','REVIEW_TRANSPORT','REVIEW_SCOPE_INVALID','REVIEW_LINK_INVALID']);
  const details=codes.has(error?.code)?{code:error.code}:{};
  const diagnostics=error?.diagnostics;
  if(details.code==='COORDINATOR_SCHEMA'&&diagnostics?.stage==='coordinator'&&diagnostics.reason==='TASK_SCHEMA'&&Array.isArray(diagnostics.fields)){
    const fields=diagnostics.fields.filter(value=>{if(typeof value!=='string')return false;const [path,code,...extra]=value.split(':');return !extra.length&&Object.values(z.ZodIssueCode).includes(code)&&(path==='$'||Object.hasOwn(taskSchema.shape,path.split('.')[0])&&path.split('.').slice(1).every(part=>/^\d+$/.test(part)));});
    details.diagnostics={stage:'coordinator',reason:'TASK_SCHEMA',fields};
  }
  if(details.code==='WRITER_REVIEW_FAILED'&&diagnostics?.stage==='answer_review'&&reasons.has(diagnostics.reason)&&/^answer-evidence-review\/\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(diagnostics.version||''))details.diagnostics={stage:diagnostics.stage,reason:diagnostics.reason,version:diagnostics.version};
  return details;
}
// 第④层：DSH 运行时路径（headless one-shot）。仅票务/攻略类问题；
// 行程编辑（preview/accept）仍走 LangGraph 流程。由 MANXING_DSH=1 开启。
async function handleDshAssistant(raw,options,headers,fail){
  const question=typeof raw?.question==='string'?raw.question:'';
  if(!question)return fail(400,'缺少问题');
  const city=raw.trip?.city,day=raw.trip?.days?.[(raw.day||1)-1];
  const prompt=[question,city?'城市：'+city:'',day?.date?'游玩日期：'+day.date:''].filter(Boolean).join('；');
  try{
    const {askDsh}=await import('./dsh-adapter.mjs');
    const {code,answer,stderr}=await askDsh(prompt,{signal:options.signal});
    if(code!==0)return fail(502,'DSH 运行失败：'+(stderr||'').slice(0,160));
    const body=[JSON.stringify({type:'answer',sequence:1,answer}),JSON.stringify({type:'result',result:{ok:true,answer,sources:[],route:'dsh'}})].join('\n')+'\n';
    return new Response(body,{status:200,headers:{...headers,'Content-Type':'application/x-ndjson'}});
  }catch(error){return fail(502,'DSH 不可用：'+String(error?.message||error).slice(0,160));}
}
export async function handleTravelAssistantRequest(request,env,options={}) {
  const url=new URL(request.url);if(!['/api/assistant','/api/assistant/accept','/api/assistant/preferences'].includes(url.pathname))return null;
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const fail=(status,message,details={})=>Response.json({ok:false,message,...details},{status,headers});
  if(request.method!=='POST')return fail(405,'请使用 POST');
  if(request.headers.get('Sec-Fetch-Site')==='cross-site'||request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail(403,'请从本应用打开旅行助手');
  const ip=(url.pathname.endsWith('/preferences')?'preferences:':'')+(request.headers.get('CF-Connecting-IP')||'local'),now=Date.now(),recent=limits.get(ip)||[];
  const times=recent.filter(t=>now-t<60000);if(times.length>=12)return fail(429,'提问较快，请稍候再试');
  times.push(now);if(limits.size>1000)limits.clear();limits.set(ip,times);
  let raw;try{const text=await request.text();if(text.length>262144)return fail(413,'旅行内容过长，请缩小范围');raw=JSON.parse(text);}catch{return fail(400,'无法读取这次问题');}
  // 第④层 A/B 开关：MANXING_DSH=1 时走 DSH 运行时（慢行 preset + 类型化工具），
  // 默认关闭，仍走 LangGraph 流程。DSH 路径只支持票务/攻略类问题。
  if(env.MANXING_DSH==='1'&&url.pathname==='/api/assistant')return handleDshAssistant(raw,options,headers,fail);
  if(url.pathname.endsWith('/preferences')){
    try{return Response.json({ok:true,decision:await preferenceIntent(raw,env,{...options,signal:request.signal})},{headers});}
    catch{return fail(502,'这次未能识别要保存的偏好，可在偏好设置中手动添加');}
  }
  if(url.pathname.endsWith('/accept')) {
    try{
      if(raw.proposal?.conversation_id){
        if(raw.conversation_id!==raw.proposal.conversation_id||raw.current_preview_id!==raw.proposal.id)throw Error('当前对话已取消或更新这份预览');
        const session=openEvidenceSession({token:raw.evidence_session,tripId:raw.current?.id,conversationId:raw.conversation_id});
        const current=session.currentPreview();
        if(current!==undefined&&current!==raw.proposal.id)throw Error('请使用这段对话中的最新预览');
      }
      return Response.json(await acceptTripProposal(raw,env),{headers});
    }catch(e){return fail(409,e.message);}
  }
  const parsed=inputSchema.safeParse(raw);if(!parsed.success)return fail(400,'请重新打开当前旅行后提问');
  const input=parsed.data;
  if(!input.trip.days.some(d=>d.day===input.day))return fail(400,'当前旅行没有这一天');
  const evidenceSession=options.evidenceSession||openEvidenceSession({token:input.evidence_session,tripId:input.trip.id,conversationId:input.conversation_id||input.trip.id});
  options={...options,evidenceSession,placeReceipt:request.headers.get("X-Place-Receipt")};
  if(!request.headers.get('Accept')?.includes('application/x-ndjson')) {
    try{return Response.json(await answerTravelQuestion(input,env,{...options,signal:request.signal}),{headers});}catch(e){return fail(502,failureMessage(e),{...safeFailureDetails(e),observability:e.observability,partial:e.partial,evidence_session:evidenceSession.token});}
  }
  const encoder=new TextEncoder(),cancel=new AbortController(),signal=AbortSignal.any([request.signal,cancel.signal]);
  const stream=new ReadableStream({async start(controller){
    const send=event=>{if(signal.aborted)return;try{controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));}catch{/* disconnected */}};
    send({type:'session',evidence_session:evidenceSession.token});
    send({type:'progress',label:'已收到你的问题'});
    try{const result=await answerTravelQuestion(input,env,{...options,signal,emit:send,report:label=>send({type:'progress',label})});send({type:'result',result});}
    catch(e){send({type:'error',message:failureMessage(e),...safeFailureDetails(e),observability:e.observability,partial:e.partial,evidence_session:evidenceSession.token});}
    finally{try{controller.close();}catch{/* disconnected */}}
  },cancel(){cancel.abort();}});
  return new Response(stream,{headers:{...headers,'Content-Type':'application/x-ndjson; charset=utf-8'}});
}
