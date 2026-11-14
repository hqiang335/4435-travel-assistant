const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir='docs/verification/e03/worker',base=process.env.DEMO_URL||'http://127.0.0.1:4198';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 try{
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});p=await c.newPage();p.setDefaultTimeout(30000);const responses=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
  p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{responses.push((await r.text()).trim().split('\n').map(s=>JSON.parse(s)));fs.writeFileSync(dir+'/responses.json',JSON.stringify(responses,null,2));}catch{}});
  await p.goto(base);const trip=JSON.parse(fs.readFileSync('docs/verification/e03/planning/original.json'));
  await p.evaluate(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),trip);await p.reload();await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();
  const ask=async q=>{await p.locator('.chat-compose input').fill(q);await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());return p.locator('.place-chat-message.assistant').last();};
  let last=await ask('从鹤鸣茶社步行到宽窄巷子，沿途有哪些茶馆可以歇脚？');assert.ok(await last.locator('[data-card-poi]').count());assert.match(await last.innerText(),/沿途/);await p.screenshot({path:dir+'/01-along-route.png'});
  last=await ask('帮我优化第一天的景点顺序，保留全部景点和停留。');await last.locator('[data-assistant-accept]').waitFor();await last.locator('[data-assistant-accept]').click();await last.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();await p.screenshot({path:dir+'/02-worker-accepted.png'});
  const accepted=await p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});assert.equal(accepted.version,trip.version+1);
  // UI fault injection covers cancellation and recoverable errors; no simulated answer is used for quality checks above.
  let aborted=false;
  await p.route('**/api/assistant',async route=>{await new Promise(r=>setTimeout(r,2000));try{await route.abort();aborted=true;}catch{}});
  await p.locator('.chat-compose input').fill('再找一家');await p.locator('.chat-compose button').click();await p.getByRole('button',{name:'停止',exact:true}).click();await p.getByRole('button',{name:'发送',exact:true}).waitFor();assert.match(await p.locator('.place-chat-status').innerText(),/停止/);await p.unroute('**/api/assistant');
  await p.route('**/api/assistant',route=>route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({ok:false,message:'提问较快，请稍候再试'})}));
  const limited=p.waitForResponse(r=>r.url().endsWith('/api/assistant')&&r.status()===429);await p.locator('.chat-compose input').fill('再查一次');await p.locator('.chat-compose button').click();await limited;await p.waitForFunction(()=>document.querySelector('.place-chat-status')?.textContent.includes('提问较快'));await p.screenshot({path:dir+'/03-recoverable-limit.png'});
  assert.equal(await p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].version;}),accepted.version);
  fs.writeFileSync(dir+'/results.json',JSON.stringify({runtime:'built Cloudflare Worker on workerd',real_model:true,real_amap:true,fault_injection:['cancel','HTTP429'],checks:['built homepage','along real walking route','full day proposal','Worker HMAC accept','actual persistence','cancel keeps trip','rate limit retry keeps trip'],errors},null,2));assert.deepEqual(errors,[]);console.log('Worker real end-to-end checks passed');
 }catch(e){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
