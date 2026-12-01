import test from 'node:test';
import assert from 'node:assert/strict';
import {newThread,memoryContext} from '../public/demo/assistant-memory.js';
import {applyPreferenceTurn,effectivePreferences,preferenceAnswer} from '../public/demo/preference-records.js';
import {validatePreferenceIntent} from '../lib/travel-preference-intent.mjs';
import {containsClock,preferredStarts,readStartPreferences} from '../lib/preference-start-time.mjs';
import {planAcrossDays,validateAcrossDays} from '../lib/multi-day-planner.mjs';
import {createTrip} from '../public/demo/trip.js';
const trip=createTrip({city:'苏州',startDate:'2026-12-10',endDate:'2026-12-11'});
const mixed='我平时坐公交，这趟每天十点半以后出门。';
const ops=[{action:'save',scope:'global',text:'平时坐公交',quote:'平时坐公交',key:'transport',value:'公交'},
  {action:'save',scope:'trip',text:'这趟每天十点半以后出门',quote:'这趟每天十点半以后出门',key:'day_start',value:630}];
const input={question:mixed,items:[],day:1,days:2};
test('saving an isolated budget cannot consume a compound itinerary edit',()=>{
  const text='把景点换成之前讨论的顺序，草堂后新增午饭，每餐人均上限120元。一次给我预览。';
  const entry={action:'save',scope:'trip',text:'每餐人均上限120元',quote:'每餐人均上限120元',key:'dining_budget',value:120,amount_scope:'per_person'};
  const decision=validatePreferenceIntent({...input,question:text},{mode:'manage',operations:[entry]});
  assert.equal(decision.mode,'answer');assert.equal(decision.operations[0].value,120);
  assert.equal(validatePreferenceIntent({...input,question:entry.text},{mode:'manage',operations:[entry]}).mode,'manage');
});
test('semantic changes keep atomic evidence, independent scopes and idempotent message receipts',()=>{
  const thread=newThread({trip,day:1}),msg={id:'u1',role:'user',content:mixed};thread.messages.push(msg);
  const result=validatePreferenceIntent(input,{mode:'manage',operations:ops});
  const receipt=applyPreferenceTurn(thread,msg,result);
  assert.deepEqual(thread.memory.items.map(r=>r.scope),[{type:'global'},{type:'trip',trip_id:trip.id}]);
  assert.equal(thread.memory.items[0].original,'平时坐公交');
  assert.equal(thread.memory.items[0].text.includes('十点半'),false);
  assert.deepEqual(applyPreferenceTurn(thread,msg,result),receipt);assert.equal(thread.memory.items.length,2);
  assert.match(preferenceAnswer(receipt,thread.memory.items),/已记入「本次行程要求」/);
});
test('an exception cannot retire the opposite scope and independent dislikes continue to apply',()=>{
  const existing={id:'profile',scope:'global',key:'transport',text:'通常坐公交'};
  const result=validatePreferenceIntent({...input,items:[existing],question:'这次打车'},{mode:'manage',operations:[
    {action:'save',target:'profile',scope:'trip',key:'transport',text:'这次打车',quote:'这次打车',value:'打车'}]});
  assert.equal(result.operations[0].target,undefined);
  const glob={key:'transport',scope:{type:'global'},active:true};
  const loc={key:'transport',scope:{type:'trip',trip_id:trip.id},active:true};
  const food=[{key:'exclude_food',scope:{type:'global'}},{key:'exclude_food',scope:{type:'trip',trip_id:trip.id}}];
  assert.deepEqual(effectivePreferences([glob,loc,...food]),[loc,...food]);
  loc.active=false;assert.deepEqual(effectivePreferences([glob,loc,...food]),[glob,...food]);
});
test('unguessable IDs, precise current-message quotes, scope and evidenced clock are checked before writing',()=>{
  const plan=op=>validatePreferenceIntent(input,{mode:'manage',operations:[op]});
  assert.throws(()=>plan({...ops[1],quote:'好朋友爱登山'}),/原话/);
  assert.throws(()=>plan({...ops[1],value:510}),/时间/);
  assert.throws(()=>plan({...ops[1],day:3}),/范围/);
  assert.throws(()=>plan({action:'forget',target:'other-trip',quote:'坐公交'}),/对象/);
  assert.deepEqual(validatePreferenceIntent(input,{mode:'answer',operations:[]}).operations,[]);
});
test('manual texts require semantic selection and evidence, with day, trip and global precedence',()=>{
  assert.equal(containsClock('上午十点半以后再出发',630),true);
  assert.equal(containsClock('晚餐十九点',420),false);
  const global={id:'long',key:'day_start',text:'每天 09:30 后出门',value:570,scope:{type:'global'}};
  const local={id:'local',key:'preference',text:'这趟 10:30 以后才出门',scope:{type:'trip',trip_id:trip.id}};
  const day={id:'day2',key:'day_start',text:'第二天上午十一点出门',value:660,scope:{type:'day',trip_id:trip.id,day:2}};
  const meal={id:'meal',key:'preference',text:'午饭12:30',scope:{type:'trip',trip_id:trip.id}};
  assert.deepEqual(preferredStarts(trip,[1,2],[global,local,meal,day],[{id:'local',minutes:630}]),[{day:1,start:630},{day:2,start:660}]);
  assert.deepEqual(preferredStarts(trip,[1],[local],[{id:'local',minutes:675}]),[]);
  assert.deepEqual(preferredStarts(trip,[1],[meal],[]),[]);
});
test('manual departure and meal at the same clock are interpreted individually and checked against their source',async()=>{
  const items=[
    {id:'departure',key:'preference',text:'第二天十点半以后再出发',scope:{type:'trip'}},
    {id:'meal',key:'preference',text:'每天上午十点半吃早午餐',scope:{type:'trip'}},
  ];
  const read=rows=>readStartPreferences(items,[1,2],'统筹两天',{model:async(role,input)=>{
    assert.equal(role,'planning_start_preferences');
    assert.deepEqual(input.rows.map(r=>r.clock_options),[[630],[630]]);
    return {rows};
  }});
  const meal={ref:2,starts:[]};
  assert.deepEqual(await read([{ref:1,starts:[{day:2,minutes:630}]},meal]),[{id:'departure',day:2,minutes:630}]);
  await assert.rejects(read([{ref:1,starts:[{day:2,minutes:600}]},meal]),/未核实/);
  await assert.rejects(read([meal]),/未核实/);
});
test('saved start conditions allow precisely the reviewed day window and surface locked reservation conflicts',async()=>{
  const base=structuredClone(trip),next=structuredClone(trip);
  next.days[0].start=630;
  assert.deepEqual(validateAcrossDays(base,next,[1,2],[],{starts:[{day:1,start:630}]}),[]);
  next.days[1].start=480;assert.ok(validateAcrossDays(base,next,[1,2],[],{starts:[{day:1,start:630}]}).length);
  base.place_refs.p={name:'预约展馆'};base.activities.push({id:'v',day:1,place:'p',locked:true,fixed:570,duration:60});
  const item={id:'r',key:'day_start',value:630,text:'10:30 后出发',scope:{type:'trip',trip_id:base.id}};
  const result=await planAcrossDays({trip:base,memory:{items:[item]}},{},{},{},{});
  assert.match(result.answer,/预约展馆.*固定时段.*冲突/);assert.deepEqual(result.blocks,[]);
  assert.equal(base.days[0].start,540);assert.equal(base.activities[0].fixed,570);
});
test('retired sources and mixed older replies cannot re-enter planning context after correction',()=>{
  const thread=newThread({trip,day:1}),old={id:'user1',role:'user',content:mixed};thread.messages.push(old);
  applyPreferenceTurn(thread,old,{mode:'manage',operations:ops});thread.messages.push({role:'assistant',content:'原先从十点半出门'});
  const msg={id:'u2',role:'user',content:'改到十一点以后出发'};thread.messages.push(msg);
  const op={...ops[1],target:thread.memory.items[1].id,text:msg.content,quote:msg.content,value:660};
  applyPreferenceTurn(thread,msg,{mode:'manage',operations:[op]});
  const context=memoryContext(thread);
  assert.ok(context.items.some(i=>i.key==='transport'));
  assert.ok(!JSON.stringify(context.history).includes('十点半'));
  assert.equal(context.items.find(i=>i.key==='day_start').value,660);
});
