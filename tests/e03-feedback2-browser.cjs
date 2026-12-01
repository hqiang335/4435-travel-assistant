const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir='docs/verification/e03/feedback2',base=process.env.DEMO_URL||'http://127.0.0.1:4197';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await context.newPage();p.setDefaultTimeout(30000);const errors=[],responses=[],checks=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{responses.push((await r.text()).trim().split('\n').map(s=>JSON.parse(s)));fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}});
  await p.goto(base);
  const places=JSON.parse(fs.readFileSync(dir+'/places.json'));
  const spring=await(await p.request.get(base+'/api/places/search?'+new URLSearchParams({city:'成都',q:'春熙路步行街'}))).json();places.spring=spring.candidates.find(p=>p.name==='春熙路步行街');assert.ok(places.spring);
  const original=await p.evaluate(async places=>{
   const {createTrip,placeReference}=await import('/demo/trip.js');const trip=createTrip({city:'成都',startDate:'2026-11-15',endDate:'2026-11-15',dayEnd:1260});
   for(const [i,key] of ['B001C7YCM4','B001C7X8QA','B0FFH4YYGC','spring','B0FFF6X49V'].entries()){
    const ref=placeReference(places[key],trip.city);trip.place_refs[ref.id]=ref;trip.activities.push({id:'f2-'+i,place:ref.id,day:1,duration:60,travel_mode:'walking',...(i===2?{parent_activity_id:'f2-1'}:{})});
   }
   localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));return trip;
  },places);fs.writeFileSync(dir+'/original.json',JSON.stringify(original,null,2));await p.reload();
  const saved=()=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
  const ask=async question=>{await p.locator('.chat-compose input').fill(question);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());console.log('Answered: '+question);return p.locator('.place-chat-message.assistant').last();};
  const accept=async last=>{await last.locator('[data-assistant-accept]').waitFor();await last.locator('[data-assistant-accept]').click();await last.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();return saved();};
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  let last=await ask('想去方所书店，帮我安排一下');assert.doesNotMatch(await last.innerText(),/预约点附近|推荐的 大慈寺/);await p.screenshot({path:dir+'/01-named-add-proposal.png'});
  let added=await accept(last),book=added.activities.find(a=>added.place_refs[a.place].providerId==='B0FFGHAK5B');assert.ok(book);assert.equal(book.parent_activity_id,'f2-4');assert.equal(added.activities.length,original.activities.length+1);checks.push('named bookstore is the actual added POI, grouped under Taikoo Li');
  last=await ask('我想要第一站是春熙路');await p.screenshot({path:dir+'/02-first-stop-proposal.png'});const ordered=await accept(last);assert.equal(ordered.activities[0].id,'f2-3');assert.equal(ordered.activities[ordered.activities.findIndex(a=>a.id==='f2-4')+1].id,book.id);checks.push('requested first stop and both scenic groups preserved on accept');
  await p.reload();await p.getByRole('button',{name:'今日',exact:true}).click();await p.waitForFunction(()=>{const t=document.querySelector('#app').textContent;return document.querySelector('.transport-menu summary')?.textContent.includes('分钟')&&!t.includes('时间待定');},null,{timeout:65000});await p.locator('[data-scenic-group="f2-4"]').scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/03-saved-hierarchy.png'});assert.equal((await saved()).activities[0].id,'f2-3');checks.push('reload keeps bookstore hierarchy and first stop');
  await p.getByRole('button',{name:'地图',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('.map-pin.child-pin').length===2,null,{timeout:45000});await p.screenshot({path:dir+'/04-map-hierarchy.png'});checks.push('map uses the same child markers');
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();last=await ask('再优化一下当天行程，保留所有地点和前面的要求');
  const again=responses.at(-1).find(e=>e.type==='result').result,proposal=again.blocks.find(b=>b.type==='proposal')?.proposal;if(proposal)assert.equal(proposal.next.activities[0].id,'f2-3');else assert.match(again.answer,/比较顺路|暂不调整/);checks.push('later optimization keeps remembered first-stop constraint');
  // Same real POI evidence, a separate browser store: exercise manual search/add too.
  const manual=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const mp=await manual.newPage();await mp.goto(base);await mp.evaluate(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),original);await mp.reload();
  await mp.getByRole('button',{name:'地点',exact:true}).click();await mp.locator('#search').fill('方所书店');await mp.locator('#search-form button').click();await mp.locator('[data-place="amap-B0FFGHAK5B"] .place-info').click();await mp.locator('#modal').getByRole('button',{name:'排入行程',exact:true}).click();assert.match(await mp.locator('.add-placement').innerText(),/成都太古里/);await mp.screenshot({path:dir+'/05-manual-placement.png'});await mp.getByRole('button',{name:'确认排入',exact:true}).click();await mp.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2')),t=l.trips[l.active_id];return t.activities.some(a=>a.parent_activity_id==='f2-4');},null,{timeout:65000});checks.push('manual search/add uses the same Taikoo Li containment');
  // Reproduce an older saved plan: the bookstore was a separate top-level stop.
  const flat=structuredClone(added);delete flat.activities.find(a=>a.id===book.id).parent_activity_id;
  await p.evaluate(trip=>{localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));},flat);await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  last=await ask('帮我优化 DAY1，第一站是春熙路，保留所有景点和停留。');await p.screenshot({path:dir+'/06-legacy-flat-repair.png'});const repaired=await accept(last);
  assert.equal(repaired.activities[0].id,'f2-3');assert.equal(repaired.activities.find(a=>a.id===book.id).parent_activity_id,'f2-4');checks.push('legacy flat bookstore is regrouped by optimization and saved');
  fs.writeFileSync(dir+'/browser-results.json',JSON.stringify({runtime:base,real_model:true,real_amap:true,checks,added,ordered,repaired,errors},null,2));assert.deepEqual(errors,[]);console.log('Feedback 2 live flow passed');
 }catch(e){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
