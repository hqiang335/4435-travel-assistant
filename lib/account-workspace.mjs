import {isWorkspaceDocument, WORKSPACE_DOCUMENT_LIMIT} from '../public/demo/workspace-documents.js';

export const WORKSPACE_BODY_LIMIT = 4 * 1024 * 1024;
const encoder = new TextEncoder();

export function accountResponse(body, status = 200, headers = {}) {
  return Response.json(body, {status, headers: {'Cache-Control': 'private, no-store', 'Vary': 'Cookie', ...headers}});
}

export async function accountJson(request, limit) {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new Error('FORMAT');
  if (Number(request.headers.get('content-length')) > limit) throw new Error('SIZE');
  const stream = request.body?.getReader();
  if (!stream) throw new Error('FORMAT');
  const chunks = [];
  let size = 0;
  for (;;) {
    const {value, done} = await stream.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) { await stream.cancel(); throw new Error('SIZE'); }
    chunks.push(value);
  }
  try { return JSON.parse(await new Blob(chunks).text()); }
  catch { throw new Error('FORMAT'); }
}

async function hostedUser(request, preview) {
  const url = new URL(request.url);
  const localPreview = preview && ['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  if (!localPreview && (url.protocol !== 'https:' || !url.hostname.endsWith('.chatgpt.site'))) return null;
  // Only Sites dispatch authenticates this header. The stand-alone Node server always supplies its own identity adapter.
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email');
  if (!id || !email) return null;
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(id));
  const account = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2,'0')).join('');
  return {id: 'site-' + account, name: email};
}

async function snapshot(db, owner, since) {
  // A single read takes the revision and its documents from the same SQLite snapshot.
  const {results} = await db.prepare(
    'SELECT w.revision, d.key, d.value FROM workspaces w LEFT JOIN workspace_documents d ON d.owner = w.id AND w.revision <> ? WHERE w.id = ?'
  ).bind(since, owner).all();
  const revision = results[0]?.revision ?? 0;
  if (revision === since) return {revision, unchanged: true};
  return {revision, documents: Object.fromEntries(results.filter(r => r.key !== null).map(r => [r.key, JSON.parse(r.value)]))};
}

async function updateWorkspace(db, owner, body) {
  const {baseRevision, changes} = body ?? {};
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 || !changes || Array.isArray(changes) || typeof changes !== 'object')
    return accountResponse({error: '无效的同步版本或内容'}, 400);
  const entries = Object.entries(changes);
  if (entries.length > 2048) return accountResponse({error: '单次同步记录过多'}, 413);
  const put = [], remove = [];
  for (const [key, doc] of entries) {
    if (!(key === 'preferences' || /^(?:trip|thread):[\w.:-]{1,160}$/.test(key)) || (doc !== null && !isWorkspaceDocument(key, doc)))
      return accountResponse({error: '有一份资料未通过格式检查，本机副本已保留'}, 422);
    if (doc === null) remove.push(key);
    else {
      const json = JSON.stringify(doc);
      if (encoder.encode(json).length > WORKSPACE_DOCUMENT_LIMIT) return accountResponse({error: '单份资料过大，本机副本已保留'}, 413);
      put.push([key, json]);
    }
  }
  if (!entries.length) return accountResponse({revision: (await db.prepare('SELECT revision FROM workspaces WHERE id=?').bind(owner).first())?.revision ?? 0});
  const token = crypto.randomUUID();
  const statements = [db.prepare('UPDATE workspaces SET revision=revision+1, write_token=? WHERE id=? AND revision=?').bind(token, owner, baseRevision)];
  const guard = 'EXISTS (SELECT 1 FROM workspaces WHERE id=? AND write_token=?)';
  // Keep each bound JSON parameter below D1's row limit. All batches of rows participate in one transaction.
  let group = [], bytes = 2;
  function flush() {
    if (!group.length) return;
    statements.push(db.prepare('INSERT INTO workspace_documents (owner,key,value) SELECT ?, json_extract(value,\'$[0]\'), json_extract(value,\'$[1]\') FROM json_each(?) WHERE ' + guard + ' ON CONFLICT(owner,key) DO UPDATE SET value=excluded.value')
      .bind(owner, JSON.stringify(group), owner, token));
    group = []; bytes = 2;
  }
  for (const row of put) {
    const length = encoder.encode(JSON.stringify(row)).byteLength + 1;
    if (bytes + length > 1_600_000) flush();
    group.push(row); bytes += length;
  }
  flush();
  if (remove.length) statements.push(db.prepare('DELETE FROM workspace_documents WHERE owner=? AND key IN (SELECT value FROM json_each(?)) AND ' + guard).bind(owner, JSON.stringify(remove), owner, token));
  const [result] = await db.batch(statements);
  return result.meta.changes === 1 ? accountResponse({revision: baseRevision + 1}) : accountResponse({error: '云端已有其他修改，请重新同步'}, 409);
}

export async function handleAccountRequest(request, binding, localAuth = null, preview = false) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/api/account/')) return null;
  const route = url.pathname.slice('/api/account/'.length);
  if (!['GET','HEAD'].includes(request.method)) {
    const origin = request.headers.get('origin');
    if ((origin && origin !== url.origin) || request.headers.get('sec-fetch-site') === 'cross-site')
      return accountResponse({error: '请从慢行页面操作'}, 403);
  }
  if (!binding) return accountResponse({error: '账号数据库暂不可用'}, 503);
  const db = binding.withSession ? binding.withSession('first-primary') : binding;
  try {
    db.ensureDurable?.();
    if (localAuth && ['register','login','logout'].includes(route)) {
      if (request.method !== 'POST') return accountResponse({error: '请求方法无效'}, 405);
      return await localAuth.action(route, request, db);
    }
    const user = localAuth ? await localAuth.user(request, db) : await hostedUser(request, preview);
    if (route === 'session' && request.method === 'GET') {
      // Also checks that the published migration is actually present for anonymous visitors.
      if (user) await db.prepare('INSERT INTO workspaces(id) VALUES (?) ON CONFLICT(id) DO NOTHING').bind(user.id).run();
      else await db.prepare('SELECT revision FROM workspaces LIMIT 1').first();
      return accountResponse({mode: localAuth ? 'local' : 'sites', user, storage: 'ready'});
    }
    if (route !== 'workspace') return accountResponse({error: '未找到该接口'}, 404);
    if (!user || request.headers.get('x-workspace-account') !== user.id) return accountResponse({error: '请重新登录当前账号'}, 401);
    if (request.method === 'GET') {
      const query = url.searchParams.get('since');
      const since = query !== null && /^\d+$/.test(query) ? Number(query) : -1;
      return accountResponse(await snapshot(db, user.id, since));
    }
    if (request.method === 'PUT') return await updateWorkspace(db, user.id, await accountJson(request, WORKSPACE_BODY_LIMIT));
    return accountResponse({error: '请求方法无效'}, 405);
  } catch (error) {
    if (error.message === 'FORMAT') return accountResponse({error: '请求需要 JSON 格式'}, 400);
    if (error.message === 'SIZE') return accountResponse({error: '单次提交过大，本机资料已保留'}, 413);
    return accountResponse({error: '存储服务暂时不可用，请重试'}, 503);
  }
}
