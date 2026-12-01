import {amapFetch} from './amap-fetch.mjs';
import {metersBetween} from '../public/demo/leg-transport.js';
export {metersBetween};
import {containmentEvidence} from '../public/demo/place-containment.js';
import { normalizePlace } from './place-service.mjs';
import { amapPlaceUrl } from './place-content.mjs';

const TYPES = { toilet:'200300', service:'200000', hotel:'100000', restaurant:'050100|050200|050300', tea:'050600', cafe:'050500', visit:'110000|140000', food:'050000' };
const LABELS = { toilet:'公共厕所', service:'公共设施', hotel:'酒店', restaurant:'餐厅', tea:'茶馆', cafe:'咖啡', visit:'景点', food:'餐饮' };
export const point = p => [p.location.longitude,p.location.latitude].map(n=>Number(n).toFixed(6)).join(',');
export function matchesKind(p,kind) {
  const label=p.category||'', name=p.name||'', code=p.typecode||'';
  if (kind==='toilet') return /^2003/.test(code) || /公共厕所|洗手间|卫生间/.test(label+name);
  if (kind==='service') return /^20/.test(code) || /服务中心|服务点/.test(label+name);
  if (/停车|厕所|出入口|检票|售票|游客中心|垃圾|服务中心|[东南西北正侧大]门$/.test(name)) return false;
  if (kind==='hotel') return /^10/.test(code)||/住宿服务|宾馆酒店|旅馆招待所/.test(label);
  if (kind==='restaurant') return /^050[123]/.test(code) || (/中餐|西餐|餐厅|火锅|餐馆|菜馆/.test(label+name) && !/蛋糕|甜品|烘焙|茶叶|面包|咖啡/.test(label+name));
  if (kind==='tea') return /^0506/.test(code) || /茶艺馆|茶馆|茶楼|茶社|茶座/.test(label+name) && !/茶叶专卖|茶叶店/.test(label);
  if (kind==='cafe') return /^0505/.test(code) || /咖啡/.test(label);
  if (kind==='food') return /^05/.test(code) || /餐饮|茶艺馆|咖啡/.test(label);
  return /^11|^14/.test(code) || /风景|博物馆|文化|展览|美术馆/.test(label);
}
export function belonging(p,anchor) {
  const address=String(p.address||'');
  const site=anchor.name.replace(/[（(].*$/,'').replace(anchor.city||'','').replace(/市$/,'');
  const short=site.replace(/^(?:.{2,6}市)/,'');
  const placeTypes=anchor.name.match(/动物园|植物园|博物馆|美术馆|游乐园|海洋馆|公园/);
  const names=[site,short,placeTypes?.[0]].filter(n=>n&&n.length>1);
  const directions=names.map(name=>address.split(name).slice(1)).flat();
  if(directions.some(direction=>/^(?:旁边|旁|对面|门外|外侧|附近|周边|边上)/.test(direction))){
    return {kind:'nearby',basis:'outside_address',label:'周边'};
  }
  const evidence=containmentEvidence(p,anchor);
  if(evidence)return {kind:'inside',basis:evidence.basis,label:anchor.name+'内'};
  const area=anchor.name.replace(/风景名胜区|风景区|景区/g,'').replace(/[（(].*$/,'');
  if (area.length>=2 && (p.address||'').includes(area)&&!/(?:附近|对面|地铁站|公交站|旁边|门外|园外|周边|边上)/.test(p.address)&&!p.address.slice(p.address.indexOf(area)+area.length).match(/^旁|^外/)) return {kind:'area',basis:'address',label:area+'街区'};
  return {kind:'nearby',basis:'distance_only',label:'周边'};
}
export function distanceToRoute(place,points){
  const lat=place.location.latitude,scaleX=111320*Math.cos(lat*Math.PI/180),scaleY=111320;
  let best=Infinity;
  for(let i=1;i<points.length;i++){
    const [ax,ay]=[(points[i-1][0]-place.location.longitude)*scaleX,(points[i-1][1]-lat)*scaleY], [bx,by]=[(points[i][0]-place.location.longitude)*scaleX,(points[i][1]-lat)*scaleY];
    const dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy||1)));
    best=Math.min(best,Math.hypot(ax+t*dx,ay+t*dy));
  }
  return Math.round(best);
}
// A cache belongs to one run. Every query parameter participates, including refusals and budget.
export function createPlaceDiscovery(env,{providerFetch=amapFetch,signal,report=()=>{},onRaw=()=>{}}={}) {
  const cache=new Map(); let next=0;
  async function query(endpoint,params,city) {
    const delay=next-Date.now(); if(delay>0) await new Promise(r=>setTimeout(r,delay));
    signal?.throwIfAborted(); next=Date.now()+700;
    const url=new URL('https://restapi.amap.com/v5/place/'+endpoint);
    url.search=new URLSearchParams({key:env.AMAP_WEB_SERVICE_KEY,...params,show_fields:'business,children,indoor,navi,photos',page_size:'25',page_num:'1'});
    let raw;
    for(let attempt=0;attempt<2;attempt++) {
      const r=await providerFetch(url.toString(),{signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),redirect:'manual'});
      if(!r.ok) throw Error('地点搜索暂时不可用，请稍后再试');
      raw=await r.json();
      if(raw.status==='1') break;
      if(['10002','10012','10041'].includes(String(raw.infocode)) && !attempt) {
        url.pathname='/v3/place/'+endpoint; url.searchParams.set('extensions','all'); url.searchParams.set('offset','25');
        if(params.region) {url.searchParams.set('city',params.region); url.searchParams.set('citylimit','true');} continue;
      }
      throw Error('地点搜索暂时受限，请稍后再试');
    }
    onRaw({endpoint,params,raw});
    return (raw.pois||[]).map(p=>normalizePlace(p,city)).filter(p=>p.city_match && p.location && p.provider_id);
  }
  async function discoverCity(input) {
    const {city,kinds=['restaurant'],keyword='',budget=null,exclude_ids=[],exclude_terms=[]}=input;
    const all=new Map();
    for(const kind of [...new Set(kinds)].slice(0,2)) {
      const places=await query('text',{keywords:keyword||LABELS[kind]||'餐厅',types:TYPES[kind]||TYPES.restaurant,region:city,city_limit:'true'},city);
      for(const p of places){
        if(exclude_ids.includes(p.provider_id)||!matchesKind(p,kind))continue;
        if(exclude_terms.some(term=>term&&(p.name+' '+p.category+' '+(p.tags||'')).includes(term)))continue;
        if(kind!=='hotel'&&budget!==null&&(p.average_spend===null||p.average_spend>budget))continue;
        all.set(p.provider_id,{...p,...(kind==='hotel'?{average_spend:null}:{}),kind,relation:{kind:'city',basis:'city_query',label:city+'范围'},source_id:'poi-'+p.provider_id,url:amapPlaceUrl(p.provider_id)});
      }
    }
    const ranked=[...all.values()].sort((a,b)=>(b.rating??0)-(a.rating??0)),brands=new Set();
    const selected=ranked.filter(p=>{const brand=p.name.replace(/[（(].*$/,'');if(brands.has(brand))return false;brands.add(brand);return true;}).slice(0,6);
    report('已找到 '+all.size+' 个同城候选');
    return {candidates:selected,total:all.size,query:{city,kinds,scope:'city',keyword,budget,exclude_ids,exclude_terms}};
  }
  async function discover(input) {
    if(input.scope==='city')return discoverCity(input);
    const {anchor,city,kinds=['visit'],scope='nearby',keyword='',budget=null,exclude_ids=[],exclude_terms=[],radius=1600}=input;
    if(!anchor?.location) throw Error('先选择附近的景区或地点');
    const all=new Map(), area=anchor.name.replace(/景区|风景名胜区/g,'');
    for(const kind of [...new Set(kinds)].slice(0,2)) {
      const params={location:point(anchor),radius:String(Math.max(100,Math.min(5000,radius))),sortrule:'weight',types:TYPES[kind]||TYPES.visit};
      if(keyword) params.keywords=keyword.slice(0,80);
      const nearby=await query('around',params,city);
      const textual=scope==='inside' ? await query('text',{keywords:(area+' '+(keyword||LABELS[kind])).slice(0,80),types:TYPES[kind]||TYPES.visit,region:city,city_limit:'true'},city) : [];
      for(const p of [...nearby,...textual]) {
        if(p.provider_id===anchor.provider_id || exclude_ids.includes(p.provider_id) || !matchesKind(p,kind)) continue;
        if(exclude_terms.some(term=>term && (p.name+' '+p.category+' '+(p.tags||'')).includes(term))) continue;
        if(kind!=='hotel'&&budget!==null && (p.average_spend===null || p.average_spend>budget)) continue;
        const distance=metersBetween(anchor,p); if(distance===null||distance>radius) continue;
        const relation=belonging(p,anchor);
        all.set(p.provider_id,{...p,...(kind==='hotel'?{average_spend:null}:{}),kind,relation,straight_distance_m:distance,url:amapPlaceUrl(p.provider_id),source_id:'poi-'+p.provider_id});
      }
    }
    const candidates=[...all.values()].sort((a,b)=>{
      const score=p=>(scope==='inside'?(p.relation.kind==='inside'?12:p.relation.kind==='area'?8:0):0)+(p.rating??2)*2-p.straight_distance_m/1800+(p.tags?0.4:0);
      return score(b)-score(a);
    });
    const selected=[],brands=new Set();
    // Balance the requested categories; avoid returning six branches of one chain.
    for(let index=0;index<8;index++) for(const kind of kinds) {
      const p=candidates.filter(x=>x.kind===kind)[index]; if(!p) continue;
      const brand=p.name.replace(/[（(].*$/,'').replace(/-.*$/,'');
      if(brands.has(brand)) continue;
      brands.add(brand); selected.push(p); if(selected.length>=6) break;
    }
    report('找到 '+candidates.length+' 个符合条件的地点');
    return {candidates:selected.slice(0,6),total:candidates.length,query:{city,anchor_id:anchor.provider_id,kinds,scope,keyword,budget,exclude_ids,exclude_terms,radius}};
  }
  const api={ search(input) {
    const key=JSON.stringify(input);
    if(!cache.has(key)) cache.set(key,discover(input).catch(e=>{cache.delete(key);throw e;}));
    return cache.get(key);
  },async alongRoute(input,route){
    const points=(route.polylines||[]).flatMap(s=>s.points||[]);
    if(points.length<2)return {candidates:[],missing_geometry:true};
    const all=new Map(),sampleIndices=[0,Math.floor((points.length-1)/2),points.length-1];
    for(const index of [...new Set(sampleIndices)]){
      const center={...input.anchor,provider_id:input.anchor.provider_id+'-route-'+index,location:{longitude:points[index][0],latitude:points[index][1]}};
      const found=await api.search({...input,anchor:center,scope:'nearby',radius:650});
      for(const p of found.candidates){const d=distanceToRoute(p,points);if(d<=300&&p.provider_id!==input.anchor.provider_id)all.set(p.provider_id,{...p,relation:{kind:'along_route',basis:'route_geometry',label:'沿途 · 距路线约 '+d+' 米'},route_offset_m:d});}
    }
    return {candidates:[...all.values()].sort((a,b)=>a.route_offset_m-b.route_offset_m).slice(0,6),total:all.size};
  }};return api;
}
