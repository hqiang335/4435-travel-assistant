import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const base=process.env.DEMO_URL||'http://127.0.0.1:4174',dir=process.env.EVIDENCE_DIR;
if(dir)await mkdir(dir,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
const ctx=await browser.newContext({viewport:{width:1120,height:850},locale:'zh-CN',serviceWorkers:'block'});
const p=await ctx.newPage();p.setDefaultTimeout(22000);
const report={turns:[],checks:[]};const errors=[];
p.on('pageerror',err=>errors.push(err.message));
p.on('request',r=>{if(r.url().endsWith('/api/assistant')){const i=r.postDataJSON();report.turns.push({question:i.question,active:i.memory.items.map(i=>[i.scope.type,i.text])});}});
const check=(flag,name)=>{assert.ok(flag,name);report.checks.push(name);console.log(name);};
const snap=name=>dir?p.screenshot({path:join(dir,name+'.png'),animations:'disabled'}):Promise.resolve();
const click=action=>p.locator('[data-action="'+action+'"]:visible').first().click();
const today=()=>p.locator('[data-action="mobile"][data-id="plan"]:visible').first().click();
const close=async()=>{await click('close');await p.locator('#modal').waitFor({state:'hidden'});};
const editor=p.locator('#modal .preference-editor');
const tab=scope=>editor.locator('[data-pref-scope="'+scope+'"]').click();
async function say(text){
  const field=p.locator('.travel-chat:not([inert]) .chat-compose input');
  await field.fill(text);await field.press('Enter');
  await p.waitForFunction(question=>{
    const drawer=document.querySelector('.travel-chat:not([inert])');
    const user=Array.from(drawer?.querySelectorAll('article.user')||[]).at(-1);
    if(user?.querySelector('p')?.textContent!==question||drawer.querySelector('[data-chat-stop]'))return false;
    return user.nextElementSibling?.matches('article.assistant')||drawer.querySelector('[data-chat-retry]');
  },text,{timeout:170000});
  if(await p.locator('[data-chat-retry]').count())throw Error(await p.locator('.place-chat-status').innerText());
  const answer=await p.locator('article.assistant').last().innerText();console.log('回复',answer.slice(0,200));return answer;
}
async function editRow(text,next){
  const li=editor.locator('li').filter({hasText:text}).first();
  await li.locator('[data-pref-edit]').click();await editor.locator('textarea').fill(next);await editor.getByRole('button',{name:'保存修改'}).click();
  await editor.locator('li').filter({hasText:next}).waitFor();
}
async function add(text){await editor.locator('textarea').fill(text);await editor.locator('[type=submit]').click();await editor.locator('li').filter({hasText:text}).waitFor();}
async function switchTo(id){await click('trips');await p.locator('#modal [data-action="open-trip"][data-id="'+id+'"]').click();await p.locator('#modal').waitFor({state:'hidden'});}
try{
  await p.goto(base);
  const ids=await p.evaluate(async()=>{
    const {createTrip,placeReference}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js'),{searchPlaces}=await import('/demo/places-client.js');
    const create=title=>createTrip({title,city:'成都',startDate:'2026-12-10',endDate:'2026-12-11',dayEnd:1140,lastDayEnd:1140});
    const b=create('成都 · 周末独行'),a=create('成都 · 陪爸妈逛两天');
    for(const [i,name] of ['宽窄巷子景区','文殊院'].entries()){
      const data=await searchPlaces('成都',name),poi=data.candidates.find(r=>r.name===name);
      if(!poi)throw Error('缺少实际地点 '+name);
      const ref=placeReference(poi,'成都');a.place_refs[ref.id]=ref;
      a.activities.push({id:'visit'+i,day:i+1,place:ref.id,duration:90,duration_source:'manual',day_pinned:true});
    }
    writeSavedTrip(localStorage,b,null);writeSavedTrip(localStorage,a,null);
    return {a:a.id,b:b.id};
  });
  await p.reload();await p.getByRole('button',{name:'打开旅行助手'}).click();
  const receipt=await say('我平常旅行都优先坐地铁。这次陪爸妈，每天十点半以后再出发。帮我分别记一下。');
  check(receipt.includes('长期旅游偏好')&&receipt.includes('本次行程要求')&&receipt.includes('地铁'),'同一句的长期和本次条目独立保存');
  await snap('01-对话分别记住');
  await p.locator('[data-chat-memory]').click();
  const first=await editor.locator('.preference-list').innerText();
  check(/十点半|10[:点]30/.test(first)&&!first.includes('地铁'),'行程内显示本次出发要求');
  const startText=await editor.locator('li strong').first().innerText();await editRow(startText,'这趟上午 10:30 以后才出门');
  await add('这趟每天午后留一段休息时间');await editRow('午后','这趟每天午后休息半小时');
  await tab('global');await editor.locator('li').filter({hasText:'地铁'}).waitFor();
  check(!(await editor.locator('.preference-list').innerText()).includes('爸妈'),'长期条目未携带同行人');
  await add('住宿时喜欢安静的房间');await snap('02-长期偏好管理');await close();
  await p.locator('[data-chat-close]').click();
  await today();await click('trip-requirements');await editor.locator('li').filter({hasText:'半小时'}).waitFor();await snap('03-本次行程要求');await close();
  await p.reload();await p.getByRole('button',{name:'打开旅行助手'}).click();
  await p.locator('[data-chat-history]').click();await p.locator('[data-chat-new]').click();
  const list=await say('请把记住的这趟行程要求和长期旅游偏好列给我看看。');
  check(list.includes('地铁')&&list.includes('半小时')&&list.includes('安静'),'刷新并新建对话可读取手动和对话记录');
  await say('按我保存的出发时间帮我统筹两天，各天还是去原来的景点。不用找住宿。');
  const preview=p.locator('.assistant-proposal').last();await preview.waitFor();await preview.scrollIntoViewIfNeeded();await snap('04-统筹采用偏好');
  await preview.locator('[data-assistant-accept]').click();
  await p.waitForFunction(()=>document.querySelector('.assistant-proposal [data-assistant-accept]')?.textContent.includes('已保存'));
  const starts=await p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].days.map(d=>d.start);});
  check(starts.every(i=>i===630),'真实统筹接受后两天均在 10:30 开始');
  await p.locator('[data-chat-close]').click();await p.reload();await today();await p.locator('.stop-time').filter({hasText:'10:30'}).first().waitFor();
  await switchTo(ids.b);await today();await click('trip-requirements');
  await editor.locator('.preference-empty').waitFor();check(!(await editor.innerText()).includes('半小时'),'同城另一趟级别隔离');
  await tab('global');await editor.locator('li').filter({hasText:'安静'}).waitFor();await close();
  await p.getByRole('button',{name:'打开旅行助手'}).click();
  const only=await say('你现在记住了我哪些偏好和本次要求？');
  check(only.includes('安静')&&only.includes('地铁')&&!/爸妈|十点半|10:30|半小时/.test(only),'另一趟的实际回答只继承长期习惯');
  const forgot=await say('请忘掉长期偏好里关于安静房间的那条。');
  check(forgot.includes('已忘记')&&forgot.includes('安静'),'对话定向忘记长期条目');
  await p.locator('[data-chat-close]').click();await switchTo(ids.a);
  await p.setViewportSize({width:390,height:844});await click('more');await click('travel-preferences');
  await editor.locator('li').filter({hasText:'地铁'}).waitFor();check(!(await editor.locator('.preference-list').innerText()).includes('安静'),'长期删除同步回第一趟');
  await snap('05-手机更多长期偏好');
  const move=editor.locator('li').filter({hasText:'地铁'});await move.locator('[data-pref-edit]').click();
  await editor.locator('[name=destination]').selectOption('trip');await editor.getByRole('button',{name:'保存修改'}).click();await editor.locator('[data-pref-scope="trip"][aria-pressed="true"]').waitFor();
  await editor.locator('li').filter({hasText:'地铁'}).waitFor();await tab('global');await editor.locator('.preference-empty').waitFor();
  check(true,'手动将长期偏好移到本趟');
  await tab('trip');const row=editor.locator('li').filter({hasText:'半小时'});await row.locator('[data-pref-delete]').click();await row.locator('[data-pref-remove]').click();await row.waitFor({state:'detached'});
  check(true,'手动删除本次要求');
  await click('close');await p.locator('#modal[data-panel="more"]').waitFor();await close();
  await switchTo(ids.b);await p.getByRole('button',{name:'打开旅行助手'}).click();
  await say('还有一条长期偏好，我平常旅行吃素。请记住。');
  const corrected=await say('把刚才那条长期的饮食习惯改成吃蛋奶素，我可以吃鸡蛋和奶制品。');
  check(corrected.includes('长期旅游偏好')&&/蛋|奶/.test(corrected),'口语纠正长期饮食习惯');
  await p.locator('[data-chat-history]').click();await p.locator('[data-chat-new]').click();
  const meal=await say('成都宽窄巷子附近，推荐一家适合我口味的餐馆，给我店名和理由。');
  check(/素食|蛋奶素|蔬食|素餐|素斋/.test(meal),'新对话推荐餐馆实际沿用长期饮食习惯');
  const payload=report.turns.at(-1);check(payload?.active.filter(([scope,t])=>scope==='global'&&/素/.test(t)).length===1,'饮食纠正替换旧条目，旅行问题没有重复创建偏好');
  report.dining=await p.evaluate(async()=>{
    const {threadsFor}=await import('/demo/assistant-memory.js'),l=JSON.parse(localStorage.getItem('manxing-trips-v2'));
    const msg=(await threadsFor(l.active_id)).flatMap(t=>t.messages).findLast(m=>m.blocks?.some(b=>b.type==='venue_source'||b.type==='places'));
    return msg?{answer:msg.content.slice(0,450),providers:msg.blocks.filter(b=>b.type==='venue_source'||b.type==='supplier_advice').map(b=>b.provider),route:msg.observability?.route}:null;
  });
  await snap('06-饮食偏好用于新对话');
  check(!errors.length,'整个网页流程无运行时错误');
}finally{
  if(dir)await writeFile(join(dir,'browser-results.json'),JSON.stringify({...report,errors},null,2)+'\n');
  await browser.close();
}
