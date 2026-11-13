const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/q/.codex/skills/huashu-design/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const redact = v => String(v).replace(/sk-[\w-]+|[a-f0-9]{32}/gi, '[redacted]');
(async () => {
  fs.mkdirSync('qa/package2', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    const page = await context.newPage(), errors = [], responses = [];
    page.on('pageerror', e => errors.push(redact(e.message)));
    page.on('response', async r => {
      if (new URL(r.url()).pathname === '/api/routes') {
        const q = new URL(r.url()).searchParams;
        responses.push({ mode: q.get('mode'), departure: q.get('departure_at'), origin: q.get('origin'), destination: q.get('destination'), status: r.status() });
      }
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    // Seed only confirmed POI identities in this isolated context; all details/routes use the real app backend.
    await page.evaluate(async () => {
      const { createTrip, placeReference } = await import('/demo/trip.js');
      const { writeSavedTrip } = await import('/demo/trip-store.js');
      const s = createTrip({ city: '杭州', startDate: '2026-11-06', endDate: '2026-11-06' });
      for (const [id, name, aid] of [['B023B13L9M', '杭州西湖风景名胜区', 'west'], ['B023B02842', '灵隐寺', 'temple'], ['B023B09LKR', '雷峰塔景区', 'tower']]) {
        const ref = placeReference({ provider_id: id, name, city: '杭州' });
        s.place_refs[ref.id] = ref; s.activities.push({ id: aid, place: ref.id, day: 1, duration: 60, travel_mode: 'transit' });
      }
      writeSavedTrip(localStorage, s, null, null);
    });
    await page.reload();
    const ready = () => page.waitForFunction(() => /交通已更新|部分交通未确定|晚于固定/.test(document.querySelector('#route-status')?.textContent || ''), null, { timeout: 55000 });
    const snapshot = () => page.evaluate(async () => {
      const { readSavedTrip } = await import('/demo/trip-store.js'); const { schedule } = await import('/demo/core.js');
      const lib = JSON.parse(localStorage.getItem('manxing-trips-v2')), state = readSavedTrip(localStorage, lib.active_id);
      return { version: state.version, activities: state.activities, rows: schedule(state, 1).map(a => ({ id: a.id, start: a.start, end: a.end, duration: a.duration, uncertain: a.uncertain, minutes: a.leg?.minutes, departure: a.leg?.query?.departure_at, pieces: a.leg?.polylines?.length, mode: a.leg?.query?.mode, fare: a.leg?.fare?.amount })) };
    });
    const leg = id => page.locator(`[data-leg="${id}"]`);
    const openLeg = async id => { if (await leg(id).locator('details').getAttribute('open') === null) await leg(id).locator('summary').click(); };
    const versionAfter = async previous => { await page.waitForFunction(v => { const l = JSON.parse(localStorage.getItem('manxing-trips-v2')); return l.trips[l.active_id].version > v; }, previous, { timeout: 50000 }); await ready(); };
    await ready(); await page.waitForFunction(() => document.querySelector('#map-status')?.textContent.includes('高德底图与路线'), null, { timeout: 25000 });
    await page.waitForTimeout(12000); // Let the external vector basemap finish painting before screenshots.
    const initial = await snapshot(); assert.ok(initial.rows.every(a => Number.isInteger(a.start)));
    assert.ok(initial.rows.slice(1).every(a => a.pieces > 0));
    await openLeg('temple');
    assert.equal(await leg('temple').locator('ol').count(), 0);
    assert.match(await leg('temple').textContent(), /去高德导航/);
    const navigation = new URL(await leg('temple').locator('a').getAttribute('href'));
    const currentOD = responses.find(r => r.mode === 'transit');
    assert.equal(navigation.searchParams.get('from').split(',').slice(0, 2).join(','), currentOD.origin); assert.equal(navigation.searchParams.get('to').split(',').slice(0, 2).join(','), currentOD.destination);
    assert.match(navigation.searchParams.get('from'), /杭州西湖/); assert.match(navigation.searchParams.get('to'), /灵隐寺/);
    await page.screenshot({ path: 'qa/package2/transit-details.png', fullPage: true });
    // A real transfer alternative is visible, including the source lines/stations.
    await leg('temple').locator('[data-action="route-choice"][data-choice="1"]').click();
    await versionAfter(initial.version); await openLeg('temple');
    assert.match(await leg('temple').textContent(), /→/);
    await page.screenshot({ path: 'qa/package2/transfer-details.png', fullPage: true });
    let before = await snapshot();
    await leg('temple').locator('[data-action="travel-mode"][data-mode="walking"]').click();
    await versionAfter(before.version); await openLeg('temple');
    const walked = await snapshot(); assert.equal(walked.rows[1].mode, 'walking');
    assert.match(await leg('temple').textContent(), /步行耗时为估算/);
    await page.screenshot({ path: 'qa/package2/walking-details.png', fullPage: true });
    await leg('temple').locator('[data-action="travel-mode"][data-mode="transit"]').click();
    await versionAfter(walked.version);
    before = await snapshot(); const callsBeforeEdit = responses.length;
    await page.locator('[data-card="temple"] [data-action="edit"]').click();
    await page.locator('#edit-form [name="duration"]').fill('90');
    await page.locator('[form="edit-form"]').click();
    await page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 50000 }); await ready();
    const changed = await snapshot(); assert.equal(changed.rows[1].duration, 90); assert.ok(changed.rows[2].start > before.rows[2].start);
    const rechecks = responses.slice(callsBeforeEdit);
    assert.equal(rechecks.length, 1, 'unaffected first route is reused');
    assert.equal(rechecks[0].departure.slice(11, 16), String(Math.floor(changed.rows[1].end / 60)).padStart(2, '0') + ':' + String(changed.rows[1].end % 60).padStart(2, '0'));
    await page.screenshot({ path: 'qa/package2/after-duration-edit.png', fullPage: true });
    // Rule preview remains uncommitted until accepted; transport is checked for that candidate.
    await page.locator('[data-card="temple"] [data-action="select"]').click();
    await page.locator('#assistant [data-action="extend"]').click();
    await page.locator('#modal [data-action="accept"]').waitFor({ timeout: 50000 });
    assert.equal((await snapshot()).version, changed.version);
    await page.locator('#modal [data-action="accept"]').click(); await versionAfter(changed.version);
    assert.equal((await snapshot()).rows[1].duration, 135);
    await page.locator('.trip-tools [data-action="undo"]').click(); await ready();
    assert.equal((await snapshot()).rows[1].duration, 90);
    const persisted = await snapshot(); await page.reload(); await ready();
    assert.equal((await snapshot()).version, persisted.version); assert.equal((await snapshot()).rows[1].duration, 90);
    // Fix the last appointment shortly after its original arrival, then force a known conflict.
    const lockBase = await snapshot(), appointment = lockBase.rows[2].start + 15;
    await page.locator('[data-card="tower"] [data-action="edit"]').click();
    await page.locator('#edit-form [name="fixed_time"]').fill(String(Math.floor(appointment / 60)).padStart(2, '0') + ':' + String(appointment % 60).padStart(2, '0'));
    await page.locator('[form="edit-form"]').click(); await page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 50000 }); await ready();
    const locked = await snapshot();
    await page.locator('[data-card="temple"] [data-action="edit"]').click();
    await page.locator('#edit-form [name="duration"]').fill('240'); await page.locator('[form="edit-form"]').click();
    await page.locator('#toast').filter({ hasText: '晚于固定时间' }).waitFor({ timeout: 50000 });
    assert.equal((await snapshot()).version, locked.version); assert.equal((await snapshot()).activities.find(a => a.id === 'tower').fixed, appointment);
    await page.screenshot({ path: 'qa/package2/fixed-appointment-conflict.png', fullPage: true });
    await page.locator('#modal [data-action="close"]').first().click();
    // Provider failure leaves the exact stored plan untouched, and subsequent arrival times unknown.
    const storedBeforeFailure = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    await page.route('**/api/routes?**', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'TEST_UNAVAILABLE', message: '路线服务暂时不可用' }) }));
    await page.locator('#route-status [data-action="routes-retry"]').click();
    await page.locator('#route-status').filter({ hasText: '部分交通未确定' }).waitFor({ timeout: 30000 });
    assert.equal((await snapshot()).rows[1].start, null);
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), storedBeforeFailure);
    await page.screenshot({ path: 'qa/package2/route-failure-preserves-trip.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await openLeg('temple'); await page.screenshot({ path: 'qa/package2/mobile-route-details.png', fullPage: true });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.deepEqual(errors, []);
    const result = { checked_at: new Date().toISOString(), passed: true, browser_errors: errors, real_route_requests: responses.filter(r => r.status === 200), simulated_failure_requests: responses.filter(r => r.status === 503),
      before: initial.rows, after_duration_edit: changed.rows, affected_legs_requeried: rechecks.length,
      verified: ['real v5 transit and transfer alternatives', 'real walking and provider geometry', 'same OD navigation', 'only affected transit leg requeried after duration edit', 'preview/accept/undo', 'reload retains user changes', 'fixed appointment conflict prevents saving', 'route failure preserves exact stored plan', '390px without horizontal overflow'],
      screenshots: ['transit-details.png', 'transfer-details.png', 'walking-details.png', 'after-duration-edit.png', 'fixed-appointment-conflict.png', 'route-failure-preserves-trip.png', 'mobile-route-details.png'] };
    fs.writeFileSync('qa/package2/browser-result.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(redact(e.stack || e)); process.exit(1); });
