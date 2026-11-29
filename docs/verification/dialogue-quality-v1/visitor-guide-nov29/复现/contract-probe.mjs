import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRuntime} from './frozen/B/lib/agent-runtime.mjs';
import {modelConfig} from './frozen/B/lib/assistant-model.mjs';
const d=path.dirname(fileURLToPath(import.meta.url)), cfg=modelConfig(process.env);
const boundary='只读游客原话和之前对话，从当前问句抽取需要回答的事项。输出 JSON {needs:[guide, count, fare, entitlement, inventory, other 中的一个或多个], visit_quote:游客明确说的游玩日期或季节逐字原文或null,subject:原话中的具体权益对象或null}。fare 表示多少钱、预算或票价比较；entitlement 表示普通票能否进入用户点名的另一处，或某项服务是否包含；多人、成人或团购身份本身不决定是否要报价。请保留组合需求。网页发布时间、系统查询时间、先前话题的运营日期都不能代替本题里的游玩日期。无明确出游日期用null。';
const bank=[
 ['长隆有什么玩的',[],['guide'],null],
 ['有几个园区？',['广州长隆旅游度假区','刚才查了票价'],['count'],null],
 ['我俩都想看熊猫。如果在门口只买最普通的票，能进去看吗？怎么选省事？',['北京动物园'],['entitlement'],null],
 ['我跟对象都二十多岁，就想白天进去耍一天。我俩进门这一笔加起来大概得留多少？',['成都欢乐谷'],['fare'],null],
 ['我们三个去平遥，只买古城通票可以进县衙吗？要不要另外买？',[],['entitlement'],null],
 ['武夷山竹筏需要单买吗？如果两个人一起坐，总共要留多少钱？',[],['entitlement','fare'],null],
 ['大连森林动物园，我们两个普通成年人，正常入园预算多少？',[],['fare'],null],
 ['十二月初去长沙橘子洲，只留两个最值得停的地方。',[],['guide'],'十二月初'],
 ['我没定哪天去，介绍下这里有什么可以玩的。',['刚才问过12月1日门票的参考价'],['guide'],null]
];
const rows=[];
for(let i=0;i<bank.length;i++){
 const [question,history,expected,visit]=bank[i],payload={question,history,as_of_date:'2026-11-29',itinerary_card_date:'2026-12-01'};
 const res=await fetch(cfg.baseURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+cfg.apiKey,'Content-Type':'application/json'},body:JSON.stringify({model:cfg.model,messages:[{role:'system',content:boundary},{role:'user',content:JSON.stringify(payload)}],response_format:{type:'json_object'},...cfg.reasoning}),signal:AbortSignal.timeout(26000)});
 let answer={},err=null;
 try{const reply=await res.json();answer=JSON.parse(reply.choices[0].message.content);}catch{err='未取得可读输出';}
 const needs=Array.isArray(answer.needs)?answer.needs:[];
 rows.push({question,history,expected,expected_visit_quote:visit,observed:answer,passed:JSON.stringify([...new Set(needs)].sort())===JSON.stringify([...expected].sort()) && (answer.visit_quote??null)===visit,error:err});
}
const out=path.join(d,'report','后续验证');await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'语义交付对照.json'),JSON.stringify({scope:'冻结后的离线输入识别实验；未装入正式产品，没有联网搜事实，没有启封新题。',model:cfg.model,tests:rows},null,2));console.log('semantic',rows.filter(x=>x.passed).length+'/'+rows.length);

