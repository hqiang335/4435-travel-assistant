import test from 'node:test';
import assert from 'node:assert/strict';
import {attractionBlocks,researchAttractionWeb} from '../lib/attraction-web-research.mjs';
import {recurringTariffRows,wrongTicketProductPage,matchingListingContact} from '../lib/ticket-page-context.mjs';
import {buildTicketCatalog,renderTicketCatalog} from '../lib/ticket-presentation.mjs';

const place={name:'云泽公园',city:'海城'},day='2027-01-12';
const doc={url:'https://venue.example.org/visitors',title:'云泽公园 · 参观与导览',content:
  '云泽公园\n门票价格\n旺季：4月1日-10月31日\n门票：48元/张\n联票：90元/张\n淡季：11月1日-3月31日\n门票：26元/张\n联票：55元/张\n游船\n门票：180元/人'};
test('a navigation page keeps the matching recurring fare with its scope through catalog and display',()=>{
  const blocks=attractionBlocks(doc,place,['ticket'],day,{question:'票价信息'});
  const article={id:'passage',url:doc.url,label:doc.title,entity_bound:true,entity_name:place.name,publisher_type:'web_publisher',evidence_blocks:blocks};
  const input={place,visit_date:day,question:'票价信息',articles:[article]};
  const catalog=buildTicketCatalog(input);
  assert.equal(catalog.entries.length,1);
  const row=catalog.entries[0];
  assert.equal(row.amount,26);assert.match(row.conditions,/淡季.*11月1日/);
  assert.equal(row.price_kind,'source_reference');assert.equal(row.selected_date,null);assert.equal(row.availability,'not_checked');
  assert.match(renderTicketCatalog(catalog,input),/该网页列示的参考价/);
  assert.equal(recurringTariffRows(doc,place,'票价信息','2027-04-01')[0].ticket_facts[0].amount,48);
});
test('a paid package is still rejected; independent venue facts are needed',()=>{
  assert.equal(wrongTicketProductPage({...doc,url:'https://booking.example.org/daytrip/42',title:'园内讲解一日游'},place,'票价信息'),true);
  const identity={...place,name:'云泽馆(东馆)',phone:'021-61112222',address:'远山路78号'};
  const listing={url:'https://example.trip.com/a',content:'云泽馆\n78 Hill Street\nTelephone +86-21-61112222'};
  assert.equal(matchingListingContact(listing,identity,'travel_platform'),true);
  assert.equal(matchingListingContact({...listing,content:listing.content.replace('78','178')},identity,'travel_platform'),false);
});
test('normal web research uses one context turn and does not grant a news source official status',async()=>{
  const cited={title:'云泽公园门票价格调整',url:'https://daily.example.org/news/42',content:'云泽公园。按市发改委《关于门票价格的通知》海发改价〔2025〕12号，园区门票70元/人次。'};
  let turns=0;
  const results=await researchAttractionWeb(place,'票价信息',{DEEPSEEK_API_KEY:'fixture'},{
    visit_date:'2026-11-18',webFetch:async(url,options)=>{
      const q=JSON.parse(options.body);
      return Response.json(url.endsWith('/search')?{results:q.query.includes('site:')?[]:[cited]}:{content:cited.content});
    },
    ticketContextJudge:async({documents})=>{
      turns++;
      return {status:'ok',decisions:documents.map(d=>({doc_id:d.id,disposition:'reference',reason:'有文号',rows:[
        {quote:'园区门票70元/人次',product:'园区门票',audience:'',amount:70,currency:'CNY',unit:'人次',condition:'',kind:'reference'}]}))};
    }});
  const catalog=buildTicketCatalog({place,visit_date:'2026-11-18',question:'票价信息',articles:results});
  assert.equal(turns,1);assert.equal(catalog.entries.length,1);assert.equal(catalog.entries[0].price_kind,'reported_reference');
  assert.equal(catalog.entries[0].selected_date,null);assert.equal(results.at(-1).publisher_verified,false);
});
test('split ticket cells preserve row ownership and a separately requested combined ticket',()=>{
  const listing={...doc,content:'云泽公园\n票务服务\n淡季：11月1日-3月31日\n门票\n26元/张\n联票\n55元/张\n游船信息\n门票\n180元/人'};
  const read=(question,date=day)=>attractionBlocks(listing,place,['ticket'],date,{question});
  assert.deepEqual(read('门票信息').map(b=>b.ticket_facts[0].amount),[26]);
  const catalog=buildTicketCatalog({question:'联票多少钱',place,visit_date:day,articles:[{id:'1',entity_bound:true,publisher_type:'web_publisher',entity_name:place.name,url:listing.url,label:listing.title,evidence_blocks:read('联票多少钱')}]});
  assert.deepEqual(catalog.entries.map(r=>r.amount),[55]);
  assert.deepEqual(read('门票信息','2027-05-01'),[]);
  for(const warning of ['邻近景点：云山园','旧价表（2020年停用）','本票仅限儿童']){
    const restricted={...listing,content:listing.content.replace('票务服务','票务服务\n'+warning)};
    assert.equal(recurringTariffRows(restricted,place,'门票信息',day).length,0);
  }
});
