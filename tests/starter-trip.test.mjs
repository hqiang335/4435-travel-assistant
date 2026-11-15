import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createChengduStarter,chengduStops} from '../public/demo/starter-trip.js';
import {isTrip} from '../public/demo/trip.js';
const records=JSON.parse(fs.readFileSync(new URL('../docs/verification/mobile-workspace/responsive/places.json',import.meta.url)));
const getPlace=async(city,id)=>({place:structuredClone(records[id])});
test('real starter validates provider identities, two containment groups and has no booked/paid fixtures',async()=>{
 const trip=await createChengduStarter('2026-11-20',{getPlace});
 assert.ok(isTrip(trip));assert.equal(trip.activities.length,7);assert.equal(trip.route_source,'amap');
 assert.deepEqual(trip.paid,[]);assert.deepEqual(trip.expenses,[]);
 assert.ok(trip.activities.every(a=>!a.done&&!a.locked&&a.fixed===undefined));
 for(const stop of chengduStops){const a=trip.activities.find(a=>trip.place_refs[a.place].providerId===stop.id);assert.equal(a.day,stop.day);if(stop.parent)assert.equal(trip.place_refs[trip.activities.find(p=>p.id===a.parent_activity_id).place].providerId,stop.parent);}
});
test('starter rejects mismatched identities and missing containment instead of substituting fixtures',async()=>{
 await assert.rejects(createChengduStarter('2026-11-20',{getPlace:async()=>({place:records.B0FFH4YYGC})}),/资料暂时无法确认/);
 await assert.rejects(createChengduStarter('2026-11-20',{getPlace:async(city,id)=>({place:{...records[id],parent_id:null,address:''}})}),/区域关系/);
 await assert.rejects(createChengduStarter('2026-11-20',{getPlace:async()=>{throw Error('地点服务暂时不可用');}}),/地点服务/);
});
test('cancelling preparation stops before requesting more locations',async()=>{
 const controller=new AbortController();let calls=0;
 await assert.rejects(createChengduStarter('2026-11-20',{signal:controller.signal,getPlace:async(city,id)=>{calls++;controller.abort();return getPlace(city,id);}}),{name:'AbortError'});
 assert.equal(calls,1);
});
