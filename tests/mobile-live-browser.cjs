// Uses the account's real AMap quota. No page/API response fixtures are injected.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const directory = 'qa/mobile-today';
const tripDate = process.env.LIVE_TRIP_DATE || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
const stamp = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
(async () => {
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  const errors = [], routes = [], poiResponses = [], checks = [];
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    page.on('response', async response => {
      const url = new URL(response.url());
      if (url.pathname.startsWith('/api/places/')) poiResponses.push({ path: url.pathname, status: response.status() });
      if (url.pathname === '/api/routes') routes.push({ mode: url.searchParams.get('mode'), status: response.status() });
    });
    const snapshot = () => page.evaluate(async () => {
      const { schedule } = await import('/demo/core.js');
      const library = JSON.parse(localStorage.getItem('manxing-trips-v2')), state = library.trips[library.active_id];
      return { state, rows: schedule(state, 1).map(a => ({ id: a.id, start: a.start, end: a.end, duration: a.duration, mode: a.leg?.resolved_mode, minutes: a.leg?.minutes, status: a.leg?.status })) };
    });
    const ready = () => page.waitForFunction(() => /交通已更新|部分交通未确定|晚于|超出/.test(document.querySelector('#route-message')?.textContent || ''), null, { timeout: 70000 });
    const changed = v => page.waitForFunction(v => { const l = JSON.parse(localStorage.getItem('manxing-trips-v2')); return l.trips[l.active_id].version > v; }, v, { timeout: 70000 });
    await page.goto(base);
    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('button', { name: '新建行程', exact: true }).click();
    await page.locator('[name="city"]').fill('杭州');
    await page.locator('[name="startDate"]').fill(tripDate);
    await page.locator('[name="endDate"]').fill(tripDate);
    await page.locator('#new-trip-form summary').click();
    await page.locator('[name="dayEnd"]').fill('23:59');
    await page.locator('[name="lastDayEnd"]').fill('23:59');
    await page.locator('[form="new-trip-form"]').click();
    for (const [query, providerId] of [['西湖', 'B023B13L9M'], ['灵隐寺', 'B023B02842'], ['雷峰塔', 'B023B09LKR']]) {
      await page.getByRole('button', { name: '地点', exact: true }).click();
      await page.locator('#search').fill(query);
      const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/places/search');
      await page.locator('#search-form button[type="submit"]').click();
      assert.equal((await response).status(), 200);
      const item = page.locator(`[data-place="amap-${providerId}"]`);
      await item.waitFor({ timeout: 20000 });
      await item.locator('.place-info').click();
      await page.locator('.detail-facts').waitFor();
      assert.match(await page.locator('#modal').innerText(), /杭州/);
      await page.locator('#modal [data-action="add"]').click();
      await page.locator('[form="add-form"]').click();
      await page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 70000 });
      await page.getByRole('button', { name: '查看第 1 天' }).click(); await ready();
      console.log('real UI: searched, inspected and added ' + query);
    }
    let before = await snapshot();
    assert.ok(before.rows.every(a => a.start !== null), JSON.stringify(before.rows));
    assert.ok(routes.every(r => r.mode === 'walking' && r.status === 200));
    assert.equal(await page.locator('[data-leg] .directions').count(), 2);
    assert.equal(await page.locator('[data-action="route-choice"]').count(), 0);
    checks.push('actual POI search/detail/manual assignment and real walking routes reach the new mobile UI');
    await page.screenshot({ path: `${directory}/real-hangzhou-today.png` });
    const second = before.rows[1].id, leg = page.locator(`[data-leg="${second}"]`);
    await leg.locator('summary').click();
    await page.waitForFunction(() => !!document.querySelector('.transport-menu[open] .transport-options')?.style.top);
    await page.screenshot({ path: `${directory}/real-transport-menu.png` });
    await leg.locator('[data-mode="driving"]').click(); await changed(before.state.version); await ready();
    let driving = await snapshot(); assert.equal(driving.rows[1].mode, 'driving'); assert.ok(driving.rows[1].minutes > 0);
    const navigation = new URL(await leg.locator('.directions').getAttribute('href'));
    assert.match(navigation.searchParams.get('from'), /西湖/); assert.match(navigation.searchParams.get('to'), /灵隐/);
    assert.equal(navigation.searchParams.get('mode'), 'car'); assert.equal(navigation.searchParams.get('callnative'), '1');
    await leg.locator('summary').click(); await leg.locator('[data-mode="transit"]').click(); await changed(driving.state.version); await ready();
    const transit = await snapshot(); assert.equal(transit.rows[1].mode, 'transit'); assert.ok(transit.rows[1].minutes > 0);
    checks.push('manual driving and public transit use real route results; named AMap URI includes phone handoff flag');
    await page.locator(`[data-card="${second}"] .time-range`).click();
    await page.locator('#time-form [name="end_time"]').fill(stamp(transit.rows[1].end + 30));
    await page.screenshot({ path: `${directory}/real-time-editor.png` });
    await page.locator('[form="time-form"]').click(); await changed(transit.state.version); await ready();
    const edited = await snapshot(); assert.equal(edited.state.activities[1].duration, 90);
    assert.ok(edited.rows[2].start > transit.rows[2].start);
    await page.reload(); await page.locator('.bottom-nav [data-id="plan"]').click(); await ready(); assert.deepEqual((await snapshot()).state, edited.state);
    await page.getByRole('button', { name: '撤回上次修改', exact: true }).click(); await ready();
    assert.equal((await snapshot()).state.activities[1].duration, 60);
    checks.push('real-route duration edits recalculate subsequent times, persist on reload, and undo restores duration');
    await page.getByRole('button', { name: '地图', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#map-host')?.dataset.status === 'ready', null, { timeout: 50000 });
    await page.waitForFunction(() => document.querySelectorAll('.amap-container .map-pin').length === 3, null, { timeout: 25000 });
    await page.waitForTimeout(9000);
    await page.screenshot({ path: `${directory}/real-map.png` });
    const mapPin = page.locator('.amap-container .map-pin').nth(1);
    await mapPin.click(); assert.equal(await mapPin.getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: '展开行程', exact: true }).click();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${directory}/real-map-expanded.png` });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    checks.push('actual AMap basemap/routes, selected markers and expandable mobile panel render together');
    assert.deepEqual(errors, []);
    const output = { checked_at: new Date().toISOString(), passed: true, mode: 'live AMap backend; isolated mobile browser', checks,
      poi_responses: poiResponses, route_responses: routes, before: before.rows, after: edited.rows, page_errors: errors,
      actual_phone_tested: false, actual_native_app_opened: false };
    fs.writeFileSync(`${directory}/live-result.json`, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).replace(/[a-f0-9]{32}|sk-[\w-]+/gi, '[redacted]')); process.exit(1); });
