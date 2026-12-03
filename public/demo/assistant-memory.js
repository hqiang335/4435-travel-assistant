import {newId} from './id.js';
import {effectivePreferences,preferenceScope,preferenceText,retirePreference,writePreference} from './preference-records.js';
import {manualPreferenceKeys} from './preference-categories.js';
import {applyPreferenceForm} from './preference-form.js';
import {notifyWorkspaceWrite,scopedKey,workspaceAccount} from './workspace-context.js';
const DB='manxing-assistant-v1', STORE='threads', PROFILE='__preference_profile__';
const connections=new Map();
export function database(account=workspaceAccount()) {
  if(!connections.has(account)) connections.set(account,new Promise((resolve,reject)=>{
    const req=indexedDB.open(scopedKey(account,DB),1);
    req.onupgradeneeded=()=>req.result.createObjectStore(STORE,{keyPath:'id'});
    req.onsuccess=async()=>{
      const db=req.result;
      db.onversionchange=()=>{db.close();connections.delete(account);};
      try{await upgradePreferenceProfile(db);resolve(db);}
      catch{db.close();connections.delete(account);reject(Error('偏好读取失败，请重新打开后再试'));}
    };
    req.onerror=()=>{connections.delete(account);reject(Error('对话未能保存，请检查浏览器存储空间'));};
  }));
  return connections.get(account);
}
function upgradePreferenceProfile(db){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),read=store.get(PROFILE);
    read.onsuccess=()=>{
      if(read.result?.schema===2)return;
      const profile=read.result||emptyProfile(),all=store.getAll();
      all.onsuccess=()=>{
        const owners=new Map();
        for(const thread of all.result.filter(r=>Array.isArray(r.messages))){
          mergeProfile(profile,thread.memory);
          for(const m of thread.messages)if(m.role==='user')owners.set(m.id,thread.tripId);
        }
        for(const item of profile.items){
          if(item.origin)continue;
          item.text=preferenceText(item);
          if(item.scope.type==='city'){
            const tripId=owners.get(item.source_id);
            if(tripId)item.scope={type:'trip',trip_id:tripId};
            else item.needs_scope=true;
          }
          item.origin='legacy';item.updated_at=Math.max(Date.now(),(item.updated_at||0)+1);item.revision=++profile.revision;
        }
        profile.schema=2;store.put(profile);
      };
    };
    tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
  });
}
export async function updateThread(id,change,account=workspaceAccount()) {
  const db=await database(account);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'), store=tx.objectStore(STORE);let result;
    const request=store.get(id);
    request.onsuccess=()=>{
      const preferenceRequest=store.get(PROFILE);
      preferenceRequest.onsuccess=()=>{try{
        const profile=preferenceRequest.result||emptyProfile();
        const current=request.result;
        if(current?.removedLegacy)return;
        // Upgrade old per-thread items without allowing a stale copy to revive a newer tombstone.
        if(current)mergeProfile(profile,current.memory);
        if(current)hydrateMemory(current,profile);
        result=change(current);
        if(result){mergeProfile(profile,result.memory);hydrateMemory(result,profile);result.summary=summaryState(result);result.events=result.events.slice(-500);store.put(result);}
        store.put(profile);
      }catch(e){reject(e);tx.abort();}};
    };
    tx.oncomplete=()=>{notifyWorkspaceWrite(account);resolve(result);};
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
// A history listing contains only labels and ownership. Read the actual
// transcript when opened, and keep model context scoped through threadsFor.
export async function conversationIndex({tripId}={}) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const rows=[],tx=db.transaction(STORE),request=tx.objectStore(STORE).openCursor();
    request.onsuccess=()=>{
      const cursor=request.result;
      if(!cursor){resolve(rows.sort((a,b)=>b.updated-a.updated));return;}
      const t=cursor.value;
      if(t.tripId&&(!tripId||tripId===t.tripId)&&Array.isArray(t.messages)&&
          (!t.openedByBrowsing||t.messages.length||t.draft?.trim())){
        rows.push({id:t.id,tripId:t.tripId,city:t.city,tripTitle:t.tripTitle,tripDate:t.tripDate,scope:t.scope,updated:t.updated||0,
          label:!t.messages.length&&t.draft?.trim()?'草稿 · '+t.draft.trim().slice(0,48):t.title||'旅行对话'});
      }
      cursor.continue();
    };
    request.onerror=()=>reject(request.error);
    tx.onabort=()=>reject(tx.error||Error('历史记录读取中断，请重试。'));
  });
}
export async function readConversation(id) {
  const db=await database();
  return new Promise((resolve,reject)=>{
    const request=db.transaction(STORE).objectStore(STORE).get(id);
    request.onsuccess=()=>resolve(Array.isArray(request.result?.messages)?request.result:null);
    request.onerror=()=>reject(request.error);
  });
}
export function newThread(context,scope) {
  return {id:newId(),tripId:context.trip.id,city:context.trip.city,party:context.trip.party,tripTitle:context.trip.title,tripDate:context.trip.days?.[0]?.date,title:'新的旅行问题',scope:scope||{type:'day',day:context.day},messages:[],events:[],draft:'',updated:Date.now(),memory:{revision:0,items:[],tombstones:[]},status:'idle'};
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
  const matching=profile.items.filter(m=>!m.needs_scope&&matchesScope(m.scope,thread));
  const invalidated=new Set(matching.filter(m=>!m.active).map(m=>m.id));
  const tombstones=profile.tombstones.filter(t=>invalidated.has(t.id));
  let reset=thread.memory.context_reset_index||0;
  const priorActive=new Set(thread.memory.items.filter(i=>i.active).map(i=>i.id));
  if(tombstones.some(t=>priorActive.has(t.id))){
    // Old assistant answers may repeat a now-retired preference from another
    // conversation. Keep the transcript on screen, invalidate its derived context.
    reset=thread.messages.length;
  }
  for(const t of tombstones){
    const index=thread.messages.findIndex(m=>m.id===t.source_id);
    if(index>=0)reset=Math.max(reset,index+1);
  }
  thread.memory={...thread.memory,revision:matching.reduce((v,i)=>Math.max(v,i.revision||0),0),
    items:structuredClone(matching),tombstones:structuredClone(tombstones),context_reset_index:reset};

}
export function forgetMemory(thread,id) {
  const item=thread.memory.items.find(x=>x.id===id);
  retirePreference(thread.memory,item,'forgotten',thread.messages.length);
  return thread;
}

const emptyProfile=()=>({id:PROFILE,schema:2,revision:0,items:[],tombstones:[]});
function forEditor(item,trip,scope){
  if(!item.active||preferenceScope(item)!==scope)return false;
  return scope==='global'||item.scope.trip_id===trip?.id;
}

// Manual changes also go through a serialized IndexedDB read/modify/write.
// No conversation is needed to create, read or edit the profile.
export async function preferenceSettings(trip,scope,edit){
  if(!['global','trip'].includes(scope)||scope==='trip'&&!trip?.id)throw Error('请打开要设置的旅行');
  const account=workspaceAccount(),db=await database(account);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,edit?'readwrite':'readonly'),store=tx.objectStore(STORE);
    const request=store.get(PROFILE);let rows;
    request.onsuccess=()=>{try{
      const profile=request.result||emptyProfile();
      if(edit){
        const memory=structuredClone(profile);
        const old=edit.id?memory.items.find(i=>i.id===edit.id&&forEditor(i,trip,scope)):null;
        if(edit.id&&(!old||old.revision!==edit.revision))throw Error('这条偏好已在另一处修改，请重新打开');
        if(edit.action==='save_form'){
          applyPreferenceForm(memory,{rows:memory.items.filter(i=>forEditor(i,trip,scope)),raw:edit.values,base:edit.base,
            scope:scope==='global'?{type:'global'}:{type:'trip',trip_id:trip.id}});
        }else if(edit.action==='forget'){
          if(!old)throw Error('找不到要删除的条目');
          retirePreference(memory,old,'forgotten');
        }else{
          const destination=edit.destination||scope;
          if(!['global','trip'].includes(destination)||destination==='trip'&&!trip?.id)throw Error('请选择有效行程');
          const target=old&&!old.needs_scope&&destination===scope?old.scope:destination==='global'?{type:'global'}:{type:'trip',trip_id:trip.id};
          const keepType=old&&preferenceText(old)===edit.text;
          writePreference(memory,{scope:target,text:edit.text,key:keepType?old.key:manualPreferenceKeys.has(edit.key)?edit.key:'preference',value:keepType?old.value:edit.value??edit.text,
            source:newId(),origin:'manual',amount_scope:keepType?old.amount_scope:undefined},old);
        }
        mergeProfile(profile,memory);store.put(profile);
      }
      rows=profile.items.filter(i=>forEditor(i,trip,scope)).map(i=>({...i,text:preferenceText(i)}));
    }catch(error){reject(error);tx.abort();}};
    tx.oncomplete=()=>{if(edit)notifyWorkspaceWrite(account);resolve(rows);};
    tx.onabort=tx.onerror=()=>reject(Error('偏好未能保存，请检查浏览器存储空间'));
  });
}
export function summaryState(thread) {
  const forgotten=new Set(thread.memory.tombstones.map(x=>x.source_id)),messages=thread.messages.slice(thread.memory.context_reset_index||0).filter(m=>!m.preference_response&&!forgotten.has(m.id)),items=effectivePreferences(thread.memory.items).map(i=>({...i,text:preferenceText(i)}));
  return {covered_messages:{from:0,to:thread.messages.length-1},source_message_ids:messages.filter(m=>m.role==='user').map(m=>m.id),
    confirmed_constraints:items.filter(m=>!['exclude_food','taste','pace','transport'].includes(m.key)),negative_constraints:items.filter(m=>m.key==='exclude_food'),preferences:items.filter(m=>['taste','pace','transport'].includes(m.key)),
    selected_entities:messages.filter(m=>m.role==='assistant'&&m.task?.anchor).slice(-3).map(m=>({name:m.task.anchor,source_message_id:m.id})),
    decisions:thread.events.filter(ev=>ev.type==='proposal_accepted').slice(-10),open_questions:messages.at(-1)?.task?.intent==='clarify'?[messages.at(-1).content]:[]};
}
export function memoryContext(thread) {
  const forgotten=new Set(thread.memory.tombstones.map(x=>x.source_id));
  const recent=thread.messages.slice(thread.memory.context_reset_index||0).filter(m=>!m.preference_response&&!(m.preference_receipt?.mode==='manage'&&m.preference_receipt.entries.some(r=>r.action==='forget')));
  const source=recent.filter(m=>m.role==='user'&&!forgotten.has(m.id));
  const active=effectivePreferences(thread.memory.items).map(i=>({...i,text:preferenceText(i)}));if(active.length>100)throw Error('已保存的约束较多，请先整理偏好后再继续');
  return {revision:thread.memory.revision,items:active,summary_state:summaryState(thread),
    // Source-bearing extractive summary: assistant proposals never become accepted trip facts.
    summary:source.slice(0,-6).slice(-30).map(m=>({source_id:m.id,scope:m.scope,text:m.content.slice(0,300)})),
    history:historyForModel(recent.filter(m=>!forgotten.has(m.id)),thread.scope)};
}
function isDiscussionMessage(m,scope){
  return m.role==='assistant'&&!m.partial&&!m.preference_response&&
    (!m.scope||!scope||m.scope.type===scope.type&&m.scope.day===scope.day&&m.scope.place_id===scope.place_id)&&
    (m.blocks?.some(b=>b.type==='itinerary_draft')||/草案/u.test(m.content||'')&&/^\s*\|[^\n]+\|\s*$/mu.test(m.content||'')&&
      !m.blocks?.some(b=>b.type==='proposal'));
}
export function discussionMessage(messages,scope){
  return messages.findLast(m=>isDiscussionMessage(m,scope));
}
export function discussionReferences(messages,scope){
  let remaining=18000;
  return messages.filter(m=>isDiscussionMessage(m,scope)).slice(-4).reverse().flatMap(m=>{
    if(!m.content||m.content.length>remaining||m.content.length>14000)return [];
    remaining-=m.content.length;
    return [m.content];
  });
}
function historyForModel(messages,scope){
  const latest=messages.slice(-12);
  const important=discussionMessage(messages,scope);
  if(important&&!latest.includes(important))latest.splice(0,1,important);
  return latest.map(m=>({role:m.role,content:m.content,scope:m.scope}));
}

export async function deleteThread(id) {
  const account=workspaceAccount(),db=await database(account);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
    if(id.startsWith('legacy-'))store.put({id,removedLegacy:true});else store.delete(id);
    tx.oncomplete=()=>{notifyWorkspaceWrite(account);resolve();};tx.onerror=tx.onabort=()=>reject(Error('对话未能删除'));
  });
}
export async function migrateOldThreads(storage=localStorage,account=workspaceAccount()) {
  if(account)return;
  let old;try{old=JSON.parse(storage.getItem('manxing-place-conversations-v1')||'[]');}catch{return;}
  if(!Array.isArray(old))return;
  for(const item of old.filter(t=>t?.id&&t.trip&&Array.isArray(t.messages))) {
    await updateThread('legacy-'+item.id,current=>current||{
      id:'legacy-'+item.id,tripId:item.trip,city:item.city,title:item.title||item.place?.name||'地点对话',
      scope:{type:'place',place_id:item.place?.id,name:item.place?.name},messages:item.messages.map((m,i)=>({...m,id:'legacy-'+item.id+'-'+i})),events:[],draft:'',updated:0,
      memory:{revision:0,items:[],tombstones:[]},status:'idle',migrated_from:item.id,
    },null);
  }
}
