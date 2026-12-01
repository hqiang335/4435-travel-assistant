import assert from 'node:assert/strict';
import test from 'node:test';
import {createTrip} from '../public/demo/trip.js';
import {openLibrary,writeSavedTrip,moveTripHistory,tripDocuments,applySyncedTrips} from '../public/demo/trip-store.js';
import {workspaceStorage} from '../public/demo/workspace-context.js';
import {PROFILE,isWorkspaceDocument,threadDocument,restoreThread,sameDocument,mergePreferences} from '../public/demo/workspace-documents.js';
import {guestImportPlan,openWorkspace,reconcileWorkspace} from '../public/demo/workspace-sync.js';

const clone=structuredClone;
const empty=()=>({revision:0,documents:{}});
function store() {
  const data=new Map();
  return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
}
function trip(title='成都游'){
  return createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-01',title});
}
function thread(t){
  return {id:'thread-1',tripId:t.id,city:t.city,title:'宽窄巷子怎么逛',scope:{type:'day',day:1},updated:1,
    messages:[{id:'m1',role:'user',content:'宽窄巷子怎么逛'}]};
}
function profile(items,tombstones=[]){
  return {id:PROFILE,revision:items.length+tombstones.length,schema:2,items,tombstones};
}
function pref(id,scope={type:'global'}){
  return {id,scope,key:'pace',text:'少走台阶',status:'active',active:true,revision:1,updated_at:1};
}
function device(initial={}){
  let documents=clone(initial),meta={base:empty(),imports:{}};
  return {
    async read(){return clone({documents,meta});},
    async apply(changes,expected){
      const applied=[],skipped=[];
      for(const [key,value] of Object.entries(changes)){
        const current=documents[key]??null;
        if(sameDocument(current,value))continue;
        if(!sameDocument(current,expected[key]??null)){skipped.push(key);continue;}
        if(value===null)delete documents[key];else documents[key]=clone(value);
        applied.push(key);
      }
      return {applied,skipped};
    },
    async saveMeta(next){meta=clone(next);},
    edit(key,value){if(value===null)delete documents[key];else documents[key]=clone(value);},
    get docs(){return clone(documents);},
  };
}
function service(){
  const users=new Map(),requests=[];
  return {
    users,requests,
    async fetch(url,options){
      const owner=options.headers['X-Workspace-Account'];
      const data=users.get(owner)??empty(),location=new URL(url,'http://localhost');
      requests.push([owner,options.method,location.searchParams.get('since')]);
      if(options.method==='GET'){
        return Response.json(location.searchParams.get('since')===String(data.revision)?{revision:data.revision,unchanged:true}:data);
      }
      const {baseRevision,changes}=JSON.parse(options.body);
      if(baseRevision!==data.revision)return Response.json({}, {status:409});
      for(const [key,val] of Object.entries(changes)){
        if(val===null)delete data.documents[key];else{
          assert.equal(isWorkspaceDocument(key,val),true);
          data.documents[key]=val;
        }
      }
      data.revision++;users.set(owner,data);
      return Response.json({revision:data.revision});
    },
  };
}
function client(owner,adapter,fetcher,extra={}){
  return openWorkspace(owner,{storage:store(),adapter,fetcher,...extra});
}

test('guest and each account have separate trip libraries, including undo on the second device',async()=>{
  const raw=store(),guest=workspaceStorage(null,raw),alice=workspaceStorage('owner-a',raw),bob=workspaceStorage('owner-b',raw);
  const t=trip(),edited={...t,title:'带长辈游成都',version:2};
  writeSavedTrip(guest,t,null);
  assert.equal(openLibrary(alice).state,null);
  writeSavedTrip(alice,t,null);writeSavedTrip(alice,edited,t.version);
  const docs=tripDocuments(alice),key='trip:'+t.id;
  assert.equal(isWorkspaceDocument(key,docs[key]),true);
  assert.equal(openLibrary(bob).state,null);assert.equal(openLibrary(guest).state.title,t.title);
  const other=workspaceStorage('owner-a',store());
  await applySyncedTrips(other,docs,{},sameDocument);
  const undo=await moveTripHistory(other,t.id,'undo',2);
  assert.equal(undo.state.title,t.title);assert.equal(undo.state.version,3);
  assert.equal((await moveTripHistory(other,t.id,'redo',3)).state.title,edited.title);
});

test('device coordinates, run progress, raw supplier responses and storage metadata never enter the transcript document',()=>{
  const t=trip(),conversation=thread(t);
  conversation.messages[0].location_action={position_route:{longitude:101}};
  conversation.messages.push({id:'m2',role:'assistant',content:'建议在宽巷子休息',blocks:[{type:'guide_source',raw_text:'受限供应商资料'}],
    task:{intent:'place',anchor:'宽窄巷子',origin:'设备原点'},sources:[{record_id:'secret'},{id:'official',label:'景区官网',url:'https://example.org/visit'},
      {id:'private',url:'https://example.org/data?token=device-private'}],observability:{private:true}});
  conversation.events=[{lat:1}];conversation.evidence_session={private:'trace'};conversation.draft='仍在编辑的草稿';
  const doc=threadDocument(conversation);
  assert.equal(isWorkspaceDocument('thread:'+doc.id,doc),true);
  assert.doesNotMatch(JSON.stringify(doc),/longitude|raw_text|受限供应商|trace|草稿|record_id|observability|device-private|设备原点/);
  assert.deepEqual(doc.messages[1].task,{intent:'place',anchor:'宽窄巷子'});assert.equal(doc.messages[1].sources[0].url,'https://example.org/visit');
  const changed={...doc,messages:[...doc.messages,{id:'m3',role:'user',content:'几点出发？'}]};
  const recovered=restoreThread(changed,conversation);
  assert.equal(recovered.messages[1].blocks[0].raw_text,'受限供应商资料');
  assert.equal(recovered.draft,'仍在编辑的草稿');
  assert.equal(isWorkspaceDocument('thread:'+doc.id,{...doc,evidence_session:{}}),false);
});

test('multi-device create, independent changes, conditional reads, offline and cross-device deletion',async()=>{
  const api=service(),a=device(),b=device(),t=trip(),key='trip:'+t.id,c=thread(t);
  let offline=false;
  const one=client('alice',a,(...args)=>offline?Promise.reject(new TypeError('offline')):api.fetch(...args));
  const two=client('alice',b,api.fetch);
  a.edit(key,{trip:t});
  assert.equal((await one.sync()).state,'synced');await two.sync();
  assert.equal(b.docs[key].trip.title,'成都游');
  await two.sync();assert.equal(api.requests.at(-1)[2],'1');
  offline=true;
  a.edit(key,{trip:{...t,title:'慢游成都',version:2}});
  assert.equal((await one.sync()).state,'offline');
  b.edit('thread:'+c.id,c);await two.sync();
  offline=false;await one.sync();await two.sync();
  assert.deepEqual(a.docs,b.docs);assert.equal(b.docs[key].trip.title,'慢游成都');
  b.edit(key,null);await two.sync();await one.sync();
  assert.equal(a.docs[key],undefined);
  assert.equal(a.docs['thread:'+c.id].tripId,t.id);
  assert.equal(api.users.get('alice').revision,4);
  const other=device(),three=client('bob',other,api.fetch);
  await three.sync();assert.deepEqual(other.docs,{});
});

test('concurrent edits to the same itinerary retain both copies and a lost write receipt does not duplicate a copy',async()=>{
  const api=service(),a=device(),b=device(),t=trip(),key='trip:'+t.id;
  let dropOnce=false;
  const one=client('alice',a,async (...args)=>{
    const response=await api.fetch(...args);
    if(dropOnce&&args[1].method==='PUT'){dropOnce=false;throw new TypeError('lost receipt');}
    return response;
  });
  const two=client('alice',b,api.fetch);
  a.edit(key,{trip:t});await one.sync();await two.sync();
  b.edit(key,{trip:{...t,title:'云端版本',version:2}});await two.sync();
  a.edit(key,{trip:{...t,title:'离线编辑',version:2}});
  dropOnce=true;assert.equal((await one.sync()).ok,false);
  assert.equal((await one.sync()).state,'conflict');await two.sync();
  assert.deepEqual(a.docs,b.docs);assert.equal(Object.keys(a.docs).length,2);
  assert.equal(a.docs[key].trip.title,'云端版本');
  assert.ok(Object.values(a.docs).some(d=>d.trip.title==='离线编辑（本机修改副本）'));
});

test('a local write occurring during a remote read survives and is re-compared with the right ancestor',async()=>{
  const api=service(),a=device(),b=device(),t=trip(),key='trip:'+t.id;
  let afterGet;
  const one=client('alice',a,async (...args)=>{
    const r=await api.fetch(...args);if(afterGet&&args[1].method==='GET'){const fn=afterGet;afterGet=null;fn();}return r;
  });
  const two=client('alice',b,api.fetch);
  a.edit(key,{trip:t});await one.sync();await two.sync();
  b.edit(key,{trip:{...t,title:'远端变动',version:2}});await two.sync();
  afterGet=()=>a.edit(key,{trip:{...t,title:'仍在编辑',version:2}});
  assert.equal((await one.sync()).state,'conflict');
  assert.ok(Object.values(a.docs).some(d=>d.trip.title==='仍在编辑（本机修改副本）'));
  assert.equal(a.docs[key].trip.title,'远端变动');
});

test('explicit guest import resolves colliding trip IDs, keeps conversation and preference ownership, and is repeatable',async()=>{
  const t=trip(),key='trip:'+t.id,c=thread(t);
  const g={[key]:{trip:t},['thread:'+c.id]:c,preferences:profile([pref('p1',{type:'trip',trip_id:t.id})])};
  const ours={[key]:{trip:{...t,title:'账号原来的行程',version:2}}};
  const api=service(),guest=device(g),account=device(ours),w=client('alice',account,api.fetch,{guestAdapter:guest});
  assert.equal((await w.importGuest()).count,3);
  const copy=Object.values(account.docs).find(d=>d.trip?.title.includes('游客导入')).trip;
  assert.equal(account.docs['thread:'+c.id].tripId,copy.id);
  assert.equal(account.docs.preferences.items[0].scope.trip_id,copy.id);
  assert.deepEqual(guest.docs,g);
  account.edit('trip:'+copy.id,{trip:{...copy,title:'账号内继续编辑的副本',version:2}});
  assert.equal((await w.importGuest()).count,0);
  assert.equal(Object.keys(account.docs).length,4);
  assert.equal(account.docs[key].trip.title,'账号原来的行程');
});

test('simultaneous preference additions merge and a forgotten preference cannot be revived by an offline device',()=>{
  const old=pref('p1'),local=profile([{...old,active:false,status:'forgotten',updated_at:2},pref('p2')],[{id:'p1',source_id:'s1',revision:2}]);
  const remote=profile([old,pref('p3')]);
  const result=reconcileWorkspace({preferences:profile([old])},{preferences:local},{preferences:remote});
  assert.deepEqual(result.conflicts,[]);assert.equal(isWorkspaceDocument('preferences',result.merged.preferences),true);
  assert.deepEqual(result.merged.preferences.items.filter(p=>p.active).map(p=>p.id).sort(),['p2','p3']);
  assert.equal(result.merged.preferences.items.find(p=>p.id==='p1').active,false);
  assert.deepEqual(mergePreferences(local,result.merged.preferences),result.merged.preferences);
});

test('another signed-in identity cannot be used by a stale tab to send its saved documents',async()=>{
  const a=device(),t=trip(),key='trip:'+t.id;a.edit(key,{trip:t});
  let called=0,unauthorized=0;
  const w=client('alice',a,async (url,opts)=>{called++;assert.equal(opts.headers['X-Workspace-Account'],'alice');return Response.json({}, {status:401});},
    {onUnauthorized:()=>unauthorized++});
  assert.equal((await w.sync()).state,'signed-out');await w.sync();
  assert.equal(called,1);assert.equal(unauthorized,1);assert.deepEqual(a.docs[key],{trip:t});
});

test('an unchanged imported guest record cannot resurrect a subsequently removed account copy',()=>{
  const t=trip(),key='trip:'+t.id;
  const first=guestImportPlan({[key]:{trip:t}},{});
  assert.deepEqual(guestImportPlan({[key]:{trip:t}},{},first.imports).changes,{});
});

test('large imports use bounded CAS batches and unrelated documents still synchronize when one transcript is oversized',async()=>{
  const api=service(),account=device(),guest=device(),t=trip(),input={};
  for(let i=0;i<7;i++){
    const c={...thread(t),id:'large-'+i,title:'访谈 '+i};
    c.messages=[{id:'u',role:'user',content:'abc'.repeat(i===6?335000:220000)}];
    input['thread:'+c.id]=c;
    guest.edit('thread:'+c.id,c);
  }
  const w=client('a',account,api.fetch,{guestAdapter:guest});
  const result=await w.importGuest();
  assert.equal(result.ok,false);assert.equal(result.state,'error');assert.match(result.message,/访谈 6.*960 KiB/);
  assert.equal(Object.keys(api.users.get('a').documents).length,6);
  assert.equal(api.requests.filter(([,method])=>method==='PUT').length,2);
  assert.deepEqual(account.docs,input);assert.deepEqual(guest.docs,input);
  const small={...input['thread:large-6'],messages:[{id:'u',role:'user',content:'已精简'}]};
  account.edit('thread:large-6',small);
  assert.equal((await w.sync()).state,'synced');
  assert.equal(Object.keys(api.users.get('a').documents).length,7);
});

test('acknowledging a conflict clears the notice and keeps both the cloud and local edit after restart',async()=>{
  const api=service(),a=device(),b=device(),t=trip(),key='trip:'+t.id;
  const one=client('owner',a,api.fetch),two=client('owner',b,api.fetch);
  a.edit(key,{trip:t});await one.sync();await two.sync();
  a.edit(key,{trip:{...t,title:'先保存的修改',version:2}});await one.sync();
  b.edit(key,{trip:{...t,title:'后联网的修改',version:2}});await two.sync();
  assert.equal(two.status.state,'conflict');
  assert.equal((await two.acknowledgeConflicts()).state,'synced');
  const reopened=client('owner',b,api.fetch);
  assert.equal((await reopened.sync()).state,'synced');
  assert.equal(Object.keys(b.docs).length,2);
});

test('conflicting deletion and offline edit retain a recoverable trip without reviving the deleted original',()=>{
  const t=trip(),key='trip:'+t.id,base={[key]:{trip:t}},ours={[key]:{trip:{...t,title:'草稿',version:2}}};
  const result=reconcileWorkspace(base,ours,{});
  assert.equal(result.merged[key],undefined);
  assert.equal(Object.values(result.merged)[0].trip.title,'草稿（本机修改副本）');
  const preserveRemote=reconcileWorkspace(base,{},ours);
  assert.deepEqual(preserveRemote.merged,ours);
});
