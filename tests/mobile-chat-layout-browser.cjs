const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197';
const dir='docs/verification/mobile-workspace';
const evidence=JSON.parse(fs.readFileSync(dir+'/live/results.json'));
const trip=JSON.parse(fs.readFileSync('docs/verification/e03/feedback2/browser-results.json')).ordered;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),p=await context.newPage();let reply=0;
  await p.route('**/api/assistant',async route=>{
   await new Promise(resolve=>setTimeout(resolve,250));
   await route.fulfill({contentType:'application/x-ndjson',body:evidence.answers[reply++].map(e=>JSON.stringify(e)).join('\n')+'\n'});
  });
  await p.route('https://**/*',async route=>{
   if(route.request().resourceType()==='image')await new Promise(resolve=>setTimeout(resolve,900));
   await route.continue();
  });
  await p.goto(base);await p.evaluate(t=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:t.id,trips:{[t.id]:t},undos:{}})),trip);await p.reload();
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  for(const q of ['宽窄巷子里找茶馆','优化 DAY1']){
   await p.locator('.chat-compose input').fill(q);await p.getByRole('button',{name:'发送',exact:true}).click();
   await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor();
  }
  await p.waitForTimeout(2400);
  const position=await p.evaluate(()=>{const msg=document.querySelector('.place-chat-message.assistant:last-of-type').getBoundingClientRect(),sc=document.querySelector('.chat-scroll').getBoundingClientRect();return {message:{top:msg.top,bottom:msg.bottom},viewport:{top:sc.top,bottom:sc.bottom}};});
  assert.ok(position.message.top>=position.viewport.top-1&&position.message.bottom<=position.viewport.bottom+1,'short latest answer stays visible after earlier photos load');
  await p.screenshot({path:dir+'/latest-answer-stable.png'});
  await p.setViewportSize({width:320,height:440});
  await p.waitForFunction(()=>document.querySelector('.travel-chat').getBoundingClientRect().bottom<=440);
  await p.locator('.chat-head h2').evaluate(el=>el.textContent='宽窄巷子景区内的一间名称特别长的茶馆');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const send=await p.getByRole('button',{name:'发送',exact:true}).boundingBox();assert.ok(send.y+send.height<=440);
  fs.writeFileSync(dir+'/chat-layout-results.json',JSON.stringify({base,replayedAnswers:true,delayedRemotePhotos:true,position,longTitleAt320:true,composerAt440:true},null,2));
  console.log('PASS delayed photos, latest answer, long title and short composer');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
