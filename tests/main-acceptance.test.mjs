import {test} from 'node:test';
import assert from 'node:assert/strict';
import {conversationTrip,records} from './fixtures/conversation-trip.mjs';
import {pendingMeal,detachLegacyMeals,fillPendingMeal} from '../public/demo/pending-meals.js';
import {mergeLocalDraft,constructLocalTrip} from '../lib/local-adjustment.mjs';
import {cachedRoute,rememberRoute,expireRouteCache,clearRouteCache,fetchRoute} from '../public/demo/route-cache.js';
import {readDuration} from '../public/demo/duration-input.js';
import {isTrip,placeReference} from '../public/demo/trip.js';
import {openLibrary,LIBRARY_KEY} from '../public/demo/trip-store.js';
import {proposalControl,recordConversationState} from '../public/demo/conversation-proposal.js';
import {costs} from '../public/demo/core.js';
const query={city:'成都',origin:'104,30',destination:'104.1,30.1',mode:'walking',coordinate_system:'GCJ-02'};
const good={ok:true,status:'ok',alternatives:[{mode:'walking',minutes:12,polylines:[{points:[[104,30],[104.1,30.1]]}]}]};
test('failed refresh and an empty successful HTTP result retain only the matching route',async()=>{
 clearRouteCache();rememberRoute(query,good);expireRouteCache();
 await fetchRoute(query,async()=>Response.json({ok:false,message:'受控503'},{status:503}));
 const saved=cachedRoute(query);assert.equal(saved.refresh_failed,true);assert.equal(saved.alternatives[0].minutes,12);assert.deepEqual(saved.alternatives[0].polylines,good.alternatives[0].polylines);
 assert.equal(cachedRoute({...query,destination:'104.2,30.1'}),null);assert.equal(cachedRoute({...query,mode:'cycling'}),null);
 expireRouteCache();rememberRoute(query,{ok:true,status:'no_route',alternatives:[]});assert.equal(cachedRoute(query).refresh_failed,true);
 expireRouteCache();await fetchRoute(query,async()=>Response.json({...good,alternatives:[{...good.alternatives[0],minutes:15}]}));assert.equal(cachedRoute(query).alternatives[0].minutes,15);assert.ok(!cachedRoute(query).refresh_failed);clearRouteCache();
});
test('hour and minute duration retains 75 minutes and rejects blank, fractional and out of range values',()=>{
 const f=(h,m)=>new Map([['duration_hours',h],['duration_minutes',m]]);
 assert.equal(readDuration(f('1','15')),75);assert.equal(readDuration(f('23','59')),1439);
 for(const [h,m] of [['','30'],['0','0'],['1','60'],['1.5','0'],['24','0']])assert.throws(()=>readDuration(f(h,m)));
});
test('reserve, fill, change duration and remove are independent operations without a second lunch',()=>{
 const base=conversationTrip(),reserve=mergeLocalDraft(null,{day:1,changes:[{action:'reserve',meal:'lunch',after_activity_id:'park',minutes:60}]},base);
 const held=constructLocalTrip(base,reserve),meal=held.activities.find(a=>a.pending_place);assert.ok(isTrip(held));assert.equal(held.activities.length,4);assert.equal(held.activities[0].meal_breaks,undefined);assert.equal(held.place_refs[meal.place].location,undefined);
 held.version++;
 const shop={provider_id:records[3].id,name:records[3].name,city:'成都',typecode:'050100',location:{longitude:104,latitude:30}};
 const draft=mergeLocalDraft(null,{day:1,changes:[{action:'add',key:'selected-lunch',meal:'lunch',new_place_id:shop.provider_id}]},held);
 const filled=constructLocalTrip(held,draft,{[shop.provider_id]:shop});assert.equal(filled.activities.length,4);assert.equal(filled.activities[1].id,meal.id);assert.equal(filled.activities[1].duration,60);assert.ok(!filled.activities.some(a=>a.pending_place));assert.ok(isTrip(filled));
 const edit=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:meal.id,minutes:45}]},held);assert.equal(constructLocalTrip(held,edit).activities.find(a=>a.id===meal.id).duration,45);
 const remove=mergeLocalDraft(null,{day:1,changes:[{action:'remove',activity_id:meal.id}]},held);assert.equal(constructLocalTrip(held,remove).activities.length,3);
});
test('legacy migration preserves chronology, expense links, valid undo and runs once',()=>{
 const trip=conversationTrip();trip.activities[0].meal_breaks=[{meal:'lunch',minutes:60,earliest:720}];const before=structuredClone(trip);
 const converted=detachLegacyMeals(trip);assert.equal(converted.version,trip.version+1);assert.ok(isTrip(converted));assert.equal(converted.activities[1].pending_place,true);assert.deepEqual(converted.paid,trip.paid);assert.equal(detachLegacyMeals(converted),converted);
 const map=new Map([[LIBRARY_KEY,JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{[trip.id]:{state:before,expected:trip.version}}})]]),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const opened=openLibrary(storage);assert.equal(opened.state.version,converted.version);assert.equal(openLibrary(storage).state.version,converted.version);assert.ok(opened.undo);
});
test('manual filling retains the independent activity and its meal period',()=>{
 const trip=conversationTrip(),meal=pendingMeal(trip,{id:'lunch-hold',day:1,meal:'lunch',minutes:50});trip.activities.push(meal);
 const ref=placeReference({provider_id:records[3].id,name:'本地餐馆',city:'成都',typecode:'050100'});trip.place_refs[ref.id]=ref;
 fillPendingMeal(trip,meal.id,ref.id);assert.equal(trip.activities.length,4);assert.equal(meal.duration,50);assert.equal(meal.meal_period,'lunch');assert.ok(isTrip(trip));
});
test('superseded, cancelled and expired previews never expose an accept action',()=>{
 const trip=conversationTrip(),a={id:'a',base_version:trip.version,memory_revision:0,expires_at:Date.now()+10000},b={...a,id:'b'},thread={tripId:trip.id,memory:{revision:0},messages:[{blocks:[{type:'proposal',proposal:a}]},{blocks:[{type:'proposal',proposal:b}]}]};
 recordConversationState(thread,{trip_id:trip.id,pending:{status:'preview',proposal_id:'b'}});assert.equal(proposalControl(thread,trip,a).disabled,true);assert.equal(proposalControl(thread,trip,b).disabled,false);
 assert.equal(proposalControl(thread,trip,{...b,expires_at:1}).refresh,true);recordConversationState(thread,{trip_id:trip.id,pending:{status:'cancelled'}});assert.equal(proposalControl(thread,trip,b).disabled,true);
});
test('every unknown estimate has a day, an explanation and an associated activity',()=>{
 const trip=conversationTrip(),c=costs(trip);assert.equal(c.unknownItems.length,c.unknown);assert.ok(c.unknownItems.every(i=>i.day&&i.id&&i.name&&i.reason));
});
import {moveTripHistory} from '../public/demo/trip-store.js';
import {previewTimetable} from '../lib/discussion-plan.mjs';
test('legacy independent migration keeps multiple undo and redo steps',async()=>{
 const trip=conversationTrip();trip.version=3;trip.activities[0].duration=90;trip.activities[0].meal_breaks=[{meal:'lunch',minutes:60,earliest:720}];
 const prior=structuredClone(trip.activities);prior[0].duration=75;const earliest=structuredClone(prior);earliest[0].duration=60;
 const history={expected:3,past:[{fields:{activities:earliest},remove:[],version:1},{fields:{activities:prior},remove:[],version:2}],future:[]};
 const map=new Map([[LIBRARY_KEY,JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{},histories:{[trip.id]:history}})]]),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const opened=openLibrary(storage);let r=await moveTripHistory(storage,trip.id,'undo',opened.state.version);assert.equal(r.state.activities[0].duration,75);assert.equal(r.state.activities[1].pending_place,true);
 r=await moveTripHistory(storage,trip.id,'undo',r.state.version);assert.equal(r.state.activities[0].duration,60);r=await moveTripHistory(storage,trip.id,'redo',r.state.version);assert.equal(r.state.activities[0].duration,75);
});
test('a pending lunch can move with a planning patch, retaining one meal',()=>{
 const base=conversationTrip();base.activities.splice(1,0,pendingMeal(base,{id:'hold',day:1,meal:'lunch',minutes:60}));
 const draft=mergeLocalDraft(null,{day:1,changes:[{action:'reserve',meal:'lunch',after_activity_id:'lanes',minutes:45}]},base),next=constructLocalTrip(base,draft);
 assert.deepEqual(next.activities.map(a=>a.id),['park','lanes','hold','museum']);assert.equal(next.activities[2].duration,45);
});
test('unknown meal connections never print null minutes in the preview table',()=>{
 const table=previewTimetable({after:[{name:'午餐待定',time:'12:00–13:00',duration:60,leg:{minutes:null,label:'待选店'}}]});assert.doesNotMatch(table,/null/);assert.match(table,/接驳.*核验/);
});
import {confirmMealChanges} from '../lib/local-adjustment.mjs';
for(const fill of [true,false])test(fill?'semantic meal selection fills a placeholder even when the main model omitted meal':'an explicitly additional snack does not consume the existing lunch',async()=>{
 const trip=conversationTrip();trip.activities.splice(1,0,pendingMeal(trip,{id:'hold',day:1,meal:'lunch',minutes:60}));
 const shop={provider_id:'BREALMEAL1',name:'本地餐馆',city:'成都',typecode:'050100',location:{longitude:104,latitude:30}},patch={day:1,changes:[{action:'add',key:'chosen',new_place_id:shop.provider_id,before_activity_id:'lanes',minutes:60}]},draft=mergeLocalDraft(null,patch,trip);
 await confirmMealChanges(trip,draft,patch,{question:fill?'我要去本地餐馆，宽窄之前一小时，给预览':'另外加一顿下午茶，午餐待定保持',memory:{history:[]}}, {model:async()=>({reserve:[],select:[],additional_meal_quote:fill?null:'另外加一顿下午茶'})},new Map(),[shop]);
 const next=constructLocalTrip(trip,draft,{[shop.provider_id]:shop});assert.equal(next.activities.filter(a=>a.visit_kind==='meal').length,fill?1:2);assert.equal(next.activities.some(a=>a.pending_place),!fill);
});
import {schedule} from '../public/demo/core.js';
test('an existing recovery-site trip with a blank departure opens without inventing 09:00',()=>{
 const trip=conversationTrip();trip.days[0].start=null;assert.equal(isTrip(trip),true);
 const map=new Map([[LIBRARY_KEY,JSON.stringify({schema:1,active_id:trip.id,trips:{[trip.id]:trip},undos:{}})]]),storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 const opened=openLibrary(storage);assert.equal(opened.state.days[0].start,null);assert.equal(schedule(opened.state,1)[0].start,null);
});
test('an unrelated coffee stop does not consume an unresolved lunch',async()=>{
 const trip=conversationTrip();trip.activities.splice(1,0,pendingMeal(trip,{id:'hold',day:1,meal:'lunch',minutes:60}));const shop={provider_id:'BCOFFEE001',name:'咖啡馆',city:'成都',typecode:'050500',kind:'cafe',location:{longitude:104,latitude:30}},patch={day:1,changes:[{action:'add',key:'coffee',new_place_id:shop.provider_id,before_activity_id:'park',minutes:20}]},draft=mergeLocalDraft(null,patch,trip);
 await confirmMealChanges(trip,draft,patch,{question:'去咖啡馆坐20分钟',memory:{history:[]}}, {model:async()=>{throw Error('No lunch-selection interpretation needed');}},new Map(),[shop]);
 const next=constructLocalTrip(trip,draft,{[shop.provider_id]:shop});assert.equal(next.activities.find(a=>a.id==='hold').pending_place,true);assert.equal(next.activities.find(a=>a.id==='local-coffee').duration,20);
});
