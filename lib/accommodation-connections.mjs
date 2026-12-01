import {point} from './place-discovery.mjs';
import {validDate,chinaDate} from './place-fact-validation.mjs';
import {ticketQueryDate} from './ticket-query-date.mjs';
import {navigationUrl} from '../public/demo/navigation.js';

function canonical(name, city) {
  const normalized=String(name || '').normalize('NFKC').replace(/\s/g, '');
  const local=normalized.startsWith(city) ? normalized.slice(city.length) : normalized;
  return (local==='站'?normalized:local).replace(/\((?:地铁站|火车站|高铁站)\)$/, '').replace(/(?:地铁站|站)$/, '');
}
async function findNamedPlace(name, search, city, kind) {
  if (typeof name !== 'string' || !name.trim() || name.length > 60) return null;
  const {candidates=[]}=await search(name);
  const term=canonical(name,city);
  const exact=candidates.filter(p=>{
    if(p.city_match===false || !p.location)return false;
    if(kind==='rail' && p.category && !/火车站|铁路客运站|高铁站/.test(p.category))return false;
    if(kind==='air' && p.category && !/机场|航站楼/.test(p.category))return false;
    if(kind==='metro' && p.category && !p.category.includes('地铁站'))return false;
    if(kind==='leisure' && /自然地名|酒店|餐厅|码头|停车场/.test(p.category||''))return false;
    return [p.name,...p.name.split(/[-·]/).slice(-1)].some(title=>canonical(title,city)===term);
  });
  return exact.length===1?exact[0]:null;
}


function bindDeparture(ref, question, history, itinerary) {
  if (!ref || typeof ref.name!=='string' || !ref.name.trim() || ref.name.length>60 ||
      typeof ref.quote!=='string' || !ref.quote.includes(ref.name)) return null;
  if (ref.source==='question' && question.includes(ref.quote)) return ref.name;
  if (!Number.isInteger(ref.index) || ref.index<0) return null;
  if (ref.source==='history' && history[ref.index]?.includes(ref.quote)) return ref.name;
  const activity=itinerary[ref.index];
  if (ref.source==='itinerary' && activity?.name && activity.description &&
      (activity.name+' '+activity.description).includes(ref.quote) && ref.name===activity.name) return ref.name;
  return null;
}

export async function accommodationConnections({question,history=[],itinerary=[],priorStay=null,area,onwardTransfer,city,date,tripDays=[],activeDay,run,search,route}) {
  const plan=await run.model('lodging_connections',{question,history,itinerary,area,city,prior_stay:priorStay});
  const continuing=plan?.same_stay===true && priorStay;
  const onward=plan?.onward_quote;
  const words=[question,...history,...itinerary.map(a=>a.name+' '+(a.description||''))];
  const quoteBound=typeof onward==='string' && !!onward.trim() && words.some(text=>text.includes(onward));
  run.trace?.push({stage:'lodging_intent',purpose:plan?.purpose,coordinator_onward:onwardTransfer,quote_bound:quoteBound});
  if(!onwardTransfer && plan?.purpose!=='onward' && !quoteBound)return null;
  let reference=plan.departure;
  let departure=bindDeparture(reference,question,history,itinerary);
  if(!departure){
    // Address misunderstood or rephrased quotations using indexed original
    // statements. Any accepted station name must still occur in that statement.
    const rows=[{id:'q',source:'question',text:question},...history.map((text,index)=>({id:'h'+index,source:'history',index,text})),
      ...itinerary.map((item,index)=>({id:'i'+index,source:'itinerary',index,text:item.name+' '+(item.description||'')}))];
    try{
      const chosen=await run.model('departure_evidence',{rows});
      const row=rows.find(item=>item.id===chosen?.id);
      if(row && chosen.role==='departure' && typeof chosen.name==='string' && row.text.includes(chosen.name)){
        reference={source:row.source,index:row.index,name:chosen.name,quote:row.source==='itinerary'?row.text:chosen.name};
        departure=bindDeparture(reference,question,history,itinerary);
      }
    }catch{run.signal?.throwIfAborted();}
  }
  run.trace?.push({stage:'lodging_departure',source:departure?reference.source:null,name:departure});
  const explicitDate=typeof plan.departure_date_quote==='string' && words.some(v=>v.includes(plan.departure_date_quote))?
    ticketQueryDate(plan.departure_date_quote,tripDays,chinaDate()).date:null;
  const endpointDay=reference?.source==='itinerary'&&departure?itinerary[reference.index]?.date:null;
  const offset=plan.departure_next_day===true && validDate(activeDay)?new Date(Date.parse(activeDay+'T12:00:00Z')+86400000).toISOString().slice(0,10):null;
  const travelDate=explicitDate||endpointDay||offset||(continuing && validDate(priorStay.travelDate)?priorStay.travelDate:null)||date;
  const mode=plan.transport==='air'?'air':plan.transport==='rail'?'rail':'onward';
  const target=mode==='air'?'机场或航站楼':mode==='rail'?'车站':'车站或机场';
  const ask='你第二天实际从哪个'+target+'出发？确定后可以比较住哪边更顺路。';
  const stationGap=departure?'你要从**'+departure+'**出发，目前还没核实从住处过去的接驳。':ask;
  const anchorName=plan.area_anchor || (continuing?priorStay.anchorName:null);
  const district=await findNamedPlace(anchorName,search,city,'metro');
  const alternative=departure && plan.alternative_area?.area_anchor?plan.alternative_area:null;
  if(!district&&!alternative)return {answer:stationGap,sources:[],needs_area:true,departure};
  const station=departure?await findNamedPlace(departure,search,city,mode):null;
  const check=async(p,terms)=>{
    const base={city,city_code:p.city_code,origin:point(p),coordinate_system:'GCJ-02'};
    const option={district:p,label:p.name.replace(/\((地铁站|火车站)\)/g,'$1')};
    const previousLeisure=continuing && canonical(p.name,city)===canonical(priorStay.anchorName,city)?priorStay.leisureName:null;
    const leisureTerms=[previousLeisure,...(Array.isArray(terms)?terms:[])].filter(Boolean);
    for(const term of [...new Set(leisureTerms)].slice(0,3)){
      const leisure=await findNamedPlace(term,search,city,'leisure');
      if(!leisure || leisure.provider_id===p.provider_id)continue;
      const response=await route({...base,mode:'walking',destination:point(leisure)});
      const walk=response.alternatives?.find(r=>r.mode==='walking' && r.minutes>0 && r.minutes<=20 && r.distance_m>0);
      if(walk){Object.assign(option,{leisure,walk});break;}
    }
    if(!station||!travelDate)return option;
    if(station.provider_id===p.provider_id){option.atStation=true;return option;}
    const response=await route({...base,mode:'transit',destination:point(station),departure_at:travelDate+'T09:00:00+08:00'});
    option.leg=response.alternatives?.find(r=>r.minutes>0 && r.steps?.some(s=>s.mode==='transit' && s.line) && !r.steps.some(s=>s.mode==='unsupported'));
    return option;
  };
  const primary=district?await check(district,plan.leisure_anchors||[plan.leisure_anchor]):null;
  let second;
  if(station&&alternative && canonical(alternative.area_anchor,city)!==canonical(plan.area_anchor,city)){
    const other=await findNamedPlace(alternative.area_anchor,search,city,'metro');
    if(other&&other.provider_id!==district?.provider_id)second=await check(other,alternative.leisure_anchors);
  }
  const options=[primary,second].filter(Boolean);
  if(continuing && priorStay.leisureName && !options.some(v=>v.walk && (v.leg||v.atStation)) &&
     !options.some(v=>canonical(v.district.name,city)===canonical(priorStay.anchorName,city))){
    const last=await findNamedPlace(priorStay.anchorName,search,city,'metro');
    if(last)options.push(await check(last,[priorStay.leisureName]));
  }
  if(!options.length)return {answer:stationGap,sources:[],needs_area:true,departure};
  const verified=options.filter(v=>v.walk && (v.leg||v.atStation));
  const stationMinutes=v=>v.atStation?0:v.leg.minutes;
  const leisureFirst=plan.priority==='leisure';
  verified.sort((a,b)=>leisureFirst?a.walk.minutes-b.walk.minutes||stationMinutes(a)-stationMinutes(b):
    stationMinutes(a)-stationMinutes(b)||a.walk.minutes-b.walk.minutes);
  const chosen=verified[0]||options.find(v=>v.walk)||options.find(v=>v.leg)||options[0];
  const {district:anchor,label,leisure,walk,leg}=chosen;
  const sources=[],paragraphs=[];
  if(walk){
    sources.push({id:'area-leisure',label:anchor.name+' → '+leisure.name+' · 高德步行',url:navigationUrl(anchor,leisure,'walking')});
    paragraphs.push('想在晚上散步，可以住**'+label+'附近**。从站边步行到'+leisure.name+'约 '+walk.minutes+' 分钟。[area-leisure]');
  }
  if(!walk && (leg||chosen.atStation))paragraphs.push('想方便赶车，可以住**'+label+'附近**。');
  if(chosen.atStation)paragraphs.push('这里就是你要去的**'+station.name+'**。');
  else if(leg){
    const lines=leg.steps.filter(s=>s.mode==='transit' && s.line).map(s=>s.line.replace(/[(（].*$/,''));
    sources.push({id:'area-station',label:anchor.name+' → '+station.name+' · 高德公交地铁',url:navigationUrl(anchor,station,'transit')});
    paragraphs.push('从**'+label+'**到你要去的**'+station.name+'**可乘'+lines.join('换乘')+'，以 '+travelDate+' 上午 9 点作参考约 '+leg.minutes+' 分钟。[area-station] '+(mode==='air'?'另留值机、安检时间。':'另留进站、安检时间。'));
  }else paragraphs.push(stationGap);
  const comparison=verified[1];
  if(comparison){
    if(leisureFirst && comparison.walk.minutes>walk.minutes){
      sources.push({id:'area-comparison',label:comparison.label+' → '+comparison.leisure.name+' · 高德步行',url:navigationUrl(comparison.district,comparison.leisure,'walking')});
      paragraphs.push('另一片可选'+comparison.label+'附近，但从那边步行到'+comparison.leisure.name+'约 '+comparison.walk.minutes+' 分钟。[area-comparison]');
    }else if(comparison.leg && stationMinutes(comparison)>stationMinutes(chosen)){
      sources.push({id:'area-comparison',label:comparison.label+' → '+station.name+' · 高德公交地铁',url:navigationUrl(comparison.district,station,'transit')});
      paragraphs.push('同一参考时刻，从'+comparison.label+'附近去'+station.name+'约 '+comparison.leg.minutes+' 分钟，赶车要多留一些时间。[area-comparison]');
    }
  }
  if(!walk && sources.length)paragraphs.push('附近适合晚上散步的落点还没有核实。');
  run.trace?.push({stage:'lodging_access',departure:departure||null,binding:departure?reference.source:'unspecified',
    assessed:options.map(v=>({district:v.label,walk:v.walk?.minutes,onward:v.atStation?0:v.leg?.minutes})),selected:label,verified:sources.map(s=>s.id)});
  return {answer:paragraphs.join('\n\n'),sources,needs_area:!walk && !leg && !chosen.atStation,departure,
    stayContext:{anchorName:anchor.name,leisureName:leisure?.name||null,travelDate}};
}
