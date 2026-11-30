import test from 'node:test';
import assert from 'node:assert/strict';
import {get_routes} from '../lib/route-service.mjs';
import {acceptTripProposal,planTripChange,validateChanges} from '../lib/trip-planner.mjs';
import {legPreference,selectedRoute} from '../public/demo/leg-transport.js';
import {createTrip,placeReference} from '../public/demo/trip.js';

const env={AMAP_WEB_SERVICE_KEY:'unit-route'}, base={city:'武汉',city_code:'027',origin:'114.301000,30.580000',destination:'114.361000,30.582000',departure_at:'2026-12-01T10:00:00+08:00',coordinate_system:'GCJ-02',mode:'auto'};
function provider(times, requests=[]) {
  return async url=>{
    const u=new URL(url),mode=u.pathname.includes('transit')?'transit':u.pathname.split('/').at(-1);
    requests.push({mode,origin:u.searchParams.get('origin'),departure:u.searchParams.get('time'),strategy:u.searchParams.get('strategy')});
    const values=typeof times==='function'?times(mode,u):times[mode]||[];
    return Response.json({status:'1',route:{[mode==='transit'?'transits':'paths']:values.map(n=>({cost:{duration:String(n*60)},
      ...(mode==='transit'?{segments:[{bus:{buslines:[{name:'轨道交通2号线',type:'地铁线路'}]}}]}:{steps:[]})}))}});
  };
}
test('a short verified walk avoids extra lookups; a long pedestrian detour triggers a cross-mode comparison',async()=>{
  const q={...base,destination:'114.302000,30.580000'},calls=[];
  const easy=await get_routes(q,env,provider({walking:[7],transit:[12],driving:[6]},calls));
  assert.equal(selectedRoute(easy).minutes,7);assert.deepEqual(calls.map(c=>c.mode),['walking']);
  const detour=await get_routes(q,env,provider({walking:[46],transit:[18],driving:[23]}));
  assert.equal(selectedRoute(detour).mode,'transit');assert.equal(detour.compared_modes.length,3);
  const fastest=await get_routes({...q,mode:'fastest'},env,provider({walking:[12],transit:[10],driving:[18]}));
  assert.equal(selectedRoute(fastest).minutes,10);
});
test('a distant leg picks the quickest valid alternative including non-first metro options',async()=>{
  const calls=[], data=await get_routes(base,env,provider({transit:[35,17],driving:[26]},calls));
  assert.deepEqual(calls.map(c=>c.mode),['transit','driving']);assert.equal(calls[0].departure,'10-00');assert.deepEqual(calls.map(c=>c.strategy),['8','38']);
  assert.equal(data.recommended_index,1);assert.equal(selectedRoute(data).has_subway,true);
  assert.deepEqual(data.compared_modes.map(c=>[c.label,c.minutes]),[['地铁',17],['打车／驾车',26]]);
});
test('unknown departure, unavailable long-distance transit and driving cannot create a walk or zero duration',async()=>{
  const calls=[],data=await get_routes({...base,departure_at:''},env,provider({driving:[23]},calls));
  assert.deepEqual(calls.map(c=>c.mode),['driving']);assert.equal(data.compared_modes[0].status,'departure_unknown');
  const missing=await get_routes(base,env,provider({}));assert.equal(selectedRoute(missing),undefined);assert.equal(missing.status,'no_route');
});
test('hierarchy and manual selection apply per leg; a saved recommendation is scoped to its origin',()=>{
  const parent={id:'park'},children=[{id:'east',parent_activity_id:'park'},{id:'west',parent_activity_id:'park'}];
  assert.equal(legPreference(parent,children[0]).mode,'walking');assert.equal(legPreference(...children).mode,'walking');
  assert.equal(legPreference(children[0],{id:'rail'}).mode,'auto');
  assert.equal(legPreference(parent,{...children[0],travel_mode:'driving',route_choice:0}).mode,'driving');
  const saved={id:'rail',travel_mode:'driving',route_from:'east',route_choice:1};
  assert.equal(legPreference(children[0],saved).choice,1);assert.deepEqual(legPreference(children[1],saved),{mode:'auto',choice:undefined,manual:false,within:false});
});
test('old walking defaults on long transfers compare modes while the same explicit manual choice is preserved',()=>{
  const origin={location:{longitude:104,latitude:31}},destination={location:{longitude:104.2,latitude:31}};
  const old={id:'second',travel_mode:'walking'};
  assert.equal(legPreference({id:'first'},old,origin,destination).mode,'auto');
  assert.equal(legPreference({id:'first'},{...old,route_choice:0},origin,destination).mode,'walking');
  assert.equal(legPreference({id:'first'},old,origin,origin).mode,'walking');
});
function itinerary() {
  const trip=createTrip({city:'武汉',startDate:'2026-12-01',endDate:'2026-12-01'});
  const records={};
  for (const [i,name] of ['公园','园内茶室','火车站'].entries()) {
    const p={name,provider_id:'BTEST00'+i,city:trip.city,city_code:'027',location:{longitude:[114.3,114.301,114.36][i],latitude:30.58}};
    const ref=placeReference(p);records[p.provider_id]=p;trip.place_refs[ref.id]=ref;
    trip.activities.push({id:'s'+i,place:ref.id,day:1,duration:30,...(i===1?{parent_activity_id:'s0'}:{})});
  }
  return {input:{trip,question:'这几个地方最快怎么走，帮我安排下',memory:{revision:0,items:[]}},records};
}
const runtime=(roles=[])=>({signal:new AbortController().signal,check(){},report(){},tool:(_n,_q,fn)=>fn(),model:async role=>{roles.push(role);assert.equal(role,'reviewer');return {pass:true,issues:[]};}});
const task={day:1,operation:'transport',mode:'fastest'};
test('explicit cycling works with grouped stops and survives signed acceptance; manual modes stay pinned', async () => {
  const {input,records}=itinerary();
  const read={detail:async id=>records[id],providerFetch:provider({bicycling:[11],walking:[8],driving:[24]})};
  const advice=await planTripChange(input,{...task,operation:'transport_advice',mode:'cycling'},env,runtime(),read);
  assert.deepEqual(advice.blocks,[]);
  assert.match(advice.answer,/骑行约 11 分钟/);
  Object.assign(input.trip.activities[2],{travel_mode:'walking',route_choice:0});
  const plan=await planTripChange(input,{...task,mode:'cycling'},env,runtime(),read);
  const accepted=await acceptTripProposal({proposal:plan.blocks[0].proposal,current:input.trip,memory_revision:0},env);
  assert.deepEqual(accepted.next.activities.map(a=>a.travel_mode),[undefined,'cycling','walking']);
  assert.equal(accepted.next.activities[1].route_from,'s0');
});
test('transport-only follow-up preserves order, dwell and groups, returns actual legs, signs the edit and respects pinned modes on repeat',async()=>{
  const {input,records}=itinerary(),roles=[],read={detail:async id=>records[id],providerFetch:provider({walking:[8],transit:[23,15],driving:[20]})};
  const readonly=await planTripChange(input,{...task,operation:'transport_advice'},env,runtime(roles),read);
  assert.match(readonly.answer,/园内茶室 → 火车站.*地铁约 15 分钟/);assert.deepEqual(roles,[]);assert.deepEqual(readonly.blocks,[]);
  const result=await planTripChange(input,task,env,runtime(roles),read),p=result.blocks[0].proposal;
  assert.deepEqual(roles,['reviewer']);assert.equal(p.after[1].leg.mode,'walking');assert.equal(p.route_minutes,23);
  assert.deepEqual(p.next.activities.map(a=>[a.id,a.duration,a.parent_activity_id]),input.trip.activities.map(a=>[a.id,a.duration,a.parent_activity_id]));
  const accepted=await acceptTripProposal({proposal:p,current:input.trip,memory_revision:0},env);
  assert.equal(accepted.next.activities[2].route_choice,1);assert.equal(accepted.next.activities[2].route_from,'s1');
  const repeat=await planTripChange({...input,trip:accepted.next},task,env,runtime(),read);assert.deepEqual(repeat.blocks,[]);assert.match(repeat.answer,/地铁约 15 分钟/);
  const manual=input.trip.activities[2];Object.assign(manual,{travel_mode:'walking',route_choice:0});
  const kept=await planTripChange(input,task,env,runtime(),read);assert.deepEqual(kept.blocks[0].proposal.next.activities[2],manual);
  assert.ok(kept.blocks[0].proposal.after[2].leg.compared.some(c=>c.mode==='transit'&&c.minutes===15));
  const comparePinned=await planTripChange(input,{...task,operation:'transport_advice'},env,runtime(),read);
  assert.match(comparePinned.answer,/地铁约 15 分钟/);assert.match(comparePinned.answer,/当前已选步行/);assert.deepEqual(comparePinned.blocks,[]);
  const forged=structuredClone(input.trip);forged.activities[2].travel_mode='driving';
  assert.ok(validateChanges(input.trip,forged,1,'transport').length);
});
test('keep available legs in an incomplete answer, do not offer an unverified edit or whole-day total',async()=>{
  const {input,records}=itinerary();
  const result=await planTripChange(input,task,env,runtime(),{detail:async id=>records[id],providerFetch:provider({walking:[8]})});
  assert.equal(result.blocks.length,0);assert.match(result.answer,/园内茶室.*步行约 8 分钟/);assert.match(result.answer,/园内茶室 → 火车站/);assert.doesNotMatch(result.answer,/合计/);
});
test('reorder evaluates a third possible start and passes both computed schedules to the independent reviewer',async()=>{
  const {input,records}=itinerary();
  delete input.trip.activities[1].parent_activity_id;
  input.trip.activities[1].visit_kind='meal';input.trip.activities[1].duration=0;
  Object.values(records).forEach((p,i)=>p.location.longitude=[114.30,114.35,114.40][i]);
  const call=runtime(),reviews=[];
  call.model=async(role,data)=>{
    if(role==='planner')return {order:['s0','s1','s2']};
    reviews.push(data);return {pass:true,issues:[]};
  };
  const times={'30:35':12,'35:40':40,'40:30':10,'30:40':40,'40:35':25,'35:30':5};
  const read={detail:async id=>records[id],providerFetch:provider((mode,u)=>{
    if(mode!=='driving')return [];
    const marker=k=>Math.round((Number(u.searchParams.get(k).split(',')[0])-114)*100);
    return [times[marker('origin')+':'+marker('destination')]];
  })};
  const result=await planTripChange(input,{day:1,operation:'reorder'},env,call,read);
  const p=result.blocks[0].proposal;
  assert.deepEqual(p.after.map(a=>a.id),['s2','s0','s1']);assert.equal(p.route_minutes,22);
  assert.equal(p.after.at(-1).end,null);assert.equal(reviews[0].original_route_minutes,52);
  assert.deepEqual(reviews[0].schedule,p.after);assert.equal(reviews[0].original_schedule.at(-1).start,null);
});
