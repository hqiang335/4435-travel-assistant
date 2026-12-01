import test from 'node:test';
import assert from 'node:assert/strict';
import {attractionBlocks,researchAttractionWeb} from '../lib/attraction-web-research.mjs';
import {ticketIdentity,selectedProductDate} from '../lib/attraction-ticket-scope.mjs';
const place={name:'东海历史文化街区',city:'海城',address:'东海直街51号'};
const day='2026-12-03',env={DEEPSEEK_API_KEY:'fixture'};
const url='https://piao.qunar.com/scenic/detail.html';

test('an alias with a verified street address and a branch with a conflicting name resolve differently',()=>{
 const document={title:'东海直街历史文化街区门票',url,content:'东海直街历史文化街区。海城市东海直街51号。景区免费开放。'};
 assert.equal(ticketIdentity(document,{...place,address:undefined}).reason,'entity_alias_needs_address');
 assert.equal(ticketIdentity(document,place).reason,'alias_with_address');
 assert.equal(ticketIdentity({...document,content:'海城市东海直街151号。'},place).matched,false);
 const branch={name:'海城博物馆(本馆)',city:'海城',address:'东海直街51号'};
 assert.equal(ticketIdentity({title:'海城博物馆西馆',content:'东海直街51号，原正门附近。'},branch).matched,false);
});

test('product groups carry day count, eligibility and return the requested event only',()=>{
 const site={name:'苍木森林公园',city:'海城'};
 const result={url,title:site.name,content:'# 苍木森林公园\n\n### 门票\n\n1日票\n\n##### 成人票\n\n¥80起\n\n2日票\n\n须两日连续出行\n\n##### 成人票\n\n¥110起\n\n夜游活动票\n\n##### 家庭票2大1小\n\n¥260起'};
 const general=attractionBlocks(result,site,['ticket'],day,{question:'成人日场票'});
 assert.ok(general.some(b=>b.product_name==='1日票'&&b.ticket_facts[0]?.amount===80));
 assert.ok(general.some(b=>b.product_name==='2日票'&&b.conditions==='须两日连续出行'&&b.ticket_facts[0]?.amount===110));
 assert.ok(!general.some(b=>b.ticket_facts.some(f=>f.amount===260)));
 const event=attractionBlocks(result,site,['ticket'],day,{question:'夜游家庭票'});
 assert.ok(event.some(b=>b.product_name==='夜游活动票'&&b.ticket_facts[0]?.amount===260));
});

test('a same-URL second response can add a price, user posts and identical bodies do not add one',async()=>{
 const events=[];
 const product=text=>({url,title:place.name,content:'# '+place.name+'\n\n### 门票\n\n'+text});
 const results=[product('成人票：40元'),product('儿童票：20元'),product('儿童票：20元'),{url:'https://you.ctrip.com/travels/anything',title:place.name,content:place.name+' 成人票：800元'}];
 const rows=await researchAttractionWeb(place,'票价',env,{webFetch:async()=>Response.json({results}),onWebResearchEvent:e=>events.push(e)});
 assert.equal(rows.filter(a=>a.url===url).length,1);
 const amounts=new Set(rows.flatMap(a=>a.evidence_blocks.flatMap(b=>b.ticket_facts.map(f=>f.amount))));
 assert.deepEqual([...amounts].sort((a,b)=>a-b),[20,40]);
 assert.ok(events.some(e=>e.reason==='duplicate_body'));assert.ok(events.some(e=>e.reason==='user_generated'));
});

test('only explicit selected-day product facts can satisfy a dated request',()=>{
 assert.equal(selectedProductDate('发布时间：2026-12-03 门票120元'),null);
 assert.equal(selectedProductDate('游玩日期：2026-12-03至2026-12-06'),null);
 const result={url,title:place.name,content:'# '+place.name+'\n\n门票价格\n\n成人票：120元/张，游玩日期：2026-12-03'};
 assert.ok(attractionBlocks(result,place,['ticket'],day).some(b=>b.selected_date===day&&b.ticket_facts[0]?.amount===120));
 assert.equal(attractionBlocks(result,place,['ticket'],'2026-12-05').flatMap(b=>b.ticket_facts||[]).length,0);
});

test('an unknown or foreign publisher reporting resellers cannot become an admission quote',()=>{
 const r={url:'https://news.example.cn/guide',title:place.name+'预约爆满，黄牛代抢',content:place.name+'成人票：200元'};
 assert.deepEqual(attractionBlocks(r,place,['ticket'],day),[]);
});
