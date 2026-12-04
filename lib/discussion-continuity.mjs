import {canonicalPlaceName} from './place-name-resolution.mjs';
import {containmentEvidence} from '../public/demo/place-containment.js';

const clockPattern=/^(\d{1,2}):(\d{2})\s*[–—~至-]\s*(\d{1,2}):(\d{2})$/u;
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const generic=/^(?:市区|从|到达|安检|取票|领|休息|自由|在|前往|返回|返程|离园|回市区|地铁|接驳|补水|弹性|上午|下午|晚上|傍晚|开园|散步|园内|园区|主题|酒店|备选|咖啡|晚餐|午餐)/u;
const optional=/二选一|如有场次|如果开放|备用|待定|可选/u;
const baseName=name=>canonicalPlaceName(name).split('(')[0];
const clean=value=>value.replace(/\[poi-[a-z0-9]+\]/ig,'').replace(/[*_`]/g,'').trim();

export function discussionRows(answer) {
  const rows=[];
  for(const line of answer.split('\n')){
    if(!line.trimStart().startsWith('|'))continue;
    const [,time,title,description='']=line.split('|');
    const m=clean(time||'').replace(/^(?:大约|约)\s*/u,'').match(clockPattern);
    if(!m||!title)continue;
    const start=Number(m[1])*60+Number(m[2]),end=Number(m[3])*60+Number(m[4]);
    if(Number(m[2])>59||Number(m[4])>59||start<0||end>1440||end-start<15||end-start>720)continue;
    const label=clean(title);
    const meal=/^(?:午餐|午饭)/u.test(label)?'lunch':/^(?:晚餐|晚饭)/u.test(label)?'dinner':null;
    if(meal){rows.push({start,end,meal});continue;}
    const alternatives=label.match(/^([^，。；]{2,24}?)\s*(?:或|／|\/|还是)\s*([^，。；]{2,24}?)\s*二选一/u);
    if(alternatives){
      const options=alternatives.slice(1).map(v=>v.split(/[（(：:]/u)[0].trim());
      if(options.every(v=>v.length>=2&&!generic.test(v)))rows.push({start,end,options});
      continue;
    }
    if(optional.test(label)||optional.test(description)&&/或|二选/u.test(label))continue;
    const bold=title.match(/\*\*([^*]+)\*\*/u)?.[1];
    const first=bold&&!/^放缓节奏/u.test(bold)?bold:label;
    const name=clean(first.replace(/^放缓节奏[:：]\s*/u,'').split(/[（(：:+＋、/，。；]/u)[0]).trim();
    if(name.length>=2&&name.length<=36&&!generic.test(name)&&!/[或]|(?:活动|放松|拍照|安排|时间|大厅|项目|热门|一带)$/.test(name))rows.push({start,end,name});
  }
  return rows.slice(0,14);
}

export function referencedDiscussionDays(text, days, {includeUnavailable=false}={}) {
  const tokens='一二三四五六七八九十';
  const refs=[...text.matchAll(/(?:\bday\s*(\d{1,2})\b|第\s*(\d{1,2}|十[一二三四]?|[一二三四五六七八九])\s*[天日]|(最后一|首)天)/giu)].map(m=>{
    const number=m[1]||m[2];
    if(m[3])return m[3]==='最后一'?days.at(-1)?.day:days[0]?.day;
    if(/^\d/u.test(number))return Number(number);
    return number.length===2?11+tokens.indexOf(number[1]):1+tokens.indexOf(number);
  });
  for(const match of text.matchAll(/(?<![\d/-])(?:(\d{4})[-/])?(\d{1,2})(?:[/-]|月)(\d{1,2})(?:日)?(?![\d:/-])/gu)){
    const [,year,month,date]=match;
    const hits=days.filter(d=>{const [y,m,n]=d.date.split('-').map(Number);return (!year||Number(year)===y)&&Number(month)===m&&Number(date)===n;});
    if(hits.length===1)refs.push(hits[0].day);
  }
  return [...new Set(refs.filter(d=>Number.isInteger(d)&&(includeUnavailable||days.some(row=>row.day===d))))].sort((a,b)=>a-b);
}

export function discussionSections(answer, days) {
  const sections=new Map();
  let day;
  for(const line of answer.split('\n')){
    const heading=line.match(/^\s*(?:#{1,6}\s+|\*\*)([^|]+)$/u)?.[1]||line.match(/^\s*((?:day\s*\d|第.{1,3}[天日]).*)$/iu)?.[1];
    if(heading){
      const refs=referencedDiscussionDays(heading,days);
      if(refs.length){
        day=refs.length===1?refs[0]:undefined;
        if(day&&!sections.has(day))sections.set(day,[]);
      }
    }
    if(day)sections.get(day).push(line);
  }
  return [...sections].map(([day,lines])=>({day,text:lines.join('\n')})).filter(s=>discussionRows(s.text).length);
}

// Match a request to materialize existing schedules. Leave substantive edits to
// the amendment flow, where they require their own identity and intent checks.
export function discussionPreviewDays(question, days, fallback) {
  if(!isDraftPreviewRequest(question))return null;
  const refs=referencedDiscussionDays(question,days,{includeUnavailable:true});
  const all=/整段旅行|全程|(?:这|全部|所有)几?天/u.test(question);
  if(!refs.length&&!all)return null;
  const rest=question.replace(/(?:\bday\s*\d{1,2}\b|第\s*(?:\d{1,2}|十[一二三四]?|[一二三四五六七八九])\s*[天日]|最后一天|首天|最后天|(?:\d{4}[-/])?\d{1,2}(?:[/-]|月)\d{1,2}日?)/giu,'');
  if(!/^(?:(?:帮我|请|把|按|照|之前|刚才|上面|已经讨论的|整段旅行|全程|这几天|所有天|全部天|所有|全部|的|行程|草案|方案|和|与|及|也|都|先|一起|再|生成|一份|正式|可保存的|预览|[\s、，,。！!])+)$/.test(rest))return null;
  return all?days.map(d=>d.day):refs.length?refs:[fallback];
}

export function requestsDiscussionDraft(question){
  return /(?:规划|安排|排(?:一|半)?[日天]|排个).{0,25}(?:草案|游玩行程)|(?:一日|一天|全天|半日).{0,18}(?:行程草案|讨论草案)/u.test(question)&&
    !/生成预览|调整预览|正式预览|刚才|上次|留作备选|改成/u.test(question);
}

export function discussionAnchor(answer,question=''){
  return answer.split('\n').slice(0,5).map(line=>line.match(/^(?:#+\s*)?[ *]*([\p{Script=Han}]{3,22}?)(?:一日游|全天游玩|半日游)(?:玩)?(?:\s*行程)?(?:草案|方案)/u)?.[1]).find(Boolean)||
    question.match(/(?:在|第一次去|想去|准备去)([\p{Script=Han}]{3,22}?)(?=的游玩行程|玩一天|的行程草案|[，。；,]|$)/u)?.[1];
}

export function draftPin(place) {
  if(!place?.provider_id||!place.name||!Number.isFinite(place.location?.longitude)||!Number.isFinite(place.location?.latitude))return null;
  const {provider_id,name}=place;
  const {longitude,latitude}=place.location;
  const fields=Object.fromEntries([['city',80],['address',300],['category',240]]
    .filter(([key])=>typeof place[key]==='string').map(([key,length])=>[key,place[key].slice(0,length)]));
  return {provider_id,name:name.slice(0,120),location:{longitude,latitude},...fields};
}

export async function locateDiscussionRows(answer,plan,{lookup,readPlace,signal,places}) {
  const rows=discussionRows(answer);
  const resolved=new Map(places.filter(p=>draftPin(p)).map(p=>[p.provider_id,p]));
  const only=plan.visits.length===1&&plan.visits[0];
  const venue=only&&readPlace?await readPlace(only.place_id).catch(()=>null):null;
  const anchor=venue&&/园内|馆内|景区内|园区|乐园|欢乐谷|馆区/u.test(answer)?venue:null;
  signal.throwIfAborted();
  if(draftPin(anchor))resolved.set(anchor.provider_id,anchor);
  const inAnchor=p=>!anchor||p.provider_id===anchor.provider_id||containmentEvidence(p,anchor);
  const sameName=(name,p)=>{
    const city=baseName(p.city).replace(/市$/u,'');
    const local=value=>{
      const normalized=baseName(value);
      return city&&normalized.startsWith(city)?normalized.slice(city.length).replace(/^市/u,''):normalized;
    };
    return local(p.name)===local(name)||!!anchor&&local(p.name)===local(anchor.name)+local(name);
  };
  const checked=new Map();
  for(const name of [...new Set(rows.flatMap(r=>r.options||[r.name]).filter(Boolean))].slice(0,12)){
    const row={name};
    if(checked.has(row.name))continue;
    const known=[...resolved.values()].filter(p=>sameName(row.name,p)&&(!anchor||inAnchor(p)||plan.visits.some(v=>v.place_id===p.provider_id)));
    if(known.length===1){checked.set(row.name,known[0]);continue;}
    const trusted=plan.visits.filter(v=>sameName(row.name,{name:v.name,city:venue?.city}));
    if(trusted.length===1){
      const row=trusted[0];
      const place=readPlace?await readPlace(row.place_id).catch(()=>null):null;
      signal.throwIfAborted();
      if(draftPin(place))resolved.set(place.provider_id,place);
      checked.set(name,place||{provider_id:row.place_id,name:row.name});
      continue;
    }
    let matches=[];
    try{
      const result=await lookup(row.name,anchor);
      matches=[...new Map([result?.place,...(result?.candidates||[])].filter(p=>draftPin(p)&&p.city_match!==false&&sameName(row.name,p)&&inAnchor(p)).map(p=>[p.provider_id,p])).values()];
    }catch{signal.throwIfAborted();}
    signal.throwIfAborted();
    checked.set(row.name,matches.length===1?matches[0]:null);
    if(matches.length===1)resolved.set(matches[0].provider_id,matches[0]);
  }
  const schedule=rows.flatMap(row=>{
    if(row.meal)return [row];
    if(row.options){
      const options=row.options.map(name=>checked.get(name)).filter(Boolean).map(p=>({place_id:p.provider_id,name:p.name}));
      return options.length?[{start:row.start,end:row.end,options}]:[];
    }
    const p=checked.get(row.name);
    return p?[{name:p.name,place_id:p.provider_id,start:row.start,end:row.end}]:[];
  });
  const named=schedule.filter(r=>r.place_id);
  // Preserve structured stops already chosen independently of the Markdown.
  // A sole parent venue covers the whole outing and must not consume a second time block.
  const retained=plan.visits.filter(v=>!(anchor&&v.place_id===anchor.provider_id&&named.some(r=>r.place_id!==v.place_id)));
  const visits=[...new Map([...named.map(r=>({place_id:r.place_id,name:r.name,minutes:r.end-r.start})),
    ...retained.filter(v=>!named.some(r=>r.place_id===v.place_id))].map(r=>[r.place_id,r])).values()].slice(0,12);
  const fallback=visits.length?visits:plan.visits;
  const ids=new Set(fallback.map(v=>v.place_id));
  const structuredMeals=new Map();
  let preceding;
  for(const row of schedule){
    if(row.place_id)preceding=row.place_id;
    if(row.meal&&preceding&&!structuredMeals.has(row.meal))
      structuredMeals.set(row.meal,{meal:row.meal,minutes:Math.min(row.end-row.start,180),after_place_id:preceding});
  }
  const meals=plan.meals.filter(m=>ids.has(m.after_place_id));
  const unmapped=[...new Set(rows.filter(r=>r.name&&!checked.get(r.name)).map(r=>r.name))];
  return {plan:{...plan,visits:fallback,meals:[...new Map([...(fallback.length?plan.meals.map(m=>({...m,after_place_id:fallback[0].place_id})):[]),...meals,...structuredMeals.values()].map(m=>[m.meal,m])).values()].slice(0,2),
    ...(named.length?{schedule}:{}),...(unmapped.length?{unmapped}:{}),...(anchor&&named.some(r=>r.place_id!==anchor.provider_id)?{anchor_id:anchor.provider_id}:{})},places:[...resolved.values()]};
}

export function isDraftPreviewRequest(question){
  return /生成(?:一份|正式|可保存的)?预览|按(?:照)?你说的.{0,16}(?:给出|出一份|做一份)预览|(?:按|用|把|这份|刚才|上面).{0,24}(?:草案|方案|安排).{0,20}(?:排进|排入|生成|预览)|^实行(?:计划|方案)?[。！!]?$/u.test(question)&&
    !/(?:不要|别|不用|无需)(?:再|现在|先)?生成预览/u.test(question);
}

export function requestsParkPlacement(question){
  return !/只(?:看|标|查)|(?:先)?(?:别|不要|不用|不)(?:先)?(?:排进|排入|生成预览)/u.test(question)&&
    (/草案.{0,20}(?:设施|项目).{0,8}(?:排进|排入|加入)/u.test(question)||
     /(?:安排|排在|排到|排进|排入|加到|加进).{0,24}(?:园内|园区内|景区内)/u.test(question));
}

export function savedParkSchedule(plan,trip,day){
  if(plan?.day!==day||!plan.anchor_id||!plan.schedule?.some(r=>r.place_id))return null;
  const entries=trip.activities.filter(a=>a.day===day&&!a.parent_activity_id&&!a.done&&trip.place_refs[a.place]?.providerId===plan.anchor_id);
  if(entries.length!==1)return null;
  const parent=entries[0];
  const rows=plan.schedule.filter(row=>row.place_id&&!row.meal&&row.place_id!==plan.anchor_id);
  return {parent,rows};
}

export function draftParkAdditions(question,plan,trip,day){
  if(!requestsParkPlacement(question)||!isDraftPreviewRequest(question)||
    !/^(?:请|帮我|把)*草案中?(?:的)?(?:具体)?(?:游乐)?(?:设施|项目)(?:也|都)?(?:排进|排入|加入)(?:地图中?|行程中?)[。！!]?$/u.test(question.trim())||
    !plan||plan.unmapped?.length||plan.schedule?.some(r=>r.options?.length))return null;
  const park=savedParkSchedule(plan,trip,day);
  if(!park)return null;
  const saved=new Set(trip.activities.filter(a=>a.day===day).map(a=>trip.place_refs[a.place]?.providerId));
  const pending=park.rows.filter(row=>!saved.has(row.place_id));
  if(!pending.length){
    const inside=new Set(trip.activities.filter(a=>a.parent_activity_id===park.parent.id&&a.within_parent).map(a=>trip.place_refs[a.place]?.providerId));
    return park.rows.length&&park.rows.every(row=>inside.has(row.place_id))?{day,changes:[]}:null;
  }
  return {day,changes:pending.map(row=>({action:'add',key:'park-'+day+'-'+row.place_id,new_place_id:row.place_id,
    park_activity_id:park.parent.id,minutes:row.end-row.start,not_before:clock(row.start),travel_mode:'walking'}))};
}

export function inheritParkTimes(plan,edit,trip){
  const park=savedParkSchedule(plan,trip,edit.day);
  if(!park)return edit;
  const saved=new Set(trip.activities.filter(a=>a.day===edit.day&&a.within_parent&&a.parent_activity_id===park.parent.id)
    .map(a=>trip.place_refs[a.place]?.providerId));
  const keys=new Map();
  const changes=edit.changes.flatMap(change=>{
    const row=park.rows.find(r=>r.place_id===change.new_place_id);
    if(!row||change.action!=='add'||change.meal)return [change];
    if(saved.has(row.place_id))return [];
    const key='park-'+edit.day+'-'+row.place_id;
    if(change.key){keys.set(change.key,key);keys.set('local-'+change.key,'local-'+key);}
    return [{...change,key,park_activity_id:park.parent.id,not_before:change.not_before||clock(row.start),
      minutes:change.minutes??row.end-row.start,travel_mode:'walking'}];
  });
  const keyFor=id=>keys.get(id)||id;
  for(const change of changes){
    if(change.before_activity_id)change.before_activity_id=keyFor(change.before_activity_id);
    if(change.after_activity_id)change.after_activity_id=keyFor(change.after_activity_id);
  }
  return {...edit,changes,...(edit.order&&{order:edit.order.map(keyFor)})};
}

export function requestedDiscussionPreview(question,plan) {
  if(!isDraftPreviewRequest(question)||!plan?.schedule?.some(r=>r.place_id))return null;
  const alternatives=plan.schedule.flatMap(r=>r.options||[]);
  const changes=[];
  for(const clause of question.split(/[，,。；;！!？?\n]+/u).map(s=>s.trim()).filter(Boolean)){
    if(/^(?:(?:请|帮我|那就|按刚才(?:的)?草案)\s*)*(?:生成预览|实行(?:计划|方案)?)$/u.test(clause))continue;
    if(/^(?:还没订酒店|酒店(?:还)?没订|酒店(?:先)?[留空待定]+|帮我留空|可以帮我空出来|暂不安排酒店)$/u.test(clause))continue;
    const name=clause.replace(/^(?:就选|选|想玩|我要玩)/u,'');
    const selected=alternatives.filter(p=>p.name===name);
    if(selected.length!==1)return null;
    changes.push({action:'add',new_place_id:selected[0].place_id});
  }
  return changes;
}

export function inheritDiscussionSchedule(plan,edit,trip){
  if(!plan?.schedule?.some(r=>r.place_id)||plan.day!==edit.day)return edit;
  const existing=trip.activities.filter(a=>a.day===edit.day);
  const first=plan.schedule.find(r=>r.place_id||r.meal);
  const opening=existing.length===1&&existing[0];
  const openingId=opening&&trip.place_refs[opening.place]?.providerId;
  if(existing.length&&(!opening?.locked||first?.place_id!==openingId||first.start!==opening.fixed||first.end-first.start!==opening.duration))return edit;
  const choices=new Set(edit.changes.map(c=>c.new_place_id).filter(Boolean));
  const rows=plan.schedule.filter(row=>row.end-row.start>=15&&row.end-row.start<=720).flatMap(row=>{
    if(!row.options)return [row];
    const picked=row.options.find(p=>choices.has(p.place_id));
    return picked?[{...row,...picked}]:[];
  });
  const alternatives=new Set(plan.schedule.flatMap(row=>(row.options||[]).map(p=>p.place_id)));
  const fromModel=edit.changes.filter(c=>!c.new_place_id||c.new_place_id!==plan.anchor_id&&c.new_place_id!==openingId);
  const primary=new Set(rows.map(r=>r.place_id).filter(Boolean));
  const amendment=new Map(fromModel.filter(c=>c.new_place_id&&primary.has(c.new_place_id)||c.meal&&rows.some(r=>r.meal===c.meal)).map(c=>[c.meal||c.new_place_id,c]));
  const changes=[];let previous;
  const scheduled=new Set();
  for(const row of rows){
    const key=row.meal||row.place_id;
    if(scheduled.has(key)||row.meal&&!previous)continue;
    scheduled.add(key);
    if(row.place_id===openingId&&opening){previous=opening.id;continue;}
    const change=amendment.get(key);
    const item={...change,action:row.meal?(change?.new_place_id?'add':'reserve'):'add',key:'discussion-'+plan.day+'-'+changes.length,
      minutes:change?.minutes??row.end-row.start,not_before:change?.not_before||clock(row.start),
      ...(row.meal?{meal:row.meal}:{new_place_id:row.place_id,travel_mode:change?.travel_mode||(plan.anchor_id?'walking':'auto')})};
    delete item.before_activity_id;
    if(previous)item.after_activity_id=previous;
    else delete item.after_activity_id;
    changes.push(item);
    if(!row.meal)previous=item.key;
  }
  // Include original structured visits absent from the parsed table and any additional
  // choices made in the current turn, without using their stale placement anchors.
  for(const v of plan.visits.filter(v=>!scheduled.has(v.place_id))){
    changes.push({action:'add',key:'discussion-'+plan.day+'-'+changes.length,new_place_id:v.place_id,minutes:v.minutes,...(previous&&{after_activity_id:previous})});
    previous=changes.at(-1).key;
  }
  for(const c of fromModel.filter(c=>!amendment.has(c.meal||c.new_place_id)&&!alternatives.has(c.new_place_id))){
    if(c.action!=='add'&&c.action!=='reserve')continue;
    const item={...c,key:'discussion-'+plan.day+'-'+changes.length};
    delete item.before_activity_id;
    if(previous)item.after_activity_id=previous;
    else delete item.after_activity_id;
    changes.push(item);
    if(!item.meal)previous=item.key;
  }
  return changes.length<=16?{...edit,changes,order:undefined}:edit;
}

// When the traveler already chose the exact visits, timetable drafting does
// not require a model to rediscover the names or decide what to include.
export async function draftNamedVenueDay(input,{lookup,readPlace,signal}) {
  const clauses=input.question.split(/[，,。；;！？!\n]+/u).map(s=>s.trim());
  const venueName=discussionAnchor('',input.question);
  if(!venueName||input.trip.activities.some(a=>a.day===input.day)||
    input.memory.items.some(p=>p.active!==false)||/(?:预算|闭园|预约|几点|必须|最晚|最早|至少|不超过|晚上|晚餐|老人|孩子|避开|不去|换成|改成|各.{0,4}(?:分钟|小时))/u.test(input.question))return null;
  const groups=['上午','下午'].map(period=>{
    const candidates=clauses.find(s=>s.startsWith(period));
    const names=candidates?.replace(new RegExp('^'+period+'(?:优先|先去|先玩|先|再去|再玩|想玩|想去|去|玩|安排|体验)+','u'),'')
      .split(/、|和|以及/u).map(s=>s.trim())||[];
    return names.length<=3&&names.every(s=>/^[\p{Script=Han}·A-Za-z0-9]{2,16}$/u.test(s)&&!generic.test(s))?names:[];
  });
  const lunch=clauses.find(s=>/^(?:中午|午餐)(?:留|预留)(?:一|1)(?:个)?小时(?:吃饭|用餐)?$/u.test(s));
  if(!lunch||groups.some(g=>!g.length))return null;
  const window=input.trip.days.find(d=>d.day===input.day);
  const start=Math.max(10*60,window?.start||0);
  if(!window||window.rest_day||start+groups[0].length*50-5>12*60+15||
    13*60+25+groups[1].length*50-5>(window.end??1440))return null;

  const rows=groups.map((names,i)=>names.map((name,index)=>{
    const at=(i?13*60+25:start)+50*index;
    return '| '+clock(at)+'–'+clock(at+45)+' | '+name+' | 建议预留 45 分钟 |';
  }));
  const table=['| 时间 | 安排 | 停留／衔接 |','| --- | --- | --- |',...rows[0],
    '| 12:15–13:15 | 午餐：餐馆待定 | 60 分钟 |',...rows[1]].join('\n');
  const intro='## '+venueName+' · 讨论草案\n\n'+table+
    '\n\n时间是按你给的上午、下午顺序预留的游览时段。当天设备运营和排队需看园区公告，实际接驳待核算。';
  const venue=(await lookup(venueName)).place;
  if(!venue)return {answer:intro+'\n\n地点暂未核实。地图可在查到地点后补齐。',places:[]};
  const seed={day:input.day,visits:[{place_id:venue.provider_id,name:venue.name,minutes:60}],meals:[]};
  const attached=await locateDiscussionRows(venue.name+'园内讨论草案\n'+table,seed,{lookup,readPlace,signal,places:[venue]});
  const missing=attached.plan.unmapped||[];
  if(!attached.plan.schedule?.some(r=>r.place_id))return {answer:intro+'\n\n这些设施的位置暂未核实。',places:[]};
  const ids=new Set(attached.plan.visits.map(v=>v.place_id));
  return {answer:intro+(missing.length?'\n\n位置待核实：'+missing.join('、')+'。':''),plan:attached.plan,
    places:attached.places.filter(p=>ids.has(p.provider_id))};
}
