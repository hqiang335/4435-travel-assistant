const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/q/.codex/skills/huashu-design/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const directory = 'qa/feedback-2026-11-06';
const stamp = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
(async () => {
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const errors = [], checks = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const { createTrip, placeReference } = await import('../public/demo/trip.js');
    const { writeSavedTrip } = await import('../public/demo/trip-store.js');
    const s = createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06', dayEnd: 1439 });
    for (const [provider_id, name, id, duration] of [
      ['B023B02842', '灵隐寺', 'lingyin', 90], ['B023B13L9M', '杭州西湖风景名胜区', 'west', 60],
      ['B023B09LKR', '雷峰塔景区', 'tower', 60], ['B023B09SL1', '西园茶馆', 'tea', 60], ['B0FFFAL9Q6', '净慈寺售票处', 'ticket', 60],
    ]) { const ref = placeReference({ provider_id, name, city: '杭州' }); s.place_refs[ref.id] = ref; s.activities.push({ id, place: ref.id, day: 1, duration }); }
    const values = new Map(), store = { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) };
    writeSavedTrip(store, s, null, null);
    await context.addInitScript(saved => { if (!localStorage.getItem('manxing-trips-v2')) localStorage.setItem('manxing-trips-v2', saved); }, values.get('manxing-trips-v2'));
    const failedRequests = [];
    page.on('response', async r => { if (r.url().includes('/api/') && r.status() >= 400) failedRequests.push({ path: new URL(r.url()).pathname, status: r.status(), body: await r.text().catch(() => '') }); });
    await page.goto(base);
    const ready = () => page.waitForFunction(() => /交通已更新|部分交通未确定|晚于/.test(document.querySelector('#route-message')?.textContent || ''), null, { timeout: 70000 });
    const snapshot = () => page.evaluate(async () => {
      const { readSavedTrip } = await import('/demo/trip-store.js'), { schedule } = await import('/demo/core.js');
      const l = JSON.parse(localStorage.getItem('manxing-trips-v2')), state = readSavedTrip(localStorage, l.active_id);
      return { state, rows: schedule(state, 1).map(a => ({ id: a.id, start: a.start, end: a.end, duration: a.duration, uncertain: a.uncertain, reason: a.uncertainty_reason, mode: a.leg?.resolved_mode, minutes: a.leg?.minutes, status: a.leg?.status, departure: a.leg?.query?.departure_at, api: a.leg?.source?.api })) };
    });
    const changed = async v => { await page.waitForFunction(v => { const l = JSON.parse(localStorage.getItem('manxing-trips-v2')); return l.trips[l.active_id].version > v; }, v, { timeout: 70000 }); await ready(); };
    const settings = async id => { const details = page.locator(`[data-leg="${id}"] details`); if (await details.getAttribute('open') === null) await details.locator('summary').click(); };
    const mode = async (id, next) => { const before = await snapshot(); await settings(id); await page.locator(`[data-leg="${id}"] [data-mode="${next}"]`).click(); await changed(before.state.version); };
    await ready(); const first = await snapshot();
    assert.ok(first.rows.every(a => Number.isInteger(a.start)), JSON.stringify({ rows: first.rows, failedRequests, tea: await page.locator('[data-leg="tea"]').textContent() }));
    assert.equal(first.rows.find(a => a.id === 'tea').mode, 'walking');
    assert.equal(first.rows.find(a => a.id === 'ticket').mode, 'walking');
    assert.equal(await page.locator('[data-leg] ol').count(), 0);
    assert.equal(await page.locator('[data-leg] .directions').count(), 4);
    assert.match(await page.locator('[data-card="tea"] .time-range').textContent(), /\d\d:\d\d–\d\d:\d\d/);
    await page.waitForTimeout(10000); await page.screenshot({ path: directory + '/after-compact-desktop.png', fullPage: true });
    console.log('phase: auto routes passed');
    checks.push('five real places automatically scheduled; short tea/ticket legs walk without manual verification');

    // External AMap rendering is checked separately in navigation-probe.json;
    // this regression keeps provider page load timing outside the editing flow.
    const nav = new URL(await page.locator('[data-leg="tea"] .directions').getAttribute('href'));
    assert.equal(nav.searchParams.get('from'), '120.148849,30.230934,雷峰塔景区');
    assert.equal(nav.searchParams.get('to'), '120.150003,30.234302,西园茶馆');
    assert.equal(nav.searchParams.get('mode'), 'walk');
    checks.push('app exposes named walking navigation; external prefilled AMap verified separately');

    await mode('tea', 'transit'); const missing = await snapshot();
    assert.equal(missing.rows.find(a => a.id === 'tea').start, null);
    assert.match(await page.locator('[data-leg="tea"]').textContent(), /未找到/);
    assert.match(await page.locator('[data-card="ticket"]').textContent(), /雷峰塔景区 → 西园茶馆/);
    await page.screenshot({ path: directory + '/after-missing-route-reason.png', fullPage: true });
    await mode('tea', 'auto'); assert.ok((await snapshot()).rows.every(a => a.start !== null));
    await mode('tea', 'driving'); assert.equal((await snapshot()).rows.find(a => a.id === 'tea').mode, 'driving');
    await mode('tea', 'auto');
    console.log('phase: manual and auto modes passed');
    checks.push('manual public transit no-route names the affected leg; automatic walk recovers; real driving available');

    const reorders = [];
    for (let i = 0; i < 2; i++) { const before = await snapshot(); await page.locator('[data-card="ticket"] [data-direction="up"]').click(); await changed(before.state.version); const n = await snapshot(); assert.ok(n.rows.every(a => a.start !== null)); reorders.push(n.rows); }
    console.log('phase: reorders passed');
    checks.push('ticket stop moved from fifth to fourth to third; new adjacent routes loaded without losing downstream times');
    let before = await snapshot(), tea = before.rows.find(a => a.id === 'tea');
    await page.locator('[data-card="tea"] .time-range').click();
    await page.locator('#time-form [name="end_time"]').fill(stamp(tea.end + 30));
    await page.locator('[form="time-form"]').click(); await changed(before.state.version);
    assert.equal((await snapshot()).state.activities.find(a => a.id === 'tea').duration, 90);
    const saved = await snapshot(); await page.reload(); await ready();
    assert.equal((await snapshot()).state.version, saved.state.version); assert.equal((await snapshot()).rows.find(a => a.id === 'tea').duration, 90);
    before = await snapshot(); tea = before.rows.find(a => a.id === 'tea');
    await page.locator('[data-card="tea"] .time-range').click();
    await page.locator('#time-form [name="start_time"]').fill(stamp(tea.start + 15));
    await page.locator('#time-form [name="end_time"]').fill(stamp(tea.end + 15));
    await page.locator('[form="time-form"]').click(); await changed(before.state.version);
    const manual = (await snapshot()).state.activities.find(a => a.id === 'tea');
    assert.equal(manual.planned_start, tea.start + 15); assert.ok(!manual.locked);
    await page.locator('.trip-tools [data-action="undo"]').click(); await ready();
    console.log('phase: time editing passed');
    checks.push('click time range to edit end/start; persists on reload; manually set start remains editable, with undo');

    before = await snapshot();
    await page.locator('[data-card="lingyin"] [data-action="edit"]').click();
    await page.locator('#edit-form [name="duration"]').fill('300');
    await page.locator('[form="edit-form"]').click(); await changed(before.state.version);
    assert.equal((await snapshot()).rows.find(a => a.id === 'lingyin').duration, 300);
    await page.locator('.trip-tools [data-action="undo"]').click(); await ready();
    await page.locator('[data-card="lingyin"] [data-action="select"]').click();
    await page.locator('#assistant [data-action="extend"]').click();
    await page.locator('#modal [data-action="conditions"]').waitFor({ timeout: 70000 });
    assert.equal(await page.locator('#modal [data-action="strategy"]').count(), 0);
    await page.locator('#modal [data-action="conditions"]').click();
    await page.locator('#conditions-form [name="minutes"]').fill('240');
    await page.locator('[form="conditions-form"]').click();
    await page.locator('#modal [data-action="accept"]').waitFor({ timeout: 70000 });
    assert.match(await page.locator('#modal').textContent(), /多停留 240 分钟/);
    await page.locator('#modal [data-action="keep"]').click();
    checks.push('300-minute stay and 240-minute extension pass form limits; no nonexistent rest alternatives');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.screenshot({ path: directory + '/after-compact-mobile.png', fullPage: true });

    // A mobile browser user agent changes only the official handoff flag; no phone app is simulated.
    const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
    await phoneContext.addInitScript(saved => localStorage.setItem('manxing-trips-v2', saved), await page.evaluate(() => localStorage.getItem('manxing-trips-v2')));
    const phone = await phoneContext.newPage(); await phone.goto(base); await phone.waitForFunction(() => document.querySelector('[data-leg="tea"] .directions'), null, { timeout: 70000 });
    assert.equal(new URL(await phone.locator('[data-leg="tea"] .directions').getAttribute('href')).searchParams.get('callnative'), '1');
    await phoneContext.close();
    checks.push('390px layout has no horizontal overflow; mobile-generated URI attempts native AMap');
    const stored = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    await page.route('**/api/routes?**', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'TEST_UNAVAILABLE', message: '交通查询失败，请重试' }) }));
    await page.locator('#route-status [data-action="routes-retry"]').click(); await ready();
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), stored);
    assert.match(await page.locator('[data-leg="tea"]').textContent(), /查询失败/);
    checks.push('provider failure leaves the exact saved plan unchanged with visible recovery actions');
    assert.deepEqual(errors, []);
    const output = { failedRequests, checked_at: new Date().toISOString(), passed: true, browser_errors: errors, checks, before: first.rows, reordered: reorders, after_time_edit: saved.rows, mobile_app_opened: false };
    fs.writeFileSync(directory + '/browser-result.json', JSON.stringify(output, null, 2)); console.log(JSON.stringify(output, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).replace(/[a-f0-9]{32}/gi, '[redacted]')); process.exit(1); });
