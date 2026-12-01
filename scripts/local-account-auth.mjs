import {randomBytes, randomUUID, createHash, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {accountJson, accountResponse} from '../lib/account-workspace.mjs';
import {isModelScopeApp} from '../public/demo/studio-hosting.js';

const derive = promisify(scrypt);
const age = 60 * 60 * 24 * 30;
const digest = value => createHash('sha256').update(value).digest('hex');
function sessionCookie(url) {
  if (isModelScopeApp(url)) {
    return {name:'__Host-manxing_studio_session', attributes:'SameSite=None; Secure; Partitioned'};
  }
  return {name:'manxing_local_session', attributes:url.protocol === 'https:' ? 'SameSite=Lax; Secure' : 'SameSite=Lax'};
}
function tokenIn(request) {
  const prefix = sessionCookie(new URL(request.url)).name + '=';
  return (request.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(prefix))?.slice(prefix.length);
}
function cookie(request, token, maxAge) {
  const {name, attributes} = sessionCookie(new URL(request.url));
  return name + '=' + token + '; Path=/; HttpOnly; ' + attributes + '; Max-Age=' + maxAge;
}

function isEmail(name) {
  const parts = name.split('@');
  if (parts.length !== 2 || name.length > 254) return false;
  const [mailbox, domain] = parts;
  const labels = domain.split('.');
  return mailbox.length <= 64 && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(mailbox)
    && labels.length >= 2 && labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function admitAttempt(db, key, now, maximum) {
  const row = db.prepare('INSERT INTO local_auth_attempts (bucket,count,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count')
    .bind(digest(key), now + 15 * 60_000).first();
  return row.count <= maximum;
}

export function localAccountAuth(address) {
  return {
    async user(request, db) {
      const token = tokenIn(request);
      if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
      return await db.prepare('SELECT u.owner AS id, u.username AS name FROM local_sessions s JOIN local_users u ON u.owner=s.owner WHERE s.digest=? AND s.expires>?').bind(digest(token), Date.now()).first() ?? null;
    },
    async action(route, request, db) {
      if (route === 'logout') {
        const token = tokenIn(request);
        if (token) await db.batch([db.prepare('DELETE FROM local_sessions WHERE digest=?').bind(digest(token))]);
        return accountResponse({ok:true}, 200, {'Set-Cookie':cookie(request, '', 0)});
      }
      const body = await accountJson(request, 4096);
      const identifier = body?.email ?? body?.identifier ?? body?.username;
      const name = typeof identifier === 'string' ? identifier.trim().normalize('NFKC').toLowerCase() : '';
      const pw = body?.password;
      const legacyLogin = route === 'login' && /^[\p{L}\p{N}_.-]{3,40}$/u.test(name);
      if (!isEmail(name) && !legacyLogin) return accountResponse({error:'请输入完整的邮箱地址'}, 400);
      if (typeof pw !== 'string' || pw.length < 10 || pw.length > 128) return accountResponse({error:'密码需 10–128 位'}, 400);
      const now = Date.now();
      db.prepare('DELETE FROM local_auth_attempts WHERE expires<=?').bind(now).run();
      db.prepare('DELETE FROM local_sessions WHERE expires<=?').bind(now).run();
      // Students can share a school network or a hosting proxy. Limit each login as well as the whole peer.
      if (!admitAttempt(db, route + ':address:' + address, now, route === 'register' ? 120 : 240)
        || !admitAttempt(db, route + ':account:' + name, now, route === 'register' ? 8 : 20))
        return accountResponse({error:'尝试次数较多，请稍后再试'},429);
      const existing = db.prepare('SELECT owner,salt,password_hash FROM local_users WHERE username=?').bind(name).first();
      const salt = route==='login' && existing ? existing.salt : randomBytes(16).toString('hex');
      const hash = await derive(pw, salt, 32, {N:32768,r:8,p:1,maxmem:64*1024*1024});
      if (route==='login' && (!existing || !timingSafeEqual(hash, Buffer.from(existing.password_hash,'hex'))))
        return accountResponse({error:'账号或密码有误'},401);
      if (route==='register' && existing) return accountResponse({error:'该邮箱已注册，请登录'},409);
      const id = route==='register' ? 'local-' + randomUUID() : existing.owner;
      const token = randomBytes(32).toString('hex');
      const statements = [];
      if (route==='register') statements.push(db.prepare('INSERT INTO local_users (username,owner,salt,password_hash) VALUES (?,?,?,?)').bind(name,id,salt,hash.toString('hex')));
      statements.push(db.prepare('INSERT INTO workspaces(id) VALUES (?) ON CONFLICT(id) DO NOTHING').bind(id));
      const previous = tokenIn(request);
      if(previous) statements.push(db.prepare('DELETE FROM local_sessions WHERE digest=?').bind(digest(previous)));
      statements.push(db.prepare('INSERT INTO local_sessions (digest,owner,expires) VALUES (?,?,?)').bind(digest(token),id,now+age*1000));
      try { await db.batch(statements); }
      catch (error) {
        // SQLITE_CONSTRAINT_PRIMARYKEY from a concurrent registration of the same username.
        if(route==='register' && error.errcode===1555 && db.prepare('SELECT owner FROM local_users WHERE username=?').bind(name).first()) return accountResponse({error:'该邮箱已注册，请登录'},409);
        throw error;
      }
      return accountResponse({user:{id,name},mode:'local'},200,{'Set-Cookie':cookie(request,token,age)});
    },
  };
}
