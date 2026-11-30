// Explicit live acceptance. Use an isolated browser profile and a configured local preview.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4175',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for screenshots and the observed tool counts');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const cases=[
  {id:'kuanzhai',question:'宽窄巷子的详细游玩攻略和注意事项'},
  {id:'mixed',question:'宽窄巷子怎么逛比较有意思？另外想在附近吃一顿有特色的川菜，请推荐具体餐馆。再帮我查明天街区有没有临时封闭的官方公告。'}
].filter(c=>!process.env.CASES||process.env.CASES.split(',').includes(c.id));
try{
  for(const c of cases){
    const context=await browser.newContext({viewport:{width:1340,height:980},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
    const page=await context.newPage();
    try{
      await page.goto(base);
      await page.evaluate(async()=>{
        const {createTrip,initial}=await import('/demo/trip.js');
        const {writeSavedTrip}=await import('/demo/trip-store.js');
        const {newThread,updateThread,preferenceSettings}=await import('/demo/assistant-memory.js');
        const trip=createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-03'});
        const place={...initial().place_refs.kuan,name:'宽窄巷子景区'};
        trip.place_refs[place.id]=place;
        trip.activities.push({id:'visit',place:place.id,day:1,duration:120,duration_source:'manual'});
        writeSavedTrip(localStorage,trip,null);
        await preferenceSettings(trip,'trip',{text:'本次用餐人均预算150元以内'});
        await preferenceSettings(trip,'trip',{text:'喜欢游乐园、主题乐园、博物馆、文化古迹'});
        await preferenceSettings(trip,'global',{text:'旅行时喜欢坐地铁和打车，只有距离很近才会步行或骑车'});
        const thread=newThread({trip},{type:'place',place_id:place.providerId,name:place.name});
        await updateThread(thread.id,()=>thread);
      });
      await page.reload();
      await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      const savedBefore=await page.evaluate(()=>localStorage.getItem('manxing-trips-v2'));
      const received=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:210000});
      await page.locator('.chat-compose [name=question]').fill(c.question);
      await page.locator('.chat-compose button[type=submit]').click();
      const response=await received;
      const observed=(await response.text()).trim().split('\n').map(JSON.parse);
      const result=observed.findLast(event=>event.type==='result')?.result;
      assert.ok(result?.ok,JSON.stringify(observed.at(-1)).slice(0,500));
      const msg=page.locator('.place-chat-message.assistant').last();
      await msg.locator('.assistant-prose').waitFor();
      await page.waitForFunction(()=>!!document.querySelector('.chat-compose button[type=submit]'),{},{timeout:15000});
      const prose=await msg.locator('.assistant-prose').innerText();
      const evidence={question:c.question,task:result.task.visitor,scope:response.request().postDataJSON().scope,
        preferences:response.request().postDataJSON().memory.items.map(i=>({scope:i.scope.type,text:i.text||i.value})),routing:result.routing,
        writer:result.writer_trace,suppliers:result.supplier_results,usage:result.observability.usage,elapsed_ms:result.observability.elapsed_ms,
        tools:result.observability.trace.filter(t=>t.tool||t.role).map(t=>({name:t.tool||t.role,status:t.status,...(t.code?{code:t.code}:{})})),
        webQueries:result.observability.trace.filter(t=>t.stage==='visitor_search').map(t=>t.query),
        byline:await msg.locator('.assistant-venue-source').allTextContents(),prose,visibleLinks:await msg.locator('.assistant-prose a').allTextContents(),
        sections:result.observability.trace.find(t=>t.stage==='guide_handoff')?.selected,
        tripMatches:await page.evaluate(()=>localStorage.getItem('manxing-trips-v2'))===savedBefore};
      await writeFile(join(out,c.id+'.json'),JSON.stringify(evidence,null,2));
      await msg.locator('.assistant-venue-source,.assistant-prose').first().evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:join(out,c.id+'-desktop.png')});
      await page.setViewportSize({width:390,height:844});
      await msg.locator('.assistant-venue-source,.assistant-prose').first().evaluate(el=>el.scrollIntoView({block:'start'}));
      await page.screenshot({path:join(out,c.id+'-mobile.png')});
      assert.ok(evidence.tripMatches);
      assert.equal(evidence.usage.provider_calls,0);
      assert.equal(evidence.routing.strategy,'expert_guide');
      assert.ok(evidence.byline.length&&prose.length>100);
      if(c.id==='kuanzhai'){
        assert.deepEqual(evidence.routing.authors,['flyai']);assert.equal(evidence.usage.web_calls,0);
        assert.match(evidence.byline.join(''),/120 分钟/);assert.match(prose,/地铁/);assert.match(prose,/150/);
        assert.ok(evidence.visibleLinks.length);
      }
      if(c.id==='mixed'){
        assert.deepEqual(new Set(evidence.routing.authors),new Set(['flyai','meituan']));assert.equal(evidence.webQueries.length,1);
        if(evidence.routing.verification_status==='unconfirmed'){
          assert.match(prose,/待核实/);assert.doesNotMatch(prose,/正常(?:对外)?开放|照常营业|未查询到.{0,24}封闭通知/);
        }
      }
      console.log(c.id,evidence.routing,evidence.usage);
      if(c.id==='kuanzhai'){
        const question='只根据你刚才那份攻略和我已经留的时间，哪些最值得保留、哪些可以舍掉？保持行程原样。';
        const next=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:185000});
        await page.locator('.chat-compose [name=question]').fill(question);
        await page.locator('.chat-compose button[type=submit]').click();
        const stream=(await (await next).text()).trim().split('\n').map(JSON.parse);
        const follow=stream.findLast(e=>e.type==='result')?.result;
        assert.ok(follow?.ok,JSON.stringify(stream.at(-1)).slice(0,500));
        const stats={question,routing:follow.routing,usage:follow.observability.usage,elapsed_ms:follow.observability.elapsed_ms,
          roles:follow.observability.trace.filter(e=>e.role).map(e=>e.role),answer:follow.answer,
          tripMatches:await page.evaluate(()=>localStorage.getItem('manxing-trips-v2'))===savedBefore};
        await writeFile(join(out,'followup.json'),JSON.stringify(stats,null,2));
        assert.ok(stats.tripMatches);assert.equal(stats.routing?.strategy,'saved_guide');
        assert.equal(stats.usage.provider_calls+stats.usage.web_calls+stats.usage.supplier_calls,0);
        assert.doesNotMatch(stats.answer,/唯一锁定项|已经锁定|已上锁/);
      }
    }finally{await context.close();}
  }
}finally{await browser.close();}
