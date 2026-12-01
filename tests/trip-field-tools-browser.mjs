import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {handleLocationRequest} from '../lib/location-service.mjs';
import {handleRouteRequest} from '../lib/route-service.mjs';
import {handlePlaceRequest} from '../lib/place-service.mjs';
import {createWeatherService} from '../lib/weather-service.mjs';
import {chengduDay} from './fixtures/chengdu-meals.mjs';
import {origins,mapFixture,weatherEnv,weatherFixture} from './fixtures/trip-field-tools.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4176',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for screenshots');
await mkdir(out,{recursive:true});
const env={...weatherEnv,AMAP_WEB_SERVICE_KEY:'fixture'};
const dates=Array.from({length:3},(_,i)=>new Date(Date.now()+(32+24*i)*3600000).toISOString().slice(0,10));
const result={mode:'Chrome with local provider fixtures, no external services',screens:[],checks:[]};
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
async function session(viewport,{sdk=false,deny=false,missingWeather=false,missingPlaces=false}={}){
  const ctx=await browser.newContext({viewport,serviceWorkers:'block',locale:'zh-CN',timezoneId:'Asia/Shanghai',
    ...(deny?{}:{permissions:['geolocation'],geolocation:{longitude:104.02345,latitude:30.65,accuracy:12}})});
  if(deny)await ctx.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{
    watchPosition(_success,fail){queueMicrotask(()=>fail({code:1}));return 1;},clearWatch(){}}}));
  if(sdk)await ctx.addInitScript(()=>{
    // Exercise real app listeners and coordinates without loading a geographical basemap.
    class MapView{
      constructor(canvas){this.canvas=canvas;this.events={};window.fixtureMap=this;}
      add(item){if(item.content){this.canvas.append(item.content);if(item.content.textContent?.startsWith('起点 · '))(this.origins??=[]).push(item.position);}}
      remove(item){item.content?.remove();}
      on(name,handler){this.events[name]=handler;}
      setCenter(){} setZoomAndCenter(){} setFitView(){} resize(){} panBy(){}
      getZoom(){return 16;} getCenter(){return {lng:104.05,lat:30.66};}
    }
    class Marker{constructor(options){Object.assign(this,options);}setPosition(p){this.position=p;}}
    window.AMap={Map:MapView,Marker,Circle:class{setCenter(){}setRadius(){}},Polyline:class{}};
  });
  const locCalls=[],assistantCalls=[],geoCalls=[];
  const amap=mapFixture(locCalls),weather=createWeatherService();
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==new URL(base).origin||url.pathname.startsWith('/_AMapService'))return route.abort();
    if(!url.pathname.startsWith('/api/'))return route.continue();
    const request=new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.postData()?{body:req.postData()}:{})});
    let response;
    if(url.pathname==='/api/map-config')response=Response.json({enabled:sdk,key:'fixture',serviceHost:'/_AMapService'});
    else if(url.pathname==='/api/weather')response=await weather(request,missingWeather?{}:env,weatherFixture(dates[0]));
    else if(url.pathname==='/api/location/convert'){geoCalls.push('convert');response=await handleLocationRequest(request,env,{providerFetch:amap});}
    else if(url.pathname==='/api/assistant'){assistantCalls.push(JSON.parse(req.postData()));response=await handleTravelAssistantRequest(request,env,{providerFetch:amap});}
    else if(missingPlaces)response=Response.json({ok:false,code:'QUOTA_EXCEEDED',message:'高德当月查询额度已用完'},{status:429});
    else response=await handlePlaceRequest(request,env,amap)||await handleRouteRequest(request,env,amap)||Response.json({ok:false});
    await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  const page=await ctx.newPage();page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);
  const trip=chengduDay();
  trip.days[0].date=dates[0];
  trip.days.push({...trip.days[0],day:2,date:dates[1]});
  trip.title=trip.city+' · '+trip.days.length+'天行程';
  await page.evaluate(async trip=>(await import('/demo/trip-store.js')).writeSavedTrip(localStorage,trip,null),trip);
  await page.reload();await page.locator('.bottom-nav').waitFor();
  return {ctx,page,trip,assistantCalls,geoCalls};
}
const action=(p,name)=>p.locator('[data-action="'+name+'"]:visible').first();
const nav=(p,id)=>p.locator('.bottom-nav [data-id="'+id+'"]');
const read=(p,trip)=>p.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),trip.id);
async function shot(p,name){
  await p.evaluate(()=>document.fonts.ready);
  await p.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  result.screens.push({name,viewport:p.viewportSize()});
}
try{
  const {ctx,page:p,trip}=await session({width:1440,height:920},{missingPlaces:true});
  await nav(p,'map').click();
  const sheet=p.locator('.map-sheet');
  await sheet.locator('.stop-pick').first().waitFor();
  assert.deepEqual(await sheet.locator('.stop-pick strong').allTextContents(),['成都杜甫草堂博物馆','成都大熊猫繁育研究基地','宽窄巷子景区']);
  await sheet.locator('.stop-pick').nth(1).click();
  assert.match(await sheet.locator('.sheet-selected h2').innerText(),/熊猫/);
  await sheet.locator('.sheet-selected [data-action=detail]').click();await p.locator('#modal[open]').waitFor();
  await p.getByRole('button',{name:'关闭弹窗',exact:true}).click();
  await p.locator('#modal').waitFor({state:'hidden'});
  await p.locator('.map-date [data-id="2"]').click();
  assert.match(await sheet.innerText(),/还没有地点/);
  await p.locator('.map-date [data-id="1"]').click();await p.locator('.map-page[data-map-status="diagram"]').waitFor();
  await shot(p,'desktop-map-quota');
  result.checks.push('Saved three stops, selected detail, day switch and return with POI and route quota denied');
  await action(p,'weather-open').click();await p.locator('#weather-panel .weather-hours article').first().waitFor();
  assert.match(await p.locator('#weather-panel').innerText(),/多云/);
  await shot(p,'desktop-hourly-weather');
  await p.locator('#weather-panel [data-action=weather-day][data-id="2"]').click();
  await p.waitForFunction(date=>document.querySelector('#weather-panel .weather-hours')?.dataset.date===date,dates[1]);
  assert.ok(await p.locator('#weather-panel .weather-hour').count()>0);
  assert.equal(await p.locator('#weather-panel .is-planned').count(),0);
  await action(p,'weather-close').click();
  await nav(p,'cost').click();await action(p,'budget').click();
  await p.locator('[name=budget]').fill('2000');await p.locator('[name=mealBudget]').fill('80');
  await p.locator('[form=budget-form]').click();await p.locator('#modal').waitFor({state:'hidden'});
  await action(p,'expense').click();
  await p.locator('#expense-form [name=name]').fill('午餐');await p.locator('#expense-form [name=amount]').fill('38.01');
  await p.locator('#expense-form [name=category]').selectOption('餐饮');await p.locator('#expense-form [name=date]').selectOption(dates[0]);
  await p.locator('#expense-form [name=splitMode]').selectOption('all');
  await p.locator('[form=expense-form]').click();await p.locator('.expense-list details summary').first().click();
  assert.match(await p.locator('.expense-list').innerText(),/19\.01/);assert.match(await p.locator('.expense-list').innerText(),/19\.00/);
  await shot(p,'desktop-budget');
  await nav(p,'plan').click();await action(p,'trip-dates').click();await p.locator('#trip-dates-form [name=start]').fill(dates[1]);
  await p.locator('[form=trip-dates-form]').click();await p.locator('#modal').waitFor({state:'hidden'});
  await p.reload();await nav(p,'cost').click();let stored=await read(p,trip);
  assert.equal(stored.days[0].date,dates[1]);assert.equal(stored.expenses[0].date,dates[0]);assert.equal(stored.budget,2000);assert.equal(stored.meal_budget_per_person,80);
  await action(p,'delete-expense').click();await action(p,'confirm-delete-expense').click();
  await p.locator('.expense-empty').waitFor();await p.reload();await nav(p,'cost').click();assert.deepEqual((await read(p,trip)).expenses,[]);
  await action(p,'more').click();await action(p,'undo').click();await p.locator('.expense-list .expense-delete').waitFor();
  assert.equal((await read(p,trip)).expenses[0].amount_fen,3801);
  result.checks.push('City hourly forecast with date switch and provider attribution','Budget and per-meal cap, 38.01 split 19.01/19.00, original date after shifting trip, confirmed deletion, reload and undo');
  await ctx.close();

  const mobile=await session({width:390,height:844},{deny:true,missingWeather:true,missingPlaces:true});
  const m=mobile.page;await nav(m,'map').click();
  await m.locator('.map-page[data-sheet=collapsed]').waitFor();
  await m.locator('.grab-area').click();await m.locator('.map-page[data-sheet=half]').waitFor();
  await m.locator('.grab-area').click();await m.locator('.map-page[data-sheet=expanded]').waitFor();
  assert.equal(await m.locator('.map-sheet .stop-pick').count(),3);await shot(m,'mobile-map-itinerary');
  await m.locator('.sheet-collapse').click();await m.locator('[data-action=zoom][data-id=locate]').click();
  await m.locator('.location-panel[open]').waitFor();assert.match(await m.locator('.location-panel').innerText(),/权限/);
  await m.locator('[data-location-close]').click();await action(m,'weather-open').click();
  assert.match(await m.locator('#weather-panel').innerText(),/尚未配置/);
  await shot(m,'mobile-weather-unconfigured');await action(m,'weather-close').click();
  await m.setViewportSize({width:320,height:700});await m.locator('.map-controls').waitFor();
  const bounds=await m.evaluate(()=>{const a=document.querySelector('.map-date').getBoundingClientRect(),b=document.querySelector('.map-controls').getBoundingClientRect(),edit=document.querySelector('.map-top .date-edit').getBoundingClientRect();return {dayRight:a.right,editRight:edit.right,editBottom:edit.bottom,controlsLeft:b.left,controlsTop:b.top};});
  assert.ok(bounds.editRight<=bounds.controlsLeft+1||bounds.editBottom<=bounds.controlsTop,'Map controls overlap '+JSON.stringify(bounds));
  result.checks.push('390px mobile collapsed/half/expanded itinerary, permission denial, weather unconfigured, 320px map controls');await mobile.ctx.close();

  const gps=await session({width:1280,height:840},{sdk:true}),g=gps.page;
  await g.getByRole('button',{name:'打开旅行助手'}).click();await g.locator('[data-chat-nearby]').click();
  await g.locator('.location-panel [data-location-start]').click();await g.locator('.assistant-route').first().waitFor();
  assert.equal(gps.geoCalls.length,1);assert.equal(gps.assistantCalls[0].location_context.source,'device');
  const first=g.locator('.place-chat-message.assistant').last();
  assert.match(await first.innerText(),/成都家常菜馆/);await shot(g,'desktop-nearby');
  await g.locator('[data-chat-close]').click();await nav(g,'map').click();
  const pandaPin=g.locator('.map-pin[data-activity="panda"]');
  await pandaPin.waitFor();
  await pandaPin.dispatchEvent('click');
  await pandaPin.locator('.pin-caption').waitFor();
  await pandaPin.locator('.pin-caption').dispatchEvent('click');
  await g.waitForFunction(()=>document.querySelector('.sheet-selected h2')?.textContent.includes('熊猫'));
  await g.locator('.map-sheet .stop-pick').last().click();
  await g.locator('.map-pin.active[data-activity="lanes"]').waitFor();
  result.checks.push('Selecting a map marker selects the same saved stop in the sidebar; selecting a sidebar stop highlights its marker');
  await g.locator('[data-position-options]').click();
  await g.locator('[data-location-manual]').click();await g.getByText('点击地图选择位置',{exact:true}).waitFor();
  await g.evaluate(([longitude,latitude])=>window.fixtureMap.events.click({lnglat:{getLng:()=>longitude,getLat:()=>latitude}}),origins[1]);
  await g.getByRole('button',{name:'打开旅行助手'}).click();await g.locator('[data-chat-nearby]').click();
  await g.waitForFunction(()=>document.querySelector('.chat-scroll')?.textContent.includes('杭州家常菜馆'));
  assert.equal(gps.assistantCalls.at(-1).location_context.source,'manual');
  const cell=g.locator('.place-chat-message.assistant').filter({hasText:'成都家常菜馆'}).first();
  await cell.locator('[data-assistant-view-route]').first().click();
  await g.locator('#modal.map-guide[open]').waitFor();
  const marker=await g.evaluate(()=>window.fixtureMap?.origins?.at(-1));
  assert.deepEqual(marker,origins[0]);
  await g.reload();await g.getByRole('button',{name:'打开旅行助手'}).click();await g.locator('[data-position-route]').first().waitFor();
  const saved=await g.evaluate(async id=>JSON.stringify(await (await import('/demo/assistant-memory.js')).threadsFor(id))+JSON.stringify(localStorage),gps.trip.id);
  for(const longitude of origins.map(p=>p[0]))assert.ok(!saved.includes(String(longitude)),'A precise origin was persisted');
  assert.equal((await read(g,gps.trip)).activities.length,3);
  result.checks.push('Browser geolocation → conversion → nearby, manual map click in second city, original route still selects first point, reload removes precise geometry; official itinerary intact');
  await gps.ctx.close();assert.deepEqual(errors,[]);
  console.log(JSON.stringify(result,null,2));
  await writeFile(join(out,'results.json'),JSON.stringify(result,null,2)+'\n');
}finally{await browser.close();}
