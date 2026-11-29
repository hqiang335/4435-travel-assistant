import test from 'node:test';
import assert from 'node:assert/strict';
import {groundedNumber, spendingAnswer} from '../lib/travel-amounts.mjs';
import {walkingAdvice} from '../lib/walking-advice.mjs';
import {point} from '../lib/place-discovery.mjs';
import {buildTicketCatalog,renderTicketCatalog} from '../lib/ticket-presentation.mjs';

const number=(value,quote)=>({value,quote});
test('the budget uses the travelers own operands, two divisors, and whole spendable cents',()=>{
  const words=['我们仨同行，共102元，先放20元不动。两天平分。'];
  const plan={total:number(102,'共102元'),deductions:[number(20,'先放20元不动')],per_person:true,per_day:true,people:number(3,'我们仨'),days:number(2,'两天')};
  assert.match(spendingAnswer(plan,words),/每人每天可用 13\.66 元/);
  assert.match(spendingAnswer({...plan,per_person:false,per_day:false},words),/= \*\*82 元/);
  assert.equal(spendingAnswer({...plan,days:number(5,'两天')},words),null);
  assert.equal(spendingAnswer({...plan,deductions:[number(83,'已付83元')]},words),null);
  assert.equal(groundedNumber(number(2,'我俩'),['就我俩']),true);
  assert.equal(groundedNumber(number(10,'小明猜十天'),words),false);
  assert.match(spendingAnswer({total:number(4,'4元'),deductions:[number(7,'7元')]},['有4元要花7元']),/还差 \*\*3 元/);
});

test('group admission totals require an official unit tariff for the same attraction and regular adult product',()=>{
  const place={name:'湖岸植物园',city:'江城'};
  function answer(rows,overrides={},inputOverrides={}){
    const source={id:'tariff',entity_name:place.name,entity_bound:true,publisher_type:'official',url:'https://park.example/tariff',
      evidence_blocks:rows.map(text=>({format:'paragraph',text})),...overrides};
    const input={entity:place,question:'成人票多少钱',required_topics:['ticket'],single_adult_admission:true,
      admission_count:3,articles:[source],...inputOverrides};
    return renderTicketCatalog(buildTicketCatalog(input),input)||'';
  }
  assert.match(answer(['成人票：68元/张','儿童票：24元/人']),/合计 \*\*204 元/);
  for(const value of [
    answer(['成人票：68元起']),answer(['成人票：68元/套']),answer(['下午场成人票：48元']),
    answer(['成人票：68元'],{publisher_type:'travel_platform'}),
    answer(['儿童票：24元']),answer(['成人票：55元'],{entity_name:'温室',parent_entity_name:place.name}),
    answer(['成人票：68元'],{},{check_inventory:true}),answer(['成人票：68元'],{},{admission_count:1})
  ]) assert.doesNotMatch(value,/合计/);
});

const city='江城';
function place(id,name,x,extra={}){
  return {city,provider_id:id,name,location:{longitude:110+x/1000,latitude:30},city_match:true,...extra};
}
const park=place('park','明湖公园',1,{category:'公园'}),origin=place('station','车站',0);
const gateA=place('gate-a','明湖公园-东门',1,{parent_id:'park'});
const gateB=place('gate-b','明湖公园-西门',2,{parent_id:'park'});
const parking=place('parking','明湖公园-停车场入口',0.1,{parent_id:'park'});
const foreign=place('alien','售票入口',0.2,{address:'明湖公园对面'});
const outside=place('outside','明湖公园-附近东门',0.3);
const distances=[gateA,gateB,parking,foreign,outside];
test('an entrance response compares real paths and the clickable destination matches the winning child POI',async()=>{
  const routes=[];
  const result=await walkingAdvice({request:{type:'entrance',gates:['东门','西门']},park,origin,city,run:{trace:[]},
    search:async()=>({candidates:[park,...distances]}),
    route:async query=>{routes.push(query);return {alternatives:[{mode:'walking',minutes:10,distance_m:query.destination===point(gateA)?950:720}]};}});
  assert.equal(routes.length,2);
  assert.equal(result.blocks[0].to.provider_id,'gate-b');
  assert.match(result.answer,/720 米/);
  assert.ok(new URL(result.blocks[0].navigation_url).searchParams.get('to').includes('西门'));
});
test('half-day walking plans include the exit leg and do not claim an over-limit return or stairs as easy',async()=>{
  const one=place('gazebo','明湖公园-湖亭',2,{parent_id:'park'});
  const two=place('garden','明湖公园-花园',3,{parent_id:'park'});
  async function run(backMinutes,instruction){
    const trace=[];
    const result=await walkingAdvice({request:{type:'short_tour',gates:[],stops:['湖亭','花园'],minutes:12},park,city,run:{trace},
      search:async text=>({candidates:text.endsWith('入口')?[gateA]:text.endsWith('花园')?[two]:[one]}),
      route:async q=>({alternatives:[{mode:'walking',minutes:q.destination===point(gateA)?backMinutes:5,distance_m:300,steps:[{instruction:q.destination===point(gateA)?instruction:'直行'}]}]})});
    return {result,trace};
  }
  const valid=await run(5,'直行');
  assert.equal(valid.trace[0].minutes.length,3);
  assert.equal(valid.result.sources.filter(s=>s.id.startsWith('walk-leg-')).length,3);
  for(const blocked of [await run(25,'直行'),await run(5,'上台阶')]){
    assert.equal(blocked.trace.length,0);
    assert.match(blocked.result.answer,/折返点/);
  }
});

test('shortening area advice keeps the complete paragraph containing the named area and its citation',async()=>{
  const {conciseFacts}=await import('../lib/concise-facts.mjs');
  const first='沿江街区兼顾江边散步和地铁进站。[map]';
  const full=first+'\n\n若想幽静可住山麓。[district]\n\n但这一带要换车。[district]';
  const input={area_only:true,question:'想沿河走，还得赶早车。'};
  const selected=(index,area)=>({model:async(role)=>{assert.equal(role,'lodging_paragraph');return {index,area};}});
  assert.equal(await conciseFacts(full,input,selected(0,'沿江街区')),first);
  assert.equal(await conciseFacts(full,input,selected(2,'山麓')),full);
});

test('lodging near a walk does not route to a guessed departure station',async()=>{
  const {accommodationConnections}=await import('../lib/accommodation-connections.mjs');
  const district=place('station','松桥(地铁站)',1),walk=place('walk','河滨步道',2);
  const calls=[];
  const context={city,question:'想沿河散步，次日赶早车。',history:[],date:'2026-12-05',
    run:{model:async()=>({onward_quote:'赶早车',area_anchor:'松桥地铁站',leisure_anchors:[walk.name],onward_station:'江城南站'})},
    search:async term=>{calls.push(term);return {candidates:[district,walk]};},
    route:async q=>{assert.equal(q.mode,'walking');return {alternatives:[{mode:'walking',minutes:7,distance_m:490}]};}};
  const result=await accommodationConnections(context);
  assert.match(result.answer,/步行到河滨步道约 7 分钟/);
  assert.match(result.answer,/从哪个/);assert.doesNotMatch(result.answer,/江城南站/);
  assert.equal(result.sources.length,1);assert.deepEqual(calls,['松桥地铁站',walk.name]);
  assert.equal(await accommodationConnections({...context,question:'就想安静休息'}),null);
});

test('when the map is unavailable dining uses a real quoted business and distinguishes the map search from a venue pin',async()=>{
  const {supplierDiningChoice}=await import('../lib/dining-choice.mjs');
  const text='餐厅位置：青云路。可去木棉小馆（江边店），主营蒸菜。';
  const target={name:'江边'},id='s';
  const input={question:'推荐一家。',city:'江城',supplier_results:[{ok:true,content:{text}}]};
  const evidence={sources:[{id}],records:[{source_id:id,raw_ref:{index:0}}]};
  const choose=(name,quote)=>({model:async()=>({name,quote,source_id:id,detail:'主营蒸菜'})});
  const valid=await supplierDiningChoice(input,{target},evidence,choose('木棉小馆（江边店）','可去木棉小馆（江边店），主营蒸菜。'));
  assert.match(valid.answer,/木棉小馆/);assert.match(valid.extra_sources[0].url,/uri\.amap\.com\/search/);
  for(const [name,quote] of [['餐厅位置','餐厅位置：青云路。'],['另一家','可去另一家']]){
    const result=await supplierDiningChoice(input,{target},evidence,choose(name,quote));
    assert.match(result.answer,/没有核实到一家/);
    assert.deepEqual(result.selected,[]);
  }
});

test('the coordinator repairs a paraphrased amount from the travelers original message before requesting the same operands',async()=>{
  const {answerTravelQuestion}=await import('../lib/travel-assistant.mjs');
  const {createTrip}=await import('../public/demo/trip.js');
  const trip=createTrip({city:'海城',startDate:'2026-12-03',endDate:'2026-12-04'});
  const question='我俩共有900元，先留100元。已付车费300元、住宿200元，两天均摊每天每人有多少？';
  const good={total:number(900,'共有900元'),deductions:[number(100,'先留100元'),number(300,'车费300元'),number(200,'住宿200元')],people:number(2,'我俩'),days:number(2,'两天'),per_person:true,per_day:true};
  const bad={...good,deductions:[...good.deductions.slice(0,2),number(200,'已付住宿200元')]};
  const result=await answerTravelQuestion({question,trip,day:1,scope:{type:'trip'},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[],exclude_ids:[]},{DEEPSEEK_API_KEY:'fixture'},{
    modelFetch:async(_url,req)=>{
      const context=JSON.parse(JSON.parse(req.body).messages[1].content);
      const id=value=>context.numbers?.find(n=>n.value===value)?.id;
      const value=context.trip?{intent:'calculate',spending:bad}:{
        total:id(900),deductions:[id(100),id(300),id(200)],per_day:true,per_person:true,people:id(2),days:context.numbers.at(-1).id
      };
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
    }
  });
  assert.match(result.answer,/每人每天可用 75 元/);
  assert.equal(result.observability.usage.model_calls,2);
  assert.equal(result.observability.usage.tool_calls,0);
});
