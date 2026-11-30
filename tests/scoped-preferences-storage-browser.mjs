import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const base=process.env.DEMO_URL||'http://127.0.0.1:4174',dir=process.env.EVIDENCE_DIR;
const ctx=await browser.newContext({serviceWorkers:'block'}),a=await ctx.newPage(),b=await ctx.newPage();
const checks=[];
function check(ok,title){assert.ok(ok,title);checks.push(title);console.log(title);}
try{
  // Seed a v1 profile as it looked before this change, then use the real app module in two tabs.
  await a.goto(base+'/demo/assets/park.svg');
  await a.evaluate(async()=>{
    const raw=await new Promise((resolve,reject)=>{const req=indexedDB.open('manxing-assistant-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('threads',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=reject;});
    const item=(id,key,value,scope)=>({id,key,value,text:'在这个城市偏爱江南园林。我以后更喜欢清淡。',source_id:'u-old',scope,active:true,updated_at:10,revision:1});
    const local=item('city-old','interest','江南园林',{type:'city',city:'苏州'}),global=item('taste-old','taste','清淡',{type:'global'});
    await new Promise((resolve,reject)=>{const tx=raw.transaction('threads','readwrite'),store=tx.objectStore('threads');
      store.put({id:'legacy-thread',tripId:'a',city:'苏州',scope:{type:'day',day:1},messages:[{id:'u-old',role:'user',content:local.text}],
        events:[],memory:{items:[local,global],revision:2,tombstones:[]}});
      store.put({id:'__preference_profile__',items:[local,global],revision:2,tombstones:[]});tx.oncomplete=resolve;tx.onerror=reject;
    });raw.close();
  });
  await b.goto(base+'/demo/assets/park.svg');
  const state=(page,id)=>page.evaluate(async id=>{
    const m=await import('/demo/assistant-memory.js'),trip={id,city:'苏州',party:2};
    const thread=await m.updateThread('thread-'+id,t=>t||{...m.newThread({trip,day:1}),id:'thread-'+id});
    return m.memoryContext(thread);
  },id);
  const one=await state(a,'a'),two=await state(b,'b');
  check(one.items.some(i=>i.id==='city-old'&&i.scope.trip_id==='a')&&!two.items.some(i=>i.id==='city-old'),'旧城市要求迁移回原旅行，同城行程隔离');
  check(two.items.find(i=>i.id==='taste-old').text==='口味 · 清淡','旧长期条目不夹带同一句的当次内容');
  const change=(page,trip,scope,edit)=>page.evaluate(async({id,scope,edit})=>{
    const {preferenceSettings}=await import('/demo/assistant-memory.js');
    return preferenceSettings({id,city:'苏州'},scope,edit);
  },{id:trip,scope,edit});
  await change(b,'b','trip',{action:'save',text:'这趟想去夜市'});
  check((await state(a,'a')).revision===one.revision,'另一行程的局部变化不会作废此次提案的版本');
  const first=(await change(a,'a','global',{action:'save',text:'住酒店喜欢园景房'})).find(i=>i.text.includes('园景房'));
  const before=await state(b,'b');
  await change(a,'a','global',{action:'save',id:first.id,revision:first.revision,text:'住酒店偏爱安静的内院'});
  await assert.rejects(change(b,'b','global',{action:'save',id:first.id,revision:first.revision,text:'旧标签中的意见'}),/已在另一处修改/);
  const newer=await state(b,'b');
  check(newer.revision>before.revision&&newer.items.some(i=>i.text==='住酒店偏爱安静的内院')&&!newer.items.some(i=>i.text.includes('园景房')),'跨标签并发编辑拒绝过期版本');
  const response=await b.evaluate(async old=>{
    const m=await import('/demo/assistant-memory.js');
    try{await m.updateThread('thread-b',t=>{if(t.memory.revision!==old)throw Error('stale');t.messages.push({id:'stale',role:'assistant',content:'old'});return t;});return false;}
    catch{return !(await m.threadsFor('b')).find(t=>t.id==='thread-b').messages.some(m=>m.id==='stale');}
  },before.revision);
  check(response,'延迟旧回答不能覆盖新偏好');
  const offline=await change(a,'a','trip',{action:'save',text:'上午参观园林'});
  await ctx.setOffline(true);
  const active=offline.find(r=>r.text==='上午参观园林');
  await change(a,'a','trip',{id:active.id,revision:active.revision,text:'午后参观园林',action:'save'});
  check((await change(a,'a','trip')).some(r=>r.text==='午后参观园林'),'离线可以手动编辑并读回');
  await ctx.setOffline(false);
  const failed=await a.evaluate(async()=>{
    const m=await import('/demo/assistant-memory.js');
    const trip={id:'a',city:'苏州'},before=await m.preferenceSettings(trip,'trip');
    const save=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(){throw new DOMException('空间不足','QuotaExceededError');};
    try{await m.preferenceSettings(trip,'trip',{action:'save',text:'写入失败的条目'});return false;}
    catch{IDBObjectStore.prototype.put=save;return JSON.stringify(before)===JSON.stringify(await m.preferenceSettings(trip,'trip'));}
    finally{IDBObjectStore.prototype.put=save;}
  });
  check(failed,'模拟写盘失败时原有数据完整');
  if(dir){await mkdir(dir,{recursive:true});await writeFile(join(dir,'storage-checks.json'),JSON.stringify({storage:'真实 Chrome IndexedDB 双标签，旧数据与故障为受控输入',checks},null,2)+'\n');}
}finally{await browser.close();}
