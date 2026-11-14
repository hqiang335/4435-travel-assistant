// Read-only public-page probes. No login, CAPTCHA solving, fixtures or native-app claims.
// PLAYWRIGHT_MODULE_PATH=/path/to/playwright-core node scripts/verify-e01-links.cjs
const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const targets = [
  ['ctrip-museum-desktop', 'https://you.ctrip.com/sight/chengdu104/85913.html', ['四川博物院', '浣花南路']],
  ['ctrip-food-desktop', 'https://you.ctrip.com/food/chengdu104/15286781.html', ['蜀大侠', '总府路', '商业场街']],
  ['ctrip-museum-mobile', 'https://gs.ctrip.com/html5/you/sight/104/85913.html', ['四川博物院']],
  ['ctrip-food-mobile', 'https://gs.ctrip.com/html5/you/foods/fooddetail/104/15286781.html', ['蜀大侠', '总府路']],
  ['ctrip-food-web-on-mobile', 'https://you.ctrip.com/food/chengdu104/15286781.html', ['蜀大侠', '总府路', '商业场街']],
  ['dianping-food-mobile', 'https://m.dianping.com/shopshare/67408602', ['蜀大侠', '总府路']],
  ['museum-guide', 'https://www.scmuseum.cn/Visit/Guide', ['预约须知', '周一闭馆']],
  ['museum-overview', 'https://www.scmuseum.cn/About/Survey', ['1941', '国家一级博物馆']],
  ['museum-guides', 'https://www.scmuseum.cn/Service/JJDL', ['提前3天', '志愿者讲解']],
  ['restaurant-official-directory', 'https://www.cd-sdx.com/store/map', ['蜀大侠总府路店', '商业场街1号']],
];
(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true });
  const output = path.resolve('docs/verification/e01/browser-results.json');
  const only = process.env.E01_TARGET_IDS?.split(',');
  const results = only && fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')).results.filter(row => !only.includes(row.id)) : [];
  const save = () => {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({ scope: 'E01 public-page verification, not product integration', results }, null, 2) + '\n');
  };
  try {
    for (const [id, url, expected] of targets) {
      if (only && !only.includes(id)) continue;
      const mobile = id.includes('mobile');
      const context = await browser.newContext({ locale: 'zh-CN', viewport: mobile ? { width: 390, height: 844 } : { width: 1365, height: 900 },
        ...(mobile ? { isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' } : {}) });
      const page = await context.newPage();
      const row = { id, url, observed_at: new Date().toISOString(), environment: mobile ? 'desktop_chrome_mobile_emulation' : 'desktop_chrome', native_app: 'not_tested_real_device' };
      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForFunction(markers => markers.every(s => document.body.innerText.includes(s)) || /验证码|身份核实|请求中含有危险内容/.test(document.body.innerText), expected, { timeout: 9000 }).catch(() => {});
        const body = await page.locator('body').innerText({ timeout: 5000 });
        row.http_status = response?.status(); row.final_url = page.url(); row.title = await page.title();
        row.marker_matches = Object.fromEntries(expected.map(s => [s, body.includes(s)]));
        row.verification_wall = /验证码|身份核实|请求中含有危险内容|滑动下方滑块/.test(body + row.title) || /verify\.meituan\.com/.test(row.final_url);
        row.comment_section_observed = /用户点评|游友点评|网友点评/.test(body);
        row.outcome = row.verification_wall ? 'verification_wall' : expected.every(s => body.includes(s)) ? 'expected_content_observed' : 'page_loaded_identity_incomplete';
        // Never persist review bodies, author profiles, cookies or entire page HTML.
      } catch (e) { row.outcome = 'navigation_error'; row.error = e.message.split('\n')[0]; }
      results.push(row); save(); console.log(JSON.stringify(row)); await context.close();
    }
  } finally { await browser.close(); }
  save();
})().catch(e => { console.error(e.message); process.exitCode = 1; });
