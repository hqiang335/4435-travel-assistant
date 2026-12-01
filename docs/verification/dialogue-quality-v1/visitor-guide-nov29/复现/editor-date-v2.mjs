import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {modelConfig} from './frozen/B/lib/assistant-model.mjs';
const d=path.dirname(fileURLToPath(import.meta.url));
const cfg=modelConfig({...process.env,DEEPSEEK_REASONING_EFFORT:'off'});
const contract='核对旅行助手已经写给游客的文字。只校正误把查询日、行程卡或网页发布时间当作用户出行时间、同一个日期写成错误星期的问题。逐字保留其他推荐。输出JSON {edits:[{old:原回答中的连续原文,new:简洁的替代文字}]}。没有此类问题返回空数组。用户问一般攻略时，客观的季节性知识本身可以保留；只去掉无从得知的出行月份或当日状态。明确给出日期时依日历事实。若整条建议建立在错误星期上，替换整条，保留仍有用的联系方式或查验提醒。逐句定位：若原文日期和所附星期正确，把该句保留不动。无用户日期时，只去掉错误假定；若是季节性运营，可给查看运营日历的动作，不要把该假定改写成缺乏证据的另一段月份、某个季节或整季停运。不要把编辑过程写给游客，不引入新的游玩事实。';
const results=[];
for(const [arm,id] of [['guide-final','V01'],['live-b2','B01'],...['V02','V03','V04','V05','V06'].map(id=>['guide-final',id])]){
 const [r]=JSON.parse(await fs.readFile(path.join(d,arm,id+'.json'),'utf8'));
 const facts={query_date:'2026-11-29',background_card:'2026-12-01',visitor_date:id==='B01'?'12月1日':null,calendar:id==='B01'?[{date:'2026-12-01',weekday:'星期二'}]:[]};
 const messages=[{role:'system',content:contract},{role:'user',content:JSON.stringify({question:r.question,dates:facts,draft:r.text})}];
 let edits=[],error=null,body=r.text,applied=[];
 try{
  const res=await fetch(cfg.baseURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+cfg.apiKey,'Content-Type':'application/json'},body:JSON.stringify({model:cfg.model,messages,response_format:{type:'json_object'},...cfg.reasoning}),signal:AbortSignal.timeout(23000)});
  if(!res.ok)throw Error('HTTP '+res.status);
  edits=JSON.parse((await res.json()).choices[0].message.content).edits;
  if(!Array.isArray(edits))throw Error('schema');
  for(const edit of edits){
   if(typeof edit.old!=='string'||!edit.old||typeof edit.new!=='string'||!body.includes(edit.old)||body.split(edit.old).length!==2)throw Error('unmatched_excerpt');
   body=body.replace(edit.old,()=>edit.new);applied.push(edit);
  }
 }catch(e){error=e.message;}
 results.push({arm,id,question:r.question,dates:facts,original:r.text,proposed_edits:edits,applied,error,after:body});
}
await fs.writeFile(path.join(d,'report/后续验证/出行日期成稿复验.json'),JSON.stringify({model:cfg.model,source:'已验收答案的固定文本，人工标注日期角色，独立编辑重放；不参与正式网页评分。',results},null,2));
console.log(results.map(v=>[v.id,v.applied.length,v.error]));

