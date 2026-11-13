const { chromium } = require(process.env.PLAYWRIGHT_MODULE_PATH || '/Users/q/.codex/skills/huashu-design/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.DEMO_URL || 'http://127.0.0.1:4174';
const redact = value => String(value).replace(/https?:\/\/\S+/g, '[url]').replace(/[a-f0-9]{32}|sk-[\w-]+/gi, '[redacted]');

(async () => {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const trip = JSON.parse(fs.readFileSync('examples/trips/hangzhou-1-day.json', 'utf8'));
    await ctx.addInitScript(trip => {
      if (!localStorage.getItem('manxing-trips-v2')) localStorage.setItem('manxing-trips-v2', JSON.stringify({ schema: 1, active_id: trip.id, trips: { [trip.id]: trip }, undos: {} }));
    }, trip);
    const page = await ctx.newPage(), pageErrors = [], mapFailures = [], logResponses = [], otherConsoleErrors = [];
    page.on('pageerror', error => pageErrors.push(redact(error.message)));
    page.on('console', message => { if (message.type() === 'error') otherConsoleErrors.push(redact(message.text())); });
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/_AMapService/') && response.status() >= 400) mapFailures.push({ path, status: response.status() });
      if (path === '/_AMapService/v3/log/init') logResponses.push({ path, status: response.status() });
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(async () => !!(await navigator.serviceWorker.ready).active);
    const worker = ctx.serviceWorkers()[0]; assert.ok(worker, 'service worker must exist');
    await worker.evaluate(() => {
      self.cacheTestErrors = [];
      self.addEventListener('unhandledrejection', event => self.cacheTestErrors.push(String(event.reason?.message || event.reason)));
      self.addEventListener('error', event => self.cacheTestErrors.push(String(event.message)));
    });
    const before = await page.evaluate(() => localStorage.getItem('manxing-trips-v2'));
    for (let i = 0; i < 2; i++) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    }
    const path = '/demo/places-client.js?cache-regression=1';
    await page.evaluate(async path => {
      await Promise.all(Array.from({ length: 6 }, () => fetch(path).then(response => response.text())));
    }, path);
    await page.waitForFunction(async path => {
      const cache = await caches.open('manxing-shell-v15'); return !!(await cache.match(path));
    }, path);
    const cachedText = await page.evaluate(async path => (await (await caches.open('manxing-shell-v15')).match(path)).text(), path);
    assert.equal(cachedText, fs.readFileSync('public/demo/places-client.js', 'utf8'));
    const cachedPaths = await page.evaluate(async () => (await (await caches.open('manxing-shell-v15')).keys()).map(request => new URL(request.url).pathname));
    assert.ok(cachedPaths.includes('/demo/expenses.js') && cachedPaths.includes('/demo/diagram-map.js'));
    assert.ok(cachedPaths.includes('/demo/arrangements.js') && cachedPaths.includes('/demo/venue-guides.js'));
    assert.ok(!cachedPaths.some(path => /^\/(api|_AMapService)(\/|$)/.test(path)));
    await page.getByRole('button', { name: '地图', exact: true }).click();
    // Also observe the provider requests from this screenshot investigation.
    // Map availability is diagnostic here; the cache assertions are independent.
    await page.waitForFunction(() => ['ready', 'partial', 'diagram'].includes(document.querySelector('#map-host')?.dataset.status), null, { timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    const mapStatus = await page.locator('#map-status').textContent();
    assert.equal(await page.locator('meta[name="mobile-web-app-capable"]').getAttribute('content'), 'yes');
    assert.ok(logResponses.some(response => response.status === 200), 'real SDK log request must reach the provider');
    assert.ok(logResponses.every(response => response.status >= 200 && response.status < 300));
    await ctx.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.offline-banner').waitFor();
    assert.match(await page.locator('.trip-switch').textContent(), /杭州/);
    assert.equal(await page.evaluate(() => localStorage.getItem('manxing-trips-v2')), before);
    const workerErrors = await worker.evaluate(() => self.cacheTestErrors);
    assert.deepEqual(workerErrors, []); assert.deepEqual(pageErrors, []);
    const result = { checked_at: new Date().toISOString(), passed: true, controlled_reloads: 2, concurrent_asset_reads: 6, worker_errors: workerErrors, page_errors: pageErrors, cache_body_matches_source: true, saved_trip_unchanged_after_offline_reload: true, provider_and_api_cache_entries: 0, map_status: mapStatus, map_proxy_failures: mapFailures, sdk_log_responses: logResponses, mobile_web_app_meta: true, other_console_errors: otherConsoleErrors };
    fs.mkdirSync('qa', { recursive: true }); fs.writeFileSync('qa/cache-fix-browser.json', JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result, null, 2));
  } finally { await browser.close(); }
})().catch(error => { console.error(redact(error.stack || error)); process.exit(1); });
