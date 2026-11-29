import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base=process.env.DEMO_URL || 'http://127.0.0.1:4173', out=process.env.EVIDENCE_DIR;
const date=process.env.VISIT_DATE || '2026-12-01';
const browser=await chromium.launch({channel:'chrome',headless:true});
const evidence={date,cities:{},turns:[]},errors=[];
if(out)await mkdir(out,{recursive:true});
let current;
const shot=async(page,file,selector)=>{if(out)await (selector?page.locator(selector):page).screenshot({path:join(out,file+'.png'),animations:'disabled'});};
async function itinerary(city,stops) {
  const context=await browser.newContext({viewport:{width:1280,height:950},locale:'zh-CN',serviceWorkers:'block'});
  const page=await context.newPage();current=page;page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.evaluate(async({city,stops,date})=>{
    const {createTrip,placeReference}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
    const trip=createTrip({city,startDate:date,endDate:date});
    for(const [index,[provider_id,name,attrs]] of stops.entries()){
      const ref=placeReference({provider_id,name,city});trip.place_refs[ref.id]=ref;
      trip.activities.push({id:'stop'+index,day:1,place:ref.id,duration:60,...attrs});
    }
    writeSavedTrip(localStorage,trip,null);
  },{city,stops,date});await page.reload();
  await ready(page);return {context,page};
}
async function ready(p) {
  await p.getByRole('button',{name:'今日',exact:true}).first().click();
  await p.waitForFunction(()=>{const el=document.querySelector('#route-message');return el?.textContent&&!el.textContent.includes('正在')&&!el.textContent.includes('等待');},null,{timeout:65000});
}
async function snapshot(p) {
  return p.evaluate(async()=>{
    const {readSavedTrip}=await import('/demo/trip-store.js'),{schedule}=await import('/demo/core.js'),{cachedRoute}=await import('/demo/route-cache.js');
    const lib=JSON.parse(localStorage.getItem('manxing-trips-v2')),trip=readSavedTrip(localStorage,lib.active_id);
    return {version:trip.version,activities:trip.activities,rows:schedule(trip,1).map(a=>({id:a.id,name:trip.place_refs[a.place].name,start:a.start,end:a.end,
      ...(a.leg?{mode:a.leg.resolved_mode,minutes:a.leg.minutes,pieces:a.leg.polylines?.length||0,query:a.leg.query,compared:cachedRoute(a.leg.query)?.compared_modes}: {})}))};
  });
}
async function turn(p,send) {
  const count=await p.locator('.place-chat-message.assistant').count();
  const response=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:120000});
  await send();assert.equal((await response).status(),200);
  await p.locator('.chat-compose button[type=submit]').waitFor({timeout:120000});
  assert.ok(await p.locator('.place-chat-message.assistant').count()>count,await p.locator('.place-chat-status').innerText());
  const {task,content:answer,blocks,observability}=await p.evaluate(async()=>{
    const {threadsFor}=await import('/demo/assistant-memory.js');
    const id=JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id;
    const thread=(await threadsFor(id))[0], m=thread.messages.filter(x=>x.role==='assistant').at(-1);
    return {task:m.task,content:m.content,blocks:m.blocks,observability:{usage:m.observability?.usage}};
  });
  const proposal=blocks.find(b=>b.type==='proposal')?.proposal;
  evidence.turns.push({operation:task.operation,intent:task.intent,mode:task.mode,answer,
    comparison:proposal?.comparison,legs:proposal?.after.map(r=>r.leg).filter(Boolean),usage:observability?.usage});
  console.log(JSON.stringify(evidence.turns.at(-1)));
  await p.locator('.chat-compose button[type=submit]').waitFor();
  return proposal;
}
const ask=(p,q)=>turn(p,async()=>{await p.getByRole('textbox',{name:'追问'}).fill(q);await p.locator('.chat-compose button[type=submit]').click();});
async function accept(p,proposal) {
  const button=p.locator('[data-assistant-accept="'+proposal.id+'"]');
  await button.click();await p.waitForFunction(id=>document.querySelector('[data-assistant-accept="'+id+'"]')?.textContent.includes('已保存'),proposal.id);
}
try {
  const {context,page}=await itinerary('成都',[['B001C7YCM4','宽窄巷子景区'],['B0H60MHRD8','海底捞火锅(湾悦城店)',{visit_kind:'meal',duration:0}],['B001C7WE5S','成都大熊猫繁育研究基地']]);
  evidence.cities['成都']=await snapshot(page);
  const initial=evidence.cities['成都'];assert.ok(initial.rows.slice(1).every(r=>['transit','driving'].includes(r.mode)&&r.minutes>0));
  const first=await turn(page,()=>page.getByRole('button',{name:'一键优化当天顺序'}).click());
  assert.equal(evidence.turns.at(-1).operation,'reorder');
  if(first)await accept(page,first);
  else assert.match(evidence.turns.at(-1).answer,/^保留当前顺序。/,'重排应返回可接受的提案或有逐段依据的保留建议');
  const ordered=await snapshot(page);
  const proposal=await ask(page,'这几个地方最快的通勤方式，帮我安排下');
  assert.equal(evidence.turns.at(-1).operation,'transport');
  assert.ok(proposal,'安排各段交通应有可接受的预览');
  assert.deepEqual(proposal.next.activities.map(a=>a.id),ordered.activities.map(a=>a.id));
  await shot(page,'chengdu-transport-preview','.travel-chat');
  await accept(page,proposal);
  const readOnlyVersion=(await snapshot(page)).version;
  const readOnly=await ask(page,'按现在的站序，想坐公共交通，每段可以搭哪些线？只告诉我，不用改行程。');
  assert.equal(evidence.turns.at(-1).operation,'transport_advice');
  assert.equal(readOnly,undefined);assert.match(evidence.turns.at(-1).answer,/号线|路|公交/);
  assert.equal((await snapshot(page)).version,readOnlyVersion);
  await page.locator('[data-chat-close]').click();await ready(page);
  const updated=await snapshot(page);evidence.accepted=updated;
  assert.deepEqual(updated.rows.slice(1).map(r=>[r.mode,r.minutes]),proposal.after.slice(1).map(r=>[r.leg.mode,r.leg.minutes]));
  for(const row of updated.rows.slice(1)){
    const nav=await page.locator('[data-leg="'+row.id+'"] a.directions').first().getAttribute('href');
    assert.equal(new URL(nav).searchParams.get('mode'),row.mode==='driving'?'car':row.mode==='walking'?'walk':'bus');
  }
  await shot(page,'chengdu-today');
  await page.getByRole('button',{name:'地图',exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelector('.amap-layer') && document.querySelectorAll('.map-pin').length>=3,null,{timeout:45000});
  await page.waitForLoadState('networkidle',{timeout:12000}).catch(()=>{});
  assert.ok(updated.rows.slice(1).every(r=>r.pieces>0),'两段选中路线均返回真实几何');
  await shot(page,'chengdu-map');
  await page.getByRole('button',{name:'今日',exact:true}).first().click();await page.reload();await ready(page);
  const restored=await snapshot(page);assert.deepEqual(restored.activities,updated.activities);assert.deepEqual(restored.rows.slice(1).map(r=>r.mode),updated.rows.slice(1).map(r=>r.mode));
  await page.getByRole('button',{name:'撤回上次修改'}).click();await page.waitForFunction(v=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].version>v;},restored.version);
  assert.deepEqual((await snapshot(page)).activities,ordered.activities);evidence.undo=true;
  await page.getByRole('button',{name:'重做上次撤销'}).click();await page.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].activities.some(a=>a.route_from);});
  assert.deepEqual((await snapshot(page)).activities,updated.activities);evidence.redo=true;
  await context.close();current=null;
  for(const [city,stops,expected] of [
    ['北京',[['B000A7O1CU','颐和园'],['B000AA848H','颐和园长廊',{parent_activity_id:'stop0'}]],['walking']],
    ['苏州',[['B020001B0C','狮子林'],['B020001285','苏州博物馆(本馆)']],['walking']],
    ['杭州',[['B023B08WDR','杭州东站'],['B023B09JNE','浙江省人民大会堂']],['driving','transit']]]){
    const {page,context}=await itinerary(city,stops);const record=await snapshot(page);
    evidence.cities[city]=record;console.log(city,JSON.stringify(record.rows));
    assert.ok(expected.includes(record.rows[1].mode)&&record.rows[1].minutes>0);
    await context.close();current=null;
  }
  assert.deepEqual(errors,[]);
} finally {
  if(current&&!current.isClosed())await shot(current,'last-view').catch(()=>{});
  if(out)await writeFile(join(out,'results.json'),JSON.stringify({...evidence,errors},null,2));
  await browser.close();
}
