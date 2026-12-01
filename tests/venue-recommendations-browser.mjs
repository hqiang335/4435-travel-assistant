// Run explicitly against a configured preview. Each case uses fresh, private browser storage.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4173',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for screenshots and traces');
const cases=[
  {id:'panda-hotel',city:'成都',place:'成都大熊猫繁育研究基地',turns:[['flyai','想住在熊猫基地附近方便第一天启程，推荐住宿酒店'],['flyai','酒店预算每晚500以内']]},
  {id:'panda-dining',city:'成都',place:'成都大熊猫繁育研究基地',turns:[['meituan','周围有什么好吃的餐馆']]},
  {id:'panda-alias',city:'成都',place:'成都大熊猫繁育研究基地',turns:[['meituan','想在熊猫基地附近吃柴火鸡，优先推荐凤棱柴火鸡。它离基地大约几公里？给我具体门店和地图位置。']]},
  {id:'nanjing',city:'南京',turns:[['flyai','在南京南站下车，第二天一早再坐高铁。推荐两家适合早出发的酒店。'],['meituan','如果在夫子庙吃晚饭呢？想试南京菜，推荐两家。']]}
].filter(c=>!process.env.CASES||process.env.CASES.split(',').includes(c.id));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
async function exercise(c){
  const context=await browser.newContext({viewport:c.id==='nanjing'?{width:390,height:844}:{width:1320,height:960},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
  const page=await context.newPage(),rows=[],errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.addInitScript(()=>{
    window.venueRuns=[];
    const request=window.fetch.bind(window);
    window.fetch=async(...args)=>{
      const response=await request(...args);
      if(new URL(response.url).pathname==='/api/assistant'){
        const record={};window.venueRuns.push(record);
        response.clone().text().then(body=>{record.events=body.trim().split('\n').map(line=>JSON.parse(line));});
      }
      return response;
    };
  });
  try{
    await page.goto(base);
    await page.getByRole('button',{name:'开始一份旅行'}).click();
    const form=page.locator('#new-trip-form');
    await form.locator('[name=city]').fill(c.city);
    await form.locator('[name=startDate]').fill('2026-12-04');
    await form.locator('[name=endDate]').fill('2026-12-05');
    await page.getByRole('button',{name:'创建行程'}).click();
    if(c.place){
      if(!await page.locator('#search').isVisible())await page.getByRole('button',{name:/添加第一站|添加地点/}).first().click();
      await page.locator('#search').fill(c.place);
      await page.locator('#search-form button[type=submit]').click();
      await page.getByRole('button',{name:c.place+'详情',exact:true}).first().click();
      await page.locator('[data-open-chat]').first().click();
    }else{
      await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      await page.locator('[data-chat-scope]').selectOption('trip');
    }
    for(const [i,[provider,question]] of c.turns.entries()){
      const message=page.locator('.place-chat-message.assistant').last();
      await page.locator('.chat-compose [name=question]').fill(question);
      await page.locator('.chat-compose button[type=submit]').click();
      await page.waitForFunction(i=>window.venueRuns[i]?.events,i,{timeout:185000});
      const events=await page.evaluate(i=>window.venueRuns[i].events,i);
      const result=events.findLast(e=>e.type==='result')?.result;
      assert.ok(result?.ok,JSON.stringify(events.at(-1)).slice(0,400));
      await page.locator('.chat-compose button[type=submit]').waitFor({timeout:20000});
      const source=result.blocks.find(b=>b.type==='venue_source');
      const cards=result.blocks.find(b=>b.type==='places')?.places||[];
      const cardIds=await message.locator('[data-card-poi]').evaluateAll(nodes=>nodes.map(n=>n.dataset.cardPoi));
      const row={question,provider,status:source?.status||'ok',answer:result.answer,scope:result.task.scope,area_only:result.task.area_only,budget:result.task.budget,usage:result.observability.usage,route:result.observability.route,
        suppliers:result.supplier_results?.map(r=>({provider:r.provider,status:r.status,tool:r.tool,code:r.error?.code})),names:source?.venues,cardIds,
        places:cards.map(p=>({supplier:p.supplier_name,amap:p.name,id:p.provider_id,address:p.address,alias:p.venue_alias})),mapCalls:result.observability.trace.filter(e=>e.provider==='amap').map(e=>({path:e.path,terms:e.params.keywords,id:e.params.id,address:e.params.address})),
        aliasChecks:result.observability.trace.filter(e=>e.stage==='venue_alias_decision'),models:result.observability.trace.filter(e=>e.role).map(({role,status,code})=>({role,status,code})),links:await message.locator('.assistant-prose a').evaluateAll(links=>links.map(l=>({label:l.textContent,href:l.href})))};
      rows.push(row);
      await message.locator('.assistant-venue-source,.assistant-prose').first().evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:join(out,c.id+'-'+(i+1)+'-answer.png'),animations:'disabled'});
      assert.equal(source?.provider,provider);assert.ok(result.supplier_results.every(s=>s.provider===provider));
      assert.ok(!row.mapCalls.some(m=>m.path.endsWith('/around')));assert.equal(row.usage.web_calls,0);
      assert.deepEqual(cardIds,cards.map(p=>p.provider_id));
      assert.equal(await message.locator('.assistant-supplier').count(),0);
      if(source.status!=='unavailable'){
        assert.equal(result.answer,events.find(e=>e.type==='answer').answer);
        assert.ok(row.models.some(m=>m.role==='supplier_venues'&&m.status==='ok'),'The live shop extraction model must accept the request');
        assert.equal(await message.locator('.assistant-venue-source span').textContent(),provider==='flyai'?'飞猪推荐':'美团推荐');
        if(c.id==='panda-alias'&&source.venues.some(name=>name.includes('凤棱柴火鸡'))){
          assert.ok(cards.some(p=>p.provider_id==='B0K67CAE7R'&&p.supplier_name.includes('凤棱柴火鸡')),'The recommended restaurant must have its map card');
        }
      }
      if(cards.length){
        const alias=cards.find(p=>p.venue_alias);
        if(alias){
          const card=message.locator('[data-card-poi="'+alias.provider_id+'"]');
          await card.evaluate(el=>{const fold=el.closest('details');if(fold)fold.open=true;});
          assert.ok((await card.innerText()).includes(alias.name));
          await card.screenshot({path:join(out,c.id+'-'+(i+1)+'-alias.png'),animations:'disabled'});
        }
        await message.locator('[data-venue-map]').click();
        let pins=page.locator('.nearby-marker[data-recommended-poi]');
        await pins.first().waitFor({state:'attached',timeout:22000});
        row.pinIds=await pins.evaluateAll(nodes=>nodes.map(n=>n.dataset.recommendedPoi));
        assert.deepEqual([...row.pinIds].sort(),[...cardIds].sort());
        await page.waitForLoadState('networkidle',{timeout:4000}).catch(()=>{});
        await page.screenshot({path:join(out,c.id+'-'+(i+1)+'-map.png'),animations:'disabled'});
        await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
        if(i===c.turns.length-1){
          const button=message.locator('[data-assistant-shelf]').first();
          const kind=await button.getAttribute('data-kind');await button.click();
          await page.waitForFunction(()=>[...document.querySelectorAll('[data-assistant-shelf]')].some(b=>b.textContent.includes('已存入')));
          await page.reload();
          row.savedAfterReload=await page.evaluate(({id,kind})=>{
            const lib=JSON.parse(localStorage.getItem('manxing-trips-v2'));
            const trip=lib.trips[lib.active_id];
            return trip?.days[0].candidates?.[kind]?.includes('amap-'+id);
          },{id:cardIds[0],kind});
          assert.equal(row.savedAfterReload,true);
        }
      }
      console.log(c.id,i+1,source.status||'ok','cards',cards.length,'map',row.mapCalls.length);
    }
  }catch(e){
    rows.push({error:e.message,mapStatus:await page.locator('#map-status').allTextContents(),visible:(await page.locator('body').innerText()).slice(-500)});
    await page.screenshot({path:join(out,c.id+'-error.png')}).catch(()=>{});
    console.error(c.id,e.message.slice(0,350));process.exitCode=1;
  }
  finally{await writeFile(join(out,c.id+'.json'),JSON.stringify({rows,errors},null,2));await context.close();}
}
try{for(const c of cases)await exercise(c);}finally{await browser.close();}
