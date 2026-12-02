import { handleWeatherRequest } from '../lib/weather-service.mjs';
import { handleAccountRequest, WORKSPACE_BODY_LIMIT } from '../lib/account-workspace.mjs';
import { openAccountDatabase } from './local-account-db.mjs';
import { localAccountAuth } from './local-account-auth.mjs';
import { isModelScopeApp, studioFramePolicy } from '../public/demo/studio-hosting.js';
import { handleLocationRequest } from '../lib/location-service.mjs';
import http from 'node:http';
import { Readable } from 'node:stream';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { execFileSync } from 'node:child_process';
import { handleMapRequest } from '../lib/map-service.mjs';
import { handlePlaceRequest } from '../lib/place-service.mjs';
import { handleRouteRequest } from '../lib/route-service.mjs';
import { handlePlaceAssistantRequest } from '../lib/place-assistant.mjs';
import { handleTravelAssistantRequest } from '../lib/travel-assistant.mjs';
try {
 process.loadEnvFile(new URL('../.env.local', import.meta.url));
} catch (error) { if (error.code !== 'ENOENT') throw error; }
// Reuse the pinned, authenticated official CLI bridge on loopback when a
// standalone preview has supplier credentials but no external bridge URL.
if(!process.env.FLYAI_BRIDGE_URL&&process.env.FLYAI_API_KEY&&process.env.FLYAI_BRIDGE_TOKEN?.length>=24){
 const cli=process.env.FLYAI_CLI_PATH||resolve('services/flyai-bridge/node_modules/@fly-ai/flyai-cli/dist/flyai-bundle.cjs');
 if((await stat(cli).catch(()=>null))?.isFile()){
  const {createFlyaiBridgeHandler}=await import('../services/flyai-bridge/bridge.mjs');
  const bridge=http.createServer(createFlyaiBridgeHandler({env:{...process.env,FLYAI_CLI_PATH:cli}}));
  bridge.requestTimeout=130000;
  await new Promise((ok,fail)=>bridge.once('error',fail).listen(0,'127.0.0.1',ok));
  process.env.FLYAI_BRIDGE_URL='http://127.0.0.1:'+bridge.address().port;
 }
}
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const port = Number(option('--port', process.env.PORT || process.env.DEMO_PREVIEW_PORT || 4173));
const host = option('--host', '127.0.0.1');
if (!['127.0.0.1', 'localhost', '0.0.0.0'].includes(host) || !Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Use --host 127.0.0.1 or 0.0.0.0, --port 1024–65535.');
const publicAddress = process.env.MANXING_PUBLIC_ORIGIN || (process.env.STUDIO_HOST && 'https://' + process.env.STUDIO_HOST);
const publicOrigin = publicAddress ? new URL(publicAddress) : null;
if (publicOrigin && (publicOrigin.protocol !== 'https:' || publicOrigin.href !== publicOrigin.origin + '/')) {
  throw Error('MANXING_PUBLIC_ORIGIN must be an HTTPS origin without a path, query, or credentials.');
}
if (process.env.MANXING_REQUIRE_HTTPS === '1' && !publicOrigin) throw Error('Set MANXING_PUBLIC_ORIGIN to the public HTTPS address.');
// An optional local browser provides the same date-selection capability as the hosted service binding.
let calendarBrowser;
async function readLocalCalendar(task,options){
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH);
  const browserOptions = process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {channel:'chrome'};
  calendarBrowser??=chromium.launch({...browserOptions,headless:true}).catch(error=>{calendarBrowser=null;throw error;});
  const {publicCalendarReader}=await import('../services/ticket-calendar/reader.mjs');
  return publicCalendarReader(await calendarBrowser)(task,options);
}
const assistantOptions=process.env.PLAYWRIGHT_MODULE_PATH?{readTicketCalendar:readLocalCalendar}:{};
const accountDb = openAccountDatabase(process.env.MANXING_DB_PATH, {snapshotDirectory:process.env.MANXING_SNAPSHOT_DIR});
const root = resolve('public');
const revision = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim(); } catch { return 'unversioned'; } })();
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#244b3c"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><title>慢行 · 旅行工作台</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/demo/style.css"></head><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><dialog id="modal"></dialog><script type="module" src="/demo/app.js"></script></body></html>';
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
http.createServer(async (req, res) => {
 try {
  // HTTPS terminates at the hosting proxy. Use the configured browser origin for cookies and same-origin checks.
  const origin = publicOrigin?.origin || new URL(`http://${req.headers.host || `127.0.0.1:${port}`}`).origin;
  const url = new URL(req.url, origin);
  if (url.origin !== origin) { res.writeHead(400); res.end('Invalid request target'); return; }
  if (isModelScopeApp(url)) res.setHeader('Content-Security-Policy', studioFramePolicy);
  const chunks = []; let size = 0;
  const limit = url.pathname === '/api/account/workspace' ? WORKSPACE_BODY_LIMIT : url.pathname === '/api/assistant' ? 1024 * 1024 : 128000;
  if (req.method !== 'GET' && req.method !== 'HEAD') for await (const chunk of req) { size += chunk.length; if (size > limit) { res.writeHead(413); res.end('Request too large'); return; } chunks.push(chunk); }
  const controller = new AbortController();
  res.once('close', () => { if (!res.writableEnded) controller.abort(); });
  const request = new Request(url, { signal: controller.signal, method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  const account = await handleAccountRequest(request, accountDb, localAccountAuth(req.socket.remoteAddress));
  const apiResponse = account || (url.pathname === '/api/location/convert' ? await handleLocationRequest(request, process.env) : null) || await handleWeatherRequest(request, process.env) || await handleTravelAssistantRequest(request, process.env,assistantOptions) || await handlePlaceAssistantRequest(request, process.env) || await handleRouteRequest(request, process.env) || await handlePlaceRequest(request, process.env) || await handleMapRequest(request, process.env);
  if (apiResponse) { res.writeHead(apiResponse.status, Object.fromEntries(apiResponse.headers)); if (apiResponse.body) Readable.fromWeb(apiResponse.body).on('error', () => res.destroy()).pipe(res); else res.end(); return; }
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' }); res.end(html); return; }
  const path = resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!path.startsWith(root + sep) || !(await stat(path)).isFile()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(await readFile(path));
 } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 502); res.end('Temporary service error'); }
}).listen(port, host, () => {
 console.log(`Workspace: ${resolve('.')} · HEAD ${revision} + working tree · OpenSpec e03-travel-assistant`);
 if (publicOrigin) console.log(`Public: ${publicOrigin.origin}`);
 console.log(`Local: http://127.0.0.1:${port}`);
 if (host === '0.0.0.0') for (const addresses of Object.values(networkInterfaces())) for (const address of addresses || []) {
  if (address.family === 'IPv4' && !address.internal) console.log(`Phone (same Wi-Fi): http://${address.address}:${port}`);
 }
});
