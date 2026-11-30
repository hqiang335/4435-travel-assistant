import {researchVisitPlan,blankBrief} from './itinerary-research.mjs';
import {suggestOvernightStays} from './planned-stays.mjs';
import {isTrip} from '../public/demo/trip.js';
import {activityGroups,hierarchyErrors,hasActivityPayment} from '../public/demo/trip-groups.js';
import {dayRouteStops,commitmentErrors,nightCandidates} from '../public/demo/overnight.js';
import {visitShelf} from '../public/demo/day-shortlists.js';
import {metersBetween} from './place-discovery.mjs';
import {createDayEvaluator} from './day-transport.mjs';
import {preferredStarts,readStartPreferences} from './preference-start-time.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const dayNames=['一','二','三','四','五','六','七','八','九','十','十一','十二','十三','十四'];
const groupRequest=/^(?:请|麻烦)?(?:帮我|替我)?(?:把|将)?(?:已有|现有|原有|这)?(?:[两一二三四五六七八九十\d]+(?:个)?(?:站|景点|站点|活动)|所有(?:景点|站点|活动))?(?:分成|分为|分到|分配到|排成|拆成)[两一二三四五六七八九十\d]+(?:天|日)$/u;
const previewRequest=/^(?:请|麻烦)?(?:给我|生成|给出|做个|整理)?(?:一份|一个)?(?:可接受的|可以采纳的|可采纳的)?(?:[两一二三四五六七八九十\d]+[日天])?(?:行程|行程方案|计划|预览|方案)$/u;
const keepDuration=/^(?:(?:保留|保持|沿用)(?:各站|原来|现有|原有|游览|的)*(?:时长|停留时间)|(?:时长|停留时间)(?:照旧|不变))$/u;

// A traveler may specify the complete allocation and ask to keep the durations.
// Bind each literal place mention to one existing group. Leave partial,
// conditional and compound requests to the conversation planner.
export function explicitDayAllocation(question,trip){
  if(trip.days.length<2||!/(?:保留|沿用|保持).{0,7}(?:时长|停留时间)|(?:时长|停留时间)(?:照旧|不变)/u.test(question))return null;
  const clauses=question.split(/[，,。；;！!？?\n]/u).map(s=>s.trim()).filter(Boolean);
  const groups=trip.activities.filter(a=>!a.parent_activity_id);
  const used=new Set(),allocation=[];
  for(const clause of clauses){
    const assignment=clause.match(/^第\s*(\d{1,2}|[一二三四五六七八九十]{1,2})\s*天\s*[:：]?\s*(.+)$/u);
    if(!assignment){
      if(!groupRequest.test(clause)&&!previewRequest.test(clause)&&!keepDuration.test(clause)&&!/^不增删(?:景点|站点|活动)$/u.test(clause))return null;
      continue;
    }
    const day=Number(assignment[1])||dayNames.indexOf(assignment[1])+1;
    if(!trip.days.some(d=>d.day===day)||allocation.some(row=>row.day===day))return null;
    const ids=[];
    for(const part of assignment[2].split(/、|和|与|然后|再去|→/u)){
      const mention=part.trim().replace(/^(?:安排去|安排|先去|游览|去|逛)/u,'').trim();
      if(mention.length<2||!/^[\p{L}\p{N}·（）() -]+$/u.test(mention))return null;
      const matches=groups.filter(a=>{
        const name=trip.place_refs[a.place]?.name||'';
        if(name.includes(mention))return true;
        // Common short forms retain the beginning and end of a named place,
        // e.g. 熊猫基地 within 大熊猫繁育研究基地.
        if(mention.length<4)return false;
        const first=name.indexOf(mention.slice(0,2));
        return first>=0&&name.indexOf(mention.slice(2),first+2)>=0;
      });
      if(matches.length!==1||used.has(matches[0].id))return null;
      ids.push(matches[0].id);used.add(matches[0].id);
    }
    allocation.push({day,ids});
  }
  return allocation.length>=2&&used.size===groups.length&&groups.every(a=>allocation.some(d=>d.day===a.day))
    ?allocation.sort((a,b)=>a.day-b.day):null;
}
function fixed(a,trip){
  return a.locked||a.done||a.planned_start!=null||hasActivityPayment(a,trip);
}
function movable(a,trip,keep){
  return !fixed(a,trip)&&!a.day_pinned&&!keep.includes(a.id)&&!visitShelf(trip,a);
}

function mayEstimate(a,trip,policy){
  return !fixed(a,trip)&&!visitShelf(trip,a)&&!policy.keep_minutes?.includes(a.id)&&!policy.preserve_durations&&
    (a.duration_source==='default'||a.duration_source==null&&a.duration===60);
}
const restOn=(trip,day,policy)=>trip.days[day-1].rest_day||policy.rest_days?.includes(day);
const hasSight=(trip,day)=>trip.activities.some(a=>a.day===day&&!a.parent_activity_id&&!visitShelf(trip,a));
function coverage(trip,days,policy){
  return days.filter(d=>!restOn(trip,d,policy)&&hasSight(trip,d)).length;
}
function timingCost(period,start){
  if(start==null)return 0;
  if(period==='morning')return Math.max(0,start-630);
  if(period==='afternoon')return Math.min(60,Math.max(0,780-start));
  if(period==='late')return Math.min(75,Math.max(0,960-start));
  return 0;
}
function loadSpread(trip,days,policy,evaluation){
  const load=days.filter(d=>!restOn(trip,d,policy)).map(d=>{
    const window=trip.days[d-1], rows=trip.activities.filter(a=>a.day===d);
    const transfer=evaluation?.byDay[days.indexOf(d)]?.total||0;
    return rows.reduce((n,a)=>n+a.duration,transfer)/Math.min(540,(window.end??1440)-window.start);
  });
  return load.length?Math.max(...load)-Math.min(...load):0;
}
export function validateAcrossDays(base,next,days,keep=[],policy={}) {
  if(!isTrip(next)||!Array.isArray(days)||days.length<2||new Set(days).size!==days.length||days.some(d=>!base.days[d-1])||!Array.isArray(keep))return ['多日范围或行程无效'];
  const adjustedDays=base.days.map(d=>{
    const bound=policy.starts?.find(r=>r.day===d.day&&days.includes(d.day)&&Number.isInteger(r.start)&&r.start>d.start&&r.start<(d.end??1440));
    return bound?{...d,start:bound.start}:d;
  });
  if(!same({...base,days:adjustedDays,activities:next.activities},next))return ['仅可调整活动顺序和日期，须保留住宿、备选和账目'];
  if(base.activities.length!==next.activities.length||new Set(next.activities.map(a=>a.id)).size!==base.activities.length)return ['行程的站点数不能改变'];
  const issues=[...commitmentErrors(base,next),...hierarchyErrors(next)];
  if(policy.requested_days?.some(({day,ids})=>!same(next.activities.filter(a=>a.day===day&&!a.parent_activity_id).map(a=>a.id),ids)))
    issues.push('须遵守游客指定的日期和站序');
  for(const d of base.days){
    const original=base.activities.filter(a=>a.day===d.day), now=next.activities.filter(a=>a.day===d.day);
    if(!days.includes(d.day)){if(!same(original,now))issues.push('不能改动所选日期之外的安排');continue;}
    if(restOn(base,d.day,policy)&&!same(original,now))issues.push('保留指定休息日的原安排');
    if(original.length&&!now.length)issues.push('保留每个已安排日期的游览');
    original.forEach((a,index)=>{
      const b=next.activities.find(x=>x.id===a.id);
      const change=policy.updates?.find(u=>u.id===a.id);
      const time=change&&mayEstimate(a,base,policy)&&Number.isInteger(change.minutes)&&change.minutes>=15&&change.minutes<=720
        ?{duration:change.minutes,duration_source:'guide'}:{};
      const expected=b&&{...a,day:b.day,...time,...(keep.includes(a.id)&&a.day===b.day&&b.day_pinned===true&&!fixed(a,base)&&{day_pinned:true})};
      if(!b||!same(expected,b)){issues.push('须保留原活动、停留和备注');return;}
      if(!days.includes(b.day)||!movable(a,base,keep)&&a.day!==b.day)issues.push('这项安排必须留在原日期');
      if((fixed(a,base)||visitShelf(base,a))&&now[index]?.id!==a.id)issues.push('已确定的时刻、用餐及酒店站序必须保留');
    });
  }
  if(Number.isInteger(policy.minimum_occupied)&&coverage(next,days,policy)<policy.minimum_occupied)issues.push('须保留预览中实际安排游览的日期');
  return [...new Set(issues)];
}

// Use coordinates to shortlist orders. Only verified travel times can justify an offer.
export function geographicOrders(trip,days,places,keep=[],repair=false,policy={}) {
  const original=days.map(d=>activityGroups(trip.activities.filter(a=>a.day===d)));
  const groups=original.flat(), byId=new Map(groups.map(g=>[g[0].id,g]));
  const originalOrder=original.map(list=>list.map(g=>g[0].id));
  const anchors=days.map(d=>[trip.days[d-2]?.overnight_place,trip.days[d-1].overnight_place]);
  const distances=new Map();
  function distance(a,b){
    const k=a+'|'+b;
    if(!distances.has(k))distances.set(k,metersBetween(places[a],places[b])??Infinity);
    return distances.get(k);
  }
  const active=days.map(d=>!restOn(trip,d,policy)),capacity=days.map(d=>Math.min(540,(trip.days[d-1].end??1440)-trip.days[d-1].start));
  const spread=policy.balance_days||days.some((day,i)=>active[i]&&!hasSight(trip,day));
  const byGuide=new Map((policy.requested_days||policy.order||[]).filter(d=>Number.isInteger(d?.day)&&Array.isArray(d.ids)).map(d=>[d.day,d.ids]));
  function score(order){
    const loads=[];let distanceCost=0,missed=0,over=0,preference=0;
    for(const [i,ids] of order.entries()){
      const rows=ids.flatMap(id=>byId.get(id));
      if(active[i]&&!rows.some(a=>!a.parent_activity_id&&!visitShelf(trip,a)))missed++;
      const stops=[anchors[i][0],...rows.map(a=>a.place),anchors[i][1]].filter(Boolean);
      let total=0;for(let j=1;j<stops.length;j++)total+=distance(stops[j-1],stops[j]);
      // A missing hotel does not teleport the party to the next day's region.
      const prior=order[i-1]?.at(-1);
      if(i>0&&days[i]===days[i-1]+1&&!anchors[i][0]&&prior&&stops[0])distanceCost+=distance(byId.get(prior).at(-1).place,stops[0]);
      distanceCost+=total;
      let minute=trip.days[days[i]-1].start;
      for(const a of rows){
        distanceCost+=timingCost(policy.timing?.find(t=>t.id===a.id)?.period,minute)*150;
        minute+=a.duration;
      }
      const workload=rows.reduce((sum,a)=>sum+a.duration,0);
      if(active[i])loads.push(workload/capacity[i]);
      over+=Math.max(0,workload-(trip.days[days[i]-1].end??1440)+trip.days[days[i]-1].start);
      const suggested=byGuide.get(days[i]);
      if(suggested)for(const [j,id] of ids.entries())preference+=suggested.includes(id)?Math.abs(j-suggested.indexOf(id)):3;
    }
    return distanceCost+(spread?missed*1e8+over*5000+(loads.length?Math.max(...loads)-Math.min(...loads):0)*18000:0)+preference*1200;
  }
  const protectedSlots=original.map(list=>list.flat().map((a,i)=>fixed(a,trip)||visitShelf(trip,a)?[i,a.id]:null).filter(Boolean));
  function allowed(order){
    return order.every((list,i)=>{
      if(restOn(trip,days[i],policy)&&!same(originalOrder[i],list)||originalOrder[i].length&&!list.length)return false;
      const rows=list.flatMap(id=>byId.get(id));
      return protectedSlots[i].every(([slot,id])=>rows[slot]?.id===id)&&
        list.every(id=>byId.get(id).every(a=>a.day===days[i]||movable(a,trip,keep)));
    });
  }
  function materialize(order){
    const rows=new Map(days.map((d,i)=>[d,order[i].flatMap(id=>byId.get(id).map(a=>a.day===d?a:{...a,day:d}))]));
    return {...trip,activities:trip.days.flatMap(d=>rows.get(d.day)||trip.activities.filter(a=>a.day===d.day))};
  }
  const originalKey=JSON.stringify(originalOrder),finalists=new Map();
  let recommended;
  if(byGuide.size){
    const suggested=days.map(d=>byGuide.get(d)||[]);
    if(suggested.flat().length===groups.length&&new Set(suggested.flat()).size===groups.length&&suggested.flat().every(id=>byId.has(id))&&allowed(suggested))
      recommended=suggested;
  }
  if(policy.requested_days)return recommended?[materialize(recommended)]:[];
  let order=originalOrder, cost=score(order);
  for(let pass=0;pass<Math.max(6,days.length);pass++){
    let best=order,bestCost=cost;
    function consider(candidate){
      if(!allowed(candidate))return;
      const n=score(candidate);
      if(n>=cost-1&&!repair||repair&&JSON.stringify(candidate)===originalKey)return;
      if(n<bestCost){best=candidate;bestCost=n;}
      if(finalists.size<4||n<Math.max(...finalists.values())){
        finalists.set(JSON.stringify(candidate),n);
        if(finalists.size>4)finalists.delete([...finalists].sort((a,b)=>b[1]-a[1])[0][0]);
      }
    }
    for(let i=0;i<days.length;i++)for(let j=0;j<order[i].length;j++){
      const id=order[i][j];
      for(let k=0;k<days.length;k++)for(let l=0;l<=order[k].length;l++){
        if(i===k&&(l===j||l===j+1))continue;
        if(l<order[k].length&&(k>i||k===i&&l>j)){
          const swap=order.map(list=>[...list]);
          [swap[i][j],swap[k][l]]=[swap[k][l],id];consider(swap);
        }
        // Keep the number of visits balanced. A move can reduce an existing imbalance.
        if(i!==k&&!spread&&!repair&&order[i].length<=order[k].length+1)continue;
        const move=order.map(list=>[...list]);move[i].splice(j,1);
        move[k].splice(i===k&&j<l?l-1:l,0,id);consider(move);
      }
    }
    if(best===order)break;
    order=best;cost=bestCost;
  }
  if(recommended)finalists.set(JSON.stringify(recommended),score(recommended));
  return [...finalists].sort((a,b)=>a[1]-b[1]).map(([k])=>materialize(JSON.parse(k)));
}

export async function planAcrossDays(input,task,env,run,{detail,providerFetch,protectedActivity,proposalReply,researchOptions}){
  const {trip}=input, reply=answer=>({ok:true,answer,blocks:[],sources:[]});
  const days=[...new Set(task.planning_days?.length?task.planning_days:trip.days.map(d=>d.day))].sort((a,b)=>a-b);
  if(days.length<2||days.some(d=>!trip.days[d-1]))return reply('请在这份行程中选择至少两个已有日期来比较。');
  const keep=[...new Set(task.keep_on_day||[])];
  if(keep.some(id=>!trip.activities.some(a=>a.id===id)))return reply('有一项希望保留日期的安排未能对应到行程。请确认地点后再调整。');
  const policy={keep_minutes:task.keep_minutes||[],preserve_durations:task.preserve_durations===true,rest_days:task.rest_days||[],balance_days:task.balance_days===true};
  if(task.requested_days)policy.requested_days=task.requested_days;
  const hints=await readStartPreferences(input.memory.items,days,input.question,run);
  const starts=preferredStarts(trip,days,input.memory.items,hints).filter(s=>!restOn(trip,s.day,policy));
  for(const {day,start} of starts){
    const clash=trip.activities.find(a=>a.day===day&&(a.done||a.locked||a.planned_start!=null)&&(a.done?a.start:a.locked?a.fixed:a.planned_start)-(a.arrival_buffer||0)<start);
    if(clash)return reply('第 '+day+' 天的「'+trip.place_refs[clash.place].name+'」已有更早的固定时段，和出发要求冲突。请先决定当天提前出发，还是调整预约。');
    if(start>=(trip.days[day-1].end??1440))return reply('第 '+day+' 天的出发要求已超过当天可用时段，请先调整该日时段或本次行程要求。');
  }
  if(starts.length)policy.starts=starts;
  const acts=trip.activities.filter(a=>days.includes(a.day)), stops=days.flatMap(d=>dayRouteStops(trip,d));
  if(!acts.length)return reply('这些日期还没有想去的地方。先加入几个景点，就可以一起分天。');
  run.planCapacity?.(acts.length,days.length);
  const blank=days.filter(d=>!restOn(trip,d,policy)&&!hasSight(trip,d));
  const spreading=blank.length>0||policy.balance_days;
  const visits=acts.filter(a=>!visitShelf(trip,a)).map(a=>({id:a.id,name:trip.place_refs[a.place].name,day:a.day,parent:a.parent_activity_id,
    estimate:!restOn(trip,a.day,policy)&&mayEstimate(a,trip,policy),minutes:a.duration,fixed_date:!movable(a,trip,keep)}));
  const needsGuide=(spreading&&!policy.requested_days)||visits.some(v=>v.estimate);
  const refs=[...new Set(stops.map(a=>a.place))],places={};
  // Resolve identities before researching by name, then share the same records with routing.
  for(const id of refs){
    if(run.usage?.tool_calls>=(run.limits?.tools??32)||run.usage?.provider_calls>=(run.limits?.providers??48)-2)return reply('本轮地图查询已用完。可以先选择两三天比较。');
    run.check();places[id]=await detail(trip.place_refs[id].providerId);
    if(!places[id]?.location)return reply('暂未查到'+trip.place_refs[id].name+'的位置，无法核对这段路线。');
  }
  const brief=needsGuide&&researchOptions?await researchVisitPlan(input,days,visits,env,researchOptions):blankBrief();
  policy.updates=brief.updates;policy.timing=brief.timing;
  const working={...trip,days:trip.days.map(d=>starts.some(s=>s.day===d.day)?{...d,start:starts.find(s=>s.day===d.day).start}:d),activities:trip.activities.map(a=>{
    const u=brief.updates.find(v=>v.id===a.id);return u?{...a,duration:u.minutes,duration_source:'guide'}:a;
  })};
  const cache=new Map();
  const evaluators=days.map(day=>createDayEvaluator({day,places,env,run,providerFetch,protectedActivity,cache,
    memory:input.memory.items.filter(m=>m.scope?.type!=='day'||m.scope.day===day)}));
  async function evaluate(plan,baseline){
    const byDay=[];
    for(const [i,d] of days.entries()){
      if(baseline&&trip.days[d-1].start===plan.days[d-1].start&&same(dayRouteStops(trip,d),dayRouteStops(plan,d)))byDay.push(baseline.byDay[i]);
      else byDay.push(await evaluators[i](plan));
    }
    return {byDay,rows:byDay.flatMap(v=>v.rows),errors:byDay.flatMap(v=>v.errors),evidence:byDay.flatMap(v=>v.evidence),
      total:byDay.some(v=>v.total==null)?null:byDay.reduce((n,v)=>n+v.total,0)};
  }
  run.report('正在核对各天路线，包括离店和回酒店的交通');
  const before=await evaluate(trip);
  const repair=before.errors.length>0;
  const options=geographicOrders(working,days,places,keep,repair,{...policy,order:brief.order});
  if(brief.updates.length||starts.length)options.push(working);
  const startCoverage=coverage(trip,days,policy);
  // Treat the guide's preferred time of day and grouping as advice. A train
  // deadline or an overfull day is still rejected by the schedule evaluator.
  const recommended=new Map(brief.order.filter(row=>days.includes(row?.day)&&Array.isArray(row.ids)).map(row=>[row.day,row.ids]));
  function merit(plan,result){
    let change=0;
    for(const [day,ids] of recommended){
      const rows=plan.activities.filter(a=>a.day===day&&!a.parent_activity_id);
      for(const [i,a] of rows.entries()){
        const index=ids.indexOf(a.id);
        change+=index<0?8:Math.min(3,Math.abs(i-index))*3;
      }
    }
    const timing=result.rows.reduce((sum,row)=>sum+timingCost(brief.timing.find(t=>t.id===row.id)?.period,row.start),0);
    return result.total+change+timing+(spreading?loadSpread(plan,days,policy,result)*170:0);
  }
  const originalMerit=merit(trip,before);
  const feasible=[];
  let best, missing='', blocked='';
  for(const next of options){
    if(validateAcrossDays(trip,next,days,keep,policy).length)continue;
    const filled=coverage(next,days,policy);
    if(blank.length&&filled===startCoverage&&acts.some(a=>movable(a,trip,keep)))continue;
    if(best&&best.filled>filled)continue;
    const evaluation=await evaluate(next,before);
    if(evaluation.total==null){missing=evaluation.errors[0]||'部分交通耗时待定';continue;}
    if(evaluation.errors.length){blocked=evaluation.errors[0];continue;}
    if(evaluation.rows.filter(r=>r.start==null).length>before.rows.filter(r=>r.start==null).length)continue;
    const value=merit(next,evaluation);
    if(!policy.requested_days&&!repair&&!brief.updates.length&&!starts.length&&filled<=startCoverage&&value>=originalMerit)continue;
    const candidate={next,evaluation,filled,value};
    feasible.push(candidate);
    if(!best||filled>best.filled||filled===best.filled&&value<best.value)best=candidate;
  }
  const newPins=keep.filter(id=>{const a=trip.activities.find(x=>x.id===id);return a&&!a.day_pinned&&!fixed(a,trip)&&days.includes(a.day);});
  if(policy.requested_days&&!best){
    const held=acts.filter(a=>!movable(a,trip,keep)&&policy.requested_days.some(d=>d.day!==a.day&&d.ids.includes(a.id)));
    return reply('你指定的分天暂时无法生成预览。'+(blocked||missing||(held.length?'已固定日期或预约的站点为'+held.map(a=>trip.place_refs[a.place].name).join('、'):'需要核对各日可用时段和已固定的站序'))+'。');
  }
  if(!best&&!blank.length&&newPins.length&&!before.errors.length)best={next:{...trip,activities:trip.activities.slice()},evaluation:before};
  if(!best&&before.total===null)return reply('有路段尚未取得耗时，暂时无法可靠比较跨日调整。'+(before.errors[0]||''));
  if(!best&&blank.length){
    const immovable=acts.filter(a=>!movable(a,trip,keep)).map(a=>trip.place_refs[a.place].name);
    const reason=blocked||missing||(immovable.length?'受到日期或预约限制的有'+immovable.join('、'):activityGroups(acts).length<2?'只有一组可独立游览的地点':'当前可用时段和地点分组限制了调动');
    return reply('第 '+blank.join('、')+' 天有空档。这次未能分出可行的游览安排。'+reason+'。');
  }
  const target=best?.next||trip;
  const undecided=trip.days.filter(d=>d.day<trip.days.length&&!d.overnight_place&&(days.includes(d.day)||days.includes(d.day+1))&&
    target.activities.some(a=>a.day===d.day)&&target.activities.some(a=>a.day===d.day+1));
  const pendingNote=undecided.length?'第 '+undecided.map(d=>d.day).join('、')+' 晚住宿待选，交通合计尚未计入这晚的接驳。':'';
  const hotelOptions={...researchOptions,run,providerFetch,hotelBudget:task.hotel_nightly_budget};
  async function hotels(plan,rows){return task.suggest_stays===false||!researchOptions?[]:suggestOvernightStays(plan,days,rows,places,env,hotelOptions);}
  if(!best){
    const result=reply('所选日期目前的交通合计约 '+before.total+' 分钟。'+pendingNote+(before.errors[0]?'现有安排需要处理：'+before.errors[0]+'。':'')+(blocked?'比较的方案会碰到限制：'+blocked+'。':missing?'还有路段待核对：'+missing+'。':'这次核对后，建议保留现在的分天和顺序。'));
    result.blocks=await hotels(trip,before.rows);return result;
  }
  // Independently replay each undecided night with the same hotel on both versions.
  // With multiple interdependent nights, the traveler must settle a stay before a combined claim.
  const routeChanged=!same(best.next.activities,trip.activities);
  const withOptions=(routeChanged&&!spreading&&!policy.requested_days?undecided:[]).map(d=>({night:d.day,ids:nightCandidates(trip,d.day)})).filter(n=>n.ids.length);
  if(withOptions.length>1)return reply('第 '+withOptions.map(n=>n.night).join('、')+' 晚都有待选酒店，连住或换店会改变中间一天的两端。先在住宿栏比较并选定其中一晚，再重新统筹。');
  const sensitivity=[];
  for(const {night,ids} of withOptions)for(const id of ids){
    const name=trip.place_refs[id].name;
    if(!places[id]){
      if(run.usage?.tool_calls>=(run.limits?.tools??32)||run.usage?.provider_calls>=(run.limits?.providers??48)-2)return reply('剩余路线查询不足以核对 '+name+'。请在第 '+night+' 天比较住宿通勤后再统筹。');
      places[id]=await detail(trip.place_refs[id].providerId);
    }
    const withHotel=plan=>({...plan,days:plan.days.map(d=>d.day===night?{...d,overnight_place:id}:d)});
    const a=withHotel(trip),b=withHotel(best.next);
    let prior=before.total,after=best.evaluation.total,known=true;
    for(const [i,d] of days.entries())if(d===night||d===night+1){
      const priorDay=await evaluators[i](a),nextDay=await evaluators[i](b);
      if(priorDay.total==null||nextDay.total==null||nextDay.errors.length){known=false;break;}
      prior+=priorDay.total-before.byDay[i].total;
      after+=nextDay.total-best.evaluation.byDay[i].total;
    }
    if(!known)return reply('把第 '+night+' 晚的备选「'+name+'」算进去后，部分路线或预约衔接还无法确认。请在住宿栏核对两段通勤，再决定是否换天。');
    if(!repair&&after>=prior)return reply('景点换天后，在「'+name+'」住宿的情况下，所选日期交通约从 '+prior+' 到 '+after+' 分钟。住哪一头会影响这次调整，建议先定第 '+night+' 晚的酒店。');
    sensitivity.push(name+'约 '+prior+' → '+after+' 分钟');
  }
  function pinRequested(candidate){
    if(!newPins.length)return candidate;
    const pin=a=>newPins.includes(a.id)?{...a,day_pinned:true}:a;
    return {...candidate,next:{...candidate.next,activities:candidate.next.activities.map(pin)},
      evaluation:{...candidate.evaluation,rows:candidate.evaluation.rows.map(pin)}};
  }
  const reviewRows=rows=>rows.map(({id,day,name,start,end,duration,locked,day_pinned,hotel_boundary,parent_activity_id,leg})=>({
    id,day,name,start,end,duration,locked,day_pinned,hotel_boundary,parent_activity_id,
    ...(leg&&{leg:{from:leg.from,mode:leg.mode,minutes:leg.minutes}})
  }));
  async function review(candidate){
    const result=await run.model('reviewer',{question:input.question,operation:'multi_day',scope_days:days,keep_on_day:keep,constraints:input.memory.items,
      dates:days.map(n=>({date:trip.days[n-1].date,day:n,start:candidate.next.days[n-1].start,end:trip.days[n-1].end,rest:!!restOn(trip,n,policy)})),
      guide_durations:brief.updates,suggested_periods:brief.timing,original_stays:days.map(n=>trip.days[n-1].overnight_place||null),
      lodging_stage:task.suggest_stays===false?'游客本轮不需要住宿推荐':'核对景点后，按通过方案的晚间末站与次晨首站单独查飞猪备选。游客尚未选店时接驳不计入对比。',
      unknown_stays:pendingNote,original_schedule:reviewRows(before.rows),schedule:reviewRows(candidate.evaluation.rows),
      original_route_minutes:before.total,route_minutes:candidate.evaluation.total,program_errors:validateAcrossDays(trip,candidate.next,days,keep,policy)});
    run.trace?.push({stage:'multi_day_review',pass:result.pass===true,issues:Array.isArray(result.issues)?result.issues.slice(0,4):[],days:candidate.evaluation.byDay.map(d=>d.rows.length)});
    return result;
  }
  best=pinRequested(best);
  let reviewed=await review(best);
  if(reviewed.pass!==true&&spreading&&(!run.usage||run.usage.model_calls<6)){
    const backup=feasible.filter(c=>c.filled===best.filled&&!same(c.next.activities.map(a=>[a.id,a.day]),best.next.activities.map(a=>[a.id,a.day])))
      .sort((a,b)=>a.value-b.value)[0];
    if(backup){best=pinRequested(backup);reviewed=await review(best);}
  }
  if(reviewed.pass!==true){
    const reason=(Array.isArray(reviewed.issues)?reviewed.issues:[]).find(x=>typeof x?.message==='string')?.message||blocked||before.errors[0]||'还需要确认可用日期或已固定的时段';
    return {...reply('这次方案暂未采用。'+reason),sources:brief.sources,blocks:brief.blocks};
  }
  run.check();
  const moved=trip.activities.filter(a=>best.next.activities.find(b=>b.id===a.id)?.day!==a.day);
  const changes=moved.length?moved.map(a=>trip.place_refs[a.place].name+'（第 '+a.day+' 天 → 第 '+best.next.activities.find(b=>b.id===a.id).day+' 天）').join('、'):same(trip.activities.map(a=>a.id),best.next.activities.map(a=>a.id))?'各站保留原日期和顺序。':'各站保留原日期，调整当天顺序。';
  const startNote=starts.map(s=>'第 '+s.day+' 天按偏好从 '+String(Math.floor(s.start/60)).padStart(2,'0')+':'+String(s.start%60).padStart(2,'0')+' 开始').join('，');
  const summary=changes+(startNote?' '+startNote+'。':'')+(pendingNote?' '+pendingNote:'')+(newPins.length?' 接受后固定游览日期：'+newPins.map(id=>trip.place_refs[trip.activities.find(a=>a.id===id).place].name).join('、')+'。':'');
  const countText=days.map(d=>'第 '+d+' 天 '+activityGroups(best.next.activities.filter(a=>a.day===d)).length+' 站').join('，');
  const longest=brief.updates.filter(u=>u.minutes>=150).sort((a,b)=>b.minutes-a.minutes)[0];
  const mainVisit=longest&&best.next.activities.find(a=>a.id===longest.id);
  const morning=brief.timing.find(t=>t.period==='morning'&&best.evaluation.rows.some(r=>r.id===t.id&&r.start<=630));
  const firstMorning=morning&&best.evaluation.rows.find(a=>a.id===morning.id);
  const timingNote=firstMorning&&firstMorning.id!==mainVisit?.id?' '+firstMorning.name+'放在上午，适合早点逛。':'';
  const highlight=mainVisit?' 第 '+mainVisit.day+' 天'+(firstMorning?.id===mainVisit.id?'上午':'')+'给'+trip.place_refs[mainVisit.place].name+'预留了 '+(mainVisit.duration%60?mainVisit.duration+' 分钟':mainVisit.duration/60+' 小时')+'。':'';
  const unresolved=visits.filter(v=>v.estimate&&!brief.updates.some(u=>u.id===v.id));
  const durationNote=unresolved.length?' '+unresolved.map(v=>v.name).join('、')+'的适用游览用时待核实，暂沿用原停留。':'';
  policy.minimum_occupied=coverage(best.next,days,policy);
  const stayBlocks=await hotels(best.next,best.evaluation.rows);
  const result=await proposalReply({input,task:{...task,day:days[0]},env,before,best,reviewed,scopeDays:days,keepIds:keep,policy,
    partialTravel:undecided.length>0,summary,answer:countText+'。'+(brief.updates.length?'已按游览资料估算 '+brief.updates.length+' 站的停留。':'')+
      highlight+timingNote+(stops.some(a=>a.hotel_boundary)?'已计入所选酒店的接驳。':'')+durationNote+
      (sensitivity.length?'分别试住备选时，所选日期交通为 '+sensitivity.join('，')+'。酒店仍由你选择。':'')});
  if(result.blocks.some(b=>b.type==='proposal')){
    result.blocks.push(...stayBlocks,...brief.blocks);result.sources=brief.sources;
  }
  return result;
}
