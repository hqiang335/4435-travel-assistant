import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir=process.env.EVIDENCE_DIR||'docs/verification/mobile-workspace/responsive/live';fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',serviceWorkers:'block'}),p=await context.newPage(),calls=[],errors=[],answers=[];
 p.setDefaultTimeout(60000);p.on('pageerror',e=>errors.push(e.message));
 p.on('response',async r=>{if(/\/api\/(places\/detail|routes)\?/.test(r.url())){try{const d=await r.json();calls.push({url:new URL(r.url()).pathname,query:new URL(r.url()).search,status:r.status(),data:d});}catch{/* interrupted response */}}});
 await p.goto(base);await p.getByRole('button',{name:'试试成都两日慢游'}).click();await p.getByRole('button',{name:'创建这份行程'}).click();await p.locator('.app-shell').waitFor();
 await p.waitForFunction(()=>document.querySelector('#map-status')?.textContent.includes('底图与路线'),{},{timeout:60000});
 const trip=await p.evaluate(()=>{const lib=JSON.parse(localStorage.getItem('manxing-trips-v2'));return lib.trips[lib.active_id];});
 assert.equal(trip.route_source,'amap');assert.equal(trip.activities.length,7);assert.equal(trip.activities.filter(a=>a.parent_activity_id).length,2);assert.deepEqual(trip.paid,[]);
 await p.screenshot({path:dir+'/mobile-real-map.png'});
 const pinCount=await p.locator('.map-pin').count();
 await p.evaluate(async()=>{const {livePlace}=await import('/demo/places-client.js');const {focusMapPlace}=await import('/demo/map.js');focusMapPlace(livePlace('amap-B0FFH4YYGC'));});
 await p.locator('[data-temporary-poi]').click();await p.locator('#modal.map-guide[open]').waitFor();await p.waitForTimeout(250);
 await p.screenshot({path:dir+'/mobile-he-ming-detail.png'});
 await p.getByRole('button',{name:'关闭弹窗',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
 assert.equal(await p.locator('[data-temporary-poi]').count(),0);assert.equal(await p.locator('.map-pin').count(),pinCount);
 await p.getByRole('button',{name:'第2天',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#map-status')?.textContent.includes('底图与路线'));
 await p.getByRole('button',{name:'第1天',exact:true}).click();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await p.locator('.chat-compose input').waitFor();
 for(const [index,q] of ['鹤鸣茶社有什么特色，去喝茶需要预约吗？','宽窄巷子里有哪些可以坐下喝茶的地方？','帮我优化 DAY1 的行程顺序，保留人民公园里的鹤鸣茶社安排。'].entries()){
  const response=p.waitForResponse(r=>r.url().endsWith('/api/assistant'),{timeout:120000});
  await p.locator('.chat-compose input').fill(q);await p.getByRole('button',{name:'发送',exact:true}).click();
  const r=await response;assert.equal(r.status(),200);const events=(await r.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.ok(events.some(e=>e.type==='result'),'completed real assistant result');answers.push({question:q,events});fs.writeFileSync(dir+'/progress.json',JSON.stringify({trip,calls,answers},null,2));
  await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:120000});await p.screenshot({path:dir+`/mobile-answer-${index+1}.png`});console.log('PASS real answer '+(index+1));
 }
 await p.locator('.chat-compose input').fill('继续安排我的旅行');
 await p.evaluate(()=>{const vp=new EventTarget();Object.assign(vp,{height:350,offsetTop:50,width:innerWidth,offsetLeft:0,scale:1});Object.defineProperty(window,'visualViewport',{configurable:true,value:vp});window.dispatchEvent(new Event('resize'));});
 await p.screenshot({path:dir+'/mobile-answer-keyboard-simulated.png'});
 assert.equal(await p.locator('#app').evaluate(e=>getComputedStyle(e).visibility),'hidden');
 await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await p.locator('.chat-compose input').waitFor();
 assert.equal(await p.locator('.chat-compose input').inputValue(),'继续安排我的旅行');assert.equal(await p.locator('.place-chat-message.assistant').count(),3);
 await p.setViewportSize({width:1440,height:960});await p.waitForFunction(()=>document.querySelector('.travel-chat').getBoundingClientRect().width<=460);await p.screenshot({path:dir+'/desktop-real-conversation.png'});
 assert.deepEqual(errors,[]);fs.writeFileSync(dir+'/results.json',JSON.stringify({base,realModel:true,realAMap:true,physicalPhone:false,trip,calls,answers,refreshRestoresDraftAndHistory:true,errors},null,2));
 console.log('PASS live starter, actual routes, three conversations, persistence and desktop transition');
}finally{await browser.close();}
