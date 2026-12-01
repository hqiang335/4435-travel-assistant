import {dayRouteStops,nightCandidates,overnightEndpoints,compareHotel,nightComparisonText} from '../public/demo/overnight.js';
import {selectedRoute,transportLabel} from '../public/demo/leg-transport.js';
import {createDayEvaluator} from './day-transport.mjs';
import {get_routes} from './route-service.mjs';
import {point} from './place-discovery.mjs';

export async function overnightAdvice(input,day,env,run,{detail,providerFetch}){
  const trip=input.trip, d=trip.days[day-1], reply=answer=>({ok:true,answer,blocks:[],sources:[]});
  if(!d||!trip.days[day])return reply('请选有后续行程的那一晚，才能同时比较今晚和明早的交通。');
  const {first,last}=overnightEndpoints(trip,day), name=a=>trip.place_refs[a.place].name;
  if(!first||!last)return reply('请先补上'+(!last?'当天最后一站':'次日第一站')+'，再比较住在哪一头方便。');
  const strategies='如果想今晚少赶路，优先找'+name(last)+'附近的住宿；如果想明早从容一点，可以今晚先到'+name(first)+'一带。';
  const ids=nightCandidates(trip,day);
  if(!ids.length)return reply(strategies+'把看中的酒店存入第 '+day+' 天住宿备选，就能逐家比较两段通勤。');
  const places={},truncated=ids.length>4, considered=ids.slice(0,4);
  const work={...trip,days:trip.days.map(s=>s.day===day?{...s,overnight_place:undefined}:s)};
  const refs=new Set([...dayRouteStops(work,day).map(a=>a.place),first.place,...considered]);
  for(const id of refs){run.check();const ref=trip.place_refs[id];places[id]=await detail(ref.providerId);}
  const evaluate=createDayEvaluator({day,places,memory:[],env,run,providerFetch,protectedActivity:()=>true});
  const before=await evaluate(work), evening=before.rows.find(a=>a.id===last.id)?.departure;
  async function lookup(from,to,n,time){
    if(!places[from]?.location||!places[to]?.location||run.usage?.tool_calls>=32||run.usage?.provider_calls>=46)return null;
    const stamp=String(Math.floor(time/60)).padStart(2,'0')+':'+String(time%60).padStart(2,'0');
    const q={city:trip.city,city_code:places[from].city_code||'',coordinate_system:'GCJ-02',origin:point(places[from]),destination:point(places[to]),mode:'auto',departure_at:trip.days[n-1].date+'T'+stamp+':00+08:00'};
    const r=selectedRoute(await run.tool('plan_route',q,()=>get_routes(q,env,providerFetch)));
    return r&&{minutes:r.minutes,label:transportLabel(r)};
  }
  const label=leg=>leg?leg.label+'约 '+leg.minutes+' 分钟':'耗时待核对', rows=[];
  for(const id of considered)rows.push(await compareHotel(trip,day,id,evening,lookup));
  const lines=rows.map(r=>'- **'+trip.place_refs[r.id].name+'** · 今晚到店'+label(r.evening)+'，明早出发'+label(r.morning)+(r.total!=null?'，合计 '+r.total+' 分钟':'')+(r.lateBy?'。按现行出发时间预计晚 '+r.lateBy+' 分钟':'')+'。');
  return reply((!truncated&&nightComparisonText(trip,rows)||strategies)+'\n\n'+lines.join('\n')+(truncated?'\n\n本轮比较前四家，住宿栏可继续查看其余备选。':'')+(d.overnight_locked?'\n\n这一晚的酒店已锁定。':''));
}
