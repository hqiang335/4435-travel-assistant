import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createTrip, placeReference} from '../public/demo/trip.js';
import {handlePlaceRequest} from '../lib/place-service.mjs';
import {handleRouteRequest} from '../lib/route-service.mjs';
import {fixtureMap} from './fixtures/conversation-trip.mjs';

const {chromium} = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4176';
const out = process.env.EVIDENCE_DIR;
if (out) await mkdir(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome'});
const date = offset => new Date(Date.now() + (offset * 24 + 8) * 3600000).toISOString().slice(0,10);
const [today, tomorrow, third] = [0,1,2].map(date);
const places = [
  {id:'BTESTCAMP1', name:'香港科技大学(广州)', adname:'南沙区', location:'113.61060,22.73930', typecode:'141201'},
  {id:'BTESTPARK2', name:'广州长隆旅游度假区', adname:'番禺区', location:'113.32024,23.00442', typecode:'110000'},
].map(p => ({...p, cityname:'广州市', citycode:'020', type:'旅游景点', address:p.adname, photos:[]}));
const report = {checks:[], weather:[], screenshots:[], itinerary:'Isolated sample trip and map responses'};
const errors = [];

function sampleTrip(multipleDays) {
  const trip = createTrip({city:'广州', startDate:multipleDays ? today : tomorrow, endDate:multipleDays ? third : tomorrow});
  for (const [i, place] of places.entries()) {
    const ref = placeReference({provider_id:place.id, name:place.name, city:trip.city});
    trip.place_refs[ref.id] = ref;
    const stop = {id:'stop' + i, place:ref.id, day:multipleDays ? 2 : 1, planned_start:i ? 15*60+38 : 9*60, duration:i ? 120 : 60};
    trip.activities.push(stop);
    if (multipleDays && i === 0) trip.activities.unshift({...stop, id:'morning', day:1});
  }
  return trip;
}

function fixtureForecast(day, district) {
  const first = day === today ? 10 : 0;
  const hours = Array.from({length:24-first}, (_,i) => ({
    time:day + 'T' + String(i+first).padStart(2,'0') + ':00:00+08:00', code:'101', text:'多云',
    temperature_c:district === '番禺区' ? 25 : 22, probability:0, precipitation_mm:0,
  }));
  return {ok:true,status:first ? 'partial' : 'ok',hours,location:{name:district||'广州',scope:district?'district':'city'},
    fetched_at:new Date().toISOString(), expires_at:new Date(Date.now()+3600000).toISOString(),source:{attributions:['https://www.qweather.com/']}};
}

async function session({width, height, live=false, multipleDays=false}) {
  const ctx = await browser.newContext({viewport:{width,height}, isMobile:width<600, hasTouch:width<600,
    locale:'zh-CN', timezoneId:'Asia/Shanghai', serviceWorkers:'block'});
  const requests = [], responses = new Map();
  const amap = fixtureMap([], places), mapEnv = {AMAP_WEB_SERVICE_KEY:'fixture'};
  await ctx.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== new URL(base).origin || url.pathname.startsWith('/_AMapService')) return route.abort();
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/weather') {
      const params = url.searchParams, district = params.get('district') || '', day = params.get('date');
      requests.push(Object.fromEntries(params));
      if (live) {
        const response = await route.fetch();
        responses.set(day+district, await response.json());
        return route.fulfill({response});
      }
      return route.fulfill({json:fixtureForecast(day,district)});
    }
    const request = new Request(req.url(),{method:req.method(),headers:req.headers(),...(req.postData()?{body:req.postData()}:{})});
    const response = url.pathname === '/api/map-config' ? Response.json({enabled:false}) :
      await handlePlaceRequest(request,mapEnv,amap) || await handleRouteRequest(request,mapEnv,amap) || Response.json({ok:false});
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(live ? 45000 : 10000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base);
  await page.evaluate(async trip => (await import('/demo/trip-store.js')).writeSavedTrip(localStorage,trip,null), sampleTrip(multipleDays));
  await page.reload();
  await page.locator('.bottom-nav').waitFor();
  return {ctx,page,requests,responses};
}

const panel = p => p.locator('#weather-panel[open]');
const hours = p => panel(p).locator('.weather-hours');
const active = p => panel(p).locator('.is-planned time').allTextContents();
async function open(p) { await p.locator('[data-action=weather-open]:visible').first().click(); }
async function waitDay(p, day) { await panel(p).locator('.weather-hours[data-date="'+day+'"] article').first().waitFor(); }
async function shot(p, name, full=false) {
  if (!out) return;
  await p.evaluate(() => document.fonts.ready);
  await (full?p:panel(p)).screenshot({path:join(out,name+'.png'),animations:'disabled'});
  report.screenshots.push(name+'.png');
}
async function fits(p) {
  const geometry = await panel(p).evaluate(node => {
    const box = node.getBoundingClientRect(), list = node.querySelector('.weather-hours').getBoundingClientRect();
    const footer = node.querySelector('footer').getBoundingClientRect();
    return {inside:box.left>=0 && box.right<=innerWidth+1 && box.top>=0 && box.bottom<=innerHeight+1,
      visible:list.top>=box.top && list.bottom<=box.bottom+1 && footer.bottom<=box.bottom+1 && box.bottom-footer.bottom<15,
      contentScroll:node.querySelector('.weather-content').scrollHeight-node.querySelector('.weather-content').clientHeight};
  });
  assert.ok(geometry.inside && geometry.visible && geometry.contentScroll<=1, JSON.stringify(geometry));
}

try {
  const {ctx,page:p,requests} = await session({width:1440,height:900,multipleDays:true});
  await open(p);await waitDay(p,today);
  assert.equal(await hours(p).locator('article').count(),14);
  assert.deepEqual(await active(p),[]);
  await panel(p).getByText('南沙区',{exact:false}).first().waitFor();
  assert.equal(await panel(p).locator('.weather-regions').count(),0);
  assert.equal(await panel(p).locator('.weather-status').count(),1);
  await fits(p);
  await shot(p,'elapsed');
  await panel(p).locator('[data-action=weather-day][data-id="2"]').click();await waitDay(p,tomorrow);
  await panel(p).getByRole('button',{name:'番禺区',exact:true}).click();await waitDay(p,tomorrow);
  assert.deepEqual(await panel(p).locator('.weather-regions button').allTextContents(),['南沙区','番禺区']);
  assert.deepEqual(await active(p),['15:00','16:00','17:00']);
  assert.doesNotMatch(await panel(p).innerText(),/长隆|科技大学|地点天气|查看可用小时|数据说明/);
  const firstOffset = await hours(p).evaluate(el=>el.querySelector('.is-planned').getBoundingClientRect().left-el.getBoundingClientRect().left);
  assert.ok(Math.abs(firstOffset)<2);
  await panel(p).getByRole('button',{name:'查看更早的小时'}).click();
  const scroll = await hours(p).evaluate(el=>el.scrollLeft);
  await panel(p).getByRole('button',{name:'刷新',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('#weather-panel [data-action=weather-refresh]') && !document.querySelector('#weather-panel [data-action=weather-cancel]'));
  assert.equal(await hours(p).evaluate(el=>el.scrollLeft),scroll);
  assert.equal(await p.locator(':focus').getAttribute('data-action'),'weather-refresh');
  await panel(p).locator('[data-action=weather-day][data-id="3"]').click();await waitDay(p,third);
  assert.equal(await hours(p).locator('article').count(),24);
  assert.equal(await panel(p).locator('.weather-regions, .weather-status, .weather-legend').count(),0);
  assert.deepEqual(await active(p),[]);
  await panel(p).getByRole('button',{name:'关闭天气'}).click();
  await p.locator('#weather-panel').waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.activeElement?.dataset.action==='weather-open');
  assert.ok(requests.every(q=>!q.place_id));
  report.checks.push('受控预报：活动已过时直接出现14小时，广州两区独立高亮，切换日期不串区，空行程直接出现24小时，刷新保留滚动与键盘焦点。');
  await ctx.close();

  const live = process.env.LIVE_WEATHER === '1';
  for (const viewport of [{width:1440,height:900},{width:390,height:844}]) {
    const {ctx,page,requests,responses} = await session({...viewport,live});
    const desktop = viewport.width>600;
    if (desktop) {
      await page.locator('.bottom-nav [data-id=map]').click();
      await page.locator('.map-sheet [data-card="stop1"] .stop-pick').click();
    }
    await open(page);
    const region = name => panel(page).getByRole('button',{name,exact:true});
    const selected = desktop ? '番禺区' : '南沙区';
    await panel(page).locator('[data-action=weather-region][aria-pressed=true]').filter({hasText:selected}).waitFor();
    for (const district of [selected, desktop?'南沙区':'番禺区']) {
      await region(district).click();await waitDay(page,tomorrow);
      assert.deepEqual(await active(page),district==='番禺区'?['15:00','16:00','17:00']:['09:00']);
      if (live) {
        const d = responses.get(tomorrow+district);
        assert.equal(d?.location.scope,'district');assert.equal(d.location.name,district);
        const cards = hours(page).locator('article');
        assert.equal(await cards.count(),d.hours.length);
        assert.deepEqual(await cards.locator('strong').allTextContents(),d.hours.map(h=>h.temperature_c==null?'—':Math.round(h.temperature_c)+'°'));
        assert.deepEqual(await cards.locator('.weather-condition').allTextContents(),d.hours.map(h=>h.text||'—'));
        assert.equal(await panel(page).getByRole('link',{name:'和风天气'}).getAttribute('href'),d.source.attributions[0]);
        report.weather.push({width:viewport.width, date:tomorrow, district, hours:d.hours.length, origin:d.source.provider, fetched_at:d.fetched_at});
      }
      await fits(page);
      if (district==='番禺区') await shot(page,desktop?'desktop-panyu':'mobile-panyu',!desktop);
    }
    if (!desktop) {
      const timeline = hours(page), before = await timeline.evaluate(el=>el.scrollLeft);
      const box = await timeline.boundingBox(), touch = await ctx.newCDPSession(page);
      const y = box.y + box.height / 2, x = fraction => box.x + box.width * fraction;
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x(.9),y}]});
      for (const fraction of [.75,.6,.45,.3,.15]) await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x(fraction),y}]});
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await page.waitForFunction(start=>document.querySelector('.weather-hours').scrollLeft>start+30,before);
      await page.setViewportSize({width:320,height:650});await fits(page);
      report.checks.push('390px 模拟触屏可横滑到更晚小时，320px 宽度可完整看到预报与页脚。');
    }
    assert.ok(requests.every(q=>!q.place_id));
    report.checks.push((live?'真实和风预报':'受控预报')+'，'+viewport.width+'px，打开天气自动选中'+selected+'，两个区均可直接点击，时间、天气及行程标记正确。');
    await ctx.close();
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify(report,null,2));
  if (out) await writeFile(join(out,'checks.json'),JSON.stringify(report,null,2)+'\n');
} finally { await browser.close(); }
