import {database,migrateOldThreads} from './assistant-memory.js';
import {applySyncedTrips,LIBRARY_KEY,tripDocuments} from './trip-store.js';
import {isWorkspaceDocument,mergePreferences,preferenceDocument,PROFILE,restoreThread,sameDocument,threadDocument,WORKSPACE_DOCUMENT_LIMIT} from './workspace-documents.js';
import {scopedKey,selectWorkspaceAccount,workspaceStorage} from './workspace-context.js';

const META='__workspace_sync__';
const STORE='threads';
const EMPTY_BASE={revision:0,documents:{}};
const keysFor=(...records)=>new Set(records.flatMap(r=>Object.keys(r)));
const at=(map,key)=>Object.hasOwn(map,key)?map[key]:null;
const assign=(map,key,value)=>{if(value===null)delete map[key];else map[key]=value;};
const freshProfile=()=>({id:PROFILE,schema:2,revision:0,items:[],tombstones:[]});
const utf8=new TextEncoder();

function uploadBatches(changes){
  const batches=[],oversized=[];
  let batch={},bytes=0,count=0;
  for(const [key,doc] of Object.entries(changes)){
    const size=utf8.encode(JSON.stringify(doc)).byteLength;
    if(size>WORKSPACE_DOCUMENT_LIMIT){oversized.push(key);continue;}
    const entryBytes=size+utf8.encode(JSON.stringify(key)).byteLength+2;
    if(count&&(bytes+entryBytes>3*1024*1024||count>=1000)){batches.push(batch);batch={};bytes=0;count=0;}
    batch[key]=doc;bytes+=entryBytes;count++;
  }
  if(count)batches.push(batch);
  return {batches,oversized};
}

function fingerprint(value) {
  // Stable, non-secret copy names make an interrupted upload safe to retry.
  const normalized=JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
  let a=0x811c9dc5,b=5381;
  for(let i=0;i<normalized.length;i++){
    a=Math.imul(a^normalized.charCodeAt(i),16777619);
    b=Math.imul(b,33)^normalized.charCodeAt(i);
  }
  return (a>>>0).toString(36)+'-'+(b>>>0).toString(36)+'-'+normalized.length.toString(36);
}
function copyTo(doc,id,reason,tripId) {
  const copy=structuredClone(doc);
  if(copy.trip){
    copy.trip.id=id;copy.trip.title=copy.trip.title.slice(0,82)+'（'+reason+'）';
    if(copy.undo)copy.undo.state.id=id;
  }else{
    copy.id=id;copy.title=copy.title.slice(0,100)+'（'+reason+'）';
    if(tripId)copy.tripId=tripId;
    // A signed proposal can only be accepted in its original conversation and itinerary.
    delete copy.conversation_state;
    for(const m of copy.messages){delete m.blocks;delete m.planning_basis;}
  }
  return copy;
}
function keepCopy(records,key,doc,reason,tripId) {
  const kind=key.split(':')[0],stem='copy-'+fingerprint([key,doc,reason,tripId||null]);
  for(let n=0;;n++){
    const id=n?stem+'-'+n:stem, candidate=copyTo(doc,id,reason,tripId);
    const copyKey=kind+':'+id,existing=at(records,copyKey);
    if(!existing||sameDocument(existing,candidate)){records[copyKey]=candidate;return id;}
  }
}
function changesBetween(before,after) {
  const changes={};
  for(const key of keysFor(before,after))if(!sameDocument(at(before,key),at(after,key)))changes[key]=at(after,key);
  return changes;
}

export function reconcileWorkspace(base,local,remote) {
  const merged={...remote},conflicts=[];
  // Reserve every existing key before creating recovery copies.
  const occupied={...local,...remote},copies={};
  for(const key of keysFor(base,local,remote)){
    const old=at(base,key),ours=at(local,key),theirs=at(remote,key);
    if(sameDocument(ours,theirs)||sameDocument(ours,old))continue;
    if(sameDocument(theirs,old)){assign(merged,key,ours);continue;}
    if(key==='preferences'){assign(merged,key,mergePreferences(ours,theirs,old));continue;}
    conflicts.push(key);
    if(ours){
      const id=keepCopy(occupied,key,ours,'本机修改副本');
      const copyKey=key.split(':')[0]+':'+id;
      copies[copyKey]=occupied[copyKey];
    }
  }
  Object.assign(merged,copies);
  return {merged,upload:changesBetween(remote,merged),download:changesBetween(local,merged),conflicts};
}

function memoryDoc(row) {
  if(row?.id===PROFILE)return preferenceDocument(row);
  return row?.messages?threadDocument(row):null;
}
async function memorySnapshot(account) {
  const db=await database(account);
  return new Promise((resolve,reject)=>{
    const request=db.transaction(STORE).objectStore(STORE).getAll();
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>{
      const documents={};
      let meta;
      for(const row of request.result){
        if(row.id===META){meta=row;continue;}
        const doc=memoryDoc(row);
        if(doc)documents[row.id===PROFILE?'preferences':'thread:'+row.id]=doc;
      }
      resolve({documents,meta:meta||{base:EMPTY_BASE,imports:{}}});
    };
  });
}
async function writeMeta(account,meta){
  const db=await database(account);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),req=store.get(META);
    req.onsuccess=()=>{
      // A non-locking older browser tab must never wind the account baseline backwards.
      if((req.result?.base?.revision||0)>(meta.base?.revision||0)){tx.abort();return;}
      store.put({...meta,id:META});
    };
    tx.oncomplete=resolve;tx.onabort=tx.onerror=()=>reject(Error('同步状态已变更，请重试'));
  });
}
async function applyMemory(account,changes,expected){
  const db=await database(account);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),applied=[],skipped=[];
    for(const [key,doc] of Object.entries(changes)){
      const id=key==='preferences'?PROFILE:key.slice(7),req=store.get(id);
      req.onsuccess=()=>{
        const old=req.result,current=memoryDoc(old);
        if(sameDocument(current,doc))return;
        if(!sameDocument(current,expected[key]??null)){skipped.push(key);return;}
        if(key==='preferences')store.put(doc||freshProfile());
        else if(doc)store.put(restoreThread(doc,old));
        else if(id.startsWith('legacy-'))store.put({id,removedLegacy:true});
        else store.delete(id);
        applied.push(key);
      };
    }
    tx.oncomplete=()=>resolve({applied,skipped});
    tx.onabort=tx.onerror=()=>reject(Error('设备存储未能写入，原有对话仍保留'));
  });
}
function adaptersFor(account,storage) {
  const local=workspaceStorage(account,storage);
  return {
    async read(){
      const {documents,meta}=await memorySnapshot(account);
      if(account&&local.getItem(LIBRARY_KEY)===null&&meta.base?.documents){
        const saved=Object.fromEntries(Object.entries(meta.base.documents).filter(([k])=>k.startsWith('trip:')));
        if(Object.keys(saved).length)await applySyncedTrips(local,saved,{},sameDocument);
      }
      return {documents:{...tripDocuments(local),...documents},meta};
    },
    async apply(changes,expected){
      const trips={},messages={};
      for(const [key,value] of Object.entries(changes)){
        if(value!==null&&!isWorkspaceDocument(key,value))throw Error('同步资料格式有误，已保留本机资料');
        (key.startsWith('trip:')?trips:messages)[key]=value;
      }
      const t=await applySyncedTrips(local,trips,expected,sameDocument);
      const m=await applyMemory(account,messages,expected);
      return {applied:[...t.applied,...m.applied],skipped:[...t.skipped,...m.skipped]};
    },
    saveMeta:meta=>writeMeta(account,meta),
  };
}

export function guestImportPlan(guest,current,imported={}) {
  const merged={...current},imports={...imported},tripMap={};
  // A restored conversation or scoped preference must point at the imported copy
  // if a different itinerary already occupies its original ID.
  const keys=Object.keys(guest).sort((a,b)=>Number(!a.startsWith('trip:'))-Number(!b.startsWith('trip:')));
  for(const key of keys){
    const source=guest[key],mark=fingerprint(source),previous=imports[key];
    if(previous?.fingerprint===mark){
      if(key.startsWith('trip:'))tripMap[source.trip.id]=previous.target;
      continue;
    }
    if(key==='preferences'){
      const profile=structuredClone(source);
      for(const item of profile.items)if(tripMap[item.scope?.trip_id])item.scope.trip_id=tripMap[item.scope.trip_id];
      merged[key]=mergePreferences(profile,at(merged,key));
      imports[key]={fingerprint:mark};continue;
    }
    const isTrip=key.startsWith('trip:'),id=isTrip?source.trip.id:source.id,kind=isTrip?'trip:':'thread:';
    let doc=source,target=id;
    if(!isTrip&&tripMap[source.tripId]&&tripMap[source.tripId]!==source.tripId){
      doc={...source,tripId:tripMap[source.tripId],messages:source.messages.map(({blocks,planning_basis,...m})=>m)};
      delete doc.conversation_state;
    }
    if(merged[key]&&!sameDocument(merged[key],doc))target=keepCopy(merged,key,doc,'游客导入');
    else merged[kind+target]=doc;
    if(isTrip)tripMap[id]=target;
    imports[key]={fingerprint:mark,target};
  }
  return {changes:changesBetween(current,merged),imports};
}

function ensureDocuments(documents){
  if(!documents||typeof documents!=='object'||Array.isArray(documents)||
      !Object.entries(documents).every(([k,v])=>isWorkspaceDocument(k,v)))throw Error('有一份资料未能校验，已保留设备上的原件');
}
const emptyStatus=()=>({ok:true,state:'guest',message:'游客模式 · 仅存此设备'});
const browserStorage={
  getItem:key=>globalThis.localStorage.getItem(key),
  setItem:(key,value)=>globalThis.localStorage.setItem(key,value),
  removeItem:key=>globalThis.localStorage.removeItem(key)
};
export function openWorkspace(account,{onStatus=()=>{},onChange=()=>{},onUnauthorized=()=>{},storage=browserStorage,
  fetcher=globalThis.fetch,adapter,guestAdapter,pollMs=8000}={}) {
  selectWorkspaceAccount(account);
  const local=workspaceStorage(account,storage),device=adapter||adaptersFor(account,storage);
  let status=account?{ok:true,state:'pending',message:'正在准备同步'}:emptyStatus();
  let active=false,stopped=false,poll,timer,inFlight=null,lockQueue=Promise.resolve();
  let invalidated=false;
  function report(state,message,ok=true) {
    const changed=status.state!==state||status.message!==message;
    status={state,message,ok};
    if(changed&&!stopped)onStatus(status);
    return status;
  }
  function coordinated(task) {
    const work=()=>globalThis.navigator?.locks?globalThis.navigator.locks.request('manxing-sync:'+account,task):task();
    const next=lockQueue.then(work,work);
    lockQueue=next.catch(()=>{});
    return next;
  }
  async function request(method,body,since){
    const url='/api/account/workspace'+(Number.isSafeInteger(since)?'?since='+since:'');
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
    let response;
    try{
      response=await fetcher(url,{method,credentials:'same-origin',cache:'no-store',
        headers:{Accept:'application/json','Content-Type':'application/json','X-Workspace-Account':account},
        ...(body?{body:JSON.stringify(body)}:{}),signal:controller.signal});
    }finally{clearTimeout(timeout);}
    if(response.status===401||response.status===403){
      invalidated=true;if(!stopped)onUnauthorized();
      throw Error('登录状态已变化，请重新登录；本机修改已保留');
    }
    if(!response.ok&&response.status!==409){
      let msg;try{const p=await response.json();msg=p.message||p.error?.message||p.error;}catch{}
      throw Error(typeof msg==='string'?msg:'同步服务暂时不可用，本机修改已保留');
    }
    return response;
  }
  async function synchronize(){
    if(stopped||invalidated||!account)return status;
    try{
      for(let attempt=0;attempt<4;attempt++){
        const {documents:ours,meta}=await device.read(),base=meta.base||EMPTY_BASE;
        const since=meta.complete===true?base.revision:undefined;
        const remote=await (await request('GET',null,since)).json();
        if(stopped)return status;
        if(!Number.isSafeInteger(remote.revision)||remote.revision<0)throw Error('同步服务返回了无效版本');
        if(remote.unchanged===true&&remote.revision===since)remote.documents=base.documents;
        ensureDocuments(remote.documents);
        ensureDocuments(ours);
        const {merged,upload,download,conflicts}=reconcileWorkspace(base.documents,ours,remote.documents);
        let revision=remote.revision,stale=false;
        const {batches,oversized}=uploadBatches(upload);
        for(const changes of batches){
          report('syncing','正在保存到账号');
          const response=await request('PUT',{baseRevision:revision,changes});
          if(stopped)return status;
          if(response.status===409){stale=true;break;}
          const result=await response.json();
          if(!Number.isSafeInteger(result.revision)||result.revision<=revision)throw Error('未收到保存回执，本机修改已保留');
          revision=result.revision;
        }
        if(stale)continue;
        if(stopped)return status;
        const {applied,skipped}=await device.apply(download,ours);
        // The user can edit while a request is in flight. Recompare those edits
        // with their earlier ancestor next time instead of acknowledging unseen data.
        const baseline={...merged};
        for(const key of oversized)assign(baseline,key,at(remote.documents,key));
        for(const key of skipped)assign(baseline,key,at(base.documents,key));
        const notice=conflicts.length?(conflicts.some(key=>ours[key])?'两台设备同时修改了资料，本机编辑已存为副本。':'本机删除期间另一台设备更新了资料，已保留云端版本。'):meta.notice;
        const complete=skipped.length===0;
        if(meta.complete!==complete||revision!==base.revision||skipped.length||notice!==meta.notice||!sameDocument(baseline,base.documents)){
          await device.saveMeta({...meta,base:{revision,documents:baseline},complete,notice});
        }
        if(!stopped&&(applied.length||conflicts.length))onChange({keys:applied,conflicts});
        if(skipped.length)continue;
        if(oversized.length){
          const key=oversized[0],doc=merged[key],name=doc.trip?.title||doc.title||'偏好';
          return report('error','「'+name+'」'+(oversized.length>1?'等 '+oversized.length+' 份资料':'')+'超过每份 960 KiB 的同步上限，已保留本机原件。',false);
        }
        return notice?report('conflict',notice):report('synced','已同步');
      }
      return report('pending','其他设备正在保存，将自动重试',false);
    }catch(error){
      if(stopped)return status;
      const offline=globalThis.navigator?.onLine===false||['TypeError','TimeoutError','AbortError'].includes(error?.name);
      return report(invalidated?'signed-out':offline?'offline':'error',offline?'离线 · 修改已保留在本机':error.message,false);
    }
  }
  function sync() {
    if(!account||stopped||invalidated)return Promise.resolve(status);
    if(!inFlight)inFlight=coordinated(synchronize).finally(()=>{inFlight=null;});
    return inFlight;
  }
  function schedule(){
    if(!active||invalidated)return;
    if(status.state!=='syncing')report('pending','待同步');
    clearTimeout(timer);
    timer=setTimeout(()=>void sync(),450);
  }
  const writeEvent=e=>{if(e.detail?.account===account)schedule();};
  const storageEvent=e=>{if(e.key===scopedKey(account,LIBRARY_KEY))schedule();};
  const visibility=()=>{if(globalThis.document?.visibilityState!=='hidden')void sync();};
  function start() {
    if(!account||active||stopped)return;
    active=true;
    globalThis.addEventListener?.('manxing-workspace-write',writeEvent);
    globalThis.addEventListener?.('storage',storageEvent);
    globalThis.addEventListener?.('online',visibility);
    globalThis.addEventListener?.('focus',visibility);
    globalThis.document?.addEventListener('visibilitychange',visibility);
    poll=setInterval(visibility,pollMs);
    void sync();
  }
  function stop() {
    stopped=true;active=false;clearTimeout(timer);clearInterval(poll);
    globalThis.removeEventListener?.('manxing-workspace-write',writeEvent);
    globalThis.removeEventListener?.('storage',storageEvent);
    globalThis.removeEventListener?.('online',visibility);
    globalThis.removeEventListener?.('focus',visibility);
    globalThis.document?.removeEventListener('visibilitychange',visibility);
  }
  async function importGuest() {
    if(!account||stopped)throw Error('请先登录账号');
    await sync();
    if(invalidated||stopped)throw Error('登录状态已变化，请重新登录');
    const count=await coordinated(async()=>{
      if(!guestAdapter)await migrateOldThreads(storage,null);
      const {documents:guest}=await (guestAdapter||adaptersFor(null,storage)).read();
      const {documents:ours,meta}=await device.read();
      ensureDocuments(guest);
      const {changes,imports}=guestImportPlan(guest,ours,meta.imports);
      const result=await device.apply(changes,ours);
      if(result.skipped.length)throw Error('本机资料正在修改，请再点一次带入');
      await device.saveMeta({...meta,imports});
      if(result.applied.length)onChange({keys:result.applied,conflicts:[]});
      return result.applied.length;
    });
    const uploaded=await sync();
    return {count,...uploaded};
  }
  async function acknowledgeConflicts(){
    if(!account||stopped)return status;
    await coordinated(async()=>{
      const {meta}=await device.read();
      if(meta.notice)await device.saveMeta({...meta,notice:null});
    });
    return sync();
  }
  return {storage:local,libraryKey:scopedKey(account,LIBRARY_KEY),sync,start,stop,importGuest,acknowledgeConflicts,get status(){return status;}};
}
