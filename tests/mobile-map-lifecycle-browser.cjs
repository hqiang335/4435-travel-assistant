const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
(async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
    const trip = JSON.parse(fs.readFileSync('examples/trips/hangzhou-1-day.json', 'utf8'));
    await context.addInitScript(trip => localStorage.setItem('manxing-trips-v2', JSON.stringify({ schema: 1, active_id: trip.id, trips: { [trip.id]: trip }, undos: {} })), trip);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let release, started;
    const gate = new Promise(resolve => release = resolve), loading = new Promise(resolve => started = resolve);
    await page.route('https://webapi.amap.com/maps?**', async route => { started(); await gate; await route.continue(); });
    await page.goto(base);
    await page.getByRole('button', { name: '地图', exact: true }).click();
    await Promise.race([loading, new Promise((_, reject) => setTimeout(() => reject(Error('SDK request did not start')), 20000))]);
    await page.getByRole('button', { name: '今日', exact: true }).click();
    release(); await page.waitForFunction(() => !!window.AMap, null, { timeout: 30000 });
    await page.getByRole('button', { name: '地图', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#map-host')?.dataset.status === 'ready', null, { timeout: 35000 });
    assert.equal(await page.locator('.amap-container').count(), 1);
    assert.deepEqual(errors, []);
    const result = { checked_at: new Date().toISOString(), passed: true, actual_sdk: true,
      check: 'leave map while SDK loads, then reopen; initialization recovers instead of getting stuck', page_errors: errors };
    fs.writeFileSync('qa/mobile-today/map-lifecycle-result.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(e => { console.error(String(e.stack || e).replace(/[a-f0-9]{32}|sk-[\w-]+/gi, '[redacted]')); process.exit(1); });
