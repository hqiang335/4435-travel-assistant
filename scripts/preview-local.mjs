import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { handleMapRequest } from '../lib/map-service.mjs';
import { handlePlaceRequest } from '../lib/place-service.mjs';
import { handleRouteRequest } from '../lib/route-service.mjs';
try {
 for (const line of (await readFile(new URL('../.env.local', import.meta.url), 'utf8')).split('\n')) {
  if (!line.trim() || line.trim().startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i > 0) process.env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
 }
} catch (error) { if (error.code !== 'ENOENT') throw error; }
const port = Number(process.env.DEMO_PREVIEW_PORT || 4173);
const root = resolve('public');
const html = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#244d3f"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-capable" content="yes"><title>慢行 · 旅行工作台</title><link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icons/icon-192.png"><link rel="stylesheet" href="/demo/style.css"></head><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><dialog id="modal"></dialog><script type="module" src="/demo/app.js"></script></body></html>';
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
http.createServer(async (req, res) => {
 try {
  const url = new URL(req.url, `http://127.0.0.1:${port}`);
  const request = new Request(url, { method: req.method, headers: req.headers });
  const apiResponse = await handleRouteRequest(request, process.env) || await handlePlaceRequest(request, process.env) || await handleMapRequest(request, process.env);
  if (apiResponse) { res.writeHead(apiResponse.status, Object.fromEntries(apiResponse.headers)); res.end(Buffer.from(await apiResponse.arrayBuffer())); return; }
  if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' }); res.end(html); return; }
  const path = resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!path.startsWith(root + '/') || !(await stat(path)).isFile()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': mime[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); res.end(await readFile(path));
 } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 502); res.end('Temporary service error'); }
}).listen(port, '127.0.0.1', () => console.log(`Local: http://127.0.0.1:${port}`));
