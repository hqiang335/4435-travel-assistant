import {constructLocalTrip,validateLocalChanges,describeImpacts} from '../public/demo/local-adjustment.js';
import {isTrip,clone,placeReference} from '../public/demo/trip.js';
import {newId} from '../public/demo/id.js';
import {get_routes} from './route-service.mjs';
import {createPlaceDiscovery,point,metersBetween} from './place-discovery.mjs';
import {findParentActivity,insertActivity,activityGroups,arrangeGroups,activityLabels} from '../public/demo/trip-groups.js';
import {containmentEvidence} from '../public/demo/place-containment.js';
import {activityClock} from '../public/demo/activity-clock.js';
import {timeAnchor,canChangeStay} from '../public/demo/activity-policy.js';
import {durationRequest,requestedMode} from './assistant-intent.mjs';
import {matchingActivities} from './assistant-edit-task.mjs';
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const protectedActivity=(a,_trip)=>timeAnchor(a);
export function validateChanges(base,next,day,operation,allowedId=null,containment={},requiredFirst=null) {
  if(operation==='local')return validateLocalChanges(base,next,day,allowedId);
  const issues=[];if(!isTrip(next))return ['行程结构无效'];
  if(next.id!==base.id||next.version!==base.version||next.city!==base.city||!same(next.days,base.days)||!same(next.paid,base.paid)||!same(next.expenses,base.expenses))issues.push('行程身份、日期、版本和账目不可改变');
  const before=base.activities.filter(a=>a.day===day),after=next.activities.filter(a=>a.day===day);
  after.forEach((a,i)=>{
    if(a.arrangement?.kind==='station_arrival'&&i!==0)issues.push('到达车站须排在当天第一站');
    if(a.arrangement?.kind==='station_departure'&&i!==after.length-1)issues.push('返程车站须排在当天最后一站');
  });
  if(requiredFirst&&after[0]?.id!==requiredFirst)issues.push('必须以你指定的第一站开始');
  const groupedBefore=before.map(a=>containment[a.id]?{...a,parent_activity_id:containment[a.id]}:a),oldLabels=activityLabels(arrangeGroups(groupedBefore)),newLabels=activityLabels(after);
  if(!same(base.activities.filter(a=>a.day!==day),next.activities.filter(a=>a.day!==day)))issues.push('不得改动其他天');
  if(operation==='reorder'||operation==='duration') {
    if(!same(before.map(a=>a.id).sort(),after.map(a=>a.id).sort()))issues.push('重排不能新增或删去原有活动');
    if(!same(base.place_refs,next.place_refs))issues.push('不得替换地点');
  }
  if(operation==='duration'&&!same(before.map(a=>a.id),after.map(a=>a.id)))issues.push('改停留时长应保持原有顺序');
  if(operation==='replace'&&!same(before.map(a=>a.id),after.map(a=>a.id)))issues.push('替换地点应保持原活动数量和顺序');
  if(operation==='add'&&(after.length!==before.length+1||!same(before.map(a=>a.id),after.filter(a=>before.some(b=>b.id===a.id)).map(a=>a.id))))issues.push('只可新增一站并保留原活动顺序');
  for(const [id,ref] of Object.entries(base.place_refs))if(!same(next.place_refs[id],ref))issues.push('原有地点资料不可改写');
  before.forEach((a,i)=>{
    const b=after.find(x=>x.id===a.id);
    const stayEdit=operation==='duration'&&a.id===allowedId&&canChangeStay(a)&&b&&same({...a,duration:b.duration},b);
    if(protectedActivity(a,base)&&!stayEdit&&(!same(a,b)||operation!=='add'&&oldLabels.get(a.id)!==newLabels.get(a.id)))issues.push('已完成事项、预约与手动开始时间必须保持');
    const expected=containment[a.id]?{...a,parent_activity_id:containment[a.id]}:a;
    if(operation==='reorder'&&!same(expected,b))issues.push('重排只能改变顺序和已核对的景区归组');
    if(operation==='duration'&&a.id!==allowedId&&!same(a,b))issues.push('只可改变指定活动的停留');
    if(operation==='duration'&&a.id===allowedId&&b&&!same({...a,duration:b.duration},b))issues.push('改停留不能改变其他字段');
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
export async function planTripChange(input,task,env,run,{providerFetch,detail,resolveRequested}) {
  const trip=input.trip,day=task.day,window=trip.days.find(d=>d.day===day),base=trip.activities.filter(a=>a.day===day);
  const reply=(answer,status='conflict')=>({ok:true,answer,blocks:[],sources:[],task:{status,issue:answer}});
  if(!window)return reply('这份旅行没有第 '+day+' 天，请选择已有日期。');
  if(!base.length)return reply('第 '+day+' 天还没有安排。先加入想去的地点，再一起排顺序。');
  if(activityClock(base[0],window.start).start===null)return reply('当天还没有开始时间。请先在第一站设置预计开始时间，或填写当天开始时段，再让我核对交通和调整；其他每日边界可以继续留空。');
  if(base.length>12||task.operation==='add'&&base.length===12)return reply('当前最多比较一天 12 个活动的路线。可以先手动调整当天安排，再让我比较路线。');
  const firstName=task.first_stop||input.memory.items.filter(m=>m.active&&m.key==='first_stop').at(-1)?.value;
  const namedFirst=firstName?base.filter(a=>{const n=trip.place_refs[a.place].name;return n.includes(firstName)||firstName.includes(n);}):[];
  if(firstName&&namedFirst.length!==1)return reply('请从当天已有地点中确认第一站；如果要新增 '+firstName+'，可以先把它加入行程。');
  const requiredFirst=namedFirst[0]?.id||null;
  if(requiredFirst&&base.some((a,i)=>protectedActivity(a,trip)&&(i===0&&a.id!==requiredFirst||a.id===requiredFirst&&i!==0)))return reply('第一站要求与已有固定、已完成或手动时刻的安排冲突。请先确认是否解除这项固定安排，原行程保持。');
  const places={};for(const a of base){run.check();const ref=trip.place_refs[a.place];if(!places[a.place])places[a.place]=await detail(ref.providerId);if(!places[a.place]?.location)return reply('未能定位 '+ref.name+'。重新核对这个地点后再调整，原行程保留。');}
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
  const allowed=matchingActivities(trip,day,task.target_id||task.target);
  const resolveActivity=(name,id)=>{const matches=matchingActivities(trip,day,id||name);return matches.length===1?matches[0]:null;};
  const after=resolveActivity(task.after,task.after_id),ahead=resolveActivity(task.before,task.before_id);
  if((task.after_id||task.after)&&!after||(task.before_id||task.before)&&!ahead)return reply('插入位置已变化，请明确选择哪一天的哪一个前后地点；原行程没有改变。');
  if(after&&ahead&&base.indexOf(after)+1!==base.indexOf(ahead))return reply('指定的前后地点不是相邻两站。请确认要紧接哪一站插入；原行程没有改变。');
  if(task.operation==='duration'&& (allowed.length!==1||!task.minutes))return reply('想把哪一站改为多少分钟？请给出地点名和停留时长。');
  if(task.operation!=='add'&&allowed.some(a=>task.operation==='duration'?!canChangeStay(a):protectedActivity(a,trip)))return reply(allowed.some(a=>a.done)?'这站已经完成，实际记录保持不变。':task.operation==='duration'?'返程停留由发车时间和进站缓冲决定，请在返程安排里编辑缓冲。':'这站有预约或手动开始时间。可以直接编辑安排；自动替换会保留这些实际约束。');
  if(task.operation==='duration') {
    const requested=task.structured_task?null:durationRequest(input.question);
    if(requested)task.minutes=requested.relative?allowed[0].duration+requested.delta:requested.minutes;
    if(!Number.isInteger(task.minutes)||task.minutes<15||task.minutes>1439)return reply('调整后停留须为 15–1439 分钟，请重新确认时长。');
    if(task.minutes===allowed[0].duration)return reply('这站当前已经停留 '+task.minutes+' 分钟，无需修改。');
  }
  const specifiedPlace=!!(task.new_place||task.new_place_id);
  const validationScope=task.operation==='local'?task.local_draft:allowed[0]?.id;
  let working=clone(trip),selection=null;
  if(task.operation==='local'){
    const records={};for(const c of task.local_draft.changes){if(c.new_place_id){records[c.new_place_id]=await detail(c.new_place_id);const p=records[c.new_place_id];places['amap-'+p.provider_id]=p;}}
    try{working=constructLocalTrip(trip,task.local_draft,records);}catch(error){return reply(error.message+'。正式行程保持原样。');}
    if(working.activities.filter(a=>a.day===day).length>12)return reply('一天最多核对12站，请缩小调整范围。');
  }
  const containment={};
  if(task.operation==='reorder')for(const a of working.activities.filter(a=>a.day===day&&!a.parent_activity_id)){
    const parent=findParentActivity(trip,places[a.place],day,places);
    if(parent&&parent.id!==a.id&&!protectedActivity(a,trip)&&!base.some(c=>c.parent_activity_id===a.id)){a.parent_activity_id=parent.id;containment[a.id]=parent.id;}
  }
  if(['add','replace'].includes(task.operation)) {
    if(task.operation==='replace'&&allowed.length!==1)return reply('要替换当天的哪一站？请说出行程中的地点名称。');
    if(task.operation==='replace'&&base.some(a=>a.parent_activity_id===allowed[0].id))return reply('这站包含园内安排。先确认这些子安排要保留还是一起替换，再调整整个景区。');
    const target=allowed[0],anchor=resolveActivity(task.anchor,task.anchor_id)||after||ahead||(task.operation==='replace'?base.slice(base.indexOf(target)+1).find(a=>protectedActivity(a,trip)):null)||target||base.at(-1);
    if(task.new_place||task.new_place_id){
      const resolved=task.new_place_id?{place:await detail(task.new_place_id)}:await resolveRequested(task.new_place);
      if(!resolved.place)return {ok:true,answer:resolved.candidates?.length?'需要确定这次'+(task.operation==='add'?'新增':'替换成')+'的具体地点。请选择下面的一项（也可说第几个）；原有位置与停留要求会保留。':'没有找到明确匹配的 '+task.new_place+'。请补充具体名称或地址，我会继续这次'+(task.operation==='add'?'新增':'替换')+'，原行程未变。',blocks:resolved.candidates?.length?[{type:'places',places:resolved.candidates}]:[],sources:[],task:{status:'awaiting_place',candidates:(resolved.candidates||[]).map(p=>({provider_id:p.provider_id,name:p.name}))}};
      selection=resolved.place;
      if(task.operation==='add'&&base.some(a=>trip.place_refs[a.place].providerId===selection.provider_id))return reply(selection.name+' 已在当天行程中，可以直接调整顺序或停留时间。');
    }else{
      const discovery=createPlaceDiscovery(env,{providerFetch,signal:run.signal,report:run.report});
      const found=await run.tool('research_for_planner',{anchor:anchor.place,kinds:task.kinds,budget:task.budget},()=>discovery.search({city:trip.city,anchor:places[anchor.place],kinds:task.kinds,scope:'nearby',keyword:task.keyword||'',budget:task.budget??null,exclude_terms:task.exclude_terms,exclude_ids:base.map(a=>trip.place_refs[a.place].providerId),radius:800}),'已按行程位置筛选新地点');
      if(!found.candidates.length)return reply('这段行程附近没有符合条件的选择。可以换个区域或放宽筛选条件，原安排先保留。');
      const ranked=await run.model('researcher',{question:input.question,conditions:task,candidates:found.candidates.map(p=>({provider_id:p.provider_id,name:p.name,category:p.category,rating:p.rating,average_spend:p.average_spend,tags:p.tags}))});
      selection=found.candidates.find(p=>p.provider_id===ranked.selected?.[0]?.id)||found.candidates[0];
    }
    const ref=placeReference(selection,trip.city);working.place_refs[ref.id]=ref;places[ref.id]=selection;
    await loadAncestors();
    if(task.operation==='replace')working.activities=working.activities.map(a=>{if(a.id!==target.id)return a;const replacement={...a,place:ref.id};const parent=working.activities.find(p=>p.id===a.parent_activity_id);if(parent&&!containmentEvidence(selection,places[parent.place],places))delete replacement.parent_activity_id;return replacement;});
    else {
      const departure=base.find(a=>a.arrangement?.kind==='station_departure');
      const at=after?working.activities.findIndex(a=>a.id===after.id)+1:ahead?working.activities.findIndex(a=>a.id===ahead.id):target?working.activities.findIndex(a=>a.id===target.id)+1:departure?working.activities.findIndex(a=>a.id===departure.id):working.activities.findLastIndex(a=>a.day===day)+1;
      const previous=working.activities[at-1],following=working.activities[at];
      const mode=(task.structured_task?null:requestedMode(input.question))||task.travel_mode||following?.travel_mode||previous?.travel_mode||'walking';
      const added={id:newId(),place:ref.id,day,duration:task.minutes||60,travel_mode:mode};
      if(!after&&!ahead&&findParentActivity(working,selection,day,places))insertActivity(working,added,selection,places);else working.activities.splice(at,0,added);
    }
    task.new_place_id=selection.provider_id;task.new_place=selection.name;
    run.report('推荐已交给规划，正在核对时间是否合适');
  }
  const plannerContext={question:input.question,operation:task.operation,target:allowed[0]?.id,minutes:task.minutes,required_first_id:requiredFirst,day:window,activities:contextRows(working,day,places),constraints:input.memory.items.filter(x=>x.active)};
  // A duration request already specifies the only legal edit. Do not ask a
  // generative planner to invent an order, then repair the invented order.
  let suggestion=task.operation!=='reorder'?{order:working.activities.filter(a=>a.day===day).map(a=>a.id)}:await run.model('planner',plannerContext),candidate;
  function construct(s) {
    const rows=working.activities.filter(a=>a.day===day), byId=new Map(rows.map(a=>[a.id,a]));
    if(!Array.isArray(s.order)||s.order.length!==rows.length||new Set(s.order).size!==rows.length||s.order.some(id=>!byId.has(id)))return {errors:['候选必须包含目标DAY的全部活动且不重复']};
    const raw=s.order.map(id=>clone(byId.get(id))),ordered=task.operation==='reorder'?arrangeGroups(raw):raw;
    if(task.operation==='duration')ordered.find(a=>a.id===allowed[0].id).duration=task.minutes;
    const next={...working,activities:working.days.flatMap(d=>d.day===day?ordered:working.activities.filter(a=>a.day===d.day))};
    return {next,errors:validateChanges(trip,next,day,task.operation,validationScope,containment,requiredFirst)};
  }
  candidate=construct(suggestion);
  if(candidate.errors.length) {
    run.repairUsed=true;run.report('正在修正一处安排冲突');
    suggestion=await run.model('planner',{...plannerContext,previous:suggestion,correction:candidate.errors});candidate=construct(suggestion);
    if(candidate.errors.length)return reply('这次调整还存在冲突：'+candidate.errors[0]+'。原计划保留，可以缩小调整范围。');
  }
  const routeCache=new Map();let nextRoute=0;
  const evaluate=async(next)=>{
    let end=window.start,total=0,walking=0;const rows=[],errors=[],evidence=[];
    const acts=next.activities.filter(a=>a.day===day);
    for(const [i,a] of acts.entries()) {
      let minutes=0,route=null;
      if(i&&!a.done) {
        const from=places[acts[i-1].place],to=places[a.place],mode=a.travel_mode&&a.travel_mode!=='auto'?a.travel_mode:'walking';
        const query={city:trip.city,city_code:from.city_code,origin:point(from),destination:point(to),coordinate_system:'GCJ-02',mode,departure_at:window.date+'T'+clock(Math.min(end,1439))+':00+08:00'};
        const key=JSON.stringify({...query,departure_at:['walking','cycling','driving'].includes(mode)?'':query.departure_at});
        if(!routeCache.has(key)) {
          const wait=nextRoute-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));run.check();nextRoute=Date.now()+680;
          routeCache.set(key,await run.tool('plan_route',query,()=>get_routes(query,env,providerFetch)));
        }
        const result=routeCache.get(key);route=result.alternatives?.[a.route_choice||0];
        if(route?.minutes==null)return {errors:['无法核对 '+from.name+' 到 '+to.name+' 的交通：'+(result.message||'该方式暂无可用路线，请重试或选择其他交通方式')],rows,evidence,total:null};
        minutes=route.minutes;total+=minutes;walking+=route.walking_m||0;
        evidence.push({query,result});
      }
      const timing=activityClock(a,end,minutes),start=timing.start;
      if(timing.conflict&&!a.done)errors.push(next.place_refs[a.place].name+' 预计 '+clock(timing.arrival)+' 到达，最晚到达须 '+clock(timing.arrival_limit)+' 到达，晚 '+(timing.arrival-timing.arrival_limit)+' 分钟');
      if(start===null)return {errors:['请先设置第一站的开始时间'],rows,evidence,total:null};
      end=timing.end;if(window.start!==null&&start<window.start||end>(window.end??1440))errors.push('活动超出当天可用时段');
      for(const m of input.memory.items.filter(m=>m.active&&m.key==='morning_anchor')) {
        if((m.value===next.place_refs[a.place].providerId||m.text?.includes(next.place_refs[a.place].name))&&start>=720)errors.push(next.place_refs[a.place].name+' 需要保留在上午');
      }
      rows.push({id:a.id,place:a.place,parent_activity_id:a.parent_activity_id,name:next.place_refs[a.place].name,start,end,duration:a.duration,time:clock(start)+'–'+clock(end)});
    }
    return {rows,total,walking,errors:[...new Set(errors)],evidence};
  };
  run.report('正在比较第 '+day+' 天的真实路线');
  const before=await evaluate(trip),options=[candidate.next];
  if(task.operation==='reorder'&&base.length>2) {
    const groups=activityGroups(working.activities.filter(a=>a.day===day)),first=groups.find(g=>g[0].id===requiredFirst)||groups[0],remaining=groups.filter(g=>g!==first),orderedGroups=[first];
    while(remaining.length){remaining.sort((a,b)=>metersBetween(places[orderedGroups.at(-1).at(-1).place],places[a[0].place])-metersBetween(places[orderedGroups.at(-1).at(-1).place],places[b[0].place]));orderedGroups.push(remaining.shift());}
    const greedy=orderedGroups.flat();
    if(fixedOrder(base,greedy,trip))options.push({...trip,activities:trip.days.flatMap(d=>d.day===day?greedy:trip.activities.filter(a=>a.day===d.day))});
    options.push({...working,activities:working.days.flatMap(d=>d.day===day?arrangeGroups(working.activities.filter(a=>a.day===day)):working.activities.filter(a=>a.day===d.day))});
  }
  let best=null,candidateErrors=[];
  for(const next of [...new Map(options.map(n=>[JSON.stringify(n.activities),n])).values()].slice(0,3)) {
    if(validateChanges(trip,next,day,task.operation,validationScope,containment,requiredFirst).length)continue;
    const evaluation=next===trip?before:await evaluate(next);
    candidateErrors.push(...evaluation.errors);
    if(!evaluation.errors.length&&(!best||evaluation.total<best.evaluation.total))best={next,evaluation};
  }
  if(!best&&selection&&!specifiedPlace&&!run.repairUsed) {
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
      const validation=validateChanges(trip,revised,day,task.operation,validationScope,containment,requiredFirst),evaluation=validation.length?null:await evaluate(revised);
      if(evaluation&&!evaluation.errors.length){best={next:revised,evaluation};selection=alternate;}
    }
  }
  if(!best&&candidateErrors.some(x=>x.startsWith('无法核对')))return reply(candidateErrors.find(x=>x.startsWith('无法核对'))+'。原行程没有改变。可以重试查询，或明确选择其他交通方式；未知交通不会按零分钟计算。','unavailable');
  if(!best)return reply('这次调整无法满足时间或路线要求：'+(candidateErrors[0]||before.errors[0]||'候选路线仍无法满足时间约束')+'。原行程没有改变。可以取消这次调整，或缩短新地点停留后重新核算；车票、缓冲和原有停留不会自动改变。');
  run.report('已复算第 '+day+' 天，正在检查修改是否符合你的要求');
  const reviewInput={question:input.question,operation:task.operation,conditions:task,...(task.operation==='local'?{conversation_history:input.memory.history,previous_local_draft:task.previous_local_draft,latest_patch:task.latest_patch,conversation_entities:task.conversation_entities}:{}),constraints:input.memory.items,containment,required_first_id:requiredFirst,original:contextRows(trip,day,places),candidate:contextRows(best.next,day,places),schedule:best.evaluation.rows,route_minutes:best.evaluation.total,
    selected_place:selection?{provider_id:selection.provider_id,name:selection.name,kind:selection.kind,category:selection.category,typecode:selection.typecode,source:selection.source}:null,
    route_evidence:best.evaluation.evidence.map(({query,result})=>({query,source:result.source,alternatives:result.alternatives.map(r=>({mode:r.mode,minutes:r.minutes,distance_m:r.distance_m,source:r.source}))})),
    program_errors:validateChanges(trip,best.next,day,task.operation,validationScope,containment,requiredFirst)};
  let reviewed=await run.model('reviewer',reviewInput);
  if(reviewed.pass!==true&&task.operation!=='reorder') {
    // Recheck the same immutable candidate against actual evidence; do not
    // regenerate its order to satisfy an unsupported reviewer assumption.
    reviewed=await run.model('reviewer',{...reviewInput,previous_review:reviewed,recheck:'逐项核对上次意见是否有证据。高德路线耗时已实际取得；咖啡馆包括咖啡店及连锁，除非用户明确排除。仅具体违反用户条件或程序错误可阻止预览，不要求重新选择保留原地点。'});
  }
  if(reviewed.pass!==true&&task.operation!=='reorder')return reply('这份预览还未生成成功：'+(reviewed.issues?.map(x=>x.message).filter(Boolean).join('；')||reviewed.summary||'系统未能确认建议符合全部要求')+'。原行程没有改变。可以补充上述具体信息或重新生成，无需重复选择保留哪些原有地点。','failed');
  if(reviewed.pass!==true) {
    if(run.repairUsed)return reply('这份建议未通过最终检查，原计划保留。'+(reviewed.issues?.[0]?.message||'请缩小调整范围后再试。'));
    run.repairUsed=true;run.report('正在按检查结果修正安排');
    const fixed=construct(await run.model('planner',{...plannerContext,previous:suggestion,correction:reviewed.issues}));
    if(fixed.errors.length)return reply('修正后仍有安排冲突，原计划保留。');
    const evaluation=await evaluate(fixed.next);if(evaluation.errors.length)return reply('修正后的路线仍赶不上安排，原计划保留。');
    best={next:fixed.next,evaluation};
    reviewed=await run.model('reviewer',{question:input.question,constraints:input.memory.items,containment,required_first_id:requiredFirst,original:contextRows(trip,day,places),candidate:contextRows(best.next,day,places),schedule:evaluation.rows,program_errors:[]});
    if(reviewed.pass!==true)return reply('这份预览未能通过核对：'+(reviewed.issues?.map(x=>x.message).filter(Boolean).join('；')||reviewed.summary||'系统没有返回具体原因，请重试')+'。原行程没有改变。');
  }
  run.check();
  if(same(trip.activities,best.next.activities))return reply('按这次比较的路线，当前顺序已经比较顺路，暂不调整。'+(before.total!=null?'当天各站之间合计约 '+before.total+' 分钟。':''),'unchanged');
  // Recheck after any model review/repair: a repaired order must not turn a
  // valid faster original into a slower "optimization".
  if(task.operation==='reorder'&&!before.errors.length&&!validateChanges(trip,trip,day,'reorder',null,containment,requiredFirst).length&&best.evaluation.total>=before.total)return reply('这次没有找到比原顺序更省时的安排，保留原行程。原路线约 '+before.total+' 分钟，这次候选约 '+best.evaluation.total+' 分钟。','unchanged');
  const delta=before.total===null?null:before.total-best.evaluation.total;
  const comparison=delta===null?'调整后交通约 '+best.evaluation.total+' 分钟':delta>0?'交通约 '+before.total+' → '+best.evaluation.total+' 分钟，少走约 '+delta+' 分钟':delta<0?'交通约 '+before.total+' → '+best.evaluation.total+' 分钟，增加 '+(-delta)+' 分钟':'交通耗时约 '+best.evaluation.total+' 分钟，保持相近';
  const finalErrors=validateChanges(trip,best.next,day,task.operation,validationScope,containment,requiredFirst);if(finalErrors.length)return reply('这份调整未通过最终核对：'+finalErrors[0]+'。原行程保留。');
  const payload={id:newId(),trip_id:trip.id,base_version:trip.version,base_hash:await digest(trip),memory_revision:input.memory.revision,day,operation:task.operation,allowed_id:validationScope||null,containment,required_first_id:requiredFirst,next:best.next,expires_at:Date.now()+300000,review:reviewed,program_errors:[],before:before.rows,after:best.evaluation.rows,route_minutes:best.evaluation.total,impacts:describeImpacts(trip,best.next,before.rows,best.evaluation.rows)};
  const proposal={...payload,signature:await sign(payload,env),summary:task.operation==='local'?'在指定范围内联合调整，范围外活动和固定事项保留。':task.operation==='reorder'?'保留原有地点，按路线调整先后顺序。':task.operation==='duration'?'调整指定活动的停留，其他安排保持。':'按你的要求更新地点，保留其他活动。',comparison};
  return {ok:true,answer:'已经把第 '+day+' 天的完整安排一起比较。'+(selection?'推荐的 '+selection.name+' 已放进预览。':'')+'看看这个调整是否合适。',blocks:[{type:'proposal',proposal}],sources:[],task:{status:'preview',issue:null,candidates:[]},route_evidence:best.evaluation.evidence};
}
export async function acceptTripProposal({proposal,current,memory_revision},env) {
  if(!proposal||!isTrip(current))throw Error('无法核对当前行程');
  const {signature,summary,comparison,note,...payload}=proposal;
  const expected=await sign(payload,env);
  if(typeof signature!=='string'||signature.length!==expected.length||[...signature].reduce((x,c,i)=>x|(c.charCodeAt(0)^expected.charCodeAt(i)),0)!==0)throw Error('提案内容已变化，请重新生成');
  if(Date.now()>payload.expires_at)throw Error('路线建议已过期，请重新生成');
  if(current.id!==payload.trip_id||current.version!==payload.base_version||await digest(current)!==payload.base_hash)throw Error('行程已更新，请基于最新安排重新生成');
  if(memory_revision!==payload.memory_revision)throw Error('旅行偏好已改变，请重新生成建议');
  const errors=validateChanges(current,payload.next,payload.day,payload.operation,payload.allowed_id,payload.containment,payload.required_first_id);
  if(errors.length||payload.program_errors.length||payload.review?.pass!==true)throw Error(errors[0]||'提案尚未通过审查');
  return {ok:true,proposal_id:payload.id,next:{...payload.next,version:current.version+1,accepted_proposals:[...new Set([...(current.accepted_proposals||[]),payload.id])].slice(-50)},base_version:current.version};
}
