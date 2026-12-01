import { handlePlaceRequest } from './place-service.mjs';
import { gcjToWgs } from './weather-coordinates.mjs';
const HOUR = 3600000, TTL = 30 * 60000;
const clean = (x, n=60) => typeof x === 'string' ? x.trim().slice(0,n) : '';
const nameKey = x => clean(x).replace(/(?:特别行政区|市|区|县)$/, '');
const validName = x => x && x.length <= 30 && !/[\x00-\x1f<>]/.test(x);
const localDate = ms => new Date(ms+8*HOUR).toISOString().slice(0,10);
const finite = x => typeof x === 'number' && Number.isFinite(x) ? x : null;
const bounded = (x, lo, hi) => finite(x) !== null && x >= lo && x <= hi ? x : null;
const fault = (status, code, message) => Object.assign(new Error(message), {status, code});
const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const links = values => [...new Set((Array.isArray(values) ? values : []).filter(x => typeof x === 'string' && /^https:\/\//.test(x)))].slice(0,10);
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');

async function administrativeCentre(city, district, key, fetcher) {
  const address=district ? city+district : city;
  const query=new URLSearchParams({city,address,key,output:'JSON'});
  const response=await fetcher('https://restapi.amap.com/v3/geocode/geo?'+query,{signal:AbortSignal.timeout(8000),redirect:'manual'});
  if(!response.ok)return [];
  const data=await response.json();
  if(data.status!=='1'||!Array.isArray(data.geocodes))return [];
  return data.geocodes.flatMap(g=>{
    const owner=typeof g.city==='string'&&g.city ? g.city : g.province;
    if(nameKey(owner)!==nameKey(city))return [];
    if(district){
      const matched=/(市|区|县)$/.test(district) ? g.district===district : nameKey(g.district)===district;
      if(!matched||!['区县','区','县'].includes(g.level))return [];
    }else if(!['市','省'].includes(g.level))return [];
    if(typeof g.location!=='string'||!/^\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*$/.test(g.location))return [];
    const point=g.location.split(',').map(Number);
    if(bounded(point[0],-180,180)===null||bounded(point[1],-90,90)===null)return [];
    const [lon,lat]=gcjToWgs(...point);
    return [{name:district||city,lat,lon,geocoder:'高德地图',approximate:true}];
  });
}

export async function weatherToken(env, now=Date.now()) {
  const encode = x => b64(new TextEncoder().encode(JSON.stringify(x)));
  const head = encode({alg:'EdDSA',kid:env.QWEATHER_CREDENTIAL_ID});
  const body = encode({iss:env.QWEATHER_DEVELOPER_ID,sub:env.QWEATHER_PROJECT_ID,iat:Math.floor(now/1000)-30,exp:Math.floor(now/1000)+900});
  const pem = env.QWEATHER_PRIVATE_KEY.replace(/\\n/g,'\n').replace(/-----[^-]+-----|\s/g,'');
  const key = await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'Ed25519'},false,['sign']);
  const input = head+'.'+body;
  return input+'.'+b64(new Uint8Array(await crypto.subtle.sign('Ed25519',key,new TextEncoder().encode(input))));
}
export function normalizeWeather(raw, now) {
  const missing = new Set();
  const hours = (Array.isArray(raw.hours) ? raw.hours : []).slice(0,240).flatMap(h => {
    const timestamp = Date.parse(h?.forecastTime);
    if (!Number.isFinite(timestamp) || !/(?:Z|[+-]\d\d:\d\d)$/.test(h.forecastTime)) return [];
    const row = {time:new Date(timestamp).toISOString(),text:clean(h.condition?.text)||null,code:clean(h.condition?.code)||null,
      temperature_c:h.temperature?.unit==='°C' ? finite(h.temperature.value) : null,
      precipitation_mm:h.precipitation?.amount?.unit==='mm' ? bounded(h.precipitation.amount.value,0,100000) : null,
      probability:bounded(h.precipitation?.probability,0,1)};
    for (const k of ['text','temperature_c','precipitation_mm','probability']) if (row[k]===null) missing.add(k);
    return [row];
  }).sort((a,b)=>a.time.localeCompare(b.time));
  if (!hours.length) throw fault(502,'EMPTY_FORECAST','和风暂未返回有效小时预报，请稍后重试');
  return {hours,fetched_at:new Date(now).toISOString(),issued_at:null,missing_fields:['issued_at',...missing],
    coverage:{start:hours[0].time,end:new Date(Date.parse(hours.at(-1).time)+HOUR).toISOString()},
    source:{provider:'和风天气',tag:clean(raw.metadata?.tag,128)||null,attributions:links(raw.metadata?.attributions)}};
}
export function createWeatherService() {
  const forecastCache = new Map(), locationCache = new Map(), budgets = new Map();
  const remember = (cache,key,value,until) => { if(cache.size>=150) cache.delete(cache.keys().next().value); cache.set(key,{value,until}); };
  return async function handle(request,env,providerFetch=fetch,now=Date.now()) {
    const url = new URL(request.url);
    if(url.pathname!=='/api/weather') return null;
    const respond = (data,status=200) => Response.json(data,{status,headers});
    if(request.method!=='GET') return respond({ok:false,code:'METHOD_NOT_ALLOWED',message:'天气查询只接受 GET'},405);
    if(request.headers.get('Sec-Fetch-Site')==='cross-site' || request.headers.get('Origin') && request.headers.get('Origin')!==url.origin) return respond({ok:false,code:'CROSS_SITE_REQUEST',message:'请从本应用查询天气'},403);
    const p=url.searchParams, city=clean(p.get('city'),31), district=clean(p.get('district'),31), date=p.get('date'), poi=p.get('place_id');
    if(!validName(city) || district && !validName(district) || poi && !/^[A-Z0-9]{5,32}$/i.test(poi) || !/^\d{4}-\d{2}-\d{2}$/.test(date||'') || !Number.isFinite(Date.parse(date+'T00:00:00Z')) || new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date) return respond({ok:false,code:'INVALID_INPUT',message:'请提供有效城市、区域和行程日期'},400);
    const query={city,district:district||null,date,place_id:poi||null};
    const start=Date.parse(date+'T00:00:00+08:00'), end=start+24*HOUR;
    if(date<localDate(now) || start>=now+241*HOUR) return respond({ok:true,status:'out_of_range',query,hours:[],coverage:null,issued_at:null,missing_fields:['forecast'],message:date<localDate(now)?'该日期已过去，小时预报不提供历史天气':'该日期超出当前小时预报范围，临近出行时再查看'});
    const host=clean(env.QWEATHER_API_HOST,100);
    const apiKey=env.QWEATHER_API_KEY?.trim();
    const hasJwt=['QWEATHER_DEVELOPER_ID','QWEATHER_PROJECT_ID','QWEATHER_CREDENTIAL_ID','QWEATHER_PRIVATE_KEY'].every(k=>env[k]);
    if(!/^[a-z0-9.-]+\.qweatherapi\.com$/.test(host) || !(apiKey||hasJwt)) return respond({ok:false,code:'WEATHER_UNCONFIGURED',message:'天气服务尚未配置完成'},503);
    const ip=request.headers.get('CF-Connecting-IP')||'local', bucket=budgets.get(ip);
    if(!bucket || now-bucket.value.start>=60000) remember(budgets,ip,{start:now,count:1},now+60000);
    else if(++bucket.value.count>30) return respond({ok:false,code:'RATE_LIMIT',message:'查询较频繁，请稍后重试'},429);
    try {
      let auth;
      const upstream = async path => {
        auth ||= apiKey ? {'X-QW-Api-Key':apiKey} : {Authorization:'Bearer '+await weatherToken(env,now)};
        const response=await providerFetch('https://'+host+path,{headers:auth,signal:AbortSignal.timeout(12000),redirect:'manual'});
        if(!response.ok) throw Object.assign(fault(response.status===401||response.status===403?503:response.status===429?429:502,'WEATHER_PROVIDER_ERROR',response.status===401||response.status===403?'和风天气认证或权限暂不可用，请检查服务配置':response.status===429?'天气查询额度或频率受限，请稍后重试':'和风天气服务暂不可用，请重试'),{upstreamStatus:response.status});
        return response.json();
      };
      const locKey=host+'|'+city+'|'+(poi||district), hit=locationCache.get(locKey);
      let location=hit?.until>now ? hit.value : null;
      if(!location && poi) {
        const placeUrl=new URL('/api/places/detail',url.origin);placeUrl.searchParams.set('city',city);placeUrl.searchParams.set('id',poi);
        const r=await handlePlaceRequest(new Request(placeUrl),env,providerFetch), d=await r.json();
        if(!r.ok||!d.place?.location) throw fault(502,'PLACE_UNAVAILABLE','未能确认这个地点的位置，请重试或选择区域参考天气');
        const [lon,lat]=gcjToWgs(d.place.location.longitude,d.place.location.latitude);
        location={name:d.place.name,city,district:d.place.district,latitude:lat,longitude:lon,scope:'place',coordinate_system:'WGS-84',approximate:true};
      }
      const lookup = async target => {
        const args=new URLSearchParams({location:target,adm:city,range:'cn',lang:'zh',number:'20'});
        let d;
        try { d=await upstream('/geo/v2/city/lookup?'+args); }
        catch(error) {
          if(error.upstreamStatus!==403||!env.AMAP_WEB_SERVICE_KEY)throw error;
          return administrativeCentre(city,target===city?'':target,env.AMAP_WEB_SERVICE_KEY,providerFetch);
        }
        if(d.code==='403'&&env.AMAP_WEB_SERVICE_KEY)return administrativeCentre(city,target===city?'':target,env.AMAP_WEB_SERVICE_KEY,providerFetch);
        if(d.code!=='200') throw fault(d.code==='401'||d.code==='403'?503:502,'GEO_UNAVAILABLE','天气区域定位暂不可用，请重试');
        return (d.location||[]).filter(x=>nameKey(x.name)===nameKey(target) && (nameKey(x.adm2)===nameKey(city) || nameKey(x.name)===nameKey(city)) && Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lon)));
      };
      if(!location) {
        let found=await lookup(district||city), fallback=false;
        if(found.length!==1 && district) { found=await lookup(city); fallback=true; }
        if(found.length!==1) throw fault(422,'AMBIGUOUS_LOCATION','未能唯一确定城市或区域，请核对行程城市');
        const x=found[0];location={name:x.name,city,district:district&&!fallback?district:null,latitude:Number(x.lat),longitude:Number(x.lon),scope:district&&!fallback?'district':'city',fallback,coordinate_system:'WGS-84',...(x.geocoder&&{geocoder:x.geocoder,approximate:true})};
      }
      if(!hit || hit.until<=now) remember(locationCache,locKey,location,now+(poi?5*60000:TTL));
      const lat=location.latitude.toFixed(2),lon=location.longitude.toFixed(2), cacheKey=host+'|'+lat+'|'+lon, cached=forecastCache.get(cacheKey);
      let forecast=cached?.until>now && !p.has('refresh') ? cached.value : null, cacheHit=!!forecast;
      if(!forecast) {
        const raw=await upstream('/weather/v1/hourly/'+lat+'/'+lon+'?hours=240&localTime=true&lang=zh');
        forecast=normalizeWeather(raw,now);remember(forecastCache,cacheKey,forecast,now+TTL);
      }
      // Discard expired hours even when reading a still-fresh cached forecast.
      const hours=forecast.hours.filter(h=>Date.parse(h.time)>=Math.floor(now/HOUR)*HOUR && Date.parse(h.time)>=start && Date.parse(h.time)<end);
      const coveredStart=hours.length?Date.parse(hours[0].time):start,coveredEnd=hours.length?Date.parse(hours.at(-1).time)+HOUR:end;
      const partial=coveredStart>start||coveredEnd<end||hours.length<24;
      return respond({ok:true,...forecast,query,location:{...location,query_latitude:Number(lat),query_longitude:Number(lon)},hours,
        status:!hours.length?'out_of_range':partial?'partial':'ok',cached:cacheHit,expires_at:new Date(Date.parse(forecast.fetched_at)+TTL).toISOString(),
        date_coverage:hours.length?{start:new Date(coveredStart).toISOString(),end:new Date(coveredEnd).toISOString()}:null,
        message:!hours.length?'所选日期暂时没有可用小时预报':partial?'仅覆盖当天部分小时，未提供的时段不作预测':null});
    } catch(error) { return respond({ok:false,code:error.code||'WEATHER_UNAVAILABLE',message:error.status?error.message:'天气查询失败或超时，请重试；原行程保留'},error.status||502); }
  };
}
export const handleWeatherRequest=createWeatherService();
export async function get_weather(input,env,providerFetch=fetch) {
  const url=new URL('https://localhost/api/weather');
  for(const [k,v] of Object.entries(input)) if(v!==null && v!==undefined) url.searchParams.set(k,v);
  const response=await handleWeatherRequest(new Request(url),env,providerFetch);
  return {http_status:response.status,...await response.json()};
}
