const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/e03/planning';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await context.newPage();p.setDefaultTimeout(30000);const errors=[],responses=[];
  p.on('pageerror',err=>errors.push(err.message));p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{responses.push((await r.text()).trim().split('\n').map(s=>JSON.parse(s)));fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}});
  await p.goto(base);
  const created=await p.evaluate(async()=>{
   const {createTrip,placeReference}=await import('/demo/trip.js');const trip=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-15',dayEnd:1200});
   for(const [i,name] of ['鹤鸣茶社','武侯祠','宽窄巷子','成都博物馆'].entries()){
    const r=await(await fetch('/api/places/search?'+new URLSearchParams({city:'成都',q:name}))).json();
    const candidate=r.candidates.find(p=>p.name===name||p.name===name+'景区')||r.candidates.find(p=>/风景|博物馆|茶艺/.test(p.category||''));if(!candidate)throw Error('missing '+name);
    const ref=placeReference(candidate,'成都');trip.place_refs[ref.id]=ref;trip.activities.push({id:'test-stop-'+i,place:ref.id,day:1,duration:60,travel_mode:'walking',...(i===0?{locked:true,fixed:540}:{})});
    await new Promise(r=>setTimeout(r,750));
   }
   localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));return trip;
  });
  fs.writeFileSync(dir+'/original.json',JSON.stringify(created,null,2));await p.reload();await p.locator('.bottom-nav').getByRole('button',{name:'今日',exact:true}).click();
  await p.waitForFunction(()=>document.querySelectorAll('.transport-menu summary').length===3&&[...document.querySelectorAll('.transport-menu summary')].every(x=>x.textContent.includes('分钟')),null,{timeout:65000});
  await p.screenshot({path:dir+'/01-before.png'});
  const saved=()=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  const ask=async q=>{await p.locator('.chat-compose input').fill(q);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());};
  await ask('帮我优化第一天排的各个景点顺序，保留全部景点和停留时间。');await p.locator('[data-assistant-accept]').waitFor();
  assert.deepEqual(await saved(),created);await p.screenshot({path:dir+'/02-proposal.png'});
  // Simulated quota failure must not change the official trip or publish success.
  await p.evaluate(()=>{window.realSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='manxing-trips-v2')throw new DOMException('full','QuotaExceededError');return window.realSet.call(this,k,v);};});
  await p.locator('[data-assistant-accept]').click();await p.getByRole('button',{name:'接受并更新行程',exact:true}).waitFor();assert.deepEqual(await saved(),created);
  await p.evaluate(()=>Storage.prototype.setItem=window.realSet);
  await p.locator('[data-assistant-accept]').click();await p.getByRole('button',{name:'已保存到行程',exact:true}).waitFor({timeout:30000});
  const accepted=await saved();assert.equal(accepted.version,created.version+1);assert.deepEqual(accepted.activities.map(a=>a.id).sort(),created.activities.map(a=>a.id).sort());assert.deepEqual(accepted.activities[0],created.activities[0]);assert.notDeepEqual(accepted.activities.map(a=>a.id),created.activities.map(a=>a.id));
  await p.getByRole('button',{name:'收起旅行助手'}).click();await p.locator('.bottom-nav').getByRole('button',{name:'今日',exact:true}).click();await p.screenshot({path:dir+'/03-accepted.png'});
  await p.reload();await p.locator('.bottom-nav').getByRole('button',{name:'今日',exact:true}).click();assert.deepEqual((await saved()).activities,accepted.activities);await p.screenshot({path:dir+'/04-reloaded.png'});
  await p.locator('[data-action=undo]').first().click();await p.waitForFunction(v=>JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id].version===v,accepted.version+1);assert.deepEqual((await saved()).activities,created.activities);await p.screenshot({path:dir+'/05-undone.png'});
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await ask('把宽窄巷子的停留改为90分钟，其他活动顺序和时长保留。');
  const last=p.locator('.place-chat-message.assistant').last();await last.locator('[data-assistant-accept]').waitFor();await p.screenshot({path:dir+'/06-duration.png'});await last.locator('[data-assistant-accept]').click();await last.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();
  const duration=await saved();assert.equal(duration.activities.find(a=>a.id==='test-stop-2').duration,90);assert.deepEqual(duration.activities.filter(a=>a.id!=='test-stop-2'),created.activities.filter(a=>a.id!=='test-stop-2'));
  fs.writeFileSync(dir+'/results.json',JSON.stringify({real_model:true,real_amap:true,checks:['all four DAY1 stops','fixed retained','no mutation before accept','quota rollback','actual save','reload','undo','change duration'],before:created,accepted,duration,errors},null,2));assert.deepEqual(errors,[]);console.log('E03 real planning checks passed');
 }catch(err){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw err;}finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
