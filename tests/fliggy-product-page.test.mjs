import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fliggyItemId,fliggyProductDocument,readFliggyProductPage} from '../lib/fliggy-product-page.mjs';
import {researchAttractionWeb,attractionBlocks} from '../lib/attraction-web-research.mjs';
import {supplierPageLeads} from '../lib/supplier-page-leads.mjs';
import {liveEvidenceStatus} from '../lib/live-travel-evidence.mjs';
import {buildTicketCatalog} from '../lib/ticket-presentation.mjs';
import {ticketIdentity} from '../lib/attraction-ticket-scope.mjs';
// Sanitized public, anonymous page sample. Captured values test extraction,
// never declare current fares or future stock.
const fixture=JSON.parse(await readFile(new URL('./fixtures/linked-travel/fliggy-product-calendar.json',import.meta.url),'utf8'));
const url='https://traveldetail.fliggy.com/item.htm?id=544180981211',place={name:'长隆野生动物世界',city:'广州'};
const document=(date,body=fixture)=>fliggyProductDocument(body,{url,place,date});
test('public SKU calendar binds each audience to the requested date and currency units',()=>{
  const weekday=document('2026-12-03'),weekend=document('2026-12-05');
  assert.equal(weekday.fliggy_evidence.find(b=>b.product_name.endsWith('成人票')).ticket_facts[0].amount,300);
  assert.equal(weekend.fliggy_evidence.find(b=>b.product_name.endsWith('成人票')).ticket_facts[0].amount,350);
  assert.equal(weekend.fliggy_evidence.length,5);
  const catalog=buildTicketCatalog({place,question:'票价',visit_date:'2026-12-05',articles:[{id:'calendar',url,provider:'飞猪',entity_name:place.name,entity_bound:true,publisher_type:'travel_platform',evidence_blocks:weekend.fliggy_evidence}]});
  assert.ok(catalog.entries.some(e=>e.amount===350&&e.selected_date==='2026-12-05'&&e.availability==='available'));
  assert.ok(catalog.entries.every(e=>e.currency==='CNY'&&e.price_kind==='date_display'));
  assert.equal(document('2026-12-02'),null);assert.equal(document('2027-02-01'),null);
});
test('different item, venue, nonpublic URL, unknown SKU dimensions and invalid date never bind',()=>{
  assert.equal(fliggyItemId('https://traveldetail.fliggy.com.evil.test/item.htm?id=1'),null);
  assert.equal(fliggyItemId('http://127.0.0.1/item.htm?id=1'),null);
  const other=structuredClone(fixture);other.data.item.itemId=123;
  assert.equal(document('2026-12-05',other),null);
  assert.equal(fliggyProductDocument(fixture,{url,place:{name:'长隆海洋王国',city:'珠海'},date:'2026-12-05'}),null);
  const unknown=structuredClone(fixture);unknown.data.sku.data.props=[];
  assert.equal(document('2026-12-05',unknown),null);
});
test('a scenic designation can differ from a product heading without losing the named venue or accepting a child',()=>{
  const target={name:'乐山大佛风景名胜区',city:'乐山'};
  assert.ok(ticketIdentity({title:'[乐山大佛-大门票]当天可订',content:''},target).matched);
  assert.ok(!ticketIdentity({title:'[乐山大佛游船-船票]',content:''},target).matched);
  assert.ok(!ticketIdentity({title:'[另一座大佛-大门票]',content:'乐山交通攻略'},target).matched);
});
test('refund FAQ amounts cannot become admission prices after an actual ticket section',()=>{
  const blocks=attractionBlocks({url:'https://www.fliggy.com/ticket/fixture',title:place.name,content:'# '+place.name+'\n\n### 门票\n\n#### 成人票\n\n¥300起\n\n## 常见问题解答\n\nQ 未使用的门票怎么退款？\n\n票务手续费80元。'},place,['ticket'],'2026-12-05');
  assert.ok(blocks.some(b=>b.ticket_facts?.some(f=>f.amount===300)));assert.ok(!blocks.some(b=>b.ticket_facts?.some(f=>f.amount===80)));
});
test('a verified parent park can sell a multi-hall admission product; a compensation amount is never a ticket',()=>{
  const data=structuredClone(fixture),entity={name:'海港海洋公园',city:'海港'};
  data.data.title.data.itemTitle='[海港海洋公园-极地馆+欢乐剧场+深海奇幻]海洋公园门票';
  const doc=fliggyProductDocument(data,{url,place:entity,date:'2026-12-05'});assert.ok(doc);
  const blocks=attractionBlocks(doc,entity,['ticket'],'2026-12-05',{question:'门票多少钱'});
  assert.equal(blocks.length,5);assert.ok(blocks.every(b=>b.product_name.includes('极地馆+欢乐剧场+深海奇幻')));
  data.data.title.data.itemTitle='[海港海洋公园-门票+酒店住宿]套餐';
  assert.equal(fliggyProductDocument(data,{url,place:entity,date:'2026-12-05'}),null);
  const terms=attractionBlocks({url,title:entity.name+'门票',content:'# '+entity.name+'\n\n### 门票\n\n#### 成人票\n\n¥300起\n\n### 出票保障\n\n门票出票失败最高赔付500元。\n\n### 用户点评\n\n已购 成人票\n\n买票被骗1200元。'},entity,['ticket'],'2026-12-05');
  assert.ok(!terms.some(b=>b.ticket_facts?.some(f=>f.amount===500||f.amount===1200)));
});
test('coupon qualification, sold-out status and out-of-range dates stay distinct',()=>{
  const data=structuredClone(fixture),sku=data.data.sku.data;
  sku.skuMap={'10682468:60484007':[{dateRanges:['2026-12-05'],finalPrice:35000,firstLinePrice:{priceMoney:34000},hasQuantity:false,quantity:0}]};
  const row=document('2026-12-05',data).fliggy_evidence[0];
  assert.equal(row.ticket_facts[0].amount,350);assert.equal(row.sale_status,'sold_out');assert.match(row.conditions,/资格/);
});
function network(log){return async(target,options)=>{
  log.push({target,options});assert.equal(new URL(target).hostname,'h5api.m.fliggy.com');
  assert.equal(options.redirect,'manual');
  if(log.length===1)return Response.json({ret:['FAIL_SYS_TOKEN_EMPTY::令牌为空']},{headers:{'Set-Cookie':'_m_h5_tk=anonymous_999999; Path=/; HttpOnly'}});
  assert.equal(options.headers.Cookie,'_m_h5_tk=anonymous_999999');return Response.json(fixture);
};}
test('only the anonymous origin session is retried once; verification and login failures stop',async()=>{
  const log=[],events=[];const result=await readFliggyProductPage(url,place,'2026-12-05',{webFetch:network(log),onEvent:e=>events.push(e)});
  assert.equal(log.length,2);assert.equal(result.fliggy_evidence.length,5);assert.doesNotMatch(JSON.stringify(events)+JSON.stringify(result),/anonymous_999999|sign=/);
  let calls=0;await assert.rejects(()=>readFliggyProductPage(url,place,'2026-12-05',{webFetch:async()=>{calls++;return Response.json({ret:['FAIL_SYS_USER_VALIDATE::需要验证']});}}),/USER_VALIDATE/);assert.equal(calls,1);
});
test('a supplied product lead beats the POI shell and requires no web discovery',async()=>{
  const poi='https://market.m.taobao.com/app/trip/h5-poi-pc/pages/home/index.html?poiId=12345';
  const leads=supplierPageLeads([{ok:true,content:{text:'['+place.name+']('+poi+')\n[广州长隆野生动物世界门票]('+url+')\n[园内商店](https://router.feizhu.com/ws/shop)'}}],place);
  assert.equal(leads[0].url,url);assert.ok(!leads.some(l=>l.title==='园内商店'));
  const calls=[],articles=await researchAttractionWeb(place,'12月5日成人票价',{}, {liveLookup:true,visit_date:'2026-12-05',researchTopics:['ticket'],sourceLeads:leads,webFetch:network(calls)});
  assert.equal(calls.length,2);assert.equal(articles[0].retrieval_kind,'public_product_calendar');
  assert.ok(articles[0].evidence_blocks.some(b=>b.selected_date==='2026-12-05'&&b.ticket_facts[0].amount===350));
});
test('empty known product calendars do not exhaust Fetch slots before a usable result in the same platform batch',async()=>{
  const ids=['10001','10002','10003','10004','544180981211'],events=[];let searches=0,fetches=0;
  const articles=await researchAttractionWeb(place,'12月5日票价',{DEEPSEEK_API_KEY:'offline-replay'}, {liveLookup:true,visit_date:'2026-12-05',researchTopics:['ticket'],onWebResearchEvent:e=>events.push(e),webFetch:async(target,options)=>{
    if(target.endsWith('/search')){searches++;return Response.json({results:ids.map(id=>({url:'https://traveldetail.fliggy.com/item.htm?id='+id,title:'长隆野生动物世界门票',content:''}))});}
    if(target.endsWith('/fetch')){fetches++;throw Error('Unnecessary repeated HTML fetch');}
    const u=new URL(target),data=JSON.parse(u.searchParams.get('data'));
    if(u.searchParams.get('api').endsWith('vacation.sku.get'))return Response.json({ret:['SUCCESS::ok'],data:{skuBase:{}}});
    const body=structuredClone(fixture);body.data.item.itemId=data.itemId;
    if(data.itemId!=='544180981211'){body.data.sku.data.skuMap={};body.data.sku.data.props=[];}
    return Response.json(body);
  }});
  assert.equal(searches,1);assert.equal(fetches,0);assert.ok(articles.some(a=>a.evidence_blocks.some(b=>b.selected_date==='2026-12-05'&&b.ticket_facts[0].amount===350)));
  assert.equal(events.filter(e=>e.status==='no_sku_dimensions').length,4);
});
test('main agent observations retain facts without repeating the full document per price',()=>{
  const text='source document '.repeat(30000),article={id:'a',entity_name:place.name,entity_bound:true,publisher_type:'travel_platform',evidence_blocks:[{product_name:'成人票',text,topics:['ticket'],ticket_facts:Array.from({length:10},(_,i)=>({amount:i+20,currency:'CNY',quote:text}))}]};
  const status=liveEvidenceStatus({required_topics:['ticket'],visit_date:'2026-12-05'},[article]);
  assert.equal(status.price_observations[0].prices.length,10);assert.ok(JSON.stringify(status).length<4000);assert.equal(article.evidence_blocks[0].text,text);
});
test('a component failure falls back to basic dimensions, batched SKU prices and same-item metadata',async()=>{
  const props=fixture.data.sku.data.props,source=fixture.data.sku.data.skuMap;
  const core={props:props.map(p=>({pid:p.skuPropId,values:p.skuPropList.map(v=>({vid:v.pvId.split(':')[1],name:v.value}))})),skuPropMap:{},sku2info:{}};
  for(const [i,[key,rows]] of Object.entries(source).entries()){
    const skuId=String(1000+i);core.skuPropMap[key]={dateRange:rows.map(r=>({...r,skuId}))};core.sku2info[skuId]={skuDateInfo:Object.fromEntries(rows.map((r,j)=>[skuId+'_'+j,r]))};
  }
  const calls=[];
  const read=await readFliggyProductPage(url,place,'2026-12-05',{webFetch:async(target)=>{
    const u=new URL(target),api=u.searchParams.get('api'),data=JSON.parse(u.searchParams.get('data'));calls.push({api,data});
    if(api.endsWith('firstscreen.get'))return Response.json({ret:['UNKNOWN_FAIL_CODE::generate page error code = detail']});
    if(api.endsWith('preloading'))return Response.json({ret:['SUCCESS::ok'],data:{'544180981211':{title:fixture.data.title.data.itemTitle}}});
    return Response.json({ret:['SUCCESS::ok'],data:{skuBase:{core:data.skuBizType==='BASIC'?{props:core.props,skuPropMap:core.skuPropMap}:{sku2info:core.sku2info}}}});
  }});
  assert.equal(read.fliggy_evidence.length,5);assert.equal(calls.length,4);
  assert.equal(calls.find(c=>c.data.skuBizType==='SKU').data.skuBizId.split(',').length,5);
  assert.equal(read.fliggy_evidence.find(r=>r.product_name.endsWith('成人票')).ticket_facts[0].amount,350);
});
