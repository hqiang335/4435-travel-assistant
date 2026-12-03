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
    const m=time?.trim().match(clockPattern);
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
    const name=clean(first.replace(/^放缓节奏[:：]\s*/u,'').split(/[（(：:+＋、/]/u)[0]).trim();
    if(name.length>=2&&name.length<=36&&!generic.test(name)&&!/[或]|(?:活动|放松|拍照|安排|时间|大厅|项目|热门|一带)$/.test(name))rows.push({start,end,name});
  }
  return rows.slice(0,14);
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
  const meals=plan.meals.filter(m=>ids.has(m.after_place_id));
  const unmapped=[...new Set(rows.filter(r=>r.name&&!checked.get(r.name)).map(r=>r.name))];
  return {plan:{...plan,visits:fallback,meals:meals.length?meals:fallback.length?plan.meals.map(m=>({...m,after_place_id:fallback[0].place_id})):[],
    ...(named.length?{schedule}:{}),...(unmapped.length?{unmapped}:{}),...(anchor&&named.some(r=>r.place_id!==anchor.provider_id)?{anchor_id:anchor.provider_id}:{})},places:[...resolved.values()]};
}

export function isDraftPreviewRequest(question){
  return /生成(?:一份|正式|可保存的)?预览|(?:按|用|把|这份|刚才|上面).{0,24}(?:草案|方案|安排).{0,20}(?:排进|排入|生成|预览)|^实行(?:计划|方案)?[。！!]?$/u.test(question)&&
    !/(?:不要|别|不用|无需)(?:再|现在|先)?生成预览/u.test(question);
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
  if(!plan?.schedule?.some(r=>r.place_id)||plan.day!==edit.day||trip.activities.some(a=>a.day===edit.day))return edit;
  const choices=new Set(edit.changes.map(c=>c.new_place_id).filter(Boolean));
  const rows=plan.schedule.filter(row=>row.end-row.start>=15&&row.end-row.start<=720).flatMap(row=>{
    if(!row.options)return [row];
    const picked=row.options.find(p=>choices.has(p.place_id));
    return picked?[{...row,...picked}]:[];
  });
  const alternatives=new Set(plan.schedule.flatMap(row=>(row.options||[]).map(p=>p.place_id)));
  const fromModel=edit.changes.filter(c=>!c.new_place_id||c.new_place_id!==plan.anchor_id);
  const primary=new Set(rows.map(r=>r.place_id).filter(Boolean));
  const amendment=new Map(fromModel.filter(c=>c.new_place_id&&primary.has(c.new_place_id)||c.meal&&rows.some(r=>r.meal===c.meal)).map(c=>[c.meal||c.new_place_id,c]));
  const changes=[];let previous;
  const scheduled=new Set();
  for(const row of rows){
    const key=row.meal||row.place_id;
    if(scheduled.has(key)||row.meal&&!previous)continue;
    scheduled.add(key);
    const change=amendment.get(key);
    const item={...change,action:row.meal?(change?.new_place_id?'add':'reserve'):'add',key:'discussion-'+changes.length,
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
    changes.push({action:'add',key:'discussion-'+changes.length,new_place_id:v.place_id,minutes:v.minutes,...(previous&&{after_activity_id:previous})});
    previous=changes.at(-1).key;
  }
  for(const c of fromModel.filter(c=>!amendment.has(c.meal||c.new_place_id)&&!alternatives.has(c.new_place_id))){
    if(c.action!=='add'&&c.action!=='reserve')continue;
    const item={...c,key:'discussion-'+changes.length};
    delete item.before_activity_id;
    if(previous)item.after_activity_id=previous;
    else delete item.after_activity_id;
    changes.push(item);
    if(!item.meal)previous=item.key;
  }
  return changes.length<=16?{...edit,changes,order:undefined}:edit;
}
