// Convert an evidenced clock reading after its meaning has been determined.
// A time appearing in an address, check-in rule or meal does not select a preference.
function chineseNumber(value){
  if(/^\d+$/.test(value))return Number(value);
  const digit=n=>'零一二三四五六七八九'.indexOf(n==='两'?'二':n);
  if(value.includes('十')){const [a,b]=value.split('十');return (a?digit(a):1)*10+(b?digit(b):0);}
  return digit(value);
}
function clockOptions(text){
  const options=new Set();
  const clocks=String(text).matchAll(/(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*(?:[:：](\d{2})|[点时](?:\s*(半|一刻|三刻|\d{1,2}|[零一二三四五六七八九十]{1,3})\s*分?)?)/gu);
  for(const [,period,h,m,spoken] of clocks){
    let hour=chineseNumber(h);
    const part=m?Number(m):spoken?({半:30,一刻:15,三刻:45}[spoken]??chineseNumber(spoken)):0;
    if(['下午','晚上','中午'].includes(period)&&hour<12)hour+=12;
    if(hour>=0&&hour<24&&part>=0&&part<60)options.add(hour*60+part);
  }
  return [...options];
}
export const containsClock=(text,minutes)=>clockOptions(text).includes(minutes);

// Interpret only unstructured entries that actually contain clock readings.
// Local row references keep the model from guessing long storage identifiers.
export async function readStartPreferences(items,days,question,run){
  const candidates=items.filter(i=>i.active!==false&&i.key==='preference').map(item=>({item,times:clockOptions(item.text)})).filter(c=>c.times.length);
  if(!candidates.length)return [];
  const rows=candidates.map(({item,times},i)=>({ref:i+1,text:item.text,scope:item.scope,clock_options:times}));
  const result=await run.model('planning_start_preferences',{question,days,rows});
  if(!Array.isArray(result.rows))throw Error('出发时段暂未核实，请重试统筹');
  const hints=[];
  for(const [i,{item,times}] of candidates.entries()){
    const row=result.rows.find(r=>Number(r?.ref)===i+1);
    if(!Array.isArray(row?.starts))throw Error('有一条手动填写的时段要求未核实，请重试统筹');
    for(const start of row.starts){
      if(!days.includes(start.day)||!times.includes(start.minutes))throw Error('出发要求的日期或钟点未核实，请重试统筹');
      hints.push({id:item.id,day:start.day,minutes:start.minutes});
    }
  }
  return hints;
}

export function preferredStarts(trip,days,items,hints=[]){
  const changes=[];
  for(const day of days){
    const window=trip.days[day-1];
    const relevant=[];
    for(const item of items){
      if(item.active===false||item.scope?.day&&item.scope.day!==day)continue;
      const hint=hints.find(h=>h.id===item.id&&(h.day==null||day===h.day));
      const minutes=item.key==='day_start'?item.value:hint?.minutes;
      if(!Number.isInteger(minutes)||minutes<0||minutes>=1440||!containsClock(item.text,minutes))continue;
      const priority=({global:0,city:1,trip:2,party:3,day:4})[item.scope?.type];
      if(priority!==undefined)relevant.push({minutes,priority,updated:item.updated_at||0});
    }
    const match=relevant.sort((a,b)=>b.priority-a.priority||b.updated-a.updated)[0];
    if(match&&match.minutes>window.start)changes.push({day,start:match.minutes});
  }
  return changes;
}
