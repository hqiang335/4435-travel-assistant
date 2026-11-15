const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197';
const dir=process.env.EVIDENCE_DIR||'docs/verification/mobile-workspace';
const trip=JSON.parse(fs.readFileSync('docs/verification/e03/feedback2/browser-results.json')).ordered;
const recorded=JSON.parse(fs.readFileSync('docs/verification/e03/feedback2/places.json'));
const sizes=[[1440,960],[390,844],[320,740],[430,932],[844,390]];
const within=(inner,outer,label)=>{assert.ok(inner&&outer,label+' exists');assert.ok(inner.x>=outer.x-2&&inner.x+inner.width<=outer.x+outer.width+2,label+' horizontal bounds');};
(async()=>{
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const results=[];
 try{
  for(const [width,height] of sizes){
   const context=await browser.newContext({viewport:{width,height},isMobile:width<500||height<500,hasTouch:true,locale:'zh-CN',serviceWorkers:'block'});
   const page=await context.newPage();page.setDefaultTimeout(20000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   // Recorded real POIs keep repeated layout checks independent of provider rate limits.
   await page.route('**/api/places/detail?*',async route=>{
    const place=recorded[new URL(route.request().url()).searchParams.get('id')];
    if(place)await route.fulfill({json:{ok:true,place}});else await route.continue();
   });
   await page.goto(base);
   await page.evaluate(t=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:t.id,trips:{[t.id]:t},undos:{}})),trip);
   await page.reload();
   await page.getByRole('button',{name:'地图',exact:true}).click();
   await page.locator('.map-sheet [data-action="detail"]').waitFor();
   const shellBefore=await page.locator('.app-shell').boundingBox();
   within(await page.locator('.assistant-bubble').boundingBox(),shellBefore,'assistant launcher');
   assert.equal(await page.locator('.assistant-bubble').evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)','map launcher keeps readable text');
   await page.screenshot({path:`${dir}/${width}-map.png`});
   await page.locator('.map-sheet [data-action="detail"]').click();
   await page.locator('dialog.map-guide[open]').waitFor();
   const shellAfter=await page.locator('.app-shell').boundingBox(),detail=await page.locator('dialog.map-guide').boundingBox();
   assert.deepEqual(shellAfter,shellBefore,'opening detail does not resize or move workspace');
   within(detail,shellAfter,'map detail');
   assert.ok(detail.y>=shellAfter.y&&detail.y+detail.height<=shellAfter.y+shellAfter.height+2,'detail vertical bounds');
   assert.ok(await page.locator('.assistant-bubble').isHidden());
   const footer=await page.locator('#modal .dialog-footer').boundingBox();
   assert.ok(footer.y>=detail.y&&footer.y+footer.height<=detail.y+detail.height+2,'detail actions visible');
   await page.screenshot({path:`${dir}/${width}-detail.png`});
   await page.locator('#modal .dialog-head button').click();
   assert.deepEqual(await page.locator('.app-shell').boundingBox(),shellBefore,'closing detail preserves workspace');
   await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
   const chat=page.locator('.travel-chat');await chat.waitFor();
   within(await chat.boundingBox(),shellBefore,'chat');
   assert.deepEqual(await page.locator('.app-shell').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};}),shellBefore,'opening chat preserves workspace');
   const draft='鹤鸣茶社喝茶后，帮我优化 DAY1 的顺序';
   await page.locator('.chat-compose input').fill(draft);
   await page.getByRole('button',{name:'历史对话',exact:true}).click();
   await page.locator('[data-chat-new]').waitFor();
   await page.getByRole('button',{name:'历史对话',exact:true}).click();
   await page.getByRole('button',{name:'收起旅行助手',exact:true}).click();
   await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
   assert.equal(await page.locator('.chat-compose input').inputValue(),draft,'draft survives close/reopen');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'no page horizontal overflow');
   await page.screenshot({path:`${dir}/${width}-chat.png`});
   // A short viewport exercises layout resizing; it is not physical iOS keyboard verification.
   await page.setViewportSize({width,height:Math.min(height,440)});
   await page.waitForTimeout(150);
   const composer=await page.locator('.chat-compose').boundingBox();
   assert.ok(composer.y>=0&&composer.y+composer.height<=Math.min(height,440)+2,'composer visible at reduced height');
   const send=await page.getByRole('button',{name:'发送',exact:true}).boundingBox();
   assert.ok(send.width>=44&&send.height>=44,'send has usable touch target');
   await page.screenshot({path:`${dir}/${width}-short-chat.png`});
   assert.deepEqual(errors,[]);
   results.push({viewport:{width,height},shellBefore,shellAfter,detail,composer,draftRestored:true,noOverflow:true,errors});
   await context.close();console.log(`PASS ${width} × ${height}`);
  }
  fs.writeFileSync(`${dir}/layout-results.json`,JSON.stringify({base,poiEvidence:'recorded real AMap POIs; layout checks only',physicalKeyboardVerified:false,results},null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
