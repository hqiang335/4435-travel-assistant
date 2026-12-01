import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4340';
const evidence = process.env.EVIDENCE_DIR;
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const checks = [], errors = [], motion = {};
if (evidence) await mkdir(evidence, { recursive: true });
async function shot(page, filename) {
  if (evidence) await page.screenshot({ path:join(evidence,filename + '.png'), animations:'disabled' });
}
async function open(device = {}) {
  const context = await browser.newContext({ viewport:{width:1280,height:1050}, locale:'zh-CN', serviceWorkers:'block', ...device });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  // Exercise itinerary UI and persistence with repeatable activities and no provider quota.
  await context.route('**/api/map-config*', route => route.fulfill({json:{enabled:false}}));
  await page.goto(base);
  return { context, page };
}
const byName = (p, name) => p.getByRole('button', {name, exact:true});
const stored = p => p.evaluate(() => {
  const db = JSON.parse(localStorage.getItem('manxing-trips-v2'));
  return db.trips[db.active_id];
});
async function waitOrder(p, expected) {
  await p.waitForFunction(order => {
    const db = JSON.parse(localStorage.getItem('manxing-trips-v2'));
    return db.trips[db.active_id].activities.filter(a=>a.day===1).map(a=>a.id).join(',') === order;
  }, expected);
  await p.waitForFunction(order => [...document.querySelectorAll('.timeline [data-card]')].map(n=>n.dataset.card).join(',')===order,expected);
}
async function prepareGroup(p) {
  const trip = await p.evaluate(async () => {
    const {initial} = await import('/demo/trip.js');
    const {createExpense} = await import('/demo/expenses.js');
    const {writeSavedTrip} = await import('/demo/trip-store.js');
    const t = initial(true);
    t.id = 'manual-edit-browser'; t.title = '成都两日慢游';
    t.days[0].start=570; t.days[1].end=null;
    const row=(id,place,day=1,parent)=>({id,place,day,duration:20,...(parent && {parent_activity_id:parent})});
    t.activities = [row('P','park'),row('X','tea',1,'P'),row('Y','coffee',1,'P'),row('A','museum'),row('B','kuan'),
      {...row('F','station',2),locked:true,fixed:550},row('N','tea',2)];
    t.expenses=[createExpense(t,{name:'茶水',date:t.days[0].date,category:'餐饮',amount:'18',placeId:'tea'})];
    writeSavedTrip(localStorage,t,null,null);
    return t;
  });
  await p.reload();
  await byName(p,'今日').click();
  await waitOrder(p,'P,X,Y,A,B');
  return trip;
}
function handle(p,id) { return p.locator(`[data-reorder-handle][data-id="${id}"]`); }
async function grab(p, id, touch, surface = false) {
  await p.locator('.sort-source').waitFor({state:'detached'});
  const start = surface ? p.locator(`[data-card="${id}"] > .stop-body .stop-pick strong`) : handle(p,id);
  await start.scrollIntoViewIfNeeded();
  const box=await start.boundingBox(), x=box.x+box.width/2, y=box.y+box.height/2;
  const metrics=await start.evaluate(el => {
    const unit=el.closest('[data-sort-unit]'), scope=unit.parentElement;
    let clip=scope;
    while(clip.parentElement && !(/(auto|scroll)/.test(getComputedStyle(clip).overflowY) && clip.scrollHeight>clip.clientHeight)) clip=clip.parentElement;
    const bounds = clip.getBoundingClientRect();
    return { top:Math.max(0,bounds.top), bottom:Math.min(innerHeight,bounds.bottom), scroll:clip.scrollTop,
      boxes:[...scope.children].filter(n=>n.hasAttribute('data-sort-unit')).map(n=>{const r=n.getBoundingClientRect();return {id:n.dataset.sortUnit,top:r.top,bottom:r.bottom};}) };
  });
  const cdp=touch ? await p.context().newCDPSession(p) : null;
  const event=(type,cx,cy)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'||type==='touchCancel'?[]:[{x:cx,y:cy,id:1}]});
  const move=touch ? (cx,cy)=>event('touchMove',cx,cy) : (cx,cy)=>p.mouse.move(cx,cy,{steps:3});
  if(touch) await event('touchStart',x,y);
  else { await p.mouse.move(x,y); await p.mouse.down(); }
  if(touch && surface) await p.locator('.sort-source').waitFor();
  await move(x,y+9);
  await p.locator('.sort-source').waitFor();
  return {move,x,y,...metrics, async release(cancel=false) {
    if(touch) { await event(cancel?'touchCancel':'touchEnd'); await cdp.detach(); }
    else { if(cancel) await p.keyboard.press('Escape'); await p.mouse.up(); }
  }};
}
async function drag(p,from,to,edge,{touch=false,capture,surface=false}={}) {
  const g=await grab(p,from,touch,surface);
  const i=g.boxes.findIndex(b=>b.id===from), s=g.boxes[i];
  const others=g.boxes.filter(b=>b!==s);
  const destIndex=others.findIndex(b=>b.id===to)+Number(edge==='after');
  const end=g.boxes[destIndex];
  const delta=destIndex<i ? end.top-s.top : end.bottom-s.bottom;
  const scrollTop=()=>p.locator('.sort-scope').evaluate(scope=>{
    let clip=scope;
    while(clip.parentElement && !(/(auto|scroll)/.test(getComputedStyle(clip).overflowY) && clip.scrollHeight>clip.clientHeight)) clip=clip.parentElement;
    return clip.scrollTop;
  });
  const aim = scroll => g.y+delta-(scroll-g.scroll);
  let scroll=g.scroll, y=aim(scroll);
  for(let n=0;n<100 && (y<g.top+62 || y>g.bottom-62);n++){
    await g.move(g.x,y<g.top+62?g.top+6:g.bottom-6); await p.waitForTimeout(40);
    const previous=scroll; scroll=await scrollTop(); y=aim(scroll);
    if(scroll===previous && y>g.top+2 && y<g.bottom-2) break;
  }
  // A visible grip may be very close to an edge. The drop still has to be in the actual scrollport.
  y=Math.max(g.top+3,Math.min(g.bottom-3,y));
  await g.move(g.x,y);
  await p.waitForFunction(()=>[...document.querySelectorAll('.sort-peer')].some(el=>el.style.transform));
  if(capture) { await p.waitForTimeout(95); await shot(p,capture); }
  await g.release();
  return Math.abs(scroll-g.scroll);
}
try {
  const first=await open(), p=first.page;
  await byName(p,'开始一份旅行').click();
  await p.getByRole('textbox',{name:'城市',exact:true}).fill('西安');
  await p.locator('[name=startDate]').fill('2027-01-06');
  await p.locator('[name=endDate]').fill('2027-01-08');
  await byName(p,'创建行程').click();
  await p.locator('#modal').waitFor({state:'hidden'});
  const created=await stored(p);
  await byName(p,'修改行程日期').click();
  await p.getByLabel('出发日期').fill('2027-02-05');
  assert.equal(await p.getByLabel('结束日期').inputValue(),'2027-02-07');
  await p.getByLabel('结束日期').fill('2027-02-08');
  await shot(p,'desktop-dates');
  await byName(p,'保存日期').click(); await p.locator('#modal').waitFor({state:'hidden'});
  await p.reload(); await p.locator('.days').waitFor();
  const changed=await stored(p); assert.equal(changed.id,created.id);
  assert.equal(changed.days.length,4); assert.equal(changed.days[0].date,'2027-02-05');
  assert.equal(await p.locator('.days button').count(),4);
  await byName(p,'撤回上次修改').click();
  await p.waitForFunction(()=>document.querySelectorAll('.days button').length===3);
  assert.deepEqual((await stored(p)).days,created.days);
  checks.push('新建后在原行程改期，自动平移、延长、刷新与撤回');
  await first.context.close();

  const desk=await open(), q=desk.page, initial=await prepareGroup(q);
  await byName(q,'修改行程日期').click();
  await q.getByLabel('结束日期').fill(initial.days[0].date); await byName(q,'保存日期').click();
  assert.match(await q.locator('.form-feedback').innerText(),/第 2 天/);
  assert.deepEqual(await stored(q),initial);
  await q.getByLabel('结束日期').fill(initial.days[1].date);
  await q.getByLabel('出发日期').fill('2026-12-31'); await byName(q,'保存日期').click(); await q.locator('#modal').waitFor({state:'hidden'});
  let current=await stored(q); assert.equal(current.id,initial.id); assert.deepEqual(current.activities,initial.activities);
  assert.equal(current.expenses[0].date,initial.expenses[0].date); assert.equal(current.days[1].date,'2027-01-01');
  assert.equal(current.days[0].start,570); assert.equal(current.days[1].end,null);
  await byName(q,'修改行程日期').click(); await byName(q,'保存日期').click(); await q.locator('#modal').waitFor({state:'hidden'});
  assert.equal((await stored(q)).version,current.version);
  checks.push('已有行程跨年、固定安排、支出、每日时段、拒绝截掉活动日和重复保存');

  await drag(q,'P','B','after'); await waitOrder(q,'A,B,P,X,Y');
  await q.reload(); await byName(q,'今日').click(); await waitOrder(q,'A,B,P,X,Y');
  await drag(q,'Y','X','before',{capture:'desktop-area-drag'}); await waitOrder(q,'A,B,P,Y,X');
  assert.equal((await stored(q)).activities.find(a=>a.id==='Y').parent_activity_id,'P');
  await byName(q,'撤回上次修改').click(); await waitOrder(q,'A,B,P,X,Y');
  await handle(q,'B').focus(); await q.keyboard.press('ArrowUp'); await waitOrder(q,'B,A,P,X,Y');
  assert.equal(await handle(q,'B').evaluate(el=>el===document.activeElement),true);
  const beforeTap=await stored(q);
  await handle(q,'B').click();
  assert.equal(await q.locator('#modal[open], [data-action=move], [data-action=reorder-menu]').count(),0);
  assert.deepEqual(await stored(q),beforeTap);
  await drag(q,'B','A','after',{surface:true}); await waitOrder(q,'A,B,P,X,Y');
  await q.locator('[data-card="B"] .stop-pick').click(); await q.locator('[data-card="B"] .stop-actions').waitFor();
  assert.equal(await q.locator('[data-card="B"] [data-direction]').count(),0);
  await q.locator('[data-card="B"] .stop-pick').click();
  assert.equal(await q.locator('#modal[open]').count(),0);
  checks.push('桌面跨多站移动整个区域、区内换序、刷新、撤回、键盘与直接抓住卡面，轻点手柄无菜单');
  const originalVersion = (await stored(q)).version;
  const hand = await grab(q,'A',false,true);
  const sourceBox = hand.boxes.find(b=>b.id==='A'), peerBox=hand.boxes.find(b=>b.id==='B');
  const distance=peerBox.bottom-sourceBox.bottom;
  const tracking=await q.evaluateHandle(() => {
    const peer=document.querySelector('[data-sort-unit="B"]'), samples=[];
    let active=true;
    const frame=()=>{ if(!active) return; samples.push(peer.getBoundingClientRect().top);requestAnimationFrame(frame); };
    frame();
    return {finish(){active=false;return samples;}};
  });
  await hand.move(hand.x,hand.y+distance*.69); await q.waitForTimeout(215);
  assert.ok(await q.locator('.sort-source').evaluate(el=>Number(getComputedStyle(el).scale)>1));
  const samples=await tracking.evaluate(rec=>rec.finish()); await tracking.dispose();
  const shift=Math.abs(samples.at(-1)-samples[0]);
  const intermediate = samples.filter(y=>Math.abs(y-samples[0])>2 && Math.abs(y-samples.at(-1))>2).length;
  assert.ok(shift>sourceBox.bottom-sourceBox.top-8 && intermediate>=2,'peers visibly move through intermediate positions');
  await hand.move(hand.x,hand.y+8); await q.waitForTimeout(200);
  assert.ok(Math.abs(await q.locator('[data-sort-unit="B"]').evaluate(el=>el.getBoundingClientRect().top)-peerBox.top)<2);
  assert.equal((await stored(q)).version,originalVersion);
  await hand.move(hand.x,hand.y+distance*.68); await q.waitForTimeout(50); await hand.release();
  await waitOrder(q,'B,A,P,X,Y');
  assert.equal((await stored(q)).version,originalVersion+1);
  await byName(q,'撤回上次修改').click(); await waitOrder(q,'A,B,P,X,Y');
  motion.peerTravelPx=Math.round(shift);motion.intermediateFrames=intermediate;
  checks.push('逐帧观察到同级卡片让位，拖回原处时让位复原，松手只提交一次');
  await q.emulateMedia({reducedMotion:'reduce'});
  const quiet=await grab(q,'B',false);
  await quiet.move(quiet.x,quiet.y-35);
  assert.deepEqual(await q.locator('.sort-source').evaluate(el=>[getComputedStyle(el).scale,el.getAnimations().length]),['1',0]);
  await quiet.release(true); await q.locator('.sort-source').waitFor({state:'detached'});
  assert.equal(await q.locator('.sort-slot').count(),0);
  await q.emulateMedia({reducedMotion:'no-preference'});
  checks.push('减少动态效果下卡片可拖动，取消手势后无占位残留');
  const beforeCancel=await stored(q), cancel=await grab(q,'Y',false);
  await cancel.move(cancel.x,cancel.y-65); await cancel.release(true);
  await q.locator('.sort-source').waitFor({state:'detached'}); assert.deepEqual(await stored(q),beforeCancel);
  const invalid=await grab(q,'X',false);
  await invalid.move(4,invalid.y); await invalid.release();
  await q.locator('.sort-source').waitFor({state:'detached'}); assert.deepEqual(await stored(q),beforeCancel);
  await q.locator('[data-action=day][data-id="2"]').click();
  await handle(q,'N').focus(); await q.keyboard.press('ArrowUp');
  await q.waitForFunction(()=>document.querySelector('#toast').textContent.includes('晚于'));
  assert.deepEqual(await stored(q),beforeCancel);
  checks.push('取消手势和与固定时刻冲突的排序保留原版本');
  await q.locator('[data-action=day][data-id="1"]').click();
  await byName(q,'地图').click();
  assert.equal(await q.locator('.map-sheet').count(),0);
  await byName(q,'今日').click();
  await drag(q,'X','Y','after'); await waitOrder(q,'A,B,P,Y,X');
  await byName(q,'地图').click();
  await q.locator('#map-host [data-activity="Y"]').waitFor();
  assert.equal(await q.locator('#map-host [data-activity="Y"]').getAttribute('aria-label').then(s=>s.includes('3.1')),true);
  await byName(q,'修改行程日期').click();
  assert.equal(await q.getByLabel('出发日期').inputValue(),'2026-12-31');
  await byName(q,'取消').click(); await q.locator('#modal').waitFor({state:'hidden'});
  checks.push('今日排序同步到全幅地图，地图可直接改期');

  // Two live tabs share the same local library.
  await byName(q,'修改行程日期').click();
  const second=await desk.context.newPage(); await second.goto(base); await byName(second,'今日').click();
  await handle(second,'B').focus(); await second.keyboard.press('ArrowUp'); await waitOrder(second,'B,A,P,Y,X');
  await q.waitForFunction(()=>document.querySelector('#toast').textContent.includes('另一标签页'));
  await q.getByLabel('出发日期').fill('2027-02-01'); await byName(q,'保存日期').click();
  assert.match(await q.locator('.form-feedback').innerText(),/已改变/);
  assert.equal((await stored(q)).days[0].date,'2026-12-31');
  checks.push('另一标签页先保存时，旧表单不能覆盖较新行程');
  const shared=new URL(base);shared.hash='plan='+encodeURIComponent(Buffer.from(JSON.stringify(await stored(q))).toString('base64'));
  const snapshot = await desk.context.newPage();
  await snapshot.goto(shared.href); await byName(snapshot,'今日').click(); await snapshot.locator('.read-only').waitFor();
  assert.equal(await snapshot.locator('[data-reorder-handle],[data-shelf-handle],[data-action=shelf-pick],[data-action=shelf-gap],[data-action=trip-dates]').count(),0);
  checks.push('只读分享中没有改期与拖动入口');
  await desk.context.close();

  const mobile=await open({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true}), m=mobile.page;
  await prepareGroup(m);
  const scrollPane=m.locator('.today-page'), initialTop=await scrollPane.evaluate(el=>el.scrollTop), cdp=await m.context().newCDPSession(m);
  const scrollVersion=(await stored(m)).version;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:240,y:610}]});
  for(let y=590;y>=375;y-=25){
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:240,y}]});
    await m.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await cdp.detach();
  assert.ok(await scrollPane.evaluate(el=>el.scrollTop)>initialTop+40,'ordinary touch swipe scrolls the page');
  assert.equal((await stored(m)).version,scrollVersion);
  await scrollPane.evaluate(el => new Promise(resolve => {
    let last = el.scrollTop, still = 0;
    function frame() {
      still = last === el.scrollTop ? still + 1 : 0;
      last = el.scrollTop;
      if (still >= 8) resolve(); else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }));
  await drag(m,'Y','X','before',{touch:true,surface:true,capture:'mobile-area-drag'}); await waitOrder(m,'P,Y,X,A,B');
  const scrolled=await drag(m,'B','P','before',{touch:true}); await waitOrder(m,'B,P,Y,X,A');
  assert.ok(scrolled>25,'edge scroll should reveal a distant target on a narrow screen');
  await drag(m,'P','A','after',{touch:true}); await waitOrder(m,'B,A,P,Y,X');
  const stamp=(await stored(m)).version, cancelled=await grab(m,'Y',true);
  await cancelled.release(true); assert.equal((await stored(m)).version,stamp);
  const gripSize=await handle(m,'Y').boundingBox(); assert.ok(gripSize.width>=44&&gripSize.height>=44);
  assert.ok(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await m.reload(); await byName(m,'今日').click(); await waitOrder(m,'B,A,P,Y,X');
  await shot(m,'mobile-order');
  await byName(m,'修改行程日期').tap(); await shot(m,'mobile-dates');
  await byName(m,'取消').tap(); await m.locator('#modal').waitFor({state:'hidden'});
  await m.setViewportSize({width:320,height:650}); await byName(m,'地图').tap();
  assert.ok((await m.locator('.map-date').boundingBox()).width>=53);
  await byName(m,'修改行程日期').tap(); await m.locator('#trip-dates-form').waitFor();
  checks.push('手机 Chromium 触摸拖动、卡片滑动浏览、边缘自动滚动、触摸取消、刷新以及手柄尺寸');
  await mobile.context.close();

  // A provider-shaped trip exercises the normal route request path with reproducible replies.
  const routed=await open(), live=routed.page, calls=[];
  let pendingRoute = null;
  const places=['A','B','C'].map((name,i)=>({provider_id:'B000TEST0'+i,name:'地点 '+name,city:'杭州',city_code:'0571',
    location:{longitude:120.01+0.01*i,latitude:30.2}}));
  await live.route('**/api/places/detail?*', r=>r.fulfill({json:{ok:true,place:places.find(place=>place.provider_id===new URL(r.request().url()).searchParams.get('id'))}}));
  await live.route('**/api/routes?*', async r=>{
    calls.push(Object.fromEntries(new URL(r.request().url()).searchParams));
    if (pendingRoute) await pendingRoute;
    return r.fulfill({json:{ok:true,status:'ok',alternatives:[{minutes:15,mode:'transit',polylines:[],fare:null}],source:{}}});
  });
  await live.evaluate(async records=>{
    const {createTrip,placeReference}=await import('/demo/trip.js'), {writeSavedTrip}=await import('/demo/trip-store.js');
    const trip=createTrip({city:'杭州',startDate:'2026-12-04',endDate:'2026-12-04'});
    records.forEach((record,i)=>{
      const ref=placeReference(record);trip.place_refs[ref.id]=ref;
      trip.activities.push({id:['A','B','C'][i],place:ref.id,day:1,duration:30,travel_mode:'transit'});
    });
    writeSavedTrip(localStorage,trip,null,null);
  },places);
  await live.reload(); await byName(live,'今日').click();
  await live.waitForFunction(()=>document.querySelector('#route-message')?.textContent.includes('交通已更新'));
  await byName(live,'修改行程日期').click(); await live.getByLabel('出发日期').fill('2027-01-08');
  await byName(live,'保存日期').click(); await live.locator('#modal').waitFor({state:'hidden'});
  const newDate = calls.filter(q=>q.departure_at.startsWith('2027-01-08'));
  assert.deepEqual(newDate.map(q=>q.departure_at.slice(11,16)),['09:30','10:15']);
  const previousCount=calls.length;
  let allowRoute;
  pendingRoute = new Promise(resolve=>{allowRoute=resolve;});
  await drag(live,'C','A','before');
  await live.locator('.sort-landing').waitFor();
  await live.waitForTimeout(240);
  assert.equal((await stored(live)).activities.map(a=>a.id).join(','),'A,B,C');
  const painted=await live.locator('[data-card]').evaluateAll(cards=>cards.map(c=>({id:c.dataset.card,y:c.getBoundingClientRect().top})).sort((a,b)=>a.y-b.y).map(c=>c.id));
  assert.deepEqual(painted,['C','A','B'],'while routes are pending, the landed order stays on screen');
  assert.equal(await live.locator('[data-card="C"] .stop-number').textContent(),'1');
  const nextPaint = live.evaluate(()=>new Promise(resolve=>{
    const selector='[data-card="C"]', old=document.querySelector(selector);
    let last=old.getBoundingClientRect().top;
    function observe(){
      const node=document.querySelector(selector), y=node.getBoundingClientRect().top;
      if(node!==old) {resolve(Math.abs(y-last));return;}
      last=y;requestAnimationFrame(observe);
    }
    requestAnimationFrame(observe);
  }));
  allowRoute(); pendingRoute=null; await waitOrder(live,'C,A,B');
  motion.dropRepaintGapPx=Math.round(await nextPaint*10)/10;
  assert.ok(motion.dropRepaintGapPx<12,'the actual saved card continues from the painted landing position');
  checks.push('延迟交通核验时卡片留在松手位置，写入完成后逐帧核对重绘衔接');
  assert.deepEqual(calls.slice(previousCount).map(q=>[q.origin.split(',')[0],q.destination.split(',')[0]]),
    [['120.030000','120.010000'],['120.010000','120.020000']]);
  assert.deepEqual(calls.slice(previousCount).map(q=>q.departure_at.slice(0,16)),['2027-01-08T09:30','2027-01-08T10:15']);
  checks.push('受控路线接口核对改期后的公交日期与发车时刻、拖动后的相邻起终点');
  await routed.context.close();
  assert.deepEqual(errors,[]);
  const report={base,checks,motion,browserErrors:errors};
  if(evidence) await writeFile(join(evidence,'checks.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report,null,2));
} catch(error) {
  for(const ctx of browser.contexts()) for(const p of ctx.pages()) await shot(p,'failure').catch(()=>{});
  console.error('Completed:', checks, 'Browser errors:', errors);
  throw error;
} finally { await browser.close(); }
