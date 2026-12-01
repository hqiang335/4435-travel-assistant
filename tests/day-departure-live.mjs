import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {readAssistantStream} from '../public/demo/assistant-stream.js';
import {conversationTrip} from './fixtures/conversation-trip.mjs';

const base=process.env.DEMO_URL||'http://127.0.0.1:4176',out=process.env.EVIDENCE_DIR;
assert.ok(out,'Set EVIDENCE_DIR for the live acceptance record');
await mkdir(out,{recursive:true});
const cases=[
  {key:'second_day',text:'第二天想睡个懒觉，帮我把当天出门时间定在上午十点，第一天照旧。',starts:[540,600]},
  {key:'prior_advice',text:'好，按你刚提的出发时间改行程吧。',previous:'第一天可以八点半出发，先逛宽窄巷子再去公园。',starts:[510,540]},
  {key:'relative',text:'两天的出发时间都提早半小时，帮我这么调整。',starts:[510,570]},
  {key:'fixed',text:'把今天的出发时间改到十点半。',reason:/预约|固定/u},
  {key:'advice',text:'早上八点半出发合适吗？先给建议，别改我的行程。'},
  {key:'ambiguous',text:'按你说的出发时间调整吧。',previous:'第一天你可以八点出发，或者九点半出发。',reason:/几点|哪[一一个]|确认|选/u}
];
const evidence=[];
for(const item of cases){
  const trip=conversationTrip();
  trip.activities=trip.activities.slice(0,2).reverse();
  if(item.key==='relative')trip.days[1].start=600;
  if(item.key==='fixed')Object.assign(trip.activities[0],{locked:true,fixed:570});
  const memory={history:item.previous?[{role:'assistant',content:item.previous}]:[],items:[],summary:[],revision:0};
  const body={question:item.text,trip,day:1,scope:{type:'day',day:1},memory,conversation_id:crypto.randomUUID(),conversation_protocol:1};
  const response=await fetch(base+'/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(body)});
  const result=await readAssistantStream(response,()=>{});
  const preview=result.blocks?.find(b=>b.type==='proposal')?.proposal;
  const row={scenario:item.key,question:item.text,previous:item.previous,status:response.status,answer:result.answer?.slice(0,260),
    expected:item.starts??null,preview:preview?.next.days.map(d=>d.start)??null,
    outcome:result.observability?.trace.find(t=>t.stage==='turn_outcome')?.kind};
  row.passed=response.ok&&JSON.stringify(row.preview)===JSON.stringify(row.expected)&&(!item.reason||item.reason.test(row.answer));
  evidence.push(row);console.log(item.key,row.passed?'passed':row);
}
await writeFile(join(out,'live-cases.json'),JSON.stringify(evidence,null,2)+'\n');
assert.ok(evidence.every(row=>row.passed),'See live-cases.json for the specific departure or conflict');
