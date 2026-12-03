import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketQueryDate} from '../lib/ticket-query-date.mjs';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';

const asOf='2026-11-28';
const trip=createTrip({city:'上海',startDate:'2026-11-26',endDate:'2026-11-26'});
const scope={type:'place',place_id:'BTEST001',name:'海滨艺术园'};
function input(question){return {trip,question,scope,day:1,recent_places:[],exclude_ids:[],memory:{revision:0,items:[],history:[],summary:[]}};}
test('a valid explicit query date overrides a trip day, relative dates use the research clock',()=>{
  assert.equal(ticketQueryDate('12月3日票价',trip.days,asOf).date,'2026-12-03');
  assert.equal(ticketQueryDate('明天门票',trip.days,'2026-12-31').date,'2027-01-01');
  assert.equal(ticketQueryDate('2月30日票价',trip.days,asOf).ambiguous,true);
  assert.equal(ticketQueryDate('12月3日和12月5日票价',trip.days,asOf).ambiguous,true);
});
test('named selected ticket question reads the map first for regular fields and still enters research when it fails',async()=>{
  const calls=[];
  const result=await answerTravelQuestion(input('2026-12-03票价信息'),{DEEPSEEK_API_KEY:'test',AMAP_WEB_SERVICE_KEY:'test'},{
    as_of_date:asOf,supplierResults:[],
    providerFetch:async()=>{calls.push('map');throw Error('unexpected map');},
    webFetch:async(url)=>{calls.push(new URL(url).pathname);return Response.json({results:[{title:'海滨艺术园',url:'https://piao.qunar.com/ticket/instance',content:'海滨艺术园\n\n门票价格\n\n成人票：20元/人'}]});},
    modelFetch:async()=>{throw Error('unexpected model');}
  });
  assert.equal(result.visit_date,'2026-12-03');
  // 常规字段先直读高德详情；读取失败不阻塞研究路径。
  assert.ok(calls.includes('map'));assert.ok(calls.some(c=>c.endsWith('/search')));
  assert.equal(result.observability.trace.find(x=>x.stage==='ticket_scope').date_source,'user');
});
