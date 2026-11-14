const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir='docs/verification/e03/feedback',base=process.env.DEMO_URL||'http://127.0.0.1:4197';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await c.newPage();p.setDefaultTimeout(30000);const errors=[],responses=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{responses.push((await r.text()).trim().split('\n').map(s=>JSON.parse(s)));fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}});
  await p.goto(base);const original=await p.evaluate(async()=>{
   const {createTrip,placeReference}=await import('/demo/trip.js');const t=createTrip({city:'成都',startDate:'2026-11-15',endDate:'2026-11-16',dayEnd:1200});
   for(const [i,name] of ['宽窄巷子','人民公园','武侯祠','成都博物馆'].entries()){
    const d=await(await fetch('/api/places/search?'+new URLSearchParams({city:'成都',q:name}))).json(),p=d.candidates.find(p=>p.name===name||p.name===name+'景区')||d.candidates.find(p=>/风景|博物馆/.test(p.category));if(!p)throw Error(name);
    const r=placeReference(p,t.city);t.place_refs[r.id]=r;t.activities.push({id:'feedback-'+i,place:r.id,day:1,duration:60,travel_mode:'walking'});await new Promise(r=>setTimeout(r,750));
   }
   localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:t.id,trips:{[t.id]:t},undos:{}}));return t;
  });fs.writeFileSync(dir+'/original.json',JSON.stringify(original,null,2));await p.reload();
  const saved=()=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
  await p.getByRole('button',{name:'地点',exact:true}).click();await p.locator('#search').fill('鹤鸣茶社');await p.locator('#search-form button').click();await p.locator('[data-place="amap-B0FFH4YYGC"] .place-info').click();
  await p.locator('#modal').getByRole('button',{name:'排入行程',exact:true}).click();assert.match(await p.locator('.add-placement').innerText(),/人民公园/);await p.screenshot({path:dir+'/01-contained-add-preview.png'});
  await p.locator('#add-form [name=duration]').fill('45');await p.getByRole('button',{name:'确认排入',exact:true}).click();await p.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].activities.length===5;},null,{timeout:65000});
  await p.getByRole('button',{name:'今日',exact:true}).click();await p.locator('[data-scenic-group]').scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/02-grouped-today.png'});
  const added=await saved(),child=added.activities.find(a=>a.place==='amap-B0FFH4YYGC');assert.equal(child.parent_activity_id,'feedback-1');assert.equal(added.activities[2].id,child.id);assert.equal(added.activities[1].duration,60);assert.equal(child.duration,45);
  await p.reload();await p.getByRole('button',{name:'今日',exact:true}).click();assert.equal(await p.locator('[data-scenic-group]').count(),1);
  await p.getByRole('button',{name:'一键优化当天顺序'}).click();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});await p.locator('[data-assistant-accept]').waitFor({timeout:110000});await p.screenshot({path:dir+'/03-one-tap-proposal.png'});
  await p.locator('[data-assistant-accept]').click();await p.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();const optimized=await saved();const parentIndex=optimized.activities.findIndex(a=>a.id==='feedback-1');assert.equal(optimized.activities[parentIndex+1].id,child.id);assert.deepEqual(optimized.activities.map(a=>a.id).sort(),added.activities.map(a=>a.id).sort());
  await p.locator('[data-chat-close]').click();await p.getByRole('button',{name:'地图',exact:true}).click();await p.waitForFunction(()=>document.querySelector('.map-pin.child-pin'),null,{timeout:45000});await p.locator('[data-action=sheet][data-id=expanded]').click().catch(()=>{});await p.screenshot({path:dir+'/04-grouped-map.png'});
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  const ask=async(q)=>{await p.locator('.chat-compose input').fill(q);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:105000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());return p.locator('.place-chat-message.assistant').last();};
  let last=await ask('人民公园里面有哪些茶馆可以歇息？');const firstName=await last.locator('.assistant-place h3').first().innerText();
  last=await ask('第一个需要预约吗？');await p.screenshot({path:dir+'/05-booking-followup.png'});assert.doesNotMatch(await last.innerText(),/不属于.*范围|不在.*范畴|不在.*掌握/);
  const answer=responses.at(-1).find(x=>x.type==='result').result;assert.equal(answer.task.anchor,firstName);assert.ok(answer.observability.usage.web_calls>0);assert.ok(answer.observability.usage.model_calls>1);assert.ok(await last.locator('.assistant-contact').count()||answer.sources.length);
  fs.writeFileSync(dir+'/results.json',JSON.stringify({real_model:true,real_amap:true,checks:['contained add preview','automatic insertion after park','separate durations','hierarchy reload','one tap full DAY proposal','accepted group stays contiguous','hierarchical map pins','ordinal booking uses research'],original,added,optimized,booking:answer,errors},null,2));assert.deepEqual(errors,[]);console.log('Independent feedback fixes passed live');
 }catch(e){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
