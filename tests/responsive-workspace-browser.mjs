import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197';
const dir=process.env.EVIDENCE_DIR||'docs/verification/mobile-workspace/responsive';
const records=JSON.parse(fs.readFileSync('docs/verification/mobile-workspace/responsive/places.json'));
const browser=await chromium.launch({channel:'chrome',headless:true});fs.mkdirSync(dir,{recursive:true});
const results=[];
const viewports=process.env.VIEWPORTS?JSON.parse(process.env.VIEWPORTS):[[1440,960],[1024,768],[768,1024],[430,932],[390,844],[375,667],[320,568],[844,390]];
const inside=(a,b,label)=>assert.ok(a.x>=b.x-1&&a.y>=b.y-1&&a.x+a.width<=b.x+b.width+1&&a.y+a.height<=b.y+b.height+1,label);
try{
 for(const [width,height] of viewports){
  const context=await browser.newContext({viewport:{width,height},locale:'zh-CN',isMobile:width<960,hasTouch:true,serviceWorkers:'block'});
  const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(30000);
  await p.route('**/api/places/detail?*',async route=>{const place=records[new URL(route.request().url()).searchParams.get('id')];if(place)await route.fulfill({json:{ok:true,place}});else await route.continue();});
  await p.goto(base);
  // Use this session's captured real provider records for repeated layout tests.
  const trip=await p.evaluate(async records=>{
   const {createChengduStarter}=await import('/demo/starter-trip.js');
   return createChengduStarter('2026-11-20',{getPlace:async(city,id)=>({place:records[id]})});
  },records);
  await p.evaluate(t=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:t.id,trips:{[t.id]:t},undos:{}})),trip);
  await p.reload();await p.locator('.app-shell').waitFor();
  await p.waitForFunction(()=>document.querySelector('#map-host')?.dataset.status==='ready',{},{timeout:35000}).catch(()=>{});
  const shell=await p.locator('.app-shell').boundingBox();assert.equal(shell.width,width,'full window workspace');
  const sidebar=await p.locator('.map-sheet').boundingBox();
  if(width>=960){assert.equal(sidebar.width,360);assert.ok(sidebar.height>height-140);await p.locator('.optimize-day').waitFor().catch(()=>{});}
  const bubble=p.getByRole('button',{name:'打开旅行助手',exact:true});await bubble.waitFor();
  let b=await bubble.boundingBox();inside(b,shell,'launcher inside window');
  await p.mouse.move(b.x+b.width/2,b.y+b.height/2);await p.mouse.down();await p.mouse.move(20+b.width/2,Math.min(height-130,240),{steps:8});await p.mouse.up();
  await p.waitForTimeout(200);assert.equal(await p.locator('.travel-chat').count(),0,'drag does not open chat');
  b=await bubble.boundingBox();assert.ok(b.x<=110,'launcher snaps left');
  await p.screenshot({path:`${dir}/${width}-map.png`});
  await p.locator('.map-sheet>.sheet-selected [data-action="detail"]').click();
  await p.locator('#modal.map-guide[open]').waitFor();await p.waitForTimeout(250);
  inside(await p.locator('#modal').boundingBox(),shell,'detail contained');
  assert.deepEqual(await p.locator('.app-shell').boundingBox(),shell,'details leave map geometry stable');
  await p.screenshot({path:`${dir}/${width}-detail.png`});
  await p.locator('#modal .dialog-head [data-action="close"]').click();await p.locator('#modal').waitFor({state:'hidden'});
  await bubble.click();await p.locator('.travel-chat').waitFor();await p.waitForTimeout(250);
  const chat=await p.locator('.travel-chat').boundingBox();inside(chat,shell,'chat contained');
  if(width>=960){assert.ok(chat.width<=460);assert.equal(await p.locator('#app').evaluate(e=>e.inert),false);}else{
   assert.equal(chat.width,width);assert.equal(await p.locator('#app').evaluate(e=>e.inert),true);assert.equal(await p.locator('#app').evaluate(e=>getComputedStyle(e).visibility),'hidden');
  }
  await p.locator('.chat-compose input').fill('鹤鸣茶社之后，帮我优化 DAY1 的顺序');
  await p.screenshot({path:`${dir}/${width}-chat.png`});
  if(width<960){
   await p.evaluate(()=>{window.__realViewport=window.visualViewport;const vp=new EventTarget();Object.assign(vp,{height:300,offsetTop:72,width:innerWidth,offsetLeft:0,scale:1});Object.defineProperty(window,'visualViewport',{configurable:true,value:vp});window.dispatchEvent(new Event('resize'));});
   const keyboardChat=await p.locator('.travel-chat').boundingBox(),composer=await p.locator('.chat-compose').boundingBox();
   assert.equal(keyboardChat.y,72);assert.equal(keyboardChat.height,300);inside(composer,keyboardChat,'keyboard composer visible');
   assert.ok(await p.locator('.chat-scroll').evaluate(e=>e.clientHeight>40),'message viewport remains usable');
   assert.equal(await p.locator('#app').evaluate(e=>getComputedStyle(e).visibility),'hidden','no map under keyboard');
   await p.screenshot({path:`${dir}/${width}-keyboard-simulated.png`});
   await p.evaluate(()=>{Object.defineProperty(window,'visualViewport',{configurable:true,value:window.__realViewport});window.dispatchEvent(new Event('resize'));});
  }
  await p.getByRole('button',{name:'收起旅行助手',exact:true}).click();await p.locator('.travel-chat').waitFor({state:'detached'});
  assert.equal(await p.locator('#app').evaluate(e=>e.inert),false);
  await bubble.click();await p.locator('.chat-compose input').waitFor();assert.equal(await p.locator('.chat-compose input').inputValue(),'鹤鸣茶社之后，帮我优化 DAY1 的顺序');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.getByRole('button',{name:'收起旅行助手',exact:true}).click();await p.locator('.travel-chat').waitFor({state:'detached'});
  await bubble.click();await p.locator('.travel-chat').waitFor();assert.equal(await p.locator('.travel-chat').evaluate(e=>e.getAnimations().length),0,'reduced motion');
  assert.deepEqual(errors,[]);results.push({width,height,shell,sidebar,chat,drag:true,draft:true,keyboard:width<960?'synthetic visualViewport shrink+pan':'not applicable',reducedMotion:true,errors});
  await context.close();console.log(`PASS responsive ${width}x${height}`);
 }
 fs.writeFileSync(dir+'/layout-results.json',JSON.stringify({base,physicalKeyboardVerified:false,poiSource:'captured real AMap records',results},null,2));
}finally{await browser.close();}
