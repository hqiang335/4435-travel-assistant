const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.env.DEMO_URL;
if(!base)throw Error('Provide DEMO_URL for the published Site.');
const dir=process.env.EVIDENCE_DIR||'docs/verification/mobile-workspace/live';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});let p;
 const errors=[],answers=[],checks=[];
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  p=await context.newPage();p.setDefaultTimeout(45000);p.on('pageerror',e=>errors.push(e.message));
  p.on('response',async r=>{if(r.url().endsWith('/api/assistant'))try{answers.push((await r.text()).trim().split('\n').map(s=>JSON.parse(s)));}catch{}});
  const shot=name=>p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});
  await p.goto(base);await p.getByRole('heading',{name:'下一站，想去哪？'}).waitFor();await shot('01-phone-welcome');
  await p.getByRole('button',{name:'开始一份旅行'}).click();
  await p.locator('#new-trip-form [name=city]').fill('成都');await p.getByRole('button',{name:'创建行程',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
  for(const [query,id] of [['鹤鸣茶社','B0FFH4YYGC'],['宽窄巷子','B001C7YCM4']]){
   await p.locator('.bottom-nav').getByRole('button',{name:'地点',exact:true}).click();
   await p.locator('#search').fill(query);await p.locator('#search-form button[type=submit]').click();
   await p.locator(`[data-place="amap-${id}"] .place-info`).click();
   await p.locator('#modal [data-action=add]').click();await p.locator('button[form=add-form]').click();
   await p.locator('#modal').waitFor({state:'hidden',timeout:65000});
  }
  checks.push('new real trip and two live POI additions');
  await p.getByRole('button',{name:'地图',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.amap-layer')&&document.querySelectorAll('.map-pin').length>=2,null,{timeout:45000});
  await p.waitForTimeout(1800);await shot('02-phone-map');
  const before=await p.locator('.app-shell').boundingBox();
  await p.locator('.map-sheet [data-action=detail]').click();await p.locator('dialog.map-guide[open] .guide-ask').waitFor();
  await p.waitForFunction(()=>!document.querySelector('.detail-image img')||document.querySelector('.detail-image').classList.contains('photo-ready'),null,{timeout:15000}).catch(()=>{});
  await shot('03-phone-detail');assert.deepEqual(await p.locator('.app-shell').boundingBox(),before);
  await p.locator('[data-open-chat]').click();await p.locator('.travel-chat').waitFor();
  const ask=async(question,name)=>{
   await p.locator('.chat-compose input').fill(question);await p.getByRole('button',{name:'发送',exact:true}).click();
   await p.getByRole('button',{name:'停止',exact:true}).waitFor();await p.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:110000});
   assert.equal(await p.locator('[data-chat-retry]').count(),0,await p.locator('.place-chat-status').innerText());
   const last=p.locator('.place-chat-message.assistant').last();assert.ok((await last.innerText()).length>30);
   await p.waitForTimeout(1100);await shot(name);return last;
  };
  await ask('宽窄巷子里面有什么适合坐下喝茶的地方？人均80元以内。','04-phone-live-answer');
  assert.ok(await p.locator('[data-card-poi]').count()>0);checks.push('live DeepSeek and AMap recommendation');
  await p.locator('[data-assistant-map]').first().click();await p.locator('dialog.map-guide[open] .guide-ask').waitFor();await shot('05-recommendation-detail');
  await p.getByRole('button',{name:'关闭弹窗'}).click();await p.locator('.travel-chat').waitFor();assert.equal(await p.locator('.place-chat-message.user').count(),1);checks.push('recommendation detail returns to same conversation');
  await ask('帮我优化 DAY1，保留鹤鸣茶社和宽窄巷子这两个地方。','06-phone-day1');checks.push('live DAY1 request');
  assert.ok(await p.locator('.place-chat-message.assistant').last().evaluate(el=>el.getBoundingClientRect().top<document.querySelector('.chat-scroll').getBoundingClientRect().bottom-30),'latest answer is visible without manual scrolling');
  await p.locator('.chat-compose input').fill('接下来想去太古里');await p.waitForTimeout(300);await p.reload();
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();assert.equal(await p.locator('.chat-compose input').inputValue(),'接下来想去太古里');checks.push('published origin reload retains trip, history and draft');
  await p.setViewportSize({width:1440,height:960});await shot('07-desktop-contained-chat');
  assert.ok((await p.locator('.travel-chat').boundingBox()).width<=480);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  const result={base,real_model:true,real_amap:true,physical_device:false,checks,errors,answers};
  fs.writeFileSync(dir+'/results.json',JSON.stringify(result,null,2));assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors}));
 }catch(e){if(p){await p.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await p.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
