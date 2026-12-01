import {randomBytes, randomUUID, createHash, scrypt, timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {accountJson, accountResponse} from '../lib/account-workspace.mjs';

const derive = promisify(scrypt);
const age = 60 * 60 * 24 * 30;
const cookieName = 'manxing_local_session';
const digest = value => createHash('sha256').update(value).digest('hex');
const tokenIn = request => (request.headers.get('cookie') || '').split(';').map(s => s.trim()).find(s => s.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
const cookie = (request, token, maxAge) => cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + maxAge + (new URL(request.url).protocol === 'https:' ? '; Secure' : '');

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
        if (token) await db.prepare('DELETE FROM local_sessions WHERE digest=?').bind(digest(token)).run();
        return accountResponse({ok:true}, 200, {'Set-Cookie':cookie(request, '', 0)});
      }
      const body = await accountJson(request, 4096);
      const name = typeof body?.username === 'string' ? body.username.trim().normalize('NFKC').toLowerCase() : '';
      const pw = body?.password;
      if (!/^[\p{L}\p{N}_.-]{3,40}$/u.test(name) || typeof pw !== 'string' || pw.length < 10 || pw.length > 128)
        return accountResponse({error:'用户名需 3–40 位，密码需 10–128 位'}, 400);
      const now = Date.now();
      db.prepare('DELETE FROM local_auth_attempts WHERE expires<=?').bind(now).run();
      db.prepare('DELETE FROM local_sessions WHERE expires<=?').bind(now).run();
      const bucket = digest(route + ':' + address);
      const {count} = db.prepare('INSERT INTO local_auth_attempts (bucket,count,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count').bind(bucket, now+15*60_000).first();
      if (count > (route==='register' ? 15 : 40)) return accountResponse({error:'尝试次数较多，请稍后再试'},429);
      const existing = db.prepare('SELECT owner,salt,password_hash FROM local_users WHERE username=?').bind(name).first();
      const salt = route==='login' && existing ? existing.salt : randomBytes(16).toString('hex');
      const hash = await derive(pw, salt, 32, {N:32768,r:8,p:1,maxmem:64*1024*1024});
      if (route==='login' && (!existing || !timingSafeEqual(hash, Buffer.from(existing.password_hash,'hex'))))
        return accountResponse({error:'用户名或密码有误'},401);
      if (route==='register' && existing) return accountResponse({error:'该用户名已被使用'},409);
      const id = route==='register' ? 'local-' + randomUUID() : existing.owner;
      const token = randomBytes(32).toString('hex');
      const statements = [];
      if (route==='register') statements.push(db.prepare('INSERT INTO local_users (username,owner,salt,password_hash) VALUES (?,?,?,?)').bind(name,id,salt,hash.toString('hex')));
      statements.push(db.prepare('INSERT INTO workspaces(id) VALUES (?) ON CONFLICT(id) DO NOTHING').bind(id));
      const previous = tokenIn(request);
      if(previous) statements.push(db.prepare('DELETE FROM local_sessions WHERE digest=?').bind(digest(previous)));
      statements.push(db.prepare('INSERT INTO local_sessions (digest,owner,expires) VALUES (?,?,?)').bind(digest(token),id,now+age*1000));
      try { db.batch(statements); }
      catch (error) {
        if(route==='register' && db.prepare('SELECT owner FROM local_users WHERE username=?').bind(name).first()) return accountResponse({error:'该用户名已被使用'},409);
        throw error;
      }
      return accountResponse({user:{id,name},mode:'local'},200,{'Set-Cookie':cookie(request,token,age)});
    },
  };
}
