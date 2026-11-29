import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTicketCatalog,renderTicketCatalog,ticketQuestionOnly} from '../lib/ticket-presentation.mjs';

const park={name:'海湾度假区',city:'南城'},date='2026-12-03';
const row=(text,fields={})=>({format:'paragraph',text,...fields});
function article(id,entity,blocks,fields={}) {
  return {id,entity_name:entity,entity_bound:true,publisher_type:'travel_platform',
    provider:'票务运营方',url:'https://tickets.example.org/'+id,evidence_blocks:blocks,...fields};
}
function catalog(articles,question='票价信息'){
  return buildTicketCatalog({place:park,visit_date:date,question,articles});
}
test('verified child entities keep their own equal amounts, channels and dates',()=>{
  const parent={parent_entity_name:park.name};
  const official=article('public','海湾东园',[row('成人票：120元/张')],{...parent,publisher_type:'official'});
  const west=article('calendar','海湾西园',[row('成人票：120元/张',{selected_date:date,sale_status:'sold_out'}),row('成人票：140元/张',{selected_date:'2026-12-04'})],parent);
  const foreign=article('foreign','海湾港',['成人票：5元'].map(t=>row(t)));
  const hk=article('hk','海湾西园',[row('家庭票：HK$ 188/套 起',{conditions:'仅限符合页面证件条件的游客'})],parent);
  const info=catalog([official,west,hk,foreign]);
  assert.deepEqual(info.entries.map(v=>[v.entity_name,v.amount,v.currency,v.unit]),[['海湾东园',120,'CNY','张'],['海湾西园',120,'CNY','张'],['海湾西园',188,'HKD','套']]);
  const text=renderTicketCatalog(info);
  assert.match(text,/2026-12-03 选日商品展示价；旅游平台页面展示；该商品显示售罄/);
  assert.match(text,/188港元\/套/);
  assert.ok(info.audit.some(x=>x.reason==='date_mismatch'));
  assert.ok(info.audit.some(x=>x.reason==='different_entity'));
  const fromDirectory=catalog([article('root',park.name,[row('成人票：100元',{product_entity:'海湾东园',product_name:'海湾东园 · 单日门票'})])]);
  assert.equal(fromDirectory.entries[0].entity_name,'海湾东园');
  assert.equal((renderTicketCatalog(fromDirectory).match(/海湾东园/g)||[]).length,1);
});
test('product qualifiers, free text and source provenance travel with rows',()=>{
  const a=article('items',park.name,[
    row('成人票\n¥88起',{product_name:'一日票',conditions:'提前3天购买'}),
    row('成人票\n¥88起',{product_name:'二日票',conditions:'连续两日'}),
    row('成人票\n¥99起',{product_name:'夜游活动门票'}),
    row('儿童免票：儿童免费'),
  ]);
  const bad=article('bad',park.name,[row('成人票：168元')],{publisher_type:'web_publisher',url:'https://news.example.org/story'});
  const travel=article('ugc',park.name,[row('成人票：777元')],{url:'https://you.ctrip.com/travels/sample'});
  const info=catalog([a,bad,travel]);
  assert.deepEqual(info.entries.map(e=>e.amount),[88,88,0]);
  assert.match(renderTicketCatalog(info),/一日票 · 成人票：88元起.*提前3天/);
  assert.deepEqual(catalog([a],'两日成人票多少钱').entries.map(e=>e.product_name),['二日票']);
  assert.deepEqual(catalog([a],'夜游成人票多少钱').entries.map(e=>e.amount),[99]);
  assert.equal(info.audit.filter(e=>e.reason==='source_not_eligible').length,2);
});
test('visit dates in a ticket-only question preserve routing; missing selection removes sale certainty',()=>{
  assert.equal(ticketQuestionOnly('请查 12 月 3 日海湾度假区成人标准票多少钱？',park),true);
  assert.equal(ticketQuestionOnly('12月3日两人票价加酒店再排一下',park),false);
  const base=article('calendar',park.name,[row('成人票：40元',{selected_date:date,sale_status:'available'})]);
  assert.match(renderTicketCatalog(catalog([base],'12月3日成人票多少钱')),/该商品显示可售/);
  delete base.evidence_blocks[0].selected_date;
  assert.doesNotMatch(renderTicketCatalog(catalog([base])),/该商品显示可售/);
});
