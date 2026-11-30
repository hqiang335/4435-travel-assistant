import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4174', out=process.env.EVIDENCE_DIR;
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const records=[], errors=[];
if(out)await mkdir(out,{recursive:true});
const fixtures={
  杭州:{places:[['B0FFIMEKW0','杭州湖滨银泰in77'],['B023B05MJE','飞来峰'],['B0IA368WAJ','南宋御街'],['B023B09LTB','杭州植物园'],['B023B031YG','大华饭店'],['B023B09IGU','杭州西湖国宾馆']]},
  上海:{places:[['B00155FXB3','外滩'],['B0FFIFP90V','上海博物馆（东馆）'],['B00155MF55','上海豫园'],['B00150C4B6','上海科技馆'],['B00154DRA8','和平饭店']]},
  成都:{places:[['B001C8SBG2','成都博物馆'],['B001C7WE5S','成都大熊猫繁育研究基地'],['B001C7YCM4','宽窄巷子景区'],['B001C7WEYU','天府广场'],['B0FFGB5IKP','四川岷山饭店']]}
};
const click=(p,action,id='')=>p.locator('[data-action="'+action+'"]'+(id?'[data-id="'+id+'"]':'')).filter({visible:true}).first().click();
const snap=(p,file)=>out?p.screenshot({path:join(out,file+'.png'),animations:'disabled'}):null;
const read=p=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id];});
const version=(p,v)=>p.waitForFunction(v=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].version>v;},v,{timeout:80000});
function note(city,what,data){records.push({city,what,...data});console.log(city,what,JSON.stringify(data));}
async function setup(city,mobile,fixture=fixtures[city]){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:960},locale:'zh-CN',serviceWorkers:'block'});
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(city+': '+e.message));p.setDefaultTimeout(25000);
  await p.goto(base);
  const initial=await p.evaluate(async({city,places,preselect})=>{
    const {createTrip,placeReference}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
    const {setCandidate,setStay}=await import('/demo/day-shortlists.js');
    const t=createTrip({city,title:city+'双日路线体验',startDate:'2026-12-09',endDate:'2026-12-10',dayEnd:1320,lastDayEnd:1320});
    places.forEach(([provider_id,name],i)=>{const ref=placeReference({provider_id,name,city},city);t.place_refs[ref.id]=ref;
      if(i<4)t.activities.push({id:'visit'+i,day:i<2?1:2,place:ref.id,duration:45});else setCandidate(t,1,'stay',ref.id);
    });
    if(preselect)setStay(t,1,2,'amap-'+places[4][0]);
    writeSavedTrip(localStorage,t,null);return t;
  },{city,...fixture,preselect:city!=='杭州'});
  await p.reload();await click(p,'mobile','plan');await p.locator('.day-shelves').first().waitFor();
  return {ctx,p,initial};
}
async function turn(p,send){
  const pending=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/assistant'&&r.request().method()==='POST',{timeout:190000});
  await send();const response=await pending;assert.equal(response.status(),200);
  const cid=response.request().postDataJSON().conversation_id, deadline=Date.now()+180000;
  while(Date.now()<deadline){
    const stored=await p.evaluate(async id=>{
      const {threadsFor}=await import('/demo/assistant-memory.js');
      const active=JSON.parse(localStorage.getItem('manxing-trips-v2')).active_id;
      const t=(await threadsFor(active)).find(t=>t.id===id),m=t?.messages.at(-1);
      return t?.status==='interrupted'?{interrupted:true}:m?.role==='assistant'&&m.task&&!m.partial&&t.status==='idle'?
        {answer:m.content,task:m.task,blocks:m.blocks||[],observability:m.observability}:null;
    },cid);
    if(stored?.interrupted)throw Error('助手中断 '+(await p.locator('.place-chat-status').allTextContents()).join(' '));
    if(stored)return stored;
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  throw Error('等待当前对话保存结果超时');
}
const ask=(p,q)=>async()=>{await p.locator('.chat-compose textarea,.chat-compose input').first().fill(q);await p.locator('.chat-compose button[type=submit]').click();};
async function hangzhou(){
  const city='杭州',{ctx,p,initial}=await setup(city,false),hotel='amap-'+fixtures[city].places[4][0];
  assert.equal(await p.locator('[data-hotel-boundary]').count(),0);
  await click(p,'shelf-compare');
  await p.waitForFunction(()=>document.querySelectorAll('[data-hotel-compare] article').length===2,null,{timeout:85000});
  const hotelText=await p.locator('[data-hotel-compare]').innerText();assert.equal((hotelText.match(/两段合计/g)||[]).length,2,hotelText);
  note(city,'两家候选真实双向通勤',{text:hotelText});await snap(p,'01-hangzhou-hotel-comparison');
  await p.locator('#modal [data-action="shelf-night"][data-id="'+hotel+'"]').click();await p.locator('[form="shelf-night"]').click();await version(p,initial.version);
  await p.locator('[data-hotel-boundary="arrival"]').waitFor();await click(p,'shelf-lock-night',hotel);
  await p.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].days[0].overnight_locked;});
  const locked=await read(p);await click(p,'day','2');await p.locator('[data-hotel-boundary="departure"]').waitFor();await snap(p,'02-hangzhou-departure');
  await click(p,'mobile','map');await p.locator('[data-place-id="'+hotel+'"].is-scheduled').first().waitFor({timeout:60000});
  await snap(p,'03-hangzhou-map');await click(p,'mobile','plan');await click(p,'day','1');
  const first=await turn(p,()=>click(p,'optimize-trip')),proposal=first.blocks.find(b=>b.type==='proposal')?.proposal;
  note(city,'多日调整',{answer:first.answer,operation:first.task.operation,comparison:proposal?.comparison,moved:proposal?.summary,usage:first.observability.usage});
  assert.equal(first.task.operation,'multi_day');assert.ok(proposal,first.answer);assert.deepEqual(proposal.next.days,locked.days);
  assert.ok(proposal.after.some(a=>a.day===2&&a.hotel_boundary==='departure'));await snap(p,'04-hangzhou-proposal');
  await p.locator('[data-assistant-accept]').last().click();await version(p,locked.version);
  const saved=await read(p);assert.deepEqual(saved.activities,proposal.next.activities);assert.ok(saved.accepted_proposals.includes(proposal.id));
  await p.reload();await click(p,'mobile','plan');await p.locator('.day-shelves').waitFor();assert.deepEqual((await read(p)).activities,saved.activities);
  await click(p,'undo');await version(p,saved.version);assert.deepEqual((await read(p)).activities,locked.activities);
  await click(p,'redo');await version(p,saved.version+1);assert.deepEqual((await read(p)).activities,saved.activities);
  note(city,'采纳、刷新、撤销、重做',{versions:[locked.version,saved.version,(await read(p)).version],hotel:saved.days[0].overnight_place});
  const again=await turn(p,()=>click(p,'optimize-trip'));note(city,'再次统筹',{answer:again.answer,proposal:again.blocks.some(b=>b.type==='proposal')});
  assert.deepEqual((await read(p)).activities,saved.activities);
  await p.locator('.chat-back').click();const single=await turn(p,()=>click(p,'optimize-day'));
  const singleNext=single.blocks.find(b=>b.type==='proposal')?.proposal.next||saved;
  assert.deepEqual(singleNext.activities.filter(a=>a.day===2),saved.activities.filter(a=>a.day===2));assert.deepEqual(singleNext.days,saved.days);
  note(city,'再次当天优化',{answer:single.answer,operation:single.task.operation});
  if(out)await writeFile(join(out,'hangzhou-trip.json'),JSON.stringify(initial,null,2));
  await ctx.close();
}
async function shanghai(){
  const city='上海',{ctx,p,initial}=await setup(city,true);await click(p,'day','2');
  await p.locator('[data-hotel-boundary="departure"]').waitFor();await click(p,'commitment','visit3');
  const form=p.locator('#commitment-form');
  await form.locator('[name=start]').fill('15:00');await form.locator('[name=end]').fill('16:30');await form.locator('[name=buffer]').fill('25');
  await snap(p,'05-shanghai-lock');await p.locator('[form="commitment-form"]').click();await version(p,initial.version);
  await click(p,'commitment','visit2');await form.locator('[name=kind]').selectOption('day');await p.locator('[form="commitment-form"]').click();await version(p,initial.version+1);
  await p.reload();await click(p,'mobile','plan');await click(p,'day','2');const current=await read(p);
  assert.equal(current.activities[3].fixed,900);assert.equal(current.activities[3].arrival_buffer,25);assert.equal(current.activities[2].day_pinned,true);
  await click(p,'commitment','visit3');assert.match(await p.locator('#modal').innerText(),/14:35/);await snap(p,'06-shanghai-buffer');await click(p,'close');
  const review=await turn(p,()=>click(p,'optimize-trip')),planned=review.blocks.find(b=>b.type==='proposal')?.proposal.next||current;
  assert.deepEqual(planned.activities.filter(a=>a.day===2).at(1),current.activities[3]);assert.equal(planned.activities.find(a=>a.id==='visit2').day,2);
  note(city,'移动端双锁、提前到达及优化',{fixed:'15:00–16:30',arriveBy:'14:35',answer:review.answer});
  await ctx.close();
}
async function chengdu(){
  const city='成都',{ctx,p}=await setup(city,false);
  await p.locator('[data-hotel-boundary="arrival"]').waitFor();
  await p.locator('#assistant-bubble,.assistant-bubble,[data-action="assistant"]').filter({visible:true}).first().click();
  const q='比较我第一晚的酒店：从当天最后一个景点过去要多久，第二天从酒店到第一站要多久？我该把通勤放晚上还是早上？';
  const result=await turn(p,ask(p,q));note(city,'自然语言比较住宿',{operation:result.task.operation,answer:result.answer});
  assert.equal(result.task.operation,'compare_stays');assert.match(result.answer,/岷山饭店/);assert.match(result.answer,/明早出发/);await snap(p,'07-chengdu-conversation');await ctx.close();
}
async function spokenConstraint(){
  const {ctx,p,initial}=await setup('上海',false);
  await p.getByRole('button',{name:'打开旅行助手'}).click();
  const question='请把这两天已经排好的景点按区域重新统筹，允许景点换天。外滩必须固定在第一天，保留原来45分钟的停留；其他景点都保留，也保留酒店。请给我可以接受的方案。';
  const result=await turn(p,ask(p,question));
  assert.equal(result.task.operation,'multi_day',result.answer);
  const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;assert.ok(proposal,result.answer);
  const pinned=proposal.next.activities.find(a=>a.id==='visit0');
  assert.equal(pinned.day,1);assert.equal(pinned.duration,45);assert.equal(pinned.day_pinned,true);
  await p.locator('[data-assistant-accept]').last().click();await version(p,initial.version);
  await p.reload();await click(p,'mobile','plan');assert.equal((await read(p)).activities.find(a=>a.id==='visit0').day_pinned,true);
  await snap(p,'09-shanghai-spoken-date');
  note('上海','原话固定日期，接受并刷新',{question,operation:result.task.operation,place:'外滩',day:pinned.day,minutes:pinned.duration,summary:proposal.summary});
  await ctx.close();
}
async function bookedTrain(){
  const city='杭州',places=fixtures[city].places.slice();places[2]=['B023B08WDR','杭州东站'];
  const {ctx,p,initial}=await setup(city,true,{places});await click(p,'day','2');await click(p,'commitment','visit2');
  const form=p.locator('#commitment-form');
  await form.locator('[name=start]').fill('09:10');await form.locator('[name=end]').fill('09:10');await form.locator('[name=buffer]').fill('25');
  await p.locator('[form="commitment-form"]').click();await version(p,initial.version);
  await click(p,'day','1');await click(p,'shelf-night','amap-'+places[4][0]);
  await p.locator('#shelf-night [name=booked]').check();await p.locator('[form="shelf-night"]').click();await version(p,initial.version+1);
  await click(p,'day','2');await p.locator('[data-card="visit2"] .booking-conflict').filter({hasText:'赶不上'}).waitFor({timeout:80000});
  const state=await read(p);assert.equal(state.activities[2].duration,0);assert.equal(state.activities[2].fixed,550);
  assert.ok(state.days[0].overnight_locked);await p.locator('[data-card="visit2"]').scrollIntoViewIfNeeded();await snap(p,'08-hangzhou-train-conflict');
  note(city,'已订车次与已订住宿同时读回',{station:places[2][1],start:'09:00',train:'09:10',arriveBy:'08:45',warning:await p.locator('[data-card="visit2"] .booking-conflict').innerText()});
  await ctx.close();
}
try{
  for(const [key,run] of [['杭州',hangzhou],['上海',shanghai],['成都',chengdu],['杭州车站',bookedTrain],['上海原话',spokenConstraint]]){
    if(process.env.CASE_CITY&&key!==process.env.CASE_CITY)continue;
    try{await run();}catch(e){errors.push(key+': '+e.message);console.error(key,e.message);}
  }
}finally{if(out)await writeFile(join(out,'browser-results'+(process.env.CASE_CITY?'-'+process.env.CASE_CITY:'')+'.json'),JSON.stringify({records,errors},null,2));await browser.close();}
assert.deepEqual(errors,[]);
