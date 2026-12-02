// Real browser/model/map/supplier regression of decision and write capability.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(!process.argv.includes('--live')){console.log('Pass --live for real service acceptance.');process.exit(0);}
const base=process.env.DEMO_URL||'http://127.0.0.1:48626',phase=process.env.PHASE||'baseline';
const out=resolve(process.env.EVIDENCE_DIR||'evidence/assistant-recovery/agency-2026-12-02',phase);await mkdir(out,{recursive:true});
const {chromium}=await import(pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH||'node_modules/playwright/index.mjs')).href);
const browser=await chromium.launch({channel:'chrome',headless:true});
const report={phase,mode:'real_browser_model_map_suppliers_and_tripstore',mocking:false,physical_device:false,cases:[]};
const save=()=>writeFile(resolve(out,'results.json'),JSON.stringify(report,null,2)+'\n');
const specs=[
  {id:'context-edit',city:'成都',places:['人民公园','宽窄巷子','杜甫草堂'],durations:[120,120,90]},
  {id:'delegated-choice',city:'成都',places:['人民公园','宽窄巷子','武侯祠','锦里','成都太古里','成都博物馆'],durations:[90,90,90,90,90],active:5},
  {id:'mixed-dining-edit',city:'杭州',places:['柳浪闻莺','清河坊'],durations:[120,90]},
];
try{
 for(const spec of specs.filter(c=>!process.env.CASES||process.env.CASES.split(',').includes(c.id))){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'}),page=await context.newPage();
  const row={...spec,turns:[],checks:[]};report.cases.push(row);await save();
  try{
   await page.addInitScript(()=>{const original=window.fetch;window.__agencyCalls=[];window.fetch=async function(resource,init){const response=await original.call(this,resource,init);const url=new URL(typeof resource==='string'?resource:resource.url,location.href);if(url.pathname.startsWith('/api/assistant')&&init?.method?.toUpperCase()==='POST'){const item={path:url.pathname,input:JSON.parse(init.body),status:response.status,body:null};window.__agencyCalls.push(item);response.clone().text().then(text=>{item.body=text;});}return response;};});
   await page.goto(base,{waitUntil:'domcontentloaded'});
   row.seed=await page.evaluate(async spec=>{
    const {searchPlaces}=await import('/demo/places-client.js'),{createTrip,placeReference}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js'),{newThread,updateThread}=await import('/demo/assistant-memory.js');
    const trip=createTrip({city:spec.city,startDate:'2026-12-03',endDate:'2026-12-04',party:2,dayEnd:1320});const selected=[];
    for(const [i,name] of spec.places.entries()){
      const found=await searchPlaces(spec.city,name),clean=s=>s.replace(/成都市|成都|景区|风景区|\s/g,'');
      const candidates=found.candidates.filter(p=>!/(?:停车|东门|西门|南门|北门|入口|售票|服务中心)/.test(p.name));
      const p=candidates.find(p=>clean(p.name)===clean(name))||candidates.find(p=>clean(p.name).includes(clean(name)));
      if(!p)throw Error('No verified map identity: '+name);
      const ref=placeReference(p,spec.city);trip.place_refs[ref.id]=ref;selected.push(p);
      if(i<(spec.active||spec.places.length))trip.activities.push({id:'stop-'+i,place:ref.id,day:1,duration:spec.durations[i],duration_source:'manual',travel_mode:'auto',route_choice:0});
    }
    writeSavedTrip(localStorage,trip,null);const thread=newThread({trip,day:1},{type:'day',day:1});await updateThread(thread.id,()=>thread);
    return {method:'generated isolated trip; identities from real map search',trip,places:selected};
   },spec);
   await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
   const read=()=>page.evaluate(async()=>(await import('/demo/trip-store.js')).openLibrary(localStorage).state);
   const proposal=r=>r.blocks?.find(b=>b.type==='proposal')?.proposal;
   async function ask(question){
    console.log(JSON.stringify({stage:'ask',case:spec.id,question}));
    const before=await read(),count=await page.evaluate(()=>window.__agencyCalls.length),started=Date.now();
    await page.locator('.chat-compose [name=question]').fill(question);await page.locator('.chat-compose button[type=submit]').click();
    await page.waitForFunction(count=>window.__agencyCalls.slice(count).some(c=>c.path==='/api/assistant'&&c.body),count,{timeout:240000});
    const call=await page.evaluate(count=>window.__agencyCalls.slice(count).find(c=>c.path==='/api/assistant'),count);
    const events=call.body.trim().split('\n').map(JSON.parse),result=events.findLast(e=>e.type==='result')?.result;
    const turn={question,ms:Date.now()-started,before,input:call.input,http_status:call.status,result,error:events.findLast(e=>e.type==='error')};row.turns.push(turn);await save();
    assert.ok(result?.ok,JSON.stringify(turn.error||{}).slice(0,300));
    await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:20000});turn.after=await read();await save();return result;
   }
   async function acceptedByWords(){
    const before=await read(),result=await ask('就按刚才这个方案保存，帮我更新行程卡。');
    assert.ok(result.accept_preview,'explicit assent must execute existing preview');
    await page.waitForFunction(async v=>(await import('/demo/trip-store.js')).openLibrary(localStorage).state.version>v,before.version,{timeout:15000});
    const trip=await read();assert.equal(trip.version,before.version+1);row.checks.push('natural-language acceptance actually saved');return trip;
   }
   async function refresh(){
    const before=await read();await page.reload({waitUntil:'domcontentloaded'});assert.deepEqual(await read(),before);row.checks.push('saved trip survives reload');
    await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
   }
   async function undoRedo(original){
    const saved=await read();
    await page.getByRole('button',{name:'收起旅行助手',exact:true}).click();
    await page.getByRole('button',{name:'今日',exact:true}).click();
    await page.getByRole('button',{name:'撤回上次修改',exact:true}).click();
    await page.waitForFunction(async version=>(await import('/demo/trip-store.js')).openLibrary(localStorage).state.version>version,saved.version);
    const undone=await read();assert.deepEqual(undone.activities,original.activities);assert.deepEqual(undone.days,original.days);
    await page.getByRole('button',{name:'重做上次撤销',exact:true}).click();
    await page.waitForFunction(async version=>(await import('/demo/trip-store.js')).openLibrary(localStorage).state.version>version,undone.version);
    const redone=await read();assert.deepEqual(redone.activities,saved.activities);assert.deepEqual(redone.days,saved.days);row.checks.push('saved edit supports actual UI undo and redo');
    await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
   }
   if(spec.id==='context-edit'){
    const result=await ask('把第一天第二站停留改成90分钟，其他景点和顺序照旧；第二天改成上午十点出发，第一天出发时间不变。帮我一起改好。');
    const p=proposal(result);assert.ok(p);assert.equal(p.next.activities.find(a=>a.id==='stop-1').duration,90);assert.equal(p.next.days[1].start,600);assert.equal(p.next.days[0].start,540);
    assert.deepEqual(p.next.activities.map(a=>a.id),row.seed.trip.activities.map(a=>a.id));assert.equal((await read()).version,row.seed.trip.version);row.checks.push('contextual ordinal and cross-day edit');
    const saved=await acceptedByWords();assert.equal(saved.activities.find(a=>a.id==='stop-1').duration,90);assert.equal(saved.days[1].start,600);await refresh();await undoRedo(row.seed.trip);
   }else if(spec.id==='delegated-choice'){
    const result=await ask('人民公园加宽窄巷子，或者武侯祠加锦里，只留其中一组，由你替我选，不要再问兴趣。下午16:30以后去太古里，中午留60分钟吃饭，先别找餐厅。各站时长按你判断，帮我排成可接受的调整并解释取舍。');
    const p=proposal(result);assert.ok(p);const ids=p.next.activities.map(a=>a.id),group=ids.filter(id=>['stop-0','stop-1','stop-2','stop-3'].includes(id));
    assert.ok(JSON.stringify(group)===JSON.stringify(['stop-0','stop-1'])||JSON.stringify(group)===JSON.stringify(['stop-2','stop-3']),JSON.stringify(group));
    assert.ok(p.after.find(a=>a.id==='stop-4').start>=990);assert.ok(p.after.flatMap(a=>a.breaks||[]).some(b=>b.meal==='lunch'&&b.minutes===60));row.checks.push('agent chooses one alternative and coordinates time plus meal');
    await acceptedByWords();await refresh();
    const correction=proposal(await ask('把下午那一站换成成都博物馆，上午保留你选的那组，午餐时长照旧，其他不要动。先给更新后的预览。'));
    assert.ok(correction);assert.ok(correction.next.activities.some(a=>correction.next.place_refs[a.place].name.includes('成都博物馆')));assert.ok(group.every(id=>correction.next.activities.some(a=>a.id===id)));assert.ok(!correction.next.activities.some(a=>correction.next.place_refs[a.place].name.includes('太古里')));row.checks.push('followup preserves selected morning and replaces referenced afternoon');
   }else{
    const guide=await ask('柳浪闻莺有什么看点，按两小时怎么轻松逛？只给攻略，先不改行程。');assert.ok(!proposal(guide));
    const result=await ask('按刚才说的轻松走法，把第一站停留改成90分钟，第二站保留；午餐留60分钟，给我找第二站附近两家人均100元以内的浙菜馆，不吃动物内脏。餐馆先留备选，不写进活动，帮我把时长和午餐空档一起排好。');
    const p=proposal(result);assert.ok(p);assert.equal(p.next.activities.find(a=>a.id==='stop-0').duration,90);assert.equal(p.next.activities.find(a=>a.id==='stop-1').duration,90);
    assert.ok(p.after.flatMap(a=>a.breaks||[]).some(b=>b.meal==='lunch'&&b.minutes===60));assert.equal(p.next.activities.length,2);
    const restaurants=(result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places).filter(p=>/餐|菜|饭|食|酒楼/.test(p.name));assert.ok(restaurants.length>=2,'two dining candidates requested');row.checks.push('guide context plus meal and restaurant coordination');
    const choice=proposal(await ask('这两家里由你替我选一家更顺路的，安排进刚才的午餐空档，不用再问我口味。'));
    assert.ok(choice);assert.ok(choice.next.activities.some(a=>a.meal_period==='lunch'));assert.ok(['stop-0','stop-1'].every(id=>choice.next.activities.some(a=>a.id===id)));row.checks.push('agent selects a real candidate and carries the meal slot');
    await acceptedByWords();await refresh();
   }
   await page.setViewportSize({width:390,height:844});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:resolve(out,spec.id+'-mobile.png')});
   row.status='passed';
  }catch(error){row.status='failed';row.failure=error.stack;await page.screenshot({path:resolve(out,spec.id+'-failure.png')}).catch(()=>{});}
  finally{await save();await context.close();console.log(JSON.stringify({stage:'done',case:spec.id,status:row.status,checks:row.checks,failure:row.failure?.slice(0,450)}));}
 }
 report.status=report.cases.every(c=>c.status==='passed')?'passed':'failed';
}finally{await save();await browser.close();}
if(report.status!=='passed')process.exitCode=1;
