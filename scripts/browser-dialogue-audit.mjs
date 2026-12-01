// Records genuine UI submissions. No routes, model replies or trip writes are mocked.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
const exec=promisify(execFile),[session,action,...words]=process.argv.slice(2);
const dir=process.env.EVIDENCE_DIR||'evidence/assistant-recovery/browser-stability/baseline';
await mkdir(dir,{recursive:true});
async function browser(...args){return (await exec('agent-browser',['--session',session,...args],{maxBuffer:12*1024*1024})).stdout;}
async function evaluate(code){
  const raw=await browser('eval','-b',Buffer.from(code).toString('base64'));
  try{return JSON.parse(raw);}catch{return raw;}
}
if(action==='install'){
  console.log(await evaluate(`(()=>{if(window.__dialogueAudit)return 'already installed';window.__dialogueAudit={calls:[]};const original=window.fetch;window.fetch=async function(...args){const url=String(args[0]?.url||args[0]);const record=url.includes('/api/assistant')?{url,started:Date.now(),request:args[1]?.body}:null;if(record)window.__dialogueAudit.calls.push(record);try{const response=await original.apply(this,args);if(record){record.status=response.status;response.clone().text().then(text=>{record.response=text;record.completed=Date.now()});}return response;}catch(error){if(record){record.error=error.message;record.completed=Date.now();}throw error;}};return 'installed';})()`));
}else if(action==='ask'){
  const question=words.join(' ');
  await browser('fill','input[name="question"]',question);
  await browser('click','form.place-question-form button[type="submit"]');
  console.log(JSON.stringify({session,question,submitted:true}));
}else if(action==='seed'){
  const setup=JSON.parse(await readFile(words[0],'utf8'));
  console.log(await evaluate(`(async()=>{const store=await import('/demo/trip-store.js');const trip=store.openLibrary(localStorage).state;const expected=trip.version;Object.assign(trip,${JSON.stringify(setup)});trip.version=expected+1;store.writeSavedTrip(localStorage,trip,null,expected);return {method:'test setup in isolated guest TripStore; real map identities',id:trip.id,activities:trip.activities,version:trip.version};})()`));
  await browser('reload');
}else if(action==='capture'){
  const label=words.join('-')||'turn';
  const state=await evaluate(`(async()=>{const audit=window.__dialogueAudit||{};const messages=Array.from(document.querySelectorAll('.place-chat-message')).map(x=>({role:x.classList.contains('user')?'user':'assistant',text:x.innerText,html:x.innerHTML}));const saved=await import('/demo/trip-store.js');const trip=saved.openLibrary(localStorage).state;return {url:location.href,at:new Date().toISOString(),busy:!!document.querySelector('[data-chat-stop]')||Array.from(document.querySelectorAll('button')).some(b=>/停止查询/.test(b.textContent)),messages,body:document.body.innerText,calls:audit.calls||[],trip,localStorage:Object.fromEntries(Object.entries(localStorage).filter(([key])=>!/auth|token|password|session/i.test(key)))};})()`);
  await writeFile(join(dir,session+'-'+label+'.json'),JSON.stringify(state,null,2));
  await browser('screenshot',join(process.cwd(),dir,session+'-'+label+'.png'));
  const calls=state.calls||[];console.log(JSON.stringify({session,label,busy:state.busy,messages:state.messages?.slice(-2).map(m=>({role:m.role,text:m.text.slice(0,6500)})),calls:calls.map(c=>({url:c.url,status:c.status,finished:!!c.completed,ms:c.completed-c.started}))}));
}else throw Error('Expected session install|ask|capture [text]');
