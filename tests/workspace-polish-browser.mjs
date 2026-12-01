import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {handlePlaceRequest} from '../lib/place-service.mjs';
import {handleRouteRequest} from '../lib/route-service.mjs';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {createExpense} from '../public/demo/expenses.js';
import {chengduDay} from './fixtures/chengdu-meals.mjs';
import {mapFixture} from './fixtures/trip-field-tools.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4176';
const out=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({channel:'chrome'});
const report={mode:'Isolated Chrome profile. Place, route and greeting fixtures; real browser storage and UI.',checks:[],screens:[]};
if(out)await mkdir(out,{recursive:true});
const errors=[],questions=[];
const ctx=await browser.newContext({viewport:{width:1440,height:930},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
const p=await ctx.newPage();p.setDefaultTimeout(10000);
p.on('pageerror',e=>errors.push(e.message));
const amap=mapFixture(),env={AMAP_WEB_SERVICE_KEY:'fixture'};
await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.origin!==new URL(base).origin||u.pathname.startsWith('/_AMapService'))return route.abort();
  if(!u.pathname.startsWith('/api/'))return route.continue();
  const request=new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.postData()?{body:req.postData()}:{})});
  let result;
  if(u.pathname==='/api/map-config')result=Response.json({enabled:false});
  else if(u.pathname==='/api/weather')result=Response.json({ok:false,message:'测试天气未启用'},{status:503});
  else if(u.pathname==='/api/assistant/preferences')result=Response.json({ok:true,decision:{mode:'answer',operations:[]}});
  else if(u.pathname==='/api/assistant'){
    questions.push(req.postDataJSON());
    result=await handleTravelAssistantRequest(request,env,{providerFetch:amap,modelFetch:()=>{throw Error('Unexpected model call for greeting');}});
  }else result=await handlePlaceRequest(request,env,amap)||await handleRouteRequest(request,env,amap)||Response.json({ok:false});
  return route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:Buffer.from(await result.arrayBuffer())});
});
const action=name=>p.locator('[data-action="'+name+'"]:visible').first();
const nav=id=>p.locator('.bottom-nav [data-id="'+id+'"]');
const bubble=p.getByRole('button',{name:'打开旅行助手',exact:true});
const history=p.getByRole('button',{name:'历史对话',exact:true});
const input=p.getByRole('textbox',{name:'追问'});
const grip=p.getByRole('separator',{name:'调整旅行助手宽度'});
const modal=p.locator('#modal[open]');
const stop=id=>p.locator('[data-card="'+id+'"]:visible');
const checked=message=>{report.checks.push(message);console.log('✓ '+message);};
async function shot(page,name){
  if(!out)return;
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  report.screens.push({name,viewport:page.viewportSize()});
}
const saved=id=>p.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),id);
const active=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id);
const whenCount=(id,count)=>p.waitForFunction(({id,count})=>JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[id]?.activities?.length===count,{id,count});
const noOverflow=()=>p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
async function centered(thumb){
  const offset=await thumb.evaluate(el=>{
    const box=el.getBoundingClientRect(),glyph=el.querySelector('svg').getBoundingClientRect();
    return [Math.abs(box.x+box.width/2-glyph.x-glyph.width/2),Math.abs(box.y+box.height/2-glyph.y-glyph.height/2)];
  });
  assert.ok(offset.every(x=>x<=1),'placeholder center offset '+offset);
}
try{
  await p.goto(base);
  await p.getByRole('heading',{name:'下一站，想去哪？'}).waitFor();
  assert.equal(await p.locator('.trip-welcome button:visible').count(),1);
  assert.doesNotMatch(await p.locator('.trip-welcome').innerText(),/长期|偏好|记忆/);
  await shot(p,'welcome');
  await action('new').click();await p.locator('#new-trip-form').waitFor();
  await p.getByRole('button',{name:'关闭弹窗',exact:true}).click();
  checked('首次入口只有一个主操作，能打开创建表单');

  const trip=chengduDay();trip.title='成都慢游';
  trip.expenses=[createExpense(trip,{name:'已付门票',amount:'38',date:trip.days[0].date,category:'门票',placeId:trip.activities[1].place})];
  const archives=await p.evaluate(async trip=>{
    const {writeSavedTrip}=await import('/demo/trip-store.js');
    const {newThread,updateThread}=await import('/demo/assistant-memory.js');
    writeSavedTrip(localStorage,trip,null);
    const old=newThread({trip,day:1});
    delete old.tripTitle;delete old.tripDate; // Original record predates the history directory.
    old.title='带家人逛成都';old.draft='逛完草堂想去哪里';old.updated=1;
    old.messages=[{role:'user',id:'u1',content:'我们想留一个轻松的下午。'},{role:'assistant',id:'a1',content:'草堂之后可以留出午休。'}];
    await updateThread(old.id,()=>old);
    const orphan=newThread({trip:{...trip,id:'former-trip',title:'苏州旧行程',city:'苏州'},day:1});
    orphan.title='园林散步';orphan.messages=[{role:'user',id:'orphan',content:'想在拙政园里散步。'}];
    await updateThread(orphan.id,()=>orphan);
    localStorage.setItem('manxing-place-conversations-v1',JSON.stringify([{id:'migrated',trip:'former-trip',city:'苏州',title:'旧版苏州对话',place:{name:'观前街'},messages:[{role:'user',content:'观前街'}]}]));
    return {old:old.id,orphan:orphan.id};
  },trip);
  await p.reload();await nav('plan').click();await stop('cottage').waitFor();
  await p.waitForFunction(()=>document.querySelector('#route-message')?.textContent==='交通已更新');
  await centered(stop('cottage').locator('.place-thumbnail'));
  await stop('cottage').locator('.place-thumbnail').evaluate(el=>{
    const img=document.createElement('img');img.dataset.placeThumbnail='';img.src='/__missing_thumbnail_test__.png';el.append(img);
  });
  await p.waitForFunction(()=>!document.querySelector('[data-card="cottage"] img[data-place-thumbnail]')||document.querySelector('[data-card="cottage"] img[data-place-thumbnail]').hidden);
  const thumbnail=stop('cottage').locator('.place-thumbnail');
  await centered(thumbnail);
  await thumbnail.evaluate(el=>{
    const img=document.createElement('img');img.dataset.placeThumbnail='';img.src='/demo/assets/park.svg';el.append(img);
  });
  const loaded=thumbnail.locator('img[data-loaded]');await loaded.waitFor();
  assert.ok(await loaded.evaluate(img=>img.complete&&img.naturalWidth>0&&getComputedStyle(img).opacity==='1'&&img.offsetWidth===img.parentElement.offsetWidth&&img.offsetHeight===img.parentElement.offsetHeight));
  await loaded.evaluate(img=>img.remove());await shot(p,'today');
  const before=await saved(trip.id);
  await stop('panda').locator('[data-action=remove-stop]').click();await whenCount(trip.id,2);
  assert.deepEqual((await saved(trip.id)).expenses,before.expenses);
  assert.deepEqual((await saved(trip.id)).place_refs,before.place_refs);
  await p.locator('#toast button').click();await whenCount(trip.id,3);
  assert.deepEqual((await saved(trip.id)).activities,before.activities);
  await nav('map').click();await p.locator('.map-sheet').waitFor();
  await centered(stop('cottage').locator('.place-thumbnail'));
  await stop('panda').locator('.stop-pick').click();
  await stop('panda').locator('[data-action=remove-stop]').click();await whenCount(trip.id,2);
  await p.reload();await nav('map').click();await p.locator('.map-sheet [data-card="cottage"]').waitFor();
  assert.deepEqual(await p.locator('.map-sheet [data-card]').evaluateAll(rows=>rows.map(r=>r.dataset.card)),['cottage','lanes']);
  assert.doesNotMatch(await p.locator('.sheet-selected').innerText(),/熊猫/);
  await nav('plan').click();await action('undo').click();await whenCount(trip.id,3);
  await action('redo').click();await whenCount(trip.id,2);
  await action('undo').click();await whenCount(trip.id,3);
  checked('今日和地图都可移除站点，刷新后列表与选中站一致，连续撤回/重做保留旧站点、地点资料和已付记录');

  const setStops=async changes=>p.evaluate(async({id,changes})=>{
    const {readSavedTrip,writeSavedTrip}=await import('/demo/trip-store.js'),s=readSavedTrip(localStorage,id),v=s.version;
    const {arrangeGroups}=await import('/demo/trip-groups.js');
    s.activities.forEach(a=>Object.assign(a,changes[a.id]));s.activities=arrangeGroups(s.activities);s.version++;writeSavedTrip(localStorage,s,v);
  },{id:trip.id,changes});
  await setStops({lanes:{parent_activity_id:'cottage'},panda:{day_pinned:true}});
  await p.reload();await nav('plan').click();await stop('cottage').waitFor();
  assert.equal(await stop('panda').locator('[data-action=remove-stop]').count(),0);
  await stop('cottage').locator('[data-action=remove-stop]').click();await modal.waitFor();
  await modal.getByText('取消',{exact:true}).click();assert.equal((await saved(trip.id)).activities.length,3);
  await stop('cottage').locator('[data-action=remove-stop]').click();await action('confirm-remove-stop').click();await whenCount(trip.id,2);
  assert.equal((await saved(trip.id)).activities.find(a=>a.id==='lanes').parent_activity_id,undefined);
  await p.locator('#toast button').click();await whenCount(trip.id,3);
  assert.equal((await saved(trip.id)).activities.find(a=>a.id==='lanes').parent_activity_id,'cottage');
  await action('undo').click();
  await p.waitForFunction(id=>!JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[id].activities.some(a=>a.parent_activity_id||a.day_pinned),trip.id);
  checked('固定站受保护，移除区域须确认，子站保留并可恢复原层级；两种卡面和坏图占位都居中');

  for(const width of [1440,1024,960]){
    await p.setViewportSize({width,height:900});
    await bubble.focus();await p.keyboard.press('Home');
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const fits=await bubble.evaluate(el=>{
      const rect=el.getBoundingClientRect(),label=el.querySelector('.launcher-label'),r=document.createRange();
      r.selectNodeContents(label);const boxes=r.getClientRects();
      return boxes.length===1&&boxes[0].left>=rect.left&&boxes[0].right<=rect.right&&rect.right<=innerWidth;
    });
    assert.ok(fits,'single-line launcher at '+width);
  }
  await p.setViewportSize({width:1440,height:930});await bubble.click();await grip.waitFor();
  const width=()=>grip.evaluate(el=>Math.round(el.parentElement.getBoundingClientRect().width));
  const initial=await width(),box=await grip.boundingBox(),x=box.x+6,y=box.y+box.height*.5;
  await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-175,y,{steps:12});await p.mouse.up();
  assert.ok(await width()>=initial+160);
  await grip.focus();const pointerWidth=await width();await p.keyboard.press('ArrowLeft');assert.equal(await width(),pointerWidth+24);
  const chosen=await width();await p.reload();await bubble.click();await grip.waitFor();
  assert.equal(await width(),chosen);await shot(p,'chat-wide');
  await grip.focus();await p.keyboard.press('Home');assert.equal(await width(),360);
  const toolbarFits=await p.locator('.assistant-context').evaluate(el=>el.scrollWidth<=el.clientWidth+1);
  assert.ok(toolbarFits,'toolbar at 360px');
  await p.keyboard.press('End');assert.equal(await width(),Number(await grip.getAttribute('aria-valuemax')));
  await grip.dblclick();assert.equal(await width(),initial);
  await p.getByRole('button',{name:'收起旅行助手'}).click();
  checked('960/1024/1440px 贴边按钮保持单行；桌面鼠标与键盘调宽、上下限、双击复位和刷新记忆通过');

  await action('trips').click();await modal.locator('[data-action=new]').click();
  await p.locator('#new-trip-form [name=city]').fill('杭州');await p.locator('[form=new-trip-form]').click();
  await p.waitForFunction(()=>document.querySelector('.trip-switch')?.textContent.includes('杭州'));
  const second=await active();assert.notEqual(second,trip.id);
  await bubble.click();await input.fill('杭州草稿只留在这里');await history.click();
  const old=p.locator('[data-chat-thread="'+archives.old+'"]'),orphan=p.locator('[data-chat-thread="'+archives.orphan+'"]');
  await old.waitFor();const owners=await p.locator('.history-trip h3').allTextContents();
  assert.ok(owners.includes('成都慢游')&&owners.some(s=>s.includes('杭州'))&&owners.includes('苏州旧行程'));
  await shot(p,'history');await orphan.click();await modal.getByText('想在拙政园里散步。').waitFor();
  assert.equal(await modal.locator('[data-archive-resume]').count(),0);await modal.locator('[data-archive-back]').click();
  await old.click();await modal.getByText('我们想留一个轻松的下午。').waitFor();
  assert.match(await modal.locator('.history-transcript').innerText(),/草堂之后可以留出午休/);
  assert.equal(await active(),second);await modal.locator('[data-archive-back]').click();await old.click();
  await modal.locator('[data-archive-resume]').click();
  await p.waitForFunction(()=>document.querySelector('[name=question]')?.value==='逛完草堂想去哪里');
  assert.equal(await active(),trip.id);await input.fill('谢谢');
  const answered=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant');
  await p.getByRole('button',{name:'发送',exact:true}).click();assert.equal((await answered).status(),200);
  await p.waitForFunction(()=>!document.querySelector('[data-chat-scope]').disabled);
  const sent=questions.at(-1);
  assert.equal(sent.conversation_id,archives.old);assert.equal(sent.trip.id,trip.id);assert.ok(!JSON.stringify(sent).includes('杭州草稿'));
  assert.ok(await p.evaluate(async id=>(await (await import('/demo/assistant-memory.js')).threadsFor(id)).some(t=>t.draft==='杭州草稿只留在这里'),second));
  checked('实际新建杭州行程后可预览成都旧版对话、返回目录或回到成都续聊；发送载荷归属原行程且杭州草稿独立');

  await history.click();const legacy=p.locator('[data-chat-delete="legacy-migrated"]');
  await legacy.click();await legacy.waitFor({state:'detached'});
  await p.reload();await bubble.click();await history.click();await old.waitFor();
  assert.equal(await legacy.count(),0);
  await p.getByRole('button',{name:'收起旅行助手'}).click();
  await p.setViewportSize({width:390,height:844});await p.emulateMedia({reducedMotion:'reduce'});
  await p.reload();await nav('plan').click();
  assert.equal(await bubble.locator('.launcher-label').isVisible(),false);
  await centered(stop('cottage').locator('.place-thumbnail'));await bubble.click();await input.waitFor();assert.ok(await noOverflow());
  assert.equal(await grip.isVisible(),false);await shot(p,'mobile-chat');
  await history.click();await old.waitFor();assert.ok(await noOverflow());await shot(p,'mobile-history');
  await p.setViewportSize({width:320,height:670});assert.ok(await noOverflow());
  await p.getByRole('button',{name:'收起旅行助手'}).click();await bubble.waitFor();
  checked('390/320px 手机视口、减少动态效果、助手打开/收起和跨行程历史可用，旧迁移对话删除后刷新不会重现');

  const shared=await saved(trip.id);
  await p.goto(base+'/#plan='+encodeURIComponent(Buffer.from(JSON.stringify(shared)).toString('base64')));await p.reload();
  await p.locator('.read-only').waitFor();assert.equal(await p.locator('[data-action=remove-stop]').count(),0);
  await bubble.click();await history.click();await p.locator('.assistant-history-list .history-trip').first().waitFor();
  assert.ok(!(await p.locator('.assistant-history-list').innerText()).includes('杭州'));
  assert.ok(!(await p.locator('.assistant-history-list').innerText()).includes('苏州'));
  await p.goto(base);await p.reload();
  await p.evaluate(async()=>{
    const {listSavedTrips,deleteSavedTrips}=await import('/demo/trip-store.js');
    await deleteSavedTrips(localStorage,listSavedTrips(localStorage));
  });
  await p.reload();await action('chat-archive').click();await modal.locator('[data-chat-thread="'+archives.old+'"]').click();
  await modal.getByText('我们想留一个轻松的下午。').waitFor();
  assert.equal(await modal.locator('[data-archive-resume]').count(),0);
  checked('只读分享隐藏其他行程历史与移除操作，全部行程移除后仍能从首页查阅本机对话');

  if(process.env.LIVE_WEATHER==='1'){
    const live=await browser.newContext({viewport:{width:1280,height:860},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
    const page=await live.newPage();page.setDefaultTimeout(30000);
    const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
    const samples=[];
    for(const [scope,location] of [['city',{}],['district',{district:'青羊区'}],['place',{place_id:'B001C06EMZ'}]]){
      const params=new URLSearchParams({city:'成都',date,...location});
      const response=await live.request.get(base+'/api/weather?'+params);
      assert.equal(response.status(),200);const d=await response.json();
      assert.ok(d.ok&&d.hours.length&&d.hours.every(h=>Number.isFinite(h.temperature_c)));
      assert.equal(d.location.scope,scope);
      samples.push({location:d.location.name,scope:d.location.scope,geocoder:d.location.geocoder,source:d.source?.name||d.source?.provider,date,hours:d.hours.length,fetched_at:d.fetched_at});
    }
    await page.goto(base);
    await page.evaluate(async date=>{
      const {createTrip}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
      writeSavedTrip(localStorage,createTrip({city:'成都',startDate:date,endDate:date}),null);
    },date);
    await page.reload();await page.locator('[data-action=weather-open]:visible').first().click();
    await page.locator('[data-action=weather-browse]').click();
    const hours=page.locator('#weather-panel .weather-hours article');await hours.first().waitFor();
    assert.equal(await hours.count(),samples[0].hours);
    assert.match(await page.locator('#weather-panel').innerText(),/和风天气/);
    await shot(page,'weather-live');report.weather={mode:'Live local preview API with configured providers',samples,browserHours:await hours.count()};
    checked('本机真实端点返回成都、青羊区和杜甫草堂的小时预报；界面可用小时数与城市接口一致');
    if(process.env.LIVE_MAP==='1'){
      const itinerary=chengduDay();itinerary.days[0].date=date;
      await page.evaluate(async trip=>(await import('/demo/trip-store.js')).writeSavedTrip(localStorage,trip,null),itinerary);
      await page.reload();await page.locator('.bottom-nav [data-id="map"]').click();
      await page.waitForFunction(()=>document.querySelector('.map-page')?.dataset.mapStatus==='ready'&&
        Array.from(document.querySelectorAll('.map-sheet .time-range')).filter(b=>b.textContent.includes('–')).length===3,null,{timeout:60000});
      await page.locator('.map-sheet [data-card="panda"] .stop-pick').click();
      await page.waitForFunction(()=>document.querySelector('.sheet-selected h2')?.textContent.includes('熊猫'));
      assert.equal(await page.locator('.map-sheet [data-action=remove-stop]').count(),3);
      await page.waitForFunction(()=>Array.from(document.querySelectorAll('.map-sheet img[data-place-thumbnail]')).every(img=>img.hidden||img.hasAttribute('data-loaded')));
      await shot(page,'map-live');
      report.map={mode:'Live AMap SDK, routes and place details on an isolated three-stop trip',status:await page.locator('#map-status').innerText(),stops:await page.locator('.map-sheet .stop-pick strong').allTextContents()};
      checked('真实高德地图、三站时间和所选站点同时显示；每站都有移除入口');
    }
    await live.close();
  }
  assert.deepEqual(errors,[]);report.consolePageErrors=errors.length;
  if(out)await writeFile(join(out,'checks.json'),JSON.stringify(report,null,2)+'\n');
}finally{await browser.close();}
