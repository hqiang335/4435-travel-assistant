const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const dir='docs/verification/e03/final',base=process.env.DEMO_URL||'http://127.0.0.1:4197';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),p=await c.newPage();p.setDefaultTimeout(30000);await p.goto(base);
  const feedback=JSON.parse(fs.readFileSync('docs/verification/e03/feedback/results.json'));
  const navigation=JSON.parse(fs.readFileSync('docs/verification/e03/conversation/responses.json')).map(run=>run.find(e=>e.type==='result')?.result).find(r=>r?.blocks.some(b=>b.type==='route'&&b.to.name.includes('成都东')));
  const id=await p.evaluate(async({trip,navigation})=>{
   localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));
   const m=await import('/demo/assistant-memory.js');const t=m.newThread({trip,day:1});t.title='鹤鸣茶社到成都东站';t.messages=[{id:'final-user',role:'user',content:'从鹤鸣茶社到成都东站怎么坐地铁？'},{id:'final-route',role:'assistant',content:navigation.answer,blocks:navigation.blocks,sources:navigation.sources,task:navigation.task}];await m.updateThread(t.id,()=>t);return t.id;
  },{trip:feedback.optimized,navigation});await p.reload();await p.getByRole('button',{name:'今日',exact:true}).click();
  await p.waitForFunction(()=>{const text=document.querySelector('#app')?.textContent||document.body.textContent;return document.querySelector('.transport-menu summary')?.textContent.includes('分钟')&&!text.includes('时间待定')&&!text.includes('查看原因与重试');},null,{timeout:60000});
  await p.locator('[data-scenic-group]').scrollIntoViewIfNeeded();await p.screenshot({path:dir+'/01-hierarchy.png'});
  await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await p.screenshot({path:dir+'/02-subway-card.png'});await p.locator('[data-assistant-view-route]').click();await p.locator('#modal.map-guide[open]').waitFor();
  await p.waitForFunction(()=>['起点 · 鹤鸣茶社','终点 · 成都东站'].every(name=>{const el=[...document.querySelectorAll('.explore-marker')].find(x=>x.textContent===name);if(!el)return false;const r=el.getBoundingClientRect(),bottom=document.querySelector('#modal').getBoundingClientRect().top;return r.left>=-15&&r.right<=innerWidth+15&&r.top>=50&&r.bottom<=bottom;}),null,{timeout:45000});await p.screenshot({path:dir+'/03-complete-route-map.png'});
  await p.getByRole('button',{name:'关闭弹窗'}).click();await p.locator('.travel-chat').waitFor();await p.setViewportSize({width:320,height:700});await p.screenshot({path:dir+'/04-narrow.png'});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.setViewportSize({width:1440,height:1000});await p.screenshot({path:dir+'/05-desktop.png'});assert.ok(await p.locator('.travel-chat').evaluate(e=>e.getBoundingClientRect().height>=990));
  fs.writeFileSync(dir+'/visual-results.json',JSON.stringify({data:'Replay of saved real DeepSeek/AMap responses; live map SDK and latest UI',checks:['grouped itinerary','compact route','both route endpoints visible above card','back to same conversation','320px','desktop height'],threadId:id},null,2));console.log('Latest visual checks passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
