const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4193';
const live = process.env.E02_LIVE === '1';
(async () => {
  const { normalizePlace } = await import('../lib/place-service.mjs');
  const records = [
    { id: 'B001C7Y7I2', name: '四川博物院', cityname: '成都市', location: '104.034127,30.660792', address: '青华路5号', tel: '028-00000000', type: '科教文化服务;博物馆', biz_ext: { rating: '4.6' } },
    { id: 'B0FFH60U82', name: '蜀大侠火锅（总府路全国总店）', cityname: '成都市', location: '104.078805,30.658251', address: '商业场街1号2层', tel: '028-00000001', type: '餐饮服务;火锅店', biz_ext: { rating: '4.4', cost: '92' } },
  ].map(p => normalizePlace(p, '成都'));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const checks = [], requests = [], errors = [];
  let failAsk = false;
  try {
    await context.route('**/api/map-config', r => r.fulfill({ json: { enabled: false } }));
    if (!live) {
      await context.route('**/api/places/search?**', r => r.fulfill({ json: { ok: true, candidates: records.filter(p => p.name.includes(new URL(r.request().url()).searchParams.get('q'))), status: 'ok', requires_selection: true } }));
      await context.route('**/api/places/detail?**', r => r.fulfill({ json: { ok: true, place: records.find(p => p.provider_id === new URL(r.request().url()).searchParams.get('id')) } }));
      await context.route('**/api/places/ask', async r => {
        const b = r.request().postDataJSON(); requests.push(b);
        if (failAsk) return r.fulfill({ status: 429, json: { ok: false, message: '测试额度不足，原计划保留' } });
        const p = records.find(p => p.provider_id === b.provider_id);
        await r.fulfill({ json: { ok: true, answer: '测试回答：'+b.question+'。已核验。[museum-guide] <img src=x onerror=alert(1)>', place: { provider_id: b.provider_id }, visit_date: b.visit_date, sources: p.content.sources } });
      });
    }
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    await page.goto(base); await page.getByRole('button', { name: '地点', exact: true }).click();
    const before = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    const open = async (query, id) => {
      await page.locator('#search').fill(query); await page.locator('#search-form button[type="submit"]').click();
      await page.locator(`[data-place="amap-${id}"] .place-info`).click();
      await page.locator('#place-assistant').waitFor();
    };
    await open('四川博物院', 'B001C7Y7I2');
    assert.match(await page.locator('#modal').innerText(), /至少提前3天/);
    assert.doesNotMatch(await page.locator('#modal').innerText(), /尚未接通|未提供|尚待核实的资料/);
    assert.ok(await page.locator('#modal a[href^="tel:"]').count());
    assert.ok(await page.locator('#modal a[href*="85913"]').count());
    checks.push('museum facts, phone and exact links are visible without empty review copy');
    await page.locator('[data-place-question="需要预约吗？"]').click();
    await page.locator('.place-chat-message.assistant').waitFor({timeout:60000});
    await page.locator('.place-question-form input').fill('那讲解要提前多久？');
    await page.locator('.place-question-form button').click();
    await page.waitForFunction(() => document.querySelectorAll('.place-chat-message.assistant').length === 2, null, { timeout: 60000 });
    assert.equal(await page.locator('.place-chat img').count(), 0);
    assert.ok(await page.locator('.place-chat a[href^="https://"]').count());
    if (!live) { assert.equal(requests[1].history.length, 2); assert.equal(requests[1].provider_id, 'B001C7Y7I2'); }
    checks.push('preset and actual follow-up keep current POI/date; sources open; model content is rendered safely');
    fs.mkdirSync('qa/e02', { recursive: true });
    await page.locator('.place-chat').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `qa/e02/${live ? 'live' : 'controlled'}-390.png` });
    for (const width of [320, 430, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const layout = await page.evaluate(() => { const d = document.querySelector('.travel-chat'), b = d.querySelector('.chat-scroll'), r = d.getBoundingClientRect(); return { height: r.height, bottom: r.bottom, screen: innerHeight, overflow: b.scrollWidth - b.clientWidth }; });
      assert.ok(layout.height > 300 && layout.bottom <= layout.screen+2, JSON.stringify(layout));
      assert.ok(layout.overflow <= 2, JSON.stringify(layout));
    }
    checks.push('320/390/430/1280 widths: usable scrollable dialog without horizontal overflow');
    if (!live) {
      failAsk = true;
      await page.locator('.place-question-form input').fill('失败测试'); await page.locator('.place-question-form button').click();
      await page.locator('.place-chat-status').filter({hasText:'测试额度不足，原计划保留'}).waitFor();
      assert.equal(await page.locator('.place-chat-message.assistant').count(), 2);
      failAsk = false;
      await page.locator('[data-retry]').click();await page.waitForFunction(()=>document.querySelectorAll('.place-chat-message.assistant').length===3);
      assert.equal(await page.locator('.place-chat-message.user').count(),3);
      checks.push('quota failure keeps prior answers and enables retry');
    }
    await page.getByRole('button',{name:'返回地点'}).click();
    await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
    await page.getByRole('button',{name:'地点',exact:true}).click();
    await open('蜀大侠', 'B0FFH60U82');
    assert.doesNotMatch(await page.locator('#modal').innerText(),/尚待核实|本次查询来源/);
    assert.ok(await page.locator('[data-place-question="需要订位吗？"]').count());
    assert.equal(await page.locator('.place-chat-message').count(), 0);
    assert.ok(await page.locator('#modal a[href*="67408602"]').count());
    checks.push('restaurant-specific questions and links; conversation does not cross POIs');
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), before);
    assert.deepEqual(errors, []); checks.push('trip library unchanged; no browser JS errors');
    fs.writeFileSync(`qa/e02/${live ? 'live' : 'controlled'}-browser-results.json`, JSON.stringify({ live, checks, errors }, null, 2));
    console.log(JSON.stringify({ live, passed: checks.length, checks }, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
