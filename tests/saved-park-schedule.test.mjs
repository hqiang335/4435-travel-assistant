import test from 'node:test';
import assert from 'node:assert/strict';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {acceptTripProposal} from '../lib/trip-planner.mjs';
import {createTrip,placeReference} from '../public/demo/trip.js';
import {schedule} from '../public/demo/core.js';
import {pendingMeal} from '../public/demo/pending-meals.js';
import {dayRouteStops,overnightEndpoints} from '../public/demo/overnight.js';
import {plannerFixture} from './fixtures/long-discussion.mjs';

const park={provider_id:'BPARK001',name:'成都欢乐谷',city:'成都'};
const visits=[
  {place_id:'BFLY0001',name:'飞跃地中海',start:630,end:675},
  {place_id:'BSWING01',name:'大摆锤',start:810,end:845},
  {place_id:'BSPIN001',name:'天旋地转',start:900,end:940},
];
const question='帮我把草案中的具体游乐设施也排进地图中';

function scenario({late=false,unrelated=false}={}){
  const {env,options,calls}=plannerFixture({city:'成都',records:[
    [park.provider_id,park.name,'110000','10:00-18:00'],
    ...visits.map(({place_id,name})=>[place_id,name,'110000','10:00-18:00',unrelated&&place_id===visits[2].place_id?'BOTHER01':park.provider_id]),
  ]});
  const trip=createTrip({city:'成都',startDate:'2026-12-05',endDate:'2026-12-05',dayStart:540,dayEnd:1320});
  trip.version=2;
  trip.accepted_proposals=['earlier-park'];
  const ref=placeReference(park);
  trip.place_refs[ref.id]=ref;
  trip.activities=[{id:'park',place:ref.id,day:1,duration:480,planned_start:540},
    pendingMeal(trip,{id:'lunch',day:1,meal:'lunch',minutes:60,earliest:1020})];
  const scheduleRows=visits.map((row,i)=>late&&i===2?{...row,start:1010,end:1050}:row);
  const plan={day:1,anchor_id:park.provider_id,visits:visits.map(r=>({place_id:r.place_id,name:r.name,minutes:r.end-r.start})),meals:[],schedule:scheduleRows};
  const memory={revision:0,items:[],summary:[],history:[]};
  const input={question,trip,day:1,scope:{type:'day',day:1},memory,conversation_id:crypto.randomUUID(),conversation_protocol:1,conversation_state:{
    trip_id:trip.id,discussion_days:[{plan,pins:[]}],entities:[],candidate_order:[],last_place_id:null,draft:null,
    pending:{status:'accepted',proposal_id:'earlier-park',base_version:2,memory_revision:0,operation:'local',days:[1]},
  }};
  return {input,env,options,calls};
}

test('a saved park keeps its original hours, retains the meal slot, and three facilities fit inside with matching accepted times',async()=>{
  const {input,env,options}=scenario(),prior=structuredClone(input.trip);
  const result=await answerTravelQuestion(input,env,options);
  const proposal=result.blocks.find(b=>b.type==='proposal')?.proposal;
  assert.ok(proposal,result.answer);
  const expected=[[540,1020],[630,675],[810,845],[900,940],[1020,1080]];
  assert.deepEqual(proposal.after.map(r=>[r.start,r.end]),expected);
  assert.deepEqual(proposal.after.slice(1,4).map(a=>a.parent_activity_id),['park','park','park']);
  assert.ok(proposal.after.slice(1,4).every(r=>r.leg.mode==='walking'));
  assert.equal(proposal.after.at(-1).leg.from_id,'park');
  const accepted=await acceptTripProposal({proposal:JSON.parse(JSON.stringify(proposal)),current:prior,memory_revision:0},env);
  const persisted=JSON.parse(JSON.stringify(accepted.next));
  assert.deepEqual(schedule(persisted,1).map(r=>[r.start,r.end]),expected);
  assert.deepEqual(persisted.activities.filter(a=>a.id==='park'||a.id==='lunch'),prior.activities);
  assert.equal(persisted.activities.filter(a=>a.within_parent).length,3);
  assert.deepEqual(input.trip,prior);
});

test('a facility that exceeds the parent window is rejected with the venue reason',async()=>{
  const {input,env,options}=scenario({late:true});
  const result=await answerTravelQuestion(input,env,options);
  assert.ok(!result.blocks.some(b=>b.type==='proposal'));
  assert.match(result.answer,/天旋地转.*超出.*成都欢乐谷.*游玩时段/);
  assert.equal(input.trip.activities.length,2);
});

test('a facility outside the verified park cannot be signed as an onsite visit',async()=>{
  const {input,env,options}=scenario({unrelated:true});
  const result=await answerTravelQuestion(input,env,options);
  assert.ok(!result.blocks.some(b=>b.type==='proposal'));
  assert.match(result.answer,/核实.*天旋地转.*属于指定园区/);
});

test('a saved park with children uses the park departure for the evening hotel transfer',()=>{
  const {input:{trip}}=scenario();
  const parkRow=trip.activities[0];
  const last=placeReference({provider_id:visits[0].place_id,name:visits[0].name,city:trip.city});
  const hotel=placeReference({provider_id:'BHOTEL001',name:'酒店',city:trip.city});
  trip.place_refs[last.id]=last;trip.place_refs[hotel.id]=hotel;
  trip.activities=[parkRow,{id:'ride',day:1,place:last.id,duration:45,parent_activity_id:'park',within_parent:true}];
  trip.days[0].overnight_place=hotel.id;
  trip.days[0].hotel_transfer={from:parkRow.place,to:hotel.id,mode:'walking',choice:0,suggested:true};
  assert.equal(overnightEndpoints(trip,1).last.id,parkRow.id);
  assert.equal(dayRouteStops(trip,1).at(-1).route_from,parkRow.id);
});
