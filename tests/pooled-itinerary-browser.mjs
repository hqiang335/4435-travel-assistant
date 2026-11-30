import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4174',dir=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const cases={
 成都:{names:['宽窄巷子景区','春熙路步行街','文殊院','成都武侯祠博物馆','成都大熊猫繁育研究基地'],days:2},
 广州:{names:['长隆欢乐世界','陈家祠','沙面岛','广州塔'],days:3,natural:true,manual:1,rest:3},
 上海:{names:['外滩','上海豫园','上海科技馆'],days:3,drag:true}
};
if(dir)await mkdir(dir,{recursive:true});
const click=(p,action,id='')=>p.locator('[data-action="'+action+'"]'+(id?'[data-id="'+id+'"]':'')).filter({visible:true}).first().click();
const read=p=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
const version=(p,v)=>p.waitForFunction(v=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].version>v;},v,{timeout:85000});
const snap=(p,name)=>dir&&p.screenshot({path:join(dir,name+'.png'),animations:'disabled'});
async function setup(city,config){
 const ctx=await browser.newContext({viewport:config.drag?{width:390,height:844}:{width:1280,height:930},locale:'zh-CN',serviceWorkers:'block'});
 const p=await ctx.newPage();p.setDefaultTimeout(25000);await p.goto(base);
 const initial=await p.evaluate(async({city,config})=>{
   const {createTrip,placeReference}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js'),{searchPlaces}=await import('/demo/places-client.js');
   const t=createTrip({city,title:city+'景点分天验收',startDate:'2026-12-01',endDate:'2026-12-0'+config.days,dayEnd:1260,lastDayEnd:1260});
   for(const [i,name] of config.names.entries()){
     const result=await searchPlaces(city,name);
     const p=result.candidates.find(p=>p.name===name)||result.candidates.find(p=>p.name.includes(name)&&!/[停车场门口站]|出入口/.test(p.name.replace(name,'')))||result.candidates.find(p=>name.includes(p.name));
     if(!p)throw Error(name+'未查到对应景点 '+result.candidates.map(p=>p.name).join(' '));
     const ref=placeReference(p,city);t.place_refs[ref.id]=ref;
     t.activities.push({id:'sight'+i,day:1,place:ref.id,duration:60,...(config.manual===i?{duration_source:'manual',day_pinned:true}:{})});
   }
   if(config.rest)t.days[config.rest-1].rest_day=true;
   writeSavedTrip(localStorage,t,null);return t;
 },{city,config});
 await p.reload();await click(p,'mobile','plan');await p.locator('.day-shelves').first().waitFor();return {ctx,p,initial};
}
async function checkDrag(p,t){
 const handle=p.locator('[data-reorder-handle][data-id="sight0"]').first();
 const target=p.locator('.days [data-action="day"][data-id="2"]').first();
 await handle.scrollIntoViewIfNeeded();const box=await handle.boundingBox();
 await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();await p.mouse.move(box.x+box.width/2,box.y+box.height/2-14,{steps:5});
 let drop=await target.boundingBox();
 if(!drop||drop.y<0){const tray=p.locator('[data-drop-day="2"]').first();await tray.waitFor();drop=await tray.boundingBox();}
 await p.mouse.move(drop.x+drop.width/2,drop.y+drop.height/2,{steps:16});await p.locator('.day-drop-hover').first().waitFor();
 await snap(p,'上海-拖至第二天');await p.mouse.up();await version(p,t.version);
 await p.waitForFunction(()=>document.querySelector('.days [aria-pressed="true"]')?.dataset.id==='2');
 const moved=await read(p);assert.equal(moved.activities.find(a=>a.id==='sight0').day,2);
 await p.reload();await click(p,'mobile','plan');assert.deepEqual((await read(p)).activities,moved.activities);
 await click(p,'undo');await version(p,moved.version);assert.deepEqual((await read(p)).activities,t.activities);
 await click(p,'redo');await version(p,moved.version+1);assert.deepEqual((await read(p)).activities,moved.activities);
 return {move:'第1天 → 第2天',refresh:true,undo:true,redo:true};
}
async function exercise(city,config){
 const {ctx,p,initial}=await setup(city,config);
 const notes={city,entry:config.natural?'原话':config.drag?'拖动':'统筹多日',before:initial.activities.map(a=>[initial.place_refs[a.place].name,a.day,a.duration]),errors:[]};
 p.on('pageerror',err=>notes.errors.push(err.message));
 try{
 if(config.drag){
   Object.assign(notes,await checkDrag(p,initial));
   await p.getByRole('button',{name:'打开旅行助手'}).click();notes.prompts={};
   for(const scope of ['trip','day-1','day-2','day-3']){
     await p.locator('[data-chat-scope]').selectOption(scope);await p.waitForTimeout(180);
     notes.prompts[scope]=await p.locator('[data-chat-prompt]').allTextContents();
   }
   assert.equal(new Set(Object.values(notes.prompts).map(x=>x.join(' '))).size,4);
   await snap(p,'上海-空白日助手');
   return;
 }
 const res=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:195000});
 if(config.natural){
   await p.getByRole('button',{name:'打开旅行助手'}).click();await p.locator('[data-chat-scope]').selectOption('trip');
   await p.locator('.chat-compose input').fill('先把这几个景点收在了一起。帮我分到前两天，欢乐世界想玩尽兴，陈家祠第一天就去，只逛我设好的一个小时。第三天留白休息。酒店看明早去哪里方便。');
   await p.locator('.chat-compose [type=submit]').click();
 }else await click(p,'optimize-trip');
 const response=await res,cid=response.request().postDataJSON().conversation_id;assert.equal(response.status(),200);notes.question=response.request().postDataJSON().question;
 // The application persists completed messages. Reading IndexedDB also
 // exercises reloadability and avoids Chromium's transient response-body cache.
 let result;const deadline=Date.now()+200000;
 while(!result&&Date.now()<deadline){
   result=await p.evaluate(async id=>{
   const {threadsFor}=await import('/demo/assistant-memory.js');
   const l=JSON.parse(localStorage.getItem('manxing-trips-v2')),t=(await threadsFor(l.active_id)).find(t=>t.id===id);
   return t?.status==='interrupted'?{ok:false,events:t.events.slice(-2),ui:document.querySelector('.place-chat-status')?.innerText}:
     t?.status==='idle'&&!!t.messages.at(-1)?.task?{ok:true}:false;
   },cid);
   if(!result)await p.waitForTimeout(350);
 }
 if(!result?.ok){notes.failure=result||'等待回答超时';throw Error(JSON.stringify(notes.failure));}
 const message=await p.evaluate(async id=>{const {threadsFor}=await import('/demo/assistant-memory.js');const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));const t=(await threadsFor(l.active_id)).find(t=>t.id===id);return t.messages.at(-1);},cid);
 const prop=message.blocks?.find(b=>b.type==='proposal')?.proposal;
 notes.answer=message.content;notes.task=message.task;notes.usage=message.observability?.usage;notes.sources=message.sources;
 notes.trace=message.observability?.trace?.filter(e=>e.tool||e.stage==='visit_guide_evidence'||e.stage==='multi_day_review'||e.stage==='coordinator_validation'||e.role).map(e=>({tool:e.tool,role:e.role,stage:e.stage,status:e.status,query:e.input?.query,topics:e.input?.topics,milliseconds:e.milliseconds,estimates:e.estimates,issues:e.issues,fields:e.fields,days:e.days}));
 if(process.env.GUIDE_DIAGNOSTICS_DIR){
   await writeFile(join(process.env.GUIDE_DIAGNOSTICS_DIR,city+'-guide-rows.json'),JSON.stringify({suppliers:message.blocks.filter(b=>b.type==='supplier_advice').map(b=>[b.provider,b.text]),guide:message.observability.trace.find(t=>t.stage==='visit_guide_evidence')}));
 }
 notes.progress=await p.locator('.place-chat-status').innerText();
 notes.stays=message.blocks?.filter(b=>b.type==='overnight_choices').map(b=>({...b,choices:b.choices.map(c=>({...c,url:c.url?new URL(c.url).origin:undefined,place:c.place?.provider_id}))}));
 notes.after=prop?.after.map(a=>[a.name,a.day,a.duration,a.time]);notes.estimates=prop?.policy?.updates;
 console.log(city,JSON.stringify({answer:notes.answer,after:notes.after,usage:notes.usage,stays:notes.stays?.map(s=>s.choices.map(c=>[c.name,c.place]))}));
 assert.ok(prop,notes.answer+' '+notes.progress);
 assert.deepEqual(prop.next.activities.map(a=>a.id).sort(),initial.activities.map(a=>a.id).sort());
 assert.ok(prop.next.activities.some(a=>a.day===2));assert.equal((await read(p)).version,initial.version);
 assert.ok(prop.policy.updates.length,'必须获得有出处的时长');
 if(city==='成都'){
   assert.ok(prop.policy.updates.length>=3,'五站至少应核到大多数游览时长');
   assert.ok(prop.next.activities.find(a=>a.id==='sight4').duration>=120,'需要查到适用熊猫基地的游览时长');
 }
 if(city==='广州')assert.ok(prop.next.activities.find(a=>a.id==='sight0').duration>=360,'希望玩尽兴的主题乐园需有长时段依据');
 if(config.natural){assert.equal(prop.next.activities.find(a=>a.id==='sight1').duration,60);assert.equal(prop.next.activities.find(a=>a.id==='sight1').day,1);assert.equal(prop.next.activities.filter(a=>a.day===3).length,0);}
 await p.locator('.assistant-proposal').first().scrollIntoViewIfNeeded();await snap(p,city+'-跨日预览');
 await p.locator('.guide-durations summary').last().click();await p.locator('.guide-durations').scrollIntoViewIfNeeded();await snap(p,city+'-时长依据');
 await p.locator('[data-assistant-accept]').last().click();await version(p,initial.version);
 const saved=await read(p);assert.deepEqual(saved.activities,prop.next.activities);assert.ok(!saved.days[0].overnight_place);
 const hotel=p.locator('[data-assistant-shelf][data-night]').first();
 if(city==='成都')assert.ok(await hotel.count(),'需要至少一家核对过可以存入备选的酒店');
 if(await hotel.count()){
   await hotel.scrollIntoViewIfNeeded();await snap(p,city+'-衔接住宿');
   const night=Number(await hotel.getAttribute('data-night')),id='amap-'+await hotel.getAttribute('data-assistant-shelf');
   await hotel.click();await version(p,saved.version);const withHotel=await read(p);
   assert.ok(withHotel.days[night-1].candidates.stay.includes(id));assert.ok(!withHotel.days[night-1].overnight_place);notes.savedCandidate={night,id};
 }
 await p.reload();await click(p,'mobile','plan');const again=await read(p);assert.deepEqual(again.activities,saved.activities);notes.persisted=true;
 const dayTwo=saved.activities.filter(a=>a.day===2);
 await click(p,'day','2');
 await p.locator('[data-card="'+dayTwo[0].id+'"]').filter({visible:true}).first().waitFor();
 assert.deepEqual(await p.locator('[data-card]:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.card)),dayTwo.map(a=>a.id));
 await click(p,'mobile','map');
 for(const row of dayTwo)await p.locator('[data-place-id="'+row.place+'"].is-scheduled').first().waitFor({timeout:45000});
 if(notes.savedCandidate)assert.ok(!(await p.locator('[data-place-id="'+notes.savedCandidate.id+'"].is-scheduled').count()));
 notes.mapAndList=true;
 await click(p,'mobile','plan');
 if(notes.savedCandidate){await click(p,'undo');await version(p,again.version);}
 const current=await read(p);await click(p,'undo');await version(p,current.version);assert.deepEqual((await read(p)).activities,initial.activities);
 await click(p,'redo');await version(p,current.version+1);assert.deepEqual((await read(p)).activities,saved.activities);notes.undo=true;notes.redo=true;
 }finally{
 if(dir)await writeFile(join(dir,city+'-results.json'),JSON.stringify(notes,null,2));
 await ctx.close();
 }
}
try{
 for(const [city,config] of Object.entries(cases))if(!process.env.CASE_CITY||process.env.CASE_CITY===city)await exercise(city,config);
}finally{await browser.close();}
