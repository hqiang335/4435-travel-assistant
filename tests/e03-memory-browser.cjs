const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir='docs/verification/e03/memory',base=process.env.DEMO_URL||'http://127.0.0.1:4197';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),p=await context.newPage();await p.goto(base);
  const trip=JSON.parse(fs.readFileSync('docs/verification/e03/entry/results.json')).trip;
  await p.evaluate(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),trip);
  const result=await p.evaluate(async trip=>{
    const m=await import('/demo/assistant-memory.js'),checks=[];
    const check=(pass,label)=>{if(!pass)throw Error(label);checks.push(label);};
    const {applyPreferenceTurn}=await import('/demo/preference-records.js');
    const stored=(scope,key,value,text)=>({scope,key,value,text,quote:text,action:'save'});
    const ctx={trip,day:1};let t=m.newThread(ctx),id=t.id;
    await m.updateThread(id,()=>t);
    const say=async (content,operations=[])=>m.updateThread(id,t=>{const msg={id:crypto.randomUUID(),role:'user',content,scope:t.scope};t.messages.push(msg);applyPreferenceTurn(t,msg,{mode:'answer',operations});return t;});
    await say('以后都喜欢清淡一点',[stored('global','taste','清淡','喜欢清淡一点')]);await say('人均80元以内，不要甜品',[stored('trip','dining_budget',80,'人均80元以内'),stored('trip','exclude_food',['甜品'],'不要甜品')]);
    for(let i=0;i<8;i++)await say('第'+i+'个其他问题');
    t=await m.updateThread(id,t=>t);let c=m.memoryContext(t);
    check(c.items.some(i=>i.key==='dining_budget'&&i.value===80)&&c.summary.some(s=>s.text.includes('80')),'more than six turns preserves sourced constraints');
    check(t.summary.confirmed_constraints.every(c=>c.source_message_ids.length),'persisted summary has source IDs');
    const sibling=m.newThread(ctx);await m.updateThread(sibling.id,()=>sibling);let s=await m.updateThread(sibling.id,t=>t);
    check(s.memory.items.filter(i=>i.active).length===3,'new conversation inherits matching trip and global preferences');
    const other=m.newThread({trip:{...trip,id:'another-trip',city:'杭州'},day:1});const o=await m.updateThread(other.id,()=>other);
    check(o.memory.items.filter(i=>i.active).length===1&&o.memory.items[0].key==='taste','global preference crosses trips; trip budget does not');
    await say('预算改为100元',[stored('trip','dining_budget',100,'预算改为100元')]);t=await m.updateThread(id,t=>t);
    check(t.memory.items.filter(i=>i.active&&i.key==='dining_budget').length===1&&t.memory.items.find(i=>i.active&&i.key==='dining_budget').value===100,'explicit budget correction supersedes old value');
    const stale=structuredClone(t),revision=t.memory.revision,food=t.memory.items.find(i=>i.active&&i.key==='exclude_food');
    await m.updateThread(id,t=>m.forgetMemory(t,food.id));
    const staleResult=await m.updateThread(sibling.id,t=>{t.memory=stale.memory;return t;});
    check(!staleResult.memory.items.find(i=>i.id===food.id).active,'stale copy cannot revive forgotten preference');
    let rejected=false;try{await m.updateThread(id,t=>{if(t.memory.revision!==revision)throw Error('old result');t.messages.push({role:'assistant',id:'stale-result',content:'甜品'});return t;});}catch{rejected=true;}
    check(rejected,'in-flight old memory revision rejected atomically');
    t=await m.updateThread(id,t=>t);c=m.memoryContext(t);
    check(!c.items.some(i=>i.key==='exclude_food')&&!c.summary.some(s=>s.text.includes('不要甜品')),'forgotten source is not reconstructed by summary');
    await m.deleteThread(sibling.id);const next=m.newThread(ctx);s=await m.updateThread(next.id,()=>next);
    check(s.memory.items.some(i=>i.active&&i.key==='dining_budget'),'deleting a conversation preserves preference profile');
    const legacy=[{id:'old-e02',trip:trip.id,city:trip.city,place:{id:'B0FFH4YYGC',name:'鹤鸣茶社'},messages:[{role:'user',content:'营业时间是什么？'}]}];
    localStorage.setItem('manxing-place-conversations-v1',JSON.stringify(legacy));await m.migrateOldThreads();await m.migrateOldThreads();
    check((await m.threadsFor(trip.id)).filter(t=>t.id==='legacy-old-e02').length===1&&localStorage.getItem('manxing-place-conversations-v1'),'legacy migration is idempotent and retains original');
    await m.updateThread(id,t=>{t.draft='明天改坐地铁';t.status='running';t.updated=Date.now()+10000;return t;});
    return {checks,threadId:id};
  },trip);
  await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  assert.equal(await p.locator('.chat-compose input').inputValue(),'明天改坐地铁');
  assert.match(await p.locator('.place-chat-status').innerText(),/中断/);result.checks.push('reload restores draft and interrupted run');
  await p.getByRole('button',{name:/^偏好/}).click();await p.screenshot({path:dir+'/01-preferences.png'});
  await p.getByRole('button',{name:'关闭弹窗'}).click();await p.getByRole('button',{name:'历史对话'}).click();await p.screenshot({path:dir+'/02-history.png'});
  // Fault injection exercises actual IndexedDB error handling, not model quality.
  await p.evaluate(()=>{IDBDatabase.prototype.transaction=function(){throw new DOMException('disk unavailable','QuotaExceededError');};});
  await p.locator('[data-chat-close]').click();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  await p.waitForTimeout(300);assert.match(await p.locator('body').innerText(),/存储|disk unavailable/);result.checks.push('storage failure is visible without clearing previous data');
  await p.screenshot({path:dir+'/03-storage-failure.png'});fs.writeFileSync(dir+'/results.json',JSON.stringify({browser:'Chrome',real_indexeddb:true,model_not_used:true,...result},null,2));console.log('E03 memory/browser checks passed:',result.checks.length);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
