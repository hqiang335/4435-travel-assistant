import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {isTrip,clone,placeReference} from '../public/demo/trip.js';
import {newId} from '../public/demo/id.js';
import {withAcceptedTimetable} from '../public/demo/accepted-timetable.js';
import {effectivePreferences} from '../public/demo/preference-records.js';
import {canArrangeLeg,createDayEvaluator,createScheduleEvaluator,describeDaySchedule,formatDayTime,travelAdvice} from './day-transport.mjs';
import {dayRouteStops,commitmentErrors} from '../public/demo/overnight.js';
import {planAcrossDays,validateAcrossDays} from './multi-day-planner.mjs';
import {routeModes} from '../public/demo/leg-transport.js';
import {belonging,createPlaceDiscovery,matchesKind,metersBetween} from './place-discovery.mjs';
import {findParentActivity,insertActivity,activityGroups,arrangeGroups,activityLabels,hasActivityPayment,visitSequence} from '../public/demo/trip-groups.js';
import {containmentEvidence} from '../public/demo/place-containment.js';
import {constructLocalTrip,validateLocalChanges,describeImpacts,rebaseLocalDraft} from './local-adjustment.mjs';
import {missingPreviewMeals} from './discussion-plan.mjs';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const protectedActivity=(a,trip)=>a.locked||a.done||a.planned_start!==undefined||hasActivityPayment(a,trip);
export function validateChanges(base,next,day,operation,allowedId=null,containment={},requiredFirst=null) {
  if(operation==='local')return validateLocalChanges(base,next,day,allowedId);
  const issues=[];if(!isTrip(next))return ['行程结构无效'];
  let permittedDays=base.days;
  if(operation==='transport'){
    const edge=dayRouteStops(base,day),last=edge.at(-1),dest=next.days[day-1]?.hotel_transfer,old=base.days[day-1]?.hotel_transfer;
    const origin=visitSequence(edge).at(-1)?.previous;
    if(last?.hotel_boundary==='arrival'&&edge.length>1&&dest?.suggested===true&&(!old||old.suggested||old.from!==dest.from||old.to!==dest.to)&&
      dest.from===origin?.place&&dest.to===last.place&&same(dest,{from:dest.from,to:dest.to,mode:dest.mode,choice:dest.choice,suggested:true}))
      permittedDays=base.days.map(d=>d.day===day?{...d,hotel_transfer:dest}:d);
  }
  if(next.id!==base.id||next.version!==base.version||next.city!==base.city||!same(next.days,permittedDays)||!same(next.paid,base.paid)||!same(next.expenses,base.expenses))issues.push('行程身份、日期、版本和账目不可改变');
  issues.push(...commitmentErrors(base,next));
  const before=base.activities.filter(a=>a.day===day),after=next.activities.filter(a=>a.day===day);
  if(operation==='reorder'&&before.length){
    for(const index of [0,before.length-1])if(before[index].visit_kind==='stay'&&after[index]?.id!==before[index].id)
      issues.push('请保留当天已安排的酒店出发点和终点');
  }
  if(requiredFirst&&after[0]?.id!==requiredFirst)issues.push('必须以你指定的第一站开始');
  const groupedBefore=before.map(a=>containment[a.id]?{...a,parent_activity_id:containment[a.id]}:a),oldLabels=activityLabels(arrangeGroups(groupedBefore)),newLabels=activityLabels(after);
  if(!same(base.activities.filter(a=>a.day!==day),next.activities.filter(a=>a.day!==day)))issues.push('不得改动其他天');
  if(['reorder','duration','transport'].includes(operation)) {
    if(!same(before.map(a=>a.id).sort(),after.map(a=>a.id).sort()))issues.push('重排不能新增或删去原有活动');
    if(!same(base.place_refs,next.place_refs))issues.push('不得替换地点');
  }
  if(operation==='transport'&&!same(before.map(a=>a.id),after.map(a=>a.id)))issues.push('安排交通必须保留当天所有站点及原顺序');
  if(operation==='transport'&&!same({...base,days:permittedDays,activities:next.activities},next))issues.push('安排交通只可修改活动间的路段');
  if(operation==='duration'&&!same(before.map(a=>a.id),after.map(a=>a.id)))issues.push('改停留时长应保持原有顺序');
  if(operation==='replace'&&!same(before.map(a=>a.id),after.map(a=>a.id)))issues.push('替换地点应保持原活动数量和顺序');
  if(operation==='add'&&(after.length!==before.length+1||!same(before.map(a=>a.id),after.filter(a=>before.some(b=>b.id===a.id)).map(a=>a.id))))issues.push('只可新增一站并保留原活动顺序');
  for(const [id,ref] of Object.entries(base.place_refs))if(!same(next.place_refs[id],ref))issues.push('原有地点资料不可改写');
  before.forEach(a=>{
    const b=after.find(x=>x.id===a.id);
    if(protectedActivity(a,base)&&(!same(a,b)||operation!=='add'&&oldLabels.get(a.id)!==newLabels.get(a.id)))issues.push('固定、已完成、手动时刻或已付活动必须保持');
    if(operation==='transport'&&!same(a,b)) {
      const previous=visitSequence(dayRouteStops(base,day)).find(row=>row.activity.id===a.id)?.previous;
      const expected={...a,travel_mode:b?.travel_mode,route_choice:b?.route_choice,route_from:previous?.id};
      if(!b||!previous||!canArrangeLeg(a)||!routeModes.includes(b.travel_mode)||
        !Number.isInteger(b.route_choice)||!same(expected,b))issues.push('只可修改对应路段的交通建议，须保留手选方式和其他安排');
    }
    const expected=containment[a.id]?{...a,parent_activity_id:containment[a.id]}:a;
    if(operation==='reorder'&&!same(expected,b))issues.push('重排只能改变顺序和已核对的景区归组');
    if(operation==='duration'&&a.id!==allowedId&&!same(a,b))issues.push('只可改变指定活动的停留');
    if(operation==='duration'&&a.id===allowedId&&b&&!same({...a,duration:b.duration,...(b.duration_source==='manual'&&{duration_source:'manual'})},b))issues.push('改停留不能改变其他字段');
    if(operation==='replace'&&a.id!==allowedId&&!same(a,b))issues.push('只能替换指定活动');
    if(operation==='add'&&!same(a,b))issues.push('新增地点不可删除或改变原活动');
  });
  let unfinished=false;for(const a of after){if(!a.done)unfinished=true;else if(unfinished)issues.push('已完成活动不可移到待办之后');}
  return [...new Set(issues)];
}
async function digest(value) {return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))].map(x=>x.toString(16).padStart(2,'0')).join('');}
async function sign(value,env) {
  const secret=env.PROPOSAL_SIGNING_KEY||env.AMAP_WEB_SERVICE_KEY;if(!secret)throw Error('行程签名尚未配置');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode('manxing-proposal-v1:'+secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(JSON.stringify(value))))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
function fixedOrder(base,candidate,trip){return candidate.length===base.length&&base.every((a,i)=>!protectedActivity(a,trip)||candidate[i]?.id===a.id);}
function contextRows(trip,day,places) {return trip.activities.filter(a=>a.day===day).map(a=>({...a,name:trip.place_refs[a.place].name,location:places[a.place]?.location,protected:!!protectedActivity(a,trip)}));}
// One candidate can receive one correction. A failed program check never reaches approval.
export const planReviewGraph = new StateGraph(Annotation.Root({
  candidate:Annotation(), verdict:Annotation(), repaired:Annotation(), needsRepair:Annotation(),
}))
  .addNode('review', async ({candidate,repaired}, config) => {
    const methods=config.context.turn();
    const verdict=await methods.review(candidate);
    return {verdict,needsRepair:verdict.pass!==true&&!repaired&&methods.canRepair()};
  })
  .addNode('repair', async ({candidate,verdict},config) => ({
    candidate:await config.context.turn().repair(candidate,verdict), repaired:true,
  }))
  .addEdge(START,'review')
  .addConditionalEdges('review',state=>state.needsRepair?'repair':'done',{repair:'repair',done:END})
  .addConditionalEdges('repair',state=>state.candidate?'review':'done',{review:'review',done:END})
  .compile({name:'itinerary_review'});

export async function planTripChange(input,task,env,run,{providerFetch,detail,resolveRequested,researchOptions}) {
  const trip=input.trip,day=task.day,window=trip.days.find(d=>d.day===day),base=trip.activities.filter(a=>a.day===day);
  const reply=answer=>({ok:true,answer,blocks:[],sources:[]});
  if(task.operation==='local_group')return planLocalGroup(input,task,env,run,{detail,providerFetch});
  if(task.operation==='multi_day')return planAcrossDays(input,task,env,run,{detail,providerFetch,protectedActivity,proposalReply,researchOptions});
  if(!window)return reply('这份旅行没有第 '+day+' 天，请选择已有日期。');
  if(task.operation==='local')return planLocalChange(input,task,env,run,{detail,providerFetch});
  const stops=dayRouteStops(trip,day);
  if(!base.length&&!(stops.length>1&&['transport','transport_advice'].includes(task.operation)))return reply('第 '+day+' 天还没有安排。先加入想去的地点，再一起排顺序。');
  if(base.length>8||task.operation==='add'&&base.length===8)return reply('当前最多比较一天 8 个活动的路线。可以先手动调整当天安排，再让我比较路线。');
  const transportOnly=['transport','transport_advice'].includes(task.operation);
  const firstName=!transportOnly&&(task.first_stop||input.memory.items.filter(m=>m.active&&m.key==='first_stop').at(-1)?.value);
  const namedFirst=firstName?base.filter(a=>{const n=trip.place_refs[a.place].name;return n.includes(firstName)||firstName.includes(n);}):[];
  const morningSatisfied=stops[0]?.hotel_boundary==='departure'&&firstName&&trip.place_refs[stops[0].place].name.includes(firstName);
  if(firstName&&!morningSatisfied&&namedFirst.length!==1)return reply('请从当天已有地点中确认第一站；如果要新增 '+firstName+'，可以先把它加入行程。');
  const requiredFirst=namedFirst[0]?.id||null;
  if(requiredFirst&&base.some((a,i)=>protectedActivity(a,trip)&&(i===0&&a.id!==requiredFirst||a.id===requiredFirst&&i!==0)))return reply('第一站要求与已有固定、已完成或手动时刻的安排冲突。请先确认是否解除这项固定安排，原行程保持。');
  const places={};for(const a of stops){run.check();const ref=trip.place_refs[a.place];if(!places[a.place])places[a.place]=ref.provider==='pending'?{...ref,pending:true}:await detail(ref.providerId);if(!transportOnly&&ref.provider!=='pending'&&!places[a.place]?.location)return reply('未能定位 '+ref.name+'。重新核对这个地点后再调整，原行程保留。');}
  const evaluate=createDayEvaluator({day,places,memory:input.memory.items,env,run,providerFetch,protectedActivity});
  if(transportOnly)return arrangeTransport(input,task,env,run,evaluate,places);
  let ancestorCalls=0;
  async function loadAncestors(){
    const known=new Set(Object.values(places).filter(Boolean).map(p=>p.provider_id));
    for(const p of Object.values(places).filter(Boolean)){
      let current=p;
      for(let depth=0;depth<2&&current?.parent_id&&!known.has(current.parent_id)&&ancestorCalls<3;depth++){
        const id=current.parent_id;known.add(id);ancestorCalls++;const parent=await detail(id);if(!parent)break;places['amap-'+id]=parent;current=parent;
      }
    }
  }
  await loadAncestors();
  const allowed=task.target?base.filter(a=>trip.place_refs[a.place].name.includes(task.target)||task.target.includes(trip.place_refs[a.place].name)):[];
  if(task.operation==='duration'&& (allowed.length!==1||!task.minutes))return reply('想把哪一站改为多少分钟？请给出地点名和停留时长。');
  if(allowed.some(a=>protectedActivity(a,trip)))return reply('这站已经固定、完成或有关联付款。请先在行程中确认解除对应约束。');
  let working=clone(trip),selection=null;
  const containment={};
  if(task.operation==='reorder')for(const a of working.activities.filter(a=>a.day===day&&!a.parent_activity_id)){
    const parent=findParentActivity(trip,places[a.place],day,places);
    if(parent&&parent.id!==a.id&&!protectedActivity(a,trip)&&!base.some(c=>c.parent_activity_id===a.id)){a.parent_activity_id=parent.id;containment[a.id]=parent.id;}
  }
  if(['add','replace'].includes(task.operation)) {
    if(task.operation==='replace'&&allowed.length!==1)return reply('要替换当天的哪一站？请说出行程中的地点名称。');
    if(task.operation==='replace'&&base.some(a=>a.parent_activity_id===allowed[0].id))return reply('这站包含园内安排。先确认这些子安排要保留还是一起替换，再调整整个景区。');
    const target=allowed[0],targetIndex=base.findIndex(a=>a.id===target?.id),anchor=task.operation==='add'?(target||base.at(-1)):(base.slice(targetIndex+1).find(a=>a.locked&&!a.done)||target||base[0]);
    if(task.new_place){
      const resolved=await resolveRequested(task.new_place);
      if(!resolved.place)return {ok:true,answer:resolved.candidates?.length?'找到几个可能的分店，请先确认要去的那一家。':'暂时没有准确匹配到 '+task.new_place+'。可以补充商场或分店名称；原安排保持。',blocks:resolved.candidates?.length?[{type:'places',places:resolved.candidates}]:[],sources:[]};
      selection=resolved.place;
      if(task.operation==='add'&&base.some(a=>trip.place_refs[a.place].providerId===selection.provider_id))return reply(selection.name+' 已在当天行程中，可以直接调整顺序或停留时间。');
    }else{
      const discovery=createPlaceDiscovery(env,{providerFetch,signal:run.signal,report:run.report});
      const found=await run.tool('research_for_planner',{anchor:anchor.place,kinds:task.kinds,budget:task.budget},()=>discovery.search({city:trip.city,anchor:places[anchor.place],kinds:task.kinds,scope:'nearby',budget:task.budget??null,exclude_terms:task.exclude_terms,exclude_ids:base.map(a=>trip.place_refs[a.place].providerId),radius:800}),'已按行程位置筛选新地点');
      if(!found.candidates.length)return reply('这段行程附近没有符合条件的选择。可以换个区域或放宽筛选条件，原安排先保留。');
      const ranked=await run.model('researcher',{question:input.question,conditions:task,candidates:found.candidates.map(p=>({provider_id:p.provider_id,name:p.name,category:p.category,rating:p.rating,average_spend:p.average_spend,tags:p.tags}))});
      selection=found.candidates.find(p=>p.provider_id===ranked.selected?.[0]?.id)||found.candidates[0];
    }
    const ref=placeReference(selection,trip.city);working.place_refs[ref.id]=ref;places[ref.id]=selection;
    await loadAncestors();
    if(task.operation==='replace')working.activities=working.activities.map(a=>{if(a.id!==target.id)return a;const replacement={...a,place:ref.id};const parent=working.activities.find(p=>p.id===a.parent_activity_id);if(parent&&!containmentEvidence(selection,places[parent.place],places)){delete replacement.parent_activity_id;delete replacement.within_parent;}return replacement;});
    else {const added={id:newId(),place:ref.id,day,duration:task.minutes||60};if(findParentActivity(working,selection,day,places))insertActivity(working,added,selection,places);else working.activities.splice(target?working.activities.findIndex(a=>a.id===target.id)+1:working.activities.findLastIndex(a=>a.day===day)+1,0,added);}
    run.report('推荐已交给规划，正在核对时间是否合适');
  }
  const plannerContext={question:input.question,operation:task.operation,target:allowed[0]?.id,minutes:task.minutes,required_first_id:requiredFirst,day:window,hotel_endpoints:stops.filter(a=>a.hotel_boundary).map(a=>({edge:a.hotel_boundary,name:trip.place_refs[a.place].name})),activities:contextRows(working,day,places),constraints:input.memory.items.filter(x=>x.active)};
  let suggestion=await run.model('planner',plannerContext),candidate;
  function construct(s) {
    const rows=working.activities.filter(a=>a.day===day), byId=new Map(rows.map(a=>[a.id,a]));
    if(!Array.isArray(s.order)||s.order.length!==rows.length||new Set(s.order).size!==rows.length||s.order.some(id=>!byId.has(id)))return {errors:['候选必须包含目标DAY的全部活动且不重复']};
    const ordered=arrangeGroups(s.order.map(id=>clone(byId.get(id))));
    if(task.operation==='duration')Object.assign(ordered.find(a=>a.id===allowed[0].id),{duration:task.minutes,duration_source:'manual'});
    const next={...working,activities:working.days.flatMap(d=>d.day===day?ordered:working.activities.filter(a=>a.day===d.day))};
    return {next,errors:validateChanges(trip,next,day,task.operation,allowed[0]?.id,containment,requiredFirst)};
  }
  candidate=construct(suggestion);
  if(candidate.errors.length) {
    run.repairUsed=true;run.report('正在修正一处安排冲突');
    suggestion=await run.model('planner',{...plannerContext,previous:suggestion,correction:candidate.errors});candidate=construct(suggestion);
    if(candidate.errors.length)return reply('这次调整还存在冲突：'+candidate.errors[0]+'。原计划保留，可以缩小调整范围。');
  }
  run.report('正在比较第 '+day+' 天的真实路线');
  const before=await evaluate(trip),options=[candidate.next];
  if(task.operation==='reorder'&&base.length>2) {
    const groups=activityGroups(working.activities.filter(a=>a.day===day)),first=groups.find(g=>g[0].id===requiredFirst)||groups[0],remaining=groups.filter(g=>g!==first),orderedGroups=[first];
    while(remaining.length){remaining.sort((a,b)=>metersBetween(places[orderedGroups.at(-1).at(-1).place],places[a[0].place])-metersBetween(places[orderedGroups.at(-1).at(-1).place],places[b[0].place]));orderedGroups.push(remaining.shift());}
    const greedy=orderedGroups.flat();
    if(fixedOrder(base,greedy,trip))options.push({...trip,activities:trip.days.flatMap(d=>d.day===day?greedy:trip.activities.filter(a=>a.day===d.day))});
  }
  if(task.operation==='reorder') {
    const groups=activityGroups(working.activities.filter(a=>a.day===day));
    const addOrder=order=>options.push({...working,activities:working.days.flatMap(d=>d.day===day?order.flat():working.activities.filter(a=>a.day===d.day))});
    addOrder(groups);
    // With at most three activities every possible order fits the route budget. Keep scenic groups together.
    if(base.length<=3)for(const first of groups) {
      const rest=groups.filter(g=>g!==first);
      addOrder([first,...rest]);
      if(rest.length===2)addOrder([first,rest[1],rest[0]]);
    }
  }
  let best=null;
  const feasible=[];
  for(const next of [...new Map(options.map(n=>[JSON.stringify(n.activities),n])).values()]) {
    if(validateChanges(trip,next,day,task.operation,allowed[0]?.id,containment,requiredFirst).length)continue;
    const evaluation=same(next.activities,trip.activities)?before:await evaluate(next);
    if(!evaluation.errors.length)feasible.push({next,evaluation});
  }
  // An open-ended meal can erase every subsequent arrival when placed first.
  // Prefer schedules with known arrivals before comparing verified travel minutes.
  const pendingStarts=c=>c.evaluation.rows.filter(r=>r.start===null).length;
  feasible.sort((a,b)=>pendingStarts(a)-pendingStarts(b)||a.evaluation.total-b.evaluation.total||
    Number(same(b.next.activities,trip.activities))-Number(same(a.next.activities,trip.activities)));
  best=feasible[0]||null;
  if(!best&&selection&&!task.new_place&&!run.repairUsed) {
    run.repairUsed=true;
    const target=allowed[0],targetIndex=base.findIndex(a=>a.id===target?.id),appointment=task.operation==='add'?(target||base.at(-1)):(base.slice(targetIndex+1).find(a=>a.locked&&!a.done)||target||base[0]);
    run.report('新地点赶不上原安排，正在预约点附近缩小范围重找');
    const feedback={reason:'候选路线无法满足固定时间',latest_arrival:appointment.fixed??null,latest_departure:appointment.fixed!=null?appointment.fixed-10:null,stay_minutes:target?.duration||60,radius:450,exclude_id:selection.provider_id};
    const discovery=createPlaceDiscovery(env,{providerFetch,signal:run.signal,report:run.report});
    const found=await run.tool('research_repair',feedback,()=>discovery.search({city:trip.city,anchor:places[appointment.place],kinds:task.kinds,scope:'nearby',budget:task.budget??null,exclude_terms:task.exclude_terms,exclude_ids:[selection.provider_id,...base.map(a=>trip.place_refs[a.place].providerId)],radius:450}));
    if(found.candidates.length) {
      const ranked=await run.model('researcher',{question:input.question,feedback,candidates:found.candidates.map(p=>({provider_id:p.provider_id,name:p.name,kind:p.kind,category:p.category,rating:p.rating,average_spend:p.average_spend,tags:p.tags}))});
      const alternate=found.candidates.find(p=>p.provider_id===ranked.selected?.[0]?.id)||found.candidates[0],ref=placeReference(alternate,trip.city);
      const revised=clone(candidate.next);revised.place_refs[ref.id]=ref;places[ref.id]=alternate;
      const replacement=revised.activities.find(a=>a.place==='amap-'+selection.provider_id);if(replacement)replacement.place=ref.id;
      const validation=validateChanges(trip,revised,day,task.operation,allowed[0]?.id,containment,requiredFirst),evaluation=validation.length?null:await evaluate(revised);
      if(evaluation&&!evaluation.errors.length){best={next:revised,evaluation};selection=alternate;}
    }
  }
  if(!best)return reply('目前无法在保留固定安排的同时完成调整。'+(before.errors[0]||'候选路线仍无法满足时间约束')+'，原计划保留。');
  const keepOrder=()=>reply('保留当前顺序。\n\n'+travelAdvice(before));
  if(same(trip.activities,best.next.activities))return keepOrder();
  run.report('已复算第 '+day+' 天，正在检查修改是否符合你的要求');
  const review=async result=>{
    const verdict=await run.model('reviewer',{question:input.question,operation:task.operation,constraints:input.memory.items,containment,required_first_id:requiredFirst,
      original:contextRows(trip,day,places),original_schedule:before.rows,original_route_minutes:before.total,
      candidate:contextRows(result.next,day,places),schedule:result.evaluation.rows,route_minutes:result.evaluation.total,
      program_errors:validateChanges(trip,result.next,day,task.operation,allowed[0]?.id,containment,requiredFirst)});
    run.trace?.push({stage:'itinerary_review',operation:task.operation,pass:verdict.pass===true,issues:(verdict.issues||[]).map(x=>x.code)});
    return verdict;
  };
  const declined=verdict=>reply('暂时保留原安排。'+(verdict.issues?.[0]?.message||'候选安排未通过复核。')+'\n\n'+travelAdvice(before));
  const repair=async(best,reviewed)=>{
    run.repairUsed=true;run.report('正在按检查结果修正安排');
    const feedback={...plannerContext,previous:{order:best.evaluation.rows.map(r=>r.id),schedule:best.evaluation.rows},
      correction:reviewed.issues,checked_orders:feasible.map(c=>({order:c.evaluation.rows.map(r=>r.id),minutes:c.evaluation.total,unknown_arrivals:pendingStarts(c)}))};
    const fixed=construct(await run.model('planner',feedback));
    if(fixed.errors.length)return null;
    if(same(fixed.next.activities,trip.activities))return null;
    const evaluation=await evaluate(fixed.next);if(evaluation.errors.length||task.operation==='reorder'&&!before.errors.length&&evaluation.total>before.total)return null;
    return {next:fixed.next,evaluation};
  };
  const reviewMethods={review,repair,canRepair:()=>!run.repairUsed};
  const evaluation=await planReviewGraph.invoke({candidate:best,repaired:false},{context:{turn:()=>reviewMethods},signal:run.signal});
  const reviewed=evaluation.verdict;
  if(!evaluation.candidate||reviewed.pass!==true)return declined(reviewed);
  best=evaluation.candidate;
  run.check();
  const summary=task.operation==='reorder'?'保留原有地点，按各段交通耗时调整先后顺序。':task.operation==='duration'?'调整指定活动的停留，其他安排保持。':'按你的要求更新地点，保留其他活动。';
  return proposalReply({input,task,env,before,best,reviewed,summary,allowedId:allowed[0]?.id,containment,requiredFirst,
    answer:'已经比较第 '+day+' 天的完整安排。'+(selection?'推荐的 '+selection.name+' 已放进预览。':'')});
}

function validateLocalGroup(base,next,days,drafts){
  if(!isTrip(next)||!Array.isArray(days)||days.length<2||new Set(days).size!==days.length||
    !Array.isArray(drafts)||drafts.length!==days.length||days.some((day,i)=>drafts[i]?.day!==day||drafts[i].day_starts?.length))return ['多日草案与预览范围不一致'];
  if(!same({...next,activities:base.activities,place_refs:base.place_refs},base)||
    !same(base.activities.filter(a=>!days.includes(a.day)),next.activities.filter(a=>!days.includes(a.day))))return ['预览不得修改其他日期、出发时间或账目'];
  return drafts.flatMap(draft=>validateLocalChanges(base,{...base,place_refs:next.place_refs,
    activities:[...base.activities.filter(a=>a.day!==draft.day),...next.activities.filter(a=>a.day===draft.day)]},draft.day,draft));
}

async function planLocalGroup(input,task,env,run,services){
  const {trip}=input,drafts=task.local_drafts,days=drafts.map(d=>d.day);
  const unavailable=answer=>({ok:true,answer:'尚未生成第 '+days.join('、')+' 天的联合预览。'+answer,blocks:[],sources:[]});
  run.planCapacity?.(drafts.reduce((n,d)=>n+d.changes.length,0),days.length);
  const proposals=[],evidence=[],hoursNotes=[];
  for(const draft of drafts){
    const result=await planLocalChange(input,{operation:'local',day:draft.day,local_draft:draft,patch:draft},env,run,services);
    const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
    if(!proposal)return unavailable('第 '+draft.day+' 天需要继续核对。'+result.answer);
    const meals=missingPreviewMeals(proposal);
    if(meals.length)return unavailable('第 '+draft.day+' 天需要在草案中补充'+meals.map(m=>m.meal==='lunch'?'午餐':'晚餐').join('和')+'时段。');
    proposals.push(proposal);evidence.push(...result.route_evidence||[]);
    hoursNotes.push(...(result.hours_notes||[]).map(note=>'第 '+draft.day+' 天 '+note));
  }
  const next={...trip,place_refs:Object.assign({},trip.place_refs,...proposals.map(p=>p.next.place_refs)),
    activities:trip.days.flatMap(({day})=>(proposals.find(p=>p.day===day)?.next||trip).activities.filter(a=>a.day===day))};
  const total=rows=>rows.some(r=>r.leg&&r.leg.minutes==null)?null:rows.reduce((sum,r)=>sum+(r.leg?.minutes||0),0);
  const before=proposals.flatMap(p=>p.before),after=proposals.flatMap(p=>p.after);
  return proposalReply({input,task,env,before:{rows:before,total:total(before)},
    best:{next,evaluation:{rows:after,total:total(after),evidence,hours_notes:hoursNotes}},reviewed:{pass:true},allowedId:drafts,scopeDays:days,
    summary:'第 '+days.join('、')+' 天已逐日核算，可以一次接受。',answer:'已生成第 '+days.join('、')+' 天的联合预览，接受后这几天会一并保存。'});
}

async function planLocalChange(input,task,env,run,{detail,providerFetch}) {
  const basis=task.basis,trip=basis?.next||input.trip,draft=task.local_draft,records={};
  const readOnly=answer=>({ok:true,answer,blocks:[],sources:[]});
  const parkIds=draft.changes.flatMap(c=>trip.activities.filter(a=>a.id===c.park_activity_id).map(a=>trip.place_refs[a.place].providerId));
  for(const id of new Set([...draft.changes.map(c=>c.new_place_id),...parkIds].filter(Boolean)))records[id]=await detail(id);
  for(const edit of draft.changes.filter(c=>c.meal==='rest'&&(c.venue||c.venue_id))){
    const host=trip.activities.find(a=>a.id===edit.after_activity_id&&a.day===draft.day);
    const [venue,anchor]=await Promise.all([edit.venue_id&&detail(edit.venue_id),host&&detail(trip.place_refs[host.place].providerId)]);
    if(!venue||!anchor||venue.name!==edit.venue||!['tea','cafe'].some(k=>matchesKind(venue,k))||belonging(venue,anchor).kind!=='inside')
      return readOnly('还没有核实这家茶座在指定景区内。可以保留景区内休息时段，再核对具体店名。');
  }
  let next;
  const applicable=effectivePreferences(input.memory.items.filter(m=>m.scope?.type!=='day'||m.scope.day===task.day));
  const mealLimit=applicable.findLast(m=>m.key==='dining_budget'&&m.amount_scope==='per_person'&&
    (m.period==='meal'||/每(?:一)?[餐顿]/u.test(m.original||m.text)))?.value;
  try{next=constructLocalTrip(trip,draft,records,Number.isFinite(mealLimit)?mealLimit:undefined);}catch(error){return readOnly(error.message);}
  if(!basis&&same(next,trip))return readOnly(draft.day_starts?.length?'正式行程已经采用这个出发时间。':'这些条件与当前正式安排相同。');
  const days=[...new Set([task.day,...(draft.day_starts||[]).map(s=>s.day)])].sort((a,b)=>a-b);
  const places={},stops=days.flatMap(d=>[...dayRouteStops(trip,d),...dayRouteStops(next,d)]);
  if(days.length>1)run.planCapacity?.(next.activities.filter(a=>days.includes(a.day)).length,days.length);
  for(const id of new Set(stops.map(a=>a.place))){
    const ref=next.place_refs[id];
    if(ref.provider==='pending'){places[id]={...ref,pending:true};continue;}
    places[id]=records[ref.providerId]||await detail(ref.providerId);
    if(!places[id]?.location)return readOnly('暂时无法核对'+ref.name+'的位置，草案可继续修改。');
  }
  run.report('正在核对整天的时间、固定安排和住宿接驳');
  const {evaluate}=createScheduleEvaluator({days,trip,places,memory:input.memory.items,env,run,providerFetch,protectedActivity});
  const before=await evaluate(trip),after=await evaluate(next,before);
  if(after.errors.length)return readOnly(after.errors.join('。')+'。可以继续调整这份草案。');
  if(task.preview_notes){
    const lunchRow=after.rows.find(r=>next.activities.find(a=>a.id===r.id)?.meal_period==='lunch');
    const windows=after.rows.flatMap(r=>r.breaks||[]);
    const lunchEnd=lunchRow?.end??windows.find(w=>w.meal==='lunch')?.end;
    const rest=windows.find(w=>w.meal==='rest');
    if(rest&&lunchEnd!=null&&rest.start!=null&&rest.start<lunchEnd)
      return readOnly('当前顺序会把园内休息排在午餐前。请确认午餐留在园内，还是用餐后回到同一景区，以便核算返回的路段。');
  }
  const impacts=describeImpacts(trip,next,before.rows,after.rows,draft);
  const departures=(draft.day_starts||[]).map(({day,start})=>({day,before:formatDayTime(trip.days[day-1].start),after:formatDayTime(start)}));
  const reviewInput={question:input.question,operation:'local',history:input.memory.history,
    ...(departures.length&&{day_departures:departures,departure_meaning:'直接比较正式与候选当天出发时刻。出发后若需到场等预约，首站预约时间可保持；空日也可预设出发。'}),
    ...(task.preview_notes&&{planning_evidence:task.preview_notes}),previous_draft:task.previous_draft,latest_patch:task.patch,agreed_draft:draft,original:before.rows,candidate:after.rows,
    constraints:applicable,meal_prices:Object.values(records).filter(Boolean).map(p=>({name:p.name,reference_per_person:p.average_spend})),impacts,program_errors:[]};
  let reviewed=await run.model('reviewer',reviewInput);
  if(reviewed.pass===false){
    const requirements=[input.question,...(input.memory.history||[]).filter(h=>h.role==='user').map(h=>h.content),...applicable.map(m=>m.original||m.text)];
    const cited=reviewed.issues?.some(i=>typeof i.requirement_quote==='string'&&i.requirement_quote.trim()&&requirements.some(q=>q?.includes(i.requirement_quote)));
    if(!cited)reviewed=await run.model('reviewer',{...reviewInput,recheck:reviewed.issues||[],
      instruction:'上次否决没有给出被违反的原话。逐项对照原话、正式约束、实际表格。只有可指出具体违反哪一项才否决。已满足的餐段和旅客交由你安排的弹性时间通过。'});
  }
  if(reviewed.pass!==true)return readOnly(reviewed.issues?.[0]?.message||'这份草案的改动范围仍需确认。');
  if(basis){
    const original=basis.before,updated=(basis.scope_days||[basis.day]).flatMap(d=>(days.includes(d)?after.rows:basis.after).filter(r=>r.day===d));
    const travelTotal=rows=>rows.some(r=>r.leg&&r.leg.minutes==null)?null:rows.reduce((sum,r)=>sum+(r.leg?.minutes||0),0);
    return proposalReply({input,task,env,before:{rows:original,total:travelTotal(original)},best:{next,evaluation:{...after,rows:updated,total:travelTotal(updated)}},
      reviewed,allowedId:draft,impacts,basis,partialTravel:basis.scope_days?.some(d=>d<input.trip.days.length&&!input.trip.days[d-1].overnight_place),
      summary:'保留上一份预览的安排，合并这次对第 '+task.day+' 天的修改。',answer:'已将这次修改合入刚才的方案，可以一并查看和接受。'});
  }
  const answer=departures.length&&!draft.changes.length&&!draft.order?.length
    ?departures.map(s=>'第 '+s.day+' 天的出发时间从 '+s.before+' 调到 '+s.after).join('，')+'。接受后保存到行程。'
    :draft.changes.some(c=>c.action==='reserve')&&after.rows.length>1
    ?'第 '+task.day+' 天可以这样走。\n\n'+describeDaySchedule(after.rows)+'\n\n选定餐馆后会按实际位置重新计算接驳。接受后，这些时段会保存到行程卡。'
    :'第 '+task.day+' 天的调整已核算。你可以继续改其中一站，或接受下面的方案。';
  return proposalReply({input,task,env,before,best:{next,evaluation:after},reviewed,allowedId:draft,impacts,scopeDays:days.length>1?days:undefined,
    summary:'已将这些修改合在同一份预览中。',answer});
}

async function arrangeTransport(input,task,env,run,evaluate,places) {
  const {trip}=input, day=task.day, reply=answer=>({ok:true,answer,blocks:[],sources:[]});
  const activities=dayRouteStops(trip,day);
  if(activities.length<2)return reply('第 '+day+' 天只有一站，加入下一站后就能比较接驳方式。');
  run.report('正在按原顺序逐段核对交通方式和耗时');
  const mode=task.mode && task.mode!=='auto'?task.mode:'fastest';
  const adviceOnly=task.operation==='transport_advice';
  const evaluation=await evaluate(trip,mode,adviceOnly), advice=travelAdvice(evaluation);
  if(adviceOnly)return reply(advice);
  if(evaluation.errors.length)return reply(advice+'\n\n暂未更新行程。'+evaluation.errors.filter(e=>!evaluation.rows.some(r=>r.leg?.missing&&e.endsWith(r.leg.missing))).slice(0,1).join(''));
  const next=clone(trip);
  for(const {id,leg} of evaluation.rows) {
    const activity=next.activities.find(a=>a.id===id);
    if(!leg)continue;
    if(!activity){
      const stop=activities.find(a=>a.id===id);
      if(stop?.hotel_boundary==='arrival'&&canArrangeLeg(stop)){
        const from=activities.find(a=>a.id===leg.from_id).place;
        next.days[day-1].hotel_transfer={from,to:stop.place,mode:leg.mode,choice:leg.choice,suggested:true};
      }
      continue;
    }
    if(!canArrangeLeg(activity)||protectedActivity(activity,trip))continue;
    Object.assign(activity,{travel_mode:leg.mode,route_choice:leg.choice,route_from:leg.from_id});
  }
  if(same(trip,next))return reply(advice);
  const issues=validateChanges(trip,next,day,'transport');
  if(issues.length)return reply(advice+'\n\n'+issues[0]);
  run.report('已核对各段交通，正在复核行程');
  const reviewed=await run.model('reviewer',{question:input.question,operation:'transport',constraints:input.memory.items,
    original:contextRows(trip,day,places),candidate:contextRows(next,day,places),schedule:evaluation.rows,route_minutes:evaluation.total,program_errors:[]});
  if(reviewed.pass!==true)return reply(advice+'\n\n暂未更新行程。'+(reviewed.issues?.[0]?.message||'交通建议未通过复核。'));
  run.check();
  const before=await evaluate(trip);
  // Seed the exact selected route under its concrete key when the preview is accepted.
  const checkedLegs=evaluation.rows.filter(r=>r.leg);
  const evidence=evaluation.evidence.map((entry,i)=>{
    const activity=next.activities.find(a=>a.id===checkedLegs[i].id);
    if(!entry.result.resolved_mode||!activity?.route_from)return entry;
    const query={...entry.query,mode:entry.result.resolved_mode,priority:'time'};
    return {query,result:{...entry.result,query}};
  });
  return proposalReply({input,task,env,before,best:{next,evaluation:{...evaluation,evidence}},reviewed,
    summary:'保留当天站序与停留，只更新各段交通。',answer:'按现在的顺序接驳，可以这样走。'});
}

async function proposalReply({input,task,env,before,best,reviewed,summary,answer,allowedId=null,containment={},requiredFirst=null,scopeDays,keepIds,policy,impacts,basis,partialTravel=false}) {
  const {trip}=input, day=task.day;
  const errors=task.operation==='local_group'?validateLocalGroup(trip,best.next,scopeDays,allowedId):task.operation==='multi_day'?validateAcrossDays(trip,best.next,scopeDays,keepIds,policy):validateChanges(basis?.next||trip,best.next,day,task.operation,allowedId,containment,requiredFirst);
  if(errors.length)return {ok:true,answer:'这份调整未通过核对：'+errors[0],blocks:[],sources:[]};
  const after=best.evaluation, delta=Number.isFinite(before.total)&&Number.isFinite(after.total)?before.total-after.total:null;
  const label=partialTravel?'已排路段交通':'交通';
  const comparison=!Number.isFinite(after.total)?'部分接驳待核对，暂未计算合计时间。':partialTravel?'已排路段交通约 '+after.total+' 分钟，待定住宿的两段接驳另计。':delta===null||delta===0?label+'合计约 '+after.total+' 分钟':label+'约 '+before.total+' → '+after.total+' 分钟，'+(delta>0?'节省约 ':'增加约 ')+Math.abs(delta)+' 分钟';
  const payload={id:newId(),trip_id:trip.id,base_version:trip.version,base_hash:await digest(trip),memory_revision:input.memory.revision,day,operation:task.operation,...(scopeDays&&{scope_days:scopeDays,keep_ids:keepIds,...(policy&&{policy})}),allowed_id:allowedId,containment,required_first_id:requiredFirst,next:best.next,expires_at:Date.now()+300000,review:reviewed,program_errors:[],before:before.rows,after:after.rows,route_minutes:after.total};
  if(impacts)payload.impacts=impacts;
  if(basis){
    const {id,operation,day,next,scope_days,keep_ids,policy,allowed_id,containment,required_first_id}=basis;
    const projection=Object.fromEntries(Object.entries(next).filter(([k,v])=>!same(v,trip[k])));
    payload.basis={id,operation,day,projection,scope_days,keep_ids,policy,allowed_id,containment,required_first_id};
    if(scope_days)payload.scope_days=scope_days;
    payload.expires_at=Math.min(payload.expires_at,basis.expires_at);
  }
  if(input.conversation_id&&(input.conversation_protocol===1||input.conversation_state))payload.conversation_id=input.conversation_id;
  const proposal={...payload,signature:await sign(payload,env),summary,comparison};
  // 营业时间软提示：规划主动核对，不否决方案，只提醒（平台资料，以当天公告为准）。
  const hoursNotes=best?.evaluation?.hours_notes?.length?[...new Set(best.evaluation.hours_notes)]:[];
  if(hoursNotes.length)answer+='\n\n营业时间提醒：'+hoursNotes.join('；')+'。以上按平台资料提示，以当天门店/官方公告为准。';
  return {ok:true,answer,blocks:[{type:'proposal',proposal}],sources:[],route_evidence:after.evidence,
    ...(hoursNotes.length&&{hours_notes:hoursNotes})};
}
async function signedProposal(proposal,env){
  if(!proposal)throw Error('找不到当前待接受预览');
  const {signature,...payload}=proposal;
  for(const key of ['summary','comparison','note'])delete payload[key];
  const expected=await sign(payload,env);
  if(typeof signature!=='string'||signature.length!==expected.length||[...signature].reduce((x,c,i)=>x|(c.charCodeAt(0)^expected.charCodeAt(i)),0)!==0)throw Error('提案内容已变化，请重新生成');
  return payload;
}

async function checkedProposal({proposal,current,memory_revision},env,{allowExpired=false}={}) {
  if(!isTrip(current))throw Error('无法核对当前行程');
  const payload=await signedProposal(proposal,env);
  if(!allowExpired&&Date.now()>payload.expires_at)throw Error('路线建议已过期，请重新生成');
  if(current.id!==payload.trip_id||current.version!==payload.base_version||await digest(current)!==payload.base_hash)throw Error('行程已更新，请基于最新安排重新生成');
  if(memory_revision!==payload.memory_revision)throw Error('旅行偏好已改变，请重新生成建议');
  const check=(base,p)=>p.operation==='local_group'?validateLocalGroup(base,p.next,p.scope_days,p.allowed_id):p.operation==='multi_day'?validateAcrossDays(base,p.next,p.scope_days,p.keep_ids,p.policy):validateChanges(base,p.next,p.day,p.operation,p.allowed_id,p.containment,p.required_first_id);
  const basis=payload.basis&&{...payload.basis,next:{...current,...payload.basis.projection}};
  const errors=basis?[...check(current,basis),...check(basis.next,payload)]:check(current,payload);
  if(errors.length||payload.program_errors.length||payload.review?.pass!==true)throw Error(errors[0]||'提案尚未通过审查');
  return payload;
}

export async function readLocalProposalDrafts(proposal,input,env,{rebase=false}={}){
  const payload=rebase?await signedProposal(proposal,env):await checkedProposal({proposal,current:input.trip,memory_revision:input.memory.revision},env,{allowExpired:true});
  if(payload.trip_id!==input.trip.id||payload.conversation_id!==input.conversation_id||payload.review?.pass!==true)
    throw Error('当前旅行或对话与预览不一致');
  if(payload.basis||!['local','local_group'].includes(payload.operation))throw Error('原卡含有依赖的调整，请先处理原卡后再追加日期');
  const drafts=payload.operation==='local_group'?payload.allowed_id:[payload.allowed_id];
  if(!Array.isArray(drafts)||!drafts.length||drafts.some(d=>!d?.day||d.day_starts?.length))throw Error('原卡含跨日出发时刻，请先处理原卡');
  return rebase?drafts.map(d=>rebaseLocalDraft(d,input.trip)):drafts;
}

export async function readPlanningBasis(proposal,input,env,run,{detail,providerFetch}){
  const p=await checkedProposal({proposal,current:input.trip,memory_revision:input.memory.revision},env,{allowExpired:true});
  if(p.expires_at>Date.now())return proposal;
  const places={},before=[],after=[],days=p.scope_days||[p.day];
  const stops=days.flatMap(day=>[...dayRouteStops(input.trip,day),...dayRouteStops(p.next,day)]);
  run.planCapacity(stops.length,days.length);
  run.report('正在重新核对原预览中各天的交通与固定安排');
  for(const id of new Set(stops.map(a=>a.place))){
    const ref=p.next.place_refs[id]||input.trip.place_refs[id];
    if(ref.provider==='pending'){places[id]={...ref,pending:true};continue;}
    places[id]=await detail(ref.providerId);
    if(!places[id]?.location)throw Error('暂时无法重新核对'+ref.name+'的位置');
  }
  let total=0;
  for(const day of days){
    const evaluate=createDayEvaluator({day,places,memory:input.memory.items,env,run,providerFetch,protectedActivity});
    before.push(...(await evaluate(input.trip)).rows);
    const refreshed=await evaluate(p.next);after.push(...refreshed.rows);
    if(refreshed.errors.length)throw Error('原预览需重新规划。'+refreshed.errors.join('。'));
    total=total===null||refreshed.total===null?null:total+refreshed.total;
  }
  const renewed={...p,before,after,route_minutes:total,expires_at:Date.now()+300000};
  return {...renewed,signature:await sign(renewed,env),summary:proposal.summary};
}

export async function acceptTripProposal({proposal,current,memory_revision},env) {
  const payload=await checkedProposal({proposal,current,memory_revision},env);
  const next=withAcceptedTimetable(payload.next,payload.after,payload.scope_days||[payload.day]);
  return {ok:true,proposal_id:payload.id,next:{...next,version:current.version+1},base_version:current.version};
}
