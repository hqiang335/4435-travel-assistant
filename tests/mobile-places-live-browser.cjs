// Uses a configured preview and real AMap quota. Keep screenshots and field checks in ignored qa/.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4188/';
const directory = 'qa/a03';
const samples = [
  ['西湖', 'B023B13L9M'], ['灵隐寺', 'B023B02842'], ['雷峰塔', 'B023B09LKR'],
  ['河坊街', 'B0FFGQ772L'], ['杭州东站', 'B023B08WDR'],
];
const redact = message => String(message).replace(/[a-f0-9]{32}/gi, '[redacted]').replace(/https?:\/\/\S+/g, '[url]');
const cityName = city => city.replace(/市$/, '');

(async () => {
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  try {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1, locale: 'zh-CN',
    });
    const page = await context.newPage();
    page.setDefaultTimeout(16000);
    const checks = [], pageErrors = [], tiles = [];
    page.on('pageerror', e => pageErrors.push(redact(e.message)));
    page.on('response', response => {
      const url = new URL(response.url());
      if (url.hostname.endsWith('.amap.com') && /\/tile\/|\/web_map\/get_tile/.test(url.pathname) && response.ok()) tiles.push(url.pathname);
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const nav = name => page.locator('.bottom-nav').getByRole('button', { name, exact: true }).tap();
    const tap = name => button(name).tap();
    const dialog = page.locator('#modal');
    const closed = () => dialog.waitFor({ state: 'hidden' });
    const shot = name => page.screenshot({ path: directory + '/' + name + '.png', animations: 'disabled' });
    const saved = () => page.evaluate(() => {
      const lib = JSON.parse(localStorage.getItem('manxing-trips-v2'));
      return lib.trips[lib.active_id];
    });
    async function search(query) {
      await page.locator('#search').fill(query);
      const pending = page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === '/api/places/search' && url.searchParams.get('q') === query;
      });
      await tap('搜索');
      const response = await pending;
      assert.equal(response.status(), 200);
      return response.json();
    }
    await page.goto(base);
    await tap('更多操作');
    await tap('新建行程');
    await page.locator('#new-trip-form [name="city"]').fill('杭州');
    await page.locator('#new-trip-form [name="startDate"]').fill('2026-11-14');
    await page.locator('#new-trip-form [name="endDate"]').fill('2026-11-15');
    await tap('创建行程');
    await closed();
    await nav('地点');

    for (const [i, [query, providerId]] of samples.entries()) {
      const width = i % 2 ? 320 : 390;
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      const result = await search(query);
      assert.equal(result.requires_selection, true);
      assert.ok(result.candidates.every(p => p.city_match && cityName(p.city) === '杭州'));
      assert.equal((await saved()).activities.length, Math.min(i, 2), 'search must not insert any candidates');
      const id = 'amap-' + providerId;
      const card = page.locator('[data-place="' + id + '"]');
      await card.waitFor();
      if (query === '河坊街') {
        const matches = result.candidates.filter(p => p.name === query);
        assert.ok(matches.length > 1, 'real same-name cases must remain separate');
        const addressLines = await Promise.all(matches.map(p => page.locator('[data-place="amap-' + p.provider_id + '"] .place-identity').innerText()));
        assert.ok(new Set(addressLines).size > 1, 'candidate rows must show distinct identifying details');
        await shot(width + '-same-name');
      }
      if (i === 0) await card.locator('[data-action="favorite"]').tap();
      const detailPending = page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === '/api/places/detail' && url.searchParams.get('id') === providerId;
      });
      await card.locator('.place-info').tap();
      const response = await detailPending;
      assert.equal(response.status(), 200);
      const { place } = await response.json();
      assert.equal(place.provider_id, providerId);
      assert.equal(place.location.coordinate_system, 'GCJ-02');
      assert.equal(cityName(place.city), '杭州');
      await dialog.locator('.place-source time').waitFor();
      assert.match(await dialog.locator('.place-source').innerText(), /高德地图[\s\S]*查询于/);
      const facts = await dialog.locator('.detail-facts').innerText();
      if (place.rating == null) assert.match(facts, /高德未提供评分/);
      if (!place.opening_hours) assert.match(facts, /高德未提供 · 待核验/);
      let photo = '未返回';
      if (place.photos.length) {
        await page.waitForFunction(() => document.querySelector('#modal img[data-place-photo]')?.complete);
        photo = await dialog.locator('img[data-place-photo]').evaluate(img => img.naturalWidth > 0) ? '已显示' : '加载失败有提示';
        if (photo !== '已显示') await dialog.getByText('照片暂时加载失败').waitFor();
      } else await dialog.getByText('高德本次未返回照片').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      checks.push({ keyword: query, name: place.name, source: place.source.attribution, checked_at: place.source.fetched_at,
        city_confirmed: true, search_detail_id_matches: true, photo, rating: place.rating == null ? '未返回' : '已显示',
        opening_hours: place.opening_hours ? '已显示' : '待核验', width });
      await shot(width + '-detail-' + (i + 1));
      if (i >= 2) { await tap('关闭弹窗'); continue; }

      await dialog.locator('[data-action="add"]').tap();
      const chosenDay = i + 1;
      await dialog.locator('#add-form [name="day"]').selectOption(String(chosenDay));
      await tap('确认排入');
      await closed();
      await button('查看第 ' + chosenDay + ' 天').waitFor();
      assert.equal(await page.locator('#search').inputValue(), query);
      assert.equal((await saved()).activities.at(-1).place, id);
      assert.equal((await saved()).activities.at(-1).day, chosenDay);
      await shot(width + '-added-day-' + chosenDay);
    }
    assert.ok(checks.some(check => check.photo === '已显示'), 'at least one provider photo must load successfully');
    const none = await search('qzvkjpxmwtzfhbrnydctqvkjp');
    assert.equal(none.candidates.length, 0);
    await page.getByRole('heading', { name: '暂时没有匹配地点' }).waitFor();
    const crossCity = await context.request.get(new URL('/api/places/detail', base).href, {
      params: { city: '杭州', id: 'B001C7X8QA' },
    });
    assert.equal(crossCity.status(), 404);
    const trip = await saved();
    assert.ok(trip.favorites.includes('amap-' + samples[0][1]));
    assert.equal(trip.activities.length, 2);
    assert.ok(Object.values(trip.place_refs).every(ref => !ref.photos && !ref.location && !ref.source));

    const earlierTiles = tiles.length;
    await page.reload();
    await page.locator('#map-host[data-status="ready"]').waitFor({ timeout: 45000 });
    for (const [i, check] of checks.slice(0, 2).entries()) {
      const width = i === 0 ? 320 : 390;
      await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
      await tap('第' + (i + 1) + '天');
      const pin = page.locator('.amap-container .map-pin').filter({ hasText: /^1$/ });
      await pin.waitFor({ timeout: 20000 });
      await page.waitForFunction(() => {
        const marker = document.querySelector('.amap-container .map-pin')?.getBoundingClientRect();
        const controls = document.querySelector('.map-controls')?.getBoundingClientRect();
        const sheet = document.querySelector('.map-sheet')?.getBoundingClientRect();
        return marker && controls && sheet && marker.top >= controls.bottom && marker.bottom <= sheet.top && marker.left >= 0 && marker.right <= innerWidth;
      });
      assert.ok((await pin.getAttribute('aria-label')).includes(check.name));
      await pin.tap();
      assert.equal(await page.locator('.sheet-selected h2').innerText(), check.name);
      await shot(width + '-real-map-day-' + (i + 1));
    }
    assert.ok(tiles.length > earlierTiles, 'Hangzhou basemap must receive real tile responses');
    await nav('地点');
    await tap('我的收藏');
    await page.locator('[data-place="amap-' + samples[0][1] + '"]').waitFor();
    assert.deepEqual(await saved(), trip);
    assert.deepEqual(pageErrors, []);
    const summary = { verified_at: new Date().toISOString(), city: '杭州', points: checks, saved_after_reload: true,
      cross_city_http: crossCity.status(), real_map_tiles_received: true, real_map_pins_tappable_at: [320, 390], page_errors: [] };
    fs.writeFileSync(directory + '/real-places-results.json', JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(redact(error.stack || error)); process.exitCode = 1; });
