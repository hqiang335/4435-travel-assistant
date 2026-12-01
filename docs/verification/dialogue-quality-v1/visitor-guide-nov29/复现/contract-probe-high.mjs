import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {modelConfig} from './frozen/B/lib/assistant-model.mjs';
const d=path.dirname(fileURLToPath(import.meta.url)), cfg=modelConfig({...process.env,DEEPSEEK_REASONING_EFFORT:"high"});
const boundary='识别游客实际需要的结果。输出 JSON {needs:[显式请求的交付],visit_quote:逐字日历日期、相对日期或季节或null,subject:票权对象或null}。使用guide来回答要玩什么或怎么玩；count用于要求数清场馆、景点或项目的数目；fare用于预算和金额；entitlement用于门票是否包含具体体验或另一处馆；inventory用于指定时段是否有可订名额；其余other。结合原话和历史补指代，但不要增加任何次要交付。一种票怎么选更省事，若询问焦点是票包含何物，仍只交付包含关系，除非还显式要价格或旅游玩法。一张票、两人、三天都是资格或数量条件，游客没有要求清点场所时不能输出count。日场、白天、夜间、半日和几小时是时段或时长，不是游玩日期。历史提过日期但本轮明确未定日期时，visit_quote为null。不要用查询日、行程背景日期或材料发布时间补日期。';
const bank=[
 ['长隆有什么玩的',[],['guide'],null],
 ['有几个园区？',['广州长隆旅游度假区','刚才查了票价'],['count'],null],
 ['我俩都想看熊猫。如果在门口只买最普通的票，能进去看吗？怎么选省事？',['北京动物园'],['entitlement'],null],
 ['我跟对象都二十多岁，就想白天进去耍一天。我俩进门这一笔加起来大概得留多少？',['成都欢乐谷'],['fare'],null],
 ['我们三个去平遥，只买古城通票可以进县衙吗？要不要另外买？',[],['entitlement'],null],
 ['武夷山竹筏需要单买吗？如果两个人一起坐，总共要留多少钱？',[],['entitlement','fare'],null],
 ['大连森林动物园，我们两个普通成年人，正常入园预算多少？',[],['fare'],null],
 ['十二月初去长沙橘子洲，只留两个最值得停的地方。',[],['guide'],'十二月初'],
 ['我没定哪天去，介绍下这里有什么可以玩的。',['刚才问过12月1日门票的参考价'],['guide'],null],
 ['下个月去洛阳，普通票能不能进珍宝馆？',[],['entitlement'],'下个月'],
 ['青海湖我只剩半天，挑两个风景好的地方。',[],['guide'],null],
 ['两个人下周五想去看展，上午还有两个名额吗？',[],['inventory'],'下周五'],
 ['这个度假区里面一共有几座主题乐园？我带两个孩子。',[],['count'],null]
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
const out=path.join(d,'report','后续验证');await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'同提示高推理对照.json'),JSON.stringify({scope:'冻结后的离线输入识别实验；未装入正式产品，没有联网搜事实，没有启封新题。',model:cfg.model,reasoning:cfg.reasoning,tests:rows},null,2));console.log('semantic',rows.filter(x=>x.passed).length+'/'+rows.length);

