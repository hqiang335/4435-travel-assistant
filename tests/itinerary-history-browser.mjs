import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4391';
const evidence = process.env.EVIDENCE_DIR;
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH });
const checks = [], errors = [];
const by = (page, name) => page.getByRole('button', { name, exact: true });
const read = page => page.evaluate(() => {
  const lib = JSON.parse(localStorage.getItem('manxing-trips-v2'));
  return lib.trips[lib.active_id];
});
const visible = trip => { const copy = { ...trip }; delete copy.version; return copy; };
async function expectTrip(page, expected, version) {
  await page.waitForFunction(v => {
    const lib = JSON.parse(localStorage.getItem('manxing-trips-v2'));
    return lib.trips[lib.active_id].version === v;
  }, version);
  assert.deepEqual(visible(await read(page)), visible(expected));
}
async function arrows(page, undo, redo) {
  assert.equal(await by(page, '撤回上次修改').isEnabled(), undo);
  assert.equal(await by(page, '重做上次撤销').isEnabled(), redo);
}
async function shot(page, name) {
  if (evidence) await page.screenshot({ path: join(evidence, name + '.png'), animations: 'disabled' });
}
async function setup(mobile = false) {
  const context = await browser.newContext({ locale: 'zh-CN', serviceWorkers: 'block',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 850 }, isMobile: mobile, hasTouch: mobile });
  context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
  await context.route('**/api/map-config*', route => route.fulfill({ json: { enabled: false } }));
  const page = await context.newPage();
  page.setDefaultTimeout(6500);
  await page.goto(base);
  await page.evaluate(async () => {
    const { initial, createTrip } = await import('/demo/trip.js');
    const { writeSavedTrip } = await import('/demo/trip-store.js');
    const second = createTrip({ city: '杭州', startDate: '2027-01-01', endDate: '2027-01-02' });
    writeSavedTrip(localStorage, { ...second, id: 'second-trip' }, null);
    const trip = initial(true);
    const row = (id, place, parent) => ({ id, place, day: 1, duration: 30, ...(parent && { parent_activity_id: parent }) });
    trip.activities = [row('P', 'park'), row('X', 'tea', 'P'), row('Y', 'coffee', 'P'), row('M', 'museum')];
    writeSavedTrip(localStorage, trip, null);
  });
  await page.reload();
  await by(page, '今日').click();
  return { page, context };
}
async function date(page, start) {
  await by(page, '修改行程日期').click();
  await page.getByLabel('出发日期').fill(start);
  await by(page, '保存日期').click();
  await page.locator('#modal').waitFor({ state: 'hidden' });
  return read(page);
}
async function switchTo(page, id) {
  await by(page, '切换行程').click();
  await page.locator(`[data-action="open-trip"][data-id="${id}"]`).click();
  await page.locator('#modal').waitFor({ state: 'hidden' });
  await by(page, '今日').click();
}
async function rapid(page, shortcut) {
  // Queue physical key presses while the storage lock is held by another task.
  await page.evaluate(() => new Promise(acquired => {
    void navigator.locks.request('manxing-trip-library', () => new Promise(release => {
      window.releaseHistoryTestLock = release; acquired();
    }));
  }));
  for (let i = 0; i < 3; i++) await page.keyboard.press(shortcut);
  await page.evaluate(() => window.releaseHistoryTestLock());
}

try {
  if (evidence) await mkdir(evidence, { recursive: true });
  const { page: p, context } = await setup();
  const original = await read(p);
  await arrows(p, false, false);
  const dated = await date(p, '2027-01-06');
  await p.locator('[data-reorder-handle][data-id="Y"]').focus();
  await p.keyboard.press('ArrowUp');
  await p.waitForFunction(() => [...document.querySelectorAll('.timeline [data-card]')].map(e => e.dataset.card).join() === 'P,Y,X,M');
  const sorted = await read(p);
  await by(p, '费用').click();
  await by(p, '记一笔支出').click();
  const form = p.locator('#expense-form'), name = form.locator('[name=name]');
  await name.pressSequentially('Lunch');
  const platformKey = await p.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
  await p.keyboard.press(platformKey + '+z');
  assert.notEqual(await name.inputValue(), 'Lunch');
  await expectTrip(p, sorted, sorted.version);
  await name.fill('午饭');
  await form.locator('[name=amount]').fill('25');
  await form.locator('[name=category]').selectOption('餐饮');
  await p.locator('[form="expense-form"][type="submit"]').click();
  await p.locator('#modal').waitFor({ state: 'hidden' });
  const paid = await read(p);
  assert.equal(paid.expenses.at(-1).amount_fen, 2500);
  let v = paid.version;
  assert.equal(v, original.version + 3);
  await by(p, '今日').click();
  for (const expected of [sorted, dated, original]) {
    await by(p, '撤回上次修改').click();
    await expectTrip(p, expected, ++v);
  }
  await arrows(p, false, true);
  await p.reload(); await by(p, '今日').click(); await arrows(p, false, true);
  for (const expected of [dated, sorted, paid]) {
    await p.keyboard.press('Control+y'); await expectTrip(p, expected, ++v);
    if (expected === sorted) await shot(p, 'desktop-history');
  }
  await arrows(p, true, false);
  checks.push('改期、区域内排序、记账逐步撤销，刷新后逐项重做，表单保留原生快捷键');

  await by(p, '地图').click();
  await p.locator('#map-host [data-activity]').first().waitFor();
  await p.keyboard.press('Meta+z'); await expectTrip(p, sorted, ++v);
  await p.keyboard.press('Control+z'); await expectTrip(p, dated, ++v);
  const mapOrder = () => p.locator('#map-host [data-activity]').evaluateAll(pins => pins.map(p => p.dataset.activity));
  assert.deepEqual(await mapOrder(), ['P', 'X', 'Y', 'M']);
  await p.keyboard.press('Meta+Shift+z'); await expectTrip(p, sorted, ++v);
  assert.deepEqual(await mapOrder(), ['P', 'Y', 'X', 'M']);
  await p.keyboard.press('Control+Shift+z'); await expectTrip(p, paid, ++v);
  await by(p, '今日').click();
  await rapid(p, 'Control+z'); v += 3; await expectTrip(p, original, v);
  await rapid(p, 'Control+y'); v += 3; await expectTrip(p, paid, v);
  checks.push('地图行程顺序随快捷键更新，锁等待期间快速连按三次撤销、三次重做均无丢步');

  await by(p, '更多操作').click();
  await p.locator('#modal [data-action=undo]').click(); await expectTrip(p, sorted, ++v);
  await p.locator('#modal [data-action=redo]').click(); await expectTrip(p, paid, ++v);
  await p.locator('#modal [data-action=close]').first().click();
  await p.locator('#modal').waitFor({ state: 'hidden' });
  await by(p, '撤回上次修改').click(); await expectTrip(p, sorted, ++v);
  await switchTo(p, 'second-trip'); await arrows(p, false, false);
  await switchTo(p, original.id); await arrows(p, true, true);
  await by(p, '修改行程日期').click(); await by(p, '取消').click();
  await p.locator('#modal').waitFor({ state: 'hidden' }); await arrows(p, true, true);
  const secondTab = await context.newPage();
  await secondTab.goto(base); await by(secondTab, '今日').click();
  await by(secondTab, '重做上次撤销').click(); await expectTrip(p, paid, ++v);
  await p.waitForFunction(() => document.querySelector('.history-actions [data-action=redo]').disabled);
  await by(p, '撤回上次修改').click(); await expectTrip(p, sorted, ++v);
  const branched = await date(p, '2027-02-02'); v++;
  await arrows(p, true, false); await expectTrip(p, branched, v);
  await by(p, '撤回上次修改').click(); await expectTrip(p, sorted, ++v);
  await by(p, '重做上次撤销').click(); await expectTrip(p, branched, ++v);
  checks.push('更多菜单、两份行程隔离、取消表单、跨标签页同步、撤销后新编辑建立独立分支');

  await by(p, '更多操作').click(); await by(p, '分享只读快照').click();
  const shared = await p.locator('#share-url').inputValue();
  const guest = await context.newPage(); await guest.goto(shared); await by(guest, '今日').click();
  await arrows(guest, false, false);
  await guest.keyboard.press('Control+z'); await guest.keyboard.press('Control+y'); await expectTrip(p, branched, v);
  checks.push('只读分享的箭头禁用，快捷键无法更改原行程');
  await context.close();

  const assistant = await setup(), a = assistant.page, before = await read(a);
  const next = { ...before, activities: before.activities.map(x => x.id === 'X' ? { ...x, duration: 45 } : x) };
  const proposal = { id: 'test-history-proposal', trip_id: before.id, base_version: before.version, day: 1,
    before: [], after: [], summary: '茶社多留 15 分钟', comparison: '30 分钟 → 45 分钟', next };
  await a.evaluate(async ({ before, proposal }) => {
    const { newThread, updateThread } = await import('/demo/assistant-memory.js');
    const thread = newThread({ trip: before, day: 1 });
    thread.messages.push({ id: 'reply', role: 'assistant', content: '建议调整停留时间', blocks: [{ type: 'proposal', proposal }] });
    await updateThread(thread.id, () => thread);
  }, { before, proposal });
  let requests = 0;
  await a.route('**/api/assistant/accept', route => {
    const payload = route.request().postDataJSON();
    assert.equal(payload.current.version, before.version); assert.equal(payload.proposal.id, proposal.id);
    requests++;
    return route.fulfill({ json: { ok: true, next: { ...next, version: before.version + 1 } } });
  });
  await by(a, '打开旅行助手').click(); await by(a, '接受并更新行程').click();
  await by(a, '已保存到行程').waitFor(); await by(a, '收起旅行助手').click();
  const applied = { ...next, accepted_proposals: [proposal.id] };
  await expectTrip(a, applied, before.version + 1);
  await by(a, '撤回上次修改').click(); await expectTrip(a, before, before.version + 2);
  await by(a, '打开旅行助手').click(); assert.equal(await by(a, '曾保存到行程').isDisabled(), true);
  await by(a, '收起旅行助手').click(); await by(a, '重做上次撤销').click();
  await expectTrip(a, applied, before.version + 3);
  await by(a, '打开旅行助手').click(); assert.equal(await by(a, '已保存到行程').isDisabled(), true);
  assert.equal(requests, 1);
  checks.push('受控提案回包，经聊天确认保存；撤销与重做同步停留时长和建议状态，全程仅请求接受一次');
  await assistant.context.close();

  const mobile = await setup(true), m = mobile.page;
  const start = await read(m), one = await date(m, '2027-03-01'), two = await date(m, '2027-03-09');
  let mv = two.version;
  for (const expected of [one, start]) { await by(m, '撤回上次修改').tap(); await expectTrip(m, expected, ++mv); }
  for (const expected of [one, two]) {
    await by(m, '重做上次撤销').tap(); await expectTrip(m, expected, ++mv);
    if (expected === one) {
      await arrows(m, true, true); await shot(m, 'mobile-history');
      await m.setViewportSize({ width: 320, height: 660 });
      const [left, right] = await Promise.all([by(m, '撤回上次修改').boundingBox(), by(m, '重做上次撤销').boundingBox()]);
      assert.ok(left.x + left.width <= right.x && right.x + right.width <= 320 && left.y === right.y);
      assert.ok(left.width >= 44 && right.height >= 44);
    }
  }
  await arrows(m, true, false);
  checks.push('手机触屏仿真连续点按撤销与重做，320 像素窄屏两按钮同排且可点区域至少 44 像素');
  assert.deepEqual(errors, []);
  const result = { browser: await browser.version(), data: '本机网页，受控示例行程，真实本机存储与键盘/触摸输入', checks, errors };
  if (evidence) await writeFile(join(evidence, 'checks.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); }
