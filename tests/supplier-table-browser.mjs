import fs from 'node:fs';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH,'index.mjs')).href:'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4198/demo/';
const dir='docs/verification/supplier-integration/table-rendering';

(async()=>{
  fs.mkdirSync(dir,{recursive:true});
  const comparison=JSON.parse(fs.readFileSync('docs/verification/supplier-integration/local-initial-comparison/comparison.json','utf8'));
  const rows=comparison.rows.filter(row=>row.case==='damiao_dishes'&&['R2','R3'].includes(row.group));
  assert.equal(rows.length,2);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  const result={mode:'local_browser_real_answer_replay',live_model:false,live_supplier:false,checks:[],errors:[]};
  try{
    const page=await browser.newPage({viewport:{width:375,height:812},locale:'zh-CN'});page.setDefaultTimeout(10000);
    page.on('pageerror',error=>result.errors.push(error.message));
    const {createTrip}=await import('../public/demo/trip.js');
    const trip=createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21'});
    await page.addInitScript(trip=>localStorage.setItem('manxing-trips-v2',JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})),trip);
    // This is a renderer regression, so use frozen real answers and avoid APIs.
    await page.route('**/api/**',route=>route.fulfill({status:200,contentType:'application/json',body:'{"ok":false,"message":"renderer replay"}'}));
    await page.goto(base,{waitUntil:'domcontentloaded'});console.log('local app loaded');
    await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
    await page.locator('.chat-scroll').waitFor();console.log('assistant opened');
    for(const width of [375,1280]){
      await page.setViewportSize({width,height:width===375?812:900});
      for(const row of rows){
        await page.evaluate(async message=>{
          const {renderBlocks}=await import('./assistant-blocks.js');
          const content=document.querySelector('.chat-scroll');
          content.innerHTML='<article class="place-chat-message assistant">'+renderBlocks(message)+'</article>';
          document.querySelector('.assistant-table-scroll').scrollIntoView({block:'center'});
        },{content:row.output.answer,sources:row.output.sources||[],blocks:[]});
        const table=page.locator('.assistant-table-scroll');
        assert.equal(await table.count(),1);
        const metrics=await table.evaluate(element=>({client:element.clientWidth,scroll:element.scrollWidth,page:document.documentElement.scrollWidth,viewport:innerWidth,columns:element.querySelectorAll('th').length,rows:element.querySelectorAll('tbody tr').length}));
        assert.equal(metrics.columns,3);assert.ok(metrics.rows>=3);assert.ok(metrics.page<=metrics.viewport+1);
        assert.ok(metrics.scroll>metrics.client);
        await table.focus();await page.keyboard.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('.assistant-table-scroll').scrollLeft>0,null,{timeout:5000});
        await page.waitForTimeout(200);
        await table.evaluate(element=>{element.scrollTo({left:0,behavior:'instant'});element.blur();});
        await page.screenshot({path:dir+'/'+width+'-'+row.group+'.png'});
        result.checks.push({width,group:row.group,...metrics,keyboard_scroll:true});console.log(JSON.stringify(result.checks.at(-1)));
      }
    }
    assert.deepEqual(result.errors,[]);
    fs.writeFileSync(dir+'/results.json',JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
