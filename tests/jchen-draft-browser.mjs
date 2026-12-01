import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:48622',out=process.env.EVIDENCE_DIR||'evidence/assistant-recovery/jchen/draft-browser';
const file=process.env.DRAFT_EVIDENCE||'evidence/assistant-recovery/jchen/draft-flow-final/candidate-draft.json';
const replay=JSON.parse(await readFile(file,'utf8')),sample=replay.turns.find(t=>t.index===2);
assert.ok(sample.result.discussion_draft);
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}),page=await browser.newPage({viewport:{width:1440,height:1100},locale:'zh-CN',serviceWorkers:'block'}),checks=[];
try{
  await page.goto(base);
  const id=await page.evaluate(async sample=>{
    const trip=(await import('/demo/trip.js')).createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-01',title:'草案验收'});
    (await import('/demo/trip-store.js')).writeSavedTrip(localStorage,trip,null);
    const m=await import('/demo/assistant-memory.js'),thread=m.newThread({trip,day:1},{type:'day',day:1});
    thread.messages=[{id:crypto.randomUUID(),role:'user',content:sample.question,scope:thread.scope},
      {id:crypto.randomUUID(),role:'assistant',content:sample.result.answer,blocks:sample.result.blocks,sources:sample.result.sources,scope:thread.scope}];
    await m.updateThread(thread.id,()=>thread);return trip.id;
  },sample);
  await page.reload();await page.getByRole('button',{name:'打开旅行助手'}).click();
  await page.getByText('供讨论，尚未排入行程',{exact:true}).waitFor();
  assert.equal(await page.getByText('供讨论，尚未排入行程',{exact:true}).count(),1);checks.push('真实模型草案在聊天中独立标记为供讨论');
  assert.ok(await page.locator('[data-assistant-place]').count()||await page.locator('.assistant-place-card').count()||await page.getByText('看地图',{exact:false}).count());checks.push('草案正文和已定位地点卡片一起显示');
  assert.equal(await page.locator('[data-accept-proposal]').count(),0);checks.push('讨论草案不显示正式预览的接受保存按钮');
  const trip=await page.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),id);
  assert.equal(trip.activities.length,0);assert.equal(trip.version,1);checks.push('显示和刷新草案后正式行程仍为空且版本不变');
  await page.screenshot({path:join(out,'draft-desktop.png')});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:join(out,'draft-mobile.png')});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));checks.push('手机草案聊天无页面横向溢出');
  await writeFile(join(out,'draft-browser.json'),JSON.stringify({mode:'real Chrome; replay of live model + fixed evidence; no assistant API call',source:file,checks},null,2));
  console.log(checks.join('\n'));
}finally{await browser.close();}
