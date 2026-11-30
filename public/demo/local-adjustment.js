import {clone,isTrip,placeReference} from './trip.js';
import {timeAnchor} from './activity-policy.js';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function mergeLocalDraft(previous,patch,trip){
  const reuse=!patch.reset&&previous?.trip_id===trip.id&&previous.base_version===trip.version&&previous.day===patch.day;
  const draft=reuse?clone(previous):{trip_id:trip.id,base_version:trip.version,day:patch.day,scope_activity_ids:[],keep_activity_ids:[],changes:[]};
  if(patch.scope_activity_ids?.length)draft.scope_activity_ids=patch.scope_activity_ids;
  if(patch.keep_activity_ids)draft.keep_activity_ids=patch.keep_activity_ids;
  if(patch.order)draft.order=patch.order;
  for(const change of patch.changes||[]){
    const key=change.activity_id||change.key;
    if(!key)throw Error('每项修改需要活动ID，新增需要稳定的key');
    const index=draft.changes.findIndex(c=>(c.activity_id||c.key)===key);
    if(change.action==='discard'){if(index>=0)draft.changes.splice(index,1);continue;}
    if(index>=0){const old=draft.changes[index];draft.changes[index]={...old,...change,action:change.action==='update'&&['add','replace'].includes(old.action)?old.action:change.action};}
    else draft.changes.push(change);
  }
  if(draft.changes.length>16)throw Error('一次局部调整最多16项修改');
  return draft;
}
export function constructLocalTrip(base,draft,records={}){
  if(draft.trip_id!==base.id||draft.base_version!==base.version)throw Error('草案对应的行程已变化，请重新核算');
  const next=clone(base),rows=next.activities.filter(a=>a.day===draft.day),scope=new Set(draft.scope_activity_ids),keep=new Set(draft.keep_activity_ids||[]);
  if(!scope.size||[...scope,...keep].some(id=>!rows.some(a=>a.id===id)))throw Error('请明确同一天要调整的活动范围与保留项');
  const indices=[...scope].map(id=>rows.findIndex(a=>a.id===id));
  if(Math.max(...indices)-Math.min(...indices)+1!==scope.size)throw Error('局部范围须为当天连续的一段，范围内需保留的活动可列为保留项');
  for(const c of draft.changes){
    let a=next.activities.find(a=>a.id===c.activity_id);
    if(c.action!=='add'&&(!a||!scope.has(a.id)))throw Error('只可修改已指定范围内的活动');
    if(c.action!=='add'&&keep.has(a.id))throw Error(base.place_refs[a.place].name+' 同时被列为整站保留项与修改项，请核对草案参数和用户要求');
    if(a&&timeAnchor(a))throw Error('已完成事项、预约、车票与手动开始时间须保留，请先明确如何处理该固定项');
    if(['add','replace'].includes(c.action)){
      if(!c.new_place_id)throw Error('还需要为这项修改选择具体地点');
      const p=records[c.new_place_id];if(!p)throw Error('新地点资料尚未核对');
      const ref=placeReference(p,base.city);next.place_refs[ref.id]=ref;
      if(c.action==='replace'){
        if(next.activities.some(x=>x.parent_activity_id===a.id))throw Error('这站包含附属活动，请先决定这些活动如何处理');
        a.place=ref.id;delete a.parent_activity_id;
      }else{
        const anchor=c.after_activity_id||c.before_activity_id;
        if(!scope.has(anchor))throw Error('新增位置须位于指定范围内某站之前或之后');
        const index=next.activities.findIndex(x=>x.id===anchor),added={id:'local-'+c.key,day:draft.day,place:ref.id,duration:c.minutes||60,travel_mode:c.travel_mode||next.activities[index]?.travel_mode||'walking'};
        if(next.activities.some(x=>x.id===added.id))throw Error('新增活动标识重复');
        next.activities.splice(index+(c.after_activity_id?1:0),0,added);a=added;
      }
    }
    if(c.action==='remove'){
      if(next.activities.some(x=>x.parent_activity_id===a.id))throw Error('不可留下没有主景区的附属活动');
      next.activities=next.activities.filter(x=>x.id!==a.id);continue;
    }
    if(c.minutes!=null)a.duration=c.minutes;
    if(c.travel_mode){a.travel_mode=c.travel_mode;delete a.route_choice;if(c.travel_mode!=='cycling')delete a.bike_fare;}
  }
  if(draft.order){
    const editable=next.activities.filter(a=>a.day===draft.day&&(scope.has(a.id)||a.id.startsWith('local-')&&draft.changes.some(c=>'local-'+c.key===a.id)));
    if(!same([...draft.order].sort(),editable.map(a=>a.id).sort()))throw Error('范围内排序必须包含所有保留及新增活动且不能重复');
    const byId=new Map(editable.map(a=>[a.id,a]));let index=0;
    next.activities=next.activities.map(a=>byId.has(a.id)?byId.get(draft.order[index++]):a);
  }
  const errors=validateLocalChanges(base,next,draft.day,draft);if(errors.length)throw Error(errors[0]);return next;
}
export function validateLocalChanges(base,next,day,draft){
  if(!isTrip(next))return ['局部方案行程结构无效'];
  const strip=t=>Object.fromEntries(Object.entries(t).filter(([k])=>!['activities','place_refs'].includes(k)));
  const errors=[];if(!same(strip(base),strip(next)))errors.push('局部调整不可改变日期、账目、身份或其他旅行字段');
  const scope=new Set(draft?.scope_activity_ids||[]),keep=new Set(draft?.keep_activity_ids||[]),old=base.activities.filter(a=>a.day===day),rows=next.activities.filter(a=>a.day===day);
  if(!scope.size||[...scope].some(id=>!old.some(a=>a.id===id)))errors.push('局部调整范围无效');
  if(!same(base.activities.filter(a=>a.day!==day),next.activities.filter(a=>a.day!==day)))errors.push('不得改动其他天');
  for(const a of old){const b=rows.find(x=>x.id===a.id);if((!scope.has(a.id)||keep.has(a.id)||timeAnchor(a))&&!same(a,b))errors.push('范围外、保留项和固定安排必须保持原样');}
  const outside=old.filter(a=>!scope.has(a.id)).map(a=>a.id),newOutside=rows.filter(a=>outside.includes(a.id)).map(a=>a.id);
  if(!same(outside,newOutside))errors.push('范围外顺序必须保留');
  const positions=old.filter(a=>scope.has(a.id)).map(a=>old.indexOf(a)),lo=Math.min(...positions),hi=Math.max(...positions);
  if(hi-lo+1!==scope.size)errors.push('局部范围必须连续');
  const prefix=old.slice(0,lo).map(a=>a.id),suffix=old.slice(hi+1).map(a=>a.id);
  if(!same(rows.slice(0,prefix.length).map(a=>a.id),prefix)||suffix.length&&!same(rows.slice(-suffix.length).map(a=>a.id),suffix))errors.push('范围内修改不可越过前后边界');
  for(const [id,p]of Object.entries(base.place_refs))if(!same(p,next.place_refs[id]))errors.push('原地点资料不可改写');
  for(const [i,a]of rows.entries())if(a.arrangement?.kind==='station_arrival'&&i!==0||a.arrangement?.kind==='station_departure'&&i!==rows.length-1)errors.push('到达车站须在首站、返程车站须在末站');
  const protectedIds=old.filter(timeAnchor).map(a=>a.id);if(!same(protectedIds,rows.filter(a=>protectedIds.includes(a.id)).map(a=>a.id)))errors.push('固定事项顺序不可改变');
  let unfinished=false;for(const a of rows){if(!a.done)unfinished=true;else if(unfinished)errors.push('已完成活动不可移到待办之后');}
  return [...new Set(errors)];
}
export function describeImpacts(base,next,before,after){
  const direct=[],derived=[];
  for(const a of base.activities){const b=next.activities.find(x=>x.id===a.id);if(!b){direct.push({id:a.id,name:base.place_refs[a.place].name,changes:['移除']});continue;}
    const changes=[];if(a.place!==b.place)changes.push('地点：'+base.place_refs[a.place].name+' → '+next.place_refs[b.place].name);if(a.duration!==b.duration)changes.push('停留：'+a.duration+' → '+b.duration+' 分钟');if(a.travel_mode!==b.travel_mode)changes.push('交通方式：'+(a.travel_mode||'walking')+' → '+b.travel_mode);
    if(base.activities.filter(x=>next.activities.some(n=>n.id===x.id)).findIndex(x=>x.id===a.id)!==next.activities.filter(x=>base.activities.some(n=>n.id===x.id)).findIndex(x=>x.id===a.id))changes.push('调整顺序');
    if(changes.length)direct.push({id:a.id,name:next.place_refs[b.place].name,changes});
    else{const old=before.find(x=>x.id===a.id),row=after.find(x=>x.id===a.id);if(old&&row&&old.time!==row.time)derived.push({id:a.id,name:row.name,before:old.time,after:row.time});}
  }
  for(const a of next.activities.filter(a=>!base.activities.some(x=>x.id===a.id)))direct.push({id:a.id,name:next.place_refs[a.place].name,changes:['新增，停留'+a.duration+'分钟']});
  return {direct,derived};
}
