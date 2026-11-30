import {answerEvidenceTask, hasSupplierResearch} from './assistant-research.mjs';
import {z} from 'zod';
import {amapFetch} from './amap-fetch.mjs';
import {isTrip} from '../public/demo/trip.js';
import {navigationUrl} from '../public/demo/navigation.js';
import {answerPlaceQuestion} from './place-assistant.mjs';
import {get_place_details,resolve_places} from './place-service.mjs';
import {get_routes} from './route-service.mjs';
import {createPlaceDiscovery,point} from './place-discovery.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {createRuntime} from './agent-runtime.mjs';
import {planTripChange,acceptTripProposal} from './trip-planner.mjs';
import {resolveRequestedPlace} from './place-identity.mjs';
import {openEvidenceSession,evidenceFreshness,cacheKey} from './assistant-evidence-cache.mjs';
import {contextualReply,selectedQuestionPlan,fieldReply,presentationRequest} from './assistant-fast-path.mjs';
import {requestedMode,durationRequest,isEditRequest} from './assistant-intent.mjs';
import {executeConversation,conversationStateSchema} from './conversation-agent.mjs';
import {bindEditTask,pendingReply} from './assistant-edit-task.mjs';
import {locationSchema} from './location-service.mjs';

const nullableText=z.string().max(120).nullable().optional();
const taskSchema=z.object({city:z.string().trim().min(1).max(30).optional(),answer_kind:z.enum(['brief','recommendations','guide','policy','dishes']).optional(),topics:z.array(z.string().max(80)).max(12).default([]),intent:z.enum(['discover','navigate','optimize','place','clarify']),day:z.number().int().min(1).max(14).default(1),anchor:nullableText,
  kinds:z.array(z.enum(['restaurant','tea','cafe','visit','food'])).max(5).default(['visit']),scope:z.enum(['city','inside','nearby','along_route']).default('nearby'),keyword:z.string().max(80).default(''),
  budget:z.number().min(0).max(10000).nullable().optional(),exclude_terms:z.array(z.string().max(30)).max(12).default([]),change_choices:z.boolean().default(false),
  origin:nullableText,destination:nullableText,mode:z.enum(['walking','cycling','transit','subway','driving']).default('walking'),operation:z.enum(['reorder','duration','add','replace']).default('reorder'),target:nullableText,target_id:nullableText,anchor_id:nullableText,after:nullableText,before:nullableText,after_id:nullableText,before_id:nullableText,new_place:nullableText,new_place_id:nullableText,first_stop:nullableText,minutes:z.number().int().min(1).max(1439).nullable().optional(),clarification:nullableText,resolved_question:z.string().max(1000).nullable().optional()});
const inputSchema=z.object({location_status:z.object({available:z.boolean(),source:z.enum(['device','manual']).optional(),age_ms:z.number().nonnegative().optional(),revision:z.string().max(96).optional()}).strict().optional(),location_context:locationSchema.optional(),question:z.string().trim().min(1).max(1000),trip:z.unknown().refine(isTrip),day:z.number().int().min(1).max(14),scope:z.object({type:z.enum(['trip','day','place']),day:z.number().optional(),activity_id:z.string().max(96).optional(),place_id:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional(),name:z.string().max(100).optional()}),
  memory:z.object({revision:z.number().int().min(0),items:z.array(z.unknown()).max(100),summary:z.array(z.unknown()).max(40),summary_state:z.unknown().optional(),history:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().max(2500),scope:z.unknown().optional()})).max(12)}),
  conversation_state:conversationStateSchema.optional(),selected_candidate_id:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional(),conversation_id:z.string().max(100).optional(),evidence_session:z.string().uuid().optional(),
  previous:z.unknown().optional(),recent_places:z.array(z.object({provider_id:z.string().regex(/^[A-Z0-9]{5,32}$/i),name:z.string().max(120)})).max(6).default([]),exclude_ids:z.array(z.string().regex(/^[A-Z0-9]{5,32}$/i)).max(30).default([]),selected_destination:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional(),query_place_id:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional()});
const compactPlace=p=>({provider_id:p.provider_id,name:p.name,city:p.city,kind:p.kind,category:p.category,typecode:p.typecode,rating:p.rating,average_spend:p.average_spend,tags:p.tags,relation:p.relation,address:p.address});
function contextTrip(trip){return {...trip,expenses:undefined,paid:trip.paid.map(x=>({activity:x.activity,amount:x.amount})),activities:trip.activities.map(a=>({...a,name:trip.place_refs[a.place]?.name}))};}
function reply(content,extra={}) {return {ok:true,answer:content,blocks:[],sources:[],...extra};}
const narrowName=s=>s.replace(/[（(].*$/,'').replace(/风景名胜区|景区|风景区/g,'').replace(/\s/g,'');
async function resolveNamed(name,input,env,run,fetcher,{strict=false}={}) {
  if(!name)return {place:null};
  const known=Object.values(input.trip.place_refs).filter(p=>(strict?p.name===name:narrowName(p.name)===narrowName(name))&&p.providerId);
  if(known.length===1){const r=await run.tool('resolve_saved_place',{provider_id:known[0].providerId},()=>get_place_details({city:input.trip.city,provider_id:known[0].providerId},env,fetcher));if(r.ok)return {place:r.place};}
  const data=await run.tool('resolve_places',{city:input.trip.city,text:name},()=>resolve_places({city:input.trip.city,text:name},env,fetcher));
  const candidates=(data.candidates||[]).filter(p=>!(/停车|出入口|检票|售票|[东西南北]门$|[(（][A-Z]\d*口[)）]$/.test(p.name)));
  const literal=candidates.filter(p=>p.name===name);
  const exact=literal.length===1?literal:candidates.filter(p=>narrowName(p.name)===narrowName(name)&&(!/地铁站|公交车站/.test(p.category||'')||/地铁|公交/.test(name)));
  // A unique exact entity can resolve automatically. Branches of a brand require selection.
  const chosen=strict?(literal.length===1?literal[0]:null):exact.length===1?exact[0]:candidates.length===1?candidates[0]:null;
  if(!chosen)return {place:null,candidates:candidates.slice(0,5)};
  return {place:chosen};
}
export async function answerTravelQuestion(input,env,options={}) {
  const run=createRuntime(env,{...options,modelCallLimit:options.legacyTaskRouter?6:32,tokenBudget:options.legacyTaskRouter?35000:240000,providerCallLimit:options.legacyTaskRouter?48:120});
  try{if(options.legacyTaskRouter)return await executeTravelQuestion(input,env,options,run);const result=await executeConversation(input,env,options,run);if(result.answer)run.publish({answer:result.answer,sources:result.sources,blocks:result.blocks,complete:true});return {...result,observability:run.finish(),memory_revision:input.memory.revision,evidence_session:options.evidenceSession?.token};}
  catch(error){error.observability={...run.finish(),evidence_cache:options.evidenceSession?.stats()};error.partial=run.published;throw error;}
  finally{run.dispose();}
}
export function answerLegacyTravelQuestion(input,env,options={}){return answerTravelQuestion(input,env,{...options,legacyTaskRouter:true});}
async function executeTravelQuestion(input,env,options,run) {
  if(input.query_place_id)input={...input,scope:{type:'place',day:input.day,place_id:input.query_place_id}};
  const session=options.evidenceSession;
  const complete=result=>{
    if(!run.published&&result.answer)run.publish({answer:result.answer,sources:result.sources||[],blocks:result.blocks||[],complete:true});
    if(session&&result.ok&&result.answer)session.set('answer','latest',{answer:result.answer,sources:result.sources||[],blocks:result.blocks||[],scope:input.scope,conditions:cacheKey([input.trip.id,input.trip.days,input.trip.party,input.memory.revision]),task:result.task});
    return {...result,observability:{...run.finish(),evidence_cache:session?.stats()},memory_revision:input.memory.revision,evidence_session:session?.token};
  };
  const direct=contextualReply(input);
  if(direct){run.setRoute('fast:'+direct.route);return complete(reply(direct.answer));}
  const pending=pendingReply(input);
  if(pending){run.setRoute('task:followup');return complete(reply(pending.answer,{task:pending.task}));}
  const presentation=presentationRequest(input.question);
  if(presentation){
    const previous=session?.get('answer','latest');
    const compatible=previous&&cacheKey(previous.scope)===cacheKey(input.scope)&&previous.conditions===cacheKey([input.trip.id,input.trip.days,input.trip.party,input.memory.revision]);
    // A format request may transform the conversation, but it cannot upgrade
    // untrusted/truncated client history to externally verified evidence.
    if(compatible){
      run.setRoute('fast:'+presentation);run.report('正在整理上一条回答');
      const written=await run.model('presenter',{operation:presentation,request:input.question,answer:previous.answer});
      const answer=typeof written.answer==='string'?written.answer:'';
      const facts=value=>[...value.matchAll(/\[[^\]\n]+\]|\d+(?:[.:]\d+)*|https?:\/\/[^\s)]+/g)].map(m=>m[0]);
      const allowed=new Set(facts(previous.answer));
      if(!answer||facts(answer).some(fact=>!allowed.has(fact)))throw Object.assign(Error('整理后的数字或引用未通过检查，原回答保留。'),{code:'PRESENTATION_VALIDATION'});
      return complete(reply(answer,{sources:previous.sources,blocks:previous.blocks.filter(b=>b.type==='supplier_advice'),task:previous.task}));
    }
    run.setRoute('fast:format_context_missing');return complete(reply('上一条完整回答暂时不可用。请重新发送需要整理的内容。'));
  }
  const providerFetch=(url,opts)=> {
    const bound={...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])};
    if(options.providerFetch){run.providerAttempt({path:new URL(url).pathname,attempt:1});return options.providerFetch(url,bound);}
    return amapFetch(url,{...bound,onAttempt:run.providerAttempt});
  };
  const details=new Map();
  const detail=id=>{if(!details.has(id))details.set(id,(async()=>{
    const key=cacheKey([input.trip.city,id]),cached=session?.get('place',key,evidenceFreshness({question:input.question}));if(cached)return cached;
    const result=await run.tool('get_place_details',{city:input.trip.city,provider_id:id},()=>get_place_details({city:input.trip.city,provider_id:id},env,providerFetch));
    if(result.ok){session?.set('place',key,result.place);return result.place;}return null;
  })());return details.get(id);};
  let selected=input.scope.place_id?await detail(input.scope.place_id):null;
  const deterministicPlan=selectedQuestionPlan(input);
  run.report(deterministicPlan?'已收到，正在查看相关资料':'正在理解这次旅行安排');
  const matchesScope=(x,day=null)=>x?.scope&&(x.scope.type==='global'||x.scope.type==='city'&&x.scope.city===input.trip.city||x.scope.trip_id===input.trip.id&&(x.scope.type!=='party'||x.scope.party===input.trip.party)&&(day===null||x.scope.type!=='day'||x.scope.day===day)&&(x.scope.type!=='place'||x.scope.place_id===input.scope.place_id));
  const relevantMemory={...input.memory,items:input.memory.items.filter(x=>matchesScope(x))};
  if(relevantMemory.summary_state?.decisions)relevantMemory.summary_state={...relevantMemory.summary_state,decisions:relevantMemory.summary_state.decisions.filter(d=>input.trip.accepted_proposals?.includes(d.proposal_id))};
  const rawPlan=deterministicPlan||await run.model('coordinator',{question:input.question,trip:contextTrip(input.trip),active_day:input.day,discussion_scope:input.scope,selected: selected?compactPlace(selected):null,recent_places:input.recent_places||[],memory:relevantMemory,previous_task:input.previous||null});
  run.setRoute(deterministicPlan?'standard:selected_place':'coordinator');
  if(deterministicPlan?.topics.includes('contact')&&selected){
    const answer=fieldReply(input.question,selected);
    if(answer){run.setRoute('fast:place_field');return complete(reply(answer,{sources:[{id:'amap-place',label:selected.name+' · 高德地图',url:amapPlaceUrl(selected.provider_id),checked_at:selected.source?.fetched_at}],task:deterministicPlan}));}
  }
  if(rawPlan&&typeof rawPlan==='object'&&!Array.isArray(rawPlan)){
    for(const [key,value] of Object.entries({day:input.day,kinds:['visit'],topics:[],scope:'nearby',keyword:'',exclude_terms:[],change_choices:false,mode:'walking',operation:'reorder'}))if(rawPlan[key]==null)rawPlan[key]=value;
    for(const key of ['city','answer_kind'])if(rawPlan[key]===null)delete rawPlan[key];
    if(rawPlan.answer_kind==='recommendation')rawPlan.answer_kind='recommendations';
    if(Array.isArray(rawPlan.kinds))rawPlan.kinds=[...new Set(rawPlan.kinds)];
  }
  const parsedPlan=taskSchema.safeParse(rawPlan);
  if(!parsedPlan.success){const error=Error('助手这次未能生成有效的查询安排，请重试；行程没有改变。');error.code='COORDINATOR_SCHEMA';error.diagnostics={stage:'coordinator',reason:'TASK_SCHEMA',fields:[...new Set(parsedPlan.error.issues.map(issue=>(issue.path.join('.')||'$')+':'+issue.code))]};throw error;}
  let plan=parsedPlan.data;
  const wholeCity=/全城|整个城市|全成都|整个成都/.test(input.question)||input.question.includes(input.trip.city.replace(/市$/,''))&&/最佳餐厅|最推荐的餐厅|餐厅推荐|最好的餐厅/.test(input.question);
  if(wholeCity&&['discover','clarify'].includes(plan.intent)&&/餐|吃|火锅|茶馆|咖啡/.test(input.question)){plan.intent='discover';plan.scope='city';plan.anchor=null;plan.clarification=null;if(!plan.kinds.length||plan.kinds.every(k=>k==='visit'))plan.kinds=['restaurant'];}
  if(/旅行指南|游玩攻略|游览攻略/.test(input.question)&&plan.intent==='discover'&&plan.anchor){plan.intent='place';plan.answer_kind='guide';}
  if(plan.scope==='city'&&plan.intent==='discover')plan.anchor=null;
  const suppliersEnabled=hasSupplierResearch(env,options);
  // A containing district is not the restaurant. Preserve an explicit dining
  // target even if the Coordinator mistook its surrounding attraction as anchor.
  const diningMention=input.question.match(/的([^的，。！？?]{2,40}?(?:餐厅|餐馆|火锅店|茶馆|咖啡店))(?=需要|要|能|可以|有什么|推荐|怎么|是否|\s|[，。！？?]|$)/);
  const namedDining=diningMention?.[1],cityName=input.trip.city.replace(/市$/,'');
  const diningPrefix=diningMention?input.question.slice(0,diningMention.index).split(/[，。！？?]/).at(-1).replace(/^(?:请问|想问|我想问|位于|在)/,'').trim():'';
  const container=diningPrefix.startsWith(cityName)?diningPrefix.slice(cityName.length).replace(/^市/,''):diningPrefix;
  const mistakenContainer=container&&plan.anchor&&narrowName(plan.anchor)===narrowName(container);
  if(namedDining&&(!plan.anchor||mistakenContainer)&&['place','clarify'].includes(plan.intent)&&/订位|订座|预订|预约|推荐菜|菜单|点菜/.test(input.question)){plan.intent='place';plan.anchor=namedDining+(container?'（'+container+'）':'');plan.clarification=null;}
  plan=bindEditTask(input,plan);
  const ordinal=input.question.match(/第([一二三四五六1-6])(?:个|家|间)/),booking=/预约|预订|订位|订座|排队/.test(input.question);
  let placeQuestion=input.question;
  if(ordinal&&booking){const index='一二三四五六'.includes(ordinal[1])?'一二三四五六'.indexOf(ordinal[1]):Number(ordinal[1])-1,ref=input.recent_places?.[index];
    if(ref){const actual=await detail(ref.provider_id);if(actual){selected=actual;plan.intent='place';plan.anchor=actual.name;plan.operation='reorder';plan.clarification=null;placeQuestion=input.question.replace(ordinal[0],actual.name);}}
  }else if(plan.intent==='place'&&/^(是的|对|嗯|没错|是这家)[。！! ]*$/.test(input.question)&&plan.resolved_question)placeQuestion=plan.resolved_question;
  // A semantic edit cannot be dispatched as a read-only place question just because
  // the preceding turn discussed that place. Missing parameters are checked by Planner.
  const mode=requestedMode(input.question);
  const editIntent=isEditRequest(input.question)||plan.explicit_change===true;
  const readQuestion=/怎么去|怎么过去|怎么走|查路线|附近|周边|推荐|找.{0,8}家|有什么|特色|营业|开放|门票|预约|订位|大概.{0,4}(多久|多长)/.test(input.question);
  if(!editIntent&&(readQuestion||['place','discover','navigate'].includes(plan.intent))) {
    plan.operation='reorder';plan.target=null;plan.new_place=null;plan.first_stop=null;
    if(plan.intent==='optimize')plan.intent=/怎么去|怎么过去|怎么走|查路线/.test(input.question)?'navigate':/附近|周边|推荐|找.{0,8}家/.test(input.question)?'discover':'place';
  }
  if(plan.intent==='navigate') { plan.operation='reorder';if(mode)plan.mode=mode; }
  const stay=durationRequest(input.question);
  if(stay&&!['add','replace'].includes(plan.operation)&&!/怎么去|怎么过去|查路线|如何到|怎么走/.test(input.question)) {
    const named=input.trip.activities.filter(a=>a.day===plan.day&&input.question.includes(input.trip.place_refs[a.place].name));
    const scoped=input.trip.activities.find(a=>a.id===input.scope.activity_id)||input.trip.activities.find(a=>a.day===plan.day&&input.trip.place_refs[a.place].providerId===input.scope.place_id);
    if(named.length===1||scoped||plan.operation==='duration') {plan.operation='duration';plan.intent='optimize';plan.target=named.length===1?input.trip.place_refs[named[0].place].name:plan.target|| (scoped?input.trip.place_refs[scoped.place].name:null);plan.minutes=stay.minutes;}
  }
  if(!['clarify','navigate'].includes(plan.intent)&&['add','replace','duration'].includes(plan.operation))plan.intent='optimize';
  run.classify(plan.intent,{research:suppliersEnabled&&['discover','place'].includes(plan.intent)});
  input={...input,memory:{...input.memory,items:input.memory.items.filter(x=>matchesScope(x,plan.day))}};
  if(plan.intent==='discover')plan.keyword=plan.keyword.replaceAll(plan.anchor||'\u0000','').replace(/正餐|茶馆|茶艺馆|餐厅|餐馆|餐饮|景区|附近|里面|周边|推荐|值得去/g,'').trim();
  if(['optimize','navigate'].includes(plan.intent))run.setRoute(plan.intent==='optimize'?'deep:itinerary':'standard:navigation');
  const finish=result=>complete({...result,task:{...plan,...result.task}});
  if(plan.intent==='clarify')return finish(reply(plan.clarification||'你想从哪里出发？可以输入地点名称。'));
  const researchOptions={...options,run,signal:run.signal,report:run.report,providerFetch,
    webFetch:(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{run.usage.web_calls++;return (options.webFetch||fetch)(url,{...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])});})};
  const researchTask=extra=>({question:placeQuestion,city:plan.city||input.trip.city,party_size:input.trip.party,visit_date:(input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1])?.date,intent:plan.intent,scope:plan.scope,answer_kind:plan.answer_kind,topics:plan.topics,kinds:plan.kinds,keyword:plan.keyword,budget:plan.budget??null,exclude_terms:plan.exclude_terms,exclude_ids:plan.change_choices?input.exclude_ids:[],excluded_places:plan.change_choices?input.recent_places.filter(p=>input.exclude_ids.includes(p.provider_id)):[],history:input.memory.history,preferences:input.memory.items.filter(x=>x.active!==false).map(({key,value,text,scope,currency,amount_scope,includes})=>({key,value,text,scope,currency,amount_scope,includes})),...extra});
  if(plan.intent==='discover'&&plan.scope==='city') {
    const result=await answerEvidenceTask(researchTask({}),env,researchOptions);
    return finish(result);
  }
  if(plan.intent==='optimize') {
    if(input.trip.route_source==='fixture')return finish(reply('先把示例另存为你的旅行并核对地点，我就能按真实路线帮你调整。'));
    const resolveRequested=name=>resolveRequestedPlace(name,{search:text=>run.tool('resolve_requested_place',{city:input.trip.city,text},()=>resolve_places({city:input.trip.city,text},env,providerFetch),'已查找你指定的地点'),detail});
    return finish(await planTripChange(input,plan,env,run,{providerFetch,detail,resolveRequested}));
  }
  let anchor=selected;
  const strictResearchIdentity=suppliersEnabled&&['place','discover'].includes(plan.intent);
  if(plan.anchor && (!anchor || (strictResearchIdentity?plan.anchor!==anchor.name:narrowName(plan.anchor)!==narrowName(anchor.name)))) {
    const found=await resolveNamed(plan.anchor,input,env,run,providerFetch,{strict:suppliersEnabled&&['place','discover'].includes(plan.intent)});
    if(!found.place){
      // Read-only research can use the user's named entity without asserting an
      // Amap identity. Text discovery inside a named area is also read-only;
      // ambiguous map candidates never become navigation or itinerary actions.
      if(suppliersEnabled&&(plan.intent==='place'||plan.intent==='discover'&&(plan.scope==='inside'||!found.candidates?.length))) return finish(await answerEvidenceTask(researchTask({entity:{name:plan.anchor},scope:plan.intent==='place'?'place':plan.scope}),env,{...researchOptions,
        ...(plan.intent==='discover'&&plan.scope==='inside'?{resolvedAreaCandidates:found.candidates||[]}:{}),
        baseEvidence:{place:null,candidates:[],sources:[],errors:[{stage:'place_identity',code:found.candidates?.length?'ambiguous':'unavailable'}]}}));
      return finish(reply('你指的是哪一个地点？点开卡片核对分店后继续。',{blocks:found.candidates?.length?[{type:'places',places:found.candidates}]:[]}));
    }
    anchor=await detail(found.place.provider_id)||found.place;
  }
  if(plan.intent==='navigate') {
    const from=plan.origin?await resolveNamed(plan.origin,input,env,run,providerFetch):{place:anchor};
    const to=input.selected_destination?{place:await detail(input.selected_destination)}:await resolveNamed(plan.destination,input,env,run,providerFetch);
    if(!from.place||!to.place) {
      const candidates=from.place?to.candidates:from.candidates;
      return finish(reply(!from.place?'你从哪里出发？输入起点名称，我会给出具体乘车步骤。':'你想去哪个分店或景区？先确认终点。',{blocks:candidates?.length?[{type:'places',places:candidates}]:[]}));
    }
    if(from.place.provider_id===to.place.provider_id||point(from.place)===point(to.place))return finish(reply('起点和终点是同一位置，请选择另一个出发地点。'));
    if(!mode&&!/^(步行|骑行|公交|地铁|打车|驾车)$/.test(input.question.trim()))return finish(reply('从'+from.place.name+'到'+to.place.name+'，你想步行、骑行、公交地铁还是打车？也可以点击地点卡片的“查路线”选择。'));
    const d=input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1];
    const originActivity=input.trip.activities.find(a=>a.day===plan.day&&input.trip.place_refs[a.place].providerId===from.place.provider_id);
    const depart=originActivity?.planned_start!=null?originActivity.planned_start+originActivity.duration:originActivity?.arrangement?originActivity.arrangement.event_time+originActivity.duration:d.start;
    if(['transit','subway'].includes(plan.mode)&&(!Number.isInteger(depart)||depart>=1440))return finish(reply('公交地铁需要出发时间。请点击“查路线”确认日期和时间后查询。'));
    const departure=Number.isInteger(depart)&&depart<1440?d.date+'T'+String(Math.floor(depart/60)).padStart(2,'0')+':'+String(depart%60).padStart(2,'0')+':00+08:00':null;
    const query={city:input.trip.city,city_code:from.place.city_code,origin:point(from.place),destination:point(to.place),coordinate_system:'GCJ-02',mode:plan.mode,departure_at:departure};
    const routes=await run.tool('get_routes',query,()=>get_routes(query,env,providerFetch),'已核对起终点与路线');
    const route=routes.alternatives?.find(r=>r.minutes!==null);
    if(!route)return finish(reply('这次未能查到可用路线。起终点已确认，可以先打开高德查看。',{sources:[{id:'navigation',label:'打开高德导航',url:navigationUrl(from.place,to.place,plan.mode)}]}));
    return finish(reply(`从${from.place.name}到${to.place.name}，${plan.mode==='walking'?'步行':'按以下路线'}约 ${route.minutes} 分钟。`,{blocks:[{type:'route',from:from.place,to:to.place,route,navigation_url:navigationUrl(from.place,to.place,plan.mode)}],sources:[{id:'route',label:'高德路线 · '+d.date,url:navigationUrl(from.place,to.place,plan.mode)}]}));
  }
  if(!anchor)return finish(reply('想了解哪个景区或哪一带？给我一个地点名称，就能继续帮你找。'));
  if(plan.intent==='place'&&suppliersEnabled) return finish(await answerEvidenceTask(researchTask({place:anchor,entity:{provider_id:anchor.provider_id,name:anchor.name},scope:'place'}),env,researchOptions));
  if(plan.intent==='place') {
    const result=await answerPlaceQuestion({city:input.trip.city,provider_id:anchor.provider_id,visit_date:input.trip.days[input.day-1].date,question:placeQuestion,history:input.memory.history.slice(-6)},env,{...options,providerFetch,modelFetch:(url,opts)=>run.modelTransport('place_researcher',url,opts),webFetch:(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{run.usage.web_calls++;return (options.webFetch||fetch)(url,{...opts,signal:run.signal});}),signal:run.signal,report:run.report});
    run.trace.push(...(result.trace?.tools||[]).map(t=>({...t,legacy_tool:true})));run.usage.tool_calls+=result.trace?.tools?.length||0;run.check();
    return finish(reply(result.answer,{sources:result.sources,blocks:[...(result.recommendations?.length?[{type:'places',places:result.recommendations}]:[]),...(result.phone?[{type:'contact',name:anchor.name,phone:result.phone}]:[])],legacy_observability:result.trace}));
  }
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
  const written=await run.model('researcher',{question:input.question,conditions:plan,anchor:compactPlace(anchor),candidates:found.candidates.map(compactPlace)});
  const selections=Array.isArray(written.selected)?written.selected:[];
  const ordered=selections.map(s=>{const p=found.candidates.find(p=>p.provider_id===s.id);return p?{...p,reason:typeof s.reason==='string'?s.reason:''}:null;}).filter(Boolean);
  const seen=new Set(),unique=[...ordered,...found.candidates].filter(p=>{if(seen.has(p.provider_id))return false;seen.add(p.provider_id);return true;});
  const intro=(typeof written.answer==='string'?written.answer:typeof written.intro==='string'?written.intro:'这几处值得比较，按你的偏好选一处。')+(typeof written.tip==='string'&&written.tip.trim()?'\n\n**小贴士**\n'+written.tip:'');
  return finish(reply(intro,{blocks:[{type:'places',places:unique}],anchor:{id:anchor.provider_id,name:anchor.name},sources:unique.map(p=>({id:p.source_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}))}));
}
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
  for(const code of ['RUN_BUDGET','TOOL_LOOP_LIMIT','MAP_LOOP_LIMIT','MODEL_NETWORK','MODEL_HTTP','PROVIDER_RATE_LIMIT','FINAL_ANSWER_EMPTY','MODEL_RESPONSE_INTERRUPTED','MODEL_LOOP_LIMIT'])codes.add(code);
  const details=error?.name==='TimeoutError'?{code:'RUN_TIMEOUT'}:codes.has(error?.code)?{code:error.code}:{};
  const diagnostics=error?.diagnostics;
  if(details.code==='COORDINATOR_SCHEMA'&&diagnostics?.stage==='coordinator'&&diagnostics.reason==='TASK_SCHEMA'&&Array.isArray(diagnostics.fields)){
    const fields=diagnostics.fields.filter(value=>{if(typeof value!=='string')return false;const [path,code,...extra]=value.split(':');return !extra.length&&Object.values(z.ZodIssueCode).includes(code)&&(path==='$'||Object.hasOwn(taskSchema.shape,path.split('.')[0])&&path.split('.').slice(1).every(part=>/^\d+$/.test(part)));});
    details.diagnostics={stage:'coordinator',reason:'TASK_SCHEMA',fields};
  }
  if(details.code==='WRITER_REVIEW_FAILED'&&diagnostics?.stage==='answer_review'&&reasons.has(diagnostics.reason)&&/^answer-evidence-review\/\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(diagnostics.version||''))details.diagnostics={stage:diagnostics.stage,reason:diagnostics.reason,version:diagnostics.version};
  return details;
}
export async function handleTravelAssistantRequest(request,env,options={}) {
  const url=new URL(request.url);if(!['/api/assistant','/api/assistant/accept'].includes(url.pathname))return null;
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const fail=(status,message,details={})=>Response.json({ok:false,message,...details},{status,headers});
  if(request.method!=='POST')return fail(405,'请使用 POST');
  if(request.headers.get('Sec-Fetch-Site')==='cross-site'||request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail(403,'请从本应用打开旅行助手');
  const ip=request.headers.get('CF-Connecting-IP')||'local',now=Date.now(),recent=limits.get(ip)||[];
  const times=recent.filter(t=>now-t<60000);if(times.length>=12)return fail(429,'提问较快，请稍候再试');
  times.push(now);if(limits.size>1000)limits.clear();limits.set(ip,times);
  let raw;try{const text=await request.text();if(text.length>512000)return fail(413,'旅行内容过长，请缩小范围');raw=JSON.parse(text);}catch{return fail(400,'无法读取这次问题');}
  if(url.pathname.endsWith('/accept')) {
    try{return Response.json(await acceptTripProposal(raw,env),{headers});}catch(e){return fail(409,e.message);}
  }
  const parsed=inputSchema.safeParse(raw);if(!parsed.success)return fail(400,'请重新打开当前旅行后提问');
  const input=parsed.data;
  if(!input.trip.days.some(d=>d.day===input.day))return fail(400,'当前旅行没有这一天');
  const evidenceSession=options.evidenceSession||openEvidenceSession({token:input.evidence_session,tripId:input.trip.id,conversationId:input.conversation_id||input.trip.id});
  options={...options,evidenceSession};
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
