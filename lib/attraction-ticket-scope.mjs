import {dateApplicability,ticketFacts} from './place-fact-validation.mjs';

const normalize=s=>String(s||'').normalize('NFKC').replace(/\s/g,'');
const specialty=[
  /联票|多景点|[+＋]/, /夜游|夜场|夜间|夜活动|夜公园/, /特展|特别展|展览门票|VR/i,
  /年卡|(?<![青少成])年票/, /演出|演艺|剧场|马戏/, /讲解|导览|导游|研学|音频|耳麦|私享/,
  /小火车|游览车|观光车|自驾车|车辆票|索道|缆车|游船|船票|单程票|码头|船舫/, /快通|免排队|优先通行|快速通行|优速通/,
];
const neverAdmission=/酒店套餐|[一二三四五六七八九十\d]+日游|[一二三四五六七八九十\d]+天[一二三四五六七八九十\d]+晚|多日游|跟团|包车|接送机|停车场|停车券|纪念品|礼品|不含门票|不含入园|园内项目|园外项目|景点项目|推荐景点|寄存|影院票|沉浸式体验|自驾区车辆|纪念照|旅拍|电子导游|黄牛|代带入馆|代抢|有偿代约/;
const genericTitle=/^(?:景区门票|普通门票|门票|售票|票价|门票价格|购票须知|预订须知|景区|景点|活动票推荐|景点简介|门票预订|门票预定)$/;
const amount=/HK(?:D|\$)\s*\d|[¥￥]\s*\d|\d(?:\.\d+)?\s*元|免票|免费(?:参观|开放|入场|入馆|入园)|门票[：:\s]*(?:免费|免票)/;
const identitySuffix=/(?:历史文化街区|历史街区|旅游度假区|度假区|风景名胜区|景区|博物馆|博物院|乐园|剧场|动物园|公园)$/;
const simpleName=name=>normalize(name).replace(/旅游(?=度假区)/g,'').replace(/风景名胜区$/,'风景区');
const markdownTitle=s=>s.replace(/^#{1,6}\s+/,'').trim();
const addressTail=address=>normalize(address).match(/[\p{Script=Han}]{1,8}(?:路|街|巷|大道|道)\d+号/u)?.[0]||'';
export const ugcLink=/\/(?:moments|youji|travelogue|travels|review|reviews|comment|comments|asks)(?:\/|$)|getCommentsAndTravelTips/i;

export function ticketProductAllowed(label,question='',place) {
  const extraQuestion=/套餐|套票/.test(question)&&/门票套餐|门票[+＋]/.test(label)&&!/酒店|[一二三\d]+日游|包车|接送/.test(label);
  const projectQuestion=/园内项目|项目价格|项目收费/.test(question)&&/园内项目/.test(label);
  if(extraQuestion||projectQuestion)return true;
  if(neverAdmission.test(label)||/出票保障|赔付|手续费|退票费|已购|用户点评|游客点评|消费后评价|被骗|诈骗/.test(label))return false;
  const heading=label.match(/^\[([^\]]+)\]/)?.[1],parent=heading?.split(/[-—]/)[0],contents=heading?.slice((parent?.length||0)+1);
  // A product explicitly sold under one verified parent can include several
  // halls. Preserve its exact composition; '+' alone is not evidence that it
  // combines different attractions. Hotels/tours and unasked extras still fail.
  const parentBundle=!!(place&&contents&&/[+＋]/.test(contents)&&
    !/酒店|住宿|旅拍|摄影|导游|讲解|研学/.test(contents)&&ticketIdentity({title:parent,content:parent},place).matched);
  return specialty.every((pattern,i)=>!pattern.test(label)||pattern.test(question)||
    i===0&&(/套票|通票|联票/.test(question)||parentBundle&&!/联票|多景点/.test(label))||i===4&&parentBundle);
}

export function ticketIdentity(result,place) {
  const raw=String(result.content||''),name=normalize(place.name),city=normalize(place.city).replace(/市$/,'');
  const headings=[...raw.matchAll(/^#{1,3}[ \t]+([^\n]{1,120})$/gm)].map(m=>m[1]);
  const anchors=[result.title||'',...headings,raw.slice(0,180)];
  // Literal names in titles and primary headings are stronger than a footer mention.
  const qualifier=name.match(/[（(]([^()（）]+)[）)]$/)?.[1],base=name.replace(/[（(][^()（）]+[）)]$/,'');
  const variants=[name,...(place.aliases||[]).filter(Boolean).map(normalize)];
  if(qualifier)variants.push(base+qualifier);
  const cityRequired=city&&/^(?:动物园|博物馆|博物院|欢乐谷|海洋馆|美术馆|公园|植物园)$/.test(name);
  if((!cityRequired||normalize(raw.slice(0,1800)+' '+result.title).includes(city))&&anchors.some(s=>variants.some(v=>normalize(s).includes(v))))return {matched:true,name:place.name,reason:'literal_anchor'};
  const pageCity=!!city&&normalize(result.title+' '+raw.slice(0,9000)).includes(city);
  const withoutCity=city&&name.startsWith(city)?name.slice(city.length):'';
  if(pageCity&&withoutCity.length>=4&&anchors.some(s=>normalize(s).includes(withoutCity)))return {matched:true,name:place.name,reason:'city_prefix_anchor'};
  const comparable=simpleName(name);
  if(comparable!==name&&pageCity&&anchors.some(s=>simpleName(s).includes(comparable)))return {matched:true,name:comparable,reason:'normalized_name_city'};
  // Maps append generic scenic designations that ticket product titles omit.
  // Keep branch and sub-venue qualifiers; require the same city and a complete
  // title segment, rather than accepting a substring in a tour description.
  const scenicStem=name.replace(/(?:风景名胜区|风景区|文化旅游区|景区)$/,'');
  const segments=anchors.flatMap(s=>normalize(s).split(/[\[\]【】·:：\-—|｜]/));
  if(!qualifier&&scenicStem!==name&&scenicStem.length>=3&&pageCity&&segments.includes(scenicStem))
    return {matched:true,name:scenicStem,reason:'scenic_designation_city'};
  const stem=base.replace(identitySuffix,''),suffix=base.match(identitySuffix)?.[0];
  const plausible=qualifier?anchors.some(s=>normalize(s).includes(base)):stem.length>=2&&suffix&&anchors.some(s=>normalize(s).includes(stem)&&normalize(s).includes(suffix));
  if(!plausible)return {matched:false,reason:'entity_unbound'};
  // A deleted branch qualifier or a partly overlapping street name needs an independent address.
  const tail=addressTail(place.address);
  const addressMatches=tail&&Array.from({length:tail.length},(_,i)=>tail.slice(i)).some(t=>/^[\p{Script=Han}]{2,}(?:路|街|巷|大道|道)\d+号$/u.test(t)&&normalize(raw).includes(t));
  if(!addressMatches)return {matched:false,reason:place.address?'entity_address_mismatch':'entity_alias_needs_address'};
  if(qualifier&&anchors.some(s=>new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'[（(]?(?:东馆|西馆|南馆|北馆|新馆|老馆|本馆)').test(normalize(s))&&!normalize(s).includes(qualifier)))return {matched:false,reason:'branch_mismatch'};
  return {matched:true,name:base,reason:'alias_with_address'};
}

export function nonTicketSource(result,place,type) {
  const text=(result.title||'')+' '+String(result.content||'').slice(0,350);
  if(ugcLink.test(result.url)||/用户评价|游客游记|游客点评|旅行游记|Trip Moments/i.test(result.title||''))return 'user_generated';
  if(/\/(?:food|hotels?)\//i.test(result.url))return 'different_product';
  if(/黄牛|高价倒卖|代带入馆|代抢|有偿代约|可[“"]租[”"]|租.{0,4}老人|被骗|诈骗|警方破获/.test(text))return 'resale_or_news';
  if(type==='web_publisher'&&!/\.gov\.cn(?:\/|$)/i.test(result.url)&&!/(?:官方(?:网站|平台|票务|商城)|官网)/.test(result.title||''))return 'unattributed_publisher';
  return '';
}

export function selectedProductDate(text) {
  const dates=[...String(text).matchAll(/(?:游玩日期|出行日期|入园日期|入场日期|参观日期|演出日期|已选日期|使用日期)\s*[：:]?\s*(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})(?!\d)日?/g)];
  if(dates.length!==1)return null;
  const remainder=String(text).slice(dates[0].index+dates[0][0].length);
  if(/^\s*(?:至|到|[~～—–]|-\s*\d|[、,，]\s*(?:\d{1,2}日|20\d{2}[-./年]))/.test(remainder))return null;
  const [,y,m,d]=dates[0];return y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0');
}

// Standalone amounts on marketplace pages often belong to a sub-product header,
// with several supplier SKU listings below. Keep the category and eligibility
// of the group. A group's "from" price does not prove any one SKU is available.
export function marketplaceTicketBlocks(content,place,visitDate,{question='',reference,record=()=>{}}={}) {
  const parts=content.split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
  const blocks=[];
  let category='',product='',audience='',conditions='';
  for(let i=0;i<parts.length;i++){
    const part=parts[i],heading=/^(#{1,6})\s+([^\n]+)$/.exec(part);
    if(heading){
      const level=heading[1].length,label=heading[2];
      if(level<=3){category=label;product='';audience='';conditions='';}
      if(level===4){product=label;audience='';conditions='';}
      if(level===5)audience=label;
      continue;
    }
    // Numbered regulations are independent clauses, never a product heading for subsequent rows.
    if(/^\d+[、.．]/.test(part)){
      product='';audience='';conditions='';
      if(!amount.test(part))continue;
    }
    if(!amount.test(part)){
      if(part.length<180&&!part.includes('\n')&&!part.startsWith('-')&&/^(?:须|需|限|适用|入园|购票时|优待政策|首道|下午场|[\p{Script=Han}]{0,12}票须)|(?:身份证|提前\d+[天日]|两日连续|游玩日期[：:])/u.test(part)){conditions=/^优待政策/.test(part)?'':part;continue;}
      const next=parts[i+1]||'';
      if(part.length<80&&!part.includes('\n')&&!/^(?:\d+$|-)|预订须知|切换分类|购票须知|使用攻略|查看剩余|展开更多|收起|查看报价/.test(part)&&(/票$|门票|入园|演出|夜游|套餐|展览|票[（(]|门票[+＋]|联票|导览|小火车|活动票|纪念品|VR|特展|研学|导游/.test(part)||/^#####(?!#)\s/.test(next))){
        product=part;audience='';conditions='';
      }
      continue;
    }
    if(part.startsWith('-')||part.includes('价格说明')||/划线价格|好评率|销售价.*成交价/.test(part))continue;
    if(/补贴|返现|立减|抵扣|优惠券|红包/.test(part)||/^(?:共)?优惠\s*[¥￥]/.test(part)){record({reason:'discount_not_product_price',sample:part.slice(0,100)});continue;}
    if(part.startsWith('|')||part.includes('---|'))continue;
    const sku=[];
    for(let j=i+1;j<parts.length;j++){
      if(/^#{1,5}\s/.test(parts[j])||amount.test(parts[j])||/^(?:查看剩余|### )/.test(parts[j]))break;
      if(parts[j].startsWith('###### '))sku.push(markdownTitle(parts[j]));
      else if(j>i+1&&!parts[j].startsWith('-')&&!/预订须知|退票须知/.test(parts[j]))break;
    }
    const context=[category===place.name?'':category,product,audience].filter(Boolean);
    if(/^(?:无需取票|需要取票|自营|随时退|条件退|预订须知|已售|门票优惠)$/.test(product)){record({reason:'unscoped_amount',sample:part});continue;}
    const explicitPrice=/^(?:[¥￥]\s*\d+(?:\.\d+)?(?:元)?(?:起)?|\d+(?:\.\d+)?元(?:起)?)(?:\s*[/／][张人套])?$/.test(part);
    const namingProduct=product===audience?'':product;
    const label=[...new Set([namingProduct,category].filter(x=>x&&x!==place.name&&!genericTitle.test(x)&&x!=='门票套票'))].join(' · ');
    if(!ticketProductAllowed(context.join(' '),question)||sku.length&&sku.every(s=>!ticketProductAllowed(/^[12一二两]日票$/.test(product)&&s.includes(place.name)?s.replace(/(?:日|成人)联票/g,'日票'):s,question))){record({reason:'different_product',product:context.join(' '),sample:part.slice(0,110)});continue;}
    if(explicitPrice&&!audience&&!product){record({reason:'unscoped_amount',sample:part});continue;}
    if(/^(?:项目|纪念品|周边商品|加购项目|活动票推荐)$/.test(category)&&!specialty.some(p=>p.test(question)&&p.test(context.join(' '))))continue;
    const prebook=conditions.match(/提前\s*(\d+)\s*[天日]/);
    if(prebook&&reference&&reference<=visitDate&&(Date.parse(visitDate)-Date.parse(reference))/86400000<Number(prebook[1])){record({reason:'purchase_cutoff',product:label,sample:conditions});continue;}
    const entities=[...new Set(sku.flatMap(s=>{
      const m=s.replace(/^【[^】]+】/,'').match(/^([\p{Script=Han}]{2,22}?(?:动物世界|欢乐世界|动物园|世界|乐园|大马戏|海洋馆|剧场|博物馆|博物院|公园))(?=一日|[12]日|门票|标准|成人|普通|景区|秀|入场|儿童|优待|\s|[（(])/u);
      return m?[m[1]]:[];
    }))].sort((a,b)=>b.length-a.length);
    const child=entities.length&&entities.every(n=>entities[0].includes(n))?entities[0]:'';
    if(child&&place.name!==child&&!place.name.endsWith(child)&&!child.endsWith(place.name)&&!/(?:度假区|旅游区|度假村)$/.test(place.name)){record({reason:'other_venue_product',product:child,sample:part});continue;}
    if(/度假区|度假村/.test(place.name)&&explicitPrice&&!child&&!/联票|多园|套票/.test(label)&&!label.includes(place.name)){record({reason:'missing_product_entity',sample:part});continue;}
    const productName=[child&&child!==place.name?child:'',label].filter(Boolean).join(' · ');
    const text=[...new Set([audience,part].filter(Boolean))].join('\n');
    const sourceQuote=[category,product,audience,part,...sku].filter(Boolean).join(' · ');
    if(!/票|入馆|入园|入场|免费(?:开放|参观)|^成人|^儿童|优待/.test(context.join(' ')+text))continue;
    const saleDate=selectedProductDate([product,conditions,part].join(' '));
    if(saleDate&&saleDate!==visitDate){record({reason:'other_selected_date',product:productName,sample:part});continue;}
    const dates=dateApplicability([product,conditions,part].join(' '),visitDate,{reference});
    if(dates.status==='outside'){record({reason:'outside_date',product:productName,sample:part});continue;}
    const currency=/HK(?:D|\$)|港币|港元|港幣|港紙/i.test([conditions,part].join(' '))?'HKD':/人民币|人民幣|CNY|RMB|[¥￥]/.test(part)?'CNY':undefined;
    blocks.push({text,topics:['ticket'],format:'paragraph',product_name:productName||undefined,marketplace_section:category,source_quote:sourceQuote,conditions:conditions||undefined,currency,date_check:dates,ticket_facts:ticketFacts(text.replace(/HK(?:D|\$)\s*(?=\d)/gi,'¥')).map(f=>({...f,currency:currency||f.currency})),...(saleDate?{selected_date:saleDate}:{}),...(child?{product_entity:child}:{})});
  }
  return blocks;
}
