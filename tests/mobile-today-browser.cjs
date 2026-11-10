// Controlled end-to-end UI regression. API fixtures exercise failures and state
// transitions; use mobile-live-browser.cjs separately for actual provider evidence.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const directory = 'qa/mobile-today';
const stamp = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
(async () => {
  fs.mkdirSync(directory, { recursive: true });
  const { legacyInitial } = await import('../public/demo/fixtures.js');
  const old = legacyInitial(); old.version = 29; old.activities.find(a => a.id === 'a2').duration = 90;
  const candidates = [
    ['B0UITEST001', '西湖测试地点', 120.12, 30.22],
    ['B0UITEST002', '灵隐测试地点', 120.10, 30.24],
    ['B0UITEST003', '雷峰塔测试地点', 120.15, 30.23],
  ].map(([id, name, longitude, latitude]) => ({ provider: 'amap', provider_id: id, name, city: '杭州', city_code: '0571', city_match: true,
    address: '杭州 · 测试地址', location: { longitude, latitude, coordinate_system: 'GCJ-02' }, category: '风景名胜',
    rating: 4.8, opening_hours: '08:00–18:00', photos: [], ticket_price: null, average_spend: null,
    source: { provider: '高德地图', attribution: '高德地图', fetched_at: new Date().toISOString() }, missing_fields: ['ticket_price', 'photos'] }));
  const sameName = candidates.slice(0, 2).map((p, i) => ({
    ...p, provider_id: 'B0SAMENAME00' + i, name: '湖畔茶馆', district: i ? '上城区' : '西湖区',
    address: i ? '测试路 20 号' : '测试路 8 号',
    photos: i ? [] : [{ url: 'https://photos.example.test/amap-image.jpg' }], rating: null, opening_hours: null,
    missing_fields: [...(i ? ['photos'] : []), 'rating', 'opening_hours', 'ticket_price'],
  }));
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  const errors = [], requests = [], checks = [];
  let failRoutes = false, failSearch = true;
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
    await context.addInitScript(old => {
      if (!localStorage.getItem('manxing-trips-v2')) localStorage.setItem('manxing-prototype-v1', JSON.stringify(old));
      // Simulate ordinary phone LAN HTTP, where randomUUID is unavailable.
      Object.defineProperty(Crypto.prototype, 'randomUUID', { value: undefined, configurable: true });
    }, old);
    await context.route('**/api/map-config', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: false }) }));
    await context.route('https://photos.example.test/amap-image.jpg', r => r.abort());
    await context.route('**/api/places/search?**', r => {
      const query = new URL(r.request().url()).searchParams.get('q');
      if (query === '无结果' && failSearch) {
        failSearch = false;
        return r.fulfill({ status: 503, json: { ok: false, message: '地点服务暂时不可用' } });
      }
      const matches = query === '湖畔茶馆' ? sameName : query === '无结果' ? [] : candidates;
      return r.fulfill({ json: { ok: true, candidates: matches, status: matches.length ? 'ambiguous' : 'empty', requires_selection: true } });
    });
    await context.route('**/api/places/detail?**', r => r.fulfill({ json: {
      ok: true, place: [...candidates, ...sameName].find(p => p.provider_id === new URL(r.request().url()).searchParams.get('id')),
    } }));
    await context.route('**/api/routes?**', r => {
      const q = Object.fromEntries(new URL(r.request().url()).searchParams); requests.push(q);
      const minutes = q.mode === 'driving' ? 9 : q.mode === 'transit' ? 14 : 10;
      const result = failRoutes ? { ok: false, code: 'TEST_UNAVAILABLE', message: '交通查询失败，请重试' } : { ok: true, status: 'ok',
        alternatives: [0, 1, 2].map(i => ({ minutes: minutes + i * 5, mode: q.mode, distance_m: 1300, polylines: [], fare: null })),
        source: { expires_at: new Date(Date.now() + 300000).toISOString() } };
      return r.fulfill({ status: failRoutes ? 503 : 200, contentType: 'application/json', body: JSON.stringify(result) });
    });
    const page = await context.newPage(); page.on('pageerror', e => errors.push(e.message));
    const snapshot = () => page.evaluate(async () => {
      const { schedule } = await import('/demo/core.js');
      const library = JSON.parse(localStorage.getItem('manxing-trips-v2')), state = library.trips[library.active_id];
      return { library, state, rows: schedule(state, 1) };
    });
    const ready = () => page.waitForFunction(() => /交通已更新|部分交通未确定|晚于|超出/.test(document.querySelector('#route-message')?.textContent || ''), null, { timeout: 30000 });
    const changed = v => page.waitForFunction(v => { const l = JSON.parse(localStorage.getItem('manxing-trips-v2')); return l.trips[l.active_id].version > v; }, v, { timeout: 30000 });
    const close = () => page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
    const screen = name => page.screenshot({ path: `${directory}/${name}.png` });
    const today = () => page.locator('.bottom-nav [data-id="plan"]').click();
    await page.goto(base); await today(); await page.locator('.today-page .stop').first().waitFor();
    const initial = await snapshot(), legacyId = initial.state.id;
    assert.equal(initial.state.version, 29); assert.equal(initial.state.activities.find(a => a.id === 'a2').duration, 90);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('manxing-prototype-v1')).version), 29);
    await screen('today-migrated'); checks.push('old schema-1 trip migrates without changing its version, duration or recovery key');

    await page.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('button', { name: '新建行程', exact: true }).click();
    await page.locator('[name="city"]').fill('杭州');
    await page.locator('[name="startDate"]').fill('2026-11-06');
    await page.locator('[name="endDate"]').fill('2026-11-08');
    await page.locator('[form="new-trip-form"]').click();
    let current = await snapshot(); const liveId = current.state.id;
    assert.equal(current.state.days.length, 3); assert.equal(Object.keys(current.library.trips).length, 2);
    assert.deepEqual(current.library.trips[legacyId], initial.state);
    checks.push('new multi-city three-day trip preserves the old trip; UUID generation works without randomUUID');

    await page.getByRole('button', { name: '地点', exact: true }).click();
    const search = async text => {
      await page.locator('#search').fill(text);
      await page.locator('#search-form button[type="submit"]').click();
    };
    await search('无结果');
    await page.getByRole('heading', { name: '地点搜索暂不可用' }).waitFor();
    await page.getByRole('button', { name: '重试地点搜索' }).click();
    await page.getByRole('heading', { name: '暂时没有匹配地点' }).waitFor();
    await search('湖畔茶馆');
    await page.locator('#search-message').filter({ hasText: '请核对区和地址' }).waitFor();
    await page.locator('[data-place="amap-' + sameName[0].provider_id + '"] .place-info').click();
    await page.getByText('照片暂时加载失败', { exact: true }).waitFor();
    await close();
    const match = page.locator('[data-place="amap-' + sameName[1].provider_id + '"]');
    assert.match(await match.innerText(), /上城区[\s\S]*测试路 20 号/);
    await match.getByRole('button', { name: '核对湖畔茶馆再排入' }).click();
    await page.locator('#modal .place-source time').waitFor();
    assert.equal(await page.locator('#modal .place-source strong').textContent(), '高德地图');
    await page.getByText('高德本次未返回照片', { exact: true }).waitFor();
    assert.match(await page.locator('#modal .detail-facts').innerText(), /高德未提供评分[\s\S]*高德未提供 · 待核验/);
    await page.locator('#modal [data-action="add"]').click();
    assert.match(await page.locator('#modal .place-confirm').innerText(), /测试路 20 号/);
    await page.getByRole('button', { name: '返回地点详情' }).click();
    await page.getByRole('heading', { name: '湖畔茶馆', exact: true }).waitFor();
    await close();
    assert.equal((await snapshot()).state.activities.length, 0);
    checks.push('same-name candidates retain their own district and address; missing data, empty results and retry have separate states');
    await page.getByRole('searchbox', { name: '搜索真实地点' }).fill('西湖');
    await page.locator('#search-form button[type="submit"]').click();
    await page.locator('#search-message').filter({ hasText: '找到 3' }).waitFor();
    await page.getByRole('button', { name: '收藏西湖测试地点', exact: true }).click();
    await page.getByRole('button', { name: '取消收藏西湖测试地点', exact: true }).waitFor();
    assert.equal(await page.locator('#search').inputValue(), '西湖');
    for (const p of candidates) await page.getByRole('checkbox', { name: '选择' + p.name }).check();
    await screen('places-selected');
    await page.getByRole('button', { name: '把选中地点排入行程' }).click();
    await page.locator('[form="batch-form"]').click();
    await page.waitForFunction(() => !document.querySelector('#modal').open);
    assert.equal(await page.locator('#search').inputValue(), '西湖');
    await page.getByRole('button', { name: '查看第 1 天' }).click(); await ready();
    current = await snapshot(); assert.equal(current.state.activities.length, 3);
    assert.ok(current.rows.every(a => a.start !== null));
    assert.ok(requests.every(q => q.mode === 'walking'), 'no automatic subway/car comparison requests');
    assert.equal(await page.locator('[data-action="route-choice"]').count(), 0);
    assert.doesNotMatch(await page.locator('.timeline').innerText(), /方案[ 123]|优先|自动选择/);
    assert.ok(!JSON.stringify(current.state.place_refs).includes('longitude'));
    checks.push('real-client search/favorite/batch assignment uses schema-2 references; only requested walking mode is queried');
    await screen('today-integrated');

    const second = current.state.activities[1].id;
    const leg = page.locator(`[data-leg="${second}"]`);
    await leg.locator('summary').click();
    await page.waitForFunction(() => !!document.querySelector('.transport-menu[open] .transport-options')?.style.top);
    const popup = await leg.locator('.transport-options').boundingBox(), navTop = (await page.locator('.bottom-nav').boundingBox()).y;
    assert.ok(popup.y >= 0 && popup.y + popup.height <= navTop, 'mode menu remains inside the phone viewport');
    await screen('transport-menu');
    await leg.getByRole('button', { name: '打车／驾车', exact: true }).click();
    await changed(current.state.version); await ready();
    current = await snapshot(); assert.equal(current.rows[1].leg.resolved_mode, 'driving');
    assert.equal(requests.at(-1).mode, 'driving');
    const nav = new URL(await leg.locator('.directions').getAttribute('href'));
    assert.match(nav.searchParams.get('from'), /西湖测试地点/); assert.match(nav.searchParams.get('to'), /灵隐测试地点/);
    assert.equal(nav.searchParams.get('mode'), 'car');
    checks.push('compact manual mode menu and named AMap navigation retain the same endpoints');

    await page.locator(`[data-card="${second}"] .time-range`).click();
    assert.equal(await page.locator('#time-form select').count(), 0);
    await page.locator('#time-form [name="end_time"]').fill(stamp(current.rows[1].end + 30));
    await screen('time-edit');
    await page.locator('[form="time-form"]').click(); await changed(current.state.version); await ready();
    current = await snapshot(); assert.equal(current.state.activities[1].duration, 90);
    assert.equal(current.state.activities[1].planned_start, undefined);
    assert.equal(current.rows[2].start, current.rows[1].end + 10);
    const persisted = current.state; await page.reload(); await today(); await ready();
    assert.deepEqual((await snapshot()).state, persisted);
    await page.locator(`[data-card="${second}"] .time-range`).click();
    await page.locator('#time-form [name="start_time"]').fill(stamp(current.rows[1].start + 15));
    await page.locator('#time-form [name="end_time"]').fill(stamp(current.rows[1].end + 15));
    await page.locator('[form="time-form"]').click(); await changed(current.state.version); await ready();
    assert.equal((await snapshot()).state.activities[1].planned_start, current.rows[1].start + 15);
    await page.getByRole('button', { name: '撤回上次修改', exact: true }).click(); await ready();
    assert.equal((await snapshot()).state.activities[1].planned_start, undefined);
    checks.push('direct start/end editing recalculates, survives reload, remains unlocked, and supports persistent undo');

    const first = current.state.activities[0].id;
    await page.locator(`[data-card="${first}"] [data-action="select"]`).click();
    const beforeProposal = (await snapshot()).state;
    const adjustFirst = page.locator(`[data-card="${first}"] [data-action="extend"]`);
    await adjustFirst.click();
    await page.locator('#modal [data-action="accept"]').waitFor();
    assert.deepEqual((await snapshot()).state, beforeProposal);
    assert.equal(await page.locator('#modal [data-action="strategy"]').count(), 0);
    await screen('proposal');
    await page.locator('#modal [data-action="keep"]').click();
    assert.deepEqual((await snapshot()).state, beforeProposal);
    await adjustFirst.click();
    await page.locator('#modal [data-action="accept"]').click(); await changed(beforeProposal.version); await ready();
    assert.equal((await snapshot()).state.activities[0].duration, 105);
    await page.reload(); await today(); await ready();
    await page.getByRole('button', { name: '撤回上次修改', exact: true }).click(); await ready();
    assert.equal((await snapshot()).state.activities[0].duration, 60);
    checks.push('preview/keep never writes the plan; accept persists and can be undone after reload');

    current = await snapshot(); const third = current.state.activities[2].id;
    await page.locator(`[data-card="${third}"] [data-action="select"]`).click();
    await page.locator(`[data-card="${third}"] [data-action="edit"]`).click();
    await page.locator('#edit-form [name="fixed_time"]').fill(stamp(current.rows[2].start + 15));
    await page.locator('[form="edit-form"]').click(); await changed(current.state.version); await ready();
    const locked = (await snapshot()).state;
    await page.locator(`[data-card="${first}"] [data-action="select"]`).click();
    await page.locator(`[data-card="${first}"] [data-action="edit"]`).click();
    await page.locator('#edit-form [name="duration"]').fill('300');
    await page.locator('[form="edit-form"]').click();
    await page.locator('.form-feedback').filter({ hasText: /晚于/ }).waitFor();
    assert.deepEqual((await snapshot()).state, locked); await close();
    checks.push('a known missed fixed appointment blocks saving and leaves the exact trip unchanged');

    const beforeFailure = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    failRoutes = true; await page.getByRole('button', { name: '刷新交通', exact: true }).click(); await ready();
    await page.locator('.route-help').first().waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), beforeFailure);
    await page.locator('.route-help').first().click();
    assert.match(await page.locator('#modal').innerText(), /交通查询失败/);
    failRoutes = false; await page.locator('[data-action="retry-route-dialog"]').click(); await ready();
    checks.push('failed route fetches explain/retry on demand without overwriting the saved plan');

    await page.getByRole('button', { name: '切换行程' }).click();
    await page.locator(`[data-action="open-trip"][data-id="${legacyId}"]`).click();
    assert.deepEqual((await snapshot()).state, initial.state);
    await page.getByRole('button', { name: '切换行程' }).click();
    await page.locator(`[data-action="open-trip"][data-id="${liveId}"]`).click(); await today(); await ready();
    const tripBeforeCost = await snapshot();
    await page.getByRole('button', { name: '费用', exact: true }).click();
    assert.match(await page.locator('#main').innerText(), /还没有新记账/);
    assert.deepEqual((await snapshot()).state, tripBeforeCost.state);
    checks.push('switching trips preserves both; opening the expense page does not create records');

    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      for (const name of ['今日', '地点', '费用', '地图']) {
        await page.getByRole('button', { name, exact: true }).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${width}px ${name}`);
        const bottom = await page.locator('.bottom-nav').boundingBox();
        assert.ok(bottom.y + bottom.height <= (width === 320 ? 568 : 844) + 1);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: '今日', exact: true }).click(); await ready();
    await screen('final-today');
    await page.getByRole('button', { name: '更多操作' }).click(); await screen('more');
    await page.getByRole('button', { name: '分享只读快照' }).click();
    const sharedUrl = await page.locator('#share-url').inputValue();
    const beforeShare = (await snapshot()).state;
    const shared = await context.newPage(); shared.on('pageerror', e => errors.push(e.message));
    await shared.goto(sharedUrl); await shared.locator('.read-only').waitFor();
    assert.equal(await shared.locator('[data-action="edit-time"]').count(), 0);
    assert.deepEqual((await snapshot()).state, beforeShare);
    await shared.locator('[data-action="copy"]').click();
    assert.equal(await shared.locator('.read-only').count(), 0);
    await shared.close(); await close();
    checks.push('320/390/430px pages keep navigation visible without horizontal overflow; shared snapshots remain read-only until copied');
    assert.deepEqual(errors, []);
    const output = { checked_at: new Date().toISOString(), passed: true, mode: 'controlled API fixtures', checks, page_errors: errors,
      route_modes_requested: [...new Set(requests.map(q => q.mode))], actual_phone_tested: false };
    fs.writeFileSync(`${directory}/browser-result.json`, JSON.stringify(output, null, 2));
    console.log(JSON.stringify(output, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).replace(/[a-f0-9]{32}|sk-[\w-]+/gi, '[redacted]')); process.exit(1); });
