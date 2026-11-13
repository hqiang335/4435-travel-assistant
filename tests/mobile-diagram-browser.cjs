// Exercise the diagram and sample paths independently of local AMap configuration.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4187';
const directory = process.env.DEMO_SCREENSHOTS || 'qa/a02';

async function checkPhone(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN',
  });
  try {
    await context.route('**/api/map-config', route => route.fulfill({ json: { enabled: false } }));
    await context.route('**/api/places/**', route => route.fulfill({
      status: 503, json: { ok: false, code: 'PLACES_UNCONFIGURED', message: '真实地点搜索尚未配置' },
    }));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const button = name => page.getByRole('button', { name, exact: true });
    const tap = name => button(name).tap();
    const nav = name => page.locator('.bottom-nav').getByRole('button', { name, exact: true }).tap();
    const action = name => page.locator('#modal [data-action="' + name + '"]');
    const screenshot = name => page.screenshot({ path: directory + '/after-' + width + '-' + name + '.png', animations: 'disabled' });
    const saved = () => page.evaluate(() => {
      const library = JSON.parse(localStorage.getItem('manxing-trips-v2'));
      return library.trips[library.active_id];
    });
    const diagram = page.locator('.diagram-map');
    const pin = id => diagram.locator('[data-activity="' + id + '"]');
    const scroller = page.locator('.map-sheet .timeline');
    const mapPage = page.locator('.map-page');
    const dialog = page.locator('#modal');
    const card = id => page.locator('.today-page [data-card="' + id + '"]');
    const chooseStop = id => card(id).locator('.stop-pick').tap();
    const scroll = () => scroller.evaluate(el => el.scrollTop);
    const closed = () => page.locator('#modal').waitFor({ state: 'hidden' });
    async function fits() {
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      const footer = await page.locator('.bottom-nav').boundingBox();
      assert.ok(footer.y + footer.height <= height + 1);
    }
    async function summaryFits() {
      assert.equal(await mapPage.getAttribute('data-sheet'), 'half');
      assert.equal(await scroller.count(), 0, 'the summary has no timeline to scroll');
      const summary = await page.locator('.sheet-selected').boundingBox();
      const footer = await page.locator('.bottom-nav').boundingBox();
      assert.ok(Math.abs(summary.y + summary.height - footer.y) <= 1, 'the summary ends at the bottom navigation');
      assert.ok(await page.locator('.sheet-selected img').isVisible());
      assert.match(await page.locator('.sheet-selected .eyebrow').innerText(), /当前选中/);
    }
    async function selectedCardInView(id) {
      const title = await scroller.locator('[data-card="' + id + '"].selected .stop-pick strong').boundingBox();
      const viewport = await scroller.boundingBox();
      assert.ok(title && title.y >= viewport.y - 1 && title.y + title.height <= viewport.y + viewport.height + 1,
        'the selected stop is visible inside the expanded timeline');
    }
    await page.goto(base);
    await diagram.waitFor();
    await fits();
    assert.equal(await button('地图').getAttribute('aria-current'), 'page');
    assert.equal(await diagram.locator('.diagram-pin').count(), 6);
    assert.match(await page.locator('#map-status').innerText(), /示意地图/);
    await summaryFits();
    await screenshot('home');

    const controls = await page.locator('.map-controls').boundingBox();
    const dates = await page.locator('.map-date').boundingBox();
    assert.ok(dates.x + dates.width <= controls.x, 'date selector does not cover the map controls');
    await tap('放大地图');
    const zoom = await diagram.getAttribute('data-zoom');
    assert.ok(Number(zoom) > 1);
    await tap('我的位置');
    assert.equal(await diagram.getAttribute('data-zoom'), zoom);
    assert.equal(await diagram.locator('.diagram-location').innerText(), '示例位置');
    assert.equal(await button('我的位置').getAttribute('aria-pressed'), 'true');
    await page.locator('#toast.visible').waitFor({ state: 'hidden' });
    await screenshot('map');
    await tap('行程总览');
    assert.equal(await diagram.getAttribute('data-zoom'), '1');

    await tap('展开行程');
    assert.equal(await page.locator('.map-page').getAttribute('data-sheet'), 'expanded');
    for (const id of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) {
      await pin(id).tap();
      assert.equal(await pin(id).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.map-sheet [data-card="' + id + '"].selected').count(), 1);
    }
    const readingPosition = await scroll();
    assert.ok(readingPosition > 0);
    await tap('缩小行程');
    await summaryFits();
    await tap('收起行程');
    assert.equal(await mapPage.getAttribute('data-sheet'), 'collapsed');
    assert.equal(await page.locator('.sheet-selected img').isVisible(), false);
    await nav('今日');
    await screenshot('today');
    await nav('地图');
    assert.equal(await mapPage.getAttribute('data-sheet'), 'collapsed');
    await tap('查看摘要');
    await summaryFits();
    await tap('展开行程');
    assert.equal(await scroll(), readingPosition, 'scroll position survives collapse and switching tabs');
    await tap('收起行程');
    await pin('a1').tap();
    await summaryFits();
    assert.equal(await page.locator('.sheet-selected h2').textContent(), '鹤鸣茶社');
    await tap('展开行程');
    await selectedCardInView('a1');

    await tap('缩小行程');
    await pin('a3').tap();
    await pin('a6').tap();
    await summaryFits();
    await tap('展开行程');
    await selectedCardInView('a6');

    await page.locator('.map-sheet [data-card="a2"] [data-action="select"]').tap();
    assert.equal(await pin('a2').getAttribute('aria-pressed'), 'true');

    await page.locator('.sheet-selected').getByRole('button', { name: '人民公园详情', exact: true }).tap();
    const expenseButton = await button('为人民公园记一笔').boundingBox();
    const detailBody = await page.locator('.dialog-body').boundingBox();
    assert.ok(expenseButton.y + expenseButton.height <= detailBody.y + detailBody.height, 'expense entry fits in the opening detail view');
    await screenshot('detail');
    await tap('为人民公园记一笔');
    const initial = await saved();
    assert.equal(await page.locator('#expense-form [name="date"]').inputValue(), initial.days[0].date);
    assert.match(await page.locator('.expense-context').innerText(), /人民公园/);
    await page.locator('#expense-form [name="amount"]').fill('128.51');
    await page.locator('#expense-form [name="category"]').selectOption('餐饮');
    const splitMode = width === 320 ? 'all' : 'selected';
    const splitSelect = page.locator('#expense-form [name="splitMode"]');
    assert.deepEqual(await splitSelect.locator('option').evaluateAll(options => options.map(o => o.value)), ['self', 'selected', 'all']);
    await splitSelect.selectOption(splitMode);
    if (splitMode === 'selected') {
      await tap('保存记录');
      assert.match(await page.locator('.form-feedback').innerText(), /请选择这笔费用的分摊人/);
      await page.getByRole('checkbox', { name: '同行人 1', exact: true }).check();
      assert.equal(await page.locator('.form-feedback').innerText(), '');
    }
    const note = '公园门口小吃\n含打包费 <外带>';
    await page.locator('#expense-form [name="note"]').fill(note);
    await screenshot('expense-form');
    await tap('保存记录');
    assert.equal(await dialog.locator('h2').textContent(), '人民公园');
    assert.equal(await dialog.locator('.expense-saved').textContent(), '已保存这笔支出');
    assert.equal(await dialog.locator('.expense-note').textContent(), note);
    assert.equal(await button('地图').getAttribute('aria-current'), 'page');
    await screenshot('expense-returned-to-place');
    await tap('为人民公园记一笔');
    await tap('取消');
    assert.equal(await dialog.locator('h2').textContent(), '人民公园');
    await tap('关闭弹窗');
    await closed();
    await nav('费用');
    assert.equal(await button('费用').getAttribute('aria-current'), 'page');
    const personal = splitMode === 'all' ? 184.26 : 120;
    const ownShare = splitMode === 'all' ? '¥64.26' : '¥0.00';
    const spent = page.locator('.personal-spent');
    const progress = page.getByRole('progressbar', { name: '个人预算使用进度' });
    assert.equal(await spent.innerText(), '¥' + personal.toFixed(2));
    assert.equal(await page.locator('.expense-list .personal-expense').innerText(), ownShare + '\n我的份额');
    assert.ok(Math.abs(Number(await progress.getAttribute('aria-valuenow')) - personal / 600 * 100) < .00001);
    assert.match(await page.locator('.expense-list').innerText(), /人民公园/);
    assert.equal(await page.locator('.expense-list .expense-note').textContent(), note);
    assert.doesNotMatch(await page.locator('.estimate-panel').innerText(), /128\.51/);
    const paid = await saved();
    assert.deepEqual(paid.activities, initial.activities);
    assert.equal(paid.expenses[0].amount_fen, 12851);
    assert.equal(paid.expenses[0].place_id, 'park');
    assert.deepEqual(paid.expenses[0].split, { mode: splitMode, participants: splitMode === 'all' ? [0, 1] : [1] });
    await fits();
    await page.locator('#toast.visible').waitFor({ state: 'hidden' });
    await screenshot('budget');
    await page.locator('.expense-list summary').tap();
    assert.match(await page.locator('.expense-list .expense-split > p').innerText(), /整笔金额[\s\S]*¥128\.51/);
    const shares = await page.locator('.expense-list .expense-split li strong').allTextContents();
    assert.deepEqual(shares, splitMode === 'all' ? ['¥64.26', '¥64.25'] : ['¥128.51']);
    await page.locator('.expense-list .expense-split li').last().scrollIntoViewIfNeeded();
    await screenshot('expense');
    await nav('今日');
    const placeBadge = card('a2').locator('.recorded-expense');
    assert.match(await placeBadge.innerText(), /已记 1 笔/);
    assert.equal(await page.locator('.today-page .timeline .recorded-expense').count(), 1);
    await placeBadge.scrollIntoViewIfNeeded();
    await screenshot('place-expense-card');
    await placeBadge.tap();
    const linked = page.locator('.place-expense-list');
    assert.match(await page.locator('.detail-expense').innerText(), /当天 · 已记 1 笔/);
    assert.equal(await linked.locator('.expense-note').textContent(), note);
    assert.equal(await linked.locator('.personal-expense').innerText(), ownShare + '\n我的份额');
    assert.equal(await button('为人民公园记一笔').isVisible(), true);
    const linkedBox = await linked.boundingBox(), dialogBox = await page.locator('.dialog-body').boundingBox();
    assert.ok(linkedBox.y >= dialogBox.y && linkedBox.y < dialogBox.y + dialogBox.height);
    await linked.locator('summary').tap();
    assert.match(await linked.locator('.expense-split > p').innerText(), /¥128\.51/);
    await linked.locator('li').last().scrollIntoViewIfNeeded();
    await screenshot('place-expenses');
    await tap('关闭弹窗');
    await page.reload();
    await nav('今日');
    assert.match(await placeBadge.innerText(), /已记 1 笔/);
    await nav('费用');
    assert.deepEqual(await saved(), paid);
    assert.equal(await spent.innerText(), '¥' + personal.toFixed(2));
    assert.match(await page.locator('.expense-list').innerText(), new RegExp(ownShare.replace('.', '\\.')));
    assert.equal(await page.locator('.expense-list .expense-note').textContent(), note);
    await tap('更多操作');
    await tap('分享只读快照');
    const snapshotIncludesExpenses = await page.locator('#share-url').evaluate(el => {
      const encoded = new URLSearchParams(new URL(el.value).hash.slice(1)).get('plan');
      return Object.hasOwn(JSON.parse(decodeURIComponent(escape(atob(encoded)))), 'expenses');
    });
    assert.equal(snapshotIncludesExpenses, false);
    await tap('关闭弹窗');
    assert.equal(await dialog.locator('h2').textContent(), '更多');
    await tap('关闭弹窗');
    await nav('今日');
    await tap('撤回上次修改');
    assert.equal((await saved()).expenses?.length || 0, 0);
    assert.equal(await placeBadge.count(), 0);
    if (width === 390) {
      await tap('人民公园详情');
      await tap('为人民公园记一笔');
      await page.locator('#expense-form [name="date"]').selectOption(initial.days[1].date);
      await page.locator('#expense-form [name="amount"]').fill('20');
      await page.locator('#expense-form [name="category"]').selectOption('交通');
      await tap('保存记录');
      assert.equal(await dialog.locator('h2').textContent(), '人民公园');
      const other = dialog.locator('.other-place-expenses[open]');
      assert.match(await other.locator('.personal-expense').innerText(), /¥20\.00/);
      assert.equal(await button('今日').getAttribute('aria-current'), 'page');
      await tap('关闭弹窗');
      await tap('撤回上次修改');
    }
    await nav('费用');
    assert.equal(await spent.innerText(), '¥120.00');
    if (width === 390) {
      for (const [limit, value, status] of [
        ['120', '100', /预算已用完/], ['100', '100', /已用 120% · 超出 ¥20\.00/],
        ['0', null, /个人预算为 ¥0 · 超出 ¥120\.00/], ['600', '20', /剩余 ¥480\.00/],
      ]) {
        await tap('编辑每人预算');
        await page.locator('#budget-form [name="budget"]').fill(limit);
        await tap('保存预算');
        await closed();
        if (value === null) assert.equal(await progress.count(), 0);
        else assert.equal(await progress.getAttribute('aria-valuenow'), value);
        assert.match(await page.locator('.paid-summary p').innerText(), status);
      }
    }
    await nav('今日');

    assert.equal(await page.locator('.next-card').count(), 0);
    assert.equal(await page.locator('.today-page .stop-actions').count(), 0);
    const lateStop = card('a4');
    await lateStop.locator('.stop-pick').scrollIntoViewIfNeeded();
    await chooseStop('a4');
    assert.equal(await lateStop.locator('.stop-pick').getAttribute('aria-expanded'), 'true');
    assert.match(await lateStop.locator('.stop-address').innerText(), /天府广场附近/);
    const inlineAdjust = await lateStop.locator('.stop-extend').boundingBox();
    const todayTop = (await page.locator('.today-page').boundingBox()).y;
    const navTop = (await page.locator('.bottom-nav').boundingBox()).y;
    assert.ok(inlineAdjust.y >= todayTop && inlineAdjust.y + inlineAdjust.height <= navTop, 'the action is reachable from the tapped card');
    assert.ok(await page.locator('.today-page').evaluate(el => el.scrollTop > 0), 'opening a later stop must not return to the top');
    await page.locator('#toast.visible').waitFor({ state: 'hidden' });
    await screenshot('today-inline');
    await chooseStop('a6');
    assert.equal(await lateStop.locator('.stop-actions').count(), 0);
    await tap('查看安排');
    assert.equal(await dialog.locator('h2').textContent(), '这项安排已锁定');
    await tap('继续保留');
    await chooseStop('a2');
    await tap('调整后续安排');
    assert.equal(await action('strategy').count(), 2);
    assert.match(await page.locator('.change-list').innerText(), /街角休息/);
    await tap('保留原计划');
    await nav('地图');
    await tap('更多操作');
    const tools = dialog.locator('.more-tools');
    await tools.locator('summary').tap();
    await button('模拟接口失败').scrollIntoViewIfNeeded();
    const menuScroll = await dialog.locator('.dialog-body').evaluate(el => el.scrollTop);
    await tap('模拟接口失败');
    await page.keyboard.press('Escape');
    assert.equal(await dialog.locator('h2').textContent(), '更多');
    assert.equal(await tools.getAttribute('open'), '');
    assert.equal(await dialog.locator('.dialog-body').evaluate(el => el.scrollTop), menuScroll);
    await screenshot('more-return');
    await tap('规则调整');
    await page.locator('#prompt-form input').fill('多停留30分钟');
    await tap('查看建议');
    assert.match(await page.locator('.proposal-intro').innerText(), /多留 30 分钟/);
    await tap('保留原计划');
    assert.equal(await dialog.locator('h2').textContent(), '更多');
    assert.equal(await tools.getAttribute('open'), '');
    await tap('关闭弹窗');
    await tap('第2天');
    assert.equal(await diagram.locator('.diagram-pin').count(), 3);
    await nav('今日');
    await chooseStop('b1');
    await tap('调整后续安排');
    await action('accept').waitFor();
    assert.equal(await action('strategy').count(), 0);
    assert.match(await page.locator('.change-list').innerText(), /大慈寺[\s\S]*11:50/);
    assert.doesNotMatch(await page.locator('#modal').innerText(), /博物馆|街角休息/);
    await tap('接受调整');
    await closed();
    assert.equal((await saved()).activities.find(a => a.id === 'b1').duration, 135);
    await tap('撤回上次修改');
    assert.equal((await saved()).activities.find(a => a.id === 'b1').duration, 90);

    const old = await saved();
    await tap('更多操作');
    await tap('新建行程');
    await page.locator('#new-trip-form [name="city"]').fill('杭州');
    await page.locator('#new-trip-form [name="startDate"]').fill('2026-11-14');
    await page.locator('#new-trip-form [name="endDate"]').fill('2026-11-15');
    await page.locator('#new-trip-form [name="party"]').fill('3');
    await screenshot('new');
    await tap('创建行程');
    await tap('添加第一站');
    assert.ok(await button('把选中地点排入行程').isDisabled());
    await tap('使用示例地点');
    await page.locator('#search').fill('公园');
    await tap('搜索');
    assert.match(await page.locator('#search-message').innerText(), /找到 1 个示例地点/);
    await tap('收藏城市公园（示例）');
    await tap('排入城市公园（示例）');
    await tap('确认排入');
    await closed();
    await fits();
    assert.equal((await saved()).activities.length, 1);
    await nav('地点');
    await tap('切回高德搜索');
    await tap('使用示例地点');
    await page.locator('input[data-check="sample-tea"]').check();
    await page.locator('input[data-check="sample-museum"]').check();
    await tap('把选中地点排入行程');
    await page.locator('#batch-form [name="day"]').selectOption('2');
    await tap('排入行程');
    await closed();
    await tap('查看第 2 天');
    assert.equal((await saved()).activities.filter(a => a.day === 2).length, 2);
    assert.match(await page.locator('.transport').innerText(), /交通待核验/);
    await nav('地图');
    assert.equal(await diagram.locator('.diagram-pin').count(), 2);
    await tap('第1天');
    assert.equal(await diagram.locator('.diagram-pin').count(), 1);
    await nav('今日');
    const firstStop = (await saved()).activities.find(a => a.day === 1);
    await card(firstStop.id).locator('.time-range').tap();
    await page.locator('#time-form [name="end_time"]').fill('10:30');
    await tap('保存');
    await closed();
    const edited = await saved();
    assert.equal(edited.activities.find(a => a.day === 1).duration, 90);
    await page.reload();
    await diagram.waitFor();
    assert.deepEqual(await saved(), edited);
    await nav('今日');
    await tap('撤回上次修改');
    assert.equal((await saved()).activities.find(a => a.day === 1).duration, 60);
    assert.deepEqual(await page.evaluate(id => JSON.parse(localStorage.getItem('manxing-trips-v2')).trips[id], old.id), old);
    assert.deepEqual(errors, []);
    console.log(width + '×' + height + ' passed: map controls, panel, expense, replanning, create/add/edit/reload/undo');
  } finally {
    await context.close();
  }
}

(async () => {
  fs.mkdirSync(directory, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  try {
    for (const [width, height] of [[320, 568], [390, 844]]) await checkPhone(browser, width, height);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
