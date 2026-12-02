// The FlyAI POI URL is a shell. Its same-POI ticket document is the readable
// iframe observed on that public page, not a new search or a guessed POI ID.
import {publicHttpsUrl} from './official-sources.mjs';
import {ticketIdentity} from './attraction-ticket-scope.mjs';

export function isFliggyTravelUrl(value) {
  try{
    const u=new URL(value),host=u.hostname;
    return /(?:^|\.)(?:fliggy|feizhu|alitrip)\.com$/.test(host)||
      ['market.m.taobao.com','outfliggys.m.taobao.com','h5.m.taobao.com'].includes(host)&&/^\/app\/trip\//.test(u.pathname);
  }catch{return false;}
}
export function fliggyTicketUrl(value) {
  const safe=publicHttpsUrl(value);if(!safe)return null;
  const u=new URL(safe),id=u.searchParams.get('poiId');
  if(!['market.m.taobao.com','outfliggys.m.taobao.com','h5.m.taobao.com'].includes(u.host)||!/^\d+$/.test(id||''))return null;
  if(!/^\/app\/trip\/(?:h5-poi-(?:pc|h5)\/pages\/home\/index\.html|rx-trip-ticket(?:-(?:pc|h5))?\/pages\/detail)\/?$/.test(u.pathname))return null;
  return 'https://market.m.taobao.com/app/trip/rx-trip-ticket-pc/pages/detail?poiId='+id;
}

export async function resolveFliggyPageLead(value,{webFetch=fetch,signal,onEvent=()=>{}}={}) {
  let url=publicHttpsUrl(value);const chain=[];
  for(let hop=0;url&&hop<3;hop++){
    const ticket=fliggyTicketUrl(url);if(ticket)return {url:ticket,lead_url:value,redirect_chain:chain};
    if(new URL(url).hostname!=='router.feizhu.com')break;
    const response=await webFetch(url,{redirect:'manual',signal,headers:{Accept:'text/html'}});
    const location=response.headers.get('location');await response.body?.cancel();
    if(response.status<300||response.status>=400||!location)break;
    const next=publicHttpsUrl(location,url);
    if(!next||!isFliggyTravelUrl(next))break;
    chain.push({from:url,to:next});onEvent({phase:'expert_link_redirect',url,next_url:next,status:'followed'});url=next;
  }
  return {url:url||value,lead_url:value,redirect_chain:chain};
}

const sections=new Set(['门票','门票套餐','园内项目','景区联票','讲解服务含门票','讲解服务不含门票','景酒套餐','一日游','跟团游','玩乐套餐','包车','人气酒店','推荐酒店','旅拍跟拍','周边推荐']);
const ordinary=new Set(['门票']);
const ticketSection=s=>/^(?:[1-7一二三四五六七]日门票|(?:特惠|优惠|午后|下午|夜场|日场|全日|全天)票)$/.test(s);
function wanted(section,question){
  return ordinary.has(section)||ticketSection(section)||section==='门票套餐'&&/套餐|套票|联票/.test(question)||
    section==='景区联票'&&/联票|套票/.test(question)||
    section==='园内项目'&&/园内项目|项目价格|导览|观光车/.test(question);
}
export function fliggyTicketDocument(document,place,{question=''}={}) {
  const raw=String(document.content||''),parts=raw.split(/\n+/).map(s=>s.trim()).filter(Boolean);
  if(!ticketIdentity(document,place).matched)return {...document,products:[]};
  // Navigation repeats the category names. Only rows with a product followed
  // by its own displayed amount are emitted, never the cross-sell minimum.
  let category='',segment=[],prices=[];const products=[];
  function finishProduct(){
    const product=segment.find(s=>!/^订$|^展开$|^查看更多$|^拼小团$|^常规团$|^私家团$|^门票优惠$|^优惠[¥￥]/.test(s));
    const conditions=segment.filter(s=>/^(?:适用|限|包含|不含|可订|提前)|^\d+(?:周岁|岁|米)/.test(s)&&s!==product);
    // A struck list price can precede the live offer. The final adjacent
    // displayed amount belongs to this same product, before its booking button.
    const price=prices.at(-1);
    if(price&&product&&product.length<=140&&wanted(category,question))products.push({category,product,...price,conditions});
    segment=[];prices=[];
  }
  for(let i=0;i<parts.length;i++){
    const part=parts[i];
    if(sections.has(part)||ticketSection(part)){finishProduct();category=part;continue;}
    if(part==='订'){finishProduct();continue;}
    const price=part.match(/^[¥￥]\s*(\d+(?:\.\d+)?)?\s*(起)?$/);
    if(!price){segment.push(part);continue;}
    let amount=price[1],from=!!price[2];
    if(!amount&&/^\d+(?:\.\d+)?$/.test(parts[i+1]||''))amount=parts[++i];
    if(amount&&/^\.\d{1,2}$/.test(parts[i+1]||''))amount+=parts[++i];
    if(parts[i+1]==='起'){from=true;i++;}
    if(amount)prices.push({amount,from});
  }
  finishProduct();
  if(!products.length)return {...document,content:raw,products:[],product_reading:'unparsed'};
  // Keep the venue identity, opening line and notices; omit unrelated hotels,
  // tours and nearby attractions rather than passing their prices downstream.
  const before=raw.split(/\n\s*预订\s*\n/)[0],opening=parts.find(s=>/^今日(?:开放|营业)|^营业时间|^开放时间/.test(s));
  const current=opening?.split(/[丨|]/).slice(0,2).join(' ');
  const content=[current?'# '+place.name+'\n\n开放时间（页面当前显示，未选择出行日期）：'+current+'\n\n'+before:before,...products.map(p=>'### '+p.category+'\n\n#### '+p.product+'\n\n'+
    (p.conditions.length?p.conditions.join('\n')+'\n\n':'')+'¥'+p.amount+(p.from?'起':''))].join('\n\n');
  return {...document,title:place.name+' · 飞猪票务',content,products,product_reading:'structured'};
}
