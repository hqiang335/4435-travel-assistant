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
import {resolveRequestedPlace,requestedPlaceName} from './place-identity.mjs';

const nullableText=z.string().max(120).nullable().optional();
const taskSchema=z.object({city:z.string().trim().min(1).max(30).optional(),answer_kind:z.enum(['brief','recommendations','guide','policy','dishes']).optional(),topics:z.array(z.string().max(80)).max(12).default([]),intent:z.enum(['discover','navigate','optimize','place','clarify']),day:z.number().int().min(1).max(14).default(1),anchor:nullableText,
  kinds:z.array(z.enum(['restaurant','tea','cafe','visit','food'])).max(2).default(['visit']),scope:z.enum(['city','inside','nearby','along_route']).default('nearby'),keyword:z.string().max(80).default(''),
  budget:z.number().min(0).max(10000).nullable().optional(),exclude_terms:z.array(z.string().max(30)).max(12).default([]),change_choices:z.boolean().default(false),
  origin:nullableText,destination:nullableText,mode:z.enum(['walking','transit','subway','driving']).default('walking'),operation:z.enum(['reorder','duration','add','replace']).default('reorder'),target:nullableText,new_place:nullableText,first_stop:nullableText,minutes:z.number().int().min(15).max(600).nullable().optional(),clarification:nullableText,resolved_question:z.string().max(1000).nullable().optional()});
const inputSchema=z.object({question:z.string().trim().min(1).max(1000),trip:z.unknown().refine(isTrip),day:z.number().int().min(1).max(14),scope:z.object({type:z.enum(['trip','day','place']),day:z.number().optional(),place_id:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional(),name:z.string().max(100).optional()}),
  memory:z.object({revision:z.number().int().min(0),items:z.array(z.unknown()).max(100),summary:z.array(z.unknown()).max(40),summary_state:z.unknown().optional(),history:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().max(2500),scope:z.unknown().optional()})).max(12)}),
  previous:z.unknown().optional(),recent_places:z.array(z.object({provider_id:z.string().regex(/^[A-Z0-9]{5,32}$/i),name:z.string().max(120)})).max(6).default([]),exclude_ids:z.array(z.string().regex(/^[A-Z0-9]{5,32}$/i)).max(30).default([]),selected_destination:z.string().regex(/^[A-Z0-9]{5,32}$/i).optional()});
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
  const run=createRuntime(env,options),providerFetch=(url,opts)=> {
    const bound={...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])};
    if(options.providerFetch){run.providerAttempt({path:new URL(url).pathname,attempt:1});return options.providerFetch(url,bound);}
    return amapFetch(url,{...bound,onAttempt:run.providerAttempt});
  };
  const detail=id=>run.tool('get_place_details',{city:input.trip.city,provider_id:id},()=>get_place_details({city:input.trip.city,provider_id:id},env,providerFetch)).then(r=>r.ok?r.place:null);
  let selected=input.scope.place_id?await detail(input.scope.place_id):null;
  run.report('正在理解这次旅行安排');
  const matchesScope=(x,day=null)=>x?.scope&&(x.scope.type==='global'||x.scope.type==='city'&&x.scope.city===input.trip.city||x.scope.trip_id===input.trip.id&&(x.scope.type!=='party'||x.scope.party===input.trip.party)&&(day===null||x.scope.type!=='day'||x.scope.day===day)&&(x.scope.type!=='place'||x.scope.place_id===input.scope.place_id));
  const relevantMemory={...input.memory,items:input.memory.items.filter(x=>matchesScope(x))};
  if(relevantMemory.summary_state?.decisions)relevantMemory.summary_state={...relevantMemory.summary_state,decisions:relevantMemory.summary_state.decisions.filter(d=>input.trip.accepted_proposals?.includes(d.proposal_id))};
  const rawPlan=await run.model('coordinator',{question:input.question,trip:contextTrip(input.trip),active_day:input.day,selected: selected?compactPlace(selected):null,recent_places:input.recent_places||[],memory:relevantMemory,previous_task:input.previous||null});
  for(const [key,value] of Object.entries({day:input.day,kinds:['visit'],scope:'nearby',keyword:'',exclude_terms:[],change_choices:false,mode:'walking',operation:'reorder'}))if(rawPlan[key]==null)rawPlan[key]=value;
  const parsedPlan=taskSchema.safeParse(rawPlan);
  if(!parsedPlan.success)throw Error('这次没有准确理解你的要求，请换个说法或指出具体地点');
  const plan=parsedPlan.data;
  const wholeCity=/全城|整个城市|全成都|整个成都/.test(input.question)||input.question.includes(input.trip.city.replace(/市$/,''))&&/最佳餐厅|最推荐的餐厅|餐厅推荐|最好的餐厅/.test(input.question);
  if(wholeCity&&['discover','clarify'].includes(plan.intent)&&/餐|吃|火锅|茶馆|咖啡/.test(input.question)){plan.intent='discover';plan.scope='city';plan.anchor=null;plan.clarification=null;if(!plan.kinds.length||plan.kinds.every(k=>k==='visit'))plan.kinds=['restaurant'];}
  if(/旅行指南|游玩攻略|游览攻略/.test(input.question)&&plan.intent==='discover'&&plan.anchor){plan.intent='place';plan.answer_kind='guide';}
  if(plan.scope==='city'&&plan.intent==='discover')plan.anchor=null;
  const suppliersEnabled=hasSupplierResearch(env,options);
  if(['add','replace'].includes(plan.operation))plan.new_place=requestedPlaceName(input.question)||plan.new_place;
  const ordinal=input.question.match(/第([一二三四五六1-6])(?:个|家|间)/),booking=/预约|预订|订位|订座|排队/.test(input.question);
  let placeQuestion=input.question;
  if(ordinal&&booking){const index='一二三四五六'.includes(ordinal[1])?'一二三四五六'.indexOf(ordinal[1]):Number(ordinal[1])-1,ref=input.recent_places?.[index];
    if(ref){const actual=await detail(ref.provider_id);if(actual){selected=actual;plan.intent='place';plan.anchor=actual.name;plan.operation='reorder';plan.clarification=null;placeQuestion=input.question.replace(ordinal[0],actual.name);}}
  }else if(plan.intent==='place'&&/^(是的|对|嗯|没错|是这家)[。！! ]*$/.test(input.question)&&plan.resolved_question)placeQuestion=plan.resolved_question;
  // A semantic edit cannot be dispatched as a read-only place question just because
  // the preceding turn discussed that place. Missing parameters are checked by Planner.
  if(plan.intent!=='clarify'&&['add','replace','duration'].includes(plan.operation))plan.intent='optimize';
  run.classify(plan.intent,{research:suppliersEnabled&&['discover','place'].includes(plan.intent)});
  input={...input,memory:{...input.memory,items:input.memory.items.filter(x=>matchesScope(x,plan.day))}};
  if(plan.intent==='discover')plan.keyword=plan.keyword.replaceAll(plan.anchor||'\u0000','').replace(/正餐|茶馆|茶艺馆|餐厅|餐馆|餐饮|景区|附近|里面|周边|推荐|值得去/g,'').trim();
  const finish=result=>({...result,task:plan,observability:run.finish(),memory_revision:input.memory.revision});
  if(plan.intent==='clarify')return finish(reply(plan.clarification||'你想从哪里出发？可以输入地点名称。'));
  const researchOptions={...options,run,signal:run.signal,report:run.report,providerFetch,
    webFetch:(url,opts)=>run.tool('research_web',{host:new URL(url).hostname},()=>{run.usage.web_calls++;return (options.webFetch||fetch)(url,{...opts,signal:AbortSignal.any([opts?.signal||run.signal,run.signal])});})};
  const researchTask=extra=>({question:placeQuestion,city:plan.city||input.trip.city,visit_date:(input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1])?.date,intent:plan.intent,scope:plan.scope,answer_kind:plan.answer_kind,topics:plan.topics,kinds:plan.kinds,keyword:plan.keyword,budget:plan.budget??null,exclude_terms:plan.exclude_terms,exclude_ids:plan.change_choices?input.exclude_ids:[],excluded_places:plan.change_choices?input.recent_places.filter(p=>input.exclude_ids.includes(p.provider_id)):[],history:input.memory.history,preferences:input.memory.items.filter(x=>x.active!==false).map(({key,value,text,scope,currency,amount_scope,includes})=>({key,value,text,scope,currency,amount_scope,includes})),...extra});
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
      // Amap identity. Navigation/discovery actions still require a chosen place.
      if(suppliersEnabled&&(plan.intent==='place'||plan.intent==='discover'&&!found.candidates?.length)) return finish(await answerEvidenceTask(researchTask({entity:{name:plan.anchor},scope:plan.intent==='place'?'place':plan.scope}),env,{...researchOptions,baseEvidence:{place:null,candidates:[],sources:[],errors:[{stage:'place_identity',code:found.candidates?.length?'ambiguous':'unavailable'}]}}));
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
    const d=input.trip.days.find(d=>d.day===plan.day)||input.trip.days[input.day-1];
    const departure=d.date+'T'+String(Math.floor(d.start/60)).padStart(2,'0')+':'+String(d.start%60).padStart(2,'0')+':00+08:00';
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
export async function handleTravelAssistantRequest(request,env,options={}) {
  const url=new URL(request.url);if(!['/api/assistant','/api/assistant/accept'].includes(url.pathname))return null;
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  const fail=(status,message)=>Response.json({ok:false,message},{status,headers});
  if(request.method!=='POST')return fail(405,'请使用 POST');
  if(request.headers.get('Sec-Fetch-Site')==='cross-site'||request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return fail(403,'请从本应用打开旅行助手');
  const ip=request.headers.get('CF-Connecting-IP')||'local',now=Date.now(),recent=limits.get(ip)||[];
  const times=recent.filter(t=>now-t<60000);if(times.length>=12)return fail(429,'提问较快，请稍候再试');
  times.push(now);if(limits.size>1000)limits.clear();limits.set(ip,times);
  let raw;try{const text=await request.text();if(text.length>96000)return fail(413,'旅行内容过长，请缩小范围');raw=JSON.parse(text);}catch{return fail(400,'无法读取这次问题');}
  if(url.pathname.endsWith('/accept')) {
    try{return Response.json(await acceptTripProposal(raw,env),{headers});}catch(e){return fail(409,e.message);}
  }
  const parsed=inputSchema.safeParse(raw);if(!parsed.success)return fail(400,'请重新打开当前旅行后提问');
  const input=parsed.data;
  if(!input.trip.days.some(d=>d.day===input.day))return fail(400,'当前旅行没有这一天');
  if(!request.headers.get('Accept')?.includes('application/x-ndjson')) {
    try{return Response.json(await answerTravelQuestion(input,env,{...options,signal:request.signal}),{headers});}catch(e){return fail(502,e.name==='TimeoutError'?'本次查询时间较长，请重试；行程没有改变':e.message);}
  }
  const encoder=new TextEncoder(),cancel=new AbortController(),signal=AbortSignal.any([request.signal,cancel.signal]);
  const stream=new ReadableStream({async start(controller){
    const send=event=>{if(signal.aborted)return;try{controller.enqueue(encoder.encode(JSON.stringify(event)+'\n'));}catch{/* disconnected */}};
    try{const result=await answerTravelQuestion(input,env,{...options,signal,report:label=>send({type:'progress',label})});send({type:'result',result});}
    catch(e){send({type:'error',message:e.name==='TimeoutError'?'这次查询超时，原行程保留。可以重试或缩小问题。':e.name==='AbortError'?'已停止这次查询':e.message});}
    finally{try{controller.close();}catch{/* disconnected */}}
  },cancel(){cancel.abort();}});
  return new Response(stream,{headers:{...headers,'Content-Type':'application/x-ndjson; charset=utf-8'}});
}
