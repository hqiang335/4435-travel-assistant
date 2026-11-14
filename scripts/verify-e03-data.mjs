import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {normalizePlace,get_place_details,resolve_places} from '../lib/place-service.mjs';
import {createPlaceDiscovery,point} from '../lib/place-discovery.mjs';
import {get_routes} from '../lib/route-service.mjs';
const env={};
for(const line of (await readFile('.env.local','utf8')).split('\n')) { const i=line.indexOf('='); if(i>0&&!line.trim().startsWith('#')) env[line.slice(0,i).trim()]=line.slice(i+1).trim().replace(/^['"]|['"]$/g,''); }
const dir='docs/verification/e03/data';await mkdir(dir,{recursive:true});
const raw=[],checks=[];
const providerFetch=async(url,opts)=>{
 const res=await fetch(url,opts),data=await res.clone().json();
 const u=new URL(url);u.searchParams.delete('key');
 raw.push({path:u.pathname,params:Object.fromEntries(u.searchParams),body:data});return res;
};
const pause=()=>new Promise(r=>setTimeout(r,750));
const kuan=(await get_place_details({city:'成都',provider_id:'B001C7YCM4'},env,providerFetch)).place;await pause();
const he=(await get_place_details({city:'成都',provider_id:'B0FFH4YYGC'},env,providerFetch)).place;await pause();
const discovery=createPlaceDiscovery(env,{providerFetch,report:console.log});
const dining=await discovery.search({city:'成都',anchor:kuan,kinds:['restaurant','tea'],scope:'inside'});
const budget=await discovery.search({city:'成都',anchor:kuan,kinds:['restaurant','tea'],scope:'inside',budget:80,exclude_terms:['甜品','蛋糕']});
const changed=await discovery.search({city:'成都',anchor:kuan,kinds:['restaurant','tea'],scope:'inside',budget:80,exclude_terms:['甜品','蛋糕'],exclude_ids:budget.candidates.map(x=>x.provider_id)});
checks.push({name:'dining',places:dining.candidates},{name:'budget80',places:budget.candidates},{name:'different',places:changed.candidates});
await pause();const stations=await resolve_places({city:'成都',text:'成都东站'},env,providerFetch);
const station=stations.candidates?.find(x=>/火车站/.test(x.category||''))||stations.candidates?.[0];
await pause();
const departure=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date())+'T15:00:00+08:00';
const route=await get_routes({city:'成都',city_code:he.city_code,origin:point(he),destination:point(station),mode:'transit',coordinate_system:'GCJ-02',departure_at:departure},env,providerFetch);
await writeFile(dir+'/samples.json',JSON.stringify(raw,null,2));
await writeFile(dir+'/results.json',JSON.stringify({at:new Date().toISOString(),he,kuan,checks,route},null,2));
console.log(JSON.stringify({requests:raw.length,checks:checks.map(c=>({name:c.name,places:c.places.map(p=>({name:p.name,rating:p.rating,cost:p.average_spend,kind:p.kind,relation:p.relation.label}))})),route:route.alternatives?.[0]?.steps.filter(s=>s.mode==='transit')},null,2));
