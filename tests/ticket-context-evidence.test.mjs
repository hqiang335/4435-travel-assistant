import test from 'node:test';
import assert from 'node:assert/strict';
import {buildResearchEvidence,prepareWriterContext} from '../lib/research-evidence.mjs';
import {validateTicketContextRows} from '../lib/ticket-context-model.mjs';

test('mixed itinerary questions carry the same qualifying facts to the writer as ticket-only answers',()=>{
  const place={name:'临水公园',city:'南方市'},visit_date='2026-11-18',question='公园门票多少钱，当天能订吗，路线怎么走？';
  const article={id:'news',title:'临水公园票价',url:'https://news.example/local',content:'临水公园公布票价。门票：70元/人次（依据《市发改委核定景区门票价格的通知》价费〔2026〕8号）。'};
  const decision={doc_id:article.id,disposition:'reference',rows:[{quote:'门票：70元/人次',product:'门票',audience:'',condition:'',unit:'人次',amount:70,currency:'CNY',kind:'reference'}]};
  const reported=validateTicketContextRows(article,decision,{place,question,visit_date,source_type:'web_publisher'}).blocks[0];
  const seasonal=conditions=>({text:'门票：20元/张',context_quote:conditions+'\n门票：20元/张',context_price_kind:'source_reference',product_name:'门票',conditions,topics:['ticket'],ticket_facts:[{amount:20,currency:'CNY'}],extraction:'recurring_tariff',date_check:{status:'applicable',ranges:[]}});
  function bound(a,blocks){return {...a,passage:a.content,entity_bound:true,entity_name:place.name,evidence_blocks:blocks};}
  const season1=seasonal('淡季：11月1日–3月31日'),season2=seasonal('平季：11月1日–11月30日');
  const context={place,visit_date,question,articles:[bound(article,[reported]),bound({...article,id:'tariff',content:'临水公园\n'+season1.context_quote+'\n'+season2.context_quote},[{date_check:{status:'outside'}},season1,season2])]};
  const evidence=buildResearchEvidence(context),writer=prepareWriterContext(context,evidence);
  const facts=writer.evidence_groups.flatMap(g=>g.statements).flatMap(s=>s.ticket_facts||[]);
  const news=facts.find(f=>f.amount===70);
  assert.equal(news.price_kind,'reported_reference');assert.match(news.attribution,/价费〔2026〕8号/);
  assert.equal(news.availability,'not_checked');assert.equal(news.unit,'人次');assert.equal(news.product,'门票');
  const seasons=facts.filter(f=>f.amount===20);
  assert.equal(seasons.length,2);
  assert.deepEqual(seasons.map(f=>f.conditions),[season1.conditions,season2.conditions]);
  assert.equal(seasons[0].price_kind,'source_reference');assert.equal(seasons[0].source_quote,season1.context_quote);
  assert.deepEqual(evidence.claims.filter(c=>c.raw_record_id==='record-tariff').map(c=>c.raw_ref.block),[1,2]);
});
