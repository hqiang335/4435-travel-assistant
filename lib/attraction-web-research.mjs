import {safeWebUrl} from './place-content.mjs';
import {officialTopics, publicHttpsUrl} from './official-sources.mjs';
import {officialTextBlocks, parseOfficialHtml, selectOfficialBlocks} from './official-document.mjs';
import {chinaDate, dateApplicability, dateRanges, ticketFacts} from './place-fact-validation.mjs';
import {focusedPlaceExcerpt} from './research-excerpts.mjs';

const normalize=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
const platformDomains=[['ctrip.com','携程'],['trip.com','Trip.com'],['qunar.com','去哪儿'],['meituan.com','美团'],['dianping.com','大众点评'],['fliggy.com','飞猪'],['ly.com','同程旅行'],['lvmama.com','驴妈妈']];
const unrelatedProduct=/酒店套餐|[一二三四五六七八九十\d]+日游|多日游|跟团|包车|接送机|[+＋]/;
const addon=/讲解|講解|导览|導覽|研学|研學|私享|尊享|VR|沉浸|特展|展览门票|展覽門票|观光车|年卡|年票/i;
const userPage=/\/(?:moments|youji|travelogue|review|reviews|comment|comments)\//i;
const price=/[¥￥]\s*\d|\d\s*元|免费(?:开放|参观)|免门票/;
const timed=(signal,ms)=>AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(Math.max(1,ms))]);
export function attractionSource(url,place) {
  const host=new URL(url).hostname.replace(/^www\./,'');
  const platform=platformDomains.find(([domain])=>host===domain||host.endsWith('.'+domain));
  let venue=false;try{venue=host===new URL(place.website).hostname.replace(/^www\./,'');}catch{}
  return {type:venue?'venue_website':platform?'travel_platform':'web_publisher',provider:platform?.[1]||host};
}
function canonical(value) {
  const url=safeWebUrl(value);if(!url)return null;
  // Reject local/credentialed URLs before handing them to the remote reader.
  const u=new URL(url);if(!publicHttpsUrl('https://'+u.host+u.pathname+u.search))return null;
  u.hash='';for(const key of ['st','cat','from','spm','utm_source','utm_medium','utm_campaign'])u.searchParams.delete(key);
  return u.href;
}
export function attractionBlocks(result,place,topics,visitDate) {
  const title=String(result.title||''),raw=String(result.content||'').slice(0,120000);
  if(!raw||/验证码|安全验证|访问过于频繁|Access Denied|请开启JavaScript/i.test(raw.slice(0,500))||userPage.test(result.url)||unrelatedProduct.test(title))return [];
  if(!normalize(title+' '+raw.slice(0,1800)).includes(normalize(place.name)))return [];
  // Generic names require independent city/address context; an incidental
  // mention in another attraction's guide cannot establish the target page.
  const city=normalize(place.city).replace(/市$/,'');
  if(city&&/^(?:动物园|博物馆|博物院|欢乐谷|海洋馆|美术馆|公园|植物园)$/.test(place.name)&&!normalize(raw.slice(0,1800)).includes(city))return [];
  const type=attractionSource(result.url,place).type;
  const scoped=focusedPlaceExcerpt(raw,place.name);
  let content=scoped||raw;
  if(!normalize(title).includes(normalize(place.name))&&type!=='venue_website'&&!scoped&&!normalize(raw.slice(0,200)).includes(normalize(place.name)))return [];
  // Cut at actual UGC section headings, not the navigation word "点评".
  content=content.split(/\n#{1,6}\s*(?:用户|游客|精彩|全部)?(?:点评|评论|评价|游记|问答)(?:\s|[（(\d]|$)/)[0];
  const options={reference:result.date?.slice(0,10)||chinaDate()};
  if(type!=='travel_platform'&&/展览|特展|活动/.test(title))options.inherited=dateRanges(content,options.reference);
  let blocks=[...(result.blocks||[]),...officialTextBlocks(content,topics,visitDate,options)];
  if(type==='travel_platform'&&topics.includes('ticket'))blocks=blocks.filter(b=>!b.ticket_facts?.length||b.format==='table_row');
  if(topics.includes('ticket')){
    // Product headings and their amount are commonly separated by blank lines.
    // Preserve that association; never use a review's price or a package price.
    let heading='门票',product='';
    for(const part of content.split(/\n\s*\n/).map(s=>s.trim()).filter(Boolean)){
      const h=/^(#{1,6})\s*(.+)/.exec(part);
      if(h&&h[1].length<=3)product=h[2];
      else if(!price.test(part)&&(addon.test(part)||unrelatedProduct.test(part)))product=part;
      else if(h?.[1].length===6&&part.includes(place.name))product=part;
      if(/^#{1,6}\s/.test(part)||part.length<70&&!price.test(part)&&!/免票|免费/.test(part)&&/票|套餐|一日游|讲解/.test(part))heading=part.replace(/^#+\s*/,'');
      if(!price.test(part)&&!/免票/.test(part)||unrelatedProduct.test(heading+' '+part))continue;
      if(type==='travel_platform'&&(addon.test(product+' '+heading)||unrelatedProduct.test(product)))continue;
      if(/特惠|限时|毕业|早鸟/.test(product+' '+heading)&&dateApplicability(product+' '+heading,visitDate,options).status!=='applicable')continue;
      if(addon.test(heading))continue;
      const text=[heading,part].filter((s,i,a)=>a.indexOf(s)===i).join('\n');
      blocks.push({text,topics:['ticket'],format:'paragraph',date_check:dateApplicability(text,visitDate,options),ticket_facts:ticketFacts(text)});
    }
  }
  blocks=selectOfficialBlocks(blocks.filter(b=>!unrelatedProduct.test(b.text)&&!(type==='travel_platform'&&topics.length===1&&topics[0]==='ticket'&&addon.test(b.text))));
  if(topics.length===1&&topics[0]==='activities')blocks=blocks.filter(b=>b.date_check?.status==='applicable'&&/展览|展期|演出|活动时间|活动日期/.test(b.text));
  return blocks.map(b=>({...b,ticket_facts:b.ticket_facts?.map(f=>({...f,price_kind:type==='travel_platform'?/\d\s*(?:元)?\s*起/.test(b.text)?'from_price':'platform_display':'published'}))}));
}
const covers=(blocks,topics)=>topics.every(t=>t==='ticket'?blocks.some(b=>b.ticket_facts?.length||/免费(?:开放|参观)|(?:常设|基本)展[^。]{0,15}免费|免门票/.test(b.text)):t==='reservation'?blocks.some(b=>/实名(?:制)?预约|(?:提前|必须|需要|无需|不需|可)[^。\n]{0,20}预约|预约(?:入园|购票|记录)|预约[^。\n]{0,8}门票/.test(b.text)&&!/^优待人群预约须知/.test(b.text)):blocks.some(b=>b.topics.includes(t)&&b.text.length>15&&(t!=='activities'||b.date_check?.status==='applicable')));
const audienceGroups=[/儿童/,/青少年|学生/,/老年|老人|长者/,/残疾/,/生日/];
function missingAdvertisedTicket(articles) {
  const platform=articles.filter(a=>a.publisher_type==='travel_platform');
  const advertised=platform.map(a=>a.label+'\n'+a.evidence_blocks.map(b=>b.text).join('\n')).join('\n');
  const priced=platform.flatMap(a=>a.evidence_blocks).filter(b=>b.ticket_facts?.length||/免票|免费/.test(b.text));
  // An adult price does not fill a student/child product whose price is absent.
  // Discover gaps from returned source text, not a fixed expected venue catalog.
  return audienceGroups.some(group=>group.test(advertised)&&!priced.some(b=>group.test(b.text)));
}

// Generic fallback: no POI IDs, prices, or hand-maintained attraction URLs.
// Travel platform pages come first. Official columns and a general web search
// supplement missing evidence. Thin nonempty hits still trigger Fetch.
export async function researchAttractionWeb(place,topic,env,options={}) {
  const {webFetch=fetch,signal,report=()=>{},idPrefix='article',deadline=Date.now()+18000}=options;
  const topics=officialTopics(topic),date=options.visit_date||chinaDate(),articles=[],seen=new Set(),pages=[];
  const complete=()=>covers(articles.flatMap(a=>a.evidence_blocks),topics)&&(!topics.includes('ticket')||!missingAdvertisedTicket(articles)&&!articles.filter(a=>a.publisher_type==='travel_platform').some(a=>a.evidence_blocks.some(b=>b.ticket_facts?.length&&/儿童|青少年|学生|老人|老年|长者/.test(b.text)&&!/周岁|身高|本科|证件|学生证|\d\s*(?:岁|米)/.test(b.text))));
  const call=async(type,data)=>{
    if(Date.now()>=deadline)throw Error('WEB_BUDGET_EXHAUSTED');
    const started=Date.now();
    const response=await webFetch('https://api.deepseek.com/v1/tools/'+type,{method:'POST',redirect:'manual',signal:timed(signal,Math.min(6000,deadline-Date.now())),
      headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify(data)});
    if(!response.ok||response.status>=300)throw Error('WEB_UNAVAILABLE');
    const body=await response.json();options.onWebResearchEvent?.({phase:type,milliseconds:Date.now()-started,url:data.url||null,query:data.query||null});return body;
  };
  const words=topics.map(t=>({ticket:'门票 票价 优惠政策',reservation:'预约 参观须知',activities:date.slice(0,7).replace('-','年')+'月 在展 活动 展览 演出',opening:'开放时间'}[t]||t)).join(' ');
  const queries=[`${place.city||''} ${place.name} ${words}`,`${place.name} ${topics.includes('ticket')?'门票':words} site:piao.qunar.com OR site:you.ctrip.com OR site:meituan.com OR site:fliggy.com`];
  const search=async query=>{try{return (await call('search',{query:Array.from(query).slice(0,128).join(''),count:5,need_content:true})).results||[];}catch{signal?.throwIfAborted();return [];}};
  let reads=0,fetchLimit=2;
  const read=async(candidate,allowFetch=true)=>{
    if(seen.has(candidate.url)||Date.now()>=deadline)return;seen.add(candidate.url);
    let result=candidate,blocks=attractionBlocks(result,place,topics,date),fetched=false;
    const fullCatalogWithoutAdmission=topics.includes('ticket')&&String(candidate.content||'').length>600&&/[¥￥]\s*\d|\d\s*元/.test(candidate.content)&&!blocks.some(b=>b.ticket_facts?.length);
    if(allowFetch&&!fullCatalogWithoutAdmission&&!covers(blocks,topics)&&reads<fetchLimit){
      reads++;
      try{const body=await call('fetch',{url:candidate.url});if(typeof body.content!=='string')throw Error('WEB_NO_BODY');result={...candidate,...body,url:candidate.url,title:body.title||candidate.title};fetched=true;
        if(/<html|<body|<article/i.test(result.content||'')){const parsed=parseOfficialHtml(result.content,candidate.url,topics,date);result={...result,...parsed};}
        blocks=attractionBlocks(result,place,topics,date);
      }catch{signal?.throwIfAborted();}
    }
    pages.push(result);
    if(!blocks.length)return;
    const source=attractionSource(result.url,place);
    articles.push({id:`${idPrefix}-web-${articles.length+1}`,label:result.title||place.name,provider:source.provider,url:result.url,
      checked_at:new Date().toISOString(),published_at:result.date||null,entity_name:place.name,entity_bound:true,
      passage:place.name+'\n'+blocks.map(b=>b.text).join('\n\n'),evidence_blocks:blocks,
      publisher_type:source.type,publisher_verified:false,source_kind:'web_passage',retrieval_kind:fetched?'fetch':'read_content',verification_status:'unverified',
      read_checks:{visit_date:date,price_kind:source.type==='travel_platform'?'platform_display':'published',availability:'not_checked',source_class:source.type}});
  };
  const consume=async(results,primary)=>{
    const candidates=results.map(r=>({...r,url:canonical(r.url)})).filter(r=>r.url&&!userPage.test(r.url)&&!unrelatedProduct.test(r.title||'')&&!/baike\.|douyin\.|xiaohongshu\./.test(r.url)&&(!primary||attractionSource(r.url,place).type==='travel_platform'));
    const score=r=>{const type=attractionSource(r.url,place).type;return (type==='venue_website'?8:type==='travel_platform'?5:0)+(normalize(r.title).includes(normalize(place.name))?2:0)+(covers(attractionBlocks(r,place,topics,date),topics)?3:0);};
    candidates.sort((a,b)=>score(b)-score(a));
    for(let i=0;i<candidates.length&&articles.length<3&&Date.now()<deadline;i+=2){const enough=covers(articles.flatMap(a=>a.evidence_blocks),topics);await Promise.all(candidates.slice(i,i+2).map(c=>read(c,!enough)));}
  };
  report('正在读取旅游平台的景点与票务页面');
  await consume(await search(queries[1]),true);
  if(!complete()&&Date.now()<deadline){
    report('平台资料不足，正在补查场馆栏目与相关公告');
    const [official,general]=await Promise.all([Promise.resolve().then(()=>options.officialFallback?.()).catch(()=>{signal?.throwIfAborted();return null;}),search(queries[0])]);
    if(official?.articles?.length)articles.push(...official.articles);
    fetchLimit=3;
    if(!official?.articles?.length||!covers(articles.flatMap(a=>a.evidence_blocks),topics)){
      const website=canonical(place.website);if(website)general.push({url:website,title:place.name,content:''});
      await consume(general,false);
    }
  }
  if(!covers(articles.flatMap(a=>a.evidence_blocks),topics)&&reads<3){
    const links=pages.flatMap(p=>[...(p.links||[]),...[...String(p.content||'').matchAll(/(?<!!)\[([^\]]+)\]\(([^\s)]+)\)/g)].map(m=>({label:m[1],url:publicHttpsUrl(m[2],p.url)}))].filter(l=>{
      try{return l.url&&new URL(l.url).host===new URL(p.url).host;}catch{return false;}
    })).filter(l=>!seen.has(l.url)&&/门票|票价|票务|温馨提示|参观|游览攻略|预约|活动|展览/.test(l.label));
    await Promise.all(links.slice(0,3-reads).map(l=>read({...l,title:place.name+' · '+l.label,content:''})));
  }
  if(articles.length)report('已读 '+articles.length+' 篇地点原文');
  return articles.sort((a,b)=>Number(!!b.publisher_verified)-Number(!!a.publisher_verified)).slice(0,4);
}
