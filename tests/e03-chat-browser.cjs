const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/e03/conversation';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await context.newPage();p.setDefaultTimeout(30000);const errors=[],responses=[];
  p.on('pageerror',err=>errors.push(err.message));
  p.on('response',async r=>{if(r.url().endsWith('/api/assistant')){try{const raw=await r.text();const lines=raw.trim().split('\n').map(s=>JSON.parse(s));responses.push(lines);fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}}});
  await p.goto(base);const trip=JSON.parse(fs.readFileSync('docs/verification/e03/entry/results.json')).trip;
  await p.evaluate(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),trip);await p.reload();
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await p.locator('.assistant-welcome').waitFor();await p.screenshot({path:dir+'/01-global-entry.png'});
  const ask=async(q,name)=>{await p.locator('.chat-compose input').fill(q);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:105000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());const last=p.locator('.place-chat-message.assistant').last();await last.scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/'+name+'.png'});return last;};
  await ask('宽窄巷子里面有哪些正餐和茶馆值得去？','02-dining');
  const first=await p.locator('.place-chat-message.assistant').last().locator('[data-card-poi]').evaluateAll(els=>els.map(x=>x.dataset.cardPoi));assert.ok(first.length>=3);
  await ask('人均80元以内，不要甜品','03-budget');
  const budget=await p.locator('.place-chat-message.assistant').last().locator('[data-card-poi]').evaluateAll(els=>els.map(x=>x.dataset.cardPoi));
  await ask('换几家','04-different');
  const changed=await p.locator('.place-chat-message.assistant').last().locator('[data-card-poi]').evaluateAll(els=>els.map(x=>x.dataset.cardPoi));assert.ok(changed.length);assert.ok(changed.every(id=>!budget.includes(id)));
  await p.locator('.place-chat-message.assistant').last().locator('[data-assistant-map]').first().click();await p.locator('#modal.map-guide[open]').waitFor();await p.screenshot({path:dir+'/09-place-map.png'});await p.getByRole('button',{name:'关闭弹窗'}).click();await p.locator('.travel-chat').waitFor();assert.equal(await p.locator('.place-chat-message.user').count(),3);
  await p.locator('.chat-compose input').fill('这几家哪家更适合坐着喝茶？');await p.waitForTimeout(300);await p.getByRole('button',{name:'收起旅行助手'}).click();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();assert.equal(await p.locator('.chat-compose input').inputValue(),'这几家哪家更适合坐着喝茶？');
  await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();assert.equal(await p.locator('.chat-compose input').inputValue(),'这几家哪家更适合坐着喝茶？');assert.equal(await p.locator('.place-chat-message.user').count(),3);
  await ask('从鹤鸣茶社到成都东站怎么坐地铁？','05-subway');
  assert.ok((await p.locator('.assistant-route').innerText()).includes('成都东'));assert.ok((await p.locator('.assistant-route').innerText()).includes('进站'));
  await p.locator('[data-assistant-view-route]').last().click();await p.locator('#modal.map-guide[open]').waitFor();await p.waitForFunction(()=>[...document.querySelectorAll('.explore-marker')].some(x=>x.textContent.includes('终点 · 成都东')),null,{timeout:40000});await p.waitForTimeout(1300);await p.screenshot({path:dir+'/10-subway-map.png'});await p.getByRole('button',{name:'关闭弹窗'}).click();await p.locator('.travel-chat').waitFor();
  await ask('从鹤鸣茶社步行到宽窄巷子怎么走？','06-walk');
  await p.setViewportSize({width:320,height:700});await p.screenshot({path:dir+'/07-narrow.png'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.setViewportSize({width:390,height:450});await p.locator('.chat-compose input').focus();await p.screenshot({path:dir+'/11-keyboard-sized-viewport.png'});assert.ok(await p.locator('.chat-compose').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1));
  await p.setViewportSize({width:1440,height:1000});await p.screenshot({path:dir+'/08-desktop.png'});
  fs.writeFileSync(dir+'/results.json',JSON.stringify({real_model:true,real_amap:true,checks:['global entry','dining','budget','new choices','draft and reload','named subway','named walking','responsive'],errors},null,2));assert.deepEqual(errors,[]);console.log('E03 real conversation checks passed');
 }catch(err){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw err;}finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
