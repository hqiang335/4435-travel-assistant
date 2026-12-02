import {validDate,ticketFacts} from './place-fact-validation.mjs';
import {ticketIdentity,ticketProductAllowed,ugcLink} from './attraction-ticket-scope.mjs';
import {isFliggyTravelUrl} from './fliggy-ticket-page.mjs';

const platformDomains=[['ctrip.com','携程'],['trip.com','Trip.com'],['klook.cn','客路'],['klook.com','客路'],['qunar.com','去哪儿'],['meituan.com','美团'],['dianping.com','大众点评'],['fliggy.com','飞猪'],['ly.com','同程旅行'],['lvmama.com','驴妈妈']];
export function attractionSource(url,place) {
  const host=new URL(url).hostname.replace(/^www\./,'');
  const platform=isFliggyTravelUrl(url)?['fliggy.com','飞猪']:platformDomains.find(([domain])=>host===domain||host.endsWith('.'+domain));
  let venue=false;try{venue=host===new URL(place.website).hostname.replace(/^www\./,'');}catch{}
  return {type:venue?'venue_website':platform?'travel_platform':'web_publisher',provider:platform?.[1]||host};
}

const header=/^(?:#{1,6}\s*)?((?:旺季|淡季|平季|平常季|高峰季|常规季|每年)\s*[:：]?\s*)(\d{1,2})月(\d{1,2})日\s*(?:至|到|[-—–~～])\s*(?:次年)?(\d{1,2})月(\d{1,2})日\s*$/;
const admissionLine=/^(普通门票|入园门票|入场门票|首道门票|大门票|门票|成人票|全价票|儿童票|学生票|优惠票|联票)\s*[:：]\s*([¥￥]?\s*\d+(?:\.\d{1,2})?\s*元\s*[/／]\s*(?:张|人))\s*[。.]?$/;
const fareTable=/票务服务|票务信息|门票信息|门票价格|票价表|票价公示|收费标准|门票票价/;
const citedNotice=/(?:发改|物价|发改委|发展和改革委员会)[^\n。]{0,50}(?:[〔\[（(【]\s*20\d\d\s*[〕\]）)】]\s*\d+\s*号)|(?:发改|物价)[^\n。]{0,25}20\d{2}[^\n。]{0,8}\d+号/;
const operatorStatement=/宣布|公告|公布|发布|执行|调整/;
const skipPath=/\/(?:daytrip|tour-package)\//i;

function namedTariffTable(doc,place){
  const text=doc.content||'';
  return ticketIdentity(doc,place).matched&&fareTable.test(text)&&/(?:^|\n)[ \t]*(?:门票|普通门票|成人票|全价票|大门票|入园门票)[ \t]*(?:[:：]|\r?\n)/m.test(text);
}

// A purchase-detail page with one excluded offer has a different scope from a navigation page.
export function wrongTicketProductPage(doc,place,question){
  if(/(?:private-transfer|private-tour|group-tour|one-day-tour|\d+-day-[^/]*(?:tour|vip))/i.test(doc.url)&&!/包车|接送|跟团|一日游|两日游|三日游|多日游/.test(question||''))return true;
  if(ticketProductAllowed(doc.title||'',question,place))return false;
  if(skipPath.test(doc.url))return true;
  return !namedTariffTable(doc,place)&&/(?:套票|套餐|含.{0,10}(?:耳麦|讲解)|一日游|快速通|导游服务|接送机|摄影服务|门票预[订定]|成人票[-（(]|\d+分钟.{0,8}讲解)/.test(doc.title||'');
}

const tariffSection=new RegExp('^(?:'+fareTable.source+')[:：]?$');
const restrictedSection=/邻近景点|周边景点|附近景点|已废止|已停用|停止执行|作废|旧价表|历史价[格目]|仅(?:限|供|适用)|只(?:限|适用)|专享|专属/;
const secondarySection=/^(?:游船|索道|交通|购物|餐饮|停车|酒店|演出|讲解|特展|临展|年卡|园内项目|注意事项|须知)(?:信息|服务|收费|价格|票务)?[:：]?$/;
const priceLabel=/^(?:普通门票|入园门票|入场门票|首道门票|大门票|门票|成人票|全价票|儿童票|学生票|优惠票|联票)$/;
function effectiveSeason(parts,day){
  const [, ,sm,sd,em,ed]=parts;
  if(![[sm,sd],[em,ed]].every(([m,d])=>validDate('2000-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'))))return false;
  const start=Number(sm)*100+Number(sd),end=Number(em)*100+Number(ed);
  return start<=end?day>=start&&day<=end:day>=start||day<=end;
}

// Keep season and product together, even when a reader flattens table cells onto adjacent lines.
export function recurringTicketTable(doc,place,question,date){
  const raw=String(doc.content||'').slice(0,120000);
  const rows=[],masked=new Set();
  if(!namedTariffTable(doc,place)||ugcLink.test(doc.url)||!validDate(date))return {rows,residual:raw,matched:false};
  const lines=raw.split(/\r?\n/);
  const fields=lines.map((value,i)=>({i,text:value.trim().replace(/^#{1,6}\s+/,'')})).filter(v=>v.text);
  const day=Number(date.slice(5).replace('-',''));
  let inside=false,restricted=false,season=null;
  for(let i=0;i<fields.length;i++){
    const field=fields[i],line=field.text;
    if(tariffSection.test(line)){
      inside=true;season=null;
      restricted=restrictedSection.test(doc.title||'')||restrictedSection.test(fields[i-1]?.text||'');
      continue;
    }
    if(!inside)continue;
    if(secondarySection.test(line)){inside=false;season=null;continue;}
    if(restrictedSection.test(line)){restricted=true;season=null;continue;}
    const heading=header.exec(line);
    if(heading){season={text:line,applies:effectiveSeason(heading,day)};continue;}
    if(!season)continue;
    const next=fields[i+1];
    const pair=priceLabel.test(line)&&next?admissionLine.exec(line+'：'+next.text):null;
    const price=pair||admissionLine.exec(line);
    if(!price){season=null;continue;}
    masked.add(field.i);
    if(pair){masked.add(next.i);i++;}
    if(restricted||!season.applies||!ticketProductAllowed(price[1],question))continue;
    const normalized=price[1]+'：'+price[2];
    const quote=pair?line+'\n'+next.text:line;
    rows.push({format:'paragraph',topics:['ticket'],text:normalized,product_name:price[1],conditions:season.text,
      context_quote:season.text+'\n'+quote,context_price_kind:'source_reference',extraction:'recurring_tariff',
      date_check:{status:'applicable',reason:'recurring_tariff_window',ranges:[]},ticket_facts:ticketFacts(normalized).map(f=>({...f,price_kind:'source_reference'}))});
  }
  return {rows,matched:masked.size>0,residual:lines.map((line,i)=>masked.has(i)?'':line).join('\n')};
}
export function recurringTariffRows(doc,place,question,date){
  return recurringTicketTable(doc,place,question,date).rows;
}

// Select ambiguous passages for one bounded model call. Never use the hostname/title as proof of ownership.
export function contextReviewReason(doc,place,question,type){
  if(!doc.content||ugcLink.test(doc.url)||wrongTicketProductPage(doc,place,question))return '';
  const title=doc.title||'',raw=doc.content.slice(0,120000);
  if(/验证码|安全验证|Access Denied/i.test(raw.slice(0,400))||/黄牛|代抢|代带入馆|倒卖|租.{0,3}老人/.test(title))return '';
  const identity=ticketIdentity(doc,place);
  if(!identity.matched){
    if(identity.reason!=='branch_mismatch'&&matchingListingContact(doc,place,type))return 'translated_listing';
    return '';
  }
  if(!/\d\s*元|[¥￥]\s*\d|HK\$\s*\d|免费开放|免费入场/.test(raw))return '';
  if(type==='web_publisher'&&citedNotice.test(raw))return 'attributed_price_notice';
  if(type==='web_publisher'&&operatorStatement.test(raw)&&/票价区间|票价等级|价格区间/.test(raw))return 'reported_price_range';
  if(namedTariffTable(doc,place)&&!ticketProductAllowed(title,question))return 'mixed_navigation';
  return '';
}

// Supplement multilingual aliases only on a listing's own facts, using two independent POI fields.
export function listingFacts(doc){
  return String(doc.content||'').slice(0,1200).split(/\n#{1,4}\s*(?:评论|点评|游客评价|reviews?\b|รีวิวจาก)/iu)[0];
}
export function matchingListingContact(doc,place,type){
  const name=String(place.name||'').replace(/[（(][^()（）]+[）)]$/,'');
  const intro=listingFacts(doc);
  if(type!=='travel_platform'||!name||!intro.includes(name)||ugcLink.test(doc.url))return false;
  const house=/(\d+)号/.exec(place.address||'')?.[1];
  const phone=String(place.phone||'').split(/[;,，；]/)[0].replace(/\D/g,'').replace(/^0/,'');
  if(!house||phone.length<9||!new RegExp('(?:^|\\D)'+house+'(?:\\s+[\\p{L}]{2,}|号)','u').test(intro))return false;
  return [...intro.matchAll(/(?:\+?\d[\d ()-]{7,}\d)/g)].some(m=>m[0].replace(/\D/g,'').endsWith(phone));
}
