import {z} from 'zod';
import {amapFetch} from './amap-fetch.mjs';
export const locationSchema=z.object({longitude:z.number().min(-180).max(180),latitude:z.number().min(-90).max(90),coordinate_system:z.literal('GCJ-02'),accuracy:z.number().min(0).max(100000),captured_at:z.number().int(),source:z.enum(['device','manual'])}).strict();
const coordinateSchema=z.object({longitude:z.number().min(-180).max(180),latitude:z.number().min(-90).max(90)}).strict();
export async function convertLocation(input,env,fetcher=amapFetch,signal){
  const point=coordinateSchema.parse(input);if(!env.AMAP_WEB_SERVICE_KEY)throw Error('定位转换服务暂未配置，可以手动选点');
  const url=new URL('https://restapi.amap.com/v3/assistant/coordinate/convert');url.search=new URLSearchParams({key:env.AMAP_WEB_SERVICE_KEY,locations:point.longitude.toFixed(6)+','+point.latitude.toFixed(6),coordsys:'gps',output:'JSON'});
  const r=await fetcher(url,{signal:AbortSignal.any([signal||AbortSignal.timeout(10000),AbortSignal.timeout(10000)])}),data=await r.json();
  const [longitude,latitude]=String(data.locations||'').split(',').map(Number);if(!r.ok||data.status!=='1'||!Number.isFinite(longitude)||!Number.isFinite(latitude))throw Error('定位坐标转换暂时不可用，请重试或手动选点');
  if(Math.abs(longitude)>180||Math.abs(latitude)>90)throw Error('定位坐标不可用，请手动选点');
  return {longitude,latitude,coordinate_system:'GCJ-02'};
}
export async function resolveLocation(input,env,fetcher=amapFetch,signal){
  const p=locationSchema.parse(input),age=Date.now()-p.captured_at;
  if((p.source!=='manual'&&age>120000)||age < -10000)throw Error('位置已过期，请更新定位或重新选点');
  if(p.accuracy>5000)throw Error('当前定位范围过大，请手动选点后查询附近');
  if(!env.AMAP_WEB_SERVICE_KEY)throw Error('高德位置服务尚未配置，附近地点暂时无法核实。');
  const url=new URL('https://restapi.amap.com/v3/geocode/regeo');url.search=new URLSearchParams({key:env.AMAP_WEB_SERVICE_KEY,location:p.longitude.toFixed(6)+','+p.latitude.toFixed(6),extensions:'base',output:'JSON'});
  const r=await fetcher(url,{signal:signal||AbortSignal.timeout(10000)}),data=await r.json(),a=data.regeocode?.addressComponent;
  const city=typeof a?.city==='string'&&a.city||typeof a?.province==='string'&&a.province||'';
  if(['10003','10044'].includes(String(data.infocode)))throw Error('高德查询额度已用完，请在额度恢复后重试。');
  if(!r.ok||data.status!=='1'||!city)throw Error('位置所在城市暂未查到，请重试或手动选点');
  const neighborhood=[a.district,a.township,a.streetNumber?.street].filter(v=>typeof v==='string'&&v.trim()).join('');
  return {...p,city,neighborhood,city_code:typeof a.citycode==='string'?a.citycode:'',name:p.source==='manual'?'手动选择的位置':'查询时的当前位置',location:{longitude:p.longitude,latitude:p.latitude,coordinate_system:'GCJ-02'},origin_type:'current_location'};
}
export async function handleLocationRequest(request,env,{providerFetch=amapFetch}={}){
  const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  if(request.method!=='POST')return Response.json({ok:false,message:'请使用POST'},{status:405,headers});
  if(request.headers.get('Sec-Fetch-Site')==='cross-site'||request.headers.get('Origin')&&request.headers.get('Origin')!==new URL(request.url).origin)return Response.json({ok:false,message:'请从本应用定位'},{status:403,headers});
  try{const body=await request.text();if(body.length>2000)throw Error('位置格式无效');return Response.json({ok:true,location:await convertLocation(JSON.parse(body),env,providerFetch,request.signal)},{headers});}
  catch(e){return Response.json({ok:false,message:e instanceof z.ZodError?'位置格式无效':e.message},{status:400,headers});}
}
