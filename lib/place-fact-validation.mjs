// Deterministic applicability checks, not proof of source truth or inventory.
const digits='日一二三四五六';
export const chinaDate=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
export function validDate(value) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return false;
  const n=Date.parse(value);return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===value;
}
const date=(y,m,d)=>{const s=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;return validDate(s)?s:null;};
export function dateRanges(text,reference=chinaDate()) {
  if(!validDate(reference))return [];
  const raw=String(text||'').normalize('NFKC'),out=[],year=Number(reference.slice(0,4));
  // Year is inherited only within the same explicit range. Day/hour durations
  // and unanchored relative phrases do not become dates.
  const pattern=/(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})日?\s*(?:至|到|[-—–~～])\s*(?:次年|翌年)?\s*(?:(20\d{2})[年./-])?(\d{1,2})[月./-](\d{1,2})日?/g;
  for(const m of raw.matchAll(pattern)){
    const wraps=/次年|翌年/.test(m[0]) || Number(m[5])<Number(m[2]);
    const priorCycle=!m[1] && !m[4] && wraps && Number(reference.slice(5,7))<=Number(m[5]);
    const y=Number(m[1] || year-Number(priorCycle)),y2=Number(m[4] || y+Number(wraps));
    const start=date(y,m[2],m[3]),end=date(y2,m[5],m[6]);
    if(start&&end&&end>=start)out.push({start,end,explicit_year:!!m[1],quote:m[0]});
  }
  if(!out.length)for(const m of raw.matchAll(/(?:持续至|展期至|展至)\s*(20\d{2})[年./-](\d{1,2})[月./-](\d{1,2})日?/g)){
    const end=date(m[1],m[2],m[3]);
    if(end)out.push({start:reference,end,explicit_year:true,inferred_start:true,quote:m[0]});
  }
  return out;
}
export function dateApplicability(text,visitDate,{reference=chinaDate(),inherited=[]}={}) {
  if(!validDate(visitDate))return {status:'unknown',ranges:[]};
  const ranges=dateRanges(text,reference),all=[...inherited,...ranges];
  if(inherited.some(r=>visitDate<r.start||visitDate>r.end)||ranges.length&&ranges.every(r=>visitDate<r.start||visitDate>r.end))return {status:'outside',ranges:all};
  const seasonal=[...String(text).matchAll(/(?:每年)?(\d{1,2})月至(?:次年)?(\d{1,2})月/g)];
  if(seasonal.length){const m=Number(visitDate.slice(5,7));if(seasonal.every(x=>{const a=+x[1],b=+x[2];return !(a<=b?m>=a&&m<=b:m>=a||m<=b);}))return {status:'outside',ranges:all};}
  const weekday=digits[new Date(visitDate+'T12:00:00+08:00').getUTCDay()];
  // Specific dated "不停演" overrides the regular weekday stop. Do not infer
  // public holidays from weekday or a year's calendar in model memory.
  const m=Number(visitDate.slice(5,7)),d=Number(visitDate.slice(8)),short=new RegExp(`(?:${visitDate.slice(0,4)}[年./-])?0?${m}[月./-]0?${d}日?\\s*(?:正常(?:开放|演出)|不停演|不闭馆)`);
  if(short.test(text))return {status:'applicable',ranges:all,exception:true};
  if(!ranges.length){
    const scheduled=/(?:活动时间|举办时间|演出日期|时间|日期)[：:]\s*(20\d{2})年(\d{1,2})月(\d{1,2})日((?:[、,，]\s*\d{1,2}日)*)/.exec(text);
    if(scheduled){const days=[scheduled[3],...[...scheduled[4].matchAll(/\d{1,2}/g)].map(x=>x[0])],dates=days.map(d=>date(scheduled[1],scheduled[2],d)).filter(Boolean);
      if(dates.length)return {status:dates.includes(visitDate)?'applicable':'outside',ranges:all,dates};}
  }
  if(new RegExp(`(?:周|星期|礼拜)${weekday}(?:[^。；;\n]{0,16})(?:停演|闭馆|闭园|休演)|(?:停演|休演)[/／备注:：\\s]*(?:[^。；;\n]{0,16})(?:周|星期|礼拜)${weekday}`).test(text)){
    if(/节假日|特殊|除外|例外/.test(text))return {status:'unknown',ranges:all,reason:'calendar_exception_unresolved'};
    return {status:'outside',ranges:all,reason:'weekday_closed'};
  }
  return {status:all.length||seasonal.length?'applicable':'unknown',ranges:all};
}

export function ticketFacts(text) {
  const value=String(text||'');
  return [...value.matchAll(/[¥￥]\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*元/g)].map(m=>({amount:Number(m[1]||m[2]),currency:'CNY',quote:value,
    audience:[...value.matchAll(/成人|全价|青少年|学生|儿童|长者|老人|老年人|残疾人|陪侍|生日|团体|团队/g)].map(x=>x[0]),
    session:/下午场|下午票/.test(value)?'afternoon':/夜场|晚场/.test(value)?'evening':/全日(?:票|场)|全天/.test(value)?'full_day':'unspecified',
    price_kind:'published',availability:'not_checked'})).filter(f=>Number.isFinite(f.amount)&&f.amount>=0&&f.amount<100000);
}
