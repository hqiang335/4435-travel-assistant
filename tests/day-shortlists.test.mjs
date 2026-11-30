import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,isTrip,rescheduleTrip} from '../public/demo/trip.js';
import {schedule,validate,costs} from '../public/demo/core.js';
import {dailyCandidates,stayFor,setCandidate,setStay,stopRole,addShelfVisit,returnShelfVisit,dayMapPlaces,nightDate} from '../public/demo/day-shortlists.js';
import {convertSampleTrip} from '../public/demo/trip-entry.js';
function setup(){
  const t=createTrip({city:'杭州',startDate:'2026-12-12',endDate:'2026-12-14'});
  for(const [id,kind] of [['h','酒店'],['g','酒店'],['p','公园'],['m','餐饮']])t.place_refs[id]={id,kind,name:id,city:t.city,provider:'fixture',providerId:null,coordinateSystem:'GCJ-02',cost:null};
  t.activities=[{id:'park',place:'p',day:1,duration:30}];t.favorites=['m'];return t;
}
test('independent nightly spans, overlap protection, checkout and reschedule',()=>{
  const t=setup(), expense=costs(t);
  setStay(t,1,3,'h');assert.deepEqual(stayFor(t,2,'h'),{from:1,to:3,label:'今晚续住'});
  assert.deepEqual(dailyCandidates(t,3,'stay'),['h']);assert.equal(stayFor(t,3,'h').label,'今天退房');
  const keep=structuredClone(t);assert.deepEqual(setStay(t,2,4,'g'),['h']);assert.deepEqual(t,keep);
  setStay(t,2,4,'g',true);assert.equal(t.days[0].overnight_place,'h');
  assert.equal(t.activities.length,1);assert.equal(costs(t).paid,expense.paid);assert.equal(costs(t).estimated,expense.estimated);assert.ok(costs(t).unknown>expense.unknown);
  const shifted=rescheduleTrip(t,'2027-01-31','2027-02-02');
  assert.equal(nightDate(shifted,4),'2027-02-03');assert.equal(stayFor(shifted,2,'g').to,4);
  assert.throws(()=>rescheduleTrip(t,t.days[0].date,t.days[1].date),/住宿/);assert.ok(isTrip(t));
});
test('one hotel can anchor both ends, one pin lists both stops and removes one visit at a time',()=>{
  const t=setup();setCandidate(t,1,'stay','h');setCandidate(t,1,'meal','m');
  const opts={day:1,kind:'stay',id:'h'};
  const from=addShelfVisit(t,{...opts,before:'park'}),back=addShelfVisit(t,opts);
  assert.equal(addShelfVisit(t,opts),null);
  assert.equal(stopRole(t.activities,from),'从酒店出发');assert.equal(stopRole(t.activities,back),'当天终点');
  const meal=addShelfVisit(t,{day:1,kind:'meal',id:'m',before:back.id});assert.equal(meal.duration,0);
  assert.equal(addShelfVisit(t,{day:1,kind:'meal',id:'m'}),null);assert.equal(schedule(t,1).find(a=>a.id===meal.id).end,null);
  assert.deepEqual(validate(t,t),[]);
  const map=()=>dayMapPlaces({rows:t.activities,places:Object.values(t.place_refs),candidates:{stay:dailyCandidates(t,1,'stay')}});
  assert.deepEqual(map().find(p=>p.id==='h').labels,['1','4']);returnShelfVisit(t,back.id);
  assert.equal(map().find(p=>p.id==='h').visits.length,1);returnShelfVisit(t,from.id);
  assert.equal(map().find(p=>p.id==='h').visits.length,0);assert.deepEqual(t.favorites,['m']);
  assert.throws(()=>addShelfVisit(t,{day:1,kind:'meal',id:'m',parent:'park',before:'bad'}));
  meal.locked=true;meal.fixed=900;assert.throws(()=>returnShelfVisit(t,meal.id));
});
test('conversion preserves chosen lodging and identities even for a trip with only candidates',()=>{
  const t=setup();t.activities=[];setStay(t,1,3,'h');setCandidate(t,2,'meal','m');
  const record=id=>({provider_id:id,name:id,city:t.city,city_match:true});
  const next=convertSampleTrip(t,{h:record('BH0001'),m:record('BM0001')},'2027-01-30');
  assert.ok(isTrip(next));assert.equal(next.days[1].overnight_place,'amap-BH0001');assert.deepEqual(next.days[1].candidates.meal,['amap-BM0001']);assert.equal(next.activities.length,0);
});
test('only an evidenced restaurant enters the scenic group and conflicts keep the candidate',()=>{
  const t=setup();
  t.place_refs.p.providerId='PARK001';t.place_refs.m.providerId='MEAL001';
  const parent={provider_id:'PARK001',name:'公园',city:'杭州'}, child={provider_id:'MEAL001',parent_id:'PARK001',city:'杭州'};
  const opts={day:1,id:'m',kind:'meal',parent:'park',records:{p:parent}};
  setCandidate(t,1,'meal','m');
  assert.throws(()=>addShelfVisit(t,{...opts,record:{...child,parent_id:'OTHER'}}),/归属|属于/);
  assert.equal(t.activities.length,1);assert.deepEqual(dailyCandidates(t,1,'meal'),['m']);
  const a=addShelfVisit(t,{...opts,record:child});assert.equal(a.parent_activity_id,'park');
  const original=structuredClone(t);t.activities[0].done=true;t.activities[0].start=540;
  setCandidate(t,1,'stay','h');const proposed=structuredClone(t);
  addShelfVisit(proposed,{day:1,id:'h',kind:'stay',before:'park'});
  assert.ok(validate(proposed,t).some(m=>m.includes('已完成')));assert.equal(t.activities.length,original.activities.length);
});
test('map identities and screen separation leave the underlying coordinates intact',async()=>{
  const {separatePins}=await import('../public/demo/itinerary-map-pin.js');
  const t=setup(),p=t.place_refs.h;const alias={...p,id:'alias',providerId:'BH0001'};
  const items=dayMapPlaces({places:[{...p,providerId:'BH0001'},alias],rows:[{id:'start',place:'h'},{id:'end',place:'alias'}],candidates:{stay:['alias']}});
  assert.equal(items.length,1);assert.deepEqual(items[0].labels,['1','2']);
  const coords=[[40,40],[40,40],[42,40]], original=structuredClone(coords), shifts=separatePins(coords);
  const placed=coords.map(([x,y],i)=>[x+shifts[i][0],y+shifts[i][1]]);
  assert.deepEqual(coords,original);
  for(let i=0;i<placed.length;i++)for(let j=0;j<i;j++)assert.ok(Math.hypot(placed[i][0]-placed[j][0],placed[i][1]-placed[j][1])>=40);
});
test('traffic hints use a known departure station and compare like-for-like walking legs',async()=>{
  const {stationHint,mealDetour}=await import('../public/demo/shortlist-route-hints.js');
  const {rememberPlace}=await import('../public/demo/places-client.js');
  const {rememberRoute}=await import('../public/demo/route-cache.js');
  const t=setup(), loc=(id,lng,category)=>{
    const p={provider_id:id,name:id,city:t.city,city_code:'0571',category,location:{longitude:lng,latitude:30}};
    rememberPlace(p);const ref={...t.place_refs.h,id:'amap-'+id,providerId:id,name:id,kind:category};t.place_refs[ref.id]=ref;return ref.id;
  };
  const h=loc('HOTEL9',120,'酒店'),food=loc('MEAL09',120.015,'餐饮'),station=loc('TRAIN9',120.023,'火车站');
  assert.equal(stationHint(t,1,h),null);t.activities.push({id:'depart',place:station,day:2,duration:15});
  const hint=stationHint(t,1,h);assert.equal(hint.query.mode,'driving');
  rememberRoute(hint.query,{ok:true,alternatives:[{minutes:18}]});
  assert.match(stationHint(t,1,h).text,/驾车约 18 分钟/);
  const detour=mealDetour(t,1,food,h,station);assert.match(detour.text,/直线/);
  detour.queries.forEach((q,i)=>rememberRoute(q,{ok:true,alternatives:[{minutes:[12,10,16][i]}]}));
  assert.match(mealDetour(t,1,food,h,station).text,/绕行约 6 分钟/);
});
test('the hotel and restaurant pickers request provider categories before trimming results',async()=>{
  const {handlePlaceRequest}=await import('../lib/place-service.mjs');
  for(const [kind,expected] of [['stay','100000'],['meal','050000'],['',null]]){
    const url=new URL('https://app.test/api/places/search');url.search=new URLSearchParams({city:'成都',q:'门店',kind});
    let upstream;
    const response=await handlePlaceRequest(new Request(url),{AMAP_WEB_SERVICE_KEY:'test'},async target=>{
      upstream=new URL(target);return Response.json({status:'1',pois:[]});
    });
    assert.equal(response.status,200);assert.equal(upstream.searchParams.get('types'),expected);
    assert.equal(upstream.searchParams.get('offset'),kind?'25':'10');
  }
});
