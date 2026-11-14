const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert=require('node:assert/strict');const fs=require('node:fs');
const base=process.env.DEMO_URL || 'http://127.0.0.1:4197';
const dir='docs/verification/e03/entry';
(async()=>{
 fs.mkdirSync(dir,{recursive:true});
 const browser=await chromium.launch({channel:'chrome',headless:true}); let lastPage;
 try {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN'});
  const p=lastPage=await context.newPage(), errors=[], checks=[];p.setDefaultTimeout(30000);
  p.on('pageerror',e=>errors.push(e.message.replace(/[a-f0-9]{32}/gi,'[redacted]')));
  const shot=name=>p.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});
  const saved=()=>p.evaluate(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l?.trips[l.active_id];});
  const create=async city=>{await p.locator('#new-trip-form [name=city]').fill(city);await p.getByRole('button',{name:'创建行程',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});};
  await p.goto(base);await p.getByRole('heading',{name:'下一站，想去哪？'}).waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem('manxing-trips-v2')),null);await shot('01-welcome');
  await p.getByRole('button',{name:'开始一份旅行'}).click();await create('成都');
  const initial=await saved();assert.equal(initial.route_source,'amap');assert.equal(initial.activities.length,0);assert.notEqual(initial.days[0].date,'2026-10-30');checks.push('fresh real trip');
  for(const [query,id] of [['鹤鸣茶社','B0FFH4YYGC'],['宽窄巷子','B001C7YCM4']]){
   await p.locator('.bottom-nav').getByRole('button',{name:'地点',exact:true}).click();
   await p.locator('#search').fill(query);await p.locator('#search-form button[type=submit]').click();
   await p.locator(`[data-place="amap-${id}"] .place-info`).click();
   await p.locator('#modal [data-action=add]').click();await p.locator('button[form=add-form]').click();
   await p.locator('#modal').waitFor({state:'hidden',timeout:65000});
  }
  await p.locator('.bottom-nav').getByRole('button',{name:'今日',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.transport-menu summary')?.textContent.includes('分钟'),null,{timeout:65000});
  assert.equal(await p.locator('.fixture-leg').count(),0);await shot('02-real-day1');
  const before=await saved();assert.equal(before.activities.length,2);
  await p.locator('.transport-menu summary').first().click();await shot('03-transport-menu');
  await p.locator('.transport-menu [data-mode=driving]').first().click();
  await p.waitForFunction(()=>{const l=JSON.parse(localStorage.getItem('manxing-trips-v2'));return l.trips[l.active_id].activities[1].travel_mode==='driving';},null,{timeout:65000});
  await p.reload();await p.locator('.bottom-nav').getByRole('button',{name:'今日',exact:true}).click();await p.locator('.transport-menu').waitFor();assert.equal((await saved()).activities[1].travel_mode,'driving');checks.push('real POI and transport persists after reload');
  await p.getByRole('button',{name:'更多操作',exact:true}).click();await p.getByRole('button',{name:'新建行程',exact:true}).click();await create('杭州');
  await p.getByRole('button',{name:'切换行程',exact:true}).click();await p.locator(`[data-action=open-trip][data-id="${before.id}"]`).click();
  assert.equal((await saved()).activities[1].travel_mode,'driving');checks.push('switch retains transport');
  await p.getByRole('button',{name:'更多操作',exact:true}).click();await p.locator('.more-tools summary').click();await p.getByRole('button',{name:'打开成都样例',exact:true}).click();await p.getByRole('button',{name:'打开演示样例',exact:true}).click();
  await p.locator('.sample-banner').waitFor();const sample=await saved();await shot('04-explicit-sample');
  await p.locator('[data-action=convert-sample]').click();
  await p.waitForFunction(()=>document.querySelector('[name="place-station"]')?.value?.startsWith('B'),null,{timeout:65000});
  for(const id of ['coffee','lunch','hotel'])await p.locator(`[name="place-${id}"]`).selectOption('skip');
  await shot('05-conversion-review');await p.getByRole('button',{name:'创建我的旅行',exact:true}).click();await p.locator('#modal').waitFor({state:'hidden'});
  const converted=await saved();assert.equal(converted.route_source,'amap');assert.ok(converted.activities.every(a=>!a.done&&!a.locked));assert.deepEqual(converted.paid,[]);
  assert.deepEqual(await p.evaluate(id=>JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[id],sample.id),sample);checks.push('reviewed conversion preserves source');
  await p.waitForTimeout(2000);await shot('06-converted');
  const libBefore=await p.evaluate(()=>localStorage.getItem('manxing-trips-v2'));
  const encoded=Buffer.from(JSON.stringify(before)).toString('base64');await p.goto(base+'/#plan='+encodeURIComponent(encoded));await p.reload();await p.locator('.read-only').waitFor();
  assert.equal(await p.evaluate(()=>localStorage.getItem('manxing-trips-v2')),libBefore);checks.push('readonly share isolated');await shot('07-readonly');
  const recovery=await browser.newContext({viewport:{width:320,height:568}});const q=await recovery.newPage();await q.goto(base);await q.evaluate(()=>localStorage.setItem('manxing-trips-v2','corrupt'));await q.reload();await q.getByRole('heading',{name:'先找回你的行程'}).waitFor();assert.equal(await q.evaluate(()=>localStorage.getItem('manxing-trips-v2')),'corrupt');checks.push('corrupt data preserved');await q.screenshot({path:`${dir}/08-recovery-320.png`});await recovery.close();
  assert.deepEqual(errors,[]);fs.writeFileSync(`${dir}/results.json`,JSON.stringify({checks,errors,real_api:true,trip:before},null,2));console.log(JSON.stringify({checks,errors}));
 }catch(e){if(lastPage){await lastPage.screenshot({path:dir+'/failure.png'});fs.writeFileSync(dir+'/failure.txt',await lastPage.locator('body').innerText());}throw e;}finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
