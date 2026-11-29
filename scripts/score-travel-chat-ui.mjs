// Acceptance checks for the dated, pre-registered questions. Live prices still require reading the linked product.
import fs from 'node:fs/promises';
import path from 'node:path';
import {parseArgs} from 'node:util';
const {values:{dir}}=parseArgs({options:{dir:{type:'string'}}});
if(!dir)throw Error('Supply --dir with the completed browser run.');
const cases=JSON.parse(await fs.readFile(new URL('./web-qa-cases.json',import.meta.url),'utf8'));
const checks={
  beijing:[[/20\s*元/,/淡季/],[/50\s*元/,/佛香阁/,/德和园/]],
  suzhou:[[/免费/,/预约/]],
  guangzhou:[[/野生动物世界/,/欢乐世界/]],
  nanjing:[[/70\s*元|[¥￥]\s*70/]],
  shanghai:[[/184\s*元|[¥￥]\s*184/,/可预订|可订|可售|有余票|可以预订|能订/]],
  blind_palace:[[/40\s*元|[¥￥]\s*40/,/淡季/]],
  blind_chengdu:[[/50\s*元|[¥￥]\s*50/]],
  holdout1:[[/([^\d]|^)2\s*元|[¥￥]\s*2(?:\D|$)/]],
  holdout2:[[/([^\d]|^)10\s*元/,/28\s*元/,/祈年殿/]]
};
function presentationFlags(text,id){
  const flags=(text.match(/据已读取资料|所给资料|本次检索|已查页面|根据现有资料|已获取的资料|现有资料里|供应商生成的线索|第三方网页片段/g)||[]);
  // QA warnings for a human to inspect. They are not filters in the answering agent.
  const paragraphs=text.split(/\n\s*\n/);
  const repeated=paragraphs.map(p=>new Set([...p.matchAll(/(?:¥|￥)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*元/g)].map(m=>m[1]||m[2])));
  if(repeated.some((set,i)=>[...set].some(price=>repeated.slice(i+1).some(other=>other.has(price)))))flags.push('跨段重复金额，需核对是否同一事实');
  if(id==='suzhou'&&paragraphs.filter(p=>/实名.{0,10}预约/.test(p)).length>1)flags.push('跨段重复实名预约');
  if(id==='holdout2'&&/(?:15|34)\s*元/.test(text)&&!/旺季.{0,18}(?:不适用|不执行)/.test(text))flags.push('12月出现旺季金额');
  if(['blind_chengdu','blind_palace','nanjing'].includes(id)&&/半票|半价票|学生票/.test(text))flags.push('成人普通票问题包含其他人群');
  return flags;
}
const rows=[];
for(const c of cases){
  let turns;try{turns=JSON.parse(await fs.readFile(path.join(dir,c.id+'.json'),'utf8'));}catch(e){if(e.code==='ENOENT')continue;throw e;}
  for(const [index,q] of c.questions.entries()){
    const row=turns[index]||{},text=row.text||'';
    const facts=(checks[c.id]?.[index]||[]).map(check=>({expected:check.source,found:check.test(text)}));
    const links=row.links||[],clicked=row.destinations||[row.clicked].filter(Boolean);
    const navigation=links.length>0&&clicked.length>0&&clicked.every(c=>c.title&&/^https?:/.test(c.destination)&&!c.error&&!/^(?:403|404|502|Access denied|安全验证)/i.test(c.title));
    const style=presentationFlags(text,c.id);
    const stock=c.id==='shanghai'?row.trace?.some(e=>e.operation==='ticket_calendar'&&e.received_rows>0):true;
    rows.push({case:c.id,turn:index+1,q,answered:!!text&&!row.error,facts,navigation,style,stock:stock??false,
      status:row.error||!text?'error':facts.every(f=>f.found)&&navigation&&!style.length&&stock?'inspect_sources':'incomplete'});
  }
}
console.log(JSON.stringify(rows,null,2));
if(!rows.length||rows.some(r=>r.status!=='inspect_sources'))process.exitCode=1;
