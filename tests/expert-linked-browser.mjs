// Explicit live acceptance using real model/FlyAI/Fetch and isolated storage.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
if(!process.argv.includes('--live')){console.log('Pass --live to run real browser acceptance.');process.exit(0);}
const base=process.env.DEMO_URL||'http://127.0.0.1:48625',out=resolve(process.env.EVIDENCE_DIR||'docs/verification/expert-linked-2026-12-02/browser');
await mkdir(out,{recursive:true});
const {chromium}=await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH||'node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const report={mode:'real_browser_model_suppliers_and_fetch',mocking:false,physical_device:false,base,cases:[]};
const save=()=>writeFile(resolve(out,'results.json'),JSON.stringify(report,null,2));
const cases=[{id:'panda',city:'成都',question:'熊猫基地门票多少钱，可以逛多久，有什么推荐路线或必看必玩项目？',followup:'如果只留两个小时，我应该保留你刚才说的哪些看点？先不改行程。'},
  {id:'happy',city:'成都',question:'成都欢乐谷票价多少，开放时间是几点到几点？'},
  {id:'holdout',city:'广州',question:'广州长隆野生动物世界门票多少钱，有哪些必看项目，逛多久合适？'},
  {id:'chimelong-calendar',city:'广州',date:'2026-12-05',question:'长隆野生动物园该怎么逛比较好，12月5日门票价格是多少？',followup:'那两张成人票合计多少，按刚才的日期，先别改行程。'}];
try{
  for(const c of cases.filter(c=>!process.env.CASES||process.env.CASES.split(',').includes(c.id))){
    const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'}),page=await context.newPage();
    const row={...c,errors:[],turns:[],screenshots:[]};report.cases.push(row);await save();
    page.on('pageerror',e=>row.errors.push(e.message));
    try{
      await page.addInitScript(()=>{
        const send=window.fetch;
        window.__assistantAudit=[];
        window.fetch=async function(resource,init){
          const response=await send.call(this,resource,init);
          const url=new URL(typeof resource==='string'?resource:resource.url,location.href);
          if(url.pathname==='/api/assistant'&&init?.method?.toUpperCase()==='POST'){
            const audit={body:null,error:null};window.__assistantAudit.push(audit);
            response.clone().text().then(text=>{audit.body=text;},error=>{audit.error=error.message;});
          }
          return response;
        };
      });
      await page.goto(base,{waitUntil:'domcontentloaded'});
      await page.evaluate(async ({city,date})=>{
        const {createTrip}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js'),{newThread,updateThread}=await import('/demo/assistant-memory.js');
        const trip=createTrip({city,startDate:date,endDate:date,party:2});writeSavedTrip(localStorage,trip,null);
        const thread=newThread({trip,day:1},{type:'day',day:1});await updateThread(thread.id,()=>thread);
      },{city:c.city,date:c.date||'2026-12-03'});
      await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      for(const [index,question] of [c.question,c.followup].filter(Boolean).entries()){
        console.log(JSON.stringify({stage:'asking',id:c.id,turn:index}));
        const received=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:230000});
        await page.locator('.chat-compose [name=question]').fill(question);const started=Date.now();await page.locator('.chat-compose button[type=submit]').click();
        const response=await received;
        // Read a clone inside the real page. Chrome may evict a long NDJSON
        // response before CDP Network.getResponseBody; that is not an app error.
        await page.waitForFunction(()=>window.__assistantAudit?.at(-1)?.body||window.__assistantAudit?.at(-1)?.error,{},{timeout:230000});
        const captured=await page.evaluate(()=>window.__assistantAudit.at(-1));assert.ok(captured.body,captured.error);
        const events=captured.body.trim().split('\n').map(JSON.parse),result=events.findLast(e=>e.type==='result')?.result;
        row.turns.push({question,elapsed_ms:Date.now()-started,status:response.status(),result});await save();
        assert.ok(result?.ok,JSON.stringify(events.at(-1)).slice(0,250));
        await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:20000});
        if(index){
          const prior=response.request().postDataJSON().memory.history.filter(m=>m.role==='assistant').at(-1)?.content;
          row.full_prior_answer_transmitted=prior===row.turns[0].result.answer;assert.ok(row.full_prior_answer_transmitted);
          if(c.id==='chimelong-calendar')assert.ok(result.answer.includes(String(row.adult_price*2)),'followup must use the actually observed adult fare and date');
        }else{
          assert.equal(result.answer_review?.complete,true,'main flow must read the integrated answer');
          assert.doesNotMatch(result.answer,/供应商(?:资料|建议|行程线索)/);
          if(c.id==='panda'){assert.match(result.answer,/55/);assert.match(result.answer,/27/);assert.match(result.answer,/产房|别墅|熊猫塔|天鹅湖|博物馆|探秘馆|熊猫场馆/);}
          if(c.id==='happy'){assert.match(result.answer,/成人/);assert.match(result.answer,/\d\d[:：]\d\d/);}
          if(c.id==='chimelong-calendar'){
            const statuses=result.live_lookups||[result.live_status];
            const adult=statuses.filter(Boolean).flatMap(s=>s.price_observations||[]).find(r=>r.selected_date===c.date&&/成人票/.test(r.product||''));
            assert.ok(adult,'expert links must yield the requested date and adult product');row.adult_price=adult.prices[0].amount;
            assert.ok(result.answer.includes(String(row.adult_price)));assert.ok(!result.blocks?.some(b=>b.type==='proposal'));
          }
        }
        for(const width of [1440,390]){
          await page.setViewportSize({width,height:width===390?844:1000});
          // The real drawer updates its visualViewport height on resize.
          // Measure after layout, as screenshots do, rather than between the
          // resize notification and the browser's next rendered frame.
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
          await page.locator('.chat-scroll').evaluate(n=>{const messages=n.querySelectorAll('.place-chat-message.assistant');const last=messages[messages.length-1];if(last)n.scrollTop+=last.getBoundingClientRect().top-n.getBoundingClientRect().top;});
          const metrics=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth,chat:document.querySelector('.chat-scroll').scrollWidth,client:document.querySelector('.chat-scroll').clientWidth,compose:document.querySelector('.chat-compose').getBoundingClientRect().bottom,height:innerHeight}));
          assert.ok(metrics.document<=metrics.viewport+1);assert.ok(metrics.chat<=metrics.client+1);assert.ok(metrics.compose<=metrics.height+1);
          const file=c.id+'-'+index+'-'+width+'.png';await page.screenshot({path:resolve(out,file)});row.screenshots.push({file,metrics});
        }
        await save();console.log(JSON.stringify({stage:'answered',id:c.id,turn:index,ms:row.turns.at(-1).elapsed_ms,searches:result.observability.trace.filter(t=>t.phase==='web_evidence'&&t.operation==='search').length,tools:result.observability.trace.filter(t=>t.stage==='conversation_tool').map(t=>t.tool)}));
      }
      await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      await page.locator('.place-chat-message.assistant').last().waitFor({timeout:15000});assert.equal(await page.locator('.place-chat-message.assistant').count(),row.turns.length);row.reload_preserved=true;row.status='passed';await save();
    }catch(error){row.status='failed';row.failure=error.stack;await page.screenshot({path:resolve(out,c.id+'-failure.png')}).catch(()=>{});await save();}finally{await context.close();}
  }
  report.status=report.cases.every(c=>c.status==='passed')?'passed':'failed';if(report.status==='failed')throw Error('Some live browser cases failed; see results.json');
}catch(error){report.status='failed';report.failure=error.stack;throw error;}finally{await save();await browser.close();}
