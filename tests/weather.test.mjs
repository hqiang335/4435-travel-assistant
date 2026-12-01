import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { createWeatherService, normalizeWeather, weatherToken } from '../lib/weather-service.mjs';
import { gcjToWgs } from '../lib/weather-coordinates.mjs';
import { createWeatherClient, relevantHours, weatherModel, weatherPanel, weatherButton } from '../public/demo/weather.js';
const pair=generateKeyPairSync('ed25519',{privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const env={QWEATHER_API_HOST:'test.qweatherapi.com',QWEATHER_DEVELOPER_ID:'Q_TEST',QWEATHER_PROJECT_ID:'PROJECT',QWEATHER_CREDENTIAL_ID:'CREDENTIAL',QWEATHER_PRIVATE_KEY:pair.privateKey,AMAP_WEB_SERVICE_KEY:'test-only'};
const now=Date.parse('2026-11-13T04:00:00Z');
const row=(time,extra={})=>({forecastTime:time,condition:{text:'多云',code:'101'},temperature:{value:23,unit:'°C'},precipitation:{probability:0,amount:{value:0,unit:'mm'}},...extra});
const raw={metadata:{tag:'version-a',attributions:['https://example.com/source']},hours:Array.from({length:240},(_,i)=>row(new Date(now+i*3600000).toISOString()))};
const req=(params={},headers={})=>new Request('https://app.example/api/weather?'+new URLSearchParams({city:'广州',district:'南沙区',date:'2026-11-14',...params}),{headers});
function upstream(log=[],geo=undefined) {return async (url,opts)=>{
  const u=new URL(url);log.push(u);
  if(u.hostname==='test.qweatherapi.com') assert.match(opts.headers.Authorization,/^Bearer /);
  if(u.pathname.includes('lookup')) return Response.json(geo||{code:'200',location:[{name:u.searchParams.get('location'),adm2:'广州',lat:'22.79453',lon:'113.53738'}]});
  if(u.hostname==='restapi.amap.com')return Response.json({status:'1',pois:[{id:'B123456',name:'已确认景点',cityname:'广州市',citycode:'020',adname:'南沙区',location:'113.53738,22.79453'}]});
  return Response.json(raw);
};}

test('JWT uses the uploaded credential, correct issuer/project, short lifetime and a verifiable Ed25519 signature',async()=>{
  const token=await weatherToken(env,now), parts=token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(parts[0],'base64url')),{alg:'EdDSA',kid:'CREDENTIAL'});
  const claims=JSON.parse(Buffer.from(parts[1],'base64url'));assert.equal(claims.iss,'Q_TEST');assert.equal(claims.sub,'PROJECT');assert.equal(claims.exp-claims.iat,930);
  assert.ok(verify(null,Buffer.from(parts[0]+'.'+parts[1]),pair.publicKey,Buffer.from(parts[2],'base64url')));
});
test('real hourly shape is normalized; zero is preserved, unavailable probability is never invented',()=>{
  const result=normalizeWeather({hours:[row('2026-11-14T00:00+08:00'),row('2026-11-14T01:00+08:00',{precipitation:{probability:91}})]},now);
  assert.equal(result.hours[0].probability,0);assert.equal(result.hours[1].probability,null);assert.equal(result.issued_at,null);
  assert.ok(result.missing_fields.includes('probability'));assert.throws(()=>normalizeWeather({hours:[]},now));
});
test('district selection validates its city and uses QWeather coordinates, date filtering and true fetch time',async()=>{
  const service=createWeatherService(),log=[],r=await service(req(),env,upstream(log),now),d=await r.json();
  assert.equal(r.status,200);assert.equal(d.ok,true);assert.equal(d.status,'ok');assert.equal(d.hours.length,24);
  assert.equal(d.location.scope,'district');assert.equal(d.location.name,'南沙区');assert.equal(d.fetched_at,new Date(now).toISOString());
  assert.match(log[1].pathname,/22.79\/113.54$/);assert.equal(log[1].searchParams.get('hours'),'240');
  for(const secret of ['Bearer','PRIVATE KEY','Q_TEST','CREDENTIAL'])assert.ok(!JSON.stringify(d).includes(secret));
});
test('cache is shared across dates, expiry is not reset on hits, refresh gets new upstream data',async()=>{
  const s=createWeatherService(),log=[],fetcher=upstream(log);
  const a=await (await s(req(),env,fetcher,now)).json();
  const b=await (await s(req({date:'2026-11-15'}),env,fetcher,now+1000)).json();
  assert.equal(b.cached,true);assert.equal(b.fetched_at,a.fetched_at);assert.equal(log.length,2);
  await s(req({refresh:'1'}),env,fetcher,now+2000);assert.equal(log.length,3);
});
test('past and distant dates make no provider calls; actual partial coverage is explicit',async()=>{
  const s=createWeatherService();for(const date of ['2026-11-01','2026-12-20']){
    const d=await (await s(req({date}),env,()=>{throw Error('must not query');},now)).json();assert.equal(d.status,'out_of_range');assert.deepEqual(d.hours,[]);
  }
  const d=await (await s(req({date:'2026-11-13'}),env,upstream(),now)).json();assert.equal(d.status,'partial');assert.equal(d.hours.length,12);assert.match(d.message,/部分小时/);
});
test('unknown district falls back explicitly to city; ambiguous city is not guessed',async()=>{
  const log=[];const fetcher=async(u,o)=>new URL(u).searchParams.get('location')==='不存在区'?Response.json({code:'200',location:[]}):upstream(log)(u,o);
  const d=await (await createWeatherService()(req({district:'不存在区'}),env,fetcher,now)).json();assert.equal(d.location.fallback,true);assert.equal(d.location.scope,'city');
  const r=await createWeatherService()(req({district:''}),env,upstream([],{code:'200',location:[{name:'广州',adm2:'广州',lat:23,lon:113},{name:'广州',adm2:'广州',lat:24,lon:114}]}),now);assert.equal(r.status,422);
});
test('POI queries confirm real identity/city server-side and convert coordinates before rounding',async()=>{
  const log=[];const d=await(await createWeatherService()(req({place_id:'B123456'}),env,upstream(log),now)).json();
  assert.equal(d.location.scope,'place');assert.equal(d.location.name,'已确认景点');assert.equal(d.location.coordinate_system,'WGS-84');
  assert.notEqual(d.location.longitude,113.53738);assert.deepEqual(gcjToWgs(-74,40),[-74,40]);
});
test('invalid requests, cross-origin requests, missing credentials and provider failures are explicit and do not leak secrets',async()=>{
  const s=createWeatherService();assert.equal((await s(req({date:'2026-02-30'}),env)).status,400);
  assert.equal((await s(req({}, {Origin:'https://other.example'}),env)).status,403);
  assert.equal((await s(req(),{},upstream(),now)).status,503);
  const r=await s(req(),env,async()=>new Response('private upstream token',{status:401}),now);
  assert.equal(r.status,503);assert.ok(!(await r.text()).includes('private upstream token'));
});
test('API Key works for both city lookup and hourly weather without JWT, only in the provider header',async()=>{
  const key='test-weather-credential', paths=[];
  const response=await createWeatherService()(req(),{QWEATHER_API_HOST:env.QWEATHER_API_HOST,QWEATHER_API_KEY:key},async (url,opts)=>{
    const endpoint=new URL(url);
    assert.equal(endpoint.hostname,env.QWEATHER_API_HOST);
    assert.equal(new Headers(opts.headers).get('x-qw-api-key'),key);
    assert.equal(new Headers(opts.headers).has('Authorization'),false);
    assert.ok(!url.includes(key));assert.equal(opts.redirect,'manual');
    paths.push(endpoint.pathname);
    return endpoint.pathname.includes('lookup')?Response.json({code:'200',location:[{name:'南沙区',adm2:'广州',lat:'22.79',lon:'113.54'}]}):Response.json(raw);
  },now);
  assert.equal(response.status,200);
  assert.deepEqual(paths,['/geo/v2/city/lookup','/weather/v1/hourly/22.79/113.54']);
  assert.ok(!(await response.text()).includes(key));
});
test('rate budget resets after its minute rather than blocking later sessions',async()=>{
  const s=createWeatherService();for(let i=0;i<30;i++)assert.equal((await s(req(),env,upstream(),now)).status,200);
  assert.equal((await s(req(),env,upstream(),now)).status,429);assert.equal((await s(req(),env,upstream(),now+61000)).status,200);
});
test('a restricted GeoAPI can use a verified AMap administrative centre without sharing the weather credential',async()=>{
  const valid={city:'广州市',district:'南沙区',level:'区县',location:'113.54,22.79'};
  for(const candidate of [valid,{...valid,city:'深圳市'},{...valid,district:'南沙县'},{...valid,location:',22.79'}]){
    const paths=[];
    const response=await createWeatherService()(req(),{...env,QWEATHER_API_KEY:'weather-only'},async(url,opts)=>{
      const u=new URL(url);paths.push(u.pathname);
      if(u.pathname.includes('lookup'))return Response.json({error:{title:'Security Restriction'}},{status:403});
      if(u.hostname==='restapi.amap.com'){
        assert.equal(new Headers(opts.headers).has('X-QW-Api-Key'),false);
        assert.equal(u.searchParams.get('key'),'test-only');
        return Response.json({status:'1',geocodes:[candidate]});
      }
      assert.equal(new Headers(opts.headers).get('X-QW-Api-Key'),'weather-only');
      return Response.json(raw);
    },now);
    const data=await response.json();
    if(candidate===valid){assert.equal(data.location.geocoder,'高德地图');assert.equal(data.location.scope,'district');assert.equal(data.hours.length,24);}
    else {assert.equal(response.status,422);assert.ok(!paths.some(p=>p.includes('hourly')));}
  }
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('changing day ignores late responses; cancel also prevents stale completion from replacing status',async()=>{
  const a=deferred(),b=deferred(),client=createWeatherClient({fetcher:url=>url.includes('date=A')?a.promise:b.promise});
  const pa=client.select({date:'A'}),pb=client.select({date:'B'});b.resolve(Response.json({ok:true,hours:[],query:{date:'B'}}));await pb;
  a.resolve(Response.json({ok:true,hours:[],query:{date:'A'}}));await pa;assert.equal(client.current.data.query.date,'B');
  const c=deferred(),other=createWeatherClient({fetcher:()=>c.promise});const pc=other.select({date:'C'});other.cancel();c.resolve(Response.json({ok:true,hours:[]}));await pc;assert.equal(other.current.status,'cancelled');
});
test('failed refresh preserves only the matching selection cached data and is retryable',async()=>{
  let calls=0;const client=createWeatherClient({fetcher:async()=>++calls===2?Response.json({ok:false,message:'暂不可用'},{status:502}):Response.json({ok:true,hours:[],expires_at:'2099-01-01'})});
  await client.select({date:'A'});const old=client.current.data;await client.select({date:'A'},{force:true});assert.equal(client.current.status,'error');assert.equal(client.current.data,old);
  await client.select({date:'B'});assert.equal(client.current.status,'success');assert.notEqual(client.current.data,old);
});
test('related hours include only the activity intervals, group by district, and default to selected stop',()=>{
  const rows=[{id:'a',place:'a',start:600,end:660},{id:'b',place:'b',start:900,end:960}];
  const model=weatherModel({city:'广州',days:[{day:1,date:'2026-11-14'}],rows},1,'b',id=>({name:id,district:id==='a'?'南沙区':'番禺区',providerId:'B'+id}));
  assert.equal(model.target.title,'番禺区');assert.deepEqual(model.options.map(o=>o.title),['南沙区','番禺区']);
  assert.deepEqual(model.input,{city:'广州',date:'2026-11-14',district:'番禺区'});
  assert.equal(relevantHours([row('2026-11-14T08:00+08:00'),row('2026-11-14T10:00+08:00')].map(h=>({time:h.forecastTime})),rows).length,1);
  const html=weatherPanel(model,{status:'error',message:'<script>x</script>',data:null});assert.ok(!html.includes('<script>'));assert.ok(html.includes('重试'));
  assert.ok(weatherButton(model,{data:null}).includes('◌'));
  const empty=weatherModel({city:'广州',days:[{day:1,date:'2026-11-14'}],rows:[]},1,null,()=>null);
  assert.ok(weatherButton(empty,{data:{hours:[{time:'2026-11-14T00:00+08:00',code:'100',text:'晴'}]}}).includes('◌'));
  assert.ok(weatherButton(empty,{data:{hours:[{time:'2026-11-14T00:00+08:00',code:null}]}}).includes('◌'));
});
