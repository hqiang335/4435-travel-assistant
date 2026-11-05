import test from 'node:test';import assert from 'node:assert/strict';import {config,upstream,handleMapRequest} from '../lib/map-service.mjs';
const env={AMAP_JS_KEY:'public-test-key',AMAP_SECURITY_JS_CODE:'secret-test-code'};
test('browser config never includes the security code',()=>{assert.equal(config(env).enabled,true);assert.ok(!JSON.stringify(config(env)).includes('secret-test-code'));assert.equal(config({}).enabled,false)});
test('proxy limits upstream destination and overrides credentials',()=>{const r=upstream(new Request('https://demo.test/_AMapService/v3/place/detail?id=B001C7X8QA&key=wrong&jscode=wrong'),env);assert.equal(r.url.hostname,'restapi.amap.com');assert.equal(r.url.searchParams.get('key'),env.AMAP_JS_KEY);assert.equal(r.url.searchParams.get('jscode'),env.AMAP_SECURITY_JS_CODE);assert.equal(upstream(new Request('https://demo.test/_AMapService/https://bad.test'),env).error,404)});
test('cross-site access and unconfigured proxy do not reach provider',()=>{assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/place/detail',{headers:{'Sec-Fetch-Site':'cross-site'}}),env).error,403);assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/place/detail'),{}).error,503)});
test('edge proxy uses supported manual redirects and never follows a provider redirect',async()=>{
 const request=new Request('https://demo.test/_AMapService/v3/place/detail?id=B001C7X8QA');
 const response=await handleMapRequest(request,env,async(url,options)=>{assert.equal(typeof url,'string');assert.equal(options.redirect,'manual');return Response.json({status:'1'})});
 assert.equal(response.status,200);assert.equal(response.headers.get('Cache-Control'),'no-store');
 const redirected=await handleMapRequest(request,env,async()=>new Response(null,{status:302,headers:{Location:'https://different.example'}}));
 assert.equal(redirected.status,502);assert.equal(redirected.headers.get('Location'),null);assert.deepEqual(await redirected.json(),{error:'MAP_PROVIDER_UNAVAILABLE'});
});
test('validated SDK JSONP has executable JavaScript MIME type with nosniff',async()=>{
 const request=new Request('https://demo.test/_AMapService/v3/place/detail?id=B001C7X8QA&callback=demoCallback');
 const response=await handleMapRequest(request,env,async()=>new Response('demoCallback({"status":"1"})',{headers:{'Content-Type':'application/json'}}));
 assert.match(response.headers.get('Content-Type'),/^application\/javascript/);assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
 assert.equal(await response.text(),'demoCallback({"status":"1"})');
 assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/place/detail?id=B001C7X8QA&callback=alert(1)'),env).error,400);
});
test('SDK initialization log uses the fixed provider proxy and retains JSONP and credential checks',async()=>{
 const request=new Request('https://demo.test/_AMapService/v3/log/init?eventId=resource.load&callback=sdkLogDone&key=client-override&jscode=client-override');
 const response=await handleMapRequest(request,env,async url=>{
  const destination=new URL(url);
  assert.equal(destination.origin,'https://restapi.amap.com');assert.equal(destination.pathname,'/v3/log/init');
  assert.equal(destination.searchParams.get('eventId'),'resource.load');
  assert.equal(destination.searchParams.get('key'),env.AMAP_JS_KEY);assert.equal(destination.searchParams.get('jscode'),env.AMAP_SECURITY_JS_CODE);
  return new Response('sdkLogDone({"status":"1"})');
 });
 assert.equal(response.status,200);assert.match(response.headers.get('Content-Type'),/^application\/javascript/);
 assert.equal(response.headers.get('Cache-Control'),'no-store');assert.ok(!(await response.text()).includes(env.AMAP_SECURITY_JS_CODE));
 assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/log/other'),env).error,404);
 assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/log/init?callback=alert(1)'),env).error,400);
 assert.equal(upstream(new Request('https://demo.test/_AMapService/v3/log/init',{headers:{'Sec-Fetch-Site':'cross-site'}}),env).error,403);
});
