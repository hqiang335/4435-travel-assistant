// Read-only capture of generated QA workspaces; cookies and passwords are never recorded.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const [session,label='state'] = process.argv.slice(2);
if(!/^workspace-[a-z0-9-]+$/.test(session||'')||!/^[a-z0-9-]+$/.test(label))throw Error('Use a workspace-* QA session and a simple label.');
const exec=promisify(execFile),browser=async(...args)=>(await exec('agent-browser',['--session',session,...args],{maxBuffer:12*1024*1024,timeout:30000})).stdout;
const dir=resolve('evidence/assistant-recovery/workspace-polish-2026-12-02');await mkdir(dir,{recursive:true});
const settled=JSON.parse(await browser('eval','-b',Buffer.from(`(async()=>{for(let i=0;i<50;i++){if(!document.querySelector('#modal')?.inert&&!document.querySelector('.travel-chat[inert]'))return true;await new Promise(r=>setTimeout(r,100));}throw Error('UI transition did not settle');})()`).toString('base64')));
if(!settled)throw Error('UI not ready');
if(label==='settle'){console.log(JSON.stringify({session,settled:true}));process.exit(0);}
const code=`(async()=>{
  if(!['127.0.0.1','localhost','[::1]'].includes(location.hostname))throw Error('Local QA pages only');
  const s=await import('/demo/trip-store.js'),c=await import('/demo/workspace-context.js');
  const account=c.workspaceAccount(),mine=s.listSavedTrips(c.workspaceStorage(account,localStorage)),guest=s.listSavedTrips(localStorage);
  let cloud={skipped:true};
  if(account&&navigator.onLine){try{const r=await fetch('/api/account/workspace',{headers:{'X-Workspace-Account':account},cache:'no-store'});const d=await r.json();cloud={status:r.status,revision:d.revision,keys:Object.keys(d.documents||{})};}catch(e){cloud={error:e.name};}}
  const conflict=document.querySelector('[data-account-conflict]');
  const trips=rows=>rows.map(t=>({id:t.id,title:t.title,version:t.version,budget:t.budget,budget_source:t.budget_source,activities:t.activities.map(a=>({id:a.id,day:a.day,place:a.place,duration:a.duration,locked:a.locked})),expense_count:t.expenses?.length||0}));
  return {url:location.href,viewport:[innerWidth,innerHeight],online:navigator.onLine,body:document.body.innerText,
    modal_open:!!document.querySelector('#modal[open]'),account_status:document.querySelector('[data-account-status]')?.textContent,
    conflict_hidden:conflict?.hidden,conflict_display:conflict?getComputedStyle(conflict).display:null,
    import_note:document.querySelector('[data-account-import-result]')?.textContent,
    menu_actions:Array.from(document.querySelectorAll('.workspace-tools [data-action]')).map(e=>e.dataset.action),
    overflow:document.documentElement.scrollWidth>innerWidth,cloud,trips:trips(mine),guest:trips(guest)};
})()`;
const state=JSON.parse(await browser('eval','-b',Buffer.from(code).toString('base64')));
await writeFile(resolve(dir,session+'-'+label+'.json'),JSON.stringify(state,null,2)+'\n');
await browser('screenshot',resolve(dir,session+'-'+label+'.png'));
console.log(JSON.stringify({session,label,online:state.online,account_status:state.account_status,conflict_display:state.conflict_display,menu_actions:state.menu_actions,overflow:state.overflow,cloud:state.cloud,trip_count:state.trips.length,guest_count:state.guest.length}));
