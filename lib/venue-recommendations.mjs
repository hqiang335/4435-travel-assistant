import {cleanSupplierAnswer} from './travel-suppliers.mjs';
import {namedLinks} from '../public/demo/markdown-links.js';
import {normal,matchVenue,brandQuery,aliasCandidates,asVenueCard,quotesLocation,streetNumber,locateVenueAddress} from './venue-map-identity.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {resolve_places} from './place-service.mjs';
import {collectSupplierEvidence} from './assistant-research.mjs';

const providers={flyai:{name:'飞猪',kind:'hotel',shelf:'stay',url:'https://www.fliggy.com/'},meituan:{name:'美团',kind:'food',shelf:'meal',url:'https://www.meituan.com/'}};
const foodKinds=new Set(['food','restaurant','cafe','tea']);
export function venueProvider(plan){
  if(plan.intent!=='discover'||plan.area_only||plan.check_inventory||plan.scope==='along_route'||!plan.kinds?.length)return null;
  if(plan.kinds.every(kind=>kind==='hotel'))return 'flyai';
  if(plan.kinds.every(kind=>foodKinds.has(kind)))return 'meituan';
  return null;
}

const plain=value=>value.replace(/\*\*|__|`/g,'').trim();
async function reviewVenues(original,task,run){
  const lines=original.split(/\r?\n/);
  const reading=lines.map((line,index)=>{
    let text='',at=0;
    for(const link of namedLinks(line)){text+=line.slice(at,link.start)+link.label;at=link.end;}
    return [index+1,plain(text+line.slice(at))];
  }).filter(([,line])=>line);
  let review;
  try{
    review=await run.model('supplier_venues',{source:providers[task.venue_provider].name,question:task.question,traveler_request:task.traveler_request||task.question,scheduled_stops:task.scheduled_stops,city:task.city,kinds:task.kinds,scope:task.scope,
      anchor:task.entity?.name||task.place?.name,budget:task.budget,preferences:task.preferences,exclude:task.exclude_terms,lines:reading});
  }catch{run.signal.throwIfAborted();}
  const ids=new Set(Array.isArray(review?.keep)?review.keep:[]);
  const kept=reading.filter(([id])=>ids.has(id));
  const answer=kept.map(([id],i)=>(i&&kept[i-1][0]!==id-1?'\n':'')+lines[id-1]).join('\n');
  run.trace.push({stage:'supplier_venue_review',provider:task.venue_provider,status:Array.isArray(review?.keep)?'reviewed':'unavailable',read:reading.length,kept:kept.map(([id])=>id)});
  const text=kept.map(([,line])=>line).join('\n');
  const rows=Array.isArray(review?.venues)?review.venues:[];
  const result=new Map();
  const quoted=normal(text);
  for(const row of rows){
    if(typeof row?.name!=='string')continue;
    const name=plain(row.name),key=normal(name),pos=quoted.indexOf(key);
    if(key.length<2||name.length>80||pos<0||result.has(key))continue;
    const brand=typeof row.brand==='string'&&normal(name).includes(normal(row.brand))?row.brand.trim():'';
    result.set(key,{name,brand,pos,raw:row});
  }
  const venues=[...result.values()].sort((a,b)=>a.pos-b.pos);
  // Bind geographic facts to the store whose paragraph contains the literal
  // quote. A distance or address from the next store cannot identify this one.
  const fold=v=>plain(v).normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const body=fold(text),labels=venues.map(v=>fold(v.name));
  const groundedVenues=venues.map(({name,brand,raw},index)=>{
    const grounded=value=>{
      if(typeof value!=='string'||!value.trim()||value.length>160)return '';
      const quote=fold(value);
      if(!quote)return '';
      for(let at=body.indexOf(quote);at>=0;at=body.indexOf(quote,at+quote.length)){
        const mentions=labels.map(label=>body.lastIndexOf(label,at));
        if(mentions[index]>=0&&mentions[index]===Math.max(...mentions))return value.trim();
      }
      return '';
    };
    // If the extractor paraphrased an address, recover only a labeled, literal
    // door number in this store's section. Leave multiple distinct addresses open.
    const labeled=new Set();
    for(const match of text.matchAll(/(?:地址|位置与距离|门店位置|酒店位置|位于|坐落于)[：:\s]*([^\n，,。；;]{2,50}?(?:路|街|巷|道|弄|里)\s*\d+(?:[-－]\d+)?号(?:\s*\d+号?[栋幢楼])?)/gu)){
      const address=grounded(match[1]);
      if(address)labeled.add(address);
    }
    const address=grounded(raw.address);
    return {name,brand,address:streetNumber(address)?address:labeled.size===1?[...labeled][0]:address,landmark:grounded(raw.landmark),distance_quote:grounded(raw.distance_quote)};
  });
  return {answer,venues:groundedVenues,all:kept.length===reading.length,needsItinerary:review?.needs_itinerary===true};
}

const publicResult=r=>({provider:r.provider,tool:r.tool,status:r.status,error:r.error,metrics:r.metrics,request_id:r.request_id,item_count:r.items?.length||0});
export async function answerVenueRecommendations(task,provider,env,options){
  const {run}=options,domain=providers[provider];
  const routing={domain:provider==='flyai'?'lodging':'food',strategy:'specialist',initial_providers:[provider],evidence_mode:Array.isArray(options.supplierResults)?'frozen':'live'};
  run.setRoute('specialist:'+routing.domain);
  const results=await collectSupplierEvidence({...task,venue_provider:provider},env,{...options,supplierProviders:[provider]});
  const supplier=results.find(r=>r.provider===provider&&r.ok&&typeof r.content?.text==='string'&&r.content.text.trim());
  const original=cleanSupplierAnswer(supplier?.content?.text);
  const metadata={ok:true,routing,supplier_results:results.map(publicResult)};
  if(!original){
    const reason=results[0]?.error?.code;
    const state=reason==='rate_limited'?'本次查询达到限额':reason==='timeout'?'本次查询超时':'这次未能返回选店建议';
    const answer=domain.name+state+'。可以稍后重试，也可以[打开'+domain.name+']('+domain.url+')查询。';
    return {...metadata,answer,blocks:[{type:'venue_source',provider,status:'unavailable'}],sources:[]};
  }
  run.report('正在复核'+domain.name+'返回的地点、要求和推荐依据');
  const {answer,venues,all,needsItinerary}=await reviewVenues(original,{...task,venue_provider:provider},run);
  if(needsItinerary)metadata.needs_itinerary=true;
  if(!answer)return {...metadata,answer:domain.name+'这次没有提供符合所问条件、可采用的选店资料。',sources:[],blocks:[{type:'venue_source',provider,status:'unavailable'}]};
  const byline={type:'venue_source',provider,queried_at:supplier.queried_at};
  const inlineUrls=new Set(namedLinks(answer).map(link=>{try{return new URL(link.url).href;}catch{return link.url;}}));
  const sources=(supplier.sources||[]).filter(s=>s.url&&!inlineUrls.has(s.url)&&(all||venues.some(v=>s.label?.includes(v.name))));
  if(!needsItinerary)run.publish({answer,sources,blocks:[byline],complete:true});
  run.report('正在按'+domain.name+'推荐的店名定位');
  const places=[],pending=[],seen=new Set(),queries=new Map(),ambiguous=[];
  const context={city:task.city,domain,scope:task.scope,anchor:task.place||task.entity};
  let verifiedAnchor;
  const lookup=text=>{
    const input={city:task.city,text,kind:domain.shelf};
    if(!queries.has(text))queries.set(text,run.tool('locate_recommended_venue',input,()=>resolve_places(input,env,options.providerFetch)));
    return queries.get(text);
  };
  const add=(p,index)=>{
    if(domain.shelf==='meal'&&task.budget>0&&Number.isFinite(p.average_spend)&&p.average_spend>task.budget)return;
    if(!seen.has(p.provider_id)&&!(task.exclude_ids||[]).includes(p.provider_id)){
      places.push({...p,supplier_rank:index+1});seen.add(p.provider_id);
    }
  };
  for(const [index,venue] of venues.entries()){
    run.signal.throwIfAborted();
    try{
      const found=await lookup(venue.name);
      if(!found.ok&&['PROVIDER_DAILY_QUOTA','PROVIDER_REJECTED','PROVIDER_UNAVAILABLE','PLACES_UNCONFIGURED'].includes(found.code))break;
      if(!found.ok)continue;
      const exact=matchVenue(venue,found.candidates||[],context);
      if(exact){add(exact,index);continue;}
      const brand=brandQuery(venue);
      if(!brand)continue;
      // Check other branches by merchant name before accepting a cross-platform alias.
      const broader=brand===venue.name?found:await lookup(brand);
      if(!broader.ok)continue;
      const candidates=[...new Map([...(found.candidates||[]),...(broader.candidates||[])].map(p=>[p.provider_id,p])).values()];
      const recovered=matchVenue(venue,candidates,context);
      if(recovered){add(recovered,index);continue;}
      if(context.anchor&&!context.anchor.location&&options.resolveVenueAnchor){
        verifiedAnchor??=options.resolveVenueAnchor();
        context.anchor=await verifiedAnchor||context.anchor;
      }
      let supported=aliasCandidates(venue,candidates,context);
      if(candidates.length&&streetNumber(venue.address)&&!supported.some(c=>c.corroborated)){
        try{
          const points=await run.tool('locate_recommended_address',{city:context.city,address:venue.address},
            ()=>locateVenueAddress(venue.address,context.city,env,options.providerFetch,run.signal));
          if(points.length)supported=aliasCandidates(venue,candidates,context,points);
        }catch{run.signal.throwIfAborted();}
      }
      if(supported.length===1)pending.push({index,venue,...supported[0]});
      else if(supported.length>1)ambiguous.push({name:venue.name,options:supported.map(({p})=>({name:p.name,address:p.address,url:amapPlaceUrl(p.provider_id)}))});
    }catch{run.signal.throwIfAborted();}
  }
  if(pending.length){
    let matches=[],conflicts=[];
    try{
      const data=await run.model('venue_aliases',{city:task.city,anchor:context.anchor?.name,shops:pending.map(({index,venue,p,basis,distance})=>({
        index,supplier:venue,map:{id:p.provider_id,name:p.name,address:p.address,category:p.category},basis,anchor_distance_m:distance}))});
      if(Array.isArray(data.matches))matches=data.matches;
      if(Array.isArray(data.conflicts))conflicts=data.conflicts;
    }catch{run.signal.throwIfAborted();}
    for(const {p,venue,index,basis,distance,addressGap,corroborated,consistentOutlet} of pending){
      const identifies=row=>Number.isInteger(row?.index)&&row.index===index&&row.id===p.provider_id;
      const contradiction=conflicts.some(row=>identifies(row)&&quotesLocation(row.supplier_location,venue,context.city)&&quotesLocation(row.map_location,p,context.city));
      const accepted=(basis==='geocoded_address'&&corroborated||!contradiction)&&(corroborated||consistentOutlet||matches.some(identifies));
      run.trace.push({stage:'venue_alias_decision',supplier:venue.name,map:p.name,id:p.provider_id,basis,distance_m:distance,address_gap_m:addressGap,accepted});
      if(accepted)add(asVenueCard(p,venue,context,{basis,anchor:context.anchor?.name||null,distance_m:distance,address_gap_m:addressGap}),index);
      else if(!contradiction)ambiguous.push({name:venue.name,options:[{name:p.name,address:p.address,url:amapPlaceUrl(p.provider_id)}]});
    }
  }
  places.sort((a,b)=>a.supplier_rank-b.supplier_rank);
  byline.venues=venues.map(v=>v.name);
  if(ambiguous.length)byline.ambiguous=ambiguous;
  const blocks=[byline,...(places.length?[{type:'places',places}]:[])];
  run.trace.push({stage:'supplier_venue_binding',provider,names:venues.map(v=>v.name),matched:places.map(p=>({name:p.supplier_name,id:p.provider_id}))});
  return {...metadata,answer,sources,blocks,anchor:context.anchor?.provider_id?{id:context.anchor.provider_id}:null};
}
