// Diagnostic only. Replays saved pages through the existing parser; --live
// additionally probes manually identified public URLs with the existing Fetch API.
// These probes are not evidence that automatic discovery found these pages.
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {attractionBlocks} from '../lib/attraction-web-research.mjs';
import {officialProfile} from '../lib/official-sources.mjs';

const root=resolve('docs/verification/chimelong-query-flow-2026-11-20');
const read=async name=>JSON.parse(await fs.readFile(resolve(root,name+'.json'),'utf8'));
const write=async(name,value)=>fs.writeFile(resolve(root,name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const cases=await Promise.all(['resort-ticket','safari-ticket'].map(read));
const original=cases[0],place=original.result.place;
const aggregate=original.calls.flatMap(c=>c.response?.results||[]).find(p=>p.url.includes('id=13628'));
const aliases=['广州长隆旅游度假区','广州长隆度假区','长隆野生动物世界'];
const replay=aliases.map(name=>{
  const blocks=attractionBlocks(aggregate,{...place,name},['ticket'],original.visit_date);
  return {name,blocks:blocks.length,ticket_blocks:blocks.filter(b=>b.ticket_facts?.length).length,
    evidence:blocks.filter(b=>b.ticket_facts?.length).map(b=>({text:b.text,date_check:b.date_check,ticket_facts:b.ticket_facts}))};
});
await write('diagnostic-replay',{
  mode:'offline_parser_replay_not_product_fix',original_file:'resort-ticket.json',
  page:{url:aggregate.url,title:aggregate.title,characters:aggregate.content.length},
  original_official_profile:officialProfile(place),
  official_profile_with_website:officialProfile({...place,website:'https://www.chimelong.com/'}),
  replay,
});
console.log(JSON.stringify({mode:'offline_replay',results:replay.map(({name,blocks,ticket_blocks})=>({name,blocks,ticket_blocks}))}));

if(process.argv.includes('--live')){
  const env={...process.env};
  for(const line of (await fs.readFile('.env.local','utf8')).split('\n')){
    const m=/^([A-Z_0-9]+)=(.*)$/.exec(line);if(m)env[m[1]]=m[2].trim().replace(/^['"]|['"]$/g,'');
  }
  if(!env.DEEPSEEK_API_KEY)throw Error('Search/Fetch credential missing');
  const secrets=Object.entries(env).filter(([k,v])=>/KEY|TOKEN|SECRET/.test(k)&&v?.length>5).map(([,v])=>v);
  const sanitize=value=>JSON.parse(JSON.stringify(value,(_,v)=>{
    if(typeof v!=='string')return v;
    for(const s of secrets)v=v.split(s).join('[REDACTED]');return v;
  }));
  const targets=[
    {id:'official-ticket',url:'https://www.chimelong.com/gz/ticket/index.html'},
    {id:'ctrip-safari',url:'https://you.ctrip.com/sight/guangzhou152/6802.html'},
    {id:'fliggy-happyworld',url:'https://traveldetail.fliggy.com/item.htm?_fli_online=true&_fli_webview=true&_projVer=2.0.12&_use_stream=1&disableNav=YES&hybrid=true&id=568918703320&pc=1&titleBarHidden=2'},
  ];
  for(const target of targets){
    const row={mode:'manual_url_existing_fetch_api',...target,started_at:new Date().toISOString()};
    const start=Date.now();
    try{
      const response=await fetch('https://api.deepseek.com/v1/tools/fetch',{
        method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),
        headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({url:target.url}),
      });
      row.http_status=response.status;const text=await response.text();
      try{row.response=JSON.parse(text);}catch{row.response_text=text;}
      row.body_characters=row.response?.content?.length||0;
      if(row.response?.content){
        row.parser_comparison=[place,cases[1].result.place].map(p=>({name:p.name,blocks:attractionBlocks({...row.response,url:target.url},p,['ticket'],original.visit_date).length}));
      }
    }catch(e){row.error={name:e.name,message:e.message};}
    row.elapsed_ms=Date.now()-start;
    await write('manual-'+target.id,sanitize(row));
    console.log(JSON.stringify({id:row.id,http_status:row.http_status,elapsed_ms:row.elapsed_ms,body_characters:row.body_characters,error:row.error,parser_comparison:row.parser_comparison}));
  }
}
