import {newId} from './id.js';
const DB='manxing-assistant-v1', STORE='threads', PROFILE='__preference_profile__';
let opening;
export function database() {
  if(!opening) opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB,1);
    req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id'});
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{opening=null;reject(Error('对话未能保存，请检查浏览器存储空间'));};
  });
  return opening;
}
export async function updateThread(id,change) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE);let result;
    const request=store.get(id);
    request.onsuccess=()=>{
      const preferenceRequest=store.get(PROFILE);
      preferenceRequest.onsuccess=()=>{try{
        const profile=preferenceRequest.result||{id:PROFILE,revision:0,items:[],tombstones:[]};
        const current=request.result;
        // Upgrade old per-thread items without allowing a stale copy to revive a newer tombstone.
        if(current)mergeProfile(profile,current.memory);
        if(current)hydrateMemory(current,profile);
        result=change(current);
        if(result){mergeProfile(profile,result.memory);hydrateMemory(result,profile);result.summary=summaryState(result);result.events=result.events.slice(-500);store.put(result);}
        store.put(profile);
      }catch(e){reject(e);tx.abort();}};
    };
    tx.oncomplete=()=>resolve(result);
    tx.onerror=()=>reject(Error('对话未保存，原有记录仍保留'));
    tx.onabort=()=>reject(Error('对话保存中断，原有记录仍保留'));
  });
}
export async function threadsFor(tripId) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const r=db.transaction(STORE).objectStore(STORE).getAll();
    r.onsuccess=()=>resolve(r.result.filter(t=>t.tripId===tripId&&Array.isArray(t.messages)).sort((a,b)=>b.updated-a.updated));r.onerror=()=>reject(r.error);
  });
}
export function newThread(context,scope) {
  return {id:newId(),tripId:context.trip.id,city:context.trip.city,party:context.trip.party,title:'新的旅行问题',scope:scope||{type:'day',day:context.day},messages:[],events:[],draft:'',updated:Date.now(),memory:{revision:0,items:[],tombstones:[]},status:'idle'};
}
export function matchesScope(scope,thread) {
  if(scope.type==='global')return true;
  if(scope.type==='city')return scope.city===thread.city;
  if(scope.trip_id!==thread.tripId)return false;
  if(scope.type==='party')return scope.party===thread.party;
  if(scope.type==='day')return true; // Coordinator needs all days; execution selects the target day.
  if(scope.type==='place')return scope.place_id===thread.scope.place_id;
  return true;
}
function mergeProfile(profile,memory) {
  if(!memory)return;
  for(const item of memory.items) {
    const i=profile.items.findIndex(p=>p.id===item.id),old=profile.items[i];
    if(!old||(item.updated_at||0)>(old.updated_at||0)){const entry={...item,revision:++profile.revision};if(i<0)profile.items.push(entry);else profile.items[i]=entry;}
  }
  for(const tombstone of memory.tombstones)if(!profile.tombstones.some(t=>t.id===tombstone.id))profile.tombstones.push(tombstone);
}
function hydrateMemory(thread,profile) {
  // The callback edits a copy: sharing object references with the profile would hide
  // timestamp changes and leave the revision unchanged after a forget operation.
  thread.memory={...thread.memory,revision:profile.revision,items:structuredClone(profile.items.filter(m=>matchesScope(m.scope,thread))),tombstones:structuredClone(profile.tombstones)};
  const relevant=profile.tombstones.filter(t=>thread.messages.some(m=>m.id===t.source_id));
  if(relevant.length)thread.memory.context_reset_index=Math.max(thread.memory.context_reset_index||0,...relevant.map(t=>t.message_index||0));
}
export function extractConstraints(message,scope) {
  const text=message.content,items=[];
  const now=Date.now();
  const ordinaryScope=/以后|一直|每次都/.test(text)?{type:'global'}:/在这个城市|这个城市以后/.test(text)?{type:'city',city:scope.city}:/我们这几人|同行人/.test(text)?{type:'party',trip_id:scope.trip_id,party:scope.party}:scope.type==='place'&&/这里|这家|附近|这一带/.test(text)?scope:{type:'trip',trip_id:scope.trip_id};
  const add=(key,value,itemScope=ordinaryScope)=>{const id=newId();items.push({id,memory_id:id,key,value,text,source_id:message.id,source_message_ids:[message.id],scope:itemScope,explicitness:'explicit',status:'active',active:true,created_at:now,updated_at:now,revision:0,supersedes:[]});};
  const budget=text.match(/(?:人均|预算)?\s*(\d{1,4})\s*元?\s*(?:以内|以下|左右|封顶)/)||text.match(/(?:人均|预算)(?:改成|改为|改到|是|最多|不超过)?\s*(\d{1,4})/);
  if(budget)add('dining_budget',Number(budget[1]));
  if(budget)Object.assign(items.at(-1),{currency:'CNY',amount_scope:/总共|整组|一共/.test(text)?'group':'per_person',includes:'dining',dates:scope.dates||null});
  const negatives=[...text.matchAll(/(?:不要|不吃|不想吃|排除)(火锅|甜品|蛋糕|辣|海鲜|牛肉|羊肉|咖啡)/g)].map(m=>m[1]);
  if(negatives.length)add('exclude_food',negatives);
  if(/保留.*上午|上午.*保留|这站.*上午/.test(text))add('morning_anchor',scope.place_id||text,{type:'day',trip_id:scope.trip_id,day:scope.day||1});
  const first=text.match(/第一站(?:是|去|为|改成|改为|改到|安排在|安排为)?\s*([^，。；！!\n]{2,60})/)||text.match(/(?:以|把)([^，。；\n]{2,50})(?:作为|放在|安排为)第一站/);
  if(first)add('first_stop',first[1].trim(),{type:'day',trip_id:scope.trip_id,day:scope.day||1});
  if(/清淡|少辣|不辣/.test(text))add('taste',text.match(/清淡|少辣|不辣/)[0]);
  if(/慢一点|不赶路|轻松一点/.test(text))add('pace','relaxed');
  if(/优先.*地铁|尽量.*公共交通/.test(text))add('transport','transit');
  return items;
}
export function rememberUser(thread,message) {
  const memory=thread.memory;
  const scope={trip_id:thread.tripId,city:thread.city,party:thread.party,...thread.scope};
  if(/忘记|取消.*偏好|现在可以吃/.test(message.content)) {
    let targets=memory.items.filter(x=>x.active&&(message.content.includes(String(x.value))||Array.isArray(x.value)&&x.value.some(v=>message.content.includes(v))));
    if(/全部|所有/.test(message.content))targets=memory.items.filter(x=>x.active);
    else if(!targets.length&&/这个|这条/.test(message.content))targets=memory.items.filter(x=>x.active).slice(-1);
    targets.forEach(x=>forgetMemory(thread,x.id));
    if(targets.length)message.memory_action={type:'forget',count:targets.length};
    return thread;
  }
  for(const item of extractConstraints(message,scope)) {
    // New explicit wording can restore a previously forgotten preference; stale model results cannot.
    memory.items.forEach(old=>{if(old.active&&old.key===item.key&&JSON.stringify(old.scope)===JSON.stringify(item.scope)&&(item.key!=='exclude_food'||old.value.every(v=>item.value.includes(v)))){old.active=false;old.status='superseded';old.updated_at=Math.max(item.updated_at,(old.updated_at||0)+1);item.supersedes.push(old.id);}});
    memory.items.push(item);memory.revision++;
  }
  return thread;
}
export function forgetMemory(thread,id) {
  const item=thread.memory.items.find(x=>x.id===id);
  if(item) {item.active=false;item.status='forgotten';item.updated_at=Math.max(Date.now(),(item.updated_at||0)+1);thread.memory.tombstones.push({id,source_id:item.source_id,revision:++thread.memory.revision,message_index:thread.messages.length});thread.memory.context_reset_index=thread.messages.length;}
  return thread;
}
export function summaryState(thread) {
  const forgotten=new Set(thread.memory.tombstones.map(x=>x.source_id)),messages=thread.messages.filter(m=>!forgotten.has(m.id)),items=thread.memory.items.filter(x=>x.active);
  return {covered_messages:{from:0,to:thread.messages.length-1},source_message_ids:messages.filter(m=>m.role==='user').map(m=>m.id),
    confirmed_constraints:items.filter(m=>!['exclude_food','taste','pace','transport'].includes(m.key)),negative_constraints:items.filter(m=>m.key==='exclude_food'),preferences:items.filter(m=>['taste','pace','transport'].includes(m.key)),
    selected_entities:messages.filter(m=>m.role==='assistant'&&m.task?.anchor).slice(-3).map(m=>({name:m.task.anchor,source_message_id:m.id})),
    decisions:thread.events.filter(ev=>ev.type==='proposal_accepted').slice(-10),open_questions:messages.at(-1)?.task?.intent==='clarify'?[messages.at(-1).content]:[]};
}
export function memoryContext(thread) {
  const forgotten=new Set(thread.memory.tombstones.map(x=>x.source_id));
  const source=thread.messages.filter(m=>m.role==='user'&&!forgotten.has(m.id));
  const active=thread.memory.items.filter(x=>x.active);if(active.length>100)throw Error('已保存的约束较多，请先整理偏好后再继续');
  return {revision:thread.memory.revision,items:active,summary_state:summaryState(thread),
    // Source-bearing extractive summary: assistant proposals never become accepted trip facts.
    summary:source.slice(0,-6).slice(-30).map(m=>({source_id:m.id,scope:m.scope,text:m.content.slice(0,300)})),
    history:thread.messages.filter((m,i)=>!forgotten.has(m.id)&&(m.role==='user'||i>=(thread.memory.context_reset_index||0))).slice(-12).map(m=>({role:m.role,content:m.content.slice(0,2000),scope:m.scope}))};
}
export async function deleteThread(id) {
  const db=await database();
  return new Promise((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(id);tx.oncomplete=resolve;tx.onerror=()=>reject(Error('对话未能删除'));});
}
export async function migrateOldThreads(storage=localStorage) {
  let old;try{old=JSON.parse(storage.getItem('manxing-place-conversations-v1')||'[]');}catch{return;}
  if(!Array.isArray(old))return;
  for(const item of old.filter(t=>t?.id&&t.trip&&Array.isArray(t.messages))) {
    await updateThread('legacy-'+item.id,current=>current||{
      id:'legacy-'+item.id,tripId:item.trip,city:item.city,title:item.title||item.place?.name||'地点对话',
      scope:{type:'place',place_id:item.place?.id,name:item.place?.name},messages:item.messages.map((m,i)=>({...m,id:'legacy-'+item.id+'-'+i})),events:[],draft:'',updated:0,
      memory:{revision:0,items:[],tombstones:[]},status:'idle',migrated_from:item.id,
    });
  }
}
