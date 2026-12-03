import {createHash} from 'node:crypto';
import {publicHttpsUrl} from './official-sources.mjs';
import {ticketIdentity,ticketProductAllowed} from './attraction-ticket-scope.mjs';
import {validDate} from './place-fact-validation.mjs';

const firstScreen='mtop.fliggy.traveldetail.ultron.detail.firstscreen.get',skuApi='mtop.fliggy.traveldetail.vacation.sku.get',origin='https://h5api.m.fliggy.com',appKey='12574478';
export function fliggyItemId(value){
  const safe=publicHttpsUrl(value);if(!safe)return null;
  const u=new URL(safe);
  return u.hostname==='traveldetail.fliggy.com'&&u.pathname==='/item.htm'&&/^\d+$/.test(u.searchParams.get('id')||'')?u.searchParams.get('id'):null;
}
function includesDate(ranges,date){
  return Array.isArray(ranges)&&ranges.some(range=>{
    const [from,to=from]=String(range).split('~');
    return validDate(from)&&validDate(to)&&from<=date&&date<=to;
  });
}
// Same public first-screen data used by the unlogged-in product page. No user
// cookies or credentials are accepted. The short anonymous session stays in
// memory, is sent only to its fixed origin and is never returned or logged.
export async function readFliggyProductPage(url,place,date,{webFetch=fetch,signal,question='',onEvent=()=>{}}={}){
  const id=fliggyItemId(url);if(!id||!validDate(date))return null;
  let cookie='',token='';
  async function call(api,payload){
  const data=JSON.stringify(payload);
  for(let attempt=0;attempt<2;attempt++){
    signal?.throwIfAborted();
    const t=String(Date.now()),sign=createHash('md5').update(token+'&'+t+'&'+appKey+'&'+data).digest('hex');
    const params=new URLSearchParams({jsv:'2.7.2',appKey,t,sign,api,v:'1.0',type:'originaljson',dataType:'json',data});
    const response=await webFetch(origin+'/h5/'+api+'/1.0/?'+params,{redirect:'manual',signal,headers:{Accept:'application/json',Referer:'https://traveldetail.fliggy.com/',...(cookie?{Cookie:cookie}:{})}});
    if(response.status===429||response.status>=500){
      if(attempt===0){await new Promise(r=>setTimeout(r,600));continue;}
      throw Error('FLIGGY_PRODUCT_HTTP_'+response.status);
    }
    if(!response.ok||response.status>=300)throw Error('FLIGGY_PRODUCT_HTTP_'+response.status);
    const text=await response.text();if(text.length>2000000)throw Error('FLIGGY_PRODUCT_BODY_LIMIT');
    let body;try{body=JSON.parse(text);}catch{throw Error('FLIGGY_PRODUCT_NOT_JSON');}
    const codes=(body.ret||[]).map(s=>String(s).split('::')[0]);
    if(attempt===0&&codes.includes('FAIL_SYS_TOKEN_EMPTY')){
      const setCookies=response.headers.getSetCookie?.()||response.headers.getAll?.('Set-Cookie')||
        (response.headers.get('set-cookie')||'').split(/,(?=\s*_m_h5_tk(?:_enc)?=)/);
      const parts=setCookies.map(s=>s.trim().split(';')[0]).filter(s=>/^_m_h5_tk(?:_enc)?=/.test(s));
      token=parts.find(s=>s.startsWith('_m_h5_tk='))?.slice('_m_h5_tk='.length).split('_')[0]||'';cookie=parts.join('; ');
      if(token){onEvent({phase:'product_session',status:'anonymous_session_started'});continue;}
    }
    if(!codes.includes('SUCCESS')){
      const code=codes[0]||'UNAVAILABLE';
      if(attempt===0&&/RATE|LIMIT|FLOW|TRAFFIC/i.test(code)){await new Promise(r=>setTimeout(r,600));continue;}
      throw Error('FLIGGY_PRODUCT_'+code.replace(/[^A-Z_]/g,''));
    }
    onEvent({phase:'product_response',api,status:'read',body_chars:text.length,truncated:false});
    return body;
  }
  return null;
  }
  const scope={url,place,date,question};let screen;
  const emptyDocument=status=>{
    const item=screen?.data?.item,title=screen?.data?.title?.data?.itemTitle||item?.title;
    if(String(item?.itemId)!==id||!title||!ticketIdentity({title,content:title},place).matched||!ticketProductAllowed(title,question,place))return null;
    onEvent({phase:'product_calendar',url,status,selected_date:date});
    return {url,title,content:'# '+title,fliggy_evidence:[],product_reading:status};
  };
  try{
    screen=await call(firstScreen,{clientType:'h5',dVersion:'2.8',exParams:JSON.stringify({pc:'1',clientType:'h5',removeUltron:'1',noDataCut:'1'}),fliggyDetailVersion:'3.0',h5Version:'2.0.14',itemId:id,lngLat:'',source:2});
    const document=fliggyProductDocument(screen,scope);
    if(document){onEvent({phase:'product_calendar',url,status:'read',selected_date:date,rows:document.fliggy_evidence.length,path:'first_screen'});return document;}
    const range=screen?.data?.sku?.data?.dateRange;
    if(validDate(range?.startDate)&&validDate(range?.endDate)&&(date<range.startDate||date>range.endDate))return emptyDocument('no_requested_date');
  }catch(error){
    // A failed component or lazy SKU load is not a failed product. Login,
    // verification, HTTP and transport errors are not retried through another API.
    if(error.message!=='FLIGGY_PRODUCT_UNKNOWN_FAIL_CODE')throw error;
  }
  const basic=await call(skuApi,{itemId:id,skuBizType:'BASIC'}),core=basic?.data?.skuBase?.core;
  if(!core?.skuPropMap)return emptyDocument('no_sku_dimensions');
  const skuIds=[...new Set(Object.values(core.skuPropMap).flatMap(v=>(v.dateRange||[]).filter(r=>includesDate(r.dateRanges,date)).map(r=>r.skuId).filter(v=>/^\d+$/.test(String(v)))))];
  if(!skuIds.length)return emptyDocument('no_requested_date');
  // The page's client supports a comma-separated SKU list. Read only the
  // selected day's variants, preserving each returned SKU's own date ranges.
  const priced=await call(skuApi,{itemId:id,skuBizType:'SKU',skuBizId:skuIds.join(',')});
  const priceCore=priced?.data?.skuBase?.core;if(!priceCore)return null;
  let title=screen?.data?.title?.data?.itemTitle||screen?.data?.item?.title;
  if(!title){const meta=await call('mtop.trip.traveldetail.detail.preloading',{itemIds:id});title=meta?.data?.[id]?.title;}
  if(!title)return null;
  const props=(core.props||[]).map(p=>({skuPropList:(p.values||[]).map(v=>({pvId:p.pid+':'+v.vid,value:v.name}))}));
  const skuMap={};
  for(const [key,value] of Object.entries(core.skuPropMap)){
    skuMap[key]=(value.dateRange||[]).flatMap(row=>{
      if(!includesDate(row.dateRanges,date))return [];
      const prices=priceCore.sku2info?.[row.skuId]?.skuDateInfo||{};
      return Object.values(prices).filter(p=>includesDate(p.dateRanges,date));
    });
  }
  const document=fliggyProductDocument({data:{item:{itemId:id},title:{data:{itemTitle:title}},sku:{data:{props,skuMap}}}},scope);
  onEvent({phase:'product_calendar',url,status:document?'read':'no_bound_product',selected_date:date,rows:document?.fliggy_evidence.length||0,path:'sku_calendar'});
  return document;
}
export function fliggyProductDocument(body,{url,place,date,question=''}){
  if(!validDate(date))return null;
  const data=body?.data,id=fliggyItemId(url),title=data?.title?.data?.itemTitle||data?.item?.title;
  if(!id||String(data?.item?.itemId)!==id||typeof title!=='string'||!ticketIdentity({title,content:title},place).matched||!ticketProductAllowed(title,question,place))return null;
  const sku=data.sku?.data,labels=new Map((sku?.props||[]).flatMap(p=>(p.skuPropList||[]).map(v=>[v.pvId,v.value]))),rows=[];
  const heading=title.match(/^\[([^\]]+)\]/)?.[1],kind=heading?.split(/[-—]/).slice(1).join('—');
  for(const [key,variants] of Object.entries(sku?.skuMap||{})){
    const dimensions=key.split(';').map(k=>labels.get(k));
    if(!dimensions.length||dimensions.some(v=>typeof v!=='string'||!v.trim()))continue;
    const label=(kind||title)+' · '+dimensions.join(' · ');
    if(!ticketProductAllowed(title+' '+label,question,place))continue;
    for(const variant of Array.isArray(variants)?variants:[]){
      if(!includesDate(variant.dateRanges,date)||!Number.isSafeInteger(variant.finalPrice)||variant.finalPrice<0)continue;
      const amount=variant.finalPrice/100,sale_status=variant.hasQuantity===true&&Number.isInteger(variant.quantity)&&variant.quantity>0?'available':variant.hasQuantity===false&&variant.quantity===0?'sold_out':'not_checked';
      const terms=[...(variant.packageDesc||[]),...(variant.packageTips||[])].filter(v=>typeof v==='string');
      if(variant.firstLinePrice?.priceMoney!==undefined&&variant.firstLinePrice.priceMoney!==variant.finalPrice)terms.push('另有优惠展示，需核对优惠资格；此处为商品基础售价。');
      const text=label+'\n¥'+amount+'元';
      rows.push({text,product_name:label,source_product_name:title,selected_date:date,currency:'CNY',sale_status,conditions:terms.join('；')||undefined,topics:['ticket'],format:'paragraph',date_check:{status:'applicable',dates:[date]},
        ticket_facts:[{amount,currency:'CNY',quote:text,price_kind:'date_display',availability:sale_status}],extraction:'public_product_calendar'});
    }
  }
  const unique=[...new Map(rows.map(r=>[r.product_name+'|'+r.ticket_facts[0].amount,r])).values()];
  if(!unique.length)return null;
  return {url,title,content:'# '+title+'\n\n'+unique.map(r=>r.text).join('\n\n'),fliggy_evidence:unique,product_reading:'public_calendar'};
}
