import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocationController,usableLocation} from '../public/demo/current-location.js';
import {requestAssistantWithLocation} from '../public/demo/location-request.js';
import {proposalControl,proposalTiming,watchProposalClock} from '../public/demo/proposal-state.js';
import {privateLocationBlocks,locationRoute} from '../public/demo/location-routes.js';
import {resolveLocation} from '../lib/location-service.mjs';
const pause=()=>new Promise(r=>setTimeout(r,0));
const point={longitude:120.155,latitude:30.274,coordinate_system:'GCJ-02',accuracy:12,captured_at:Date.now(),source:'manual'};
function setup(convert=async()=>({...point})){
 let tick=Date.now(),success,error,started=0;const timers=new Map();let id=0;
 const controller=createLocationController({now:()=>tick,visibility:{hidden:false},setTimer:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearTimer:id=>timers.delete(id),geolocation:{watchPosition(a,b){success=a;error=b;return ++started;},clearWatch(){}},convert});
 return {controller,timers,advance:ms=>tick+=ms,started:()=>started,position:(coords={})=>success({coords:{accuracy:12,...coords},timestamp:tick}),error:e=>error(e)};
}
test('manual center remains usable after two minutes, including server validation; failed device switch keeps it',async()=>{
 const f=setup();f.controller.manual(point);f.advance(180001);assert.equal(f.controller.snapshot().source,'manual');assert.equal(f.started(),0);
 const initial=f.controller.snapshot();const switching=f.controller.start();f.error({code:3});await assert.rejects(switching);assert.deepEqual(f.controller.snapshot(),initial);assert.equal(f.controller.get().enabled,false);assert.equal(f.timers.size,0);
 const old={...point,captured_at:Date.now()-3600000};assert.equal(usableLocation(old),true);
 const resolved=await resolveLocation(old,{AMAP_WEB_SERVICE_KEY:'test'},async()=>Response.json({status:'1',regeocode:{addressComponent:{city:'杭州市'}}}));assert.equal(resolved.source,'manual');
 await assert.rejects(resolveLocation({...old,source:'device'},{},()=>{}),/过期/);f.controller.dispose();
});
test('update timeout retains fresh fix, retries once, rejects expired fix and cannot revive after stop',async()=>{
 const f=setup(),first=f.controller.start();f.position();await first;const captured=f.controller.snapshot();
 f.error({code:3});assert.deepEqual(f.controller.snapshot(),captured);assert.match(f.controller.get().message,/上次位置/);
 const retry=[...f.timers.values()].find(t=>t.ms===1500);assert.ok(retry);retry.fn();assert.equal(f.started(),2);f.error({code:3});await pause();assert.equal([...f.timers.values()].filter(t=>t.ms===1500).length,0);
 f.advance(120001);assert.equal(f.controller.snapshot(),null);f.controller.stop();f.position();await pause();assert.equal(f.controller.snapshot(),null);
 const diagnostics=JSON.stringify(f.controller.diagnostics());assert.equal(diagnostics.includes('longitude'),false);assert.equal(diagnostics.includes(String(point.longitude)),false);f.controller.dispose();
});
test('permission denial never retries automatically',async()=>{const f=setup(),p=f.controller.start();f.error({code:1});await assert.rejects(p);assert.equal(f.timers.size,0);f.controller.dispose();});
test('permission revoked after success clears device snapshot and leaves a visible recoverable error',async()=>{const f=setup(),p=f.controller.start();f.position();await p;f.error({code:1});assert.equal(f.controller.snapshot(),null);assert.equal(f.controller.get().phase,'error');assert.equal(f.controller.get().enabled,false);assert.match(f.controller.get().message,/权限/);assert.equal(f.timers.size,0);f.controller.dispose();});
test('a natural question internally obtains one frozen snapshot; ordinary first request has no coordinates or rendered denial',async()=>{
 let current={...point};const sent=[],visible=[];
 const location={availability:()=>({available:true,source:current.source,age_ms:1}),snapshot:()=>({...current})};
 const fetcher=async(url,opts)=>{const input=JSON.parse(opts.body);sent.push(input);if(sent.length===1)return Response.json({ok:true,needs_location:true,blocks:[],evidence_session:'session',conversation_state:{entities:[]}});current={...current,longitude:121};return Response.json({ok:true,answer:'推荐两家',blocks:[]});};
 const r=await requestAssistantWithLocation({question:'按我的位置推荐咖啡馆'}, {location,fetcher,onEvent:e=>visible.push(e)});
 assert.equal(sent.length,2);assert.equal(sent[0].location_context,undefined);assert.equal(JSON.stringify(sent[0]).includes(String(point.longitude)),false);assert.equal(sent[1].location_context.longitude,point.longitude);assert.equal(r.answer,'推荐两家');assert.equal(visible.length,0);
});
test('no usable point requests selection once; stop during internal transfer sends no second request',async()=>{
 let calls=0;const missing={availability:()=>({available:false}),snapshot:()=>null},fetcher=async()=>{calls++;return Response.json({ok:true,needs_location:true,blocks:[]});};
 const r=await requestAssistantWithLocation({question:'附近'}, {location:missing,fetcher});assert.equal(r.blocks[0].type,'location_request');assert.equal(calls,1);
 const abort=new AbortController();await assert.rejects(requestAssistantWithLocation({question:'附近'}, {signal:abort.signal,location:{availability:()=>({available:true}),snapshot:()=>({...point})},fetcher:async()=>{abort.abort();return Response.json({ok:true,needs_location:true,blocks:[]});}}),{name:'AbortError'});
});
test('expiry clock restarts after BFCache return and synchronizes focus/visibility; cancelled preview stays disabled',()=>{
 const page=new EventTarget(),visibility=new EventTarget(),timers=new Map();let n=0,count=0;
 const dispose=watchProposalClock(()=>count++,{page,visibility,setTimer:fn=>{timers.set(++n,fn);return n;},clearTimer:id=>timers.delete(id)});
 assert.equal(timers.size,1);page.dispatchEvent(new Event('pagehide'));assert.equal(timers.size,0);page.dispatchEvent(new Event('pageshow'));assert.equal(timers.size,1);page.dispatchEvent(new Event('pageshow'));assert.equal(timers.size,1);page.dispatchEvent(new Event('focus'));visibility.dispatchEvent(new Event('visibilitychange'));assert.ok(count>=5);
 const p={id:'p',base_version:1,expires_at:300000};assert.match(proposalTiming(p,300001),/已过期/);assert.equal(proposalControl({},p,{pending:{status:'cancelled'},now:300001}).disabled,true);dispose();assert.equal(timers.size,0);
});
test('opaque location revision follows manual changes and source switches, without exposing coordinates',async()=>{
 const f=setup();f.controller.manual(point);const first=f.controller.availability();f.controller.follow();f.controller.unfollow();assert.equal(f.controller.availability().revision,first.revision);
 f.controller.manual({...point,longitude:121});const second=f.controller.availability();assert.notEqual(second.revision,first.revision);assert.equal(JSON.stringify(second).includes('longitude'),false);assert.deepEqual(Object.keys(second).sort(),['age_ms','available','revision','source']);
 const p=f.controller.start();f.position();await p;assert.notEqual(f.controller.availability().revision,second.revision);assert.equal(f.controller.availability().source,'device');f.controller.stop();assert.equal(f.controller.availability().available,false);f.controller.dispose();
});
test('fresh device samples update age without inventing movement; changed coordinates advance the revision',async()=>{
 const f=setup(async raw=>({longitude:raw.coords.longitude,latitude:raw.coords.latitude})),p=f.controller.start();f.position({longitude:120,latitude:30});await p;const first=f.controller.availability().revision;
 f.advance(2000);f.position({longitude:120,latitude:30});await pause();assert.equal(f.controller.availability().revision,first);assert.equal(f.controller.availability().age_ms,0);
 f.position({longitude:120.001,latitude:30.002});await pause();assert.notEqual(f.controller.availability().revision,first);assert.equal(f.controller.snapshot().longitude,120.001);f.controller.dispose();
});
test('new query takes the latest device revision; transfer freezes its snapshot even if another update arrives',async()=>{
 let current={...point,source:'device'},revision='A';const sent=[];
 const location={availability:()=>({available:true,source:current.source,revision,age_ms:1}),snapshot:()=>({...current})};
 await requestAssistantWithLocation({question:'再找附近'}, {location,fetcher:async(url,opts)=>{const body=JSON.parse(opts.body);sent.push(body);if(sent.length===1){current={...current,longitude:121};revision='B';return Response.json({ok:true,needs_location:true,blocks:[]});}current={...current,longitude:122};revision='C';return Response.json({ok:true,answer:'B点附近',blocks:[]});}});
 assert.equal(sent[0].location_context,undefined);assert.equal(sent[1].location_status.revision,'B');assert.equal(sent[1].location_context.longitude,121);
});
test('re-querying the same timestamp and destination cannot replace a historical route snapshot',()=>{
 const route=id=>({type:'route',from:{origin_type:'current_location',snapshot_id:id,captured_at:123,location:{longitude:120,latitude:30}},to:{provider_id:'B00001'},route:{mode:'walking',minutes:id==='old'?5:9,steps:[],polylines:[]}});
 const [old]=privateLocationBlocks([route('old')]);const [fresh]=privateLocationBlocks([route('new')]);assert.notEqual(old.location_route_ref,fresh.location_route_ref);assert.equal(locationRoute(old).route.minutes,5);assert.equal(locationRoute(fresh).route.minutes,9);
});
