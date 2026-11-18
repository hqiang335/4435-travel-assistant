import test from 'node:test';
import assert from 'node:assert/strict';
import {durationRequest,requestedMode,isEditRequest} from '../lib/assistant-intent.mjs';
import {withoutLocks} from '../public/demo/activity-policy.js';
import {discussionChoices,sameScope} from '../public/demo/assistant-scope.js';
import {sameEndpoint,routeModes} from '../public/demo/assistant-navigation.js';
import {initial,schedule} from '../public/demo/core.js';
import {makeArrangement} from '../public/demo/arrangements.js';
import {openLibrary,writeSavedTrip} from '../public/demo/trip-store.js';
test('relative, absolute and mixed duration phrases retain their distinct meaning',()=>{
 for(const [q,relative,minutes,delta] of [['多停留1小时',true,60,60],['少停留十五分钟',true,15,-15],['改为一个半小时',false,90,90],['改成1小时30分钟',false,90,90],['再待半小时',true,30,30],['缩短20分钟',true,20,-20]]){
  const r=durationRequest(q);assert.ok(r,q);assert.deepEqual(r,{relative,minutes,delta},q);
 }
 assert.equal(durationRequest('怎么到这家酒店'),null);
 assert.equal(isEditRequest('推荐两家咖啡馆，不修改行程'),false);
 assert.equal(isEditRequest('不替换地点，只修改停留时长'),true);
});
test('explicit transport modes and identical endpoint guard',()=>{
 for(const [question,mode] of [['打车过去','driving'],['骑行过去','cycling'],['地铁怎么走','subway'],['公交怎么走','transit'],['步行过去','walking']])assert.equal(requestedMode(question),mode);
 assert.equal(requestedMode('怎么过去'),null);assert.equal(routeModes.length,4);
 assert.equal(sameEndpoint({provider_id:'A'},{provider_id:'A'}),true);
 assert.equal(sameEndpoint({provider_id:'A',location:{longitude:1,latitude:2}},{provider_id:'B',location:{longitude:1,latitude:2}}),true);
 assert.equal(sameEndpoint(null,{provider_id:'B'}),false);
});
test('old locks normalize without changing times or ledger, including an old undo',()=>{
 const base=initial(),before=schedule(base,1).map(a=>[a.start,a.end]),s=withoutLocks(base);
 assert.deepEqual(schedule(s,1).map(a=>[a.start,a.end]),before);assert.deepEqual(s.paid,base.paid);assert.deepEqual(withoutLocks(s),s);
 const hotel=s.activities[5];Object.assign(hotel,makeArrangement('hotel',1080,1100,undefined,'旧备注'));hotel.planned_start=hotel.fixed;
 const entries=new Map(),storage={getItem:k=>entries.get(k)||null,setItem:(k,v)=>entries.set(k,v)};
 writeSavedTrip(storage,s,{state:base,expected:s.version},null);
 const loaded=openLibrary(storage);assert.equal(loaded.state.activities[5].planned_start,undefined);assert.ok(loaded.undo.state.activities.every(a=>!a.locked));
});
test('discussion choices retain repeated visits as distinct day/activity scopes',()=>{
 const s=initial();s.activities.push({...s.activities[1],id:'again',day:2});
 const c=discussionChoices(s),park=c.filter(x=>x.scope.place_id===s.place_refs.park.providerId);
 assert.equal(park.length,2);assert.equal(sameScope(park[0].scope,park[1].scope),false);
});
