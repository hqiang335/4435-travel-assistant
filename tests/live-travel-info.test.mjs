import test from 'node:test';
import assert from 'node:assert/strict';
import {runConversation,initialConversation,conversationTools} from '../lib/conversation-tools.mjs';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {researchAttractionWeb,attractionBlocks} from '../lib/attraction-web-research.mjs';
import {bookingEntries,liveEvidenceStatus,withBookingEntries} from '../lib/live-travel-evidence.mjs';
import {evidenceFreshness} from '../lib/assistant-evidence-cache.mjs';
import {conversationTrip} from './fixtures/conversation-trip.mjs';
import {skills} from '../lib/agent-skills.mjs';

const date='2026-12-03',entity='海湾野生动物世界';
const message=(name,args)=>({role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]});
const booking={label:entity+' · 飞猪',url:'https://traveldetail.fliggy.com/item.htm?id=12345',entity_name:entity,read_status:'interactive_or_blocked'};
const input=()=>({trip:conversationTrip(),day:1,scope:{type:'day',day:1},question:'帮我查海湾野生动物世界明天票价，以及这个园怎么玩',memory:{revision:0,items:[],history:[],summary:[]},conversation_protocol:1});

test('live tool exposes a small model contract and keeps explicit identity, city, date and partial objective',async()=>{
  const data=input(),before=structuredClone(data.trip),state=initialConversation(data);
  assert.ok(conversationTools.some(t=>t.function.name==='get_live_travel_info'));
  const result=await runConversation({input:data,state,context:{dialogue_policy:'jchen',trip:data.trip,memory:data.memory},
    first:{message:message('get_live_travel_info',{name:entity,city:'广州',date,topics:['ticket','opening']})},
    workflow:async(plan,args)=>{
      assert.equal(plan.anchor,entity);assert.equal(plan.city,'广州');assert.deepEqual(plan.topics,['ticket','opening']);
      assert.deepEqual(args.liveLookup,{date,topics:['ticket','opening']});assert.equal(args.question,data.question);
      return {ok:true,answer:'页面展示成人票起价，未核实明天。',blocks:[],sources:[],booking_entries:[booking],
        live_status:{status:'partial',missing:['selected_date_price'],next_action:'缺失日期价格，考虑补查具体票种。'}};
    },run:{trace:[],signal:new AbortController().signal,usage:{model_calls:0},limits:{models:24,tokens:140000},withSupplementBudget:fn=>fn(),model:async(role,_context,{history}={})=>{
      if(role==='jchen_conversation'){
        const observation=JSON.parse(history.at(-1).content);
        assert.equal(observation.live_status.status,'partial');assert.deepEqual(observation.live_status.missing,['selected_date_price']);
        assert.equal(observation.booking_entries[0].url,booking.url);
        return {message:message('finish',{message:'先按实际页面展示价参考，明天选日价格尚待核对。'})};
      }
      return {issues:[],unsupported:[]};
    }}});
  assert.match(result.answer,/https:\/\/traveldetail.fliggy.com\/item.htm/);assert.deepEqual(data.trip,before);
});

test('delegated live lookup bypasses guide reclassification even when another place is selected',async()=>{
  const data=input(),travelerRequest=data.question;data.question='12月4日海湾野生动物世界票价';data.scope={type:'place',place_id:'BOTHER01',name:'另一座公园'};
  const roles=[],queries=[];
  const result=await answerTravelQuestion(data,{DEEPSEEK_API_KEY:'fixture-only'},{as_of_date:'2026-12-02',supplierResults:[],
    workflow:{plan:{intent:'place',anchor:entity,city:'广州',topics:['ticket'],answer_kind:'policy'},travelerRequest,
      liveLookup:{date:'2026-12-04',topics:['ticket']}},
    providerFetch:()=>{throw Error('Map is not a ticket lookup prerequisite');},
    webFetch:async(_url,{body})=>{
      const query=JSON.parse(body);if(query.query)queries.push(query.query);
      return Response.json(query.query?{results:[{title:entity+'门票预订',url:booking.url,content:entity+'\n\n门票价格\n\n成人票：80元/人'}]}:{title:entity+'门票预订',content:entity+'\n\n门票价格\n\n成人票：80元/人'});
    },modelFetch:async(_url,{body})=>{
      const payload=JSON.parse(body),role=Object.keys(skills).find(k=>skills[k]===payload.messages[0].content);roles.push(role);
      assert.ok(!['visitor_intent','visit_focus','coordinator','jchen_conversation'].includes(role));
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({kind:'individual',documents:[],issues:[],unsupported:[],answer:'成人票页面展示80元。',selected:[]})}}]});
    }});
  assert.equal(result.visit_date,date);assert.equal(result.live_status.status,'partial');
  assert.ok(result.booking_entries.some(e=>e.url===booking.url));assert.ok(queries.some(q=>q.includes(entity)&&q.includes(date)));
  assert.ok(!queries.some(q=>q.includes('另一座公园')));assert.ok(result.articles.some(a=>a.entity_name===entity));
});

test('one failed platform does not erase a dynamic booking entrance or mark it as a price',async()=>{
  const queries=[];
  const articles=await researchAttractionWeb({name:entity,city:'广州'},entity+'门票', {DEEPSEEK_API_KEY:'fixture-only'},
    {liveLookup:true,visit_date:date,researchTopics:['ticket'],officialFallback:async()=>({articles:[]}),webFetch:async(_url,{body})=>{
      const request=JSON.parse(body);if(request.query)queries.push(request.query);
      if(request.query?.includes('site:piao.qunar.com'))throw Error('fixture platform timeout');
      return Response.json(request.query?{results:[{title:entity+'门票预订',url:booking.url,content:entity+'\n请选择游玩日期，正在加载。'}]}:{title:entity+'门票预订',content:entity+'\n请选择游玩日期，正在加载。'});
    }});
  assert.ok(queries.some(q=>q.includes('site:piao.qunar.com')));assert.ok(queries.some(q=>q.includes('site:fliggy.com')));
  assert.ok(bookingEntries(articles).some(e=>e.url===booking.url));
  assert.equal(articles.flatMap(a=>a.evidence_blocks).length,0);
  const status=liveEvidenceStatus({topics:['ticket'],visit_date:date,check_inventory:true},articles);
  assert.equal(status.status,'partial');assert.ok(status.missing.includes('selected_date_price'));assert.ok(status.missing.includes('availability'));
  assert.equal(status.calendar_reader,'not_configured');
});

test('live observations separate from-prices, selected-date products and stock across child parks',()=>{
  const article=(name,block)=>({id:name,entity_bound:true,entity_name:name,evidence_blocks:[block]});
  const row=(extra={})=>({text:'成人票：80元',topics:['ticket'],product_name:'成人单日票',ticket_facts:[{amount:80,price_kind:'from_price'}],...extra});
  const task={topics:['ticket'],visit_date:date,check_inventory:true};
  const dated=row({selected_date:date,ticket_facts:[{amount:80,price_kind:'date_display'}],sale_status:'available'});
  const partial=liveEvidenceStatus(task,[article('东园',dated),article('西园',row())],{calendarConfigured:true});
  assert.ok(partial.missing.includes('selected_date_price'));
  const wrong=liveEvidenceStatus(task,[article('东园',{...dated,selected_date:'2026-12-04'})]);
  assert.ok(wrong.missing.includes('selected_date_price'));assert.ok(wrong.missing.includes('availability'));
  const complete=liveEvidenceStatus(task,[article('东园',dated)]);
  assert.equal(complete.status,'observed');assert.deepEqual(complete.missing,[]);
});

test('booking links are safe, deduplicated and survive multiple prose summaries without fake prices',()=>{
  assert.equal(bookingEntries([{booking_entry:{...booking,url:'http://localhost:8080/'}}]).length,0);
  const answer=withBookingEntries('这是查到的资料。',[booking,booking]);
  assert.equal(answer.split(booking.url).length,2);assert.equal(withBookingEntries(answer,[booking]),answer);
  assert.doesNotMatch(answer,/80元|有票|售罄/);
  assert.equal(evidenceFreshness({live_lookup:true,question:'海湾野生动物世界的价格'}),0);
  assert.ok(evidenceFreshness({question:'有哪些建筑看点'})>0);
});

test('mixed ticket and reservation requests do not upgrade guide amounts or restaurant products',()=>{
  const place={name:entity,city:'广州'},doc={title:entity+'门票攻略',url:'https://www.sina.cn/gc/article/alpha.html',content:entity+'\n\n成人票约300元，建议提前预约。'};
  assert.deepEqual(attractionBlocks(doc,place,['ticket','reservation'],date),[]);
  assert.deepEqual(attractionBlocks({...doc,url:'https://you.ctrip.com/food/guangzhou/123.html',title:entity+'酒店自助餐厅'},place,['ticket','reservation'],date),[]);
  assert.deepEqual(attractionBlocks({...doc,url:'https://www.klook.cn/zh-CN/activity/223324-3-day-vip-shanghai-disney-tour/',title:entity+'3天2晚'},place,['ticket','reservation'],date),[]);
  const result=attractionBlocks({...doc,title:entity+'官方网站',url:'https://venue.example.org/tickets'},place,['ticket','reservation'],date);
  assert.ok(!result.flatMap(b=>b.ticket_facts||[]).some(f=>f.price_kind==='published'));
});

test('an unrelated platform tour cannot borrow a ticket entrance identity from nearby recommendations',async()=>{
  const articles=await researchAttractionWeb({name:entity,city:'广州'},entity+'成人票',{DEEPSEEK_API_KEY:'fixture-only'},
    {liveLookup:true,visit_date:date,researchTopics:['ticket'],officialFallback:async()=>({articles:[]}),webFetch:async()=>Response.json({results:[
      {title:'地道美食美酒夜游',url:'https://www.klook.cn/zh-CN/activity/999-food-tour/',content:entity+'附近也有其他推荐活动。请选择游玩日期。'}]})});
  assert.equal(bookingEntries(articles).length,0);
  assert.equal(bookingEntries([{booking_entry:booking},{booking_entry:{...booking,url:booking.url+'&utm_source=qa'}}]).length,1);
  assert.equal(withBookingEntries('[携程]('+booking.url+')',[{...booking,url:booking.url+'&utm_source=qa'}]),'[携程]('+booking.url+')');
});
