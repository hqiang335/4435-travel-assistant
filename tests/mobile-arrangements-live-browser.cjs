// Runs against a configured local preview and uses real AMap quota.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4189/';
const dir = 'qa/a04';
const redact = text => String(text).replace(/[a-f0-9]{32}/gi, '[redacted]').replace(/https?:\/\/\S+/g, '[url]');

(async () => {
  fs.mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [], routeResults = [];
    page.on('pageerror', error => errors.push(redact(error.message)));
    page.on('response', response => {
      if (new URL(response.url()).pathname === '/api/routes') routeResults.push(response.status());
    });
    const dialog = page.locator('#modal');
    const button = name => page.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const nav = name => page.locator('.bottom-nav').getByRole('button', { name, exact: true }).tap();
    const field = name => dialog.locator('[name="' + name + '"]');
    const closed = () => dialog.waitFor({ state: 'hidden' });
    const shot = name => page.screenshot({ path: dir + '/' + name + '.png', animations: 'disabled' });
    const saved = () => page.evaluate(() => {
      const lib = JSON.parse(localStorage.getItem('manxing-trips-v2'));
      return lib.trips[lib.active_id];
    });
    async function create(city) {
      await tap('更多操作'); await tap('新建行程');
      await field('city').fill(city);
      await field('startDate').fill('2026-11-14');
      await field('endDate').fill('2026-11-15');
      await tap('创建行程'); await closed(); await nav('地点');
    }
    async function search(query) {
      await page.locator('#search').fill(query);
      const pending = page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === '/api/places/search' && url.searchParams.get('q') === query;
      });
      await tap('搜索');
      assert.equal((await pending).status(), 200);
    }
    async function openPlace(query, providerId) {
      await search(query);
      const pending = page.waitForResponse(r => {
        const url = new URL(r.url());
        return url.pathname === '/api/places/detail' && url.searchParams.get('id') === providerId;
      });
      await page.locator('[data-place="amap-' + providerId + '"] .place-info').tap();
      assert.equal((await pending).status(), 200);
      await dialog.locator('.place-source time').waitFor();
    }
    async function add({ day, kind, event, latest, duration, reason, beforeSave }) {
      await dialog.getByRole('button', { name: '排入行程', exact: true }).tap();
      await field('day').selectOption(String(day));
      if (kind) {
        await field('arrangement_type').selectOption(kind);
        await field('event_time').fill(event);
        if (latest) await field('latest_arrival').fill(latest);
        await field('lock_reason').fill(reason);
      }
      if (duration) {
        await field('duration_hours').selectOption(String(Math.floor(duration / 60)));
        await field('duration_minutes').fill(String(duration % 60));
      }
      if (await dialog.locator('[data-incoming-route]').isVisible())
        await dialog.locator('input[name="travel_mode"][value="driving"]').check();
      if (beforeSave) await beforeSave();
      await tap('确认排入');
      await closed();
      await button('查看第 ' + day + ' 天').waitFor();
    }

    await page.goto(base);
    await create('成都');
    await openPlace('成都东站', 'B001C80DL2');
    await add({ day: 1, kind: 'station_arrival', event: '10:00', duration: 25, reason: '已购去程车票' });

    await openPlace('成都博物馆', 'B001C8SBG2');
    assert.match(await dialog.locator('.venue-guide').innerText(), /成都博物馆[\s\S]*官方微信公众号/);
    assert.equal(await dialog.locator('.venue-guide time').getAttribute('datetime'), '2026-11-12');
    assert.equal(await dialog.locator('.venue-guide a').getAttribute('href'), 'https://www.cdmuseum.com/zhinan/');
    await shot('venue-chengdu');
    await dialog.getByRole('button', { name: '排入行程', exact: true }).tap();
    await field('arrangement_type').selectOption('reservation');
    await tap('关闭弹窗');
    assert.equal(await dialog.locator('h2').textContent(), '成都博物馆');
    await add({ day: 1, kind: 'reservation', event: '14:30', latest: '14:15', duration: 60, reason: '已预约 14:30 入馆' });

    await openPlace('锦江之星酒店(成都春熙路太古里店)', 'B001C7WLO2');
    await add({ day: 1, kind: 'hotel', event: '17:10', latest: '17:00', duration: 25, reason: '已订酒店，按计划办理入住' });

    await openPlace('成都博物馆', 'B001C8SBG2');
    await add({ day: 2, duration: 60 });
    await page.setViewportSize({ width: 320, height: 568 });
    await openPlace('成都东站', 'B001C80DL2');
    await add({ day: 2, kind: 'station_departure', event: '18:00', reason: '已购返程车票', beforeSave: async () => {
      assert.equal(await dialog.locator('[data-stay-field]').isVisible(), false);
      assert.equal(await field('return_buffer').inputValue(), '40');
      assert.match(await dialog.locator('[data-arrangement-preview]').innerText(), /最晚 17:20 到站/);
      const box = await dialog.boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= 320);
      await shot('station-form-320');
    } });

    const before = await saved();
    assert.deepEqual(before.activities.filter(a => a.day === 1).map(a => a.arrangement.kind), ['station_arrival', 'reservation', 'hotel']);
    const reservation = before.activities.find(a => a.arrangement?.kind === 'reservation');
    const hotel = before.activities.find(a => a.arrangement?.kind === 'hotel');
    const station = before.activities.at(-1);
    const preceding = before.activities.find(a => a.day === 2 && !a.arrangement);
    assert.equal(station.fixed, 1040);
    assert.equal(station.duration, 40);
    assert.equal(station.arrangement.event_time, 1080);
    assert.equal(station.locked, true);
    assert.equal(hotel.arrangement.latest_arrival, 1020);
    await page.reload();
    assert.deepEqual(await saved(), before);
    await page.setViewportSize({ width: 390, height: 844 });
    await nav('今日');
    await page.locator('.today-page [data-card="' + reservation.id + '"]').filter({ hasText: '14:15 前到' }).waitFor();
    await page.locator('.today-page [data-card="' + hotel.id + '"]').filter({ hasText: '17:00 前到' }).waitFor();
    await page.locator('.today-page [data-action="day"][data-id="2"]').tap();
    const card = id => page.locator('.today-page [data-card="' + id + '"]');
    await card(station.id).filter({ hasText: '17:20 前到' }).waitFor();

    await card(preceding.id).locator('.time-range').tap();
    await field('start_time').fill('16:30');
    await field('end_time').fill('17:21');
    await tap('保存');
    await dialog.locator('.form-feedback').filter({ hasText: /晚于最晚到站时间 17:20/ }).waitFor();
    assert.deepEqual(await saved(), before);
    assert.ok(routeResults.includes(200));
    await shot('deadline-conflict-390');
    await tap('取消');

    await card(station.id).getByRole('button', { name: '成都东站详情', exact: true }).tap();
    await dialog.locator('.arrangement-detail').filter({ hasText: '17:20 前到' }).waitFor();
    await shot('station-detail-390');
    await tap('主动解锁'); await tap('继续保留');
    assert.equal(await dialog.locator('h2').textContent(), '成都东站');
    assert.equal((await saved()).activities.find(a => a.id === station.id).locked, true);
    await tap('主动解锁'); await tap('我确认解除锁定');
    await dialog.locator('.arrangement-detail').filter({ hasText: '已解锁' }).waitFor();
    const unlocked = (await saved()).activities.find(a => a.id === station.id);
    assert.equal(unlocked.planned_start, 1040);
    assert.equal(unlocked.arrangement.event_time, 1080);
    assert.equal(unlocked.reason, station.reason);
    await tap('编辑安排'); await field('return_buffer').fill('50'); await tap('保存修改');
    await dialog.locator('.arrangement-detail').filter({ hasText: '17:10 前到' }).waitFor();
    const relocked = (await saved()).activities.find(a => a.id === station.id);
    assert.equal(relocked.locked, false);
    assert.equal(relocked.arrangement.buffer_minutes, 50);
    assert.equal(relocked.fixed, 1030);
    await tap('重新锁定安排');
    assert.equal((await saved()).activities.find(a => a.id === station.id).locked, true);
    await tap('关闭弹窗');
    await nav('地点');

    await openPlace('成都武侯祠博物馆', 'B0FFFVDDR5');
    assert.match(await dialog.locator('.venue-guide').innerText(), /武侯祠博物馆文物区[\s\S]*实名预约/);
    assert.equal(await dialog.locator('.venue-guide a').getAttribute('href'), 'https://whpww.cdwuhouci.cn/login');
    await tap('关闭弹窗');
    await openPlace('成都武侯祠博物馆', 'B0FFFTBGPP');
    assert.equal(await dialog.locator('.venue-guide').count(), 0);
    await tap('关闭弹窗');
    await create('杭州');
    await openPlace('浙江省博物馆之江馆区', 'B0I15SU50Z');
    assert.match(await dialog.locator('.venue-guide').innerText(), /之江馆区[\s\S]*免预约/);
    assert.equal(await dialog.locator('.venue-guide a').getAttribute('href'), 'https://zjpc.zjmuseum.com.cn/museum/');
    await shot('venue-zhejiang');
    assert.deepEqual(errors, []);
    console.log('A04 real AMap flow passed: four arrangement types, re-open, deadline conflict, unlock/relock, detail returns, three venue identities.');
  } finally { await browser.close(); }
})().catch(error => { console.error(redact(error.stack || error)); process.exitCode = 1; });
