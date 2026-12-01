// Browser acceptance against a running, configured backend. All writes use an isolated browser profile.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chengduDay} from './fixtures/chengdu-meals.mjs';
import {namedLinks} from '../public/demo/markdown-links.js';

const base=process.env.DEMO_URL||'http://127.0.0.1:4176',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for the acceptance record');
await mkdir(out,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const ctx=await browser.newContext({viewport:{width:1440,height:990},serviceWorkers:'block',timezoneId:'Asia/Shanghai',locale:'zh-CN'});
const page=await ctx.newPage();
const trip=chengduDay();
trip.activities=[trip.activities[1],trip.activities[0],trip.activities[2]];
trip.meal_budget_per_person=120;
const question='同行有老人，希望能把行程安排的轻松一些，不要太急，午餐留出休息时间并安排好距离景点近的餐馆，下午想逛累了在景区里找个茶馆之类的可以坐着休息的地方，帮我更新行程';
const evidence={date:trip.days[0].date,question,source:'Live local application and configured providers'};
try {
  await ctx.addInitScript(()=>{
    const original=window.fetch.bind(window);
    window.fetch=async(...args)=>{
      const r=await original(...args);
      if(new URL(r.url).pathname==='/api/assistant')r.clone().text().then(text=>{window.lastTripAnswer=text;});
      return r;
    };
  });
  await page.goto(base);
  await page.evaluate(async trip=>{
    const {writeSavedTrip}=await import('/demo/trip-store.js');
    const {newThread,updateThread}=await import('/demo/assistant-memory.js');
    writeSavedTrip(localStorage,trip,null);
    const thread=newThread({trip},{type:'day',day:1});await updateThread(thread.id,()=>thread);
  },trip);
  await page.reload();
  const readTrip=()=>page.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),trip.id);
  const nav=name=>page.getByRole('button',{name,exact:true}).click();
  await nav('地图');
  await nav('打开旅行助手');
  await page.locator('.chat-compose [name=question]').fill(question);
  await page.locator('.chat-compose button[type=submit]').click();
  await page.waitForFunction(()=>!!window.lastTripAnswer,null,{timeout:220000});
  const result=await page.evaluate(()=>JSON.parse(window.lastTripAnswer.trim().split('\n').at(-1)).result);
  assert.ok(result?.ok,result?.answer);
  evidence.outcome=result.observability.trace.find(t=>t.stage==='turn_outcome');
  const p=result.blocks.find(b=>b.type==='proposal')?.proposal;
  assert.ok(p,result.answer);
  assert.equal(evidence.outcome.kind,'paced_day');
  assert.deepEqual((await readTrip()).activities,trip.activities);
  const reordered=p.next.activities.filter(a=>a.visit_kind!=='meal');
  assert.deepEqual(reordered.map(a=>a.id),trip.activities.map(a=>a.id));
  assert.ok(reordered.every(a=>a.duration_source==='suggested'||a.duration_source==='guide'),'all three default times need real evidence');
  assert.equal(p.next.activities.find(a=>a.meal_period==='lunch')?.duration,75);
  assert.ok(p.after.some(row=>row.breaks?.some(b=>b.meal==='rest'&&b.start>=780&&b.minutes===30)));
  const accept=page.locator('[data-assistant-accept="'+p.id+'"]');
  await accept.scrollIntoViewIfNeeded();
  await page.screenshot({path:join(out,'preview.png')});
  const request=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/assistant/accept');
  await accept.click();
  await page.getByRole('button',{name:'已保存到行程',exact:true}).last().waitFor();
  const acceptedEnvelope=(await request).postDataJSON();
  assert.deepEqual((await readTrip()).activities,p.next.activities);
  await page.locator('[data-chat-close]').click();
  await page.reload();
  await nav('今日');
  const saved=await readTrip();
  assert.deepEqual(saved.activities,p.next.activities);
  assert.equal(saved.version,trip.version+1);
  assert.equal(saved.accepted_proposals.filter(id=>id===p.id).length,1);
  const duplicate=await page.request.post(base+'/api/assistant/accept',{data:{...acceptedEnvelope,current:saved}});
  assert.equal(duplicate.status(),409);
  evidence.duplicate_status=duplicate.status();
  const cardTimes=p.after.map(r=>r.time);
  await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('.timeline .time-range')].map(n=>n.textContent.trim()))===JSON.stringify(expected),cardTimes,{timeout:45000});
  const rest=page.locator('.timeline .meal-break').filter({hasText:'景区内休息'});await rest.waitFor();
  evidence.cards=p.after.map(r=>({name:r.name,time:r.time,duration:r.duration,breaks:r.breaks}));
  evidence.rest=await rest.innerText();
  const host=p.after.find(row=>row.breaks?.some(b=>b.meal==='rest'));
  const pause=host.breaks.find(b=>b.meal==='rest');
  assert.ok(pause.start>host.start&&pause.end<host.end,'rest falls within the afternoon visit');
  // The saved plan renders before fresh map estimates. Capture the readback
  // once those arrive, and record any genuine transport gap independently.
  await page.waitForFunction(()=>document.querySelectorAll('.timeline .transport a[href]').length>=3,null,{timeout:18000}).catch(()=>{});
  evidence.liveRouteLinks=await page.locator('.timeline .transport a[href]').count();
  evidence.routeRetryButtons=await page.locator('.timeline .route-help').count();
  await page.locator('.timeline').screenshot({path:join(out,'saved.png')});
  await nav('地图');
  await page.waitForFunction(length=>document.querySelectorAll('.diagram-pin[data-activity], .map-pin[data-activity]').length===length,saved.activities.length,{timeout:60000});
  const pins=await page.locator('.diagram-pin[data-activity], .map-pin[data-activity]').evaluateAll(items=>items.sort((a,b)=>parseInt(a.getAttribute('aria-label').split(' ')[1])-parseInt(b.getAttribute('aria-label').split(' ')[1])).map(p=>p.dataset.activity));
  assert.deepEqual(pins,saved.activities.map(a=>a.id));
  await page.waitForFunction(()=>document.querySelector('.amap-layer')&&document.querySelector('.map-pin'),null,{timeout:15000}).catch(()=>{});
  await page.waitForLoadState('networkidle',{timeout:8000}).catch(()=>{});
  await page.screenshot({path:join(out,'map.png')});
  evidence.pins=pins;
  await nav('今日');await nav('撤回上次修改');
  const undone=await readTrip();assert.deepEqual(undone.activities,trip.activities);
  await page.reload();assert.deepEqual((await readTrip()).activities,trip.activities);
  evidence.versions=[trip.version,saved.version,undone.version];
  await nav('打开旅行助手');
  const picker=page.locator('[data-chat-scope]');
  await picker.selectOption('activity-lanes');
  await page.waitForFunction(()=>document.querySelector('[data-chat-scope]')?.value==='activity-lanes'&&!document.querySelector('[data-chat-scope]').disabled);
  const beforeGuide=await readTrip();
  const guideQuestion='宽窄巷子里 有什么表演可以看，要买票吗';
  const received=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:210000});
  await page.locator('.chat-compose [name=question]').fill(guideQuestion);
  await page.locator('.chat-compose button[type=submit]').click();
  const events=(await (await received).text()).trim().split('\n').map(JSON.parse);
  const guide=events.findLast(e=>e.type==='result')?.result;
  evidence.guide={question:guideQuestion,authors:guide?.routing?.authors,route:guide?.routing?.strategy,
    decision:guide?.observability?.trace.find(t=>t.stage==='turn_outcome'),suppliers:guide?.supplier_results?.map(r=>({provider:r.provider,status:r.status,error:r.error?.code})),
    resultNames:guide?.answer.match(/禧来蜀韵园|宽窄堂会川剧变脸秀|蜀韵园|梅燕芳华剧院/g)?.filter((v,i,all)=>all.indexOf(v)===i)};
  assert.equal(guide?.routing?.strategy,'expert_guide');
  const message=page.locator('.place-chat-message.assistant').last();
  await page.locator('.chat-compose button[type=submit]').waitFor();
  const body=message.locator('.assistant-prose');
  await body.waitFor();const prose=await body.innerText();
  assert.match(prose,/禧来蜀韵园|宽窄堂会/);assert.match(prose,/收费|购票|消费|付费/);
  assert.doesNotMatch(prose,/record-flyai|tool▁call/);
  assert.equal(await message.locator('.assistant-prose').count(),1);
  const expectedLinks=namedLinks(guide.answer).filter(link=>URL.canParse(link.url)).map(link=>new URL(link.url)).filter(url=>
    !url.username&&!url.password&&(url.protocol==='https:'||url.protocol==='http:'&&url.hostname==='dpurl.cn')).map(url=>url.href);
  const displayedLinks=await body.locator('a').evaluateAll(links=>links.map(a=>a.href));
  for(const url of expectedLinks)assert.ok(displayedLinks.includes(url),'a supplied venue link must stay clickable');
  if(!expectedLinks.length){
    assert.match(prose,/禧来蜀韵园/);assert.match(prose,/宽窄堂会/);
    assert.match(prose,/窄巷子\s*(?:3|三|31|三十一)\s*号/);
  }
  evidence.guide.suppliedLinks=expectedLinks.length;
  assert.deepEqual((await readTrip()).activities,beforeGuide.activities);
  await page.setViewportSize({width:390,height:844});
  await message.locator('.assistant-venue-source,.assistant-prose').first().evaluate(el=>el.scrollIntoView({block:'start'}));
  await page.screenshot({path:join(out,'guide-mobile.png')});
  Object.assign(evidence.guide,{shown:prose.match(/禧来蜀韵园|宽窄堂会川剧变脸秀/g)?.filter((v,i,all)=>all.indexOf(v)===i),links:await body.locator('a').count(),tripVersion:(await readTrip()).version});
  evidence.passed=true;
} catch(error){
  evidence.error=error.message;
  await page.screenshot({path:join(out,'failure.png')}).catch(()=>{});
  throw error;
} finally {
  await writeFile(join(out,'browser.json'),JSON.stringify(evidence,null,2)+'\n');
  await browser.close();
}
