import {Annotation, END, START, StateGraph} from '@langchain/langgraph';
import {cleanSupplierAnswer,configuredTravelSuppliers} from './travel-suppliers.mjs';
import {namedLinks} from '../public/demo/markdown-links.js';
import {normal,matchVenue,brandQuery,aliasCandidates,asVenueCard,quotesLocation,streetNumber,locateVenueAddress} from './venue-map-identity.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {createPlaceDiscovery} from './place-discovery.mjs';
import {resolve_places} from './place-service.mjs';
import {placeNameQueries} from './place-name-resolution.mjs';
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
const mapped = result => result.blocks.find(b=>b.type==='places')?.places||[];

// Two reads may each identify a different outlet. Keep the same confirmed
// provider ID, supplier name and merchant link together when joining them.
function combineVenueReads(first,second,eligible,limit){
  const rows=new Map();
  const groups=[eligible(first),eligible(second)];
  for(const [index,result] of [first,second].entries()){
    const links=namedLinks(result.answer||'');
    for(const place of groups[index]){
      if(rows.has(place.provider_id))continue;
      const url=links.find(link=>normal(plain(link.label))===normal(place.supplier_name))?.url;
      rows.set(place.provider_id,{place,url});
    }
  }
  const longest=Math.max(...groups.map(group=>group.length));
  if(longest>=limit||rows.size<=longest)return null;
  const selected=[...rows.values()].slice(0,limit);
  const places=selected.map(({place},i)=>({...place,supplier_rank:i+1}));
  const answer=['美团两次查询中，共有 '+places.length+' 家门店核对到了地图位置。',...selected.map(({place,url},i)=>{
    const label=place.supplier_name||place.name;
    const facts=[Number.isFinite(place.average_spend)?'高德参考人均约 '+place.average_spend+' 元':'',place.address].filter(Boolean);
    return (i+1)+'. ['+label+']('+(url||amapPlaceUrl(place.provider_id))+')'+(facts.length?' · '+facts.join(' · '):'');
  })].join('\n\n');
  const sources=places.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}));
  const source=second.blocks.find(b=>b.type==='venue_source');
  return {...second,answer,sources,blocks:[{type:'venue_source',provider:'meituan',queried_at:source.queried_at,
    venues:places.map(p=>p.supplier_name||p.name)},{type:'places',places}],
    supplier_results:[...first.supplier_results,...second.supplier_results]};
}

export const venueGraph = new StateGraph(Annotation.Root({result:Annotation(),retry:Annotation()}))
  .addNode('recommend_and_locate',async(_,config)=>{
    const work=config.context.turn();
    const result=await work.lookup();
    return {result,retry:work.needsMore(result)};
  })
  .addNode('request_locatable_shops',async({result},config)=>{
    const work=config.context.turn();
    const next=await work.alternative(result);
    return {result:work.better(result,next)};
  })
  .addEdge(START,'recommend_and_locate')
  .addConditionalEdges('recommend_and_locate',s=>s.retry?'more':'done',{more:'request_locatable_shops',done:END})
  .addEdge('request_locatable_shops',END).compile({name:'venue_recommendations'});

export async function answerVenueRecommendations(task,provider,env,options){
  const {run}=options;
  const words=task.traveler_request||task.question;
  // Tool handoffs can omit the count carried by the traveler's original sentence.
  const literal=words.match(/(?:推荐|选|挑|找|来|给我)\s*([2-9两二三四五六七八九])\s*家/u)?.[1];
  const count=literal?(Number(literal)||'零一二三四五六七八九'.indexOf(literal.replace('两','二'))):task.requested_count;
  const nearby=task.scope==='nearby'||task.scope!=='inside'&&/附近|周边|旁边/u.test(words)&&!!(task.place||task.entity);
  const canSupplement=provider==='meituan'&&Number.isInteger(count)&&count>1&&nearby&&!Array.isArray(options.supplierResults)&&
    !/这[两二三几]家|只看|只要这|仅限|指定|比较|对比/u.test(words);
  const lookup=(question)=>readVenueRecommendations(task,provider,env,options,question,canSupplement);
  const eligible=result=>mapped(result).filter(p=>!(task.budget>0)||Number.isFinite(p.average_spend)&&p.average_spend<=task.budget);
  const needsMore=result=>{
    const retry=canSupplement&&result.mapAvailable!==false&&!result.needs_itinerary&&
      !!result.blocks.find(b=>b.type==='venue_source')?.venues?.length&&eligible(result).length<count&&
      (!run.started||Date.now()-run.started<65000)&&(!run.usage||run.usage.model_calls+2<(run.limits?.models??Infinity));
    run.trace.push({stage:'venue_lookup_coverage',requested:count??null,located:eligible(result).length,scope:task.scope,retry});
    return retry;
  };
  const alternative=async result=>{
    const keep=eligible(result).map(p=>p.supplier_name||p.name);
    const unlocated=result.blocks.find(b=>b.type==='venue_source').venues.filter(n=>!keep.includes(n));
    let leads=[];
    try{
      const point=task.place?.location?task.place:task.entity?.location?task.entity:await options.resolveVenueAnchor?.();
      if(point?.location){
        const keyword=task.keyword||words.match(/(?:川|湘|粤|鲁|闽|苏|浙|徽|赣|鄂|东北|本帮)菜/u)?.[0]||'';
        const request={city:task.city,anchor:point,scope:'nearby',kinds:task.kinds,keyword,budget:task.budget??null,
          exclude_terms:task.exclude_terms||[],exclude_ids:[...(task.exclude_ids||[]),...mapped(result).map(p=>p.provider_id)]};
        const discovery=createPlaceDiscovery(env,{providerFetch:options.providerFetch,signal:run.signal});
        const found=await run.tool('verify_nearby_alternatives',{city:task.city,anchor:point.name,keyword,budget:request.budget},()=>discovery.search(request));
        leads=found.candidates.slice(0,5).map(p=>[p.name,p.address].filter(Boolean).join(' '));
      }
    }catch{run.signal.throwIfAborted();}
    const question=task.question+'\n请按原口味、距离、人数与预算重新给出共 '+count+' 家。'
      +(keep.length?'可保留已经定位的门店 '+keep.join('、')+'。':'')
      +(unlocated.length?'请换掉暂时无法在地图核对的 '+unlocated.join('、')+'。':'')
      +(leads.length?'附近地图有 '+leads.join('、')+'。仅供你核对，请独立确认门店身份、菜系及参考人均后再推荐。':'')
      +'请选择资料含完整招牌名、分店、街道和门牌号的其他店，给每家参考人均。没有资料的条件请说明。';
    run.report('正在补查能在地图定位的分店');
    try{return await lookup(question);}catch(error){run.signal.throwIfAborted();run.trace.push({stage:'venue_supplement_failed',code:error.code||error.name});return result;}
  };
  const better=(original,extra)=>{
    const before=eligible(original).length,after=eligible(extra).length;
    const merged=extra!==original&&!extra.needs_itinerary?combineVenueReads(original,extra,eligible,count):null;
    run.trace.push({stage:'venue_coverage',requested:count,first:before,alternative:after,...(merged&&{combined:mapped(merged).length})});
    return merged||(after>before?extra:original);
  };
  const work={lookup,needsMore,alternative,better};
  const final=await venueGraph.invoke({retry:false},{context:{turn:()=>work},signal:run.signal});
  const result={...final.result};
  delete result.mapAvailable;
  if(canSupplement&&!result.needs_itinerary&&result.answer)run.publish({answer:result.answer,sources:result.sources,blocks:result.blocks,complete:true});
  return result;
}

async function mapDiningFallback(task,env,options,run,domain,{supplierOff=false}={}){
  try{
    let point=task.place?.location?task.place:task.entity?.location?task.entity:typeof options.resolveVenueAnchor==='function'?await options.resolveVenueAnchor():null;
    // 锚点缺位置时按名称解析地图位置，保证降级能执行。
    if(point&&!point.location&&(point.name||task.place?.name||task.entity?.name)){
      const name=point.name||task.place?.name||task.entity?.name;
      try{
        const resolved=await run.tool('map_fallback_anchor',{city:task.city,text:name},()=>resolve_places({city:task.city,text:name},env,options.providerFetch));
        const place=(resolved?.places||resolved?.candidates||[])[0];
        if(place?.location)point=place;
      }catch{/* 继续用原锚点或城市级检索 */}
    }
    const discovery=createPlaceDiscovery(env,{providerFetch:options.providerFetch,signal:run.signal});
    const base={city:task.city,kinds:task.kinds?.length?task.kinds:['restaurant'],keyword:task.keyword||'',
      budget:task.budget??null,exclude_terms:task.exclude_terms||[],exclude_ids:task.exclude_ids||[]};
    const found=point?.location
      ? await run.tool('map_dining_fallback',{city:task.city,anchor:point.name},()=>discovery.search({...base,anchor:point,scope:'nearby'}))
      : await run.tool('map_dining_fallback_city',{city:task.city},()=>discovery.search({...base,scope:'city'}));
    const places=(found.candidates||[]).slice(0,5).map((p,i)=>({...p,supplier_rank:i+1}));
    if(!places.length)return null;
    const lines=places.map((p,i)=>(i+1)+'. '+p.name+(Number.isFinite(p.average_spend)?' · 高德参考人均约 '+p.average_spend+' 元':'')+(Number.isFinite(p.rating)?' · 高德评分 '+p.rating:'')+(p.address?' · '+p.address:''));
    const intro=supplierOff
      ? '为你在地图上找到 '+places.length+' 家'+(point?.location?'附近':' '+task.city+'的')+'候选（高德信息，含评分与参考人均；店名与菜系请再核对）：'
      : point?.location
      ? domain.name+'这次暂时繁忙，改从地图给你 '+places.length+' 家附近候选（高德信息，含评分与参考人均；店名与菜系请再核对）：'
      : domain.name+'这次没有返回可用选店资料，改从地图给你 '+places.length+' 家'+task.city+'的候选（高德信息，含评分与参考人均；店名与菜系请再核对）：';
    const answer=intro+'\n\n'+lines.join('\n')+(supplierOff?'':'\n\n'+domain.name+'恢复后可以再查平台推荐与招牌菜。');
    const sources=places.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)}));
    return {answer,sources,places};
  }catch{return null;}
}

async function readVenueRecommendations(task,provider,env,options,question,defer){
  const {run}=options,domain=providers[provider];
  const routing={domain:provider==='flyai'?'lodging':'food',strategy:'specialist',initial_providers:[provider],evidence_mode:Array.isArray(options.supplierResults)?'frozen':'live'};
  run.setRoute('specialist:'+routing.domain);
  const busyText=/(?:小团|本助手|服务|系统|平台).{0,15}(?:忙不过来|暂时繁忙|现在有点忙|服务繁忙)|稍后再试.{0,12}(?:繁忙|限流)/u;
  // 美团开关：关闭时不调用供应商、直接地图主源作答（也不提"美团繁忙"）。
  // 已提供冻结证据（supplierResults）时不受开关影响，继续按证据核对选店。
  const supplierOff=!Array.isArray(options.supplierResults)&&!!provider&&configuredTravelSuppliers(env)[provider]===false;
  // 主源：高德地图候选（评分/人均/地址），美团只是机会式丰富资料——有就并入，忙/空就跳过。
  const mapPromise=mapDiningFallback(task,env,options,run,domain,{supplierOff});
  let results=[],supplier=null,original='';
  if(!supplierOff)try{
    results=await collectSupplierEvidence({...task,question:question||task.question,venue_provider:provider},env,{...options,supplierProviders:[provider]});
    supplier=results.find(r=>r.provider===provider&&r.ok&&typeof r.content?.text==='string'&&r.content.text.trim());
    original=cleanSupplierAnswer(supplier?.content?.text);
    if(original&&busyText.test(original)){
      // 繁忙瞬时重试一次（恢复就用重试结果，不阻塞地图主源）。
      await new Promise(resolve=>setTimeout(resolve,900));
      run.signal.throwIfAborted();
      const retry=await collectSupplierEvidence({...task,question:question||task.question,venue_provider:provider},env,{...options,supplierProviders:[provider]});
      const retried=retry.find(r=>r.provider===provider&&r.ok&&typeof r.content?.text==='string'&&r.content.text.trim());
      results=[...results,...retry];
      if(retried){supplier=retried;original=cleanSupplierAnswer(retried.content?.text);}
    }
  }catch{options.signal?.throwIfAborted();}
  const metadata={ok:true,routing,supplier_results:results.map(publicResult)};
  const mapBase=await mapPromise;
  if(!original||busyText.test(original)){
    // 供应商关闭/不可用：地图候选直接作答；地图也没有候选时保留状态说明，不甩"稍后重试"。
    if(mapBase)return {...metadata,answer:mapBase.answer,sources:mapBase.sources,
      blocks:[{type:'venue_source',provider,status:supplierOff?'disabled':'unavailable',reason:supplierOff?'supplier_disabled':'upstream_busy'},{type:'places',places:mapBase.places}]};
    const reason=results[0]?.error?.code;
    const state=supplierOff?'暂未启用':reason==='rate_limited'?'本次查询达到限额':reason==='timeout'?'本次查询超时':'这次暂时繁忙';
    return {...metadata,answer:domain.name+state+'，地图也没有找到附近候选。'+(supplierOff?'':'可以稍后重试，也可以[打开'+domain.name+']('+domain.url+')查询。'),
      sources:[],blocks:[{type:'venue_source',provider,status:supplierOff?'disabled':'unavailable',reason:supplierOff?'supplier_disabled':'upstream_busy'}]};
  }
  run.report('正在复核'+domain.name+'返回的地点、要求和推荐依据');
  let {answer,venues,all,needsItinerary}=await reviewVenues(original,{...task,venue_provider:provider},run);
  if(needsItinerary)metadata.needs_itinerary=true;
  if(!answer){
    // 美团文本审查后无可用门店：地图候选作答。
    if(mapBase)return {...metadata,answer:mapBase.answer,sources:mapBase.sources,
      blocks:[{type:'venue_source',provider,status:'unavailable',reason:'no_usable_rows'},{type:'places',places:mapBase.places}]};
    return {...metadata,answer:domain.name+'这次没有提供符合所问条件、可采用的选店资料。',sources:[],blocks:[{type:'venue_source',provider,status:'unavailable'}]};
  }
  const byline={type:'venue_source',provider,queried_at:supplier.queried_at};
  const inlineUrls=new Set(namedLinks(answer).map(link=>{try{return new URL(link.url).href;}catch{return link.url;}}));
  const sources=(supplier.sources||[]).filter(s=>s.url&&!inlineUrls.has(s.url)&&(all||venues.some(v=>s.label?.includes(v.name))));
  if(!needsItinerary&&!defer)run.publish({answer,sources,blocks:[byline],complete:true});
  run.report('正在按'+domain.name+'推荐的店名定位');
  const places=[],pending=[],seen=new Set(),queries=new Map(),ambiguous=[];
  const context={city:task.city,domain,scope:task.scope,anchor:task.place||task.entity};
  let verifiedAnchor,mapAvailable=true;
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
      const variants=placeNameQueries(venue.name,{brand:brandQuery(venue)||'',city:task.city});
      const found=await lookup(venue.name.length<=80?venue.name:variants[0]);
      if(!found.ok&&['PROVIDER_DAILY_QUOTA','PROVIDER_REJECTED','PROVIDER_UNAVAILABLE','PLACES_UNCONFIGURED'].includes(found.code)){mapAvailable=false;break;}
      if(!found.ok)continue;
      const exact=matchVenue(venue,found.candidates||[],context);
      if(exact){add(exact,index);continue;}
      const brand=brandQuery(venue);
      if(!brand)continue;
      // Check other branches by merchant name before accepting a cross-platform alias.
      const broader=brand===venue.name?found:await lookup(brand);
      if(!broader.ok)continue;
      let candidates=[...new Map([...(found.candidates||[]),...(broader.candidates||[])].map(p=>[p.provider_id,p])).values()];
      let recovered=matchVenue(venue,candidates,context);
      // A platform title may contain a slogan or an old spelling. Empty full
      // and brand queries are not a negative identity result: try bounded variants.
      if(!recovered&&!candidates.length)for(const query of variants.filter(v=>v!==venue.name&&v!==brand).slice(0,2)){
        const extra=await lookup(query);
        candidates=[...new Map([...candidates,...(extra.candidates||[])].map(p=>[p.provider_id,p])).values()];
        recovered=matchVenue(venue,candidates,context);if(recovered)break;
      }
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
  // 地图候选并入：美团名单之外的作为补充（丰富回复，评分/人均来自高德）。
  if(mapBase?.places?.length){
    const extras=mapBase.places.filter(p=>!seen.has(p.provider_id)).slice(0,3);
    if(extras.length){
      const label=extras.map(p=>p.name+(Number.isFinite(p.average_spend)?' · 高德参考人均约 '+p.average_spend+' 元':'')+(Number.isFinite(p.rating)?' · 高德评分 '+p.rating:'')).join('、');
      answer+='\n\n地图上还有 '+extras.length+' 家附近同类（高德信息，供对照）：'+label+'。';
      for(const p of extras){places.push({...p,supplier_rank:places.length+1});seen.add(p.provider_id);}
      sources.push(...extras.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)})));
    }
  }
  byline.venues=venues.map(v=>v.name);
  if(ambiguous.length)byline.ambiguous=ambiguous;
  byline.unmapped=venues.filter(v=>!places.some(p=>p.supplier_name===v.name)&&!ambiguous.some(a=>a.name===v.name)).map(v=>v.name);
  const blocks=[byline,...(places.length?[{type:'places',places}]:[])];
  run.trace.push({stage:'supplier_venue_binding',provider,names:venues.map(v=>v.name),matched:places.map(p=>({name:p.supplier_name,id:p.provider_id}))});
  return {...metadata,answer,sources,blocks,mapAvailable,anchor:context.anchor?.provider_id?{id:context.anchor.provider_id}:null};
}
