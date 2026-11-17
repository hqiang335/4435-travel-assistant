// Read-only, real hosted API checks through an existing isolated browser session.
// Open the site with agent-browser first; no network mocks or product changes.
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';

const args=process.argv.slice(2),arg=(key,fallback)=>args.includes(key)?args[args.indexOf(key)+1]:fallback;
const directory=resolve(arg('--input','docs/verification/attraction-generalization-2026-11-18'));
const output=resolve(arg('--output',directory+'/browser'));
const ids=arg('--cases','suzhou-museum-ticket,disney-ticket,disney-activities').split(',');
const session=arg('--session','generalization-audit');
const browserBin=arg('--browser-bin','agent-browser');
if(!args.includes('--live')){console.log(JSON.stringify({network_requests:0,ids,session}));process.exit(0);}
const rows=await Promise.all(ids.map(async id=>{
  const row=JSON.parse(await fs.readFile(resolve(directory,id+'.json'),'utf8'));
  return {id,task:row.task,input:{...row.input,conversation_id:'browser-audit-'+id+'-'+Date.now()},local_implementation_commit:row.implementation_commit};
}));
await fs.mkdir(output,{recursive:true});
for(const id of ids)if(await fs.access(resolve(output,id+'.json')).then(()=>true,()=>false))throw Error('Output exists; preserve prior evidence: '+id);
function evaluate(script){
  const raw=execFileSync(browserBin,['--session',session,'--json','eval','--stdin'],{input:script,encoding:'utf8',timeout:30000,maxBuffer:8_000_000});
  const value=JSON.parse(raw);if(!value.success)throw Error(JSON.stringify(value.error));return value.data.result;
}
function launch(tasks){
  if(location.origin!=='https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site')throw Error('Unexpected browser origin');
  window.__attractionAudit={rows:[],done:false};
  void(async()=>{
    for(const task of tasks){
      const row={...task,mode:'live_deployed_browser_fetch',started_at:new Date().toISOString(),progress:[]},start=performance.now();
      try{
        const response=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(task.input),signal:AbortSignal.timeout(65000)});
        row.http_status=response.status;row.content_type=response.headers.get('content-type');
        if(!row.content_type?.includes('application/x-ndjson')){
          const body=await response.text();
          if(row.content_type?.includes('application/json'))row.result=JSON.parse(body);
          else row.error={message:'Non-JSON response',body_preview:body.slice(0,300)};
        }else{
          const reader=response.body.getReader(),decoder=new TextDecoder();let pending='';
          const accept=line=>{
            if(!line.trim())return;const event=JSON.parse(line),ms=performance.now()-start;
            if(event.type==='result')row.result=event.result;
            if(event.type==='error')row.error={message:event.message,code:event.code};
            if((event.type==='answer'&&event.answer||event.type==='result'&&event.result?.answer)&&row.first_answer_ms===undefined)row.first_answer_ms=ms;
            if(event.type==='progress'){if(row.first_progress_ms===undefined)row.first_progress_ms=ms;row.progress.push({ms,event});}
          };
          while(true){const {done,value}=await reader.read();pending+=decoder.decode(value,{stream:!done});const lines=pending.split('\n');pending=lines.pop();lines.forEach(accept);if(done){accept(pending);break;}}
        }
      }catch(error){row.error={name:error.name,message:error.message};}
      row.total_ms=performance.now()-start;window.__attractionAudit.rows.push(row);
    }
    window.__attractionAudit.done=true;
  })();
  return {queued:tasks.length};
}
console.log(evaluate('('+launch.toString()+')('+JSON.stringify(rows)+')'));
const saved=new Set(),deadline=Date.now()+220000;
while(Date.now()<deadline){
  const state=evaluate('JSON.parse(JSON.stringify(window.__attractionAudit,(key,value)=>key==="evidence_session"?"[session omitted]":value))');
  for(const row of state.rows)if(!saved.has(row.id)){
    await fs.writeFile(resolve(output,row.id+'.json'),JSON.stringify(row,null,2)+'\n',{flag:'wx'});saved.add(row.id);
    console.log(JSON.stringify({id:row.id,total_ms:row.total_ms,first_answer_ms:row.first_answer_ms,http_status:row.http_status,error:row.error,answer:row.result?.answer}));
  }
  if(state.done)process.exit(0);
  await new Promise(resolve=>setTimeout(resolve,1000));
}
throw Error('Browser audit timed out; completed evidence was preserved');
