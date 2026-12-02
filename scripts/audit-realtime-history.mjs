// Real Chrome + IndexedDB. The delayed cursor and read error below are explicit
// fault injection; no model/provider result or account sync is simulated here.
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const exec=promisify(execFile),session=process.env.BROWSER_SESSION||'realtime-history-audit';
if(!/^realtime-[a-z0-9-]+$/.test(session))throw Error('Use an isolated realtime-* session');
const base=process.env.DEMO_URL||'http://127.0.0.1:48624';
if(!['127.0.0.1','localhost'].includes(new URL(base).hostname))throw Error('Local QA only');
const out=resolve(process.env.EVIDENCE_DIR||'evidence/assistant-recovery/realtime-2026-12-02');await mkdir(out,{recursive:true});
const browser=async(...args)=>(await exec('agent-browser',['--session',session,...args],{maxBuffer:3_000_000})).stdout.trim();
const evaluate=async code=>JSON.parse(await browser('eval','-b',Buffer.from(code).toString('base64')));
const until=predicate=>evaluate(`(async()=>{for(let i=0;i<150;i++){if(${predicate})return true;await new Promise(r=>setTimeout(r,30));}throw Error('UI did not settle');})()`);
const click=selector=>browser('click',selector);
const checks=[],check=(name,ok)=>{assert.ok(ok,name);checks.push(name);console.log('✓ '+name);};
const shot=async name=>{await browser('screenshot',resolve(out,name+'.png'));};
await browser('open',base);
try{
  const seed=await evaluate(`(async()=>{
    const {createTrip}=await import('/demo/trip.js'),s=await import('/demo/trip-store.js'),m=await import('/demo/assistant-memory.js');
    const trips=['成都','广州'].map((city,i)=>createTrip({city,startDate:'2026-12-0'+(2+i),endDate:'2026-12-0'+(2+i)}));
    for(const trip of trips)s.writeSavedTrip(localStorage,trip,null);
    const threads=[];
    for(const [i,trip] of trips.entries()){
      const t=m.newThread({trip},{type:'day',day:1});t.title=trip.city+'的票价对话';t.messages=[{id:crypto.randomUUID(),role:'user',content:t.title}];
      await m.updateThread(t.id,()=>t);threads.push(t);
    }
    const empty=m.newThread({trip:trips[0]},{type:'day',day:1});empty.openedByBrowsing=true;await m.updateThread(empty.id,()=>empty);
    const explicit=m.newThread({trip:trips[0]},{type:'day',day:1});await m.updateThread(explicit.id,()=>explicit);
    const a=await m.conversationIndex({currentId:empty.id}),b=await m.conversationIndex({currentId:threads[1].id});
    return {trips,threads,empty:empty.id,explicit:explicit.id,consistent:!a.some(t=>t.id===empty.id)&&!b.some(t=>t.id===empty.id),explicitKept:a.some(t=>t.id===explicit.id)};
  })()`);
  check('automatic empty rows have one visibility rule across trips',seed.consistent);
  check('explicit new empty conversations remain accessible',seed.explicitKept);
  await browser('reload');await click('[aria-label="打开旅行助手"]');
  await until('!!document.querySelector("[data-chat-history]")&&!document.querySelector(".travel-chat[inert]")');
  await browser('fill','[name=question]','广州未发送草稿');await click('[data-chat-history]');
  await until(`!!document.querySelector('[data-chat-thread="${seed.threads[0].id}"]')`);
  check('history names its account-wide scope instead of the current discussion day',await evaluate('!!document.querySelector(".assistant-history-context")&&!document.querySelector("[data-chat-scope]")'));
  check('both trips remain in the directory',await evaluate(`!!document.querySelector('[data-chat-thread="${seed.threads[1].id}"]')`));
  await shot('history-desktop');
  await click(`[data-chat-thread="${seed.threads[0].id}"]`);await until('!!document.querySelector("#modal[open] [data-archive-resume]")&&!document.querySelector("#modal").inert');
  check('reading another trip does not change the active trip',await evaluate(`JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id===${JSON.stringify(seed.trips[1].id)}`));
  await click('[data-archive-resume]');await until(`JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id===${JSON.stringify(seed.trips[0].id)}&&!!document.querySelector('[name=question]')&&!document.querySelector('.travel-chat[inert]')`);
  check('resume returns to the original owning trip',true);
  const draft=await evaluate(`(async()=>{const m=await import('/demo/assistant-memory.js');return (await m.readConversation(${JSON.stringify(seed.threads[1].id)})).draft;})()`);
  check('switching and resuming preserve the other trip draft',draft==='广州未发送草稿');
  await click('[data-chat-history]');await until('!!document.querySelector(".assistant-history-list .history-row")');
  await click(`[data-chat-delete="${seed.explicit}"]`);await until(`!document.querySelector('[data-chat-thread="${seed.explicit}"]')`);
  check('deleting a conversation updates the index without deleting its trip',await evaluate(`!!JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[${JSON.stringify(seed.trips[0].id)}]`));
  await click('[data-chat-history]');
  const race=await evaluate(`(async()=>{
    const open=IDBObjectStore.prototype.openCursor;let capture=true;
    IDBObjectStore.prototype.openCursor=function(...args){const req=open.apply(this,args);if(!capture||this.name!=='threads')return req;capture=false;Object.defineProperty(req,'onsuccess',{set(handler){req.addEventListener('success',event=>{if(req.result)handler(event);else {window.releaseOldHistory=()=>handler(event);window.historyHeld=true;}})}});return req;};
    const until=async test=>{for(let i=0;i<150&&!test();i++)await new Promise(r=>setTimeout(r,20));if(!test())throw Error('cursor did not settle');};
    try{
      document.querySelector('[data-chat-history]').click();await until(()=>window.historyHeld);
      const m=await import('/demo/assistant-memory.js'),lib=JSON.parse(localStorage.getItem('manxing-trips-v2')),trip=lib.trips[lib.active_id],t=m.newThread({trip},{type:'day',day:1});t.draft='延迟读取之后新增的草稿';await m.updateThread(t.id,()=>t);
      document.querySelector('[data-chat-history]').click();document.querySelector('[data-chat-history]').click();const visible=()=>!!document.querySelector('[data-chat-thread="'+t.id+'"]');await until(visible);
      window.releaseOldHistory();await new Promise(r=>setTimeout(r,30));return visible();
    }finally{IDBObjectStore.prototype.openCursor=open;}
  })()`);
  check('a delayed older cursor cannot erase the newer directory',race);
  await click('[data-chat-history]');
  await evaluate(`(()=>{const open=IDBObjectStore.prototype.openCursor;IDBObjectStore.prototype.openCursor=function(...args){IDBObjectStore.prototype.openCursor=open;throw Error('injected history read failure');};return true;})()`);
  await click('[data-chat-history]');await until('!!document.querySelector("[data-chat-history-retry]")');
  check('read errors expose recovery instead of claiming no history',await evaluate('document.querySelector(".assistant-history-list").textContent.includes("已保存的对话仍保留")'));
  await click('[data-chat-history-retry]');await until('!document.querySelector("[data-chat-history-retry]")&&!!document.querySelector(".history-row")');
  check('retry restores real saved conversations',true);
  await browser('reload');await click('[aria-label="打开旅行助手"]');await until('!!document.querySelector("[data-chat-history]")');await click('[data-chat-history]');
  await until(`!!document.querySelector('[data-chat-thread="${seed.threads[1].id}"]')`);check('refresh retains conversations across trips',true);
  await evaluate(`(async()=>{const m=await import('/demo/assistant-memory.js'),d=await import('/demo/workspace-documents.js');const previous=await m.readConversation(${JSON.stringify(seed.threads[1].id)}),doc=d.threadDocument(previous);doc.title='同步恢复的广州对话';doc.messages.push({id:crypto.randomUUID(),role:'assistant',content:'同步文档恢复的测试消息'});await m.updateThread(doc.id,()=>d.restoreThread(doc,previous));return true;})()`);
  await click('[data-chat-history]');await click('[data-chat-history]');
  await until('document.querySelector(".assistant-history-list")?.textContent.includes("同步恢复的广州对话")');
  check('a restored sync document remains visible under its owning trip (local document replay)',true);
  const partition=await evaluate(`(async()=>{const c=await import('/demo/workspace-context.js'),m=await import('/demo/assistant-memory.js'),old=c.workspaceAccount();try{c.selectWorkspaceAccount('history-qa-isolated-'+crypto.randomUUID());return (await m.conversationIndex()).length===0;}finally{c.selectWorkspaceAccount(old);}})()`);
  check('another account partition cannot read guest conversations',partition);
  await browser('set','viewport','390','844');
  await until('innerWidth===390');await shot('history-mobile');
  check('mobile history has no horizontal overflow',await evaluate('document.documentElement.scrollWidth<=innerWidth+1'));
  await writeFile(resolve(out,'history-browser-report.json'),JSON.stringify({mode:'Real Chrome UI and IndexedDB; generated trips; controlled cursor delay and read-error fault injection; local partition isolation, not a live cloud-sync claim',checks,tripIds:seed.trips.map(t=>t.id)},null,2)+'\n');
}finally{await browser('close');}
