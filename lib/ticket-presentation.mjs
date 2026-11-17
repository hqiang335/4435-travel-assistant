import {dateApplicability} from './place-fact-validation.mjs';

const money=/[¥￥]\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元/g;
const clean=s=>String(s||'').normalize('NFKC').replace(/!\[[^\]]*\]\([^)]*\)/g,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/^[#*\s]+/,'').replace(/\s+/g,' ').trim();
const safe=s=>clean(s).replace(/[<>\[\]*`]/g,'');
const excluded=/酒店套餐|一日游|多日游|跟团|包车|成人团|学生团|团体|年票|年卡|兑换码|观光车|讲解|导览/;
export function ticketQuestionOnly(question,place={}) {
  let q=clean(question).replace(/[?？。！!]+$/,'').replace(/^(?:请问|帮我查一下|查一下|请)/,'').trim();
  const city=String(place.city||'').replace(/市$/,''),name=String(place.name||'');
  const names=[name,city&&name.startsWith(city)?name.slice(city.length):''].filter(Boolean).sort((a,b)=>b.length-a.length);
  for(const name of names)if(q.startsWith(name)){q=q.slice(name.length).replace(/^的/,'');break;}
  q=q.replace(/^(?:这里|这个景点|这个景区|这个地方)的?/,'');
  return /^(?:(?:门票|票价|门票价格)(?:信息|情况|多少(?:钱)?|有哪些|是多少(?:钱)?|一览|明细|价格|介绍|优惠政策|及优惠政策)?|(?:成人|儿童|学生|老人|长者)(?:门票|票)(?:多少(?:钱)?|价格|票价)?|有哪些票种|门票免费吗|要门票吗|有入场费吗)$/.test(q);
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
    if(!/[¥￥]|\d\s*元|免票|免费/.test(part)){if(part.length<100)heading=part;continue;}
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
    out.push({label:label||heading,value:colon>0?part.slice(colon+1):part,conditions:''});
  }
  return out;
}
export function buildTicketCatalog(input) {
  const place=input.place||input.entity||{},question=input.question||'',entries=[];
  if(!ticketQuestionOnly(question,place))return null;
  const explicitAudience=/(成人|儿童|学生|老人|长者)(?:门票|票)/.exec(question)?.[1];
  const rank=a=>a.publisher_verified?4:a.publisher_type==='venue_website'?3:a.publisher_type==='travel_platform'?2:1;
  const articles=(input.articles||[]).filter(a=>a.entity_bound===true&&a.entity_name===place.name&&a.evidence_blocks?.length).sort((a,b)=>rank(b)-rank(a));
  let bestRank=0;
  for(const article of articles){
    if(bestRank&&rank(article)<bestRank)continue;
    for(const block of article.evidence_blocks){
      if(block.date_check?.status==='outside'||dateApplicability(block.text,input.visit_date).status==='outside')continue;
      for(const row of rowParts(block)){
        const label=clean(row.label).replace(/^\d+[、.\s]*/,'').replace(/^门票价格[：: ]*/,''),text=clean(row.value);
        if(!label||label.length>90||excluded.test(label)||!/票|成人|儿童|学生|长者|老人|老年|优惠人群|优待人群|普通入场/.test(label))continue;
        if(explicitAudience&&!new RegExp(explicitAudience==='成人'?'成人|全价':explicitAudience==='老人'?'老人|老年|长者':explicitAudience).test(label))continue;
        const amounts=[...text.matchAll(money)];if(amounts.length>1)continue;
        const free=!amounts.length&&/免票|免费/.test(label+' '+text);if(!amounts.length&&!free)continue;
        const amount=free?0:Number(amounts[0][1]||amounts[0][2]);if(!Number.isFinite(amount)||amount<0||amount>100000)continue;
        const fromPrice=!!amounts[0]&&/^\s*(?:元)?\s*起/.test(text.slice(amounts[0].index+amounts[0][0].length));
        let conditions=[text.replace(money,'').replace(/^[\s；;：:元/人张起]+/,'').replace(/^免票|^免费不免票|^免费/,''),row.conditions].filter(Boolean).join('；');
        conditions=clean(conditions).replace(/^[；;、，,/\s]+/,'').replace(/\s*\/\s*/g,'；');
        if(label===text)conditions='';
        entries.push({label:label.replace(place.name||'\0','').replace(/^[-—\s]+/,''),amount,currency:'CNY',unit:/\/年/.test(text)?'年':/\/张/.test(text)?'张':/\/人/.test(text)?'人':null,
          from_price:fromPrice,conditions,entry_rules:row.entry_rules||'',source_id:article.id,source_type:article.publisher_type,provider:article.provider,
          price_kind:article.publisher_type==='travel_platform'?'platform_display':'published',availability:'not_checked',quote:block.text,extraction:block.extraction||null});
        bestRank=rank(article);
      }
    }
  }
  const unique=new Map();
  for(const entry of entries){
    const key=entry.label.replace(/-标准价|门票|\s/g,'')+'|'+entry.amount;
    const previous=unique.get(key);if(!previous||previous.from_price&&!entry.from_price||previous.conditions.length<entry.conditions.length)unique.set(key,entry);
  }
  return {place:place.name,entries:[...unique.values()],visit_date:input.visit_date||null};
}
export function renderTicketCatalog(catalog,input={}) {
  if(!catalog?.entries.length)return null; // The existing evidence writer handles an actual gap.
  const entries=catalog.entries,kind=entries[0].source_type;
  const basis=kind==='official'?'官网公布':kind==='venue_website'?'场馆网页公布':kind==='travel_platform'?'旅游平台页面展示':'参考网页列出';
  const lines=[`**${safe(catalog.place)}票价**（${basis}，已找到以下票种）：`,''];
  for(const row of entries){
    const value=row.amount===0?'免费':`${row.amount}元${row.unit?'/'+row.unit:''}${row.from_price?'起':''}`;
    let conditions=row.conditions;
    if(/指定日/.test(conditions)&&!/周[一二三四五六日天]|节假日|20\d{2}/.test(conditions))conditions+='；指定日范围未完整读清，请核对原价目图和购票日历';
    // A long eligibility roster is not a general free-entry promise. Link the
    // complete roster instead of copying every credential into the overview.
    if(/优待人群/.test(row.label)&&/军人/.test(conditions)&&/教师|人才/.test(conditions))conditions='限页面列明的优待人群；须满足相应证件、预约及陪同条件，部分人群另有季节限制，详见票种说明';
    lines.push(`- **${safe(row.label)}：${value}**${conditions?'；'+safe(conditions).replace(/[。；;]+$/,''):''}。[${row.source_id}]`);
  }
  const notes=[entries.every(e=>e.amount===0)?'免费不等于免预约；特展、讲解等项目请单独核对价格与预约要求。':'以上是公布或页面展示价；指定日期售价、可售票种及余票需在购票页选择日期后确认。'];
  const entryRules=entries.find(e=>e.entry_rules);if(entryRules)notes.push(`优惠票与免票须满足对应的人群及证件要求；验票材料和例外详见票种说明。[${entryRules.source_id}]`);
  if(entries.some(e=>e.extraction==='vision_transcription'))notes.push('部分票种来自官网价目图片；图片小字未完整识别的条款，请打开来源核对。');
  const platform=(input.articles||[]).find(a=>a.publisher_type==='travel_platform'&&a.entity_bound&&a.entity_name===catalog.place&&a.evidence_blocks?.some(b=>b.ticket_facts?.length));
  if(platform)notes.push(`可打开${safe(platform.provider)}的对应票务页面选择日期查看。[${platform.id}]`);
  lines.push('','### 注意事项','',...notes.map(note=>'- '+note));
  return lines.join('\n');
}
