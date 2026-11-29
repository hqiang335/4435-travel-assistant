import test from 'node:test';
import assert from 'node:assert/strict';
import {publicAdultOffer} from '../services/ticket-calendar/public-offer.mjs';
import {buildResearchEvidence} from '../lib/research-evidence.mjs';
import {researchAttractionWeb} from '../lib/attraction-web-research.mjs';
const date='2026-12-03';
const task={activity:'12',sku:'13',date,entity:'示例园',packageLabel:'常规门票',currency:'CNY'};
function calendar(){
  return {success:true,result:{package_id:7,selling_price:'¥ 81',units:[{package_id:7,publish_status:1,sku_id:13,activity_id:12,price_name:'成人',selling_price:'81'}],
    schedules:[{date,is_presale:false,selling_price:'81',time_slots:[{package_id:7,stock:2,selling_price:'81'}]}]}};
}
test('selected calendar price and status require matching adult SKU, day, slot and currency',()=>{
  const data=calendar();assert.equal(publicAdultOffer(data,task)[0].sale_status,'available');
  for(const override of [{sku:'2'},{activity:'3'},{date:'2026-12-04'},{currency:'HKD'}])assert.deepEqual(publicAdultOffer(data,{...task,...override}),[]);
  data.result.schedules[0].time_slots[0].stock=0;assert.equal(publicAdultOffer(data,task)[0].sale_status,'sold_out');
  data.result.schedules[0].time_slots[0].selling_price='90';assert.deepEqual(publicAdultOffer(data,task),[]);
});
test('independent park and policy intents survive planning without mixing their sources',async()=>{
  const place={name:'示例度假区',city:'示例市'},queried=[];
  const needs=['甲公园','乙公园'].map(entity=>({topic:'ticket',entity,terms:'成人一日票'}));
  await researchAttractionWeb(place,'甲公园和乙公园分别多少钱',{DEEPSEEK_API_KEY:'fixture'},{researchTopics:['ticket'],researchNeeds:needs,visit_date:date,webFetch:async(_url,opts)=>{
    queried.push(JSON.parse(opts.body).query);return Response.json({results:[]});
  }});
  for(const n of needs)assert(queried.some(q=>q.includes(n.entity)&&q.includes(date)));
  const article={id:'park-a',url:'https://example.org/tickets',entity_name:'甲公园',parent_entity_name:place.name,entity_bound:true,passage:'甲公园门票',evidence_blocks:[{text:'成人票81元',topics:['ticket'],selected_date:date,sale_status:'available',ticket_facts:[{amount:81,price_kind:'date_display'}]}]};
  const result=buildResearchEvidence({question:'甲公园和乙公园分别多少钱',place,visit_date:date,articles:[article],required_topics:['ticket']});
  const fact=result.claims.find(c=>c.source_ids.includes('park-a'));assert.equal(fact.entity.name,'甲公园');assert.equal(fact.ticket_facts[0].availability,'available');
});

import {gzipSync,brotliCompressSync} from 'node:zlib';
import {decodedResponse} from '../services/ticket-calendar/reader.mjs';
test('public browser receives usable JavaScript when the CDN ignores Accept-Encoding identity',async()=>{
  const script=Buffer.from('window.ticketCalendarReady=true;');
  for(const [encoding,compress] of [['gzip',gzipSync],['br',brotliCompressSync]]){
    const res=await decodedResponse({status:200,headers:{'content-encoding':encoding,'content-type':'text/javascript'},body:compress(script)});
    assert.deepEqual(res.body,script);assert.equal(res.headers['content-encoding'],undefined);
    assert.equal(res.headers['content-type'],'text/javascript');
  }
  await assert.rejects(decodedResponse({headers:{'content-encoding':'gzip'},body:gzipSync(Buffer.alloc(4*1024*1024+1))}));
});
