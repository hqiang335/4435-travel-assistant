import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2], base=pathToFileURL(root+'/');
const {createTrip,placeReference}=await import(new URL('public/demo/trip.js',base));
const {handlePlaceRequest}=await import(new URL('lib/place-service.mjs',base));
const {records,fixtureMap}=await import(new URL('tests/fixtures/conversation-trip.mjs',base));
const pois=[records[0],records[1],records[2],records[5]].map((p,i)=>({...p,adname:i===3?'锦江区':'青羊区',address:'本地测试数据 · '+p.address}));
const provider=fixtureMap([],pois), env={AMAP_WEB_SERVICE_KEY:'fixture'};
const trip=createTrip({city:'成都',startDate:'2026-12-05',endDate:'2026-12-06',title:'三处修复 · 本地验收'});
const refs=pois.map(p=>placeReference({provider_id:p.id,name:p.name,city:'成都',typecode:p.typecode}));
refs.forEach(r=>trip.place_refs[r.id]=r);
trip.activities=refs.slice(0,3).map((r,i)=>({id:['park','lanes','museum'][i],place:r.id,day:1,duration:60,planned_start:[540,660,936][i],travel_mode:'driving',route_choice:0}));
trip.days[0].overnight_place=refs[3].id;
trip.days[0].candidates={stay:[refs[3].id]};
let failMap=false;
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>慢行 · 本地验收</title><link rel="stylesheet" href="/demo/style.css"></head><body><div id="app"></div><div id="toast" role="status" aria-live="polite"></div><dialog id="modal"></dialog><script src="/qa-sdk.js"></script><script type="module" src="/demo/app.js"></script></body></html>';
const sdk=`class MapView {
 constructor(canvas){this.canvas=canvas;this.items=new Set();canvas.style.background='#e3eaeb';this.bounds=[104.045,104.065,30.655,30.665];const label=document.createElement('small');label.textContent='本地地图夹具 · 无在线底图';label.style.cssText='position:absolute;bottom:8px;left:8px;color:#60766e';canvas.append(label);}
 point(p){const w=this.canvas.clientWidth,h=this.canvas.clientHeight;return [(p[0]-this.bounds[0])/(this.bounds[1]-this.bounds[0])*w*.35+w*.5,h*.2+(this.bounds[3]-p[1])/(this.bounds[3]-this.bounds[2])*h*.6];}
 add(item){this.items.add(item);if(item.content){this.canvas.append(item.content);item.content.style.position='absolute';}this.render();}
 remove(item){this.items.delete(item);item.content?.remove();item.svg?.remove();}
 render(){for(const item of this.items){if(item.content){const [x,y]=this.point(item.position);item.content.style.left=x+'px';item.content.style.top=y+'px';}if(item.path){item.svg?.remove();const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';const path=document.createElementNS(svg.namespaceURI,'polyline');path.setAttribute('points',item.path.map(p=>this.point(p).join(',')).join(' '));path.setAttribute('fill','none');path.setAttribute('stroke',item.strokeColor||'#449dec');path.setAttribute('stroke-width','4');svg.append(path);this.canvas.prepend(svg);item.svg=svg;}}}
 on(){} setFitView(){this.render();} resize(){this.render();} panBy(){} setZoom(){} setZoomAndCenter(){} setCenter(){} getZoom(){return 14;} getCenter(){return {lng:104.055,lat:30.66};}
 lngLatToContainer(p){const [x,y]=this.point(p);return {getX:()=>x,getY:()=>y};}
}
class Item {constructor(options){Object.assign(this,options);}setOffset(){}setPosition(p){this.position=p;}setCenter(){}setRadius(){}}
window.AMap={Map:MapView,Marker:Item,Polyline:Item,Circle:Item,Pixel:class{constructor(x,y){this.x=x;this.y=y;}}};`;
const mime={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'};
http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1:4189');let response;
  if(url.pathname==='/qa-trip.json')response=Response.json(trip);
  else if(url.pathname==='/qa/fail-map'){failMap=true;response=Response.json({ok:true});}
  else if(url.pathname==='/qa/healthy-map'){failMap=false;response=Response.json({ok:true});}
  else if(url.pathname==='/api/account/session')response=Response.json({mode:'local',user:null});
  else if(url.pathname==='/api/map-config')response=failMap?new Response('受控地图加载失败',{status:503}):Response.json({enabled:true,key:'fixture',serviceHost:'/_AMapService'});
  else if(url.pathname==='/api/routes'){
   const q=url.searchParams,mode=q.get('mode')==='auto'?'driving':q.get('mode'),walking=mode==='walking';
   const origin=q.get('origin').split(',').map(Number),destination=q.get('destination').split(',').map(Number);
   response=Response.json({ok:true,status:'ok',alternatives:[{mode,minutes:walking?18:26,distance_m:walking?1300:5100,fare:walking?null:{currency:'CNY',amount:30,scope:'group',kind:'taxi_estimate'},polylines:[{mode,points:[origin,destination]}]}],source:{provider:'本地夹具',expires_at:'2099-01-01T00:00:00Z'}});
  }else if(url.pathname==='/api/weather'){
   const date=url.searchParams.get('date');
   response=Response.json({ok:true,status:'ok',hours:Array.from({length:24},(_,h)=>({time:date+'T'+String(h).padStart(2,'0')+':00:00+08:00',code:'100',text:'晴',temperature_c:20,probability:0})),expires_at:'2099-01-01T00:00:00Z',fetched_at:'2026-12-03T16:00:00+08:00',source:{attributions:['https://www.qweather.com/']}});
  }else if(url.pathname.startsWith('/api/'))response=await handlePlaceRequest(new Request(url),env,provider)||Response.json({ok:false},{status:404});
  if(response){res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;}
  if(url.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'});res.end(html);return;}
  if(url.pathname==='/qa-sdk.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(sdk);return;}
  const pub=resolve(root,'public'),file=resolve(pub,'.'+decodeURIComponent(url.pathname));
  if(!file.startsWith(pub+sep))throw Error('Invalid path');
  const contents=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(contents);
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,message:error.message}));}
}).listen(4189,'127.0.0.1',()=>console.log('Fixture QA: http://127.0.0.1:4189 — mock providers and SDK, actual app modules'));
