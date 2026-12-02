import {z} from 'zod';
import {amapFetch} from './amap-fetch.mjs';
import {createPlaceDiscovery, point,metersBetween} from './place-discovery.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {resolveLocation} from './location-service.mjs';
import {get_routes} from './route-service.mjs';
import {get_weather} from './weather-service.mjs';
import {navigationUrl} from '../public/demo/navigation.js';
import {answerEvidenceTask,hasSupplierResearch} from './assistant-research.mjs';
import {answerVenueRecommendations} from './venue-recommendations.mjs';
import {effectivePreferences} from '../public/demo/preference-records.js';

const kind=z.enum(['visit','restaurant','tea','cafe','food','toilet','service']);
const deliver=z.boolean().optional();
export const nearbyInput=z.object({
  kinds:z.array(kind).min(1).max(2),
  keyword:z.string().max(80).optional(),
  radius:z.number().int().min(100).max(5000).optional(),
  budget:z.number().positive().max(100000).nullable().optional().describe('本次要求的餐饮人均上限；省略时使用保存的餐标。'),
  max_walk_minutes:z.number().int().min(1).max(180).optional(),
  exclude_terms:z.array(z.string().max(40)).max(10).optional(),
  change_choices:z.boolean().optional(), deliver
  ,map_fallback:z.boolean().optional().describe('仅用户明确要地图范围结果，或推荐查询已失败时设为 true。')
});
export const weatherInput=z.object({
  day:z.number().int().min(1).max(14).optional(), date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  place_id:z.string().regex(/^[a-z0-9]{5,32}$/i).optional(), district:z.string().max(30).optional(),
  start_hour:z.number().int().min(0).max(23).optional(), end_hour:z.number().int().min(1).max(24).optional(), deliver
});
export const locationRouteInput=z.object({destination_id:z.string().regex(/^[a-z0-9]{5,32}$/i),
  mode:z.enum(['walking','cycling','driving','transit','subway']).default('walking'), deliver});
const reply=(answer,blocks=[],sources=[])=>({ok:true,answer,blocks,sources});
const locationRequest=()=>({...reply('请先获取本次位置，或在地图上选择出发点。',[{type:'location_request'}]),needs_location:true});
const dining=kind=>['restaurant','tea','cafe','food'].includes(kind);

export function createTripFieldTools(input,env,run,options={}) {
  const preferences=effectivePreferences(input.memory.items.filter(p=>p.active!==false));
  const savedBudget=preferences.findLast(p=>p.key==='dining_budget'&&(!p.amount_scope||p.amount_scope==='per_person'))?.value;
  const mealBudget=input.trip.meal_budget_per_person??(Number.isFinite(Number(savedBudget))&&Number(savedBudget)>0?Number(savedBudget):null);
  // Origin coordinates and raw provider URLs must stay out of durable assistant traces.
  const providerFetch=(url,init={})=>{
    run.providerAttempt({path:new URL(url).pathname,attempt:1});
    return (options.providerFetch||amapFetch)(url,{...init,signal:AbortSignal.any([init.signal||run.signal,run.signal])});
  };
  let origin;
  async function getOrigin(){
    if(!input.location_context)return null;
    origin??=resolveLocation(input.location_context,env,providerFetch,run.signal).then(p=>({...p,snapshot_id:crypto.randomUUID()}));
    return origin;
  }
  async function routeFrom(from,to,mode){
    if(!to?.location) return null;
    const now=new Date(Date.now()+8*3600000).toISOString();
    const result=await get_routes({city:from.city,city_code:from.city_code,origin:point(from),destination:point(to),
      coordinate_system:'GCJ-02',mode,departure_at:['subway','transit'].includes(mode)?now.slice(0,16)+':00+08:00':null},env,providerFetch);
    const route=result.alternatives?.find(r=>r.minutes!=null);
    return route?{type:'route',from,to,route,navigation_url:navigationUrl(from,to,mode)}:null;
  }
  async function nearby(args){
    const from=await getOrigin();
    if(!from)return locationRequest();
    if(!args.map_fallback&&!args.kinds.every(k=>['toilet','service'].includes(k))&&hasSupplierResearch(env,options)){
      const budget=args.budget===undefined?mealBudget:args.budget;
      const area=from.neighborhood||from.name;
      const task={question:from.city+' '+area+'附近推荐'+args.kinds.join('、')+'。'+(args.keyword||'')+
        (args.max_walk_minutes?'，步行'+args.max_walk_minutes+'分钟内':'')+(budget?'，每人每餐预算'+budget+'元以内':''),
        city:from.city,intent:'discover',scope:'nearby',kinds:args.kinds,answer_kind:'recommendations',topics:['recommendations'],
        entity:{name:area,city:from.city},preferences,budget,
        exclude_terms:args.exclude_terms||[],exclude_ids:args.change_choices?input.exclude_ids||[]:[],history:input.memory.history};
      const opts={...options,run,providerFetch,signal:run.signal,report:run.report,recommendationFirst:true,
        baseEvidence:{place:null,candidates:[],sources:[],errors:[]},resolveVenueAnchor:async()=>from};
      const result=args.kinds.every(dining)?await answerVenueRecommendations(task,'meituan',env,opts):await answerEvidenceTask(task,env,opts);
      const candidates=result.blocks?.filter(b=>b.type==='places').flatMap(b=>b.places)||[];
      const places=[],routes=[];
      for(const p of candidates.slice(0,6)){
        if(metersBetween(from,p)>(args.radius||1500))continue;
        const route=await routeFrom(from,p,'walking');
        if(args.max_walk_minutes&&(!route||route.route.minutes>args.max_walk_minutes))continue;
        places.push({...p,walking_minutes:route?.route.minutes??null,location_origin:true});if(route)routes.push(route);
      }
      run.trace.push({stage:'nearby_recommendation_first',recommended:candidates.length,located:places.length});
      const filtered=args.max_walk_minutes&&places.length<candidates.length;
      // An unavailable recommendation does not silently switch to an Amap-radius list.
      return {...result,answer:result.answer+(filtered?'\n\n仅地图卡片中已核对的地点符合本次步行上限，其余推荐尚未通过路线核对。':''),
        blocks:[...(result.blocks||[]).filter(b=>b.type!=='places'),...(places.length?[{type:'places',places}]:[]),...routes]};
    }
    const discovery=createPlaceDiscovery(env,{providerFetch,signal:run.signal,report:run.report});
    const budget=args.budget===undefined?mealBudget:args.budget;
    const groups=[];
    for(const category of new Set(args.kinds)){
      const result=await discovery.search({anchor:from,city:from.city,kinds:[category],scope:'nearby',radius:args.radius||1500,
        keyword:args.keyword||'',budget:dining(category)?budget:null,exclude_terms:args.exclude_terms||[],exclude_ids:args.change_choices?input.exclude_ids||[]:[]});
      groups.push(result.candidates);
    }
    const ordered=new Map();
    for(let i=0;i<6;i++)for(const group of groups){const p=group[i];if(p)ordered.set(p.provider_id,p);}
    const places=[],routes=[];
    for(const p of [...ordered.values()].slice(0,6)){
      const route=await routeFrom(from,p,'walking');
      if(args.max_walk_minutes&&(!route||route.route.minutes>args.max_walk_minutes))continue;
      places.push({...p,walking_minutes:route?.route.minutes??null,location_origin:true});
      if(route)routes.push(route);
      if(places.length>=4)break;
    }
    if(!places.length)return reply(from.city+' · '+from.name+'附近，暂未找到能核实符合这些条件的地点。');
    const note=[from.city+' · '+from.name+'附近',args.max_walk_minutes?'步行 '+args.max_walk_minutes+' 分钟以内':'',
      budget!=null&&args.kinds.some(dining)?'餐饮参考人均不超过 ¥'+budget:''].filter(Boolean).join('，');
    return reply(note+'。'+(routes.length<places.length?'部分地点的步行耗时待核实。':''),
      [{type:'places',places},...routes],places.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)})));
  }
  async function weather(args){
    const date=args.date||input.trip.days.find(d=>d.day===(args.day||input.day))?.date;
    if(!date)return reply('行程中没有这个日期。');
    const data=await get_weather({city:input.trip.city,date,place_id:args.place_id,district:args.place_id?undefined:args.district},env,options.weatherFetch||fetch);
    if(!data.ok||!data.hours?.length)return reply(date+' · '+(data.message||'暂无可用小时预报。'));
    const start=args.start_hour??0,end=args.end_hour??24;
    const hourAt=h=>new Date(Date.parse(h.time)+8*3600000).getUTCHours();
    const hours=data.hours.filter(h=>hourAt(h)>=start&&hourAt(h)<end);
    if(!hours.length)return reply(date+' · 预报未覆盖所问时段。');
    const location=data.location.name+({city:'（城市参考）',district:'（区域参考）',place:'（地点附近）'}[data.location.scope]||'');
    const lines=hours.map(h=>String(hourAt(h)).padStart(2,'0')+':00 '+(h.text||'天气现象未知')+' · '+(h.temperature_c==null?'温度未知':h.temperature_c+'°C')+' · '+(h.probability==null?'降水概率未知':'降水概率 '+Math.round(h.probability*100)+'%'));
    const sources=[{id:'hourly-weather',label:'和风天气 · 小时预报',url:data.source?.attributions?.find(link=>typeof link==='string'&&link.startsWith('https://'))||'https://www.qweather.com/',checked_at:data.fetched_at}];
    return reply(date+' · '+location+' · 和风小时预报\n'+lines.join('\n')+(hours.length<end-start?'\n仅覆盖以上时段。':''),[],sources);
  }
  return async function fieldTool(name,args){
    try{
      if(name==='get_weather')return await weather(args);
      if(name==='search_nearby_location')return await nearby(args);
      const from=await getOrigin();
      if(!from)return locationRequest();
      const to=await options.destination(args.destination_id,from.city);
      const block=await routeFrom(from,to,args.mode);
      return block?reply(from.name+'到'+to.name+'，约 '+block.route.minutes+' 分钟。',[block]):reply('这次没有查到经核实的路线。');
    }catch(error){
      run.signal.throwIfAborted();
      if(error.code?.includes('BUDGET'))throw error;
      return reply(error.message||'查询暂时不可用，请稍后重试。');
    }
  };
}
