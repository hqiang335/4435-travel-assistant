import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,clone,isTrip} from '../public/demo/trip.js';
import {makeArrangement} from '../public/demo/arrangements.js';
import {activityClock} from '../public/demo/activity-clock.js';
import {schedule,validate} from '../public/demo/core.js';
import {protectedActivity,validateChanges,planTripChange} from '../lib/trip-planner.mjs';
import {shareSnapshot,restoreSharedTrip} from '../public/demo/sharing.js';
import {createExpense} from '../public/demo/expenses.js';

function trip(){
 const t=createTrip({city:'成都',startDate:'2026-11-20',endDate:'2026-11-20'});
 for(const id of ['p','q','z'])t.place_refs[id]={id,name:id,provider:'fixture',providerId:null,city:t.city,coordinateSystem:'GCJ-02'};
 t.activities=[{id:'a',place:'p',day:1,duration:60}];return t;
}
test('blank day is unknown in both manual and AI clocks; a manual anchor restores it',()=>{
 const t=trip();assert.equal(activityClock(t.activities[0],t.days[0].start).start,null);assert.equal(schedule(t,1)[0].start,null);
 t.activities[0].planned_start=840;assert.equal(schedule(t,1)[0].start,840);assert.equal(activityClock(t.activities[0],null).end,900);
});
test('AI with no initial time requests an anchor without any model or route calls',async()=>{
 const t=trip();let calls=0;
 const r=await planTripChange({trip:t,memory:{items:[]}}, {day:1,operation:'duration'}, {},{model(){calls++;},check(){},report(){}},{});
 assert.match(r.answer,/第一站.*开始时间/);assert.equal(calls,0);assert.deepEqual(r.blocks,[]);
});
test('hotel and reservation share their latest-arrival window with AI, while return buffering stays strict',()=>{
 for(const kind of ['hotel','reservation']){
  const a={id:'a',duration:60,...makeArrangement(kind,840,870,undefined,'确认安排')};
  assert.deepEqual(activityClock(a,810,40),{arrival:850,start:850,end:910,arrival_limit:870,conflict:false});
  assert.equal(activityClock(a,810,61).conflict,true);
 }
 const a={duration:30,...makeArrangement('station_departure',1170,undefined,30,'返程')};
 assert.equal(activityClock(a,1100,40).conflict,false);assert.equal(activityClock(a,1100,41).conflict,true);
});
test('payment does not lock a replacement, and accounting remains on the original place',()=>{
 const t=trip();t.expenses=[createExpense(t,{name:'已付',date:t.days[0].date,category:'门票',amount:'30',placeId:'p'})];
 t.paid=[{place:'p',activity_id:'a',name:'旧付款',amount:20,scope:'group'}];
 assert.equal(!!protectedActivity(t.activities[0],t),false);
 const next=clone(t);next.activities[0].place='q';
 assert.deepEqual(validateChanges(t,next,1,'replace','a'),[]);assert.deepEqual(next.expenses,t.expenses);assert.equal(next.expenses[0].place_id,'p');
 next.expenses[0].place_id='q';assert.match(validateChanges(t,next,1,'replace','a').join(),/账目/);
});
test('AI validates stations at day boundaries even when not locked',()=>{
 const t=trip();t.activities.push({id:'b',place:'q',day:1,duration:20,...makeArrangement('station_arrival',600,undefined,undefined,'到站'),locked:false});
 const next=clone(t);assert.match(validateChanges(t,next,1,'reorder').join(),/第一站/);
});
test('both independent share modes retain verified child grouping and remove financial payloads',()=>{
 const t=trip();t.activities.push({id:'b',place:'q',day:1,duration:60,parent_activity_id:'a'});t.budget=12345;
 t.expenses=[createExpense(t,{name:'私有账单',date:t.days[0].date,category:'餐饮',amount:'100'})];assert.equal(isTrip(t),true);
 for(const mode of ['view','copy']){
  const snapshot=shareSnapshot(t,mode),raw=JSON.stringify(snapshot),restored=restoreSharedTrip(snapshot).state;
  assert.equal(restored.activities[1].parent_activity_id,'a');assert.doesNotMatch(raw,/私有账单|12345|amount_fen/);assert.deepEqual(restored.expenses,[]);
 }
});
