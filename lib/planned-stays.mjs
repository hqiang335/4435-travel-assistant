import {collectSupplierEvidence} from './assistant-research.mjs';
import {aliasCandidates,asVenueCard,matchVenue} from './venue-map-identity.mjs';
import {resolve_places} from './place-service.mjs';
import {overnightEndpoints,nightCandidates,compareHotel} from '../public/demo/overnight.js';
import {publicHttpsUrl} from './official-sources.mjs';
import {point} from './place-discovery.mjs';
import {selectedRoute,transportLabel} from '../public/demo/leg-transport.js';
import {get_routes} from './route-service.mjs';
import {configuredTravelSuppliers} from './travel-suppliers.mjs';

export async function suggestOvernightStays(trip,days,rows,places,env,options){
  const suggestions=[],{run}=options, canLookup=configuredTravelSuppliers(env).flyai||options.supplierQuery||options.supplierResults;
  const named=new Map();
  async function locate(hotel,anchor){
    if(!named.has(hotel.name)){
      const query={city:trip.city,text:hotel.name,kind:'stay'};
      named.set(hotel.name,await run.tool('locate_recommended_venue',query,()=>resolve_places(query,env,options.providerFetch)));
    }
    const candidates=named.get(hotel.name).candidates||[];
    const context={city:trip.city,domain:{shelf:'stay',kind:'hotel'},scope:'nearby',anchor};
    const exact=matchVenue(hotel,candidates,context);
    if(exact)return exact;
    const matches=aliasCandidates(hotel,candidates,context).filter(row=>row.basis==='street_address'&&row.corroborated);
    return matches.length===1?asVenueCard(matches[0].p,hotel,context,{basis:matches[0].basis}):null;
  }
  for(const d of trip.days.slice(0,-1)){
    if(!days.includes(d.day)&&!days.includes(d.day+1)||d.overnight_place)continue;
    const {last,first}=overnightEndpoints(trip,d.day);
    if(!last||!first)continue;
    const night=d.day, evening=trip.place_refs[last.place].name, morning=trip.place_refs[first.place].name;
    const stay={type:'overnight_choices',night,evening,morning,choices:[]};
    suggestions.push(stay);
    const existing=nightCandidates(trip,night);
    if(existing.length){stay.saved=existing.map(id=>trip.place_refs[id].name);continue;}
    if(!canLookup||!run.signal||run.usage.tool_calls>=run.limits.tools-4)continue;
    run.report('正在查第 '+night+' 晚连接'+evening+'和'+morning+'的飞猪酒店');
    const ends=[...new Set([evening,morning])], dates={check_in_date:d.date,check_out_date:trip.days[night].date};
    const result=await Promise.all(ends.map(anchor=>collectSupplierEvidence({intent:'discover',city:trip.city,question:'查靠近'+anchor+'、适合衔接'+evening+'和'+morning+'的酒店',
      entity:{name:anchor},scope:'nearby',topics:['住宿'],kinds:['hotel'],visit_date:d.date,stay:dates,budget:options.hotelBudget},env,
      {...options,supplierProviders:['flyai'],supplierTimeoutMs:18000})));
    const pick=new Set();
    for(const [i,side] of result.entries()){
      const hotels=(side[0]?.items||[]).filter(item=>item.result_kind==='hotel'&&item.name&&(!item.city||item.city.replace(/市$/,'')===trip.city.replace(/市$/,'')));
      const shortlist=hotels.filter(h=>!pick.has(h.name));
      if(!shortlist.length)continue;
      // Respect the supplier ranking. When a similarly named branch has a
      // different address, try the next actual supplier listing for this end.
      let hotel=shortlist[0],place=null;
      for(const candidate of shortlist.slice(0,4)){
        if(run.usage.tool_calls>=run.limits.tools-1||run.usage.provider_calls>=run.limits.providers-3)break;
        try{place=await locate(candidate,places[i===0?last.place:first.place]);}
        catch{run.signal.throwIfAborted();break;}
        if(place&&!stay.choices.some(c=>c.place?.provider_id===place.provider_id)){hotel=candidate;break;}
        place=null;
      }
      pick.add(hotel.name);
      const choice={name:hotel.name,near:ends[i],url:publicHttpsUrl(hotel.url),address:hotel.address};
      stay.choices.push(choice);
      if(!place)continue;
      choice.place=place;
      try{
        const id='amap-'+place.provider_id;
        const departure=rows.find(r=>r.id===last.id)?.departure;
        const lookup=async(from,to,n,minute)=>{
          if(run.usage.tool_calls>=run.limits.tools||run.usage.provider_calls>=run.limits.providers-2)return null;
          const start=from===id?place:places[from],end=to===id?place:places[to];
          if(!start?.location||!end?.location)return null;
          const stamp=new Date(Date.parse(trip.days[n-1].date+'T00:00:00+08:00')+minute*60000+8*3600000).toISOString().slice(0,19)+'+08:00';
          const q={city:trip.city,city_code:start.city_code||'',coordinate_system:'GCJ-02',origin:point(start),destination:point(end),mode:'auto',departure_at:stamp};
          const r=selectedRoute(await run.tool('plan_hotel_connection',q,()=>get_routes(q,env,options.providerFetch)));
          return r?{minutes:r.minutes,label:transportLabel(r)}:null;
        };
        const legs=await compareHotel(trip,night,id,departure,lookup);
        Object.assign(choice,{evening:legs.evening,morning:legs.morning,lateBy:legs.lateBy});
      }catch{run.signal.throwIfAborted();}
    }
  }
  return suggestions;
}
