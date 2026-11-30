import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,isTrip,clone} from '../public/demo/trip.js';
import {validate,schedule} from '../public/demo/core.js';
import {writeSavedTrip,openLibrary} from '../public/demo/trip-store.js';
const make=()=>{const t=createTrip({city:'成都',startDate:'2026-11-15',endDate:'2026-11-16',dayStart:540});t.place_refs.point={id:'point',name:'晚间游览',city:'成都',provider:'fixture',providerId:null,coordinateSystem:'GCJ-02'};t.activities=[{id:'a',place:'point',day:1,duration:600}];return t;};
test('unspecified day ends permit evening visits and survive persistence',()=>{
 const trip=make();assert.deepEqual(trip.days.map(d=>d.end),[null,null]);assert.equal(schedule(trip,1)[0].end,1140);assert.deepEqual(validate(trip,trip),[]);
 const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)};writeSavedTrip(storage,trip,null,null);assert.deepEqual(openLibrary(storage).state,trip);
});
test('explicit and cleared deadlines share validation, without exceeding a calendar day',()=>{
 const trip=make(),restricted=clone(trip);restricted.days[0].end=1080;
 assert.ok(validate(restricted,trip).includes('活动超出当日可用时段'));
 restricted.days[0].end=null;assert.deepEqual(validate(restricted,trip),[]);
 restricted.activities[0].duration=1000;assert.match(validate(restricted,trip).join(),/超出当天/);
 for(const end of [undefined,-1,0,540,1441,'1080'])assert.equal(isTrip({...trip,days:trip.days.map(d=>({...d,end}))}),false);
 assert.equal(isTrip({...trip,days:trip.days.map(d=>({...d,end:1440}))}),true);
});
test('explicit first and last day choices do not create deadlines on other days',()=>{
 const trip=createTrip({city:'杭州',startDate:'2026-11-15',endDate:'2026-11-17',firstDayStart:780,lastDayEnd:720});
 assert.deepEqual(trip.days.map(d=>[d.start,d.end]),[[780,null],[null,null],[null,720]]);
});
