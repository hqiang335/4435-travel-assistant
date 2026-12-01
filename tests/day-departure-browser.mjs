import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {conversationTrip} from './fixtures/conversation-trip.mjs';

const base=process.env.DEMO_URL||'http://127.0.0.1:4176',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for browser evidence');
await mkdir(out,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const context=await browser.newContext({viewport:{width:1440,height:960},serviceWorkers:'block',timezoneId:'Asia/Shanghai',locale:'zh-CN'});
  await context.addInitScript(()=>{
    const fetchOriginal=window.fetch.bind(window);
    window.departureReplies=[];
    window.fetch=async(...args)=>{
      const response=await fetchOriginal(...args);
      if(new URL(response.url).pathname==='/api/assistant'){
        response.clone().text().then(body=>window.departureReplies.push({status:response.status,body}));
      }
      return response;
    };
  });
  const page=await context.newPage();
  const trip=conversationTrip();
  trip.days=trip.days.slice(0,1);
  trip.activities=trip.activities.slice(0,2).reverse();
  for(const id of Object.keys(trip.place_refs))if(!trip.activities.some(a=>a.place===id))delete trip.place_refs[id];
  await page.goto(base);
  await page.evaluate(async trip=>{
    const {writeSavedTrip}=await import('/demo/trip-store.js');
    const {newThread,updateThread}=await import('/demo/assistant-memory.js');
    writeSavedTrip(localStorage,trip,null);
    const thread=newThread({trip},{type:'day',day:1});
    thread.messages.push({id:crypto.randomUUID(),role:'assistant',content:'可以考虑早上 8:30 出发，先逛宽窄巷子，再去人民公园。',blocks:[]});
    await updateThread(thread.id,()=>thread);
  },trip);
  await page.reload();
  const read=()=>page.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),trip.id);
  const button=name=>page.getByRole('button',{name,exact:true});
  const response=path=>page.waitForResponse(r=>new URL(r.url()).pathname===path,{timeout:180000});
  async function send(message){
    await page.locator('.chat-compose [name=question]').fill(message);
    const count=await page.evaluate(()=>window.departureReplies.length);
    await page.locator('.chat-compose button[type=submit]').click();
    await page.waitForFunction(n=>window.departureReplies.length>n,count,{timeout:180000});
    const res=await page.evaluate(n=>window.departureReplies[n],count);
    assert.equal(res.status,200);
    return JSON.parse(res.body.trim().split('\n').at(-1)).result;
  }
  async function verifyTimes(selector,expected){
    await page.waitForFunction(({selector,expected})=>{
      const times=Array.from(document.querySelectorAll(selector),el=>el.textContent.trim());
      return JSON.stringify(times)===JSON.stringify(expected);
    },{selector,expected},{timeout:45000});
    return page.locator(selector).allTextContents();
  }
  await button('地图').click();
  await button('打开旅行助手').click();
  const request='按照你之前的建议把早上出发提前到 8:30那样改';
  const result=await send(request),p=result?.blocks?.find(b=>b.type==='proposal')?.proposal;
  assert.ok(p,result?.answer);
  assert.deepEqual((await read()).days,trip.days);
  assert.equal(p.next.days[0].start,510);assert.deepEqual(p.next.activities,trip.activities);
  assert.equal(p.after[0].start,510);assert.ok(p.after[1].leg.minutes>0);
  assert.equal(p.after[1].start,p.after[0].end+p.after[1].leg.minutes);
  const previewButton=page.locator('[data-assistant-accept="'+p.id+'"]');
  await previewButton.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(out,'preview.png')});
  const accept=response('/api/assistant/accept');
  accept.catch(()=>{}); // If the consent turn fails, report that assertion before closing Chrome.
  const confirmation=process.env.DEPARTURE_CONFIRMATION||'接受并保存';
  const consent=await send(confirmation);
  assert.equal(consent.accept_preview,p.id,consent.answer);
  const accepted=await accept;
  assert.equal(accepted.status(),200);
  await button('已保存到行程').last().waitFor();
  const saved=await read(),times=p.after.map(r=>r.time);
  assert.equal(saved.days[0].start,510);assert.equal(saved.version,trip.version+1);
  assert.deepEqual(saved.accepted_proposals.filter(id=>id===p.id),[p.id]);
  const duplicate=await page.request.post(base+'/api/assistant/accept',{data:{...accepted.request().postDataJSON(),current:saved}});
  assert.equal(duplicate.status(),409);
  await page.locator('[data-chat-close]').click();
  await page.reload();assert.deepEqual((await read()).days,saved.days);
  await button('今日').click();
  const list=await verifyTimes('.timeline .time-range',times);
  await button('地图').click();
  const map=await verifyTimes('.map-sheet .time-range',times);
  await page.waitForFunction(count=>document.querySelector('.amap-layer')&&document.querySelectorAll('.map-pin[data-activity]').length===count,
    trip.activities.length,{timeout:45000});
  const pins=await page.locator('.map-pin[data-activity]').evaluateAll(items=>items.map(el=>el.dataset.activity));
  assert.deepEqual([...pins].sort(),trip.activities.map(a=>a.id).sort());
  await page.waitForLoadState('networkidle',{timeout:8000}).catch(()=>{});
  await page.screenshot({path:join(out,'map.png')});
  await button('今日').click();
  await verifyTimes('.timeline .time-range',times);
  await page.locator('.timeline').screenshot({path:join(out,'saved.png')});
  await button('撤回上次修改').click();
  await page.waitForFunction(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id).days[0].start===540,trip.id);
  await page.reload();await button('今日').click();
  const undone=await read();assert.deepEqual(undone.days,trip.days);assert.deepEqual(undone.activities,trip.activities);
  await page.waitForFunction(()=>document.querySelector('.timeline .time-range')?.textContent.trim().startsWith('09:00'),null,{timeout:15000});
  const evidence={request,consent:confirmation,initial:trip.days[0].start,preview:p.next.days[0].start,
    confirmed:saved.days[0].start,undone:undone.days[0].start,versions:[trip.version,saved.version,undone.version],
    before:p.before.map(({name,time})=>({name,time})),after:p.after.map(({name,time})=>({name,time})),list,map,pins,duplicateStatus:duplicate.status()};
  await writeFile(join(out,'result.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log(JSON.stringify(evidence));
}finally{await browser.close();}
