import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4198',dir=process.env.EVIDENCE_DIR||'docs/verification/ui-fixes-2026-11-15';fs.mkdirSync(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const results={base,actualSdk:true,actualPoi:true,historyMessages:'synthetic persisted long conversation',screenshots:[],checks:[]};
const shot=async(p,name)=>{await p.screenshot({path:`${dir}/${name}.png`});results.screenshots.push(name);};
const stored=p=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
const camera=p=>p.evaluate(()=>({zoom:qaMap.getZoom(),center:qaMap.getCenter().toArray()}));
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),p=await context.newPage();p.setDefaultTimeout(25000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>Object.defineProperty(window,'AMap',{configurable:true,get(){return this.__amap;},set(v){this.__amap=v;const Map=v.Map;v.Map=new Proxy(Map,{construct(target,args){const map=Reflect.construct(target,args);window.qaMap=map;return map;}});}}));
 // This check is for map/details/UI, not generation quality; avoid automatic description model calls.
 await p.route('**/api/places/ask',r=>r.fulfill({status:503,json:{ok:false,message:'UI test skips optional generated descriptions'}}));
 await p.goto(base);await p.getByRole('button',{name:'开始一份旅行',exact:true}).click();
 assert.equal(await p.locator('[name="dayEnd"]').inputValue(),'');assert.equal(await p.locator('[name="dayEnd"]').getAttribute('required'),null);
 await p.getByRole('textbox',{name:'城市',exact:true}).fill('成都');await p.getByRole('button',{name:'创建行程',exact:true}).click();
 await p.locator('#modal').waitFor({state:'hidden'});assert.equal((await stored(p)).days[0].end,null);
 await p.getByRole('button',{name:'地图',exact:true}).click();await p.waitForFunction(()=>!!window.qaMap);
 await p.evaluate(()=>{qaMap.setZoomAndCenter(19,[104.0552,30.6634],true);qaMap.on('hotspotclick',e=>{window.qaHotspot={id:e.id,name:e.name,at:performance.now()};requestAnimationFrame(()=>window.qaFirstFrame={delay:performance.now()-qaHotspot.at,title:document.querySelector('#dialog-title')?.textContent});});});
 await p.waitForTimeout(2500);const before=await camera(p);await shot(p,'map-before');
 await p.mouse.click(679,555);await p.locator('#modal.map-guide[open] .guide-arrival').waitFor();
 const first=await p.evaluate(()=>({hotspot:qaHotspot,firstFrame:qaFirstFrame,title:document.querySelector('#dialog-title').textContent}));assert.equal(first.hotspot.id,'B0FFIL06X6');assert.ok(first.firstFrame.delay<250);assert.deepEqual(await camera(p),before);
 await shot(p,'map-first');await p.waitForTimeout(500);await p.mouse.click(606,502);await p.waitForFunction(()=>document.querySelector('#dialog-title')?.textContent.includes('鲁班'));await p.locator('#modal .guide-arrival').waitFor();
 const second=await p.evaluate(()=>({hotspot:qaHotspot,firstFrame:qaFirstFrame}));assert.equal(second.hotspot.id,'B0K3XU05TI');assert.ok(second.firstFrame.delay<250);assert.deepEqual(await camera(p),before);await shot(p,'map-after');
 results.map={before,after:await camera(p),first,second};results.checks.push('native AMap labels retain zoom/center and show loading card within 250ms');
 // Preserve these real responses for controlled slow-network scenarios.
 const records=await p.evaluate(async()=>{const {livePlace}=await import('/demo/places-client.js');return ['B0FFIL06X6','B0K3XU05TI'].map(id=>livePlace('amap-'+id));});
 await p.getByRole('button',{name:'排入行程',exact:true}).click();await p.locator('#add-form [name="duration"]').fill('600');await p.getByRole('button',{name:'确认排入',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
 assert.equal((await stored(p)).activities[0].duration,600);await p.reload();await p.locator('.app-shell').waitFor();assert.equal((await stored(p)).days[0].end,null);assert.equal((await stored(p)).activities[0].duration,600);
 results.checks.push('600 minute visit ending at 19:00 saves with no deadline and survives reload');
 const times=async()=>{await p.getByRole('button',{name:'更多操作',exact:true}).click();await p.locator('#modal').getByRole('button',{name:'每日时间',exact:true}).click();};
 await times();await p.locator('[name="end-1"]').fill('18:00');await p.getByRole('button',{name:'保存时间',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#modal .form-feedback')?.textContent.includes('超出'));
 assert.equal((await stored(p)).days[0].end,null);
 await p.locator('[name="end-1"]').fill('20:00');await p.getByRole('button',{name:'保存时间',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});assert.equal((await stored(p)).days[0].end,1200);
 await times();await p.getByRole('button',{name:'清除结束时间',exact:true}).click();await p.getByRole('button',{name:'保存时间',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});await p.reload();await p.locator('.app-shell').waitFor();assert.equal((await stored(p)).days[0].end,null);
 await p.getByRole('button',{name:'更多操作',exact:true}).click();await p.getByRole('button',{name:'撤回上次修改',exact:true}).click();await p.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].days[0].end===1200;});
 await p.locator('#modal').getByRole('button',{name:'每日时间',exact:true}).click();await p.getByRole('button',{name:'清除结束时间',exact:true}).click();await shot(p,'daily-time-optional');await p.getByRole('button',{name:'保存时间',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
 results.checks.push('explicit deadline enforces constraint; clear, reload and undo work');
 await p.evaluate(async()=>{const {newThread,updateThread}=await import('/demo/assistant-memory.js');const l=JSON.parse(localStorage.getItem('manxing-trips-v2')),trip=l.trips[l.active_id];for(let n=0;n<2;n++){const t=newThread({trip,day:1},{type:'day',day:1});t.title=n?'长对话测试':'前一次对话';t.messages=Array.from({length:50},(_,i)=>({id:'test-'+i,role:i%2?'assistant':'user',content:'历史列表位置测试，第 '+i+' 条消息。请保留阅读位置与未发送草稿。',blocks:[]}));await updateThread(t.id,()=>t);}});
 await p.getByRole('button',{name:'打开旅行助手',exact:true}).click();await p.locator('.travel-chat').waitFor();
 for(const width of [1440,390,320]){
  await p.setViewportSize({width,height:width===1440?1000:844});await p.waitForTimeout(250);
  const scroll=await p.locator('.chat-scroll').evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop;});assert.ok(scroll>1000);
  await p.locator('.chat-compose input').fill('保留这条草稿');await p.getByRole('button',{name:'历史对话',exact:true}).click();await p.locator('#assistant-history-list [data-chat-thread]').first().waitFor();
  const rect=await p.locator('#assistant-history-list').boundingBox(),sc=await p.locator('.chat-scroll').boundingBox();assert.ok(rect.y>=sc.y&&rect.y<sc.y+sc.height);assert.equal(await p.locator('.chat-scroll').evaluate(e=>e.scrollTop),0);await shot(p,`history-${width}`);
  await p.getByRole('button',{name:'历史对话',exact:true}).click();assert.ok(Math.abs(await p.locator('.chat-scroll').evaluate(e=>e.scrollTop)-scroll)<3);assert.equal(await p.locator('.chat-compose input').inputValue(),'保留这条草稿');
 }
 results.checks.push('history immediately visible at desktop/390/320; closing restores reading position and draft');
 await p.getByRole('button',{name:'历史对话',exact:true}).click();await p.locator('[data-chat-thread]').last().click();await p.locator('#assistant-history-list').waitFor({state:'detached'});assert.equal(await p.locator('#assistant-history-list').count(),0);await p.getByRole('button',{name:'历史对话',exact:true}).click();await p.locator('[data-chat-new]').click();await p.locator('#assistant-history-list').waitFor({state:'detached'});assert.equal(await p.locator('.place-chat-message').count(),0);
 results.checks.push('history switching and new conversation work');
 const sourcePaths=['/demo/app.js','/demo/map.js','/demo/travel-chat.js','/demo/places-client.js','/demo/trip.js','/demo/core.js','/demo/mobile-ui.js','/demo/style.css','/sw.js'];
 const served=await p.evaluate(async paths=>Promise.all(paths.map(async path=>{const r=await fetch(path,{cache:'no-store'});return {path,status:r.status,body:await r.text()};})),sourcePaths);
 results.sourceChecks=served.map(({path,status,body})=>({path,status,matchesLocal:body===fs.readFileSync('public'+path,'utf8')}));assert.ok(results.sourceChecks.every(r=>r.status===200&&r.matchesLocal));fs.writeFileSync(`${dir}/source-check.json`,JSON.stringify(results.sourceChecks,null,2));
 assert.deepEqual(errors,[]);results.pageErrors=errors;
 await context.close();
 // Two delayed responses plus dismissal: isolated browser and recorded real POI data.
 const ctx=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),q=await ctx.newPage();q.setDefaultTimeout(10000);
 await q.addInitScript(()=>{class MapView{constructor(c){this.canvas=c;this.events={};window.qaMap=this;}add(m){if(m.content)this.canvas.append(m.content);}remove(m){m.content?.remove();}on(n,fn){this.events[n]=fn;}setZoomAndCenter(){}setFitView(){}resize(){}getZoom(){return 19;}getCenter(){return {toArray:()=>[104.0552,30.6634]};}}window.AMap={Map:MapView,Marker:class{constructor(o){Object.assign(this,o);}},Polyline:class{},Pixel:class{}};});
 await q.route('**/api/map-config',r=>r.fulfill({json:{enabled:true,key:'test',serviceHost:'/_AMapService'}}));
 let detailRequests=0;
 await q.route('**/api/places/detail?*',async r=>{detailRequests++;const id=new URL(r.request().url()).searchParams.get('id');await new Promise(resolve=>setTimeout(resolve,id===records[0].provider_id?2000:100));await r.fulfill({json:{ok:true,place:records.find(p=>p.provider_id===id)}});});
 await q.route('**/api/places/ask',r=>r.fulfill({status:503,json:{ok:false}}));
 await q.goto(base);await q.getByRole('button',{name:'开始一份旅行',exact:true}).click();await q.getByRole('textbox',{name:'城市',exact:true}).fill('成都');await q.getByRole('button',{name:'创建行程',exact:true}).click();await q.locator('#modal').waitFor({state:'hidden'});await q.getByRole('button',{name:'地图',exact:true}).click();await q.waitForFunction(()=>!!window.qaMap);
 await q.evaluate(records=>{qaMap.events.hotspotclick({id:records[0].provider_id,name:records[0].name});},records);await q.locator('.place-loading').waitFor();
 await q.evaluate(records=>{qaMap.events.hotspotclick({id:records[1].provider_id,name:records[1].name});},records);await q.locator('.guide-arrival').waitFor();await q.waitForTimeout(2100);assert.equal(await q.locator('#dialog-title').textContent(),records[1].name);
 const count=detailRequests;await q.getByRole('button',{name:'关闭弹窗',exact:true}).click();await q.locator('#modal').waitFor({state:'hidden'});
 await q.evaluate(records=>qaMap.events.hotspotclick({id:records[1].provider_id,name:records[1].name}),records);await q.locator('.guide-arrival').waitFor();assert.equal(detailRequests,count,'repeat uses session cache');
 await q.getByRole('button',{name:'关闭弹窗',exact:true}).click();await q.locator('#modal').waitFor({state:'hidden'});
 await q.evaluate(()=>qaMap.events.hotspotclick({id:'BTESTCLOSE',name:'关闭慢请求测试'}));await q.locator('.place-loading').waitFor();await q.getByRole('button',{name:'关闭弹窗',exact:true}).click();await q.locator('#modal').waitFor({state:'hidden'});await q.waitForTimeout(2200);assert.equal(await q.locator('#modal[open]').count(),0);
 results.controlledSlowNetwork={sdk:'event test double',poi:'captured live records',delayMs:2000,oldResponseIgnored:true,closeStaysClosed:true,repeatReusesCache:true};await ctx.close();
 for(const name of ['failure.txt','failure.png'])fs.rmSync(`${dir}/${name}`,{force:true});
 fs.writeFileSync(`${dir}/browser-results.json`,JSON.stringify(results,null,2));console.log(JSON.stringify(results,null,2));
}catch(e){for(const ctx of browser.contexts())for(const page of ctx.pages())await page.screenshot({path:`${dir}/failure.png`}).catch(()=>{});fs.writeFileSync(`${dir}/failure.txt`,e.stack);throw e;}finally{await browser.close();}
