// Live DeepSeek with replayed services by default. LIVE_SERVICES=1 exercises the running Chengdu backend.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {handlePlaceRequest} from '../lib/place-service.mjs';
import {handleRouteRequest} from '../lib/route-service.mjs';
import {conversationTrip,fixtureMap,records} from './fixtures/conversation-trip.mjs';

import {chengduDay,chengduMap,mixedArticle,chengduPlaces} from './fixtures/chengdu-meals.mjs';

const out=process.env.EVIDENCE_DIR,base=process.env.DEMO_URL||'http://127.0.0.1:4176';
const live=process.env.LIVE_SERVICES==='1';
assert.ok(!live||process.env.CASES?.split(',').every(c=>['chengdu','joint'].includes(c)),'The live service scenarios use the Chengdu itinerary');
assert.ok(out&&(live||process.env.DEEPSEEK_API_KEY),'Set EVIDENCE_DIR and configure the model for the selected test mode');
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const env={DEEPSEEK_API_KEY:process.env.DEEPSEEK_API_KEY,DEEPSEEK_BASE_URL:process.env.DEEPSEEK_BASE_URL,DEEPSEEK_MODEL:process.env.DEEPSEEK_MODEL,
  PROPOSAL_SIGNING_KEY:'test-only-local-signature',AMAP_WEB_SERVICE_KEY:'fixture-only',MEITUAN_DEVELOPER_TOKEN:'fixture-only',MEITUAN_ENABLED:'1',
  FLYAI_BRIDGE_URL:'https://fixture.invalid',FLYAI_BRIDGE_TOKEN:'fixture-only'};
const samples={
  flyai:'## 游览动线\n先看宽巷子的传统院落，再步行到井巷子看街巷建筑。把茶馆放在最后，依余下时间决定是否停留。\n## 时间取舍\n已安排的一小时可优先看院落和门头，把较长的茶馆体验留作候选。',
  meituan:'1. **成都小院**（成都青羊区，川菜，人均约68元）：午餐可选清蒸鱼，点单时可要求少油。\n2. **蓉城小馆**（成都青羊区，川菜，人均约75元）：清淡午餐可选蒸蛋与清炒时蔬。'
};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const failures=[];
const column=p=>p.activities.map(a=>a.duration);
const findProposal=r=>r.blocks.find(b=>b.type==='proposal')?.proposal;
try{
  for(const group of (process.env.CASES||'revision,restaurant,guide').split(',')){
    const ctx=await browser.newContext({viewport:{width:1360,height:930},serviceWorkers:'block',locale:'zh-CN',timezoneId:'Asia/Shanghai'});
    const isChengdu=['chengdu','joint'].includes(group);
    const page=await ctx.newPage(),trip=isChengdu?chengduDay():conversationTrip(),maps=[],suppliers=[],turns=[];
    const evidence={group,checked_at:new Date().toISOString(),preference_modes:[],model:env.DEEPSEEK_MODEL||'configured DeepSeek default',map:'synthetic, zero external calls',suppliers:'synthetic professional responses',turns};
    if(live){evidence.map='live AMap via local HTTP';evidence.suppliers='live configured providers';}
    let trafficDelay=0;
    const map=isChengdu?chengduMap(maps,()=>trafficDelay):fixtureMap(maps);
    const options={providerFetch:map,webFetch:async()=>{throw Error('web is disabled in this fixture');},supplierQuery:async q=>{
      (evidence.replayed_queries??=[]).push({provider:q.provider,question:q.question,entity:q.entity?.name,budget:q.preferences?.budget});
      suppliers.push(q.provider);return {provider:q.provider,tool:'consult',status:'ok',ok:true,queried_at:new Date().toISOString(),
        request_id:q.provider+'-qa',content:{text:isChengdu?mixedArticle:samples[q.provider]},sources:[],metrics:{requests:1}};
    }};
    try{
      // The app may finish consuming NDJSON before DevTools retains the network body.
      // Record a clone of the actual response while leaving the UI's stream untouched.
      await ctx.addInitScript(()=>{
        const fetchPage=window.fetch.bind(window);
        window.fetch=async(...args)=>{
          const response=await fetchPage(...args);
          if(new URL(response.url).pathname==='/api/assistant')window.observedAssistantBody=response.clone().text();
          return response;
        };
      });
      if(!live)await ctx.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin!==new URL(base).origin||url.pathname.startsWith('/_AMapService'))return route.abort();
        if(!url.pathname.startsWith('/api/'))return route.continue();
        const headers={...req.headers(),'CF-Connecting-IP':'192.0.2.'+(1+['revision','restaurant','guide','chengdu','joint'].indexOf(group))};
        const request=new Request(req.url(),{method:req.method(),headers,...(req.postData()?{body:req.postData()}:{})});
        const response=await handleTravelAssistantRequest(request,env,options)||await handlePlaceRequest(request,env,map)||
          await handleRouteRequest(request,env,map)||Response.json({enabled:false,provider:'测试示意地图'});
        if(url.pathname.endsWith('/preferences')){
          const pref=await response.clone().json();evidence.preference_modes.push({q:JSON.parse(req.postData()).question,mode:pref.decision?.mode,operations:pref.decision?.operations?.length});
        }
        await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
      });
      await page.goto(base);
      const seeded=await page.evaluate(async({trip,group,live})=>{
        const {writeSavedTrip}=await import('/demo/trip-store.js');
        const {newThread,updateThread}=await import('/demo/assistant-memory.js');
        if(live){
          const {placeReference}=await import('/demo/trip.js'),{searchPlaces}=await import('/demo/places-client.js');
          const refs={};
          for(const stop of trip.activities){
            const name=trip.place_refs[stop.place].name;
            const choices=await searchPlaces(trip.city,name);
            const candidate=choices.candidates.find(p=>p.name===name&&p.city_match!==false);
            if(!candidate)throw Error('真实地点未能核实 '+name);
            const ref=placeReference(candidate,trip.city);refs[ref.id]=ref;stop.place=ref.id;
          }
          trip.place_refs=refs;
        }
        writeSavedTrip(localStorage,trip,null);
        const scope=group==='guide'?{type:'place',name:'宽窄巷子',place_id:'B001C7YCM4'}:{type:'day',day:1};
        const thread=newThread({trip},scope);await updateThread(thread.id,()=>thread);
        return trip;
      },{trip,group,live});
      await page.reload();
      await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      const readTrip=()=>page.evaluate(async id=>(await import('/demo/trip-store.js')).readSavedTrip(localStorage,id),trip.id);
      const ask=async question=>{
        const started=Date.now();
        await page.evaluate(()=>{window.observedAssistantBody=null;});
        const supplierCount=suppliers.length;
        await page.locator('.chat-compose [name=question]').fill(question);
        await page.locator('.chat-compose button[type=submit]').click();
        await page.waitForFunction(()=>!!window.observedAssistantBody,null,{timeout:230000});
        const stream=(await page.evaluate(()=>window.observedAssistantBody)).trim().split('\n').map(JSON.parse);
        const r=stream.at(-1).result;
        if(isChengdu)for(const event of stream.filter(e=>e.type==='answer'))assert.doesNotMatch(event.answer,/锦里|武侯祠|优惠券|11–18/);
        assert.ok(r?.ok,JSON.stringify(stream.at(-1)).slice(0,1100));
        await page.waitForFunction(()=>!!document.querySelector('.chat-compose button[type=submit]'),null,{timeout:20000});
        const p=findProposal(r);
        const observed={question,elapsed_ms:Date.now()-started,answer:r.answer,strategy:r.routing?.strategy,tools:r.observability.trace.filter(t=>t.stage==='conversation_tool').map(t=>({tool:t.tool,step:t.step,status:t.status,fields:t.fields,reason:t.reason})),
          specialist:live?r.observability.trace.filter(t=>t.stage==='supplier_venue_review').map(t=>t.provider):suppliers.slice(supplierCount),[live?'live_map_reads':'simulated_map_reads']:r.observability.usage.provider_calls,blocks:r.blocks.map(b=>b.type),state:r.conversation_state.pending?.status,accept_preview:r.accept_preview,review:r.observability.trace.filter(t=>t.stage==='supplier_venue_review'),
          summary_review:r.observability.trace.find(t=>t.role==='conversation_summary_review')?.status,
          candidates:r.conversation_state.candidate_order,proposed:p?.next.activities.map(a=>({id:a.id,place:p.next.place_refs[a.place].name,day:a.day,minutes:a.duration}))};
        evidence.model=r.observability.model;turns.push(observed);console.log(group,turns.length,observed.tools.map(t=>t.tool),observed.blocks,observed.proposed?.map(a=>a.minutes));
        return r;
      };
      if(group==='chengdu'){
        const q='这几个景点安排在一天，每个地方大概游玩时间怎么安排，午饭和晚饭留出空档，想吃地道川菜，每顿人均预算120元以内。帮我安排行程';
        const first=findProposal(await ask(q));assert.ok(first,'需要可接受的三站预览');
        assert.deepEqual(first.next.activities.map(a=>a.id).sort(),['cottage','lanes','panda']);
        assert.deepEqual(first.after.flatMap(a=>a.breaks||[]).map(b=>b.meal).sort(),['dinner','lunch']);
        assert.ok(first.next.activities.some(a=>a.duration!==60));
        assert.ok(first.after.flatMap(a=>a.breaks||[]).every(b=>b.budget_per_person===120),'两顿饭均须继承人均上限');
        assert.ok(first.after.some(a=>a.leg?.mode==='driving'));assert.deepEqual(column(await readTrip()),[60,60,60]);
        const chat=page.locator('.assistant-proposal').last();
        await chat.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,'chengdu-preview.png')});
        const savedResponse=await ask('帮我更新行程卡');assert.equal(savedResponse.accept_preview,first.id);
        await page.getByRole('button',{name:'已保存到行程',exact:true}).last().waitFor();
        const saved=await readTrip();assert.deepEqual(saved.activities,first.next.activities);
        const mealAnswer=await ask('沿用刚才每顿人均120元内的要求，请帮我查草堂附近适合午饭、宽窄巷子附近适合晚饭的地道川菜馆。先比较门店，不改行程。');
        assert.ok(mealAnswer.blocks.some(b=>b.type==='places'));assert.ok(mealAnswer.observability.trace.some(t=>t.stage==='supplier_venue_review'));
        assert.doesNotMatch(mealAnswer.answer,/锦里|武侯祠|优惠券|11–18/);
        const restaurant=live?'野屋咓煮·野趣川菜(杜甫草堂店)':chengduPlaces[3].name;
        const combined=findProposal(await ask('改成“熊猫基地 → 草堂 → 宽窄巷子”，午饭'+chengduPlaces[3].name));
        assert.ok(combined,'需要联合增站和排序预览');
        assert.doesNotMatch(turns.at(-1).answer,/尚未全部完成|连续拒绝|移除熊猫基地/);
        const beforeSave=await readTrip();assert.deepEqual(beforeSave.activities,saved.activities);
        const refs=combined.next.activities.map(a=>a.place),lunchRef=combined.next.activities.find(a=>a.meal_period==='lunch')?.place,cottageRef=seeded.activities[0].place;
        assert.equal(combined.next.place_refs[lunchRef]?.name.normalize('NFKC'),restaurant.normalize('NFKC'));
        assert.deepEqual(refs.filter(id=>id!==lunchRef),[seeded.activities[1],seeded.activities[0],seeded.activities[2]].map(a=>a.place));
        assert.equal(refs.length,4);assert.equal(Math.abs(refs.indexOf(lunchRef)-refs.indexOf(cottageRef)),1);
        assert.deepEqual(combined.after.flatMap(a=>a.breaks||[]).map(b=>b.meal),['dinner']);
        for(const a of saved.activities)assert.equal(combined.next.activities.find(b=>a.id===b.id).duration,a.duration);
        assert.equal(combined.next.activities.find(a=>a.meal_period==='lunch')?.meal_budget_per_person,120);
        const accept=page.locator('[data-assistant-accept="'+combined.id+'"]');await accept.scrollIntoViewIfNeeded();
        await page.setViewportSize({width:390,height:844});await accept.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,'chengdu-mobile.png')});
        await page.setViewportSize({width:1360,height:930});await accept.click();
        await page.locator('[data-assistant-accept="'+combined.id+'"]').filter({hasText:'已保存到行程'}).waitFor();
        if(!live){trafficDelay=7;evidence.replayed_traffic_delay_minutes=trafficDelay;}
        await page.locator('[data-chat-close]').click();await page.reload();
        await page.getByRole('button',{name:'今日',exact:true}).click();
        const official=await readTrip();assert.deepEqual(official.activities,combined.next.activities);
        if(!live)await page.locator('.timeline .transport-line').filter({hasText:/当前.*分钟/}).first().waitFor();
        for(const row of combined.after)await page.locator('.timeline [data-card="'+row.id+'"] .time-range').filter({hasText:row.time}).waitFor({timeout:45000}).catch(async error=>{
          evidence.clock_mismatch={expected:combined.after.map(r=>r.time),visible:await page.locator('.timeline .time-range').allTextContents()};throw error;
        });
        const cardTimes=await page.locator('.timeline .time-range').allTextContents();
        assert.deepEqual(cardTimes,combined.after.map(row=>row.time));
        const visibleBreaks=await page.locator('.timeline .meal-break').allTextContents();assert.equal(visibleBreaks.length,1);assert.match(visibleBreaks[0],/晚餐.*120/);
        await page.setViewportSize({width:1360,height:1800});
        await page.locator('.timeline').screenshot({path:join(out,'chengdu-saved.png')});
        await page.setViewportSize({width:1360,height:930});
        await page.getByRole('button',{name:'地图',exact:true}).click();
        const markers=page.locator('.diagram-pin[data-activity], .map-pin[data-activity]');
        await page.waitForFunction(count=>document.querySelectorAll('.diagram-pin[data-activity], .map-pin[data-activity]').length===count,official.activities.length,{timeout:45000});
        const pins=await markers.evaluateAll(p=>p.sort((a,b)=>parseInt(a.getAttribute('aria-label').split(' ')[1])-parseInt(b.getAttribute('aria-label').split(' ')[1])).map(n=>n.dataset.activity));
        assert.deepEqual(pins,official.activities.map(a=>a.id));
        await page.getByRole('button',{name:'今日',exact:true}).click();await page.getByRole('button',{name:'撤回上次修改'}).click();
        assert.deepEqual((await readTrip()).activities,saved.activities);
        evidence.readback={first:first.after,combined:combined.after,initial:trip.version,saved:saved.version,reloaded:official.version,map:pins,after_undo:(await readTrip()).version,visibleBreaks,cardTimes};
      }else if(group==='joint'){
        const before=await readTrip();assert.deepEqual(before.activities.map(a=>a.id),['cottage','panda','lanes']);
        const question='请把第1天改成熊猫基地、草堂、宽窄巷子的顺序，草堂停留90分钟。草堂之后新增午饭，吃野屋呱煮·野趣川菜（杜甫草堂店），留60分钟，每餐人均上限120元。三处景点都保留，其他停留不改，一次给我预览。';
        const p=findProposal(await ask(question)),after=p?.next.activities;
        assert.ok(p);assert.equal(after.length,4);
        const meal=after[2];assert.equal(meal.meal_period,'lunch');
        assert.deepEqual(after.map(a=>a.id),['panda','cottage',meal.id,'lanes']);
        assert.deepEqual(column(p.next),[60,90,60,60]);
        assert.equal(meal.meal_budget_per_person,120);
        assert.equal(p.next.place_refs[meal.place].name.normalize('NFKC'),(live?'野屋咓煮·野趣川菜(杜甫草堂店)':chengduPlaces[3].name).normalize('NFKC'));
        assert.deepEqual((await readTrip()).activities,before.activities);
        await page.locator('[data-assistant-accept="'+p.id+'"]').click();
        await page.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();
        await page.reload();const saved=await readTrip();assert.deepEqual(saved.activities,after);
        evidence.readback={before:before.activities.map(a=>a.id),after:saved.activities.map(a=>a.id),initial:before.version,saved:saved.version,minutes:column(saved)};
      }else if(group==='revision'){
        const first=findProposal(await ask('把第一天的人民公园改为45分钟，宽窄巷子改为90分钟。成都博物馆和顺序都别动，一起给我预览。'));
        assert.deepEqual(column(first.next),[45,90,60]);
        const recap=await ask('我刚才让你把哪两站改成多久了？只看草案，先别动。');
        assert.match(recap.answer,/45/);assert.match(recap.answer,/90/);assert.equal(recap.conversation_state.pending.proposal_id,first.id);
        // Retain the pending draft across closing and reloading the browser.
        await page.locator('[data-chat-close]').click();await page.reload();await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
        const second=findProposal(await ask('第二站还是留75分钟，其他按刚才的方案，一起给我看。'));
        assert.deepEqual(column(second.next),[45,75,60]);assert.deepEqual(column(await readTrip()),[60,60,60]);
        assert.ok(await page.locator('[data-assistant-accept="'+first.id+'"]').isDisabled());
        const accept=page.locator('[data-assistant-accept="'+second.id+'"]');
        await accept.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,'revision-desktop.png')});
        await page.setViewportSize({width:390,height:844});await accept.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,'revision-mobile.png')});
        await page.setViewportSize({width:1360,height:930});await accept.click();
        await page.getByRole('button',{name:'已保存到行程',exact:true}).waitFor();
        const saved=await readTrip();assert.deepEqual(column(saved),[45,75,60]);assert.ok(saved.accepted_proposals.includes(second.id));
        await page.locator('[data-chat-close]').click();await page.reload();
        await page.getByRole('button',{name:'今日',exact:true}).click();
        const timetable=()=>page.locator('.timeline [data-action="edit-time"]').allTextContents();
        await page.waitForFunction(()=>document.querySelector('.timeline [data-id="park"].time-range')?.textContent.includes('09:45'));
        const today=await timetable();assert.equal(today.length,3);
        const expected=second.after.filter(row=>!row.hotel_boundary).map(row=>row.time);
        await page.waitForFunction(expected=>JSON.stringify([...document.querySelectorAll('.timeline [data-action="edit-time"]')].map(b=>b.textContent.trim()))===JSON.stringify(expected),expected);
        await page.getByRole('button',{name:'地图',exact:true}).click();
        await page.locator('.diagram-pin[data-activity="museum"]').waitFor();
        const mapOrder=await page.locator('.diagram-pin[data-activity]').evaluateAll(pins=>pins.map(p=>p.dataset.activity));
        assert.deepEqual(mapOrder,saved.activities.map(a=>a.id));assert.deepEqual(column(await readTrip()),column(saved));
        await page.locator('[data-action="mobile"][data-id="plan"]').first().click();
        await page.getByRole('button',{name:'撤回上次修改'}).click();
        await page.waitForFunction(()=>document.querySelector('.timeline [data-id="park"].time-range')?.textContent.includes('10:00'));
        assert.deepEqual(column(await readTrip()),[60,60,60]);
        evidence.readback={saved:column(saved),version:saved.version,today:expected,map_order:mapOrder,undo:column(await readTrip())};
      }else if(group==='restaurant'){
        const venues=await ask('在成都给我推荐两家适合清淡午餐的川菜馆，只要美团的建议，先别排行程。');
        assert.match(venues.answer,/成都小院/);assert.match(venues.answer,/蓉城小馆/);
        assert.deepEqual(venues.conversation_state.candidate_order,records.slice(3,5).map(p=>p.id));
        const r=await ask('从人民公园步行到刚才第二家怎么走？查完再用那家替换第1天的宽窄巷子，午餐留50分钟。一起给我路线和预览。');
        const p=findProposal(r);
        assert.equal(r.blocks.find(b=>b.type==='route')?.to.provider_id,records[4].id);
        assert.equal(p.next.place_refs[p.next.activities[1].place].providerId,records[4].id);assert.equal(p.next.activities[1].duration,50);
        const cancel=await ask('这份替换先取消，还是按原来的走。');
        assert.equal(cancel.conversation_state.pending.status,'cancelled');
        assert.ok(await page.locator('[data-assistant-accept="'+p.id+'"]').isDisabled());assert.deepEqual(column(await readTrip()),[60,60,60]);
      }else if(group==='guide'){
        const guide=await ask('宽窄巷子的详细游玩攻略和注意事项');
        assert.deepEqual(guide.routing.authors,['flyai']);assert.match(guide.answer,/院落/);
        const follow=await ask('就按刚才那份攻略，我给这个景点留的时间内最该保留什么？先不改行程。');
        assert.equal(follow.routing?.strategy,'saved_guide');assert.equal(follow.observability.usage.provider_calls,0);
        const multi=findProposal(await ask('这次看整段旅行，把我现在放在第一天的三个景点分到现有的两天里，原停留时长保留。不用研究住宿，给我调整预览。'));
        assert.equal(multi.operation,'multi_day');assert.deepEqual([...new Set(multi.next.activities.map(a=>a.day))].sort(),[1,2]);
        const target=multi.next.activities.find(a=>a.day===2);
        const revision=findProposal(await ask('沿用刚才两天的分配，只把这份草案里第二天的第一站改成75分钟，其他站和日期都按你刚才的建议，先给我完整预览。'));
        assert.equal(revision.basis.id,multi.id);
        assert.deepEqual(revision.next.activities.map(a=>[a.day,a.id,a.duration]),multi.next.activities.map(a=>[a.day,a.id,a.id===target.id?75:a.duration]));
        assert.deepEqual(column(await readTrip()),[60,60,60]);
      }
      evidence.passed=true;
    }catch(error){
      evidence.passed=false;evidence.failure=error.message;
      failures.push(group+': '+error.message);console.error(group,evidence.failure);
    }finally{
      await writeFile(join(out,group+'.json'),JSON.stringify(evidence,null,2)+'\n');
      await ctx.close();
    }
  }
}finally{await browser.close();}
assert.deepEqual(failures,[]);
