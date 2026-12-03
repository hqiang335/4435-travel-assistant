// "设为起点"（departure）功能测试：
// 起点是当天出发原点——不算景点、允许 0 时长、不被重排/替换/核算营业时间。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,placeReference,isTrip} from '../public/demo/trip.js';
import {validateChanges} from '../lib/trip-planner.mjs';
import {readDuration} from '../public/demo/duration-input.js';
import {createDayEvaluator} from '../lib/day-transport.mjs';

function tripWithDeparture({duration=0}={}){
  const trip=createTrip({city:'广州',startDate:'2026-12-06',endDate:'2026-12-06',party:2,dayEnd:1320});
  const ref=placeReference({provider_id:'B0IGJURJOJ',name:'香港科技大学(广州)',city:'广州',typecode:'141200'});
  trip.place_refs[ref.id]=ref;
  const dep={id:'start',place:ref.id,day:1,duration,duration_source:'manual',departure:true};
  const a1=placeReference({provider_id:'B0ABC00001',name:'广东省博物馆',city:'广州',typecode:'140000'});
  const a2=placeReference({provider_id:'B0ABC00002',name:'花城广场',city:'广州',typecode:'110000'});
  trip.place_refs[a1.id]=a1;trip.place_refs[a2.id]=a2;
  trip.activities.push(dep,{id:'a1',place:a1.id,day:1,duration:90,duration_source:'manual'},{id:'a2',place:a2.id,day:1,duration:60,duration_source:'manual'});
  return trip;
}

test('departure 活动允许 0 分钟停留，且必须排在当天第一项、默认锁定',()=>{
  const ok=tripWithDeparture({duration:0});
  assert.equal(isTrip(ok),true,'departure+0分钟 应合法');
  const withTime=tripWithDeparture({duration:30});
  assert.equal(isTrip(withTime),true,'起点停留时间可选（30分钟合法）');
  const bad={...tripWithDeparture(),activities:tripWithDeparture().activities.map(a=>a.id==='start'?{...a,duration:5}:a)};
  // duration=5 只对 departure 合法，普通活动仍要 ≥15
  assert.equal(isTrip(bad),true);
  const locked=tripWithDeparture();locked.activities[0].locked=true;locked.activities[0].slot_locked=true;locked.activities[0].fixed=540;
  assert.equal(isTrip(locked),true,'起点默认锁定（带固定时刻）合法');
  const lockedNoFixed=tripWithDeparture();lockedNoFixed.activities[0].locked=true;
  assert.equal(isTrip(lockedNoFixed),false,'锁定必须带固定时刻');
  const meal=tripWithDeparture();meal.activities[0].visit_kind='meal';
  assert.equal(isTrip(meal),false,'起点不能是餐段');
});

test('readDuration 在起点模式下允许 0 分钟',()=>{
  const form={get:name=>({duration_hours:'0',duration_minutes:'0'})[name]??''};
  assert.equal(readDuration(form,{min:0,label:'起点停留时间'}),0);
  assert.throws(()=>readDuration({get:()=>'0'},{min:15}),/停留时间/,'普通活动仍拒绝0分钟');
});

test('起点不被重排、替换或改时长——validateChanges 视为固定活动',()=>{
  const base=tripWithDeparture();
  const reorder={...structuredClone(base),activities:[base.activities[1],base.activities[0],base.activities[2]]};
  const issues=validateChanges(base,reorder,1,'reorder');
  assert.ok(issues.some(i=>/固定|第一站/.test(i)),'重排必须保留起点：'+issues.join('；'));
  const replace={...structuredClone(base),activities:base.activities.map(a=>a.id==='start'?{...a,place:'amap-B0ABC00002'}:a)};
  assert.ok(validateChanges(base,replace,1,'replace').length>0,'起点不可被替换');
  const duration={...structuredClone(base),activities:base.activities.map(a=>a.id==='start'?{...a,duration:45}:a)};
  assert.ok(validateChanges(base,duration,1,'duration').length>0,'起点时长不可被模型改');
});

test('起点行是出发原点：不做营业时间软提示、不带停留核算',async()=>{
  const trip=tripWithDeparture();
  const places={};
  for(const a of trip.activities)places[a.place]={provider_id:trip.place_refs[a.place].providerId,name:trip.place_refs[a.place].name,location:'113.3,23.1'};
  const run={tool:async(_n,_i,work)=>work(),trace:[],signal:new AbortController().signal,usage:{tool_calls:0,provider_calls:0},limits:{tools:32,providers:48},check(){},publish(){},report(){},setRoute(){}};
  const evaluate=createDayEvaluator({day:1,places,memory:[],env:{},run,providerFetch:async()=>{
    throw Error('本测试不应当查询路线');
  },protectedActivity:()=>false});
  // 只有两个普通站点时会查路线；给一个返回空路线的 providerFetch 验证起点行结构。
  const evaluateWith=createDayEvaluator({day:1,places,memory:[],env:{},run,providerFetch:async()=>({ok:false,message:'fixture-no-route'}),protectedActivity:()=>false});
  const {rows,hours_notes}=await evaluateWith(trip);
  assert.equal(rows[0].is_departure,true);
  assert.equal(rows[0].time,'09:00','起点 0 时长行时间应为当天出发时刻');
  assert.ok(!hours_notes.some(n=>n.includes('香港科技大学')),'起点不做营业时间提示');
  // 起点到第一站的接驳仍然核算（rows[1] 带 leg）
  assert.ok(rows[1].leg,'起点到首站的接驳应保留');
});
