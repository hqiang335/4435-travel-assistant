import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4173', evidence=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const errors=[], checks=[];
const by=(p,name)=>p.getByRole('button',{name,exact:true});
const trip=p=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
const waitCount=(p,n)=>p.waitForFunction(n=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].activities.length===n;},n);
const shot=async(p,name)=>{if(evidence)await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});};
// Only isolated browser tests supply these provider responses. The live context
// below uses the same search UI without interceptions.
const stores=[
  ['BTESTSTAY1','杉庭酒店','100100','住宿服务'],
  ['BTESTMEAL1','葵巷餐馆','050100','餐饮服务'],
  ['BTESTTEA01','清荷茶馆','050500','餐饮服务'],
].map(([provider_id,name,typecode,category],i)=>({provider_id,name,typecode,category,city:'成都市',city_match:true,
  address:'青羊区',location:{longitude:104.06+i*.01,latitude:30.66+i*.01},photos:[]}));
async function routeTestData(ctx) {
  await ctx.route('**/api/places/search?*',r=>{
    const query=new URL(r.request().url()).searchParams.get('q');
    return r.fulfill({json:{ok:true,candidates:stores.filter(p=>p.name===query)}});
  });
  await ctx.route('**/api/places/detail?*',r=>{
    const id=new URL(r.request().url()).searchParams.get('id');
    return r.fulfill({json:{ok:true,place:stores.find(p=>p.provider_id===id)}});
  });
  await ctx.route('**/api/map-config',r=>r.fulfill({json:{enabled:false}}));
  await ctx.route('**/api/routes?*',r=>r.fulfill({json:{ok:true,status:'ok',alternatives:[{minutes:10,distance_m:450}]}}));
}
async function setup(mobile=false,live=false){
  const ctx=await browser.newContext({locale:'zh-CN',viewport:mobile?{width:390,height:844}:{width:1280,height:950},isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  if(!live)await routeTestData(ctx);
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
  await p.goto(base);await by(p,'开始一份旅行').click();
  const form=p.locator('#new-trip-form');await form.locator('[name=city]').fill('成都');
  await form.locator('[name=startDate]').fill('2026-12-02');await form.locator('[name=endDate]').fill('2026-12-04');
  await by(p,'创建行程').click();await p.locator('.day-shelves').waitFor();
  return {p,ctx};
}
async function pickStore(p,kind,id){
  const name=stores.find(p=>'amap-'+p.provider_id===id).name;
  await p.locator('.shelf-add[data-kind="'+kind+'"]').click();
  await p.locator('#shelf-search input').fill(name);await by(p,'搜索').click();
  await p.locator('.shelf-results [data-id="'+id+'"]').click();
  await p.locator('#modal').waitFor({state:'hidden'});
}
async function tapGap(p,id,before='',keyboard=false){
  const handle=p.locator('[data-shelf-place="'+id+'"] [data-shelf-handle]');
  const gap=p.locator('.place-gap[data-before="'+before+'"][data-parent=""] button');
  if(keyboard){await handle.press('Enter');await gap.press('Enter');}
  else{await handle.click();await gap.click();}
}
async function dragTo(p,source,locate,kind='mouse'){
  await source.scrollIntoViewIfNeeded();const box=await source.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  const client=kind==='touch'?await p.context().newCDPSession(p):null;
  const move=async(x,y)=>client?client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}]}):p.mouse.move(x,y);
  if(client)await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  else{await p.mouse.move(x,y);await p.mouse.down();}
  await move(x+8,y+5);
  const target=await locate();
  for(let i=1;i<=12;i++)await move(x+(target.x-x)*i/12,y+(target.y-y)*i/12);
  await p.waitForTimeout(170);
  if(client){await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await client.detach();}
  else await p.mouse.up();
}
const cardPoint=async(p,id,fraction)=>{const b=await p.locator('[data-card="'+id+'"]').boundingBox();return{x:b.x+b.width*.6,y:b.y+b.height*fraction};};
let last;
try{
  if(evidence)await mkdir(evidence,{recursive:true});
  const {p,ctx}=await setup();last=p;
  let routeRequests=0;p.on('request',r=>{if(r.url().includes('/api/routes'))routeRequests++;});
  await pickStore(p,'stay','amap-BTESTSTAY1');await pickStore(p,'meal','amap-BTESTMEAL1');await pickStore(p,'meal','amap-BTESTTEA01');
  await by(p,'选住杉庭酒店').click();await p.locator('#shelf-night [name=to]').selectOption('3');await by(p,'保存住宿').click();
  await p.locator('#modal').waitFor({state:'hidden'});
  assert.equal((await trip(p)).activities.length,0);assert.equal(routeRequests,0);
  await by(p,'地图').click();const hotel=p.locator('[data-place-id="amap-BTESTSTAY1"]');
  await hotel.waitFor();assert.equal(await hotel.getAttribute('data-visit-count'),'0');
  assert.equal(await hotel.locator('.pin-face').evaluate(el=>getComputedStyle(el).borderTopStyle),'dashed');
  assert.equal(await p.locator('.diagram-points polyline').getAttribute('points'),'');
  assert.equal(await p.locator('.map-sheet').count(),0);
  await hotel.click();assert.equal(await hotel.locator('.pin-caption').innerText(),'杉庭酒店');
  await by(p,'今日').click();await p.locator('[data-action=day][data-id="2"]').click();await p.getByText(/今晚续住/).first().waitFor();
  await p.locator('[data-action=day][data-id="3"]').click();await p.getByText('住宿 · 今天退房',{exact:true}).waitFor();
  await p.locator('[data-action=day][data-id="1"]').click();
  checks.push('按日保存、连住两晚、退房、静态地图虚线、无路线请求');
  await tapGap(p,'amap-BTESTMEAL1','',true);await waitCount(p,1);
  const lunch=(await trip(p)).activities[0].id;
  await dragTo(p,p.locator('[data-shelf-place="amap-BTESTSTAY1"] [data-shelf-handle]'),()=>cardPoint(p,lunch,.2));await waitCount(p,2);
  await tapGap(p,'amap-BTESTSTAY1');await waitCount(p,3);
  let t=await trip(p);assert.deepEqual(t.activities.map(a=>a.place),['amap-BTESTSTAY1','amap-BTESTMEAL1','amap-BTESTSTAY1']);
  assert.equal(await p.locator('#modal').isVisible(),false);await p.getByText('从酒店出发',{exact:true}).waitFor();await p.getByText('当天终点',{exact:true}).waitFor();
  await dragTo(p,p.locator('[data-shelf-place="amap-BTESTTEA01"] [data-shelf-handle]'),()=>cardPoint(p,lunch,.23));await waitCount(p,4);
  t=await trip(p);assert.deepEqual(t.activities.map(a=>a.place),['amap-BTESTSTAY1','amap-BTESTTEA01','amap-BTESTMEAL1','amap-BTESTSTAY1']);
  checks.push('真实鼠标拖入首站与两站之间、点空位返回同一酒店、松手直接保存');
  await p.locator('[data-card="'+lunch+'"] [data-action=shelf-edit]').first().click();
  await p.locator('#shelf-visit-edit [name=minutes]').fill('45');await p.locator('#shelf-visit-edit [name=note]').fill('和朋友午餐');await by(p,'保存').click();
  await p.locator('#modal').waitFor({state:'hidden'});await p.getByText('用餐 · 45 分钟 · 和朋友午餐').waitFor();
  await by(p,'地图').click();await hotel.waitFor();
  assert.equal(await hotel.count(),1);assert.equal(await hotel.locator('.pin-stations').innerText(),'1·4');
  assert.equal(await p.locator('.diagram-points polyline').evaluate(el=>el.points.length),4);
  await shot(p,'desktop-map');
  await p.reload();await hotel.waitFor();assert.equal(await hotel.getAttribute('data-visit-count'),'2');
  await by(p,'今日').click();const lastHotel=t.activities.at(-1).id;
  await p.locator('[data-card="'+lastHotel+'"] [data-action=shelf-edit]').click();await by(p,'移回备选').click();await waitCount(p,3);
  await by(p,'撤回上次修改').click();await waitCount(p,4);await by(p,'重做上次撤销').click();await waitCount(p,3);
  const firstHotel=t.activities[0].id;
  await dragTo(p,p.locator('[data-card="'+firstHotel+'"] [data-reorder-handle]'),async()=>{const b=await p.locator('[data-shelf=stay]').boundingBox();return{x:b.x+b.width*.5,y:b.y+b.height*.5};});
  await waitCount(p,2);await by(p,'地图').click();await hotel.waitFor();assert.equal(await hotel.getAttribute('data-visit-count'),'0');
  checks.push('同店单点两站号、仅到访连线、备注与用餐时长、刷新及连续撤销恢复、反向拖回');
  await by(p,'今日').click();await shot(p,'desktop-today');
  await by(p,'地点').click();
  await p.locator('[data-action=favorite][data-id="amap-BTESTMEAL1"]').click();
  await by(p,'今日').click();await p.locator('[data-action=day][data-id="2"]').click();
  await p.locator('.shelf-add[data-kind="meal"]').click();
  await p.locator('.shelf-results [data-id="amap-BTESTMEAL1"]').click();await p.locator('#modal').waitFor({state:'hidden'});
  assert.ok((await trip(p)).days[1].candidates.meal.includes('amap-BTESTMEAL1'));
  await tapGap(p,'amap-BTESTMEAL1');await waitCount(p,3);
  await p.locator('[data-action=shelf-detail][data-id="amap-BTESTMEAL1"]').first().click();
  await by(p,'再安排一次用餐').click();await p.locator('.place-gap[data-before=""][data-parent=""] button').click();await waitCount(p,4);
  assert.equal((await trip(p)).activities.filter(a=>a.place==='amap-BTESTMEAL1'&&a.day===2).length,2);
  for(const a of (await trip(p)).activities.filter(a=>a.day===2)){
    await p.locator('[data-card="'+a.id+'"] [data-action=shelf-edit]').click();await by(p,'移回备选').click();
    await p.locator('#modal').waitFor({state:'hidden'});
  }
  await p.locator('[data-action=shelf-detail][data-id="amap-BTESTMEAL1"]').first().click();await by(p,'移出当天备选').click();
  await p.locator('#modal').waitFor({state:'hidden'});await p.reload();
  const fresh=await trip(p);assert.ok(fresh.favorites.includes('amap-BTESTMEAL1'));assert.ok(fresh.days[0].candidates.meal.includes('amap-BTESTMEAL1'));assert.deepEqual(fresh.days[1].candidates.meal,[]);
  checks.push('同店从收藏进入第二天、明确重复用餐、移走与刷新保留第一天及整趟收藏');
  await ctx.close();
  const {p:m,ctx:mobile}=await setup(true);last=m;
  await pickStore(m,'stay','amap-BTESTSTAY1');await pickStore(m,'meal','amap-BTESTMEAL1');
  await tapGap(m,'amap-BTESTMEAL1');await waitCount(m,1);const row=(await trip(m)).activities[0].id;
  await dragTo(m,m.locator('[data-shelf-place="amap-BTESTSTAY1"] [data-shelf-handle]'),()=>cardPoint(m,row,.25),'touch');await waitCount(m,2);
  assert.equal((await trip(m)).activities[0].place,'amap-BTESTSTAY1');
  const [a,b]=await Promise.all([m.locator('[data-shelf=stay]').boundingBox(),m.locator('[data-shelf=meal]').boundingBox()]);assert.ok(b.y>=a.y+a.height);
  assert.equal(await m.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await shot(m,'mobile-today');checks.push('390 像素触屏拖入、双栏上下排列、无横向溢出');await mobile.close();
  if(process.env.LIVE_PLACES==='1'){
    const {p:live,ctx:lc}=await setup(false,true);last=live;
    const names=[];
    // A hotel name can also identify its restaurant, car park, or lobby in POI data.
    await live.locator('.shelf-add[data-kind="stay"]').click();
    await live.locator('#shelf-search [name=q]').fill('成都天府丽都喜来登饭店');
    const reply=live.waitForResponse(r=>r.url().includes('/api/places/search?'));
    await by(live,'搜索').click();const result=await(await reply).json();
    assert.ok(result.ok);await live.waitForFunction(()=>!document.querySelector('.shelf-results')?.textContent.includes('正在查找'));
    const shown=await live.locator('.shelf-results .shelf-choice').evaluateAll(nodes=>nodes.map(n=>n.dataset.id));
    assert.ok(shown.every(id=>result.candidates.some(p=>'amap-'+p.provider_id===id&&p.typecode?.startsWith('10'))));
    assert.equal(Object.keys((await trip(live)).place_refs).length,0);
    await live.locator('#modal [data-action=close]').click();await live.locator('#modal').waitFor({state:'hidden'});
    checks.push('同名酒店、餐饮和附属设施的检索回归：展示住宿类别及完整店名，搜索不会自动选住');
    for(const [kind,q] of [['stay','成都尼依格罗酒店'],['meal','老妈蹄花']]){
      await live.locator('.shelf-add[data-kind="'+kind+'"]').click();
      await live.locator('#shelf-search [name=q]').fill(q);
      await by(live,'搜索').click();
      const found=kind==='stay'?by(live,'添加'+q):live.locator('.shelf-results .shelf-choice').first();
      await found.waitFor({timeout:45000});names.push(await found.locator('strong').innerText());await found.click();
      await live.locator('#modal').waitFor({state:'hidden'});
    }
    const saved=await trip(live),hotelId=saved.days[0].candidates.stay[0],mealId=saved.days[0].candidates.meal[0];
    assert.ok(saved.place_refs[hotelId].providerId&&saved.place_refs[mealId].providerId);
    await tapGap(live,hotelId);await waitCount(live,1);await tapGap(live,mealId);await waitCount(live,2);
    await by(live,'地图').click();
    await live.locator('[data-place-id="'+hotelId+'"]').waitFor({timeout:60000});
    const mode=await live.locator('#map-host').getAttribute('data-status');
    await live.waitForTimeout(2300);
    await shot(live,'live-map');
    await live.reload();await live.locator('[data-place-id="'+mealId+'"]').waitFor({timeout:60000});
    await by(live,'今日').click();await live.locator('.day-shelves').waitFor();
    await shot(live,'live-today');
    checks.push('真实高德门店搜索和排入，刷新读回：'+names.join(' / ')+'，地图状态 '+mode);
    await live.locator('[data-action=day][data-id="2"]').click();
    const activityCount=(await trip(live)).activities.length;
    await live.evaluate(async({mealId})=>{
      const lib=JSON.parse(localStorage.getItem('manxing-trips-v2')),trip=lib.trips[lib.active_id],p=trip.place_refs[mealId];
      const {newThread,updateThread}=await import('/demo/assistant-memory.js');
      const t=newThread({trip,day:2});
      t.messages=[{id:'shelf-chat-replay',role:'assistant',content:'备选餐馆',sources:[],blocks:[{type:'places',places:[{provider_id:p.providerId,name:p.name,kind:'restaurant'}]}]}];
      await updateThread(t.id,()=>t);
    },{mealId});
    await by(live,'打开旅行助手').click();await live.locator('[data-assistant-shelf]').click();
    await by(live,'已存入当天备选').waitFor();await by(live,'收起旅行助手').click();
    assert.ok((await trip(live)).days[1].candidates.meal.includes(mealId));assert.equal((await trip(live)).activities.length,activityCount);
    await live.locator('[data-action=day][data-id="3"]').click();await by(live,'地点').click();
    await live.locator('[data-action=place-info][data-id="'+mealId+'"]').click();
    await live.locator('[data-action=shelf-source]').click();await live.locator('#modal').waitFor({state:'hidden'});
    assert.ok((await trip(live)).days[2].candidates.meal.includes(mealId));
    checks.push('真实门店详情、回放助手推荐卡均可存入指定日期，保存备选没有新增到访');
    await lc.close();
  }
  assert.deepEqual(errors,[]);console.log(checks.join('\n'));
  if(evidence)await writeFile(join(evidence,'browser.json'),JSON.stringify({base,checks,errors},null,2));
}catch(error){if(last&&!last.isClosed()){await shot(last,'diagnostic');console.error((await last.locator('body').innerText()).slice(-1600));}console.error(checks,errors);throw error;}
finally{await browser.close();}
