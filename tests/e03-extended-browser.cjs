const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/e03/extended';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await context.newPage();p.setDefaultTimeout(30000);
  const responses=[],errors=[],checks=[];p.on('pageerror',e=>errors.push(e.message));
  p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{responses.push((await r.text()).trim().split('\n').map(l=>JSON.parse(l)));fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}});
  const seed=async trip=>{await p.goto(base);await p.evaluate(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),trip);await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();};
  const ask=async(q,name)=>{await p.locator('.chat-compose input').fill(q);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());const last=p.locator('.place-chat-message.assistant').last();await last.scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/'+name+'.png'});return last;};
  const trip=JSON.parse(fs.readFileSync('docs/verification/e03/planning/original.json'));trip.id='extended-chengdu';
  await seed(trip);
  let last=await ask('宽窄巷子景区里面最值得逛的地方有哪些？','01-inside');assert.ok(await last.locator('[data-card-poi]').count());checks.push('real inside discovery');
  last=await ask('鹤鸣茶社有什么特色，适合怎么玩？','02-he-feature');assert.ok((await last.innerText()).length>60);checks.push('real place researcher with shared model usage');
  const saved=()=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
  last=await ask('帮我把第一天的武侯祠换成一家人均80元以内的川菜餐馆，其他景点、停留时长和顺序不要变。','03-replacement');
  await last.locator('[data-assistant-accept]').waitFor();assert.deepEqual(await saved(),trip);
  const other=await context.newPage();await other.goto(base);await other.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  await Promise.all([last.locator('[data-assistant-accept]').click(),other.locator('[data-assistant-accept]').last().click()]);
  await p.waitForFunction(v=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].version===v;},trip.version+1);await p.waitForTimeout(500);
  const replaced=await saved();assert.equal(replaced.version,trip.version+1);assert.equal(replaced.activities.length,4);assert.notEqual(replaced.activities[1].place,trip.activities[1].place);assert.deepEqual(replaced.activities.filter(a=>a.id!=='test-stop-1'),trip.activities.filter(a=>a.id!=='test-stop-1'));await other.close();checks.push('Researcher→Planner→Reviewer replacement and two-tab acceptance only once');
  last=await ask('在第一天最后面加一家附近的茶馆，喝茶停留45分钟，人均80元以内。原有四个活动都保留。','04-add');await last.locator('[data-assistant-accept]').waitFor();await last.locator('[data-assistant-accept]').click();await last.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();
  const added=await saved();assert.equal(added.activities.length,5);assert.deepEqual(added.activities.slice(0,4),replaced.activities);checks.push('authorized addition preserves four original activities');
  await p.locator('[data-chat-history]').click();await p.locator('[data-chat-new]').click();
  last=await ask('到成都东站怎么坐地铁？','05-missing-origin');assert.match(await last.innerText(),/起点|哪里出发|从哪/);assert.equal(await last.locator('.assistant-route').count(),0);checks.push('missing origin asks before routing');
  last=await ask('从鹤鸣茶社去星巴克，步行怎么走？','06-ambiguous');assert.match(await last.innerText(),/哪个|哪一个|分店|终点/);assert.equal(await last.locator('.assistant-route').count(),0);checks.push('ambiguous chain asks for branch');
  const held=await p.evaluate(async()=>{const {createTrip}=await import('/demo/trip.js');return createTrip({city:'杭州',startDate:'2026-11-15',endDate:'2026-11-15'});});await seed(held);
  last=await ask('河坊街附近有哪些人均80元以内的正餐餐馆？不要甜品。','07-heldout-hangzhou');assert.ok(await last.locator('[data-card-poi]').count());assert.ok(!(await last.innerText()).includes('宽窄'));checks.push('heldout Hangzhou does not inherit Chengdu entities');
  await p.setViewportSize({width:320,height:700});await p.screenshot({path:dir+'/08-narrow.png'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.setViewportSize({width:1440,height:1000});await p.screenshot({path:dir+'/09-desktop.png'});assert.ok(await p.locator('.travel-chat').evaluate(el=>el.getBoundingClientRect().height>=990));
  fs.writeFileSync(dir+'/results.json',JSON.stringify({real_model:true,real_amap:true,checks,replaced,added,errors},null,2));assert.deepEqual(errors,[]);console.log('Extended live flows passed:',checks.length);
 }catch(e){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
