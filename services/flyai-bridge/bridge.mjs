import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {createHash, timingSafeEqual} from 'node:crypto';
import {StringDecoder} from 'node:string_decoder';
import {buildFlyaiArguments, normalizeSupplierRequest, redactSupplierSecrets, SUPPLIER_PROTOCOL_VERSION, SUPPLIER_RESPONSE_LIMIT, SUPPLIER_REQUEST_LIMIT} from '../../lib/travel-suppliers.mjs';

export const FLYAI_CLI_VERSION = '1.0.16';
export const FLYAI_CLI_SHA1 = '65fdf6c4e1121d84ebbe8598d7eb8064081f8a57';
const REQUEST_LIMIT = SUPPLIER_REQUEST_LIMIT;
const errorResult = (code, extra = {}) => ({ok: false, error: {code}, ...extra});

/** Executes only the audited official CLI, with no shell and a minimal child environment. */
export async function executeFlyai(request, env = process.env, options = {}) {
  const started = Date.now();
  let normalized, args;
  try {
    normalized = normalizeSupplierRequest(request);
    if (normalized.provider !== 'flyai') throw Error('invalid_request');
    args = buildFlyaiArguments(normalized);
  } catch { return errorResult('invalid_request', {metrics: {elapsed_ms: 0, requests: 0}}); }
  if (!env.FLYAI_API_KEY || !env.FLYAI_CLI_PATH || /[\r\n]/.test(env.FLYAI_API_KEY)) return errorResult('not_configured', {metrics: {elapsed_ms: 0, requests: 0}});
  if (options.signal?.aborted) return errorResult('aborted', {metrics: {elapsed_ms: 0, requests: 0}});
  // No signature material is extracted: validate and invoke the original executable unchanged.
  try {
    const bytes = await (options.readFileImpl || readFile)(env.FLYAI_CLI_PATH);
    if (createHash('sha1').update(bytes).digest('hex') !== FLYAI_CLI_SHA1) return errorResult('cli_integrity', {metrics: {elapsed_ms: Date.now() - started, requests: 0}});
  } catch { return errorResult('not_configured', {metrics: {elapsed_ms: Date.now() - started, requests: 0}}); }
  if (options.signal?.aborted) return errorResult('aborted', {metrics: {elapsed_ms: Date.now() - started, requests: 0}});
  const timeoutMs = Math.max(1, Math.min(125000, Number(options.timeoutMs) || 115000));
  const childEnv = {TZ: 'Asia/Shanghai', FLYAI_API_KEY: env.FLYAI_API_KEY};
  for (const key of ['PATH', 'LANG', 'TMPDIR']) if (process.env[key]) childEnv[key] = process.env[key];
  return new Promise(resolve => {
    let child, stdout = '', bytes = 0, settled = false, timeout, killTimer;
    const decoder = new StringDecoder('utf8');
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      options.signal?.removeEventListener('abort', cancel);
      resolve({...result, metrics: {elapsed_ms: Date.now() - started, requests: child ? 1 : 0}});
    };
    const stop = code => {
      child?.kill('SIGTERM');
      // Keep the child bounded even if it ignores SIGTERM. clear on process close.
      killTimer = setTimeout(() => child?.kill('SIGKILL'), 1000);
      killTimer.unref?.();
      finish(errorResult(code));
    };
    const cancel = () => stop('aborted');
    try {
      child = (options.spawnImpl || spawn)(process.execPath, [env.FLYAI_CLI_PATH, ...args], {
        env: childEnv, shell: false, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      timeout = setTimeout(() => stop('timeout'), timeoutMs);
      options.signal?.addEventListener('abort', cancel, {once: true});
      if (options.signal?.aborted) { cancel(); return; }
      child.stdout.on('data', chunk => {
        if (settled) return;
        bytes += Buffer.byteLength(chunk);
        if (bytes > SUPPLIER_RESPONSE_LIMIT) { stop('invalid_response'); return; }
        stdout += decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      // Drain diagnostics without logging/returning potentially sensitive upstream error text.
      child.stderr.on('data', chunk => {
        bytes += Buffer.byteLength(chunk);
        if (!settled && bytes > SUPPLIER_RESPONSE_LIMIT) stop('invalid_response');
      });
      child.once('error', () => finish(errorResult('bridge_unavailable')));
      child.once('close', code => {
        clearTimeout(killTimer);
        if (settled) return;
        try {
          const raw = JSON.parse((stdout + decoder.end()).trim());
          if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.status === undefined) throw Error();
          if (code !== 0 && String(raw.status) === '0') { finish(errorResult('upstream_error')); return; }
          finish({ok: true, raw_response: redactSupplierSecrets(raw, [env.FLYAI_API_KEY, env.FLYAI_BRIDGE_TOKEN])});
        } catch { finish(errorResult(code === 0 ? 'invalid_response' : 'upstream_error')); }
      });
    } catch { finish(errorResult('bridge_unavailable')); }
  });
}

function authenticated(header, token) {
  if (typeof token !== 'string' || token.length < 24 || /[\r\n]/.test(token) || typeof header !== 'string') return false;
  const received = Buffer.from(header), expected = Buffer.from('Bearer ' + token);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function requestBody(req) {
  // Vercel may parse JSON before invoking the function; standalone Node supplies a stream.
  if (req.body !== undefined) {
    const value = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (Buffer.byteLength(serialized || '') > REQUEST_LIMIT) throw Error('too_large');
    return typeof value === 'string' ? JSON.parse(value) : value;
  }
  const declared = Number(req.headers['content-length']);
  if (declared > REQUEST_LIMIT) throw Error('too_large');
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk);
    if (size > REQUEST_LIMIT) throw Error('too_large');
    chunks.push(Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** Node/Vercel handler factory. It never prints request bodies, tokens, or CLI diagnostics. */
export function createFlyaiBridgeHandler({env = process.env, execute = executeFlyai, maxConcurrent = 2,
  maxQueued = 4, queueWaitMs = 20000, timeoutMs = 115000} = {}) {
  let active = 0;
  const waiting = new Set();
  function acquire(signal) {
    if (signal.aborted) return false;
    if (active < maxConcurrent) { active++; return true; }
    if (waiting.size >= maxQueued) return false;
    return new Promise(resolve => {
      const finish = admitted => {
        waiting.delete(finish);
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        resolve(admitted);
      };
      const cancel = () => finish(false);
      const timer = setTimeout(cancel, queueWaitMs);
      waiting.add(finish);
      signal.addEventListener('abort', cancel, {once: true});
    });
  }
  function release() {
    const next = waiting.values().next().value;
    if (next) next(true);
    else active--;
  }
  return async function flyaiBridgeHandler(req, res) {
    const send = (status, data) => {
      if (res.destroyed || res.writableEnded) return;
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(JSON.stringify(data));
    };
    const pathname = new URL(req.url || '/', 'http://bridge.local').pathname;
    if (req.method === 'GET' && pathname === '/healthz') {
      send(200, {ok: true, version: SUPPLIER_PROTOCOL_VERSION, cli_version: FLYAI_CLI_VERSION,
        configured: Boolean(env.FLYAI_API_KEY && env.FLYAI_CLI_PATH && env.FLYAI_BRIDGE_TOKEN?.length >= 24)});
      return;
    }
    if (req.method !== 'POST') { send(405, errorResult('method_not_allowed')); return; }
    if (!env.FLYAI_BRIDGE_TOKEN || env.FLYAI_BRIDGE_TOKEN.length < 24) { send(503, errorResult('not_configured')); return; }
    if (!authenticated(req.headers.authorization, env.FLYAI_BRIDGE_TOKEN)) { send(401, errorResult('unauthorized')); return; }
    if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) { send(415, errorResult('invalid_request')); return; }
    if (active >= maxConcurrent && waiting.size >= maxQueued) { send(429, errorResult('rate_limited')); return; }
    let body;
    try { body = await requestBody(req); }
    catch (error) { send(error.message === 'too_large' ? 413 : 400, errorResult('invalid_request')); return; }
    if (!body || body.version !== SUPPLIER_PROTOCOL_VERSION || typeof body.request_id !== 'string' || !/^[\w-]{1,80}$/.test(body.request_id)
      || !body.request || body.request.provider !== 'flyai') { send(400, errorResult('invalid_request')); return; }
    try { normalizeSupplierRequest(body.request); } catch { send(400, errorResult('invalid_request')); return; }
    const controller = new AbortController();
    const cancel = () => controller.abort(new DOMException('Client disconnected', 'AbortError'));
    const closed = () => { if (!res.writableEnded) cancel(); };
    req.once('aborted', cancel); res.once('close', closed);
    if (req.aborted || res.destroyed) cancel();
    let admitted = false;
    try {
      admitted = await acquire(controller.signal);
      if (controller.signal.aborted) return;
      if (!admitted) { send(429, errorResult('rate_limited')); return; }
      const result = await execute(body.request, env, {signal: controller.signal, timeoutMs});
      // Return known execution failures in the authenticated protocol envelope.
      send(200, {version: SUPPLIER_PROTOCOL_VERSION, request_id: body.request_id, ...result});
    } catch { send(200, {version: SUPPLIER_PROTOCOL_VERSION, request_id: body.request_id, ...errorResult('bridge_unavailable')}); }
    finally {
      if (admitted) release();
      req.removeListener('aborted', cancel); res.removeListener('close', closed);
    }
  };
}
