// A disposable HTTP service sits behind a simulated HTTPS proxy origin.
// Use two phases to verify the same account after replacing the server process.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {createTrip} from '../public/demo/trip.js';

const [phase, address, stateFile] = process.argv.slice(2);
const base = new URL(address);
if (!['init','restore'].includes(phase) || base.hostname !== '127.0.0.1' || !stateFile) {
  throw Error('Use init or restore, a disposable loopback URL, and a temporary state file.');
}
const origin = 'https://classroom.example.test';
const endpoint = path => new URL('/api/account/' + path, base);
const post = (route, body, headers = {}) => fetch(endpoint(route), {method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
let ready = false;
for (let n=0; n<50 && !ready; n++) {
  try { ready = (await fetch(endpoint('session'))).ok; } catch { /* Ingress is still starting. */ }
  if (!ready) await delay(200);
}
assert.ok(ready, 'standalone account service did not become ready');
assert.deepEqual(await (await fetch(endpoint('session'))).json(),{mode:'local',user:null,storage:'ready'});
assert.equal((await fetch(endpoint('workspace'))).status,401);

if (phase === 'init') {
  const email = 'student-' + randomBytes(8).toString('hex') + '@example.test';
  const password = randomBytes(24).toString('base64url');
  assert.equal((await post('register',{email,password},{origin:'https://foreign.example.test'})).status,403);
  const signup = await post('register',{email,password});
  assert.equal(signup.status,200);
  const session = signup.headers.get('set-cookie');
  for (const attr of ['HttpOnly','Secure','SameSite=Lax']) assert.ok(session.includes(attr));
  const {user} = await signup.json();
  const trip = createTrip({city:'广州',startDate:'2026-12-02',endDate:'2026-12-02'});
  const key = 'trip:'+trip.id;
  const saved = await fetch(endpoint('workspace'),{method:'PUT',headers:{origin,'content-type':'application/json',cookie:session.split(';')[0],'x-workspace-account':user.id},
    body:JSON.stringify({baseRevision:0,changes:{[key]:{trip}}})});
  assert.equal(saved.status,200);
  writeFileSync(stateFile,JSON.stringify({email,password,owner:user.id,key}),{mode:0o600,flag:'wx'});
} else {
  const {email,password,owner,key} = JSON.parse(readFileSync(stateFile,'utf8'));
  const login = await post('login',{identifier:email.toUpperCase(),password});
  assert.equal(login.status,200);
  assert.equal((await login.json()).user.id,owner);
  const workspace = await fetch(endpoint('workspace'),{headers:{cookie:login.headers.get('set-cookie').split(';')[0],'x-workspace-account':owner}});
  assert.equal(workspace.status,200);
  const data = await workspace.json();
  assert.equal(data.revision,1);
  assert.equal(data.documents[key].trip.city,'广州');
}
console.info(phase === 'init' ? 'HTTPS origin, secure email session and persisted write passed.' : 'Email login and saved trip survived server replacement.');
