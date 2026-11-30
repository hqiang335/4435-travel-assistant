import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4176', dir=process.env.EVIDENCE_DIR;
if(dir)await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome'});
const results=[];
try {
  for(const [screen,width,height] of [['desktop',1360,900],['phone',390,844]]){
    const ctx=await browser.newContext({viewport:{width,height},locale:'zh-CN',hasTouch:screen==='phone',serviceWorkers:'block'});
    const page=await ctx.newPage(), questions=[],preferences=[],searches=[],errors=[];
    let locationReads=0;
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==new URL(base).origin||u.pathname.startsWith('/_AMapService'))return route.abort();
      if(u.pathname==='/api/assistant/preferences'){
        preferences.push(req.postDataJSON());
        return route.fulfill({json:{ok:true,decision:{mode:'answer',operations:[]}}});
      }
      if(u.pathname==='/api/assistant'){
        questions.push(req.postDataJSON());
        const response=await handleTravelAssistantRequest(new Request(req.url(),{method:'POST',headers:req.headers(),body:req.postData()}),{},
          {providerFetch:()=>{throw Error('Unexpected map lookup in topic switch');},modelFetch:()=>{throw Error('Expected a local greeting');}});
        return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      }
      if(u.pathname==='/api/places/search'){
        searches.push(u.searchParams.get('q'));
        return route.fulfill({json:{ok:true,candidates:[{provider_id:'BSCOPE0001',name:'青羊宫',address:'成都市青羊区',city:'成都'}]}});
      }
      if(u.pathname.startsWith('/api/places/')||u.pathname==='/api/routes'){locationReads++;return route.fulfill({status:404,json:{ok:false}});}
      if(u.pathname==='/api/map-config')return route.fulfill({json:{enabled:false}});
      return route.continue();
    });
    await page.goto(base);
    const original=await page.evaluate(async()=>{
      const {createTrip}=await import('/demo/trip.js');
      const {writeSavedTrip}=await import('/demo/trip-store.js');
      const {newThread,updateThread}=await import('/demo/assistant-memory.js');
      const trip=createTrip({city:'成都',title:'成都景点讨论',startDate:'2026-12-01',endDate:'2026-12-03'});
      trip.route_source='fixture';
      for(const [id,name,poi] of [['park','人民公园','B001C7X8QA'],['tea','鹤鸣茶社','B0FFH4YYGC'],['kuan','宽窄巷子','B001C7YCM4'],['museum','成都博物馆','B001C8SBG2']]){
        trip.place_refs[id]={id,name,provider:'amap',providerId:poi,city:'成都',coordinateSystem:'GCJ-02',kind:'地点',cost:null};
      }
      trip.activities=[['first','park',1],['break','tea',1],['lanes','kuan',1],['return','park',2],['visit','museum',2]]
        .map(([id,place,day])=>({id,place,day,duration:60,...(id==='break'?{parent_activity_id:'first'}:{})}));
      writeSavedTrip(localStorage,trip,null);
      const old=newThread({trip,day:1},{type:'place',place_id:'B001C7YCM4',name:'宽窄巷子'});
      old.title='宽窄巷子的游览路线';old.updated=1;old.draft='想继续问巷子里的茶馆';
      old.messages=[{id:'old',role:'user',content:'宽窄巷子的游览路线'}];
      old.conversation_state={pending:{status:'preview',proposal_id:'only-for-lanes'}};
      const current=newThread({trip,day:1});current.updated=2;
      await updateThread(old.id,()=>old);await updateThread(current.id,()=>current);
      return trip;
    });
    await page.reload();
    const bubble=page.getByRole('button',{name:'打开旅行助手',exact:true}),select=page.locator('[data-chat-scope]');
    const input=page.getByRole('textbox',{name:'追问'}),history=page.getByRole('button',{name:'历史对话',exact:true});
    const waitChoice=value=>page.waitForFunction(value=>{const s=document.querySelector('[data-chat-scope]');return s?.value===value&&!s.disabled;},value);
    const choose=async value=>{await select.selectOption(value);await waitChoice(value);};
    const shot=async name=>{if(dir)await page.screenshot({path:join(dir,screen+'-'+name+'.png'),animations:'disabled'});};
    const send=async q=>{
      const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant');
      await input.fill(q);await page.getByRole('button',{name:'发送',exact:true}).click();
      assert.equal((await response).status(),200);
      await page.locator('.place-chat-message.assistant').last().waitFor();
      await page.waitForFunction(()=>!document.querySelector('[data-chat-scope]').disabled);
    };
    await bubble.click();await waitChoice('day-1');
    const values=await select.locator('option').evaluateAll(rows=>rows.map(o=>o.value));
    assert.deepEqual(values,['trip','day-1','activity-first','activity-break','activity-lanes','day-2','activity-return','activity-visit','day-3','search']);
    assert.equal(await select.locator('[value="activity-break"]').getAttribute('data-level'),'2');
    await input.fill('第一天先留这条草稿');
    await select.click();await page.keyboard.press('Escape');await waitChoice('day-1');
    await select.click();await shot('directory');
    // Exercise the native picker with a keyboard before using named targets.
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');await waitChoice('activity-first');
    const before=locationReads;
    await choose('activity-lanes');assert.equal(await input.inputValue(),'想继续问巷子里的茶馆');
    assert.equal(await page.locator('.place-chat-message').count(),1);await input.fill('宽窄巷子下次接着聊');
    await choose('activity-return');assert.equal(await page.locator('.place-chat-message').count(),0);assert.equal(await input.inputValue(),'');
    await send('你好');assert.equal(questions[0].day,2);assert.equal(questions[0].scope.activity_id,'return');
    assert.equal(questions[0].conversation_state?.pending,undefined);assert.equal(preferences[0].day,2);
    await input.fill('第二天回公园看展');
    await choose('activity-first');assert.equal(await page.locator('.place-chat-message').count(),0);
    await choose('activity-return');assert.equal(await input.inputValue(),'第二天回公园看展');
    await page.locator('[data-chat-new]').click();await waitChoice('activity-return');
    assert.equal(await input.inputValue(),'');assert.equal(await page.locator('.place-chat-message').count(),0);
    await send('谢谢');assert.equal(questions[1].scope.activity_id,'return');assert.notEqual(questions[1].conversation_id,questions[0].conversation_id);
    assert.deepEqual(questions[1].memory.history.map(m=>m.content),['谢谢']);
    await history.click();
    await page.locator('[data-chat-thread]').filter({hasText:'谢谢'}).waitFor();await shot('history');
    assert.equal(await page.locator('[data-chat-thread]').filter({hasText:'DAY 1 · 人民公园'}).count(),0);
    assert.match(await page.locator('#assistant-history-list').innerText(),/草稿 · 第一天先留这条草稿/);
    const oldThread=page.locator('[data-chat-thread]').filter({hasText:'你好'});
    assert.match(await oldThread.innerText(),/DAY 2 · 人民公园/);
    await oldThread.click();await waitChoice('activity-return');assert.equal(await input.inputValue(),'第二天回公园看展');
    await page.reload();await bubble.click();await waitChoice('activity-return');assert.equal(await input.inputValue(),'第二天回公园看展');
    await history.click();await choose('day-3');assert.equal(await page.locator('#assistant-history-list').count(),0);
    await choose('trip');await choose('day-1');assert.equal(await input.inputValue(),'第一天先留这条草稿');
    await choose('activity-lanes');assert.equal(await input.inputValue(),'宽窄巷子下次接着聊');
    assert.deepEqual(searches,[]);assert.equal(locationReads,before);
    await select.selectOption('search');await page.getByRole('searchbox',{name:'地点名称'}).waitFor();
    assert.deepEqual(searches,[]);await page.getByRole('button',{name:'关闭弹窗'}).click();
    await page.locator('#modal').waitFor({state:'hidden'});await waitChoice('activity-lanes');
    await select.selectOption('search');await page.getByRole('searchbox',{name:'地点名称'}).fill('青羊宫');
    await page.getByRole('button',{name:'搜索',exact:true}).click();
    await page.locator('[data-topic-id="BSCOPE0001"]').click();await waitChoice('external');
    assert.equal(await page.locator('.chat-head h2').innerText(),'青羊宫');assert.deepEqual(searches,['青羊宫']);
    const readback=await page.evaluate(async id=>{
      const {readSavedTrip}=await import('/demo/trip-store.js'),{threadsFor}=await import('/demo/assistant-memory.js');
      const threads=await threadsFor(id),old=threads.find(t=>t.title==='宽窄巷子的游览路线');
      return {trip:readSavedTrip(localStorage,id),oldDraft:old.draft,pending:old.conversation_state.pending.proposal_id,
        visits:threads.filter(t=>t.scope.activity_id==='return').length};
    },original.id);
    assert.deepEqual(readback.trip,original);assert.equal(readback.pending,'only-for-lanes');assert.equal(readback.visits,2);
    assert.equal(readback.oldDraft,'宽窄巷子下次接着聊');
    if(screen==='phone')await page.setViewportSize({width:320,height:700});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
    results.push({screen,width,height,dates:3,visits:5,distinctChatsForSameVisit:readback.visits,
      verified:['keyboard selection','legacy thread and draft','same place on different dates','independent new chat','history and refresh','existing proposal retained','trip unchanged'],
      sentDays:questions.map(q=>q.day),mapReadsOnSwitch:locationReads-before,manualSearches:searches,liveMapRequests:0});
    console.log('PASS',screen);await ctx.close();
  }
  if(dir)await writeFile(join(dir,'results.json'),JSON.stringify(results,null,2)+'\n');
} finally {await browser.close();}
