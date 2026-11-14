import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,isTrip,placeReference} from '../public/demo/trip.js';
import {insertActivity,findParentActivity,hierarchyErrors,activityLabels} from '../public/demo/trip-groups.js';
const park={provider_id:'B001C7X8QA',name:'人民公园',city:'成都'},tea={provider_id:'B0FFH4YYGC',name:'鹤鸣茶社',city:'成都',parent_id:'B001C7X8QA'};
function trip(){const t=createTrip({city:'成都',startDate:'2026-11-14',endDate:'2026-11-15'});for(const p of [park,tea,{provider_id:'B001C7YCM4',name:'宽窄巷子',city:'成都'}]){const r=placeReference(p);t.place_refs[r.id]=r;}t.activities=[{id:'park',place:'amap-'+park.provider_id,day:1,duration:60},{id:'next',place:'amap-B001C7YCM4',day:1,duration:60}];return t;}
test('verified contained POI inserts into park group and keeps both durations',()=>{
 const t=trip(),a={id:'tea',place:'amap-'+tea.provider_id,day:1,duration:45};insertActivity(t,a,tea);
 assert.deepEqual(t.activities.map(a=>a.id),['park','tea','next']);assert.equal(a.parent_activity_id,'park');assert.equal(t.activities[0].duration,60);assert.equal(a.duration,45);assert.equal(activityLabels(t.activities).get('tea'),'1.1');assert.ok(isTrip(t));
 const nearby={...tea,parent_id:undefined};assert.equal(findParentActivity(t,nearby,1),null);assert.equal(findParentActivity(t,tea,2),null);
});
test('split, cross-day or cyclic groups are refused as invalid persisted trips',()=>{
 const t=trip();insertActivity(t,{id:'tea',place:'amap-'+tea.provider_id,day:1,duration:45},tea);
 const split=structuredClone(t);[split.activities[1],split.activities[2]]=[split.activities[2],split.activities[1]];assert.ok(hierarchyErrors(split).length);assert.ok(!isTrip(split));
 const cross=structuredClone(t);cross.activities[1].day=2;assert.ok(!isTrip(cross));
 const cyclic=structuredClone(t);cyclic.activities[0].parent_activity_id='tea';assert.ok(!isTrip(cyclic));
});
