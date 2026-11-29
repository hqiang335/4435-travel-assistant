import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base=process.env.DEMO_URL || 'http://127.0.0.1:4173';
const evidence=process.env.EVIDENCE_DIR;
if(evidence)await mkdir(evidence,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const by=(p,name)=>p.getByRole('button',{name,exact:true});
const saved=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('manxing-trips-v2')));
const shot=async(p,name)=>{if(evidence)await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled'});};
const open=p=>by(p,'切换行程').click();
async function create(p,city,from,to=from) {
  if(await by(p,'开始一份旅行').isVisible())await by(p,'开始一份旅行').click();
  else {await open(p);await by(p,'新建行程').click();}
  const form=p.locator('#new-trip-form');
  await form.locator('[name=city]').fill(city);
  await form.locator('[name=startDate]').fill(from);
  await form.locator('[name=endDate]').fill(to);
  await by(p,'创建行程').click();
  await p.locator('#modal').waitFor({state:'hidden'});
  return (await saved(p)).active_id;
}
const badChrome=/试用示例地点|非真实地址|试试成都两日慢游|演示工具|模拟接口失败|交通时间为估算|地点与交通由高德提供|修改 v\d/;
try {
  for(const mobile of [false,true]) {
    const ctx=await browser.newContext({locale:'zh-CN',viewport:mobile?{width:375,height:812}:{width:1280,height:850},
      isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
    const p=await ctx.newPage(), errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(10000);
    await p.goto(base);await by(p,'开始一份旅行').waitFor();assert.doesNotMatch(await p.locator('body').innerText(),badChrome);
    const a=await create(p,'杭州','2026-12-01'),b=await create(p,'杭州','2026-12-03','2026-12-05');
    const c=await create(p,'北京','2026-12-31','2027-01-02');
    assert.doesNotMatch(await p.locator('.today-page').innerText(),badChrome);
    assert.equal(await p.locator('#route-status,.today-page .plan-bottom').count(),0);
    if(!mobile)await shot(p,'desktop-today');
    await by(p,'更多操作').click();assert.doesNotMatch(await p.locator('#modal').innerText(),badChrome);
    await by(p,'关闭弹窗').click();await p.locator('#modal').waitFor({state:'hidden'});
    await p.route('**/api/places/search?*',r=>r.fulfill({json:{ok:true,candidates:[]}}));
    for(const [kind,q] of [['stay','海底捞'],['meal','未收录的店名']]){
      await p.locator('.shelf-add[data-kind="'+kind+'"]').click();
      assert.equal(await p.locator('#modal .shelf-choice,#modal details').count(),0);
      await p.locator('#shelf-search input').fill(q);await by(p,'搜索').click();
      await p.locator('.shelf-results').getByText('没有找到', {exact:false}).waitFor();
      assert.doesNotMatch(await p.locator('#modal').innerText(),badChrome);
      assert.equal(await p.locator('.shelf-choice').count(),0);
      if(kind==='stay'&&mobile)await shot(p,'mobile-empty-search');
      await by(p,'关闭弹窗').click();await p.locator('#modal').waitFor({state:'hidden'});
    }
    await open(p);assert.equal(await p.locator('.library-open').count(),3);
    const dates=await p.locator('.library-meta').allTextContents();
    assert.ok(dates.some(s=>s.includes('12月1日 · 0 站')));
    assert.ok(dates.some(s=>s.includes('12月3日至12月5日')));
    assert.ok(dates.some(s=>s.includes('2026年12月31日至2027年1月2日')));
    assert.ok((await p.locator('.library-title strong').allTextContents()).every(title=>!title.includes('天行程')));
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await shot(p,mobile?'mobile-library':'desktop-library');
    await p.locator('[data-remove-trip="'+a+'"]').click();await by(p,'取消').click();assert.equal(await p.locator('.library-open').count(),3);
    await by(p,'批量管理').click();await by(p,'全选').click();assert.equal(await p.locator('.library-rows :checked').count(),3);
    await by(p,'取消全选').click();assert.equal(await p.locator('[data-delete-selection]').isDisabled(),true);
    await p.locator('.library-rows input[value="'+b+'"]').check();
    await p.locator('.library-rows input[value="'+c+'"]').check();
    await shot(p,mobile?'mobile-selection':'desktop-selection');
    await p.locator('[data-delete-selection]').click();assert.equal(await p.locator('.library-confirm-list li').count(),2);
    await by(p,'取消').click();assert.equal(await p.locator('.library-rows :checked').count(),2);
    const other=await ctx.newPage();await other.goto(base);await by(other,'切换行程').waitFor();
    await p.locator('[data-delete-selection]').click();await by(p,'确认删除').click();
    await p.locator('.library-open').waitFor();assert.equal(await p.locator('.library-open').count(),1);
    await other.waitForFunction(()=>document.querySelector('.trip-switch')?.textContent.includes('杭州'));
    const library=await saved(p);assert.deepEqual(Object.keys(library.trips),[a]);assert.equal(library.active_id,a);
    await p.reload();await open(p);assert.equal(await p.locator('.library-open').count(),1);
    await p.locator('[data-remove-trip="'+a+'"]').click();await by(p,'确认删除').click();
    await by(p,'开始一份旅行').waitFor();await by(other,'开始一份旅行').waitFor();
    await p.reload();await by(p,'开始一份旅行').waitFor();assert.equal((await saved(p)).active_id,null);
    const fresh=await create(p,'苏州','2026-12-07');assert.deepEqual(Object.keys((await saved(p)).trips),[fresh]);
    if(mobile){
      await p.evaluate(async()=>{
        const {createTrip}=await import('/demo/trip.js'),{writeSavedTrip}=await import('/demo/trip-store.js');
        for(let i=1;i<=14;i++){
          const date='2026-12-'+String(i).padStart(2,'0');
          writeSavedTrip(localStorage,createTrip({city:'杭州',startDate:date,endDate:date,title:i===1?'周末散步':undefined}),null);
        }
      });
      await p.reload();await open(p);
      const custom=p.locator('.library-open').filter({hasText:'周末散步'});
      assert.match(await custom.innerText(),/杭州 · 12月1日/);assert.equal(await p.locator('.library-open').count(),15);
      await p.locator('[data-remove-trip="'+fresh+'"]').scrollIntoViewIfNeeded();
      await p.locator('[data-remove-trip="'+fresh+'"]').click();await by(p,'取消').click();
      assert.ok(await p.locator('.dialog-body').evaluate(n=>n.scrollTop>0));
      const toolbar=await p.locator('.library-head').boundingBox(),body=await p.locator('.dialog-body').boundingBox();
      assert.ok(toolbar.y>=body.y-6);await by(p,'批量管理').click();await by(p,'全选').click();
      assert.equal(await p.locator('.library-rows :checked').count(),15);
    }
    assert.deepEqual(errors,[]);await ctx.close();
    console.log(mobile?'手机视口通过':'桌面通过','日期、正式入口、零结果、单删和批量确认、跨页切换、空库刷新及再次新建');
  }
} finally {await browser.close();}
