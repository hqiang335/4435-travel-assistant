import {validDate} from './place-fact-validation.mjs';

// Resolve one requested visit date. Ambiguous ranges need their own product comparisons.
export function ticketQueryDate(question, tripDays, asOf) {
  const dates=new Set();
  let invalid=false;
  const text=String(question).normalize('NFKC');
  const tokens=/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)|(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})(?:日|号)?(?!\d)|今天|明天|后天|昨天|前天/g;
  const stripped=text.replace(tokens,(match,isoYear,isoMonth,isoDay,year,month,day)=>{
    let date;
    if(!isoMonth&&!month){
      const offset={前天:-2,昨天:-1,今天:0,明天:1,后天:2}[match];
      date=new Date(Date.parse(asOf+'T12:00:00Z')+offset*86400000).toISOString().slice(0,10);
    }else{
      const suffix=[isoMonth||month,isoDay||day].map(n=>n.padStart(2,'0')).join('-');
      const tripDate=tripDays.find(d=>d.date.endsWith('-'+suffix))?.date;
      date=(isoYear||year||tripDate?.slice(0,4)||asOf.slice(0,4))+'-'+suffix;
    }
    if(validDate(date))dates.add(date);else invalid=true;
    return '';
  });
  return {date:dates.size===1?[...dates][0]:null,stripped,ambiguous:invalid||dates.size>1};
}

// A room search needs two boundaries. Only derive a departure from an explicit number of nights.
export function hotelStayPeriod(question,days,asOf) {
  const mentions=String(question).match(/(?:20\d{2}年)?\d{1,2}月\d{1,2}[号日]?|20\d{2}-\d\d-\d\d|今天|明天|后天/g)||[];
  if(!mentions.length||mentions.length>2)return null;
  const dates=mentions.map(token=>ticketQueryDate(token,days,asOf).date),start=dates[0];
  const nights=String(question).match(/(?:住|订)?([一两二三四五六七八九]|\d{1,2})晚/)?.[1];
  const count=nights?(Number(nights)||'一二三四五六七八九'.indexOf(nights.replace('两','二'))+1):0;
  if(dates.some(date=>!date))return null;
  // In “12月3日入住、4日退房” the departure inherits the expressed month.
  const remainder=String(question).split(mentions[0]).slice(1).join(mentions[0]);
  const dayOnly=dates.length===1&&remainder.match(/(?:^|[^月\d])(\d{1,2})[日号]\s*(?:退房|离店)/);
  let departure=null;
  if(dayOnly){
    const month=new Date(start+'T12:00:00Z');
    if(Number(dayOnly[1])<month.getUTCDate())month.setUTCMonth(month.getUTCMonth()+1,1);
    departure=month.toISOString().slice(0,7)+'-'+dayOnly[1].padStart(2,'0');
    if(!validDate(departure))return null;
  }
  const end=dates[1]||departure||(start&&count?new Date(Date.parse(start+'T12:00:00Z')+count*86400000).toISOString().slice(0,10):null);
  return start&&end&&start>=asOf&&end>start?{check_in_date:start,check_out_date:end}:null;
}
