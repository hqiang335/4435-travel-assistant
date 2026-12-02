import assert from 'node:assert/strict';
import test from 'node:test';
import {qunarGroupDocument,isQunarTicketPage} from '../lib/qunar-ticket-page.mjs';
import {hotelStayPeriod} from '../lib/ticket-query-date.mjs';
import {matchesKind} from '../lib/place-discovery.mjs';
import {attractionBlocks} from '../lib/attraction-web-research.mjs';
import {buildTicketCatalog,renderTicketCatalog} from '../lib/ticket-presentation.mjs';
import {buildResearchEvidence} from '../lib/research-evidence.mjs';

test('a mixed marketplace minimum stays with the SKU that actually lists that amount',()=>{
 const sku=(name,price)=>'<div class="mp-ticket-item"><h6 class="mp-ticket-title">'+name+'</h6><span class="mp-ticket-sale">¥'+price+'</span></div>';
 const html='<title>滨湖公园门票-去哪儿网</title><div class="mp-ticket-shelf"><div class="mp-ticket-list"><h5 class="mp-ticket-type-name">成人票</h5><span class="mp-ticket-type-price">¥23.8起</span>'+sku('滨湖公园门票+讲解','23.8')+sku('滨湖公园单人门票',30)+'</div></div>';
 const doc=qunarGroupDocument(html);
 assert.match(doc.content,/公园门票\+讲解/);assert.match(doc.content,/单人门票/);assert.match(doc.content,/¥30起/);
 assert.equal(isQunarTicketPage('https://example.org/touch/detail_5.html'),false);
 const url='https://touch.piao.qunar.com/touch/detail_5000.html';
 assert.equal(attractionBlocks({...doc,url},{name:'滨湖公园',city:'杭州'},['ticket'],'2026-12-01',{question:'普通门票'}).filter(b=>b.ticket_facts?.length).map(b=>b.ticket_facts[0].amount).join(','),'30');
});

test('published tariff clauses outrank prose duplicates and carry the authorized channel',()=>{
 const place={name:'滨湖公园',city:'杭州'},date='2026-12-01',question='12月1日票价';
 const doc={url:'https://parks.example.gov.cn/park',title:'滨湖公园门票怎么购买？',content:'# 滨湖公园门票怎么购买？\n\n滨湖公园门票价格为成人全票30元；儿童、学生、老人优惠票15元。'};
 const evidence_blocks=attractionBlocks(doc,place,['ticket'],date,{question});
 const article={id:'policy',label:doc.title,url:doc.url,publisher_type:'web_publisher',entity_bound:true,entity_name:place.name,evidence_blocks,booking_channel:{id:'booking',provider:'同程旅行'}};
 const input={place,question,visit_date:date,date_source:'user',articles:[article]};
 const prose=renderTicketCatalog(buildTicketCatalog(input),input);
 assert.equal(prose.match(/15元/g)?.length,1);assert.equal(prose.match(/30元/g)?.length,1);
 assert.match(prose,/选日售价尚未确认/);assert.match(prose,/同程旅行.+\[booking\]/);
});

test('hotel POIs and explicit stays have separate price and geography constraints',()=>{
 assert.equal(matchesKind({typecode:'100101',name:'山居酒店'},'hotel'),true);
 assert.equal(matchesKind({typecode:'050100',name:'酒店中餐厅'},'hotel'),false);
 const date='2026-11-28';
 assert.deepEqual(hotelStayPeriod('12月1日住两晚',[],date),{check_in_date:'2026-12-01',check_out_date:'2026-12-03'});
 assert.equal(hotelStayPeriod('附近酒店',[],date),null);
 assert.equal(hotelStayPeriod('12月1日去玩',[],date),null);
 const stay={check_in_date:'2026-12-01',check_out_date:'2026-12-02'};
 const result={ok:true,provider:'flyai',tool:'hotel',stay,items:[{name:'河岸酒店',result_kind:'hotel',price:'¥298',city:'杭州'}]};
 const ctx={intent:'discover',scope:'nearby',city:'杭州',kinds:['hotel'],required_topics:['recommendations'],stay,supplier_results:[result],budget:300};
 assert.match(buildResearchEvidence(ctx).materials.find(m=>m.field==='hotel_offer').value,/298/);
 assert.ok(!buildResearchEvidence({...ctx,stay:{...stay,check_out_date:'2026-12-03'}}).materials.some(m=>m.field==='hotel_offer'));
 assert.ok(!buildResearchEvidence({...ctx,budget:250}).materials.some(m=>m.field==='hotel_offer'));
});

test('inconsistent calendar arithmetic cannot invent a later ticket release',async()=>{
 const {enforceOfficialAnswerBounds}=await import('../lib/official-answer-check.mjs');
 const input={visit_date:'2026-12-01',question:'12月1日还能预订吗？'};
 const raw='门票于参观前7日20:00开售，11月28日20:00起可预约12月1日门票。[policy]';
 const result=enforceOfficialAnswerBounds(raw,input,{materials:[]});
 assert.doesNotMatch(result.answer,/11月28日/);assert.match(result.answer,/参观前7日/);
 assert.match(enforceOfficialAnswerBounds(raw.replace('11月28日','11月24日'),input,{materials:[]}).answer,/11月24日/);
});

test('an outside address cannot supply inside scope and a seasonal route prompts a dated search',async()=>{
 const {belonging}=await import('../lib/place-discovery.mjs');
 const {researchGap}=await import('../lib/assistant-research.mjs');
 const anchor={city:'杭州',name:'山野公园',provider_id:'park'};
 assert.equal(belonging({address:'山野公园旁边'},anchor).kind,'nearby');
 const context={required_topics:['itinerary'],visit_date:'2026-12-03',evidence:{gaps:[],materials:[{value:'可坐索道下山'}]}};
 assert.match(researchGap(context).topic,/2026-12-03 索道/);
 assert.equal(researchGap({...context,evidence:{gaps:[],materials:[{value:'沿湖岸原路返回'}]}}),null);
});

test('a local visit guide can be requested before a place is added to the trip',async()=>{
 const {isVisitGuideRequest}=await import('../lib/travel-assistant.mjs');
 assert.ok(isVisitGuideRequest('爷爷体力一般，半天怎样走比较省力？'));
 assert.equal(isVisitGuideRequest('帮我重排行程，想少走路'),false);
});

test('a service interruption stays tied to the venue, service and official publisher',async()=>{
 const {serviceNotice}=await import('../lib/place-research.mjs');
 const row={url:'https://parks.example.gov.cn/notice',title:'青湖公园季节运营公告',content:'2026年青湖公园的游船自11月2日起冬季停航。'};
 assert.match(serviceNotice(row,{name:'青湖公园'},['游船'],null).passage,/11月2日/);
 assert.equal(serviceNotice({...row,url:'https://travel.example.com/n'},{name:'青湖公园'},['游船'],null),null);
 assert.equal(serviceNotice(row,{name:'绿岛公园'},['游船'],null),null);
});

test('hotel checkout can inherit the month and handles crossing New Year',()=>{
 const now='2026-11-28';
 assert.deepEqual(hotelStayPeriod('12月3日入住、4日退房',[],now),{check_in_date:'2026-12-03',check_out_date:'2026-12-04'});
 assert.deepEqual(hotelStayPeriod('12月31日入住，2日离店',[],now),{check_in_date:'2026-12-31',check_out_date:'2027-01-02'});
 assert.equal(hotelStayPeriod('12月3日看展，4号门入场',[],now),null);
});

test('a seasonal web notice is available to the route writer and conflicting nearby addresses remain outside',async()=>{
 const {prepareWriterContext}=await import('../lib/research-evidence.mjs');
 const {belonging}=await import('../lib/place-discovery.mjs');
 const place={name:'青湖公园',city:'杭州市',provider_id:'PARK'};
 const input={place,intent:'place',question:'半天怎么走？',required_topics:['itinerary'],articles:[{id:'opening',url:'https://park.example/notice',passage:'青湖公园游船自2026年11月2日起冬季停航。'}]};
 assert.match(JSON.stringify(prepareWriterContext(input).evidence_groups),/冬季停航/);
 assert.equal(belonging({name:'咖啡（青湖公园店）',address:'青湖公园旁边',parent_id:'PARK',provider_id:'SHOP'},place).kind,'nearby');
});

test('daypart savings use numeric evidence and a family asking which tickets to pick stays read-only',async()=>{
 const {renderSessionComparison}=await import('../lib/ticket-presentation.mjs');
 const {isTicketChoiceRequest}=await import('../lib/travel-assistant.mjs');
 const m=(value,amount)=>({value,entity:{name:'滨海公园'},source_ids:['rates'],complete_block:true,source_kind:'official_document',ticket_facts:[{amount,currency:'CNY',price_kind:'published'}]});
 const input={question:'下午场和全天差多少？',visit_date:'2026-12-03'};
 const result=renderSessionComparison(input,{materials:[m('单人全价票：235元',235),m('下午场单人票：150元；平日使用；16:00后入园',150)]});
 assert.match(result,/省85元/);
 assert.ok(isTicketChoiceRequest('两位成人带一个小学生，先看哪些票？'));
 assert.equal(isTicketChoiceRequest('把选哪种票加入行程'),false);
});
