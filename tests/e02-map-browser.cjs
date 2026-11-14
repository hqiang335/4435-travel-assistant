const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const dir='docs/verification/e02-product', base=process.env.DEMO_URL || 'http://127.0.0.1:4195';
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try {
  const c=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await c.addInitScript(()=>{
   document.addEventListener('load',e=>{
     if(!e.target.src?.includes('webapi.amap.com/maps?v=2')||!window.AMap?.Map) return;
     const Original=window.AMap.Map;
     window.AMap.Map=new Proxy(Original,{construct(target,args){const map=new target(...args);window.qaMap=map;return map;}});
   },true);
  });
  const p=await c.newPage();const errors=[], mapTaps=[];
  p.on('pageerror',e=>errors.push(e.message)); await p.goto(base);
  await p.evaluate(async()=>{
    const {createTrip}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
    writeSavedTrip(localStorage,createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-15'}),null,null);
  });await p.reload();
  const original=await p.evaluate(()=>localStorage.getItem('manxing-trips-v2'));
  await p.getByRole('button',{name:'地图',exact:true}).click();
  await p.waitForFunction(()=>window.qaMap && ['ready','partial'].includes(document.querySelector('#map-host')?.dataset.status),null,{timeout:60000});
  const poi=[
    ['B001C8O6WT','钟水饺(人民公园店)',104.059012,30.656754],
    ['B0FFG9HS28','人民公园-海棠春坞',104.059064,30.656358],
    ['B0I1R98J1Z','梧桐巷蛋烘糕',104.058705,30.657011],
    ['B0FFI6YYFT','少城视井文创产业园区',104.057518,30.661485]
  ];
  for(const [id,name,lng,lat] of poi){
    await p.evaluate(([x,y])=>window.qaMap.setZoomAndCenter(19,[x,y],true),[lng,lat]);
    await p.waitForTimeout(850);
    const pt=await p.evaluate(([x,y])=>{const v=qaMap.lngLatToContainer([x,y]),r=document.querySelector('#amap-canvas').getBoundingClientRect(); return {x:r.x+v.x,y:r.y+v.y};},[lng,lat]);
    const elem=await p.evaluate(([x,y])=>document.elementFromPoint(x,y)?.className,[pt.x,pt.y]);
    console.log('tap',name,pt,elem);
    await p.touchscreen.tap(pt.x,pt.y);
    await p.locator('#modal[open] #dialog-title').waitFor({timeout:12000});
    let first=await p.locator('#dialog-title').innerText(), throughRelated=false;
    if(first!==name && first!=='这个位置附近'){
     await p.getByRole('button',{name:'查看这一带的其他地点'}).click();
     await p.locator('[data-map-choice]').first().waitFor(); throughRelated=true;first='这个位置附近';
    }
    if(first==='这个位置附近') await p.locator('[data-map-choice="'+id+'"]').click();
    await p.locator('#modal[open] #place-assistant').waitFor();
    const actual=await p.locator('#dialog-title').innerText();
    assert.equal(actual,name);
    mapTaps.push({id,name,action:'touchscreen tap',via:throughRelated?'adjacent label → nearby choice':first===actual?'native POI':'65 m candidate selection'});
    console.log(name,mapTaps.at(-1).via);
    if(id===poi[0][0]){
      await p.locator('#modal .guide-summary').waitFor({timeout:14000}).catch(()=>{});
      await p.locator('#modal img.detail-hero').evaluateAll(images=>Promise.all(images.map(i=>i.decode().catch(()=>{}))));
      await p.screenshot({path:dir+'/map-zhongshuijiao.png'});
      const count=await p.locator('#modal .guide-articles a').count();
      mapTaps.at(-1).article_count=count;
    }
    await p.getByRole('button',{name:'关闭弹窗'}).click();
  }
  assert.equal(await p.evaluate(()=>localStorage.getItem('manxing-trips-v2')),original);
  // The preceding four taps were read-only. An explicit add is the first trip mutation.
  await p.getByRole('button',{name:'地点',exact:true}).click();
  await p.locator('#search').fill('钟水饺人民公园店');await p.locator('#search-form button[type=submit]').click();
  await p.locator('[data-place="amap-B001C8O6WT"] .place-info').click();
  await p.getByRole('button',{name:'排入行程',exact:true}).click();
  await p.getByRole('button',{name:'确认排入',exact:true}).click();
  await p.waitForFunction(()=>{const lib=JSON.parse(localStorage.getItem('manxing-trips-v2'));return lib.trips[lib.active_id].activities.length===1;});
  const added=await p.evaluate(()=>{const lib=JSON.parse(localStorage.getItem('manxing-trips-v2'));return lib.trips[lib.active_id].activities.map(a=>a.place);});
  assert.deepEqual(added,['amap-B001C8O6WT']);
  const switchCity=await p.evaluate(async()=>{
   const {createTrip}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
   const trip=createTrip({city:'杭州',startDate:'2026-11-21',endDate:'2026-11-21'});writeSavedTrip(localStorage,trip,null,null);return trip.id;
  });
  await p.reload(); await p.getByRole('button',{name:'地点',exact:true}).click();
  await p.locator('#search').fill('曲院风荷');await p.locator('#search-form button[type=submit]').click();
  const holdout='B023B0253E'; await p.locator('[data-place="amap-'+holdout+'"] .place-info').click();
  await p.locator('[data-open-chat]').click();
  const response=p.waitForResponse(r=>r.url().endsWith('/api/places/ask')&&r.request().postDataJSON()?.question==='这里适合看什么？',{timeout:60000});
  await p.locator('.chat-compose input').fill('这里适合看什么？');await p.locator('.chat-compose button').click();
  const body=await (await response).text();
  const answer=body.trim().split('\n').map(s=>JSON.parse(s)).find(v=>v.type==='result')?.result;
  assert.equal(answer?.place?.provider_id,holdout);
  assert.ok(answer.sources.some(s=>s.id.startsWith('article-')),'杭州特色需要地点原文');
  await p.waitForFunction(()=>!document.querySelector('.chat-compose button').disabled);
  await p.screenshot({path:dir+'/hangzhou-holdout.png'});
  assert.deepEqual(errors,[]);
  fs.writeFileSync(dir+'/map-holdout.json',JSON.stringify({mapTaps,tripUnchangedDuringBrowsing:true,explicitAdd:added,hangzhou:{place:answer.place,answer:answer.answer,sources:answer.sources,steps:answer.trace.tools},errors},null,2));
  console.log('PASS mobile physical taps, independent POIs, local trip preserved and Hangzhou research',switchCity.length);
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
