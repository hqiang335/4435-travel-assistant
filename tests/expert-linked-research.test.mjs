import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {researchAttractionWeb,attractionBlocks} from '../lib/attraction-web-research.mjs';
import {fliggyTicketUrl,fliggyTicketDocument} from '../lib/fliggy-ticket-page.mjs';
import {attractionSource} from '../lib/ticket-page-context.mjs';
import {supplierPageLeads} from '../lib/supplier-page-leads.mjs';
import {buildTicketCatalog} from '../lib/ticket-presentation.mjs';
import {qunarGroupDocument} from '../lib/qunar-ticket-page.mjs';
import {linkedPageAnswer} from '../lib/linked-page-answer.mjs';
import {integrateAnswer} from '../lib/answer-integration.mjs';
import {memoryContext,newThread} from '../public/demo/assistant-memory.js';
import {createTrip} from '../public/demo/trip.js';

// Real public documents captured 2026-12-02, replayed offline here. These tests
// do not assert that the same fares or inventory are available in production.
const panda=await readFile(new URL('./fixtures/linked-travel/fliggy-panda.txt',import.meta.url),'utf8');
const student=await readFile(new URL('./fixtures/linked-travel/qunar-student.txt',import.meta.url),'utf8');
const place={name:'成都大熊猫繁育研究基地',city:'成都'},date='2026-12-03',env={DEEPSEEK_API_KEY:'replay-only'};
const outer='https://market.m.taobao.com/app/trip/h5-poi-pc/pages/home/index.html?poiId=140626541&fpt=ai2c(sk.clawhub)';
const inner=fliggyTicketUrl(outer);
const record=text=>({ok:true,provider:'flyai',content:{text},sources:[{url:outer,label:place.name}]});

test('the expert POI link reaches the actual readable iframe before any search and binds each fare',async()=>{
  const requests=[];
  const articles=await researchAttractionWeb(place,'门票多少钱',env,{liveLookup:true,visit_date:date,researchTopics:['ticket'],
    sourceLeads:supplierPageLeads([record('价格未返回，但可以查看景点页面。')],place),
    officialFallback:()=>{throw Error('known page already covers display price');},
    webFetch:async(url,options)=>{
      const request=JSON.parse(options.body);requests.push({url,...request});
      assert.ok(url.endsWith('/fetch'),'do not search when the returned link is enough');assert.equal(request.url,inner);
      return Response.json({title:'门票',content:panda});
    }});
  assert.equal(requests.length,1);assert.equal(articles[0].lead_url,outer);
  const catalog=buildTicketCatalog({place,question:'门票多少钱',visit_date:date,articles});
  assert.deepEqual(catalog.entries.map(r=>[r.product_name,r.amount,r.from_price]),[['成人票',55,true],['学生票',27,true]]);
  assert.ok(catalog.entries.every(r=>r.source_type==='travel_platform'&&r.selected_date===null&&r.availability==='not_checked'));
  assert.match(catalog.entries[0].conditions,/19周岁/);
});

test('decimal package prices and garden projects are available when asked, never confused with admission',()=>{
  const raw={url:inner,title:'门票',content:panda};
  const only=fliggyTicketDocument(raw,place,{question:'票价'}),extras=fliggyTicketDocument(raw,place,{question:'门票套餐和园内项目价格'});
  assert.deepEqual(only.products.map(p=>Number(p.amount)),[55,27]);
  assert.ok(extras.products.some(p=>p.product==='门票+熊猫挂件'&&p.amount==='29.96'));
  assert.ok(extras.products.some(p=>p.category==='园内项目'&&p.amount==='1.5'));
  assert.ok(!extras.products.some(p=>/酒店|日游|包车/.test(p.category)));
  const blocks=attractionBlocks(extras,place,['ticket'],date,{question:'门票套餐和园内项目价格'});
  assert.ok(blocks.some(b=>b.product_name?.includes('熊猫挂件')&&b.ticket_facts?.[0].amount===29.96));
});

test('a returned link cannot relabel a different attraction as the requested venue',()=>{
  const other={name:'另一座熊猫乐园',city:'成都'},doc=fliggyTicketDocument({title:'门票',url:inner,content:panda},other);
  assert.deepEqual(doc.products,[]);assert.equal(doc.title,'门票');
  assert.deepEqual(attractionBlocks(doc,other,['ticket'],date),[]);
  assert.equal(attractionSource(outer,place).provider,'飞猪');
  assert.equal(attractionSource('https://market.m.taobao.com/app/other/item',place).type,'web_publisher');
});

test('FlyAI short links resolve to the observed same-POI ticket route, without opening guide sub-venues',async()=>{
  const short='https://router.feizhu.com/multi/webview?url=https%3A%2F%2Frouter.feizhu.com%2Fws%2Ffixture',calls=[];
  const result=record('['+place.name+']('+short+')\n\n[太阳产房](https://router.feizhu.com/ws/child)');result.sources=[];
  const leads=supplierPageLeads([result],place);assert.equal(leads.length,1);assert.equal(leads[0].url,short);
  const articles=await researchAttractionWeb(place,'票价',env,{liveLookup:true,visit_date:date,researchTopics:['ticket'],sourceLeads:leads,
    webFetch:async(url,options)=>{
      calls.push(url);
      if(url===short)return new Response(null,{status:302,headers:{location:'https://outfliggys.m.taobao.com/app/trip/rx-trip-ticket/pages/detail?poiId=140626541'}});
      const request=JSON.parse(options.body);assert.equal(request.url,inner);return Response.json({title:'门票',content:panda});
    }});
  assert.deepEqual(calls,[short,'https://api.deepseek.com/v1/tools/fetch']);
  assert.equal(articles[0].lead_url,short);assert.ok(articles[0].evidence_blocks.some(b=>b.product_name==='成人票'));
});

test('the real Qunar featured area retains ordinary adult and child prices above the grouped shelf',async()=>{
  const html=await readFile(new URL('./fixtures/linked-travel/qunar-happy-featured.html',import.meta.url),'utf8'),entity={name:'成都欢乐谷',city:'成都'};
  const doc={...qunarGroupDocument(html),url:'https://touch.piao.qunar.com/touch/detail.htm?id=8508'};
  const evidence_blocks=attractionBlocks(doc,entity,['ticket'],date,{question:'门票多少钱'});
  const articles=[{id:'qunar-featured',url:doc.url,entity_name:entity.name,entity_bound:true,publisher_type:'travel_platform',evidence_blocks}];
  const catalog=buildTicketCatalog({place:entity,question:'门票多少钱',visit_date:date,articles});
  assert.ok(catalog.entries.some(e=>e.amount===230&&e.label.includes('成人')));
  assert.ok(catalog.entries.some(e=>e.amount===120&&e.label.includes('儿童')));
  assert.ok(!catalog.entries.some(e=>e.selected_date||e.availability!=='not_checked'));
});

test('a static Qunar product shell falls through to rendered Fetch at the same URL; youth fare is not an annual pass or adult fare',async()=>{
  const entity={name:'成都欢乐谷',city:'成都'},url='https://touch.piao.qunar.com/touch/productdetail.htm?productId=374410055',calls=[];
  const articles=await researchAttractionWeb(entity,'学生票价',env,{liveLookup:true,visit_date:date,researchTopics:['ticket'],sourceLeads:[{url,title:'成都欢乐谷青少年票'}],
    webFetch:async(target,options)=>{
      calls.push(target);
      if(target===url)return new Response('<title>门票产品详情</title><script src="render.js"></script>',{headers:{'Content-Type':'text/html'}});
      assert.ok(target.endsWith('/fetch'));
      return Response.json({title:'成都欢乐谷青少年票',content:student});
    }});
  assert.deepEqual(calls,[url,'https://api.deepseek.com/v1/tools/fetch']);
  const input={place:entity,visit_date:date,articles},catalog=buildTicketCatalog({...input,question:'学生票价'});
  assert.equal(catalog.entries[0].amount,190);assert.match(catalog.entries[0].label,/青少年票/);
  assert.deepEqual(buildTicketCatalog({...input,question:'成人票价'}).entries,[]);
});

test('unreadable expert links fall back across multiple platforms and report the failure',async()=>{
  const queries=[],events=[];
  await researchAttractionWeb(place,'门票价格',env,{liveLookup:true,visit_date:date,researchTopics:['ticket'],sourceLeads:[{url:inner,title:place.name}],
    onWebResearchEvent:e=>events.push(e),webFetch:async(url,options)=>{
      const data=JSON.parse(options.body);if(data.query)queries.push(data.query);
      if(data.url)throw Error('read timeout');return Response.json({results:[]});
    },officialFallback:async()=>({articles:[]})});
  const platforms=queries.filter(q=>/site:(?:fliggy|piao\.qunar)/.test(q));
  assert.ok(platforms.some(q=>q.includes('fliggy.com')));assert.ok(platforms.some(q=>q.includes('piao.qunar.com')));
  // No platform cap: the fallback also queries Ctrip/Meituan etc. so a failed
  // platform does not end the search (total reads stay bounded by fetchLimit).
  assert.ok(queries.some(q=>/ctrip|meituan/.test(q)));
  assert.ok(events.some(e=>e.phase==='fetch'&&e.status==='failed'));
});

test('main integration reads the complete late guide and preserves unedited Markdown; actual answer survives conversation context',async()=>{
  const trip=createTrip({city:'成都',startDate:date,endDate:date}),question='门票多少钱，怎么玩？';
  const lead='# 游玩建议\n\n'+Array.from({length:110},(_,i)=>'- 第'+i+'段看点，按自己的节奏慢慢逛。').join('\n');
  const tail='\n\n## 午后选择\n\n可以回到竹林旁休息，放弃较远的一段。';
  const result={ok:true,answer:lead+tail+'\n\n供应商资料建议按兴趣取舍。',sources:[],blocks:[{type:'guide_source'}]};
  const input={trip,day:1,question,memory:{history:[],items:[]}},trace=[];
  const integrated=await integrateAnswer(result,input,{trace,signal:new AbortController().signal,model:async(role,data)=>{
    assert.equal(role,'answer_integration');assert.equal(data.lines.map(l=>l[1]).join('\n'),result.answer);
    assert.ok(data.lines.some(l=>l[1].includes('放弃较远的一段')));
    return {read_complete:true,edits:[{line:data.lines.length,text:'按兴趣取舍就好。'}]};
  }});
  assert.ok(integrated.answer.startsWith(lead));assert.match(integrated.answer,/## 午后选择/);assert.doesNotMatch(integrated.answer,/供应商/);
  assert.equal(integrated.answer_review.complete,true);
  const thread=newThread({trip,day:1},{type:'day',day:1});thread.messages.push({id:'answer-1',role:'assistant',content:integrated.answer});
  const history=memoryContext(thread).history;
  assert.equal(history.at(-1).content,integrated.answer);assert.ok(history.at(-1).content.length>2000);
});

test('reviewed answers retain the canonical proposal timetable without failing on its final replacement',async()=>{
  const trip=createTrip({city:'成都',startDate:date,endDate:date});
  const proposal={after:[{day:1,name:'人民公园',start:540,end:600,duration:60}]};
  const result={answer:'| 时间 | 安排 | 停留 |\n| --- | --- | --- |\n| 08:00 | 旧安排 | 30 分钟 |\n\n建议慢慢逛。',sources:[],blocks:[{type:'guide_source'},{type:'proposal',proposal}]};
  const integrated=await integrateAnswer(result,{trip,day:1,question:'给我预览',memory:{history:[],items:[]}},{trace:[],signal:new AbortController().signal,model:async()=>({edits:[]})});
  assert.equal(integrated.answer_review.complete,true);
  assert.match(integrated.answer,/09:00–10:00 \| 人民公园 \| 60 分钟/);
  assert.doesNotMatch(integrated.answer,/旧安排|08:00/);
  assert.match(integrated.answer,/建议慢慢逛/);
});

test('failed holistic reading is explicit and never reported as completed',async()=>{
  const trip=createTrip({city:'成都',startDate:date,endDate:date}),result={answer:'# 可用攻略\n正文。',blocks:[{type:'guide_source'}]};
  const answer=await integrateAnswer(result,{trip,day:1,question:'怎么玩',memory:{history:[],items:[]}},{trace:[],signal:new AbortController().signal,model:async()=>{throw Error('model unavailable');}});
  assert.equal(answer.answer,result.answer);assert.equal(answer.answer_review.complete,false);
});

test('final presentation resolves internal attribution against actual expert sources even when the reviewer leaves it untouched',async()=>{
  const trip=createTrip({city:'成都',startDate:date,endDate:date}),sources=[{id:'fly',record_id:'fly',provider:'flyai'},{id:'mt',record_id:'mt',provider:'meituan'}];
  const result={answer:'## 看点\n供应商资料建议慢慢逛。[fly]\n供应商资料也提到竹林。[fly]\n供应商建议按口味点菜。[mt]',sources,blocks:[{type:'guide_source'}]};
  const answer=await integrateAnswer(result,{trip,day:1,question:'怎么玩',memory:{history:[],items:[]}},{trace:[],signal:new AbortController().signal,model:async()=>({edits:[]})});
  assert.match(answer.answer,/## 看点\n建议慢慢逛/);assert.match(answer.answer,/飞猪提供的介绍也提到竹林/);
  assert.doesNotMatch(answer.answer,/供应商/);assert.match(answer.answer,/\[mt\]/);assert.equal(answer.answer_review.complete,true);
});

test('current Flypig offer prices stay with the right audience, not the crossed price or discount label',async()=>{
  const raw=await readFile(new URL('./fixtures/linked-travel/fliggy-happy.txt',import.meta.url),'utf8'),p={name:'成都欢乐谷',city:'成都'};
  const doc=fliggyTicketDocument({url:inner,title:'门票',content:raw},p);
  assert.deepEqual(doc.products.map(r=>[r.product,r.amount]),[['成人票','229'],['儿童票','119'],['学生票','189']]);
  const evidence_blocks=attractionBlocks(doc,p,['ticket','opening'],date,{question:'票价与开放时间'});
  const article={id:'f-happy',entity_name:p.name,entity_bound:true,publisher_type:'travel_platform',provider:'飞猪',url:inner,evidence_blocks};
  const written=linkedPageAnswer({live_lookup:true,place:p,question:'请查询成都欢乐谷成人票及各类票价格和开放时段',traveler_request:'成都欢乐谷票价多少，开放时间是几点到几点？',required_topics:['ticket','opening'],visit_date:date,articles:[article]});
  assert.match(written.answer,/229元起/);assert.match(written.answer,/10:00-18:00/);assert.doesNotMatch(written.answer,/最晚.*17:00/);
});

test('the Guangzhou holdout retains day-ticket, afternoon and family scopes and decimal discounts',async()=>{
  const content=await readFile(new URL('./fixtures/linked-travel/fliggy-chimelong.txt',import.meta.url),'utf8'),p={name:'广州长隆野生动物世界',city:'广州'};
  const doc=fliggyTicketDocument({url:'https://market.m.taobao.com/app/trip/rx-trip-ticket-pc/pages/detail?poiId=110',title:'门票',content},p);
  const evidence_blocks=attractionBlocks(doc,p,['ticket'],date,{question:'门票多少钱'});
  const articles=[{id:'holdout',url:doc.url,entity_name:p.name,entity_bound:true,publisher_type:'travel_platform',provider:'飞猪',evidence_blocks}];
  const catalog=buildTicketCatalog({place:p,question:'门票多少钱',visit_date:date,articles});
  assert.ok(catalog.entries.some(e=>e.product_name==='成人票 · 1日门票'&&e.amount===282.99));
  assert.ok(catalog.entries.some(e=>e.product_name==='成人票 · 午后票'&&e.amount===178.2));
  assert.ok(!catalog.entries.some(e=>/无需取票/.test(e.product_name)||e.amount<10));
});
