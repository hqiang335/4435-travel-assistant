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

// The turn classifier identifies the meaning of a time. Use only the clock
// or relative interval present in the sentence that the traveler adopted.
export function departureRequest(value,input) {
  if(!value||typeof value.quote!=='string'||!value.quote.trim())return null;
  const quote=value.quote.trim();
  const latestReply=input.memory.history?.findLast(m=>m.role==='assistant')?.content;
  if(!input.question.includes(quote)&&!(value.from_previous===true&&latestReply?.includes(quote)))return null;
  if(!Array.isArray(value.days)||!value.days.length||value.days.some(day=>!input.trip.days.some(d=>d.day===day)))return null;
  const days=[...new Set(value.days)];
  const clocks=clockOptions(quote);
  const target=clocks.length===1?clocks[0]:clocks.find(n=>n===value.minutes);
  if(target!==undefined)return {days,minutes:target,only:value.only===true};
  const shift=quote.match(/(提前|提早|早|推迟|推后|延后|晚)\s*(半|\d+(?:\.\d+)?|[零一二两三四五六七八九十]{1,3})\s*(?:个)?(小时|钟头|分钟|分)/u);
  if(shift){
    const amount=shift[2]==='半'?0.5:/^\d/u.test(shift[2])?Number(shift[2]):chineseNumber(shift[2]);
    const delta=amount*(['小时','钟头'].includes(shift[3])?60:1);
    if(Number.isInteger(delta)&&delta>0&&delta<1440)return {days,shift:['提前','提早','早'].includes(shift[1])?-delta:delta,only:value.only===true};
  }
  return null;
}

// Recover omitted classifier fields from a concrete day-departure request.
// Only called after the current turn has been classified as an authorized change.
export function resolveDeparture(value,input,day,clauses){
  const quoted=departureRequest(value,input);
  const {question,trip}=input;
  // A grounded clock does not make a combined request a clock-only edit.
  const additional=/午餐|午饭|晚餐|餐馆|停留|游玩时长|站序|换成|替换|(?:取消|新增|删掉|跳过|加上|增加|换掉)|再去|先去|(?:也|顺便|同时|另外)(?:把|帮|改|排|换|留)/u;
  if(quoted&&additional.test(question))quoted.only=false;
  if(quoted){
    const departureWords=/出发|出门|启程|起始时间|开始时间/u;
    const source=clauses.find(c=>value?.quote&&c.includes(value.quote));
    const venueTime=source&&/午餐|午饭|晚餐|预约|演出|(?:第[一二三四五六七八九十\d]+|这|下一)站/u.test(source)&&!departureWords.test(source);
    const keptClock=Number.isInteger(quoted.minutes)&&clauses.some(c=>containsClock(c,quoted.minutes)&&/保持|保留|照旧|不变|别动|不要动/u.test(c)&&!departureWords.test(c));
    const changedDeparture=Number.isInteger(quoted.minutes)&&clauses.some(c=>containsClock(c,quoted.minutes)&&departureWords.test(c));
    if(venueTime||keptClock&&!changedDeparture)return null;
    // Ground the day in the clause that changes departure, rather than an
    // unrelated stop edit or an explicitly preserved first-day clock.
    const adoptingClock=clauses.filter(c=>departureWords.test(c)&&
      !/不变|照旧|保持|别动|不要动/u.test(c)&&
      (quoted.minutes==null||containsClock(c,quoted.minutes)));
    if(adoptingClock.length===1){
      const days=[...adoptingClock[0].matchAll(/第\s*(\d+|[一二两三四五六七八九十]{1,3})\s*天/gu)].map(m=>chineseNumber(m[1]));
      if(days.length&&days.every(d=>trip.days.some(w=>w.day===d)))quoted.days=[...new Set(days)];
    }
  }
  const adopting=/(?:按|照|采纳|同意|就用|就照|就依).{0,14}(?:你|刚|上[轮次条一]|之前|前面|建议|刚才|先前)/u.test(question);
  if(quoted&&(!adopting||clockOptions(question).length))return quoted;
  const departure=/出发|出门|启程|起始时间|(?:当天|每天|行程)(?:的)?开始时间/u;
  const legOrVenue=/从[^，。]{1,24}(?:出发|启程)|(?:午饭|午餐|晚餐|演出|电影|预约|第二站|下一站)(?:的)?(?:开始|出发)时间/u;
  const mentions=clauses.filter(c=>departure.test(c)&&!legOrVenue.test(c)&&!/(?:不变|照旧|保持|别动|不要动)/u.test(c));
  if(!mentions.length&&!adopting)return quoted;
  const scope=(mentions.length?mentions:clauses.filter(c=>!/(?:照旧|不变|不动|保持原样)/u.test(c))).join('，');
  let days=[...scope.matchAll(/第\s*(\d+|[一二两三四五六七八九十]{1,3})\s*天/gu)].map(m=>chineseNumber(m[1]));
  const count=scope.match(/([两二三四五六七八九十\d]+)天(?:的出发时间)?都/u);
  if(/每天|每一天|各天|所有日期|每个行程日/u.test(scope)||count&&chineseNumber(count[1])===trip.days.length)days=trip.days.map(d=>d.day);
  else if(count&&!days.length)return null;
  else if(!days.length)days=[day];
  if(days.some(d=>!trip.days.some(w=>w.day===d)))return null;
  // A later step in the same message still belongs to the coordinator.
  const only=!additional.test(question);
  const options=(text,previous=false)=>{
    const clocks=clockOptions(text);
    if(clocks.length>1)return null;
    return departureRequest({days,quote:text,only,from_previous:previous},input);
  };
  const explicit=mentions.map(c=>options(c)).filter(Boolean);
  if(explicit.length===1)return explicit[0];
  if(explicit.length>1)return null;
  if(!adopting)return quoted;
  const prior=input.memory.history?.findLast(m=>m.role==='assistant')?.content||'';
  if(!mentions.length&&additional.test(prior))return quoted;
  const parts=prior.split(/[，,。；;！？!?\n]+/u).map(s=>s.trim());
  const sentences=parts.filter((s,i)=>!legOrVenue.test(s)&&(departure.test(s)||
    i>0&&departure.test(parts[i-1])&&/^(?:或者|也可以|要么|或是)/u.test(s)&&!additional.test(s)));
  const alternatives=[...new Set(sentences.flatMap(clockOptions))];
  if(alternatives.length>1&&!/前者|后者|第[一二两12]个|早的|晚的/u.test(question))return {clarify:true};
  if(quoted)return quoted;
  const suggested=sentences.map(s=>options(s,true)).filter(Boolean);
  return alternatives.length===1&&suggested.length?suggested[0]:null;
}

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
