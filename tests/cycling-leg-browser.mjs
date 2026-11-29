import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium, devices} = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4173';
const out = process.env.EVIDENCE_DIR;
const browser = await chromium.launch({channel:'chrome', headless:true});
if (out) await mkdir(out, {recursive:true});

async function ready(page) {
  await page.getByRole('button', {name:'今日', exact:true}).first().click();
  await page.waitForFunction(() => /交通已更新/.test(document.querySelector('#route-message')?.textContent), null, {timeout:60000});
}
async function saved(page) {
  return page.evaluate(async () => {
    const {openLibrary} = await import('/demo/trip-store.js');
    const {schedule} = await import('/demo/core.js');
    const {state} = openLibrary(localStorage);
    const rows = schedule(state,1).map(({start,end,leg}) => ({start,end,minutes:leg?.minutes,mode:leg?.resolved_mode,
      meters:leg?.distance_m,pieces:leg?.polylines?.length,api:leg?.source?.api,preference:leg?.preference}));
    return {activities:state.activities, rows};
  });
}
async function screenshot(page, name) {
  if (out) await page.screenshot({path:join(out, name + '.png'), animations:'disabled'});
}
async function exercise(device) {
  const mobile = device === 'phone';
  const context = await browser.newContext({...(mobile ? devices['iPhone 13'] : {viewport:{width:1280,height:920}}),
    locale:'zh-CN', serviceWorkers:'block'});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(base);
    await page.evaluate(async () => {
      const {createTrip,placeReference} = await import('/demo/trip.js');
      const {writeSavedTrip} = await import('/demo/trip-store.js');
      const trip = createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-01'});
      const places = [['B001C7X8QA','人民公园'],['B001C7YCM4','宽窄巷子'],['B001C8RQLM','春熙路']];
      for (const [i,[provider_id,name]] of places.entries()) {
        const ref = placeReference({provider_id,name,city:trip.city});
        trip.place_refs[ref.id] = ref;
        trip.activities.push({id:'stop'+i,place:ref.id,day:1,duration:45,...(i===2 && {travel_mode:'walking',route_choice:0})});
      }
      writeSavedTrip(localStorage,trip,null);
    });
    await page.reload();
    await ready(page);
    const before = await saved(page);
    const leg = page.locator('.today-page [data-leg="stop1"]:visible').first();
    const summary = leg.locator('summary');
    await summary.click();
    const option = leg.getByRole('button',{name:'骑行',exact:true});
    await option.waitFor({state:'visible'});
    await screenshot(page, device+'-menu');
    const receipt = page.waitForResponse(r => {
      const url = new URL(r.url());
      return url.pathname === '/api/routes' && url.searchParams.get('mode') === 'cycling';
    });
    await option.click();
    const data = await (await receipt).json();
    assert.equal(data.status,'ok',data.message);
    await page.waitForFunction(() => /骑行 · 约/.test(document.querySelector('[data-leg="stop1"] summary')?.textContent));
    const after = await saved(page);
    const route = data.alternatives[0], selected = after.rows[1];
    assert.ok(route.polylines.length > 0 && route.polylines.every(p => p.mode === 'cycling'));
    assert.deepEqual([selected.mode, selected.minutes, selected.meters], ['cycling', route.minutes, route.distance_m]);
    assert.equal(selected.start, after.rows[0].end + route.minutes);
    assert.equal(after.rows[2].start, selected.end + after.rows[2].minutes);
    assert.deepEqual(after.activities[0], before.activities[0]);
    assert.deepEqual(after.activities[2], before.activities[2]);
    assert.deepEqual(after.activities[1], {...before.activities[1],travel_mode:'cycling',route_choice:0});
    await screenshot(page, device+'-cycling');
    if (mobile) {
      const link = new URL(await leg.getByRole('link').getAttribute('href'));
      assert.equal(link.searchParams.get('mode'),'ride');
      assert.equal(link.searchParams.get('callnative'),'1');
      assert.ok(link.searchParams.get('from').includes('人民公园'));
      assert.ok(link.searchParams.get('to').includes('宽窄巷子'));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    } else {
      await leg.getByRole('button',{name:'在行程地图查看骑行路线'}).click();
      await page.waitForFunction(() => document.querySelector('.amap-layer') && document.querySelectorAll('.map-pin').length >= 3, null, {timeout:45000});
      await page.waitForLoadState('networkidle', {timeout:12000}).catch(() => {});
      await screenshot(page,'desktop-map');
    }
    await page.reload();
    await ready(page);
    assert.deepEqual((await saved(page)).activities,after.activities);
    assert.match(await summary.innerText(),/骑行 · 约/);
    await page.getByRole('button',{name:'撤回上次修改'}).click();
    await page.waitForFunction(() => !document.querySelector('[data-leg="stop1"] summary')?.textContent.includes('骑行'));
    assert.deepEqual((await saved(page)).activities,before.activities);
    await page.getByRole('button',{name:'重做上次撤销'}).click();
    await page.waitForFunction(() => /骑行 · 约/.test(document.querySelector('[data-leg="stop1"] summary')?.textContent));
    assert.deepEqual((await saved(page)).activities,after.activities);
    if (!mobile) {
      await page.route('**/api/routes?**', handler => {
        const mode = new URL(handler.request().url()).searchParams.get('mode');
        if (mode !== 'cycling') return handler.continue();
        return handler.fulfill({json:{ok:true,status:'no_route',alternatives:[]}});
      });
      await page.reload();
      await page.getByRole('button',{name:'今日',exact:true}).first().click();
      await page.waitForFunction(() => /骑行 · 暂无耗时/.test(document.querySelector('[data-leg="stop1"] summary')?.textContent));
      await leg.getByRole('button',{name:'查看交通问题并重试'}).waitFor();
      const missing = await saved(page);
      assert.equal(missing.rows[1].minutes,null);
      assert.equal(missing.rows[2].start,null);
      assert.deepEqual(missing.activities,after.activities);
    }
    assert.deepEqual(errors,[]);
    console.log(device, JSON.stringify({api:selected.api, minutes:selected.minutes, meters:selected.meters, geometry:selected.pieces,
      originalArrival:before.rows[1].start, cyclingArrival:selected.start, nextArrival:after.rows[2].start}));
  } finally {
    await context.close();
  }
}
try {
  await exercise('desktop');
  await exercise('phone');
} finally {
  await browser.close();
}
