import { handleWeatherRequest } from '../lib/weather-service.mjs';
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
import { handleLocationRequest } from '../lib/location-service.mjs';
try {
 for (const line of (await readFile(new URL('../.env.local', import.meta.url), 'utf8')).split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i > 0) process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
 }
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const port = Number(option('--port', process.env.DEMO_PREVIEW_PORT || 4173));
const host = option('--host', '127.0.0.1');
if (!['127.0.0.1', 'localhost', '0.0.0.0'].includes(host) || !Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Use --host 127.0.0.1 or 0.0.0.0, --port 1024–65535.');
const root = resolve('public');
const revision = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {encoding:'utf8'}).trim(); } catch { return 'unversioned'; } })();
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#244b3c"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><title>慢行 · 旅行工作台</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/demo/style.css"></head><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><dialog id="modal"></dialog><dialog id="photo-viewer" aria-label="查看地点照片"><button type="button" data-action="photo-close" aria-label="关闭照片">关闭 ✕</button><img alt=""></dialog><script type="module" src="/demo/app.js"></script></body></html>';
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
http.createServer(async (req, res) => {
 try {
  const url = new URL(req.url, `http://${req.headers.host || `127.0.0.1:${port}`}`);
  const chunks = []; let size = 0;
  if (req.method !== 'GET' && req.method !== 'HEAD') for await (const chunk of req) { size += chunk.length; if (size > 128000) { res.writeHead(413); res.end('Request too large'); return; } chunks.push(chunk); }
  const controller = new AbortController();
  res.once('close', () => { if (!res.writableEnded) controller.abort(); });
  const request = new Request(url, { signal: controller.signal, method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  const apiResponse = (url.pathname === '/api/location/convert' ? await handleLocationRequest(request, process.env) : null) || await handleWeatherRequest(request, process.env) || await handleTravelAssistantRequest(request, process.env) || await handlePlaceAssistantRequest(request, process.env) || await handleRouteRequest(request, process.env) || await handlePlaceRequest(request, process.env) || await handleMapRequest(request, process.env);
  if (apiResponse) { res.writeHead(apiResponse.status, Object.fromEntries(apiResponse.headers)); if (apiResponse.body) Readable.fromWeb(apiResponse.body).on('error', () => res.destroy()).pipe(res); else res.end(); return; }
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' }); res.end(html); return; }
  const path = resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!path.startsWith(root + sep) || !(await stat(path)).isFile()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(await readFile(path));
 } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 502); res.end('Temporary service error'); }
}).listen(port, host, () => {
 console.log(`Workspace: ${resolve('.')} · HEAD ${revision} + working tree · OpenSpec e03-travel-assistant`);
 console.log(`Local: http://127.0.0.1:${port}`);
 if (host === '0.0.0.0') for (const addresses of Object.values(networkInterfaces())) for (const address of addresses || []) {
  if (address.family === 'IPv4' && !address.internal) console.log(`Phone (same Wi-Fi): http://${address.address}:${port}`);
 }
});
