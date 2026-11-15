import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/mobile-workspace/responsive';
const records=JSON.parse(fs.readFileSync(dir+'/places.json'));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),p=await context.newPage();let requested=0,slow=false;
 await p.addInitScript(()=>{
  class MapView {
   constructor(canvas){this.canvas=canvas;this.events={};window.testMap=this;}
   add(item){if(item.content)this.canvas.append(item.content);}
   remove(item){item.content?.remove();}on(name,fn){this.events[name]=fn;}
   setZoomAndCenter(){}setFitView(){}panBy(){}getZoom(){return 17;}getCenter(){return {lng:104.06,lat:30.66};}lngLatToContainer(){return {x:180,y:240};}
  }
  window.AMap={Map:MapView,Marker:class {constructor(options){Object.assign(this,options);}getPosition(){return this.position;}},Polyline:class{},Pixel:class{},plugin:(name,cb)=>cb()};
 });
 await p.route('**/api/map-config',route=>route.fulfill({json:{enabled:true,key:'test',serviceHost:'/_AMapService'}}));
 await p.route('**/api/places/detail?*',async route=>{requested++;if(slow)await new Promise(r=>setTimeout(r,1000));await route.fulfill({json:{ok:true,place:records[new URL(route.request().url()).searchParams.get('id')]}});});
 await p.route('**/api/routes?*',route=>route.fulfill({json:{ok:false,message:'Selection test does not query routes'}}));
 await p.goto(base);await p.getByRole('button',{name:'试试成都两日慢游'}).click();await p.getByRole('button',{name:'创建这份行程'}).click();
 await p.waitForFunction(()=>window.testMap&&document.querySelector('.map-pin'));await p.waitForTimeout(300);
 await p.evaluate(()=>window.testMap.events.hotspotclick({id:'B0FFH4YYGC'}));await p.locator('[data-temporary-poi]').waitFor();await p.locator('#modal.map-guide[open]').waitFor();
 const pins=await p.locator('.map-pin').count();await p.getByRole('button',{name:'关闭弹窗',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
 assert.equal(await p.locator('[data-temporary-poi]').count(),0);assert.equal(await p.locator('.map-pin').count(),pins);
 await p.evaluate(()=>window.testMap.events.hotspotclick({id:'B0FFH4YYGC'}));await p.locator('#modal.map-guide[open]').waitFor();await p.waitForTimeout(350);
 const before=requested;await p.evaluate(()=>window.testMap.events.click({lnglat:{getLng:()=>104.06,getLat:()=>30.66}}));await p.locator('#modal').waitFor({state:'hidden'});assert.equal(await p.locator('[data-temporary-poi]').count(),0);
 assert.equal(requested,before,'blank area is dismissal, not another nearby search');
 slow=true;await p.evaluate(()=>window.testMap.events.hotspotclick({id:'B0FFGHAK5B'}));await p.waitForTimeout(350);await p.evaluate(()=>window.testMap.events.click({}));await p.waitForTimeout(1800);
 assert.equal(await p.locator('#modal[open]').count(),0,'stale request cannot reopen card');assert.equal(await p.locator('[data-temporary-poi]').count(),0);
 fs.writeFileSync(dir+'/map-selection-results.json',JSON.stringify({sdkEventDouble:true,realRecordedPoi:true,closeClearsTemporary:true,blankClearsTemporary:true,routePinsPreserved:true,noBlankSearch:true,staleRequestIgnored:true},null,2));console.log('PASS map temporary selection lifecycle');
}finally{await browser.close();}
