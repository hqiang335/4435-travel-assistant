import test from 'node:test';import assert from 'node:assert/strict';
import {createLocationController,usableLocation} from '../public/demo/current-location.js';
import {proposalControl,syncProposalControls} from '../public/demo/proposal-state.js';
import {privateLocationBlocks,locationRoute} from '../public/demo/location-routes.js';
import {convertLocation,resolveLocation,handleLocationRequest} from '../lib/location-service.mjs';
const pause=()=>new Promise(r=>setTimeout(r,0));
function fixture(convert=async()=>({longitude:104.1,latitude:30.6})){
 let success,error,cleared=[];const events=new EventTarget();events.hidden=false;
 const controller=createLocationController({geolocation:{watchPosition(a,b){success=a;error=b;return 7;},clearWatch(id){cleared.push(id);}},convert,visibility:events});
 return {controller,events,cleared,position:(accuracy=12)=>success({coords:{longitude:104,latitude:30,accuracy},timestamp:Date.now()}),error:e=>error(e)};
}
test('location converts once, follows without changing zoom, pauses and resumes only in foreground',async()=>{
 let conversions=0;const f=fixture(async()=>{conversions++;return {longitude:104.1,latitude:30.6};}),p=f.controller.start();
 f.position();await p;assert.equal(conversions,1);assert.equal(f.controller.snapshot().coordinate_system,'GCJ-02');assert.equal(f.controller.get().following,true);
 f.controller.unfollow();f.position();await pause();assert.equal(f.controller.get().following,false);f.controller.follow();assert.equal(f.controller.get().following,true);
 f.events.hidden=true;f.events.dispatchEvent(new Event('visibilitychange'));assert.equal(f.controller.get().phase,'paused');assert.ok(f.cleared.includes(7));
 f.events.hidden=false;f.events.dispatchEvent(new Event('visibilitychange'));assert.equal(f.controller.get().phase,'locating');f.position();await pause();assert.equal(f.controller.get().phase,'ready');f.controller.dispose();
});
test('denial, timeout and conversion failure end loading and retain manual recovery',async()=>{
 for(const e of [{code:1},{code:3},{message:'服务不可用'}]){const f=fixture();const p=f.controller.start();f.error(e);await assert.rejects(p);assert.equal(f.controller.get().phase,'error');assert.equal(f.controller.get().following,false);assert.ok(f.cleared.includes(7));const selected=f.controller.manual({longitude:120,latitude:30});assert.equal(selected.source,'manual');assert.equal(selected.longitude,120);f.controller.dispose();}
 const f=fixture(async()=>{throw Error('转换失败');}),p=f.controller.start();f.position();await assert.rejects(p,/转换失败/);f.controller.dispose();
});
test('conversion coalesces frequent samples without starvation; stop discards late results',async()=>{
 const pending=[];const f=fixture(()=>new Promise(resolve=>pending.push(resolve))),p=f.controller.start();f.position();f.position();f.position();assert.equal(pending.length,1);
 pending[0]({longitude:120,latitude:30});await p;await pause();assert.equal(pending.length,2);pending[1]({longitude:121,latitude:31});await pause();assert.equal(f.controller.snapshot().longitude,121);
 f.position();f.controller.stop();pending[2]({longitude:122,latitude:32});await pause();assert.equal(f.controller.snapshot(),null);assert.equal(f.controller.get().enabled,false);f.position();assert.equal(pending.length,3);f.controller.dispose();
});
test('location validity rejects stale, future, unconverted and very inaccurate positions',()=>{
 const p={longitude:120,latitude:30,accuracy:10,captured_at:1000000,coordinate_system:'GCJ-02'};assert.equal(usableLocation(p,1000000),true);
 for(const change of [{captured_at:1},{captured_at:1020000},{coordinate_system:'WGS84'},{accuracy:6000},{longitude:190}])assert.equal(usableLocation({...p,...change},1000000),false);
});
test('stream completion reconciles the actual DOM controls; old/cancelled/expired/version-changed states remain correct',()=>{
 const proposal={id:'p',base_version:1,expires_at:2000},message={id:'m',blocks:[{type:'proposal',proposal}]},button={dataset:{assistantAccept:'p'},disabled:true};const root={querySelectorAll:()=>[button]},thread={messages:[message],conversation_state:{pending_change:{status:'preview',proposal_id:'p'}}};
 syncProposalControls(root,thread,{trip:{version:1},busy:true,now:1000});assert.equal(button.disabled,true);
 for(const reason of ['success','stop','error']){syncProposalControls(root,thread,{trip:{version:1},busy:false,now:1000});assert.equal(button.disabled,false,reason);assert.equal(button.textContent,'接受并更新行程');}
 assert.equal(proposalControl(message,proposal,{now:2100}).refresh,true);
 assert.equal(proposalControl(message,proposal,{trip:{version:2}}).disabled,true);
 assert.match(proposalControl(message,proposal,{pending:{status:'cancelled'}}).label,/取消/);
 assert.match(proposalControl(message,proposal,{pending:{status:'preview',proposal_id:'other'}}).label,/更新的预览/);
 assert.equal(proposalControl({...message,partial:true},proposal,{now:1000}).disabled,true);
});
test('precise location route never persists coordinates, navigation URL, geometry or roadside instructions',()=>{
 const raw={type:'route',from:{name:'查询时的位置',origin_type:'current_location',captured_at:1,city:'杭州',location:{longitude:120.123456,latitude:30.654321}},to:{provider_id:'B00001',name:'公开店铺'},route:{mode:'walking',minutes:9,steps:[{instruction:'从私人地址出发'}],polylines:[{points:[[120.123456,30.654321],[120,30]]}]},navigation_url:'https://uri.amap.com/navigation?from=120.123456,30.654321'};
 const [saved]=privateLocationBlocks([raw]);const text=JSON.stringify(saved);for(const term of ['120.123456','30.654321','私人地址','https://uri.amap.com'])assert.equal(text.includes(term),false);
 assert.deepEqual(locationRoute(saved),raw);assert.equal(saved.route.minutes,9);assert.deepEqual(privateLocationBlocks([saved]),[saved]);
});
test('coordinate conversion and reverse geocoding use actual fixed upstream and validate inputs',async()=>{
 let calls=[];const fetcher=async url=>{calls.push(new URL(url));return Response.json(url.pathname.includes('convert')?{status:'1',locations:'120.1,30.1'}:{status:'1',regeocode:{addressComponent:{city:'杭州市',citycode:'0571'}}});};
 const env={AMAP_WEB_SERVICE_KEY:'test'};const converted=await convertLocation({longitude:120,latitude:30},env,fetcher);assert.equal(converted.longitude,120.1);assert.equal(calls[0].searchParams.get('coordsys'),'gps');
 const p=await resolveLocation({...converted,accuracy:10,captured_at:Date.now(),source:'device'},env,fetcher);assert.equal(p.city,'杭州市');assert.equal(calls[1].pathname,'/v3/geocode/regeo');
 await assert.rejects(resolveLocation({...converted,accuracy:10,captured_at:1,source:'device'},env,fetcher),/过期/);
 const response=await handleLocationRequest(new Request('https://test/api/location/convert',{method:'POST',headers:{Origin:'https://elsewhere'},body:'{}'}),env);assert.equal(response.status,403);
});
