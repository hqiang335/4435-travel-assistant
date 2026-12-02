import {dateApplicability,validDate} from './place-fact-validation.mjs';

const money=/(?:HK\$|HKD|港币|港幣|港元|人民币|人民幣|CNY|RMB|[¥￥])\s*(\d+(?:\.\d{1,2})?)(?:\s*(?:港元|港币|港幣|人民币|元))?|(\d+(?:\.\d{1,2})?)\s*(?:港元|港币|港幣|人民币|人民幣|元)/gi;
const clean=s=>String(s||'').normalize('NFKC').replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/^[#*\s]+/,'').replace(/\s+/g,' ').trim();
const safe=s=>clean(s).replace(/[<>\[\]*`]/g,'');
const tour=/酒店套餐|一日游|多日游|跟团|包车|成人团|学生团|团体|兑换码/;
const extraTypes=[/(?<![青少成])年票|年卡/,/导览|导游|讲解/,/观光车|接驳/,/特展|临展|展览门票/,/夜游|夜(?:间|场)?活动/,/联票|联游/,/酒店|住宿/];
const priceWord=/[¥￥]|HK\$|HKD|CNY|RMB|\d\s*(?:元|港元|港币|港幣)|免票|免费/i;
const ticketLabel=/票|成人|儿童|学生|长者|老人|老年|优待|普通入场|普通座|座席|自由席/;
const nuisance=/黄牛|代抢|代購|代购|有偿代约|倒卖|倒票|非正规收费/;
const hasExtra=(value,question)=>extraTypes.some(type=>type.test(value)&&!type.test(question));
const rank=a=>a.publisher_verified||a.publisher_type==='official'?4:a.publisher_type==='venue_website'?3:a.publisher_type==='travel_platform'?2:1;
export function ticketQuestionOnly(question,place={}) {
  let q=clean(question).replace(/[?？。！!]+$/,'').replace(/^(?:请问|请)?(?:帮我查一下|帮我查|查询|查一下|请查|查)?/,'').replace(/\s/g,'');
  q=q.replace(/(?:(?:20\d{2}[-年/.])?\d{1,2}[月/.\-]\d{1,2}(?:日|号)?|今天|明天|后天)(?:\s*[（(]?(?:星期|周)[一二三四五六日天][)）]?)?/g,'').replace(/^[的\s]+/,'');
  const city=String(place.city||'').replace(/市$/,''),name=String(place.name||'');
  const names=[name,city&&name.startsWith(city)?name.slice(city.length):''].filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const candidate of names)if(q.startsWith(candidate)){q=q.slice(candidate.length).replace(/^的/,'');break;}
  q=q.replace(/^(?:这里|这个景点|这个景区|这个地方)的?/,'').replace(/\s/g,'').replace(/^的/,'');
  if(/^(?:全部票种|所有票种|有哪些票种|门票免费吗|要门票吗|有入场费吗)$/.test(q))return true;
  // Keep totals, comparison requests and compound questions on the general writer.
  const subject='(?:(?:各园区|各园|各场次|的|一张|1张|普通|标准|成人|儿童|学生|老人|长者|家庭|亲子|单日|一日|两日|二日|[1-9]日|夜游|特展|临展|日场|夜场|入场|全价|联|平日|周末|优待))*';
  const request='(?:信息|情况|分别|多少(?:钱)?|有哪些|是多少(?:钱)?|一览|明细|价格|介绍|优惠政策|及优惠政策|票价)*';
  return new RegExp('^'+subject+'(?:门票价格|票价|门票|票|普通座)'+request+'$').test(q);

}
function rowParts(block) {
  const raw=String(block.text||'');
  if(block.format==='table_row'&&raw.includes('|')){
    const rows=raw.split('\n');if(/票种|门票种类|门票类型/.test(rows[0]))rows.shift();
    const cells=rows.join('\n').split('|').map(clean).filter(Boolean);
    // Price/audience, use conditions and entry conditions are distinct columns.
    return [{label:cells[0],value:cells[1]||'',conditions:cells[2]||'',entry_rules:cells[3]||''}];
  }
  if(block.format==='table_row'&&/门票类型：/.test(raw)){
    return [{label:raw.match(/门票类型：([^；]+)/)?.[1],value:raw.match(/价格[^：]*：([^；]+)/)?.[1]||'',conditions:raw.match(/备注：([\s\S]+)/)?.[1]||''}];
  }
  if(block.format==='table_row'&&/门票种类：/.test(raw)){
    return [{label:raw.match(/门票种类：([^；]+)/)?.[1],value:raw.match(/价格及购买人群：([\s\S]*?)(?:；使用规则：|$)/)?.[1]||'',conditions:raw.match(/使用规则：([\s\S]*?)(?:；入园规则：|$)/)?.[1]||'',entry_rules:raw.match(/入园规则：([\s\S]+)/)?.[1]||''}];
  }
  if(block.format==='image_row'){
    const at=raw.indexOf('：');return [{label:raw.slice(0,at),value:raw.slice(at+1),conditions:''}];
  }
  const parts=raw.split(/\n|(?<=[。；;])\s*/).map(clean).filter(Boolean),out=[];
  let heading='';
  for(const part of parts){
    if(!priceWord.test(part)){if(part.length<100)heading=part;continue;}
    const amounts=[...part.matchAll(money)];
    if(!amounts.length){
      if(/工作人员|旅行社|带团|退票|未确认|需要查/.test(part)||/预约|购票/.test(part)&&!/免费开放|免费参观|门票免票/.test(part))continue;
      const audience=part.match(/儿童|学生|老年人|老人|长者|残疾人|军人/)?.[0];
      if(audience&&/免票|免费/.test(part))out.push({label:audience+'免票',value:part,conditions:''});
      else if(/免费开放|免费参观|免门票|门票[：:]?\s*(?:免票|免费)/.test(part))out.push({label:'普通入场',value:part,conditions:''});
      continue;
    }
    if(amounts.length>1){
      if(/原价|现价|划线|折后|优惠后/.test(part))continue;
      // Split only clearly labeled clauses. Ambiguous multiple amounts are left
      // for the grounded writer, never assigned to the nearest guessed person.
      for(const clause of part.split(/[，,；;]/))if([...clause.matchAll(money)].length===1&&/票|成人|儿童|学生|长者|老人/.test(clause))out.push(...rowParts({text:clause,format:'paragraph'}));
      continue;
    }
    const colon=part.indexOf('：')>=0?part.indexOf('：'):part.indexOf(':');
    const label=colon>0?part.slice(0,colon):amounts[0]?.index>0?part.slice(0,amounts[0].index):heading;
    out.push({label:label||heading||block.product_name,value:colon>0?part.slice(colon+1):part,conditions:''});
  }
  return out;
}
function sourceAllowed(article) {
  if(!article.entity_bound||!article.id||!article.evidence_blocks?.length)return false;
  if(/\/(?:travels?|moments|youji|travelogues?|reviews?|comments?|asks?)\//i.test(article.url||'')||nuisance.test(article.label||''))return false;
  if(article.publisher_verified||['official','venue_website','travel_platform'].includes(article.publisher_type))return true;
  try{return new URL(article.url).hostname.endsWith('.gov.cn')&&/公示|价目|收费标准|票价|门票|参观指南/.test(article.label||'');}
  catch{return false;}
}
function activeDate(block,date) {
  if(block.selected_date&&(!validDate(block.selected_date)||date&&date!==block.selected_date))return false;
  return block.date_check?.status!=='outside'&&dateApplicability(block.text,date).status!=='outside';
}
function quoteCurrency(amount,block) {
  if(/港[元币幣]|HK\$|HKD/i.test(amount))return 'HKD';
  if(/人民币|人民幣|CNY|RMB/i.test(amount))return 'CNY';
  if(block.currency)return ['CNY','HKD'].includes(block.currency)?block.currency:null;
  if(/港[元币幣]|HK\$|HKD/i.test(block.text))return 'HKD';
  return 'CNY';
}
function priceUnit(text) {
  const specified=/(?:\/|每)\s*(年|张|人|套|组|份|场)/.exec(text)?.[1];
  if(specified)return specified;
  return null;
}
function audienceMatches(question,label) {
  const requested=/(成人|儿童|学生|长者|老人|家庭|亲子)(?:普通|标准|单日|一日|门)?票/.exec(question)?.[1];
  if(!requested)return true;
  const matches={成人:/成人|全价|标准票|普通入场/,儿童:/儿童/,学生:/学生/,长者:/长者|老人|老年/,老人:/长者|老人|老年/,家庭:/家庭/,亲子:/亲子/};
  if(requested==='成人'&&/儿童|学生|长者|老人|亲子|家庭|双人/.test(label))return false;
  return matches[requested].test(label);
}
function catalogEntry({block,row,place,article,question}) {
  const label=clean(row.label).replace(/^\d+[、.]\s*/,'').replace(/^门票价格[：:]\s*/,'');
  const text=clean(row.value), product=clean(block.product_name);
  const checked=block.extraction==='context_model';
  const item=[product,label,block.context_audience].filter(Boolean).join(' ');
  if(!label||label.length>150||(!checked&&!ticketLabel.test(item))||tour.test(item)||hasExtra(item,question)||!audienceMatches(question,item))return null;
  if(extraTypes.some(type=>type.test(question)&&!type.test(item)))return null;
  const span=/([一单两二三1-9])日/.exec(question.replace(/\d{1,2}月\d{1,2}日/g,''))?.[1];
  if(span){
    const numbers={'一':'[一单1]','单':'[一单1]','1':'[一单1]','两':'[两二2]','二':'[两二2]','2':'[两二2]','三':'[三3]','3':'[三3]'};
    if(!new RegExp((numbers[span]||span)+'日').test(item))return null;
  }
  // An amount included in an itinerary advertises a package, not a stand-alone admission offer.
  if(/(?:[【(（]|门票)[^】)）\n]{0,32}(?:已含|包含在|费用含)|(?:团费|套餐|行程)(?:中)?已含/.test(text))return null;
  if(nuisance.test(block.text)||/缴纳罚款|非法牟利/.test(block.text))return null;
  const amounts=[...text.matchAll(money)];
  const free=!amounts.length&&/免票|免费/.test(label+' '+text);
  if(!checked&&amounts.length!==1&&!free)return null;
  const amount=checked?block.context_amount:free?0:Number(amounts[0][1]||amounts[0][2]);
  if(!Number.isFinite(amount)||amount<0||amount>100000)return null;
  const unspecifiedFree=checked&&amount===0&&block.context_no_currency===true;
  const currency=unspecifiedFree?null:quoteCurrency(amounts[0]?.[0]||'',block);
  if(!currency&&!unspecifiedFree)return null;
  const fromPrice=checked?!!block.context_from_price:!!amounts[0]&&/^\s*(?:元)?\s*(?:\/(?:人|张|套|份|组))?\s*起/.test(text.slice(amounts[0].index+amounts[0][0].length));
  const unit=checked?block.context_unit:priceUnit(text);
  const rest=text.replace(money,'').replace(/^\s*(?:\/(?:年|张|人|套|组|份|场))?\s*起?\s*[；;：:]?\s*/,'').replace(/^免票|^免费不免票/,'');
  const conditions=block.extraction==='published_tariff_clause'?'':checked?clean(block.conditions):[...new Set([rest===label||text===label?'':rest,clean(row.conditions),clean(block.conditions)].filter(Boolean))].join('；');
  const subject=clean(block.product_entity)||article.entity_name;
  const qualified=product&&product!==label&&!label.includes(product)?(product.includes(label)?product:product+' · '+label):label;
  const readableProduct=unspecifiedFree&&!block.context_audience?'普通入场':block.context_product;
  const display=checked?[readableProduct,block.context_audience].filter((v,i,a)=>v&&(i===0||!a[0].includes(v))).join(' · '):qualified.replace(subject,'').replace(/^[-—·\s]+/,'')||label;
  const selected=block.selected_date||null;
  const priceKind=block.context_price_kind==='reported_reference'?'reported_reference':block.context_price_kind&&!selected?(fromPrice?'from_price':'source_reference'):selected?'date_display':fromPrice?'from_price':article.publisher_type==='travel_platform'?'platform_display':'published';
  const available=selected&&['available','sold_out','not_on_sale'].includes(block.sale_status)?block.sale_status:'not_checked';
  return {entity_name:subject,parent_entity_name:subject===place.name?null:place.name,label:display,
    product_name:product||label,amount,currency,unit,from_price:fromPrice,conditions,entry_rules:row.entry_rules||'',
    selected_date:selected,price_kind:priceKind,availability:available,source_id:article.id,source_type:article.publisher_type,
    provider:article.provider,source_url:article.url||null,checked_at:article.checked_at||null,...(block.context_attribution?{context_attribution:block.context_attribution}:{}),quote:block.context_quote||block.source_quote||block.text,extraction:block.extraction||null};
}
function sameOfferKey(entry) {
  const label=entry.label.replace(/-标准价|门票|\s/g,'');
  const key=[entry.entity_name,label,entry.currency,entry.unit,entry.selected_date,entry.amount,entry.from_price,entry.availability];
  // A restricted group, promotion, session or dated sales channel is a different offer.
  if(['source_reference','reported_reference'].includes(entry.price_kind))key.push(entry.price_kind,entry.conditions);
  if(entry.selected_date||entry.from_price)key.push(entry.provider||entry.source_id,entry.conditions);
  else if(/提前|仅限|仅供|场次|场票|仅适用|适用于|港澳|海外|指定日|周末|平日/.test(entry.conditions))key.push(entry.conditions);
  return JSON.stringify(key);
}
// An audience label can describe both admission and a separately sold experience.
function regularMarketplaceAdmission(block,place) {
  if(!block.marketplace_section)return true;
  const product=clean(block.product_name||'').replace(place.name,'').replace(/\s/g,'');
  if(!product)return /^(?:门票|普通门票|景区门票|入园门票)$/.test(block.marketplace_section);
  return /^(?:(?:单人|单日|一日|1日|全日|全天|日场|入园|入馆|入场|普通|标准|全价|成人|门票|票|·|[()（）]))+$/.test(product);
}
export function buildTicketCatalog(input) {
  const place=input.place||input.entity||{};
  const plainAdult=(input.single_adult_admission===true||input.admission_count>1)&&!input.check_inventory&&input.date_source!=='user'&&input.required_topics?.every(t=>t==='ticket')&&
    !(input.research_needs||[]).some(n=>n.entity&&n.entity!==place.name);
  const question=plainAdult?'成人票多少钱':input.question||'';
  if(!ticketQuestionOnly(question,place)&&input.evidence_validation!==true)return null;
  const unique=new Map(),audit=[];
  const articles=[...(input.articles||[])].sort((a,b)=>rank(b)-rank(a));
  for(const article of articles){
    const note=(decision,reason,extra={})=>audit.push({source_id:article.id,decision,reason,...extra});
    if(!article.evidence_blocks?.length){note('skip','no_blocks_to_catalog');continue;}
    if(!article.entity_bound||!article.id){note('drop','source_entity_unbound');continue;}
    if(/\/(?:travels?|moments|youji|travelogues?|reviews?|comments?|asks?)(?:\/|$)/i.test(article.url||'')||nuisance.test(article.label||'')){note('drop','source_not_eligible',{detail:'user_content_or_resale'});continue;}
    const eligibleSource=sourceAllowed(article);
    if(article.entity_name!==place.name&&article.parent_entity_name!==place.name){note('drop','different_entity');continue;}
    for(const [index,block] of article.evidence_blocks.entries()){
      const ref={block:index};
      if(plainAdult&&article.publisher_type==='travel_platform'&&!regularMarketplaceAdmission(block,place)){
        note('drop','different_admission_product',{...ref,product:block.product_name,section:block.marketplace_section});continue;
      }
      const contextual=['context_model','recurring_tariff'].includes(block.extraction);
      if(!eligibleSource&&!contextual){note('drop','source_not_eligible',ref);continue;}
      if(!activeDate(block,input.visit_date)){note('drop','date_mismatch',ref);continue;}
      // A different entity named by a block needs its own bound child article.
      if(block.entity_name&&block.entity_name!==article.entity_name){note('drop','different_block_entity',ref);continue;}
      const parts=block.extraction==='published_tariff_clause'?[{label:block.product_name,value:block.text.split('：').at(-1)}]:block.extraction==='context_model'?[{label:block.context_product,value:block.context_quote}]:rowParts(block);
      if(!parts.length){note('drop','no_price_row',ref);continue;}
      for(const row of parts){
        const entry=catalogEntry({block,row,place,article,question});
        if(!entry){note('drop','product_or_price_not_eligible',{...ref,label:clean(row.label)});continue;}
        const key=sameOfferKey(entry),previous=unique.get(key);
        if(previous){
          // Preserve a fuller condition text on duplicates from the same source.
          if(entry.source_id===previous.source_id&&(entry.extraction==='published_tariff_clause'||previous.extraction!=='published_tariff_clause'&&entry.conditions.length>previous.conditions.length))unique.set(key,entry);
          note('merge','equivalent_offer',{...ref,kept_source_id:previous.source_id,label:entry.label});continue;
        }
        unique.set(key,entry);
        note('keep',entry.price_kind,{...ref,label:entry.label,amount:entry.amount,currency:entry.currency,selected_date:entry.selected_date});
      }
    }
  }
  return {place:place.name,entries:[...unique.values()],plain_adult:plainAdult,visit_date:input.visit_date||null,audit};
}
function sourceBasis(kind) {
  return ({official:'官网公布',venue_website:'场馆网页公布',travel_platform:'旅游平台页面展示'})[kind]||'公开资料列出';
}
export function regularAdultEntry(row) {
  const limits=clean(row.label+' '+(row.conditions||'')).matchAll(/(\d+)\s*(?:人|张)\s*(?:以上成团|成团|起订|起购)/gu);
  const needsGroup=[...limits].some(match=>Number(match[1])>1);
  return /成人|全价|普通入场|标准票/.test(row.label)&&!/儿童|学生|老人|家庭|亲子|双人|午后|下午场|夜场/.test(row.label)&&!needsGroup;
}
export function renderTicketCatalog(catalog,input={}) {
  if(!catalog)return null;
  if(catalog.plain_adult&&!catalog.entries.some(regularAdultEntry)){
    const official=(input.articles||[]).filter(a=>a.entity_bound&&a.entity_name===catalog.place&&a.publisher_verified&&a.id);
    const priceList=official.find(a=>a.read_checks?.image_attempted)||official.find(a=>a.evidence_blocks?.some(b=>b.topics?.includes('ticket')));
    const platform=(input.articles||[]).find(a=>a.entity_bound&&a.entity_name===catalog.place&&a.publisher_type==='travel_platform'&&a.id);
    const source=priceList?.booking_channel?.id||priceList?.id||platform?.id;
    const next=source?'可点开'+(priceList?'官方票务说明':'平台票务页')+'核对。['+source+']':'';
    return '暂时没核实'+safe(catalog.place)+'普通成人日场票的单价。'+next;
  }
  if(!catalog.entries.length)return null;
  let visible=catalog.entries;
  const overview=(catalog.plain_adult||input.question&&ticketQuestionOnly(input.question,input.place||input.entity||{}))&&!/全部|所有|明细|一览|各票种|有哪些票种|优惠政策/.test(input.question);
  let regularAdultSelected=false;
  if(overview){
    const clauseSources=new Set(visible.filter(r=>r.extraction==='published_tariff_clause').map(r=>r.source_id));
    visible=visible.filter(r=>!clauseSources.has(r.source_id)||r.extraction==='published_tariff_clause'||!visible.some(c=>c.source_id===r.source_id&&c.extraction==='published_tariff_clause'&&c.amount===r.amount&&r.label.includes(c.label)));
    const main=visible.filter(regularAdultEntry);
    const children=new Set(main.map(r=>r.entity_name));
    const best=(list)=>[...list].sort((a,b)=>Number(!!b.selected_date)-Number(!!a.selected_date)||Number(b.extraction==='published_tariff_clause')-Number(a.extraction==='published_tariff_clause')||Number(b.source_url?.includes('.gov.cn/'))-Number(a.source_url?.includes('.gov.cn/'))||Number(b.source_type==='official')-Number(a.source_type==='official'))[0];
    if(children.size>1)visible=[...children].map(name=>best(main.filter(r=>r.entity_name===name)));
    else if(main.length){
      const primary=best(main);
      regularAdultSelected=true;
      const choice=visible.filter(r=>r.source_id===primary.source_id&&/儿童|学生|老人|长者|半价|优待/.test(r.label)&&!/团体|亲子|家庭/.test(r.label));
      visible=catalog.plain_adult?[primary]:[primary,...choice.filter((r,i)=>choice.findIndex(other=>other.label===r.label)===i).slice(0,2)];
    }
  }
  if(catalog.plain_adult&&regularAdultSelected&&input.admission_count>1&&visible.length===1){
    const row=visible[0],count=input.admission_count;
    if(Number.isSafeInteger(count)&&count<=100&&row.source_type==='official'&&!row.from_price&&
       row.entity_name===catalog.place&&row.price_kind==='published'&&!row.selected_date&&row.currency==='CNY'&&(!row.unit||['人','张','次'].includes(row.unit))&&row.amount>0){
      const amount=(Math.round(row.amount*100)*count)/100;
      return '**'+safe(row.entity_name)+'普通成人日场**，官网公示 '+row.amount+' 元/人。['+row.source_id+']\n\n按 '+count+' 张全价票预算，合计 **'+amount+' 元**。';
    }
  }
  const entries=[...visible].sort((a,b)=>Number(b.amount>0)-Number(a.amount>0)),kinds=new Set(entries.map(row=>row.source_type));
  const heading=kinds.size===1?sourceBasis(entries[0].source_type):'逐项列出价格来源';
  const lines=['**'+safe(catalog.place)+'票价**'+(kinds.size===1?'（'+heading+'）':''),''];
  for(const row of entries){
    const value=row.amount===0?'免费':String(row.amount)+(row.currency==='HKD'?'港元':'元')+(row.unit?'/'+row.unit:'')+(row.from_price?'起':'');
    const label=(row.entity_name&&row.entity_name!==catalog.place?safe(row.entity_name)+' · ':'')+safe(row.entity_name!==catalog.place?row.label.replaceAll(row.entity_name,'').replace(/^\s*·\s*/,''):row.label);
    let conditions=row.conditions||'';
    if(/指定日/.test(conditions)&&!/周[一二三四五六日天]|节假日|20\d{2}/.test(conditions))conditions+='；指定日范围未完整读清，请核对原价目图和购票日历';
    if(/优待人群/.test(conditions)&&/军人/.test(conditions)&&/教师|人才/.test(conditions))conditions='限页面列明的优待人群；须满足相应证件、预约及陪同条件，详见票种说明';
    const details=[];
    if(row.price_kind==='reported_reference')details.push('媒体转述文件的参考价');
    else if(row.price_kind==='source_reference')details.push('该网页列示的参考价');
    if(row.selected_date)details.push(row.selected_date+' 选日商品展示价');
    if(kinds.size>1&&!['source_reference','reported_reference'].includes(row.price_kind))details.push(sourceBasis(row.source_type));
    if(row.availability!=='not_checked')details.push(({available:'该商品显示可售',sold_out:'该商品显示售罄',not_on_sale:'该商品尚未开售'})[row.availability]);
    if(conditions)details.push(safe(conditions).replace(/[。；;]+$/,''));
    lines.push('- **'+label+'：'+value+'**'+(details.length?'；'+details.join('；'):'')+'。['+row.source_id+']');
  }
  const notes=[];
  const asksAvailability=/有票|有无余票|库存|能.{0,3}(?:订|买到)|可订|售罄/.test(input.question||'');
  if(input.date_source==='user'&&catalog.visit_date&&entries.every(row=>!row.selected_date))notes.push(catalog.visit_date+' 的选日售价尚未确认。');
  if(asksAvailability&&entries.every(e=>e.amount===0))notes.push('免费入场的预约、特展和付费讲解按对应项目另行核对。');
  else if(asksAvailability&&input.date_source!=='user'&&entries.some(e=>!e.selected_date))notes.push('以上未标选日的金额为公示或平台展示价，指定日售价和余票请以选日商品为准。');
  else if(asksAvailability&&entries.some(e=>e.availability==='not_checked'))notes.push('已取得选日商品展示价；部分商品的库存尚未核实。');
  const entryRules=entries.find(e=>e.entry_rules);if(entryRules)notes.push('优惠票与免票须满足对应的人群及证件要求；验票材料和例外详见票种说明。['+entryRules.source_id+']');
  if(entries.some(e=>e.extraction==='vision_transcription'))notes.push('部分票种来自官网价目图片；图片小字未完整识别的条款，请打开来源核对。');
  const platform=(input.articles||[]).find(a=>a.publisher_type==='travel_platform'&&a.entity_bound&&a.entity_name===catalog.place&&a.evidence_blocks?.some(b=>b.ticket_facts?.length));
  if((asksAvailability||overview)&&platform&&entries.some(e=>e.source_id===platform.id)&&entries.every(e=>!e.selected_date))notes.push('到'+safe(platform.provider)+'查看票种和日期。['+platform.id+']');
  const authority=(input.articles||[]).find(a=>a.booking_channel&&entries.some(e=>e.source_id===a.id));
  const channelInfo=(input.articles||[]).find(a=>a.ticket_channel_name&&entries.some(e=>e.source_id===a.id));
  if(channelInfo&&!authority)notes.push('可在'+safe(channelInfo.ticket_channel_name)+'搜索“'+safe(catalog.place)+'”选择日期。['+channelInfo.id+']');
  if(authority)notes.push('到'+safe(authority.booking_channel.provider)+'选择游玩日期。['+authority.booking_channel.id+']');
  if(notes.length)lines.push('',...notes);
  return lines.join('\n');
}

// When the two comparable rates are present in the same official price list,
// compute the difference from those rates before the writer can paraphrase it.
export function renderSessionComparison(input,evidence){
  const q=input.question||'';
  if(!/全天|全日|全价/.test(q)||!/差|便宜|省多少/.test(q)||!/下午|午后|夜场|晚场/.test(q)||/儿童|学生|家庭|团体|老人/.test(q))return null;
  const wanted=/夜场|晚场/.test(q)?/夜场|晚场/:/下午|午后/;
  const choices=(evidence.materials||[]).filter(m=>m.complete_block&&m.source_kind==='official_document'&&m.ticket_facts?.length===1&&m.ticket_facts[0].price_kind==='published'&&m.ticket_facts[0].currency==='CNY'&&Number.isFinite(m.ticket_facts[0].amount));
  const title=m=>String(m.value).split(/[:：]/)[0];
  const adult=choices.filter(m=>/单人全价票|成人全日票|全天成人票|全天单人票/.test(title(m))&&!/双人|亲子|家庭|夜场|下午|午后/.test(title(m)));
  for(const base of adult){
    const price=base.ticket_facts[0].amount;
    const same=choices.filter(m=>m.entity.name===base.entity.name&&m.source_ids[0]===base.source_ids[0]);
    if(same.some(m=>title(m)===title(base)&&m.ticket_facts[0].amount!==price))continue;
    const rows=same.filter(m=>wanted.test(title(m))&&!/亲子|儿童|学生|长者|老人|家庭|多人|双人/.test(title(m)));
    if(!rows.length)continue;
    const lines=new Set();
    for(const row of rows){
      const amount=row.ticket_facts[0].amount;
      const condition=String(row.value).split(/[；;]/).slice(1).find(t=>/日使用|日适用|周末|平日|工作日/.test(t))?.replace(/使用|适用/g,'').trim()||'';
      const time=String(row.value).match(/\d{1,2}[:：]\d{2}\s*(?:后|起)入园/)?.[0]||'';
      const difference=Math.round((price-amount)*100)/100;
      lines.add('- '+condition+title(row)+' '+amount+'元，'+(difference===0?'与全天同价':(difference>0?'比全天省':'比全天多')+Math.abs(difference)+'元')+(time?'，'+time:'')+'。['+row.source_ids[0]+']');
    }
    return [title(base)+'公布价 '+price+'元。['+base.source_ids[0]+']','',...lines,'',input.visit_date?input.visit_date+' 适用哪一档，以选日购票页为准。':'适用日期以购票日历为准。'].join('\n');
  }
  return null;
}
