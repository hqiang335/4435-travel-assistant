// Fixed-provider proxy; never accepts a client-selected upstream, key or jscode.
export function config(env) {
 const key=env.AMAP_JS_KEY?.trim(), secret=env.AMAP_SECURITY_JS_CODE?.trim();
 return {enabled:!!(key&&secret),key:key||null,serviceHost:'/_AMapService',provider:'高德地图',missing:key&&secret?null:'地图配置尚未完成'};
}
export function upstream(request,env) {
 const url=new URL(request.url), c=config(env);
 if(!c.enabled)return {error:503};
 if(request.method!=='GET')return {error:405};
 if(request.headers.get('Sec-Fetch-Site')==='cross-site')return {error:403};
 const path=url.pathname.replace(/^\/_AMapService\//,'');
 const allowed=['v4/map/styles','v4/map/style','v3/log/init','v3/place/text','v3/place/detail','v3/place/around','v3/config/district','v3/geocode/geo','v3/geocode/regeo'];
 if(!allowed.includes(path))return {error:404};
 const callback=url.searchParams.get('callback');if(callback&&!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*$/.test(callback))return {error:400};
 const ids=new Set(['B001C7X8QA','B0FFH4YYGC','B001C8SBG2','B0FFGHAK5B','B001C7YCM4','B001C00869','B001C80DL2','B001C8RQLM']);
 if(path==='v3/place/detail'&&!ids.has(url.searchParams.get('id')))return {error:400};
 const destination=new URL(path.startsWith('v4/map/')?'https://webapi.amap.com/'+path:'https://restapi.amap.com/'+path);
 destination.search=url.search;destination.searchParams.set('key',c.key);destination.searchParams.set('jscode',env.AMAP_SECURITY_JS_CODE.trim());
 return {url:destination};
}
export async function handleMapRequest(request,env,providerFetch=fetch){
 const path=new URL(request.url).pathname;
 if(path==='/api/map-config')return Response.json(config(env),{headers:{'Cache-Control':'no-store'}});
 if(!path.startsWith('/_AMapService/'))return null;
 const result=upstream(request,env);
 if(result.error)return Response.json({error:'MAP_SERVICE_UNAVAILABLE'},{status:result.error});
 try{
  const r=await providerFetch(result.url.toString(),{signal:AbortSignal.timeout(12000),redirect:'manual'});
  if(r.status>=300&&r.status<400)throw Error('Unexpected provider redirect');
  const contentType=new URL(request.url).searchParams.has('callback')?'application/javascript; charset=utf-8':r.headers.get('Content-Type')||'application/json';
  return new Response(r.body,{status:r.status,headers:{'Content-Type':contentType,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch(error){
  let message=String(error?.message||'Unknown error');
  for(const value of [env.AMAP_JS_KEY,env.AMAP_SECURITY_JS_CODE])if(value)message=message.replaceAll(value,'[redacted]');
  message=message.replace(/https?:\/\/\S+/g,'[upstream URL]');
  console.error('Map provider request failed',error?.name||'Error',message.slice(0,240));
  return Response.json({error:'MAP_PROVIDER_UNAVAILABLE'},{status:502});
 }
}
