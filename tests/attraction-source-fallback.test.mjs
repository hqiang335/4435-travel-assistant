import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {researchAttractionWeb,attractionBlocks} from '../lib/attraction-web-research.mjs';
import {buildTicketCatalog,renderTicketCatalog,ticketQuestionOnly} from '../lib/ticket-presentation.mjs';
import {officialTextBlocks} from '../lib/official-document.mjs';
import {writeEvidenceAnswer} from '../lib/assistant-research.mjs';
import {selectedQuestionPlan} from '../lib/assistant-fast-path.mjs';

const place={name:'成都动物园',city:'成都市',website:'https://www.cdzoo.com.cn/'},date='2026-11-18',env={DEEPSEEK_API_KEY:'test'};
const article=(text,extra={})=>({id:'test-page',url:'https://www.cdzoo.com.cn/guide',entity_name:place.name,entity_bound:true,publisher_type:'venue_website',passage:place.name+'\n'+text,evidence_blocks:officialTextBlocks('门票价格\n\n'+text,['ticket'],date),...extra});
test('thin nonempty search body triggers Fetch; website is optional, package and UGC prices cannot donate facts',async()=>{
  const calls=[];
  const articles=await researchAttractionWeb({...place,website:null},'门票票价',env,{webFetch:async(url,request)=>{
    const body=JSON.parse(request.body);calls.push({url,body});
    if(url.endsWith('/search'))return Response.json({results:[
      {title:'成都动物园',url:'https://you.ctrip.com/sight/chengdu/zoo.html',content:'# 成都动物园\n\n门票预订'},
      {title:'成都动物园酒店套餐',url:'https://piao.qunar.com/daytrip/1',content:'成都动物园套票698元'},
      {title:'成都动物园游记',url:'https://you.ctrip.com/travelogue/1',content:'成都动物园门票1元'},
    ]});
    return Response.json({title:'成都动物园',content:'# 成都动物园\n\n### 门票\n\n##### 成人票\n\n¥20起\n\n##### 儿童票\n\n¥10起\n\n## 游客点评\n\n成人票1元'});
  }});
  assert.equal(calls.filter(c=>c.url.endsWith('/search')).length,2);
  assert.equal(calls.filter(c=>c.url.endsWith('/fetch')).length,1);
  assert.equal(articles[0].publisher_type,'travel_platform');assert.equal(articles[0].publisher_verified,false);
  const input={place,question:'票价信息',articles,visit_date:date,party_size:2};
  const catalog=buildTicketCatalog(input),answer=renderTicketCatalog(catalog,input);
  assert.deepEqual(catalog.entries.map(e=>e.amount),[20,10]);assert.match(answer,/20元起/);assert.match(answer,/旅游平台页面展示/);
  assert.doesNotMatch(answer,/698|1元|两名|两人|40元|总价/);
});
test('complete price paragraphs survive; mixed-place list and different city cannot transfer price',()=>{
  const r={title:place.name,url:'https://you.ctrip.com/sight/a',content:'# 成都动物园\n\n成人票：20元/人\n\n儿童票：10元/人\n\n## 游客点评\n\n门票1元'};
  const blocks=attractionBlocks(r,place,['ticket'],date);assert.ok(blocks.length);assert.doesNotMatch(blocks.map(b=>b.text).join('\n'),/1元/);
  assert.deepEqual(attractionBlocks({...r,title:'上海动物园',content:'# 上海动物园\n门票40元'},place,['ticket'],date),[]);
  const scoped=attractionBlocks({title:'成都动物园门票攻略',url:'https://guide.example.org/a',content:'一、成都动物园\n门票20元。\n二、另一博物馆\n门票99元。'},place,['ticket'],date);
  assert.doesNotMatch(scoped.map(b=>b.text).join('\n'),/99元/);
});
test('real image transcription keeps all ordinary price rows and Friday exception, without appending duplicate prose',()=>{
  const frozen=JSON.parse(fs.readFileSync(new URL('../docs/verification/official-place-research/new-v2/happy-ticket.json',import.meta.url)));
  const input={place:frozen.place,question:'欢乐谷票价',visit_date:date,party_size:2,articles:frozen.retrieval.articles};
  const catalog=buildTicketCatalog(input),answer=renderTicketCatalog(catalog,input);
  assert.deepEqual(catalog.entries.filter(e=>e.amount>0).map(e=>e.amount),[230,190,120,80,115,115,150,168]);
  assert.doesNotMatch(answer,/生日|周五/);
  const detailed=renderTicketCatalog(catalog,{...input,question:'所有票种'});assert.match(detailed,/周五/);assert.match(detailed,/生日/);assert.doesNotMatch(answer,/460|两人|成年人|指定日票的适用条件/);
});
test('HTML and Markdown ticket tables preserve age, free-entry and session distinctions',()=>{
  const frozen=JSON.parse(fs.readFileSync(new URL('../docs/verification/official-place-research/new-v2/panda-ticket.json',import.meta.url)));
  for(const articles of [frozen.retrieval.articles,[{...frozen.retrieval.articles[0],evidence_blocks:officialTextBlocks(fs.readFileSync(new URL('./fixtures/official-place-evidence/panda-ticket.txt',import.meta.url),'utf8'),['ticket'],date)}]]){
    const input={place:frozen.place,question:'票价信息',visit_date:date,articles},catalog=buildTicketCatalog(input),answer=renderTicketCatalog(catalog,input);
    assert.deepEqual(catalog.entries.map(e=>e.amount),[55,27,0,0,0]);assert.match(answer,/18岁\(不含\)-59岁\(含\)/);assert.match(answer,/无需预约/);assert.match(answer,/本科及以下/);assert.doesNotMatch(answer,/168元|总价/);
  }
});
test('ticket presentation skips expired offers, unrelated tours and ambiguous price assignments',()=>{
  const input={place,question:'票价信息',visit_date:date,articles:[article('成人票：20元/人\n\n学生票：10元/人\n\n一日游票：207元\n\n儿童票：原价20元，现价10元\n\n限时票：5元，2026年10月1日至10月3日') ]};
  const catalog=buildTicketCatalog(input);assert.deepEqual(catalog.entries.map(e=>e.amount),[20,10]);
});
test('narrow ticket answer uses deterministic renderer without a composition or review model call',async()=>{
  const input={place,city:place.city,question:'票价信息',visit_date:date,party_size:2,articles:[article('成人票：20元/人\n\n半价票：10元/人')]};
  const response=await writeEvidenceAnswer(input,env,{modelFetch:()=>{throw Error('unexpected model');},answerReviewer:()=>{throw Error('unexpected reviewer');}});
  assert.equal(response.selection_complete,true);assert.deepEqual(response.selected,[]);assert.equal(response.trace.presentation,'ticket_catalog');assert.equal(response.trace.model_calls,0);assert.match(response.answer,/半价票：10元/);assert.doesNotMatch(response.answer,/40元|两人/);
});
test('format applies to ticket overview, leaving compound questions and explicit totals to reasoning',()=>{
  assert.equal(ticketQuestionOnly('成都动物园票价',place),true);assert.equal(ticketQuestionOnly('门票及预约信息',place),false);assert.equal(ticketQuestionOnly('两个人门票一共多少钱',place),false);
  assert.equal(selectedQuestionPlan({scope:{type:'place',place_id:'id',name:'成都欢乐谷'},trip:{city:'成都'},question:'欢乐谷票价'}).topics[0],'ticket');
  const input={place,question:'成人票多少钱',articles:[article('成人票：20元/人\n\n学生票：10元/人')]};assert.equal(buildTicketCatalog(input).entries.length,1);
});
test('bounded fetch failures and external cancellation do not cause retry loops',async()=>{
  let fetches=0;
  await researchAttractionWeb(place,'门票',env,{webFetch:async(url)=>{if(url.endsWith('/fetch')){fetches++;throw Error('offline');}return Response.json({results:Array.from({length:6},(_,i)=>({url:'https://tickets.example.org/'+i,title:place.name,content:place.name+'门票'}))});}});
  assert.ok(fetches<=3);
  const controller=new AbortController();controller.abort();await assert.rejects(researchAttractionWeb(place,'门票',env,{signal:controller.signal,webFetch:async()=>{throw controller.signal.reason;}}),{name:'AbortError'});
});
test('usable platform data comes before a configured official site without another search or official read',async()=>{
  const calls=[];
  const articles=await researchAttractionWeb(place,'票价信息',env,{officialFallback:()=>{throw Error('official read should not run');},webFetch:async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});return Response.json({results:[{title:place.name,url:'https://piao.qunar.com/touch/detail_9616.html',content:place.name+'\n\n门票价格\n\n成人票：20元/人'}]});
  }});
  assert.equal(calls.length,1);assert.match(calls[0].body.query,/site:piao.qunar.com/);assert.equal(articles[0].publisher_type,'travel_platform');
});
test('platform subcategories cannot reclassify a VR exhibition or tour as ordinary admission',()=>{
  const frozen=JSON.parse(fs.readFileSync(new URL('../docs/verification/attraction-source-fallback/new-museum.json',import.meta.url)));
  const poi={name:'四川博物院',city:'成都'};
  const raw=frozen.calls.flatMap(c=>c.body.results||[]).find(r=>r.url.startsWith('https://touch.piao.qunar.com'));
  const blocks=attractionBlocks(raw,poi,['ticket'],date);assert.equal(blocks.flatMap(b=>b.ticket_facts||[]).length,0);
});
test('an adult amount cannot hide an advertised child or student ticket without a price',async()=>{
  let supplements=0,searches=0;
  const articles=await researchAttractionWeb(place,'票价信息',env,{officialFallback:()=>{supplements++;return {articles:[article('成人票：20元/人\n\n学生票：10元/人；限全日制学生')]};},webFetch:async(url)=>{
    if(url.endsWith('/fetch'))return Response.json({title:place.name+'学生票',content:'# '+place.name+'学生票\n\n限全日制学生；价格请选日期'});
    searches++;return Response.json({results:[
      {title:place.name,url:'https://piao.qunar.com/touch/detail_9616.html',content:'# '+place.name+'\n\n### 门票\n\n成人票：20元/人\n\n优待政策：儿童票（身高1.2米以下）'},
      {title:place.name+'学生票',url:'https://piao.qunar.com/touch/productdetail.htm?productId=2',content:'# '+place.name+'学生票\n\n限全日制学生；价格请选日期'},
    ]});
  }});
  assert.equal(supplements,1);assert.equal(searches,2);
  const catalog=buildTicketCatalog({place,question:'票价信息',visit_date:date,articles});
  assert.deepEqual(catalog.entries.map(e=>e.amount),[20,10]);
});
