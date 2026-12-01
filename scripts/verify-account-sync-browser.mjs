// Run against a disposable local SQLite server. Every write uses the application's browser UI.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({ options: {
  url: { type: 'string', default: 'http://127.0.0.1:4206' },
  out: { type: 'string' },
} });
const base = new URL(options.url);
if (!['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname)) {
  throw new Error('Run this acceptance test on a disposable loopback database.');
}
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { headless: true, executablePath: process.env.CHROME_PATH }
  : { headless: true, channel: 'chrome' });
const desktopSize = { width: 1280, height: 860 };
const phoneSize = { width: 390, height: 844 };
const checks = [], screens = [], pageErrors = [];
const observations = {};
const responses = {};
const fixture = {
  city: '广州',
  preference: '在行程里留半小时坐下喝茶',
  guestExpense: '午间茶点',
  phoneExpense: '地铁一日票',
  offlineExpense: '雨天寄存',
  question: '你好',
};
const runId = randomBytes(6).toString('hex');
const credentials = {
  owner: { email: 'tour_' + runId + '@example.test', password: randomBytes(24).toString('base64url') },
  other: { email: 'new_' + runId + '@example.test', password: randomBytes(24).toString('base64url') },
};
const checked = name => { checks.push(name); console.info('✓', name); };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const firstTrip = page => page.locator('.trip-switch');
const modal = page => page.locator('#modal[open]');
let stage = '启动';

async function createDevice(viewport, mobile = false) {
  const context = await browser.newContext({
    viewport, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', isMobile: mobile, hasTouch: mobile,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('response', res => {
    const path = new URL(res.url()).pathname;
    if (path.startsWith('/api/account/')) {
      const key = res.request().method() + ' ' + path + ' ' + res.status();
      responses[key] = (responses[key] || 0) + 1;
    }
  });
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-account-open]:visible').first().waitFor();
  return { context, page };
}

async function screenshot(page, name, maskCredentials = true) {
  if (!options.out) return;
  await page.evaluate(() => document.fonts.ready);
  // Generated account identifiers and password fields are unrelated to the evidence.
  const mask = [
    page.getByText(credentials.owner.email, { exact: false }),
    page.getByText(credentials.other.email, { exact: false }),
    page.locator('input[type=password],input[autocomplete=username]'),
  ];
  await page.screenshot({ path: join(options.out, name + '.png'), animations: 'disabled', mask: maskCredentials ? mask : [] });
  screens.push({ file: name + '.png', viewport: page.viewportSize() });
}

async function closeModal(page) {
  if (!await modal(page).isVisible()) return;
  await button(page, '关闭弹窗').click();
  // Some nested settings dialogs return to their parent menu.
  if (await modal(page).isVisible()) {
    await page.keyboard.press('Escape');
  }
  await modal(page).waitFor({ state: 'hidden' });
}

async function account(page) {
  await page.locator('[data-account-open]:visible').first().click();
  await modal(page).waitFor();
}

async function authenticate(page, identity, register = false) {
  await account(page);
  if (register) await page.locator('[data-account-mode="register"]').click();
  const form = page.locator('#account-form');
  if (register && identity === credentials.owner) {
    assert.equal(await form.getByLabel('邮箱').getAttribute('type'), 'email');
    assert.equal(await form.getByLabel('密码').inputValue(), '');
    assert.equal(await form.getByLabel('邮箱').inputValue(), '');
    await screenshot(page, 'email-registration', false);
  }
  await form.getByLabel('邮箱').fill(identity.email);
  await form.locator('[name=password]').fill(identity.password);
  const accepted = page.waitForResponse(r =>
    new URL(r.url()).pathname === '/api/account/' + (register ? 'register' : 'login') && r.request().method() === 'POST');
  await form.locator('[type=submit]').click();
  const response = await accepted;
  assert.ok(response.ok(), 'Login response HTTP ' + response.status());
  await form.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: /^我的账号/ }).first().waitFor();
}

async function logout(page) {
  await account(page);
  await page.locator('[data-account-logout]').click();
  await button(page, '登录账号').first().waitFor();
}

async function createGuestTrip(page) {
  await button(page, '开始一份旅行').click();
  const form = page.locator('#new-trip-form');
  await form.locator('[name=city]').fill(fixture.city);
  await form.locator('[name=party]').fill('2');
  await form.locator('.trip-time-settings summary').click();
  await form.locator('[name=dayStart]').fill('08:30');
  // The application's default travel date stays valid when the test is rerun in the future.
  await button(page, '创建行程').click();
  await firstTrip(page).filter({ hasText: fixture.city }).waitFor();
}

async function showCosts(page) {
  await button(page, '费用').click();
  await page.locator('.cost-page').waitFor();
}

async function addExpense(page, name, amount, category) {
  await showCosts(page);
  await button(page, '记一笔支出').click();
  const form = page.locator('#expense-form');
  await form.locator('[name=name]').fill(name);
  await form.locator('[name=amount]').fill(amount);
  await form.locator('[name=category]').selectOption(category);
  await button(page, '保存记录').click();
  await page.locator('.expense-list').getByText(name, { exact: true }).waitFor();
}

async function openPreferences(page) {
  await button(page, '更多操作').click();
  await button(page, '长期旅游偏好').click();
  return page.locator('#modal .preference-editor');
}

async function addGuestConversation(page) {
  await button(page, '打开旅行助手').click();
  const input = page.getByRole('textbox', { name: '追问' });
  await input.fill(fixture.question);
  await input.press('Enter');
  await page.locator('.travel-chat article.assistant .assistant-prose').last().waitFor({ timeout: 60_000 });
  const answer = (await page.locator('.travel-chat article.assistant .assistant-prose').last().innerText()).trim();
  assert.ok(answer.length > 4, 'A complete greeting reply was rendered.');
  await button(page, '收起旅行助手').click();
  return answer;
}

async function openSyncedConversation(page) {
  await button(page, '打开旅行助手').click();
  await button(page, '历史对话').click();
  const thread = page.locator('[data-chat-thread]').filter({ hasText: fixture.question }).first();
  await thread.click();
  const chat = page.locator('article.assistant .assistant-prose:visible').last();
  await chat.waitFor();
  return (await chat.innerText()).trim();
}

async function readAccountWorkspace(page) {
  const session = await page.request.get(new URL('/api/account/session', base).href);
  assert.equal(session.status(), 200);
  const { user } = await session.json();
  assert.ok(user?.id, 'Expected a signed-in account.');
  const response = await page.request.get(new URL('/api/account/workspace', base).href, {
    headers: { 'X-Workspace-Account': user.id },
  });
  assert.equal(response.status(), 200);
  return response.json();
}

async function until(read, message, timeout = 35_000) {
  const started = Date.now();
  do {
    if (await read()) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() - started < timeout);
  assert.fail(message);
}

try {
  if (options.out) await mkdir(options.out, { recursive: true });
  const desktop = await createDevice(desktopSize);
  const mobile = await createDevice(phoneSize, true);
  const a = desktop.page, b = mobile.page;
  stage = '从创空间内嵌页进入邮箱登录';
  const wrapper = await desktop.context.newPage();
  const portal = new URL('/studio',base);
  portal.hostname = 'localhost';
  await wrapper.route(portal.href,route => route.fulfill({contentType:'text/html',body:'<iframe src="' + base.href + '"></iframe>'}));
  await wrapper.goto(portal.href);
  const frame = wrapper.frameLocator('iframe');
  await frame.getByRole('button',{name:'登录账号'}).first().click();
  const [direct] = await Promise.all([desktop.context.waitForEvent('page'),frame.getByRole('link',{name:'在独立页面登录'}).click()]);
  await direct.locator('#account-form').getByLabel('邮箱').waitFor();
  assert.equal(new URL(direct.url()).origin,base.origin);
  await direct.close();
  await wrapper.close();
  checked('从嵌入页点一次即可打开独立网址的邮箱登录表单');
  stage = '游客本机数据';
  const anonymous = await b.request.get(new URL('/api/account/workspace', base).href);
  assert.equal(anonymous.status(), 401);
  await createGuestTrip(a);
  await addExpense(a, fixture.guestExpense, '28.50', '餐饮');
  const prefs = await openPreferences(a);
  await prefs.locator('textarea').fill(fixture.preference);
  await prefs.locator('[type=submit]').click();
  await prefs.locator('.preference-list').getByText(fixture.preference, { exact: true }).waitFor();
  await closeModal(a);
  const guestAnswer = await addGuestConversation(a);
  await button(b, '开始一份旅行').waitFor();
  assert.equal(await firstTrip(b).count(), 0);
  checked('未登录的独立设备看不到游客行程，私有工作区接口返回 401');

  stage = '注册与显式导入';
  await authenticate(a, credentials.owner, true);
  const before = await readAccountWorkspace(a);
  assert.equal(JSON.stringify(before.documents).includes(fixture.guestExpense), false);
  if (!await a.locator('[data-account-import]').isVisible()) await account(a);
  await a.locator('[data-account-import]').click();
  await until(async () => JSON.stringify((await readAccountWorkspace(a)).documents).includes(fixture.guestExpense),
    'Explicit import must persist the guest expense in the account.');
  observations.importPanelOpenAfterSave = await a.locator('[data-account-import]').isVisible();
  await closeModal(a);
  await firstTrip(a).filter({ hasText: fixture.city }).waitFor();
  checked('注册后游客资料仍独立，主动导入后 SQLite 读回已有行程和原费用');

  stage = '第二设备登录';
  await authenticate(b, credentials.owner);
  await closeModal(b);
  await firstTrip(b).filter({ hasText: fixture.city }).waitFor({ timeout: 30_000 });
  await showCosts(b);
  await b.locator('.expense-list').getByText(fixture.guestExpense, { exact: true }).waitFor();
  assert.match(await b.locator('.personal-spent').innerText(), /28\.5/);
  assert.equal(await b.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true,
    'The signed-in app must fit the mobile viewport.');
  await screenshot(b, 'mobile-imported-expense');
  await button(b, '更多操作').click();
  await b.locator('#modal [data-action="day-times"]').click();
  assert.equal(await b.locator('#day-times-form [name="start-1"]').inputValue(), '08:30');
  await closeModal(b);
  const restoredPrefs = await openPreferences(b);
  await restoredPrefs.locator('.preference-list').getByText(fixture.preference, { exact: true }).waitFor();
  await closeModal(b);
  const restoredAnswer = await openSyncedConversation(b);
  assert.equal(restoredAnswer, guestAnswer);
  await screenshot(b, 'mobile-restored-conversation');
  await closeModal(b);
  if (await button(b, '收起旅行助手').isVisible()) await button(b, '收起旅行助手').click();
  checked('另一设备首次登录，从页面读回 08:30 的行程开始时间、原金额、长期偏好和同一段问答');

  stage = '在线双向同步';
  await showCosts(a);
  await addExpense(b, fixture.phoneExpense, '18.00', '交通');
  await a.bringToFront();
  await a.locator('.expense-list').getByText(fixture.phoneExpense, { exact: true }).waitFor({ timeout: 35_000 });
  assert.match(await a.locator('.personal-spent').innerText(), /46\.5/);
  await screenshot(a, 'desktop-autosync');
  await a.reload({ waitUntil: 'domcontentloaded' });
  await showCosts(a);
  await a.locator('.expense-list').getByText(fixture.phoneExpense, { exact: true }).waitFor();
  checked('手机新增交通支出，桌面已打开的费用页自动出现，桌面刷新后总额仍正确');

  stage = '断网重连';
  await desktop.context.setOffline(true);
  await addExpense(a, fixture.offlineExpense, '5.00', '其他');
  const currentCloud = await readAccountWorkspace(b);
  assert.equal(JSON.stringify(currentCloud.documents).includes(fixture.offlineExpense), false);
  await desktop.context.setOffline(false);
  await b.bringToFront();
  await b.locator('.expense-list').getByText(fixture.offlineExpense, { exact: true }).waitFor({ timeout: 35_000 });
  assert.match(await b.locator('.personal-spent').innerText(), /51\.5/);
  checked('桌面离线记账在本机立即可见，联网后自动出现在手机，总额精确到分');

  stage = '跨设备删除';
  await button(b, '删除消费记录：' + fixture.offlineExpense).click();
  await button(b, '确认删除消费记录').click();
  await a.bringToFront();
  await a.locator('.expense-list').getByText(fixture.offlineExpense, { exact: true }).waitFor({ state: 'detached', timeout: 35_000 });
  assert.match(await a.locator('.personal-spent').innerText(), /46\.5/);
  checked('手机确认删除一笔支出后，桌面自动移除同一条记录并重新计算总额');

  stage = '退出与账号隔离';
  await logout(b);
  await button(b, '开始一份旅行').waitFor();
  assert.equal((await b.request.get(new URL('/api/account/workspace', base).href)).status(), 401);
  await authenticate(b, credentials.other, true);
  await closeModal(b);
  const other = await readAccountWorkspace(b);
  assert.deepEqual(Object.keys(other.documents), []);
  // A delayed tab can still hold its old workspace identifier after the account switch.
  const { user: originalUser } = await (await a.request.get(new URL('/api/account/session', base).href)).json();
  const previousTab = await b.request.get(new URL('/api/account/workspace', base).href, {
    headers: { 'X-Workspace-Account': originalUser.id },
  });
  assert.equal(previousTab.status(), 401);
  await button(b, '开始一份旅行').waitFor();
  await screenshot(b, 'mobile-isolated-workspace');
  const owner = await readAccountWorkspace(a);
  const ownerTypes = [...new Set(Object.keys(owner.documents).map(k => k.split(':')[0]))].sort();
  assert.ok(ownerTypes.includes('trip') && ownerTypes.includes('thread') && ownerTypes.includes('preferences'));
  checked('退出后会话失效，第二账号在同一台手机得到独立的空工作区，第一账号仍保有行程、会话和偏好');

  stage = '保留原游客资料';
  await logout(a);
  await firstTrip(a).filter({ hasText: fixture.city }).waitFor();
  await showCosts(a);
  await a.locator('.expense-list').getByText(fixture.guestExpense, { exact: true }).waitFor();
  assert.equal(await a.locator('.expense-list').getByText(fixture.phoneExpense, { exact: true }).count(), 0);
  assert.match(await a.locator('.personal-spent').innerText(), /28\.5/);
  checked('原设备退出账号后可重新看到游客的原行程和原金额，账号内后续编辑仍归账号所有');
  assert.deepEqual(pageErrors, []);
  checked('全部操作未触发浏览器未处理异常');
  const report = { result: 'passed', checks, screens, responses, observations, storageRecordTypes: ownerTypes,
    browser: browser.version(), contexts: [desktopSize, phoneSize], finishedAt: new Date().toISOString() };
  if (options.out) await writeFile(join(options.out, 'browser-results.json'), JSON.stringify(report, null, 2) + '\n');
} catch (error) {
  console.error('Browser acceptance failed at', stage);
  throw error;
} finally {
  await browser.close();
}
