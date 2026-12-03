import {isQunarTicketPage,isQunarProductPage,qunarProductDocument,readQunarTicketPage} from './qunar-ticket-page.mjs';
import {safeWebUrl} from './place-content.mjs';
import {officialTopics, publicHttpsUrl} from './official-sources.mjs';
import {officialTextBlocks, parseOfficialHtml, selectOfficialBlocks} from './official-document.mjs';
import {chinaDate, dateRanges, ticketFacts} from './place-fact-validation.mjs';
import {marketplaceTicketBlocks,nonTicketSource,selectedProductDate,ticketIdentity,ticketProductAllowed,ugcLink} from './attraction-ticket-scope.mjs';
import {attractionSource,recurringTicketTable,wrongTicketProductPage} from './ticket-page-context.mjs';
import {reviewTicketDocuments} from './ticket-context-review.mjs';
import {focusedPlaceExcerpt} from './research-excerpts.mjs';
import {fliggyTicketUrl,fliggyTicketDocument,resolveFliggyPageLead} from './fliggy-ticket-page.mjs';
import {fliggyItemId,readFliggyProductPage} from './fliggy-product-page.mjs';
import {buildTicketCatalog} from './ticket-presentation.mjs';

export {attractionSource} from './ticket-page-context.mjs';

const normalize=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
const unrelatedProduct=/酒店套餐|[一二三四五六七八九十\d]+日游|多日游|跟团|包车|接送机|[+＋]/;
const userPage=ugcLink;
const price=/[¥￥]\s*\d|\d\s*元|免费(?:开放|参观)|免门票/;
const timed=(signal,ms)=>AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(Math.max(1,ms))]);
function canonical(value) {
  // Search can return the HTTP spelling of a government document that serves HTTPS.
  const upgraded=String(value||'').replace(/^http:\/\/([a-z0-9.-]+\.gov\.cn)\//i,'https://$1/');
  const url=safeWebUrl(upgraded);if(!url)return null;
  // Reject local/credentialed URLs before handing them to the remote reader.
  const u=new URL(url);if(!publicHttpsUrl('https://'+u.host+u.pathname+u.search))return null;
  u.hash='';for(const key of ['st','cat','from','spm','utm_source','utm_medium','utm_campaign'])u.searchParams.delete(key);
  return u.href;
}
export function attractionBlocks(result,place,topics,visitDate,context={}) {
  const title=String(result.title||''),raw=String(result.content||'').slice(0,120000);
  const onlyTickets=topics.length===1&&topics[0]==='ticket',type=attractionSource(result.url,place).type;
  let tariffRows=[],remainder=raw,hasTariff=false;
  const reject=reason=>{context.reject?.(reason);return [];};
  if(!raw)return reject('empty_body');
  if(/验证码|安全验证|访问过于频繁|Access Denied|请开启JavaScript/i.test(raw.slice(0,500)))return reject('interactive_or_blocked');
  if(/^https?:\/\/search\.|\/search\/all\//i.test(result.url))return reject('search_directory');
  if(userPage.test(result.url))return reject('user_generated');
  if(topics.includes('ticket')){
    const reason=nonTicketSource(result,place,type);
    if(!reason||reason==='unattributed_publisher'){
      if(wrongTicketProductPage(result,place,context.question))return reject('different_product');
      // Structured price rows keep the effective season without granting publisher certification.
      const table=recurringTicketTable(result,place,context.question,visitDate);
      if(table.matched){
        // A secondary host qualifies only the individually bound tariff rows.
        if(type==='web_publisher')return table.rows.length?table.rows:reject('no_applicable_evidence');
        tariffRows=table.rows;remainder=table.residual;hasTariff=true;
      }
    }
    // Mixed ticket + opening/booking questions must use the same price-source
    // checks as a ticket-only request. Guide prose is not a published tariff.
    if(reason&&!(reason==='unattributed_publisher'&&(focusedPlaceExcerpt(raw,place.name)||/常设展免费|基本陈列免费|基本展览免费/.test(raw)&&normalize(title).includes(normalize(place.name)))))return reject(reason);
  }else if(unrelatedProduct.test(title))return reject('different_product');
  const identity=ticketIdentity(result,place);
  const scoped=focusedPlaceExcerpt(remainder,identity.name||place.name);
  if(!identity.matched&&!scoped)return reject(identity.reason);
  let content=scoped||remainder;
  // Cut at actual UGC section headings, not the navigation word "点评".
  content=content.split(/\n#{1,6}\s*(?:(?:用户|游客|精彩|全部)?(?:点评|评论|评价|游记|问答)|常见问题(?:解答)?|FAQ)(?:\s|[（(\d]|$)/i)[0];
  const options={reference:context.as_of_date||result.date?.slice(0,10)||chinaDate()};
  if(type!=='travel_platform'&&/展览|特展|活动/.test(title))options.inherited=dateRanges(content,options.reference);
  let blocks=[...(hasTariff?[]:(result.blocks||[])),...officialTextBlocks(content,topics,visitDate,options)];
  if(topics.includes('ticket')){
    if(type==='travel_platform')blocks=blocks.filter(b=>b.format==='table_row'||!b.ticket_facts?.length&&!/免费|免票/.test(b.text));
    const extra=result.fliggy_evidence|| (result.product_reading==='unparsed'?[]:marketplaceTicketBlocks(content,place,visitDate,{question:context.question,reference:options.reference,record:context.onDiscard}));
    blocks.push(...extra);
    if(new URL(result.url).hostname.endsWith('.gov.cn')){
      // Bind an inline government tariff to the named attraction and keep each
      // fare with the audience in the same sentence or semicolon-delimited list.
      for(const sentence of content.split(/[。！？\n]/)){
        if(!sentence.includes(place.name)||!/门票价格|门票票价|门票收费/.test(sentence))continue;
        for(const part of sentence.split(/[；;]/)){
          const m=part.match(/((?:成人|儿童|学生|长者|老年人|老人)(?:[、／/](?:儿童|学生|长者|老年人|老人))*(?:普通|优惠|全价|标准|全|半价)?票)\s*[：:为]?\s*(\d+(?:\.\d+)?)\s*元\s*$/);
          if(m){const text=m[1]+'：'+m[2]+'元';blocks.unshift({text,topics:['ticket'],format:'paragraph',product_name:m[1],ticket_facts:ticketFacts(text),source_quote:sentence,extraction:'published_tariff_clause'});}
        }
      }
    }
  }
  if(onlyTickets){
    // A scoped free permanent exhibition does not establish the temporary exhibition price.
    const clause=content.match(/(?:常设展(?:览)?|基本陈列|基本展览)[^。；;\n]{0,10}免费[^。；;\n]{0,100}/)?.[0];
    if(clause)blocks.push({text:clause,topics:['ticket'],format:'limited_policy',ticket_facts:[],date_check:{status:'unknown',ranges:[]}});
  }
  const eligible=blocks.filter(b=>{
    const selected=b.selected_date||selectedProductDate(b.text);
    return !topics.includes('ticket')||!onlyTickets&&!b.ticket_facts?.length||b.format==='limited_policy'||
      (!selected||selected===visitDate)&&ticketProductAllowed((b.source_product_name||'')+' '+(b.product_name||'')+' '+b.text,context.question,place);
  });
  const unscoped=new Set();
  const productEligible=eligible.filter(b=>{
    if(type!=='travel_platform'||!topics.includes('ticket')||!b.ticket_facts?.length)return true;
    // Use the same product/amount contract before evidence reaches any writer,
    // rather than filtering the rendered price list while leaving raw amounts
    // (guarantees, reviews or unlabeled extras) in the main agent's observation.
    const catalog=buildTicketCatalog({place,question:context.question||'',evidence_validation:true,visit_date:visitDate,articles:[{id:'candidate',url:result.url,entity_name:place.name,entity_bound:true,publisher_type:type,evidence_blocks:[b]}]});
    if(catalog?.entries.length)return true;
    unscoped.add(b.text.trim());return false;
  });
  blocks=selectOfficialBlocks(productEligible);
  if(context.onDiscard){
    const retained=new Set(blocks.map(b=>b.text.trim())),noted=new Set();
    for(const b of eligible){
      const key=b.text.trim();
      const reason=noted.has(key)?'duplicate_block':b.date_check?.status==='outside'?'outside_date':unscoped.has(key)?'unscoped_product_price':!retained.has(key)?'block_size_budget':'';
      if(reason)context.onDiscard({reason,product:b.product_name,sample:key.slice(0,150)});
      noted.add(key);
    }
  }
  if(!blocks.length&&!tariffRows.length)context.reject?.('no_applicable_evidence');
  if(topics.length===1&&topics[0]==='activities')blocks=blocks.filter(b=>b.date_check?.status==='applicable'&&/展览|展期|演出|活动时间|活动日期/.test(b.text));
  return tariffRows.concat(blocks.map(b=>({...b,...(b.ticket_facts?.length&&selectedProductDate(b.text)===visitDate?{selected_date:visitDate}:{}),ticket_facts:b.ticket_facts?.map(f=>({...f,price_kind:(b.selected_date||selectedProductDate(b.text))===visitDate?'date_display':type==='travel_platform'?/\d\s*(?:元)?\s*起/.test(b.text)?'from_price':'platform_display':type==='venue_website'||new URL(result.url).hostname.endsWith('.gov.cn')?'published':'source_reference'}))})));
}
const covers=(blocks,topics)=>topics.every(t=>t==='ticket'?blocks.some(b=>b.ticket_facts?.length||/免费(?:开放|参观)|(?:常设|基本)展[^。]{0,15}免费|免门票/.test(b.text)):t==='reservation'?blocks.some(b=>/实名(?:制)?预约|(?:提前|必须|需要|无需|不需|可)[^。\n]{0,20}预约|预约(?:入园|购票|记录)|预约[^。\n]{0,8}门票/.test(b.text)&&!/^优待人群预约须知/.test(b.text)):blocks.some(b=>b.topics.includes(t)&&b.text.length>15&&(t!=='activities'||b.date_check?.status==='applicable')));
const audienceGroups=[/儿童/,/青少年|学生/,/老年|老人|长者/,/残疾/,/生日/];
function missingAdvertisedTicket(articles,pages=[]) {
  const platform=articles.filter(a=>a.publisher_type==='travel_platform');
  const advertised=platform.map(a=>(/票/.test(a.label)?a.label:'')+'\n'+a.evidence_blocks.map(b=>b.product_name||
    b.text.length<260&&/^(?:\s*#{1,6}\s*)?(?:成人|儿童|学生|青少年|老人|老年|长者|优待政策)/.test(b.text)?(b.product_name||'')+' '+b.text:'').join('\n')).join('\n')+
    '\n'+pages.filter(p=>p.scope_bound&&/成人票|儿童票|学生票|青少年票|老人票|长者票/.test(p.title||'')).map(p=>p.title).join('\n');
  const priced=platform.flatMap(a=>a.evidence_blocks).filter(b=>b.ticket_facts?.length||/免票|免费/.test(b.text));
  // An adult price does not fill a student/child product whose price is absent.
  // Discover gaps from returned source text, not a fixed expected venue catalog.
  return audienceGroups.some(group=>group.test(advertised)&&!priced.some(b=>group.test((b.product_name||'')+' '+b.text)));
}

// Generic fallback: no POI IDs, prices, or hand-maintained attraction URLs.
// Travel platform pages come first. Official columns and a general web search
// supplement missing evidence. Thin nonempty hits still trigger Fetch.
export async function researchAttractionWeb(place,topic,env,options={}) {
  const {webFetch=fetch,signal,report=()=>{},idPrefix='article',deadline=Date.now()+18000}=options;
  const topics=options.researchTopics?.length?options.researchTopics:officialTopics(topic),date=options.visit_date||chinaDate(),articles=[],pages=[],variants=new Map(),fetchedUrls=new Set();
  let readingTopics=topics;
  const event=e=>options.onWebResearchEvent?.(e);
  const dateRequested=topics.includes('ticket')&&!!options.visit_date;
  const historical=options.historical_ticket===true;
  const datedDiscovery=dateRequested&&!historical&&options.liveLookup&&
    (options.checkInventory===true||/每天|每日|当天|当日|选日|20\d{2}-\d{2}-\d{2}|\d{1,2}月\d{1,2}[日号]|今天|明天|后天|周末/.test(topic));
  const evidence=()=>articles.flatMap(a=>a.evidence_blocks||[]);
  const datedBlock=b=>b.selected_date===date&&b.ticket_facts?.length;
  const hasDayPrice=()=>{
    const blocks=evidence(),children=new Set(blocks.map(b=>b.product_entity).filter(Boolean));
    return children.size?Array.from(children).every(n=>articles.some(a=>a.evidence_blocks?.some(b=>(a.entity_name===n||b.product_entity===n)&&datedBlock(b)))):blocks.some(datedBlock);
  };
  const complete=()=>covers(evidence(),topics)&&(!dateRequested||hasDayPrice())&&(!topics.includes('ticket')||!missingAdvertisedTicket(articles)&&!articles.filter(a=>a.publisher_type==='travel_platform').some(a=>a.evidence_blocks.some(b=>b.ticket_facts?.length&&/儿童|青少年|学生|老人|老年|长者/.test(b.text)&&!/周岁|身高|本科|证件|学生证|\d\s*(?:岁|米)/.test(b.text))));
  const call=async(type,data)=>{
    if(Date.now()>=deadline)throw Error('WEB_BUDGET_EXHAUSTED');
    const started=Date.now(),input={phase:type,...data};
    try{
      const response=await webFetch('https://api.deepseek.com/v1/tools/'+type,{method:'POST',redirect:'manual',signal:timed(signal,Math.min(6000,deadline-Date.now())),
        headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!response.ok||response.status>=300)throw Error('WEB_HTTP_'+response.status);
      const body=await response.json();
      event({...input,status:'ok',milliseconds:Date.now()-started,count_returned:body.results?.length,body_chars:body.content?.length,truncated:body.truncated??null});
      return body;
    }catch(error){event({...input,status:'failed',error:error.message,milliseconds:Date.now()-started});throw error;}
  };
  const words=topics.map(t=>({ticket:historical?'历史门票价格 公告':'门票 票价 优惠政策',reservation:'预约 参观须知',activities:date.slice(0,7).replace('-','年')+'月 在展 活动 展览 演出',opening:'开放时间'}[t]||t)).join(' ');
  const needs=(options.researchNeeds||[]).filter(n=>topics.includes(n.topic));
  // A model may propose search terms but cannot introduce an unmentioned child as a verified venue.
  const targets=[...new Set(needs.map(n=>n.entity).filter(n=>n&&n!==place.name&&topic.includes(n)&&!place.name.includes(n)))].slice(0,3);
  const policyTerms=needs.filter(n=>!targets.includes(n.entity)).map(n=>n.terms).join(' ');
  const dated=dateRequested?' '+date:'';
  const stableTerms=policyTerms.split(/\s+/).filter(term=>!term.includes(date)&&!/^\d{1,2}月\d{1,2}[日号]?$/.test(term)).join(' ');
  const policyQuery=[place.name.replace(/[()（）]/g,' '),stableTerms||'门票价格 票务服务 淡旺季',topics.includes('reservation')?'实名预约 参观须知':'票价公示','官网'].join(' ');
  const queries=[place.name+' '+(place.city&&!place.name.includes(place.city.replace(/市$/,''))?place.city+' ':'')+words+dated,
    place.name+dated+' '+(topics.includes('ticket')?'门票':words)+' site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com'];
  const search=async query=>{try{return (await call('search',{query:Array.from(query).slice(0,128).join(''),count:5,need_content:true})).results||[];}catch{signal?.throwIfAborted();return [];}};
  // 官方事实类子题（预约/开放）一次搜索+前2页即止，不逐页扫平台；
  // 票价/演出需要商品页与选日核对，允许读到4页。
  const officialFactsOnly=topics.length>0&&topics.every(t=>t==='reservation'||t==='opening');
  let reads=0,productReads=0,fetchLimit=officialFactsOnly?2:options.liveLookup?4:dateRequested?1:2,identityLookup,serial=0;
  const leadProviders=[...new Set((options.sourceLeads||[]).flatMap(l=>{try{const s=attractionSource(l.url,place);return s.type==='travel_platform'?[s.provider]:[];}catch{return [];}}))].slice(0,2);
  const platformOrder=[...new Set([...leadProviders,'飞猪','携程','去哪儿','美团','同程旅行','驴妈妈'])],selectedPlatforms=new Set(leadProviders);
  const platformAllowed=url=>{
    const source=attractionSource(url,place);
    if(source.type!=='travel_platform'||selectedPlatforms.has(source.provider))return true;
    selectedPlatforms.add(source.provider);
    // No platform cap: when a platform fails to yield the data, later results
    // from other platforms stay eligible. Total page reads stay bounded by
    // fetchLimit, so this does not unbounded the search.
    if(!platformOrder.includes(source.provider)){
      const replace=platformOrder.findIndex(p=>!selectedPlatforms.has(p));
      if(replace>=0)platformOrder[replace]=source.provider;
    }
    return true;
  };
  const pageCoverage=()=>covers(evidence(),topics)&&(!topics.includes('ticket')||!missingAdvertisedTicket(articles,pages));
  const booking=new Map();
  function retainBooking(doc,entity,status,blocks=[]) {
    const source=attractionSource(doc.url,entity);
    const headline=ticketIdentity({...doc,content:''},entity).matched;
    const boundCatalogProduct=blocks.some(b=>b.product_entity===entity.name&&b.ticket_facts?.length);
    const otherAudience=/成人|标准票|全价票/.test(topic)&&!/儿童|学生|老人|长者|优待/.test(topic)&&/儿童|学生|老人|长者|优待/.test(doc.title||'')&&!/成人|标准票|全价票/.test(doc.title||'');
    if(!topics.includes('ticket')||!ticketIdentity(doc,entity).matched||!['travel_platform','venue_website'].includes(source.type)||
      nonTicketSource(doc,entity,source.type)||wrongTicketProductPage(doc,entity,topic)||ugcLink.test(doc.url)||
      (!headline&&!boundCatalogProduct)||otherAudience||(!ticketProductAllowed(doc.title||'',topic,entity)&&!blocks.some(b=>b.ticket_facts?.length))||
      /攻略|游记|点评|问答/.test(doc.title||'')||!(isQunarTicketPage(doc.url)||/门票|票务|购票|订票|预订|售票|官方商城/.test(doc.title||'')||
        source.type==='travel_platform'&&/\/(?:activity\/\d|sight\/|ticket\/|scenery\/BookSceneryTicket_)|traveldetail\.fliggy\.com\/item\.htm/.test(doc.url)&&/门票|预订|订票|选择.{0,4}日期/.test(doc.content||'')))return;
    const checked_at=new Date().toISOString();
    booking.set(doc.url+'|'+entity.name,{id:idPrefix+'-entry-'+booking.size,label:entity.name+' · '+source.provider,url:doc.url,provider:source.provider,
      checked_at,entity_name:entity.name,entity_bound:true,publisher_type:source.type,publisher_verified:false,source_kind:'booking_entry',passage:'',evidence_blocks:[],
      booking_entry:{label:entity.name+' · '+source.provider,url:doc.url,entity_name:entity.name,provider:source.provider,checked_at,read_status:status,
        requested_date:date,date_verified:blocks.some(b=>datedBlock(b)),availability:'not_checked'}});
  }
  function inspect(result,entity,log=false){
    let reason='accepted';const excluded=[];
    const blocks=attractionBlocks(result,entity,readingTopics,date,{as_of_date:options.as_of_date,question:topic,reject:r=>{reason=r;},onDiscard:log?r=>excluded.push(r):undefined});
    return {blocks,reason,excluded};
  }
  const landingPages=new Map(),productPages=new Map();
  async function read(candidate,allowFetch,entity=place) {
    if(candidate.origin==='expert_link'&&new URL(candidate.url).hostname==='router.feizhu.com'&&Date.now()<deadline){
      try{candidate={...candidate,...await resolveFliggyPageLead(candidate.url,{webFetch,signal:timed(signal,Math.min(4000,deadline-Date.now())),onEvent:event})};}
      catch(error){signal?.throwIfAborted();event({phase:'expert_link_redirect',url:candidate.url,status:'unavailable',reason:error.message});}
    }
    const key=entity.name+'|'+candidate.url,body=candidate.content||'',versions=variants.get(key)||new Set();
    const metadata={phase:'candidate_decision',url:candidate.url,title:candidate.title||'',entity:entity.name};
    if(versions.has(body)){event({...metadata,action:'discard',reason:'duplicate_body',input_chars:body.length});return;}
    if(Date.now()>=deadline){event({...metadata,action:'discard',reason:'budget_exhausted',input_chars:body.length});return;}
    versions.add(body);variants.set(key,versions);
    if(!historical&&topics.includes('ticket')&&isQunarTicketPage(candidate.url)){
      // The exact citation URL is the source of a current display price. A search
      // variant can be older and may omit all child SKU prices.
      if(!landingPages.has(candidate.url))landingPages.set(candidate.url,readQunarTicketPage(candidate.url,{webFetch,signal:timed(signal,Math.min(3500,deadline-Date.now()))}).catch(()=>null));
      const page=await landingPages.get(candidate.url);signal?.throwIfAborted();
      event({...metadata,phase:'landing_page',status:page?'read':'unavailable',reason:'verify_product_price_at_citation'});
      if(page){
        if(versions.has(page.content)&&body!==page.content)return;
        versions.add(page.content);candidate={...candidate,...page,date:undefined,blocks:undefined,landing_page:true};
      }else{
        // A static shell can be empty while the rendered Fetch document is
        // readable. Discard its search-index price, then try the same URL.
        candidate={...candidate,content:'',requires_page_read:true};
      }
    }
    if(productPages.has(candidate.url))candidate={...candidate,...productPages.get(candidate.url),landing_page:true};
    else if(fliggyItemId(candidate.url)&&allowFetch&&productReads<5&&!fetchedUrls.has(candidate.url)&&topics.includes('ticket')){
      productReads++;fetchedUrls.add(candidate.url);
      try{
        const product=await readFliggyProductPage(candidate.url,entity,date,{webFetch,signal:timed(signal,Math.min(6500,deadline-Date.now())),question:topic,onEvent:event});
        if(product){productPages.set(candidate.url,product);candidate={...candidate,...product,landing_page:true};}
        else fetchedUrls.delete(candidate.url);
      }catch(error){signal?.throwIfAborted();event({phase:'product_calendar',url:candidate.url,status:'unavailable',reason:error.message});fetchedUrls.delete(candidate.url);}
    }
    let result=candidate,checked=inspect(result,entity,true),fetched=false;
    if((checked.reason==='entity_alias_needs_address'&&!entity.address||checked.reason==='unattributed_publisher'&&/门票|票务|购票|售票/.test(candidate.title||''))&&entity===place&&options.resolveTicketIdentity){
      identityLookup||=Promise.resolve().then(options.resolveTicketIdentity);
      const poi=await identityLookup;
      if(poi?.address||poi?.website){place={...place,...poi};entity=place;checked=inspect(result,entity,true);}
    }
    const excludedEarly=['resale_or_news','different_product','user_generated','entity_address_mismatch','branch_mismatch'].includes(checked.reason);
    const fullCatalogWithoutAdmission=topics.includes('ticket')&&body.length>600&&price.test(body)&&!checked.blocks.some(b=>b.ticket_facts?.length);
    const livePage=options.liveLookup&&['travel_platform','venue_website'].includes(attractionSource(candidate.url,entity).type);
    if(!candidate.landing_page&&(allowFetch||candidate.requires_page_read)&&!excludedEarly&&(!fullCatalogWithoutAdmission||livePage)&&(!covers(checked.blocks,topics)||livePage)&&reads<fetchLimit&&!fetchedUrls.has(candidate.url)){
      reads++;fetchedUrls.add(candidate.url);
      try{
        const page=await call('fetch',{url:candidate.url});
        if(typeof page.content!=='string')throw Error('WEB_NO_BODY');
        result={...candidate,...page,blocks:undefined,url:candidate.url,title:page.title||candidate.title};fetched=true;
        if(/<html|<body|<article/i.test(result.content)){const parsed=parseOfficialHtml(result.content,candidate.url,topics,date);result={...result,...parsed};}
        if(fliggyTicketUrl(result.url))result=fliggyTicketDocument(result,entity,{question:topic});
        if(isQunarProductPage(result.url))result=qunarProductDocument(result);
        versions.add(result.content);checked=inspect(result,entity,true);
      }catch(error){signal?.throwIfAborted();event({...metadata,phase:'fetch_fallback',reason:error.message,retained_search_body:true});}
    }
    pages.push({...result,entity,requested_topics:[...readingTopics],scope_bound:ticketIdentity(result,entity).matched});
    const {blocks,reason,excluded}=checked;
    retainBooking(result,entity,result.landing_page||fetched?'page_read':candidate.requires_page_read?'unavailable':reason==='interactive_or_blocked'?'interactive_or_blocked':'search_content',blocks);
    event({...metadata,action:blocks.length?'retain':'discard',reason,input_chars:result.content?.length||0,body_cap:120000,body_clipped:(result.content?.length||0)>120000,output_blocks:blocks.length,
      kept:blocks.map(b=>({text:b.text,product_name:b.product_name,conditions:b.conditions,date_check:b.date_check})),excluded});
    if(!blocks.length)return;
    const source=attractionSource(result.url,entity);
    const related=entity.name!==place.name;
    const article=articles.find(a=>a.url===result.url&&a.entity_name===entity.name);
    if(article){const key=b=>JSON.stringify([b.text,b.product_entity,b.product_name,b.conditions,b.selected_date]);const prior=new Set(article.evidence_blocks.map(key));const added=blocks.filter(b=>!prior.has(key(b)));article.evidence_blocks.push(...added);article.passage=[article.passage,...added.map(b=>b.text)].join('\n\n');return;}
    articles.push({id:idPrefix+'-web-'+(++serial),label:result.title||entity.name,provider:source.provider,url:result.url,
      checked_at:new Date().toISOString(),published_at:result.date||null,entity_name:entity.name,entity_bound:true,...(related?{parent_entity_name:place.name}:{}),
      passage:entity.name+'\n'+blocks.map(b=>b.text).join('\n\n'),evidence_blocks:blocks,publisher_type:source.type,publisher_verified:false,
      source_kind:'web_passage',retrieval_kind:result.product_reading==='public_calendar'?'public_product_calendar':result.landing_page?'public_landing_page':fetched?'fetch':'read_content',verification_status:'unverified',
      ...(result.lead_url&&{lead_url:result.lead_url}),
      read_checks:{visit_date:date,...(result.product_reading==='public_calendar'?{selected_date:date,price_kind:'date_display',availability:blocks.every(b=>b.sale_status===blocks[0].sale_status)?blocks[0].sale_status:'not_checked'}:{price_kind:source.type==='travel_platform'?'platform_display':'published',availability:'not_checked'}),source_class:source.type,
        input_chars:result.content?.length||0,body_clipped:(result.content?.length||0)>120000,truncated:result.truncated??null}});
  }
  function checkedCoverage(entity){return entity.name===place.name?hasDayPrice():articles.some(a=>a.entity_name===entity.name&&a.evidence_blocks.some(datedBlock));}
  async function consume(results,primary,entity=place){
    const candidates=[];
    for(const result of results){
      const url=canonical(result.url),source=url?attractionSource(url,entity):null;
      const excluded=!url?'invalid_url':userPage.test(url)?'user_generated':topics.includes('ticket')&&wrongTicketProductPage(result,entity,topic)?'different_product':!platformAllowed(url)?'outside_selected_platforms':/baike\.|douyin\.|xiaohongshu\./.test(url)?'reference_or_social':primary&&source.type!=='travel_platform'?'outside_platform_pass':'';
      if(excluded){event({phase:'candidate_decision',url,title:result.title,action:'discard',reason:excluded,input_chars:result.content?.length||0});continue;}
      candidates.push({...result,url:fliggyTicketUrl(url)||url,...(fliggyTicketUrl(url)&&fliggyTicketUrl(url)!==url?{lead_url:url}:{}),blocks:undefined});
    }
    const score=r=>{const type=attractionSource(r.url,entity).type;return (type==='venue_website'?8:type==='travel_platform'?5:0)+(normalize(r.title).includes(normalize(entity.name))?2:0)+(covers(inspect(r,entity).blocks,topics)?3:0);};
    candidates.sort((a,b)=>score(b)-score(a));
    // 候选页并发抓取（每次 4 个并行），单页超时 6s 由 call 的 timed 兜底；
    // 覆盖达标即停，不抓多余的页。
    for(let i=0;i<candidates.length;i+=4){
      await Promise.all(candidates.slice(i,i+4).map(c=>read(c,dateRequested?!checkedCoverage(entity):!covers(evidence(),topics),entity)));
      if(checkedCoverage(entity)&&covers(evidence(),topics))break;
    }
  }
  async function followProductLinks(){
    if(!dateRequested||historical||hasDayPrice()||Date.now()>=deadline)return;
    // Follow actual booking links returned by an already bound POI page. The
    // POI and its SKU page use different hosts on the same travel platform.
    const links=pages.filter(p=>p.scope_bound).flatMap(p=>[...(p.links||[]),
      ...[...String(p.content||'').matchAll(/(?<!!)\[([^\]]+)\]\(([^\s)]+)\)/g)].map(m=>({label:m[1],url:publicHttpsUrl(m[2],p.url)}))]);
    const products=links.filter(l=>fliggyItemId(l.url)&&!fetchedUrls.has(l.url)&&ticketProductAllowed(l.label||'',topic)&&
      ticketIdentity({title:l.label||'',content:''},place).matched);
    for(const link of [...new Map(products.map(l=>[l.url,l])).values()].slice(0,2)){
      if(hasDayPrice()||reads>=fetchLimit)break;
      await read({url:link.url,title:link.label,content:'',origin:'expert_link'},true);
    }
  }
  const wantsStock=options.checkInventory===true&&!historical&&dateRequested;
  const narrowGap=()=>{
    const missing=topics.filter(t=>!covers(evidence(),[t]));
    readingTopics=missing.length?missing:!pageCoverage()?['ticket']:topics;
  };
  const bookingSearch=null;
  const sourceLeads=(options.sourceLeads||[]).filter(l=>canonical(l.url)&&platformAllowed(l.url));
  // 供应商能力边界：飞猪/平台的票务链接只对票价/演出主题有价值；
  // 预约规则与开放公告问平台链接是徒劳——直接走官方页/网页检索。
  if(sourceLeads.length&&topics.some(t=>t==='ticket'||t==='activities')){
    report('正在读取飞猪等平台已提供的景点与票务链接');
    event({phase:'expert_links',count:sourceLeads.length,platforms:platformOrder});
    // Leads are read before any discovery search; search snippets are not
    // substituted for a landing page that has not been opened.
    fetchLimit=officialFactsOnly?2:4;
    for(const lead of sourceLeads.slice(0,2)){
      await consume([{...lead,content:''}],true);
      await followProductLinks();
      if(pageCoverage()&&(!datedDiscovery||hasDayPrice()))break;
      narrowGap();
    }
  }
  const platformQuery=provider=>{
    const domain={'飞猪':'site:fliggy.com OR site:market.m.taobao.com/app/trip','去哪儿':'site:piao.qunar.com','携程':'site:you.ctrip.com','同程旅行':'site:ly.com','美团':'site:meituan.com','客路':'site:klook.cn'}[provider];
    const gapWords=readingTopics.map(t=>({ticket:'门票 票价',reservation:'预约 参观须知',opening:'开放时间',activities:'当期活动 场次'}[t]||t)).join(' ');
    // 预约/开放类子题的平台页不含官方规则：加"官网 公告"优先官方来源。
    const officialish=readingTopics.every(t=>t!=='ticket'&&t!=='activities');
    return [place.name,dated,gapWords,officialish?'官网 公告':domain].filter(Boolean).join(' ');
  };
  if(options.venueVerification){
    report('正在核对具体场馆的开放与展览');
    const [official,rows]=await Promise.all([Promise.resolve().then(()=>options.officialFallback?.()).catch(()=>{signal?.throwIfAborted();return null;}),
      search([place.city,place.name,topic,'官网'].filter(Boolean).join(' '))]);
    if(official?.articles?.length)articles.push(...official.articles);
    if(!official?.articles?.length||!complete())await consume(rows,false);
  }else if(!pageCoverage()||datedDiscovery&&!hasDayPrice()){
    let searched=0;
    // 预约/开放类：官方来源一次检索即可，不逐个平台重试同一问题。
    const officialish=readingTopics.every(t=>t!=='ticket'&&t!=='activities');
    for(const provider of officialish?['官网']:platformOrder){
      if(Date.now()>=deadline||pageCoverage()&&(!datedDiscovery||hasDayPrice()))break;
      if(!options.liveLookup&&searched>=1)break;
      selectedPlatforms.add(provider);
      // No need to discover the same platform again when its supplied page
      // already answered the available fields. Only an actual gap reaches here.
      report('正在补查'+provider+'的相关票务信息');
      fetchLimit=4;
      await consume(await search(platformQuery(provider)),true);
      await followProductLinks();
      searched++;
      if(!pageCoverage())narrowGap();
    }
  }
  if(!options.venueVerification&&!pageCoverage()&&Date.now()<deadline){
    report('正在补查缺失的场馆公告');
    const official=await Promise.resolve().then(()=>options.officialFallback?.()).catch(()=>{signal?.throwIfAborted();return null;});
    if(official?.articles?.length)articles.push(...official.articles);
    fetchLimit=reads+2;
    if(!covers(evidence(),topics)){
      const general=await search(readingTopics.includes('ticket')&&!historical?policyQuery:[place.name,...readingTopics.map(t=>({opening:'开放时间',reservation:'预约规则',activities:'当期活动'}[t]||t)),'官网'].join(' '));
      const website=canonical(place.website);if(website)general.push({url:website,title:place.name,content:''});
      await consume(general,false);
    }
  }
  const mixedPolicy=!historical&&readingTopics.includes('ticket')&&readingTopics.includes('reservation');
  const tariffGap=readingTopics.includes('ticket')&&(dateRequested||needs.some(n=>n.topic==='ticket'))&&!targets.length&&!historical&&!wantsStock&&!mixedPolicy&&
    !evidence().some(b=>b.extraction==='recurring_tariff'||b.ticket_facts?.some(f=>f.amount>0&&f.price_kind==='published'));
  if(!pageCoverage()&&(targets.length||mixedPolicy||tariffGap)&&Date.now()<deadline){
    const jobs=targets.map(name=>({
      query:[place.city,name,date,...needs.filter(n=>n.entity===name).map(n=>n.terms),'选日购票'].join(' '),
      entity:{name,city:place.city}
    }));
    if(mixedPolicy&&!targets.length&&!wantsStock){
      const feeTerms=needs.find(n=>n.topic==='ticket')?.terms||'基本门票价格';
      jobs.push({entity:place,query:[place.name.replace(/[()（）]/g,' '),feeTerms,'参观门票 免费 收费标准'].join(' ')});
    }
    if(tariffGap)jobs.push({entity:place,query:place.name+' 普通门票 成人全票 儿童 学生 老人 门票价格 授权购票渠道 site:gov.cn'});
    const lists=await Promise.all(jobs.map(job=>search(job.query)));
    for(const [i,list] of lists.entries())await consume(list,false,jobs[i].entity);
  }
  fetchLimit=3;
  const pageLinks=pages.flatMap(p=>[...(p.links||[]),...[...String(p.content||'').matchAll(/(?<!!)\[([^\]]+)\]\(([^\s)]+)\)/g)].map(m=>({label:m[1],url:publicHttpsUrl(m[2],p.url)}))].filter(l=>{try{return l.url&&new URL(l.url).host===new URL(p.url).host;}catch{return false;}}));
  if(!complete()&&reads<3){
    const links=pageLinks.filter(l=>!fetchedUrls.has(l.url)&&(/门票|票价|票务|温馨提示|参观|游览攻略|预约|活动|展览/.test(l.label)||!historical&&(l.label.includes(date)||l.url.includes(date))));
    const score=l=>Number(!historical&&(l.label.includes(date)||l.url.includes(date)));
    links.sort((a,b)=>score(b)-score(a));
    for(const link of links.slice(0,3-reads))await read({...link,title:link.label,content:''},true);
  }
  const names=[...new Set(evidence().map(b=>b.product_entity).filter(n=>n&&n!==place.name&&!place.name.endsWith(n)))];
  const children=names.filter(n=>!targets.includes(n)&&!names.some(other=>other!==n&&other.endsWith(n)));
  if(dateRequested&&!pageCoverage()&&children.length&&Date.now()<deadline){
    // Each child is explicitly named by an admission product on a parent-bound
    // ticket page; a map parking lot or unrelated cross-sell is never a seed.
    const targets=children.slice(0,3);event({phase:'ticket_gap',reason:'missing_dated_child_quote',visit_date:date,targets,omitted:children.slice(3)});
    const batches=await Promise.all(targets.map(name=>search([place.city,name,date,historical?'历史票价 公告':'成人标准票 门票 官方 购票日历'].join(' '))));
    for(let i=0;i<batches.length;i++)await consume(batches[i],false,{...place,name:targets[i],address:undefined});
  }
  if(bookingSearch)await consume(await bookingSearch,false);
  const interactive=/加载失败|正在加载|请选择(?:游玩|出行|参观|入园)?日期|选择(?:游玩|出行|参观|入园)日期|购票日历|预订日历|查看可订日期|立即订票|选择场次/;
  const needsCalendar=wantsStock?!evidence().some(b=>datedBlock(b)&&['available','sold_out','not_on_sale'].includes(b.sale_status)):!hasDayPrice();
  if(dateRequested&&!historical&&needsCalendar&&Date.now()<deadline){
    const calendars=[];
    for(const p of pages){
      const source=attractionSource(p.url,p.entity);
      if(!p.scope_bound||!['travel_platform','venue_website'].includes(source.type)||userPage.test(p.url))continue;
      const links=[...(p.links||[]),...[...String(p.content||'').matchAll(/(?<!!)\[([^\]]+)\]\(([^\s)]+)\)/g)].map(m=>({label:m[1],url:publicHttpsUrl(m[2],p.url)}))];
      const verifiedBookingLink=links.find(l=>{
        try{return publicHttpsUrl(l.url,p.url)&&new URL(l.url,p.url).host===new URL(p.url).host&&(/购票|订票|预订|选日期|选座|查看票价|购买门票/.test(l.label)||l.url.includes(date));}catch{return false;}
      });
      if(verifiedBookingLink)calendars.push({page:p,url:publicHttpsUrl(verifiedBookingLink.url,p.url),score:3});
      if(wantsStock&&!/(?:private-tour|group-tour|one-day-tour|with-tickets|私人游|私人团|跟团)/i.test(p.url+' '+p.title)&&/^https:\/\/www\.klook\.cn\/zh-CN\/activity\/\d+-/i.test(p.url))calendars.push({page:p,url:p.url,score:5});
      if(interactive.test(p.content||'')||/售票|购票|门票预订|门票价格|官方商城/.test(p.title||''))
        calendars.push({page:p,url:p.url,score:interactive.test(p.content||'')?2:1});
    }
    const ranked=calendars.sort((a,b)=>b.score-a.score);
    const candidates=[...new Map(ranked.map(c=>[c.url,c])).keys()].slice(0,wantsStock?2:1);
    for(const candidate of candidates){
      if(Date.now()>=deadline)break;
      const target=ranked.find(c=>c.url===candidate);
      const {page,url}=target,entity=page.entity,started=Date.now();
      try{
        const request={url,city:place.city,name:entity.name,date,question:topic};
        const response=options.readTicketCalendar||env.TICKET_CALENDAR?await (await import('./ticket-calendar-reader.mjs')).readTicketCalendar(request,env,{...options,signal:timed(signal,Math.min(12000,Math.max(1,deadline-Date.now())))}):{status:'unavailable',reason:'reader_not_configured',evidence:[]};
        const rows=[];
        for(const row of response?.evidence||[]){
          const text=String(row.text||''),label=String(row.product_name||''),actual=row.entity_name||entity.name;
          if(row.selected_date!==date||!label||!text||text.length>1500||!ticketProductAllowed(label+' '+text,topic)||actual!==entity.name)continue;
          const facts=ticketFacts(text.replace(/HK(?:D|\$)\s*(?=\d)/gi,'¥'));
          if(facts.length!==1||/[元¥￥]\s*起|\d\s*起/.test(text))continue;
          const currency=row.currency||(/HKD|HK\$|港元|港币/i.test(text)?'HKD':facts[0].currency);
          rows.push({text:[label,text].join('\n'),product_name:label,selected_date:date,currency,sale_status:['available','sold_out','not_on_sale'].includes(row.sale_status)?row.sale_status:'not_checked',topics:['ticket'],format:'paragraph',date_check:{status:'applicable',dates:[date]},ticket_facts:facts.map(f=>({...f,price_kind:'date_display',currency})),conditions:row.conditions||undefined});
        }
        event({phase:'ticket_calendar',url,entity:entity.name,visit_date:date,status:response?.status||'unavailable',reason:response?.reason,received_rows:response?.evidence?.length||0,kept:rows.map(b=>b.text),milliseconds:Date.now()-started});
        if(rows.length){
          const source=attractionSource(url,entity);
          articles.push({id:idPrefix+'-dated-'+(++serial),label:entity.name+' · '+date+' 选日商品',url,entity_name:entity.name,entity_bound:true,...(entity.name!==place.name?{parent_entity_name:place.name}:{}),
            provider:source.provider,publisher_type:source.type,publisher_verified:false,source_kind:'web_passage',retrieval_kind:'calendar',verification_status:'unverified',checked_at:new Date().toISOString(),
            evidence_blocks:rows,passage:entity.name+'\n'+rows.map(b=>b.text).join('\n\n'),read_checks:{visit_date:date,selected_date:date,price_kind:'date_display',availability:rows.every(b=>b.sale_status===rows[0].sale_status)?rows[0].sale_status:'not_checked'}});
          if(!wantsStock||rows.some(b=>b.sale_status!=='not_checked'))break;
        }
      }catch(error){signal?.throwIfAborted();event({phase:'ticket_calendar',url,entity:entity.name,visit_date:date,status:'failed',reason:error.message,milliseconds:Date.now()-started});}
    }
  }
  if(dateRequested&&!complete()&&pages.some(p=>interactive.test(p.content||'')))event({phase:'ticket_gap',reason:historical?'historical_inventory_not_requested':'interactive_calendar_unverified',visit_date:date});
  // Review only ambiguous documents from this request, on one bounded model turn per research call.
  if(topics.includes('ticket')&&!signal?.aborted&&Date.now()<deadline&&(options.run||options.modelFetch||options.ticketContextJudge)){
    const pending=pages.filter(p=>!p.landing_page&&p.requested_topics?.includes('ticket')).map((p,index)=>({...p,id:'context-'+index,place:p.entity}));
    const assessed=await reviewTicketDocuments(pending,{place,question:topic,visit_date:date},env,{...options,
      contextTimeoutMs:Math.max(1,Math.min(12000,deadline-Date.now()))});
    for(const row of assessed.documents){
      event({phase:'ticket_context',url:row.url,status:assessed.status,decision:row.decision,reason:row.reason,rejected:row.rejected,kept:row.blocks.length});
      if(!row.blocks.length)continue;
      const page=pending.find(p=>p.id===row.id),entity=page.entity,source=attractionSource(page.url,entity);
      let article=articles.find(a=>a.url===row.url&&a.entity_name===entity.name);
      if(!article){
        article={id:idPrefix+'-context-'+(++serial),label:page.title||entity.name,provider:source.provider,url:page.url,
          entity_name:entity.name,entity_bound:true,...(entity.name!==place.name?{parent_entity_name:place.name}:{}),
          publisher_type:source.type,publisher_verified:false,source_kind:'web_passage',verification_status:'unverified',
          checked_at:new Date().toISOString(),retrieval_kind:'read_content',evidence_blocks:[]};
        articles.push(article);
      }
      article.evidence_blocks.push(...row.blocks);
      article.passage=article.evidence_blocks.map(b=>[b.text,b.conditions].filter(Boolean).join(' ')).join('\n');
    }
  }
  const channelHosts={'同程旅行':'ly.com','携程旅行':'ctrip.com','去哪儿':'qunar.com','飞猪':'fliggy.com'};
  const authority=articles.find(a=>a.entity_name===place.name&&(a.publisher_verified||new URL(a.url).hostname.endsWith('.gov.cn'))&&/唯一授权的线上平台为/.test(a.passage));
  const channel=authority?.passage.match(/唯一授权的线上平台为[“「"]?([^。”」"；，,]{2,10})/)?.[1];
  if(!historical&&channelHosts[channel]&&Date.now()<deadline){
    authority.ticket_channel_name=channel;
    const listings=await search(place.name+' 门票预订 site:'+channelHosts[channel]);
    for(const listing of listings){
      const url=canonical(listing.url);if(!url)continue;
      const host=new URL(url).hostname;
      if(!(host===channelHosts[channel]||host.endsWith('.'+channelHosts[channel]))||!normalize(listing.title).startsWith(normalize(place.name)+'门票')||!ticketIdentity(listing,place).matched)continue;
      authority.booking_channel={id:authority.id+'-booking',provider:channel,label:place.name+' · '+channel,url};
      break;
    }
    if(!authority.booking_channel&&channelHosts[channel]==='ly.com'&&Date.now()<deadline){
      const ids=new Set();
      for(const listing of listings){
        const safe=canonical(listing.url);if(!safe)continue;
        const url=new URL(safe);if(!['m.ly.com','www.ly.com'].includes(url.host))continue;
        const id=url.pathname.match(/\/booknotice_(\d+)\.html$/)?.[1]||url.searchParams.get('sceneryId');
        if(id&&/^\d+$/.test(id))ids.add(id);
      }
      for(const id of [...ids].slice(0,2)){
        const url='https://www.ly.com/scenery/BookSceneryTicket_'+id+'.html';
        try{
          const product=await call('fetch',{url});
          if(!normalize(product.title).startsWith(normalize(place.name)+'门票')||!ticketIdentity(product,place).matched)continue;
          authority.booking_channel={id:authority.id+'-booking',provider:channel,label:place.name+' · '+channel,url};break;
        }catch{signal?.throwIfAborted();}
      }
    }
  }
  if(authority?.ticket_channel_name&&!authority.booking_channel&&Date.now()<deadline){
    const domain=channelHosts[channel];
    const listing=await search(place.name+' 门票预订 门票价格 site:www.'+domain+(domain==='ly.com'?'/scenery/BookSceneryTicket_':''));
    const page=listing.find(l=>{const url=canonical(l.url);return url&&new URL(url).hostname==='www.'+domain&&normalize(l.title).startsWith(normalize(place.name)+'门票')&&ticketIdentity(l,place).matched;});
    if(page)authority.booking_channel={id:authority.id+'-booking',provider:channel,label:place.name+' · '+channel,url:canonical(page.url)};
  }
  for(const entry of booking.values()){
    const article=articles.find(a=>a.url===entry.url&&a.entity_name===entry.entity_name);
    if(article)article.booking_entry=entry.booking_entry;
    else articles.push(entry);
  }
  if(articles.length)report('已取得 '+articles.length+' 份地点资料与票务入口');
  articles.sort((a,b)=>Number(!!b.publisher_verified)-Number(!!a.publisher_verified));
  return articles;
}
