// Run two cold, frozen versions on a public question manifest. Reference prices stay outside this process.
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {parseArgs} from 'node:util';

const options=Object.fromEntries(['cases','baseline','candidate','out','env-file','browser-module','chromium'].map(k=>[k,{type:'string'}]));
const {values:args}=parseArgs({options});
for(const key of ['cases','baseline','candidate','out','env-file']){
  if(!args[key])throw Error('Missing --'+key);
}
const cases=JSON.parse(await fs.readFile(args.cases,'utf8'));
const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const allowed=['id','case_id','site_id','name','city','question','visit_date','sale_verified','stratum','party_size','provider_id'];
for(const c of cases){
  if(Object.keys(c).some(key=>!allowed.includes(key)))throw Error('Manifest contains a non-input field');
  if(c.sale_verified!==true||!/^\d{4}-\d\d-\d\d$/.test(c.visit_date)||c.visit_date<=today)throw Error('Case lacks verified future date');
  if(c.party_size!==1||!c.question.includes(c.name))throw Error('Case needs single-adult party and an explicit venue');
}
await fs.mkdir(args.out,{recursive:true});
async function execute(c,suite){
  const params=[path.join(import.meta.dirname,'audit-ticket-comparison.mjs'),'--mode','live','--revision',suite,
    '--runtime',path.resolve(args[suite]),'--out',path.resolve(args.out),'--cases',path.resolve(args.cases),
    '--only',c.case_id||c.id,'--env-file',path.resolve(args['env-file'])];
  for(const flag of ['browser-module','chromium'])if(args[flag])params.push('--'+flag,path.resolve(args[flag]));
  const child=spawn(process.execPath,params,{stdio:'inherit'});
  const code=await new Promise((done,fail)=>{child.once('error',fail);child.once('close',done);});
  if(code!==0)throw Error('Runner failed for '+suite+' '+c.id+' ('+code+')');
}
let next=0;
async function worker(){
  while(next<cases.length){
    const i=next++,c=cases[i];
    for(const suite of i%2?['candidate','baseline']:['baseline','candidate'])await execute(c,suite);
  }
}
await Promise.all([worker(),worker()]);
