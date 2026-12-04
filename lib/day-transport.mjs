import {visitTiming,breakTitle} from '../public/demo/meal-breaks.js';
import {point} from './place-discovery.mjs';
import {get_routes} from './route-service.mjs';
import {legPreference, selectedRoute, transportLabel} from '../public/demo/leg-transport.js';
import {dayRouteStops} from '../public/demo/overnight.js';
import {routeKey} from '../public/demo/route-cache.js';
import {visitSequence,departureBefore,outsideParkWindow} from '../public/demo/trip-groups.js';

const time = n => n == null ? '时间待定' : String(Math.floor(n / 60)).padStart(2,'0') + ':' + String(n % 60).padStart(2,'0');
export {time as formatDayTime};

// 平台营业时段（opening_today/opening_hours）→ {open,close} 分钟。
// 重复时段取最早开门/最晚打烊，不因重复就丢弃整项（诊断: 10:00-22:00 10:00-22:00）。
function openingWindow(place){
  const text = String(place?.opening_today || place?.opening_hours || '').trim();
  if(!text) return null;
  const segments = [...text.matchAll(/(\d{1,2}):(\d{2})\s*[-–~至]\s*(\d{1,2}):(\d{2})/g)];
  if(!segments.length) return null;
  let open = 1440, close = 0;
  for (const [,h1,m1,h2,m2] of segments) {
    const o = Number(h1) * 60 + Number(m1), c = Number(h2) * 60 + Number(m2);
    if (o < open) open = o;
    if (c > close) close = c;
  }
  return close > open ? {open, close} : null;
}

export function createScheduleEvaluator({days,trip,memory,...options}){
  const cache=new Map();
  const evaluators=new Map(days.map(day=>[day,createDayEvaluator({...options,day,cache,
    memory:memory.filter(m=>m.scope?.type!=='day'||m.scope.day===day)})]));
  const evaluateDay=(day,plan)=>evaluators.get(day)(plan);
  async function evaluate(plan,baseline){
    const byDay=[];
    for(const [i,day] of days.entries()){
      const sameWindow=baseline&&trip.days[day-1].start===plan.days[day-1].start&&trip.days[day-1].end===plan.days[day-1].end;
      if(sameWindow&&JSON.stringify(dayRouteStops(trip,day))===JSON.stringify(dayRouteStops(plan,day)))byDay.push(baseline.byDay[i]);
      else byDay.push(await evaluateDay(day,plan));
    }
    return {byDay,rows:byDay.flatMap(v=>v.rows),errors:byDay.flatMap(v=>v.errors),evidence:byDay.flatMap(v=>v.evidence),hours_notes:byDay.flatMap(v=>v.hours_notes),
      total:byDay.some(v=>v.total==null)?null:byDay.reduce((n,v)=>n+v.total,0)};
  }
  return {evaluate,evaluateDay};
}

export function describeDaySchedule(rows){
  const lines=[];
  for(const row of rows){
    const transfer=row.leg&&Number.isFinite(row.leg.minutes)?'（从上一站'+row.leg.label+'约 '+row.leg.minutes+' 分钟）':'';
    const onsite=row.breaks?.find(b=>b.meal==='rest'&&b.start!=null&&b.end<=row.end);
    const visit=row.duration>0?'，'+(onsite?'游览 ':'')+row.duration+' 分钟'+(onsite?'，另留 '+onsite.minutes+' 分钟休息':''):'';
    lines.push('- '+row.time+' '+row.name+visit+transfer+'。');
    for(const slot of row.breaks||[]){
      const cap=slot.budget_per_person!=null?'，每人上限 '+slot.budget_per_person+' 元':'';
      lines.push('- '+(slot.start==null?'时间待定':time(slot.start)+'–'+time(slot.end))+' '+breakTitle(slot)+'，预留 '+slot.minutes+' 分钟'+cap+'。');
    }
  }
  return lines.join('\n');
}

export function canArrangeLeg(activity) {
  // Older planner-created stops sometimes stored walking with no choice index.
  // The manual picker always writes a choice, including zero.
  return !activity.travel_mode || activity.travel_mode === 'auto' || Boolean(activity.route_from) ||
    activity.travel_mode === 'walking' && activity.route_choice == null;
}

export function createDayEvaluator({day, places, memory, env, run, providerFetch, protectedActivity, cache = new Map()}) {
  async function lookup(query) {
    const key = routeKey(query);
    if (cache.has(key)) return cache.get(key);
    if (run.usage?.tool_calls >= (run.limits?.tools??32) || run.usage?.provider_calls >= (run.limits?.providers??48)-2)
      return {ok:false,message:'本轮路线查询已达上限'};
    const result = await run.tool('plan_route',query,() => get_routes(query,env,providerFetch));
    cache.set(key,result);
    if (query.mode === 'auto' && result.selection_reason === 'compared_durations')
      cache.set(routeKey({...query,mode:'fastest'}),result);
    if (result.resolved_mode) {
      const concrete = {...query,mode:result.resolved_mode,priority:'time'};
      cache.set(routeKey(concrete),{...result,query:concrete,compared_modes:undefined});
    }
    return result;
  }
  return async function evaluate(trip, requestedMode = null, adviceOnly = false) {
    const window = trip.days.find(d => d.day === day);
    const acts = dayRouteStops(trip,day), rows = [], errors = [], evidence = [];
    const timings=new Map(),earliestTimings=new Map(),hoursNotes=[];
    let total = 0, complete = true;
    for (const legContext of visitSequence(acts)) {
      const {activity:a,previous,parent}=legContext;
      let end=departureBefore(legContext,timings,window.start);
      const earliestEnd=departureBefore(legContext,earliestTimings,window.start);
      let minutes = 0, leg = null;
      if (previous && !a.done) {
        const from = places[previous.place], to = places[a.place];
        const pref = legPreference(previous,a,from,to);
        const canSelect = requestedMode && (adviceOnly || canArrangeLeg(a) && !protectedActivity(a,trip));
        const mode = canSelect ? (pref.within && requestedMode !== 'cycling' ? 'walking' : requestedMode) : pref.mode;
        const depart = Number.isInteger(end) && end < 1440 ? window.date + 'T' + time(end) + ':00+08:00' : '';
        let result, query;
        if(previous.pending_place||a.pending_place) result={pending:true,message:'餐馆待定，选店后核验接驳'};
        else if (!from?.location || !to?.location) result = {message:'地点位置尚未核实'};
        else if (!depart && ['transit','subway'].includes(mode)) result = {message:'出发时间待定，暂无法核对公共交通'};
        else {
          const timedPolicy = !['auto','fastest'].includes(mode) && (canSelect || a.route_from === previous.id);
          query = {city:trip.city,city_code:from.city_code || '',origin:point(from),destination:point(to),coordinate_system:'GCJ-02',mode,departure_at:depart,...(timedPolicy&&{priority:'time'})};
          result = await lookup(query);
        }
        const route = selectedRoute(result,canSelect ? undefined : pref.choice);
        const name = trip.place_refs[previous.place].name;
        leg = {from_id:previous.id,from:name,mode:route?.mode,label:transportLabel(route || {mode}),minutes:route?.minutes ?? null,
          note:pref.manual && !canSelect ? '沿用已选方式' : adviceOnly && pref.manual && route?.mode!==pref.mode ? '当前已选'+transportLabel({mode:pref.mode}) : pref.within && mode==='walking' ? '园内步行' : '',
          choice:route ? result.alternatives.indexOf(route) : null,compared:result.compared_modes || [],
          lines:[...new Set((route?.steps || []).filter(s => s.mode === 'transit' && s.line).map(s => s.line.replace(/[（(].*$/,'')))]};
        // A pinned leg still deserves an answer about faster alternatives, without changing the saved choice or its downstream departure.
        if (query && requestedMode && !canSelect && !pref.within && mode!==requestedMode && !(mode==='auto' && requestedMode==='fastest' && result.selection_reason==='compared_durations')) {
          const alternativeQuery = {...query,mode:requestedMode};
          if (['transit','subway'].includes(requestedMode) && !depart) {
            leg.compared = [{mode:requestedMode,label:transportLabel({mode:requestedMode}),minutes:null,status:'departure_unknown'}];
          } else {
            const alternatives = await lookup(alternativeQuery);
            const choice = selectedRoute(alternatives);
            leg.compared = alternatives.compared_modes || [{mode:requestedMode,label:transportLabel(choice || {mode:requestedMode}),minutes:choice?.minutes ?? null,status:alternatives.status}];
          }
        }
        if (!route) {
          leg.missing = result.message || '未取得可用路线';
          if(!result.pending)errors.push(name+' → '+trip.place_refs[a.place].name+'：'+leg.missing);
          if(!a.pending_place)end = null; complete = false;
        } else {
          minutes = route.minutes; total += minutes;
          evidence.push({query,result});
        }
      }
      const earliestArrival = earliestEnd == null ? null : earliestEnd + minutes, arrival = end === null ? null : end + minutes;
      const fixed = a.done ? a.start : a.locked ? a.fixed : a.planned_start;
      const timing = visitTiming(a,arrival), start = timing.start;
      if (!a.done && fixed != null) {
        if (earliestArrival != null && earliestArrival > fixed - (a.arrival_buffer || 0)) errors.push(trip.place_refs[a.place].name+' 赶不上固定时间');
        else if (arrival === null) errors.push('前段时间待定，无法确认能否赶上 '+trip.place_refs[a.place].name);
      }
      const earliest=visitTiming(a,earliestArrival);
      if(outsideParkWindow(legContext,timing,timings)||outsideParkWindow(legContext,earliest,earliestTimings))
        errors.push(trip.place_refs[a.place].name+' 连同接驳超出 '+trip.place_refs[parent.place].name+' 的已安排游玩时段，或和园内休息冲突');
      timings.set(a.id,timing);earliestTimings.set(a.id,earliest);
      if (start !== null && window.start != null && start < window.start || earliest.departure != null && earliest.departure > (window.end ?? 1440)) errors.push('活动超出当天可用时段');
      // 规划主动核对营业时间：排到开门前或打烊后作为软提示（不否决方案），不再默认按 9:00 起排而不检查。
      const hours = openingWindow(places[a.place]);
      if (hours && start !== null) {
        const finish = start + (a.duration ?? 0);
        if (start < hours.open) hoursNotes.push(trip.place_refs[a.place].name+' 平台资料显示 '+time(hours.open)+' 才开始营业，当前排 '+time(start)+' 起');
        else if (hours.close < 1440 && finish > hours.close) hoursNotes.push(trip.place_refs[a.place].name+' 平台资料显示营业到 '+time(hours.close)+'，当前安排会超出');
      }
      for (const m of memory.filter(m => m.active && m.key === 'morning_anchor')) {
        if ((m.value === trip.place_refs[a.place].providerId || m.text?.includes(trip.place_refs[a.place].name)) && (start === null || start >= 720)) errors.push(trip.place_refs[a.place].name+' 需要保留在上午');
      }
      rows.push({id:a.id, day, hotel_boundary:a.hotel_boundary, locked:a.locked, day_pinned:a.day_pinned, place:a.place, parent_activity_id:a.parent_activity_id, ...(a.within_parent&&{within_parent:true}), name:trip.place_refs[a.place].name,
        pending_place:a.pending_place,meal_period:a.meal_period,start,end:timing.end,departure:timing.departure,...(timing.breaks.length&&{breaks:timing.breaks}),duration:a.duration,time:start === null ? '时间待定' : timing.end === null ? time(start)+' 起' : start === timing.end ? time(start) : time(start)+'–'+time(timing.end),leg});
    }
    return {rows,total:complete ? total : null,errors:[...new Set(errors)],hours_notes:hoursNotes,evidence};
  };
}

export function travelAdvice(evaluation) {
  const rows = evaluation.rows.filter(r => r.leg);
  if (!rows.length) return '当天还没有需要接驳的两站。';
  const answer = rows.map(({name,leg}) => {
    const heading = leg.from+' → '+name;
    if (leg.minutes == null) return '- **'+heading+'**　'+leg.missing+'。';
    const alternatives = leg.compared.filter(c => c.mode !== leg.mode).map(c => c.minutes != null ? c.label+'约 '+c.minutes+' 分钟' :
      c.status === 'departure_unknown' ? '出发时间待定，公共交通尚未比较' : c.label+'暂无耗时');
    const detail = [leg.note,...alternatives].filter(Boolean).join('，');
    return '- **'+heading+'**　'+leg.label+'约 '+leg.minutes+' 分钟'+(leg.lines.length?'（'+leg.lines.join(' → ')+'）':'')+'。'+(detail?detail+'。':'');
  });
  const notes = [];
  if (evaluation.total !== null) notes.push('各段交通合计约 '+evaluation.total+' 分钟。');
  if (rows.some(r => r.leg.mode === 'driving' || r.leg.compared.some(c => c.mode === 'driving' && c.minutes != null))) notes.push('驾车按查询时路况估算，打车另留接驾时间。');
  return answer.join('\n')+(notes.length?'\n\n'+notes.join(''):'');
}
