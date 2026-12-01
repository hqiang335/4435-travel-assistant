import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import {researchVisitPlan,blankBrief} from './itinerary-research.mjs';
import {answerVenueRecommendations} from './venue-recommendations.mjs';
import {belonging,createPlaceDiscovery,matchesKind,metersBetween} from './place-discovery.mjs';
import {protectedActivity,planTripChange} from './trip-planner.mjs';
import {mergeLocalDraft} from './local-adjustment.mjs';
import {describeDaySchedule} from './day-transport.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {effectivePreferences} from '../public/demo/preference-records.js';

const isVisit=a=>!['stay','meal'].includes(a.visit_kind)&&!a.done;
const choose=(items,pick)=>items.find(x=>x.id===pick);
const sourceFor=p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)});
const response=answer=>({ok:true,answer,sources:[],blocks:[]});

export async function researchDayDurations(input,day,question,env,options){
  const {trip}=input;
  const spec=trip.activities.filter(a=>a.day===day&&isVisit(a)).map(a=>({id:a.id,name:trip.place_refs[a.place].name,day,minutes:a.duration,
    estimate:!protectedActivity(a,trip)&&(!a.duration_source||['default','suggested','guide'].includes(a.duration_source))}));
  if(!spec.some(v=>v.estimate))return blankBrief();
  return researchVisitPlan({...input,question},[day],spec,env,{...options,supplierProviders:['flyai']});
}

async function selectVenue({host,kinds,scope,need,budget,mealOnly,cuisine,preferences},input,env,options) {
  const {run,detail,providerFetch}=options;
  const anchor=await detail(input.trip.place_refs[host.place].providerId);
  if(!anchor?.location)return null;
  const near=scope==='nearby';
  const query=near?'请按与景点入口的距离，推荐两家适合午餐、能够坐下来慢慢吃的附近餐馆。':
    '请找景区内部可以坐下来休息的茶馆或茶座，逐店给出园内位置依据。';
  const task={intent:'discover',question:query+'游客要求：'+need,traveler_request:input.question,
    city:input.trip.city,visit_date:input.trip.days[host.day-1].date,kinds,scope,budget,entity:anchor,preferences,requested_count:2};
  const result=await answerVenueRecommendations(task,'meituan',env,{...options,run:{...run,publish(){}},resolveVenueAnchor:async()=>anchor,supplierTimeoutMs:45000});
  function rank(places){
    return places.flatMap(p=>{
      const distance=metersBetween(p,anchor);
      if(!Number.isFinite(distance)||!kinds.some(kind=>matchesKind(p,kind))||budget!=null&&(!Number.isFinite(p.average_spend)||p.average_spend>budget))return [];
      if(near?distance>1500:p.relation?.kind!=='inside')return [];
      return [{place:p,distance}];
    }).sort((a,b)=>a.distance-b.distance);
  }
  const matched=rank(result.blocks.find(b=>b.type==='places')?.places||[]);
  if(!near){
    for(const candidate of matched){
      const place=await detail(candidate.place.provider_id);
      if(place&&kinds.some(k=>matchesKind(place,k))&&belonging(place,anchor).kind==='inside')return {...candidate,place,provider:'美团推荐、高德园内地点'};
    }
  }else if(matched.length)return {...matched[0],provider:'美团推荐、高德定位'};
  // The map can independently identify a nearby lunch or an on-site tea room.
  // A category search cannot substantiate a special dietary requirement.
  const names=result.blocks.find(b=>b.type==='venue_source')?.venues||[];
  if(!near&&names.length)options.restLeads?.push(...names.slice(0,2));
  if(near&&!mealOnly&&!cuisine)return null;
  if(!near){
    for(const child of (anchor.children||[]).filter(p=>kinds.some(k=>matchesKind(p,k))).slice(0,3)){
      const place=await detail(child.provider_id);
      if(place&&kinds.some(k=>matchesKind(place,k))&&belonging(place,anchor).kind==='inside')return {place,distance:metersBetween(place,anchor),provider:'高德园内子地点'};
    }
  }
  const map=createPlaceDiscovery(env,{providerFetch,signal:run.signal});
  const found=await run.tool('paced_venue_search',{anchor:anchor.name,scope,kinds,budget},()=>map.search({city:input.trip.city,
    anchor,scope,kinds,budget,...(near&&cuisine&&{keyword:cuisine}),radius:near?1200:1500}));
  for(const candidate of rank(found.candidates)){
    if(near){
      const p=candidate.place;
      if(!cuisine||[p.name,p.category,p.tags].some(label=>label?.includes(cuisine)))return {...candidate,provider:'高德地点资料'};
      continue;
    }
    const place=await detail(candidate.place.provider_id);
    if(place&&kinds.some(k=>matchesKind(place,k))&&belonging(place,anchor).kind==='inside')
      return {...candidate,place,provider:'高德园内地点'};
  }
  return null;
}

export const pacedDayGraph = new StateGraph(Annotation.Root({
  day: Annotation(), guide: Annotation(), lunch: Annotation(), tea: Annotation(), result: Annotation(),
}))
  .addNode('visit_durations', async (_, config) => ({ guide: await config.context.turn().durations() }))
  .addNode('nearby_lunch', async (_, config) => ({ lunch: await config.context.turn().lunch() }))
  .addNode('inside_rest', async (_, config) => ({ tea: await config.context.turn().rest() }))
  .addNode('schedule_and_review', async (evidence, config) => ({ result: await config.context.turn().schedule(evidence) }))
  .addEdge(START, 'visit_durations')
  .addEdge(START, 'nearby_lunch')
  .addEdge(START, 'inside_rest')
  .addEdge(['visit_durations', 'nearby_lunch', 'inside_rest'], 'schedule_and_review')
  .addEdge('schedule_and_review', END)
  .compile({ name:'paced_day' });

export async function planPacedDay(input,outcome,env,options) {
  const {run,state,detail,providerFetch}=options,{trip}=input,{day}=outcome;
  const rows=trip.activities.filter(a=>a.day===day),visits=rows.filter(isVisit);
  if(!visits.length)return response('这一天还没有可调整游览节奏的景点，请先选定想去的地点。');
  run.planCapacity(rows.length,1);
  const preferences=effectivePreferences(input.memory.items.filter(m=>m.scope?.type!=='day'||m.scope.day===day));
  const existingLunch=rows.find(a=>a.meal_period==='lunch');
  const lunchHost=choose(visits,outcome.lunch_host)||rows.find(a=>a.meal_breaks?.some(b=>b.meal==='lunch'))||visits[0];
  const later=visits.slice(visits.indexOf(lunchHost)+1);
  const restHost=choose(visits,outcome.rest_host)||later.find(a=>!protectedActivity(a,trip))||visits.findLast(a=>!protectedActivity(a,trip))||visits.at(-1);
  const budget=outcome.meal_budget??preferences.findLast(m=>m.key==='dining_budget'&&m.amount_scope==='per_person'&&
    (m.period==='meal'||/每(?:一)?[餐顿]/u.test(m.original||m.text)))?.value??trip.meal_budget_per_person??null;
  const safe=async(task,fallback)=>{
    try{return await task();}catch(error){run.signal.throwIfAborted();run.trace.push({stage:'paced_research_gap',reason:error.code||error.name});return fallback;}
  };
  const wantsShop=outcome.lunch==='choose'&&!existingLunch;
  const wantsTea=outcome.rest&&/茶|咖啡|tea|café|coffee/iu.test(outcome.rest);
  const restLeads=[];
  const foodPrefs=preferences.filter(m=>['taste','exclude_food','dietary','cuisine','food_allergy'].includes(m.key));
  // A map category can establish a clearly named cuisine. It cannot infer
  // an allergy accommodation, ingredients, or a compound dietary requirement.
  const cuisine=typeof outcome.food_constraint==='string'&&/^[\p{Script=Han}]{1,4}(?:菜|料理|火锅)$/u.test(outcome.food_constraint)&&
    foodPrefs.every(m=>m.key==='taste'&&m.value===outcome.food_constraint)?outcome.food_constraint:null;
  const lookup=(host,kinds,scope,need,limit)=>selectVenue({host,kinds,scope,need,budget:limit,
    mealOnly:!outcome.food_constraint&&!foodPrefs.length,cuisine,preferences},input,env,{...options,restLeads});
  async function findLunch(){
    const hosts=!outcome.lunch_host&&later.length?[lunchHost,later[0]]:[lunchHost];
    const need=[...new Set([outcome.companions,outcome.pace,outcome.lunch_quote,outcome.food_constraint].filter(Boolean))].join('。');
    for(const host of hosts){
      const choice=await safe(()=>lookup(host,['restaurant'],'nearby',need,budget),null);
      if(choice)return {...choice,host};
    }
    return null;
  }
  const turn = {
    durations: () => safe(() => researchDayDurations(input,day,[...new Set([outcome.companions,outcome.pace].filter(Boolean))].join('。'),env,
      {...options,separateRest:!!outcome.rest}),blankBrief()),
    lunch: () => wantsShop ? findLunch() : null,
    rest: () => wantsTea ? safe(()=>lookup(restHost,['tea','cafe'],'inside',outcome.rest,null),null) : null,
    schedule,
  };
  return (await pacedDayGraph.invoke({day}, {context:{turn:()=>turn},signal:run.signal})).result;

  async function schedule({ guide, lunch, tea }) {
    run.setRoute('planner:paced_day');
    const changes=guide.updates.map(s=>({action:'update',activity_id:s.id,minutes:s.minutes,estimated:true}));
    const notes=[];
    const captions=guide.updates.map(s=>trip.place_refs[visits.find(v=>v.id===s.id).place].name+' '+s.minutes+' 分钟');
    if(captions.length)notes.push('按这次查到的游览时长给同行者留出慢走的时间：'+captions.join('、')+'。');
    const unknown=visits.filter(v=>!protectedActivity(v,trip)&&(!v.duration_source||v.duration_source==='default')&&!guide.updates.some(u=>u.id===v.id));
    if(unknown.length)notes.push(unknown.map(v=>trip.place_refs[v.place].name).join('、')+'尚未取得能对应到本站的时长依据，暂时沿用原卡时间。');
    if(outcome.lunch&&!existingLunch){
      const settings={meal:'lunch',after_activity_id:lunchHost.id,minutes:75,not_before:'11:30',...(budget>0&&{budget_per_person:budget})};
      changes.push(lunch?{...settings,action:'add',key:'lunch-'+day,new_place_id:lunch.place.provider_id,estimated:true}:{...settings,action:'reserve'});
      if(lunch)notes.push('午餐安排在'+lunch.place.name+'，距离'+trip.place_refs[lunch.host.place].name+'地图定位点直线约 '+lunch.distance+' 米。75 分钟含用餐和餐后小坐。');
      else if(wantsShop)notes.push('还没有核到满足要求的附近餐馆，先预留 75 分钟午餐和休息。');
    }else if(outcome.lunch&&existingLunch&&!protectedActivity(existingLunch,trip)&&existingLunch.duration_source!=='manual'&&existingLunch.duration<75){
      changes.push({action:'update',activity_id:existingLunch.id,minutes:75,estimated:true});
    }
    if(outcome.rest){
      if(protectedActivity(restHost,trip))return response(trip.place_refs[restHost.place].name+'的游览时段已经固定。请指定可留出下午休息的一站，或调整该站固定时段。');
      changes.push({action:'reserve',meal:'rest',after_activity_id:restHost.id,minutes:30,not_before:'13:00',...(tea&&{venue:tea.place.name,venue_id:tea.place.provider_id})});
      notes.push('下午在'+trip.place_refs[restHost.place].name+'留 30 分钟坐下休息。'+(tea?'已核对园内地点：'+tea.place.name+'，座位以到场为准。':wantsTea?(restLeads.length?'美团提到'+restLeads.join('、')+'，具体园内位置尚待确认。':'具体茶座的园内位置尚待确认。')+'休息时间已单独预留。':''));
    }
    if(!changes.length)return response(notes.join('\n\n')||'现有活动的时长已手动安排或固定。请指定可以调整的站点。');
    const edit={day,changes},draft=mergeLocalDraft(null,edit,trip);
    run.trace.push({stage:'paced_day_plan',day,visits:guide.updates.map(({id,minutes,source})=>({id,minutes,source})),
      lunch:lunch?.place.name||outcome.lunch,rest:outcome.rest?{host:restHost.id,venue:tea?.place.name||null}:null});
    const result=await planTripChange(input,{operation:'local',day,local_draft:draft,patch:edit,preview_notes:notes},env,run,{detail,providerFetch});
    state.draft=draft;
    const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;
    if(!proposal){
      state.pending={status:'conflict',operation:'local',base_version:trip.version,memory_revision:input.memory.revision};
      return {...result,answer:'这版尚未生成可接受的时间表。'+result.answer, sources:guide.sources};
    }
    const last=proposal.after.at(-1),first=proposal.after[0];
    if(first?.start!=null&&last?.departure!=null&&last.departure-first.start>=480)
      notes.push('三站都保留时，全天从 '+first.time.split('–')[0]+' 到 '+String(Math.floor(last.departure/60)).padStart(2,'0')+':'+String(last.departure%60).padStart(2,'0')+'，已计入接驳和坐下休息的时间。');
    const sources=[...guide.sources,...[lunch,tea].filter(Boolean).map(v=>sourceFor(v.place))];
    const intro='第 '+day+' 天的调整已核算。'+(wantsShop&&!lunch?'午餐门店待定，接受下方预览可先保存已安排的时段。':'接受下方预览即可更新行程卡。');
    return {...result,answer:[intro,describeDaySchedule(proposal.after),...notes].join('\n\n'),
      sources,blocks:[...result.blocks,...guide.blocks],routing:{strategy:'paced_day',duration_sources:guide.sources.map(s=>s.label)}};
  }
}
