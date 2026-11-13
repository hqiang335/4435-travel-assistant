const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/q/.codex/skills/huashu-design/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const redact = value => String(value).replace(/sk-[\w-]+|[a-f0-9]{32}/gi, '[redacted]');

(async () => {
  fs.mkdirSync('qa/package1', { recursive: true });
  const { createTrip, placeReference } = await import('../public/demo/trip.js');
  const browser = await chromium.launch({ headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 980 } });
    const search = await ctx.request.get(base + '/api/places/search?city=杭州&q=西湖');
    assert.equal(search.status(), 200);
    const found = await search.json();
    assert.ok(found.candidates.length);
    const candidate = found.candidates[0];
    const detailResponse = await ctx.request.get(base + '/api/places/detail?city=杭州&id=' + candidate.provider_id);
    assert.equal(detailResponse.status(), 200);
    const record = (await detailResponse.json()).place;
    assert.equal(record.location.coordinate_system, 'GCJ-02');
    assert.equal(record.ticket_price, null);
    const trip = createTrip({ city: '杭州', startDate: '2026-11-07', endDate: '2026-11-07', firstDayStart: 780 });
    const ref = placeReference(record, trip.city);
    trip.place_refs[ref.id] = ref;
    trip.activities.push({ id: 'live-map-check', place: ref.id, day: 1, duration: 60 });
    trip.version = 2;
    await ctx.addInitScript(({ trip }) => {
      if (!localStorage.getItem('manxing-trips-v2')) localStorage.setItem('manxing-trips-v2', JSON.stringify({ schema: 1, active_id: trip.id, trips: { [trip.id]: trip }, undos: {} }));
    }, { trip });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', error => errors.push(redact(error.message)));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.locator('.activity').waitFor();
    await page.locator('#map-host[data-status="ready"] .map-pin').waitFor({ timeout: 35000 });
    assert.equal(await page.locator('.map-pin').count(), 1);
    assert.match(await page.locator('.map-pin').getAttribute('aria-label'), new RegExp(record.name));
    await page.locator('.map-pin').click();
    assert.ok((await page.locator('.activity').getAttribute('class')).includes('selected'));
    assert.match(await page.locator('.time-col').textContent(), /13:00/);
    assert.match(await page.locator('.map-card').textContent(), new RegExp(record.name));
    await page.waitForTimeout(1800); // Let real provider tiles paint before the review screenshot.
    await page.screenshot({ path: 'qa/package1/hangzhou-real-map.png' });

    const saved = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    await page.locator('.nav-tabs [data-id="places"]').click();
    await ctx.route('**/api/places/search?**', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, code: 'TEST_UNAVAILABLE', message: '测试：地点服务暂时不可用，请重试' }) }));
    await page.locator('#search').fill('测试失败场景');
    await page.locator('#search-form').getByRole('button', { name: '搜索', exact: true }).click();
    await page.locator('#search-message').filter({ hasText: '测试：地点服务暂时不可用' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), saved);
    await ctx.unroute('**/api/places/search?**');

    const ambiguousResponse = await ctx.request.get(base + '/api/places/search?city=南京&q=博物馆');
    assert.equal(ambiguousResponse.status(), 200);
    const ambiguous = await ambiguousResponse.json();
    assert.equal(ambiguous.status, 'ambiguous');
    assert.equal(ambiguous.requires_selection, true);
    assert.ok(ambiguous.candidates.length > 1);
    const invalid = await ctx.request.get(base + '/api/places/search?q=西湖');
    assert.equal(invalid.status(), 400);
    assert.deepEqual(errors, []);
    const result = {
      checked_at: new Date().toISOString(), passed: true, browser_errors: errors,
      real_contract_cases: [
        { city: '杭州', query: '西湖', http_status: search.status(), candidate_count: found.candidates.length, explicit_selection_required: found.requires_selection },
        { endpoint: 'detail', http_status: detailResponse.status(), coordinate_system: record.location.coordinate_system, missing_fields: record.missing_fields, ticket_price_is_null: record.ticket_price === null },
        { city: '南京', query: '博物馆', http_status: ambiguousResponse.status(), status: ambiguous.status, candidate_count: ambiguous.candidates.length, explicit_selection_required: ambiguous.requires_selection },
        { case: 'missing city', http_status: invalid.status(), code: (await invalid.json()).code }
      ],
      verified: ['real selected Hangzhou place hydrated after reopen and rendered as map marker', 'map marker and activity select the same activity', 'first-day 13:00 start survives reload', 'simulated search-service failure preserves saved trip and shows retry message'],
      screenshot: 'hangzhou-real-map.png'
    };
    fs.writeFileSync('qa/package1/map-result.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(redact(error.stack || error)); process.exit(1); });
