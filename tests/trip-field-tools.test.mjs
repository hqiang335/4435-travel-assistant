import test from 'node:test';
import assert from 'node:assert/strict';
import {handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {chengduDay,chengduPlaces} from './fixtures/chengdu-meals.mjs';
import {fieldPosition,mapFixture,weatherEnv,weatherFixture} from './fixtures/trip-field-tools.mjs';
import {requestAssistantWithLocation} from '../public/demo/location-request.js';
import {privateLocationBlocks,locationRoute} from '../public/demo/location-routes.js';
const trip=chengduDay();
trip.meal_budget_per_person=80;
const envelope={question:'附近的餐厅',trip,day:1,scope:{type:'day',day:1},memory:{items:[],history:[],summary:[],revision:0},conversation_protocol:1};
const env={DEEPSEEK_API_KEY:'fixture',AMAP_WEB_SERVICE_KEY:'fixture',...weatherEnv};
const tool=(name,args)=>Response.json({choices:[{finish_reason:'tool_calls',message:{role:'assistant',tool_calls:[{id:'field',type:'function',function:{name,arguments:JSON.stringify({...args,deliver:true})}}]}}]});
async function call(extra,options={}){
  const request=new Request('https://test.local/api/assistant',{method:'POST',body:JSON.stringify({...envelope,...extra})});
  const response=await handleTravelAssistantRequest(request,env,{providerFetch:mapFixture(),...options});
  const result=await response.json();assert.equal(response.status,200,result.message);return result;
}
test('personal vicinity binds each route to its origin even in another city, enforces actual walking and per-meal caps',async()=>{
  const query={kinds:['restaurant'],max_walk_minutes:15};
  const handoff=await call({nearby_query:query});assert.equal(handoff.needs_location,true);
  const a=fieldPosition(0),b=fieldPosition(1);
  const first=await call({nearby_query:query,location_context:a}),second=await call({nearby_query:{...query,budget:110},location_context:b});
  assert.deepEqual(first.blocks[0]?.places.map(p=>p.name),['成都家常菜馆']);
  assert.deepEqual(second.blocks[0]?.places.map(p=>p.name),['杭州家常菜馆','杭州江边餐厅']);
  const saved=privateLocationBlocks(first.blocks).find(b=>b.type==='route');
  assert.equal(locationRoute(saved).from.location.longitude,a.longitude);
  assert.equal(second.blocks[1].from.location.longitude,b.longitude);
  assert.equal(second.blocks[1].route.minutes,7);
  for(const value of [saved,first.conversation_state,first.observability])assert.ok(!JSON.stringify(value).includes(String(a.longitude)));
  const route=await call({position_route:{destination_id:second.blocks[0].places[0].provider_id},location_context:b});
  assert.equal(route.blocks[0].to.name,'杭州家常菜馆');
  const blocked=await call({nearby_query:query,location_context:a},{providerFetch:mapFixture([],{quota:true})});
  assert.match(blocked.answer,/额度/);assert.deepEqual(blocked.blocks,[]);
  assert.equal(trip.budget,null);assert.deepEqual(trip.expenses,[]);
});
test('independent chat requests send only location availability, then reuse the same turn when a tool requests a point',async()=>{
  const point=fieldPosition(),seen=[];
  const location={availability:()=>({available:true,source:'manual'}),snapshot:()=>point};
  const transport=async(path,opts)=>{
    const body=JSON.parse(opts.body);seen.push(body);
    assert.equal(opts.headers['X-Place-Receipt'],'receipt');
    return Response.json(body.nearby_query&&!body.location_context?{ok:true,needs_location:true,blocks:[{type:'location_request'}]}:{ok:true,answer:'完成',blocks:[]});
  };
  const options={location,fetcher:transport,headers:{'X-Place-Receipt':'receipt'}};
  await requestAssistantWithLocation({question:'介绍草堂'},options);
  await requestAssistantWithLocation({question:'找附近',nearby_query:{kinds:['visit']},conversation_id:'same-turn'},options);
  assert.deepEqual(seen.map(r=>!!r.location_context),[false,false,true]);
  assert.equal(seen[2].conversation_id,seen[1].conversation_id);
  assert.deepEqual(seen[2].location_context,point);
});
test('a named Chengdu attraction anchors its own nearby search when the selected location is in Hangzhou',async()=>{
  const calls=[];
  const attraction=chengduPlaces[0];
  const question=attraction.name+'附近有哪些餐厅？';
  const result=await call({question,location_context:fieldPosition(1)},{
    providerFetch:mapFixture(calls),
    modelFetch:async()=>tool('consult_travel',{place_id:'cottage',plan:{intent:'discover',kinds:['restaurant'],scope:'nearby',anchor:attraction.name}})
  });
  assert.ok(!result.needs_location);
  const searches=calls.filter(r=>r.path.endsWith('/place/around'));
  assert.ok(searches.length);
  assert.ok(searches.every(r=>r.origin===attraction.location),JSON.stringify(searches));
  assert.ok(!calls.some(r=>r.path.endsWith('/regeo')));
});
test('natural language tool calls request current position on demand and return only covered weather hours',async()=>{
  const askNearby={modelFetch:async()=>tool('search_nearby_location',{kinds:['cafe'],max_walk_minutes:15})};
  const missing=await call({question:'我附近步行十五分钟的咖啡店'},askNearby);assert.equal(missing.needs_location,true);
  const found=await call({question:'我附近步行十五分钟的咖啡店',location_context:fieldPosition()},askNearby);
  assert.equal(found.blocks[0].places[0].name,'成都咖啡馆');
  const date=new Date(Date.now()+32*3600000).toISOString().slice(0,10);
  const weather=await call({question:'这天下午天气怎么样'},{
    weatherFetch:weatherFixture(date),modelFetch:async()=>tool('get_weather',{date,start_hour:10,end_hour:12})});
  assert.match(weather.answer,/10:00 多云/);assert.match(weather.answer,/11:00 多云.*降水概率未知/);
  assert.doesNotMatch(weather.answer,/12:00/);assert.equal(weather.sources[0].url,'https://www.qweather.com/');
});
