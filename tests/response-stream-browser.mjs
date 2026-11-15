import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createTrip} from '../public/demo/trip.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH ? pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH)).href : 'playwright');
const directory=resolve(process.env.OUTPUT_DIR||'docs/verification/response-performance/browser-controlled');await mkdir(directory,{recursive:true});
const report={mode:'controlled_stream_browser_regression',live_model:false,live_supplier:false,physical_device:false,checks:[],screenshots:[],errors:[]};
const browser=await chromium.launch({channel:'chrome',headless:true});
const source={id:'record-test',record_id:'test',label:'已保存的查询原文'};
const original={type:'supplier_advice',provider:'flyai',record_id:'test',queried_at:'2026-11-15T00:00:00Z',text:'浏览器测试资料：慢慢逛院落，可参考半天的安排。'.repeat(80)};
const content='**想轻松逛，留半天更从容。** 先选想看的院落，再找地方坐一会儿。[record-test]\n\n### 怎么安排\n1. 从主入口进，先看院落建筑。\n2. 走到街区中段，按兴趣选一个院子。\n3. 最后喝茶休息。\n\n### 按兴趣选择\n| 你想怎么逛 | 建议 |\n| --- | --- |\n| 拍照、看建筑 | 留出停走和拍照的时间 |\n| 茶馆、慢生活 | 找一家喜欢的茶馆坐一会儿 |\n\n当天活动与开放安排仍需出发前核对。';
try{
 const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',locale:'zh-CN'});page.setDefaultTimeout(12000);page.on('pageerror',error=>report.errors.push(error.message));
 const trip=createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21',party:2});
 await page.addInitScript(trip=>{
  localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}}));
  const real=window.fetch;window.__requests=[];
  window.fetch=async function(url,options){
   if(String(url)!=='/api/assistant')return real(url,options);
   window.__requests.push(JSON.parse(options.body));const encoder=new TextEncoder();let streamController;
   const body=new ReadableStream({start(controller){streamController=controller;},cancel(){window.__cancelled=true;}});
   options.signal.addEventListener('abort',()=>{window.__cancelled=true;try{streamController.error(new DOMException('Stopped','AbortError'));}catch{}},{once:true});
   window.__push=event=>streamController.enqueue(encoder.encode(JSON.stringify(event)+'\n'));
   window.__finish=()=>{try{streamController.close();}catch{}};window.__fail=()=>streamController.error(Error('test disconnect'));
   return new Response(body,{headers:{'content-type':'application/x-ndjson'}});
  };
 },trip);
 await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"ok":false,"message":"controlled UI fixture"}'}));
 await page.goto(process.env.DEMO_URL||'http://127.0.0.1:4186',{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
 const send=async question=>{const count=await page.evaluate(()=>window.__requests.length);await page.locator('.chat-compose input').fill(question);await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(count=>window.__requests.length===count+1,count);};
 const push=event=>page.evaluate(event=>window.__push(event),event);
 await send('介绍一下这个景区');await push({type:'session',evidence_session:'00000000-0000-4000-8000-000000000001'});await push({type:'progress',label:'正在查看相关资料'});
 await push({type:'answer',sequence:1,answer:content,sources:[source],blocks:[original],complete:false});
 await page.locator('.assistant-prose h3').first().waitFor();assert.equal(await page.locator('.place-chat-message.assistant').count(),1);
 const typography=await page.locator('.assistant-prose p').first().evaluate(p=>({fontSize:getComputedStyle(p).fontSize,lineHeight:getComputedStyle(p).lineHeight,marginBottom:getComputedStyle(p).marginBottom}));
 assert.equal(typography.fontSize,'16px');assert.equal(typography.lineHeight,'27.2px');assert.equal(typography.marginBottom,'12px');report.checks.push({name:'semantic_structure_and_typography',typography,headings:await page.locator('.assistant-prose h3').count(),ordered_items:await page.locator('.assistant-prose ol>li').count()});
 await page.locator('.guide-cite').first().click();assert.equal(await page.locator('.chat-sources').evaluate(n=>n.open),true);
 const sourceViewport=await page.locator('.travel-chat').evaluate(n=>({scroll:n.scrollTop,top:n.getBoundingClientRect().top,header:n.querySelector('.chat-head').getBoundingClientRect().top}));assert.equal(sourceViewport.scroll,0);assert.ok(sourceViewport.header>=sourceViewport.top-1);report.checks.push({name:'long_source_only_scrolls_messages',passed:true,sourceViewport});
 await page.locator('.chat-scroll').evaluate(n=>{n.scrollTop=0;});const before=await page.locator('.chat-scroll').evaluate(n=>n.scrollTop);
 await push({type:'answer',sequence:2,answer:content+'\n\n### 出发前\n按实际兴趣和天气安排，不必赶完所有院落。[record-test]',sources:[source],blocks:[original],complete:false});
 await page.waitForFunction(()=>document.querySelectorAll('.assistant-prose h3').length===3);
 assert.equal(await page.locator('.chat-scroll').evaluate(n=>n.scrollTop),before);assert.equal(await page.locator('.chat-sources').evaluate(n=>n.open),true);report.checks.push({name:'incremental_update_preserves_scroll_and_source_disclosure',passed:true});
 await push({type:'result',result:{ok:true,answer:content,sources:[source],blocks:[original],evidence_session:'00000000-0000-4000-8000-000000000001',observability:{route:'test'}}});await page.evaluate(()=>window.__finish());
 await page.getByRole('button',{name:'发送',exact:true}).waitFor();assert.equal(await page.locator('.place-chat-message.assistant').count(),1);assert.equal(await page.locator('.assistant-partial-note').count(),0);assert.equal(await page.locator('[data-chat-scope]').isEnabled(),true);
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:width===1440?1000:844});await page.waitForTimeout(300);await page.locator('.chat-sources').evaluate(n=>{n.open=false;});await page.locator('.chat-scroll').evaluate(n=>{n.scrollTop=0;});
  const metrics=await page.evaluate(()=>{const pane=document.querySelector('.chat-scroll'),table=document.querySelector('.assistant-table-scroll');return {viewport:innerWidth,height:innerHeight,composer_bottom:document.querySelector('.chat-compose').getBoundingClientRect().bottom,headers:document.querySelectorAll('.app-header').length,document:document.documentElement.scrollWidth,chat_client:pane.clientWidth,chat_scroll:pane.scrollWidth,table_client:table.clientWidth,table_scroll:table.scrollWidth};});
  assert.ok(metrics.composer_bottom<=metrics.height+1,JSON.stringify(metrics));assert.ok(metrics.document<=width+1);assert.ok(metrics.chat_scroll<=metrics.chat_client+1);assert.ok(metrics.table_scroll<=metrics.table_client+1);
  const screenshot=resolve(directory,'answer-'+width+'.png');await page.screenshot({path:screenshot,fullPage:true});report.screenshots.push({width,path:screenshot,metrics});
 }
 await page.setViewportSize({width:390,height:844});await send('继续说说');
 await push({type:'answer',sequence:1,answer:'**已经显示的内容会保留。**[record-test]',sources:[source],blocks:[original]});await page.locator('.assistant-partial-note').waitFor();
 await page.getByRole('button',{name:'停止',exact:true}).click();await page.getByRole('button',{name:'继续上一问',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>window.__cancelled),true);assert.match(await page.locator('.assistant-partial-note').innerText(),/尚未完成/);
 const users=await page.locator('.place-chat-message.user').count(),answers=await page.locator('.place-chat-message.assistant').count();await page.getByRole('button',{name:'继续上一问',exact:true}).click();await page.waitForFunction(()=>window.__requests.length===3);
 assert.equal(await page.locator('.place-chat-message.user').count(),users);assert.equal(await page.evaluate(()=>window.__requests.at(-1).evidence_session),'00000000-0000-4000-8000-000000000001');
 await push({type:'answer',sequence:1,answer:'**继续完成的回答。**[record-test]',sources:[source],blocks:[original]});await push({type:'result',result:{ok:true,answer:'**继续完成的回答。**[record-test]',sources:[source],blocks:[original]}});await page.evaluate(()=>window.__finish());await page.getByRole('button',{name:'发送',exact:true}).waitFor();
 assert.equal(await page.locator('.place-chat-message.assistant').count(),answers);report.checks.push({name:'cancel_resume_without_duplicate_message_or_question',passed:true});
 await page.getByRole('button',{name:'历史对话',exact:true}).click();await page.getByRole('button',{name:'历史对话',exact:true}).click();assert.match(await page.locator('.place-chat-message.assistant').last().innerText(),/继续完成/);
 await page.reload();await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();assert.match(await page.locator('.place-chat-message.assistant').last().innerText(),/继续完成/);report.checks.push({name:'history_and_reload_preserve_completed_answer',passed:true});
 await send('再整理一下');await push({type:'result',result:{ok:true,answer:content+'\n\n'+content,sources:[source],blocks:[original]}});await page.evaluate(()=>window.__finish());await page.getByRole('button',{name:'发送',exact:true}).waitFor();
 for(const width of [1440,390,1440,390]){
  await page.setViewportSize({width,height:width===1440?1000:844});await page.waitForTimeout(300);
  await page.locator('.place-chat-message.assistant').last().locator('.source-record-cite').first().click();
  const frame=await page.locator('.travel-chat').evaluate(n=>({scroll:n.scrollTop,top:n.getBoundingClientRect().top,header:n.querySelector('.chat-head').getBoundingClientRect().top,bottom:n.getBoundingClientRect().bottom,composer:n.querySelector('.chat-compose').getBoundingClientRect().bottom}));assert.equal(frame.scroll,0);assert.ok(frame.header>=frame.top-1);assert.ok(Math.abs(frame.bottom-frame.composer)<2);
 }
 report.checks.push({name:'focus_and_resize_keep_drawer_chrome_fixed',passed:true});
 await send('继续解释');await push({type:'answer',sequence:1,answer:'**中断前已经确认的内容。**[record-test]',sources:[source],blocks:[original]});await page.locator('.assistant-partial-note').waitFor();await page.evaluate(()=>window.__fail());await page.getByRole('button',{name:'继续上一问',exact:true}).waitFor();assert.match(await page.locator('.place-chat-message.assistant').last().innerText(),/中断前已经确认/);
 const failedUsers=await page.locator('.place-chat-message.user').count(),failedAnswers=await page.locator('.place-chat-message.assistant').count();await page.getByRole('button',{name:'继续上一问',exact:true}).click();await page.getByRole('button',{name:'停止',exact:true}).waitFor();await push({type:'result',result:{ok:true,answer:'**中断后继续完成。**[record-test]',sources:[source],blocks:[original]}});await page.evaluate(()=>window.__finish());await page.getByRole('button',{name:'发送',exact:true}).waitFor();assert.equal(await page.locator('.place-chat-message.user').count(),failedUsers);assert.equal(await page.locator('.place-chat-message.assistant').count(),failedAnswers);report.checks.push({name:'network_disconnect_retains_content_and_retry_reuses_message',passed:true});
 assert.deepEqual(report.errors,[]);report.status='passed';
}catch(error){report.status='failed';report.failure=error.stack;throw error;}
finally{await writeFile(resolve(directory,'results.json'),JSON.stringify(report,null,2));await browser.close();console.log(JSON.stringify({status:report.status,checks:report.checks.length,failure:report.failure}));}
