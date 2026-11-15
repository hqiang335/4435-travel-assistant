import {mkdir,writeFile,readFile,access} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {createTrip} from '../public/demo/trip.js';
if(!process.argv.includes('--live')){console.log('Plan only: pass --live to test the published UI with actual model/supplier calls.');process.exit(0);}
const base='https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site',directory=resolve(process.env.OUTPUT_DIR||'docs/verification/response-performance/live-ui-v20');
await mkdir(directory,{recursive:true});if(await access(resolve(directory,'results.json')).then(()=>true,()=>false))throw Error('Output already exists');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href : 'playwright'),browser=await chromium.launch({channel:'chrome',headless:true});
const report={mode:'real_hosted_chat_ui',mocking:false,physical_device:false,setup:'Isolated trip and selected-place conversation seeded through real persistence API, using real Amap search result.',rows:[],errors:[]};
const save=()=>writeFile(resolve(directory,'results.json'),JSON.stringify(report,null,2));
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});page.setDefaultTimeout(30000);page.on('pageerror',e=>report.errors.push(e.message));
 await page.goto(base,{waitUntil:'domcontentloaded'});
 const place=await page.evaluate(async name=>{const data=await fetch('/api/places/search?city=成都&q='+encodeURIComponent(name)).then(r=>r.json());return data.candidates.find(p=>p.name===name);},process.env.LIVE_PLACE||'成都博物馆');assert.ok(place);report.place=place;
 const trip=createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21',party:2});
 await page.evaluate(async({trip,place})=>{
  localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));
  const {newThread,updateThread}=await import('/demo/assistant-memory.js'),thread=newThread({trip,day:1},{type:'place',place_id:place.provider_id,name:place.name});await updateThread(thread.id,()=>thread);
 },{trip,place});
 await page.reload();await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
 const questions=process.env.LIVE_PLACE==='成都欢乐谷'?[['duration','大概逛多久？'],['overview','介绍一下'],['summary','简短一点']]:[['ticket','门票多少钱'],['summary','简短一点'],['guide','有讲解或导览吗？']];
 for(const [id,question] of questions){
  const row={id,question,status:'running',screenshots:[]};report.rows.push(row);console.log(JSON.stringify({stage:'start',id}));await save();
  const responsePromise=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant',{timeout:240000});
  await page.locator('.chat-compose input').fill(question);
  await page.evaluate(()=>{const count=document.querySelectorAll('.place-chat-message.assistant').length,started=performance.now();window.__uiTiming={first_content_ms:null};window.__uiObserver=new MutationObserver(()=>{const nodes=document.querySelectorAll('.place-chat-message.assistant');if(nodes.length>count&&nodes[nodes.length-1].querySelector('.assistant-prose')?.textContent.trim()){window.__uiTiming.first_content_ms=performance.now()-started;window.__uiObserver.disconnect();}});window.__uiObserver.observe(document.body,{childList:true,subtree:true,characterData:true});});
  const started=Date.now();await page.getByRole('button',{name:'发送',exact:true}).click();const response=await responsePromise;
  const events=(await response.text()).trim().split('\n').map(line=>JSON.parse(line)),result=events.find(e=>e.type==='result')?.result;
  row.elapsed_ms=Date.now()-started;row.events=events.map(e=>({type:e.type,sequence:e.sequence,code:e.code,complete:e.complete,answer:e.type==='answer'?e.answer:undefined}));
  row.first_content_ms=await page.evaluate(()=>window.__uiTiming.first_content_ms);row.observability=result?.observability;row.answer=result?.answer;row.status=result?.ok?'ok':'error';
  await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:240000});
  row.ui_status=await page.locator('.place-chat-status').innerText();assert.equal(row.status,'ok',row.ui_status);
  const message=page.locator('.place-chat-message.assistant').last();row.typography=await message.locator('.assistant-prose p').first().evaluate(n=>({fontSize:getComputedStyle(n).fontSize,lineHeight:getComputedStyle(n).lineHeight}));assert.equal(row.typography.fontSize,'16px');
  assert.equal(await message.locator('.assistant-partial-note').count(),0);
  const cite=message.locator('.source-record-cite').first();if(await cite.count()){await cite.click();assert.equal(await message.locator('.chat-sources').evaluate(n=>n.open),true);row.record_citation_open=true;await message.locator('details').evaluateAll(nodes=>nodes.forEach(n=>n.open=false));}
  for(const width of [390,1440]){
   await page.setViewportSize({width,height:width===1440?1000:844});await page.waitForTimeout(300);await message.evaluate(n=>{const pane=n.closest('.chat-scroll');pane.scrollTop+=n.getBoundingClientRect().top-pane.getBoundingClientRect().top;});
   const metrics=await page.evaluate(()=>{const pane=document.querySelector('.chat-scroll'),drawer=document.querySelector('.travel-chat'),box=drawer.getBoundingClientRect();return {viewport:innerWidth,width:document.documentElement.scrollWidth,chat:pane.scrollWidth,client:pane.clientWidth,compose_bottom:document.querySelector('.chat-compose').getBoundingClientRect().bottom,height:innerHeight,header_top:drawer.querySelector('.chat-head').getBoundingClientRect().top,drawer_top:box.top,drawer_bottom:box.bottom,drawer_scroll:drawer.scrollTop};});assert.ok(metrics.width<=metrics.viewport+1);assert.ok(metrics.chat<=metrics.client+1);assert.ok(metrics.compose_bottom<=metrics.height+1);assert.ok(metrics.header_top>=metrics.drawer_top-1,'source reveal must keep header visible');assert.equal(metrics.drawer_scroll,0,'only messages may scroll');assert.ok(Math.abs(metrics.compose_bottom-metrics.drawer_bottom)<2,'composer stays at drawer bottom');
   const path=resolve(directory,id+'-'+width+'.png');await page.screenshot({path});row.screenshots.push({path,metrics});
  }
  await save();console.log(JSON.stringify({stage:'complete',id,ms:row.elapsed_ms,first:row.first_content_ms,models:row.observability.usage.model_calls}));
 }
 await page.reload();await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();await page.locator('.place-chat-message.assistant').nth(2).waitFor();assert.equal(await page.locator('.place-chat-message.assistant').count(),3);report.reload_preserved=true;
 const paths=['/demo/travel-chat.js','/demo/assistant-blocks.js','/demo/assistant-stream.js','/demo/style.css','/sw.js'];
 report.source_checks=[];for(const path of paths){const served=await page.evaluate(path=>fetch(path,{cache:'no-store'}).then(r=>r.text()),path),local=await readFile('public'+path,'utf8');report.source_checks.push({path,matches:served===local});}assert.ok(report.source_checks.every(x=>x.matches));assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;throw error;}
finally{await save();await browser.close();console.log(JSON.stringify({status:report.status,rows:report.rows.length,failure:report.failure}));}
