import test from 'node:test';
import assert from 'node:assert/strict';

test('accepting a recommended POI removes both temporary labels and keeps numbered markers without reload',async()=>{
 const removed=[],all=[];
 class Marker {constructor(options){this.options=options;all.push(this);}getExtData(){return this.options.extData;}}
 class Map {on(){} add(){} remove(m){removed.push(m);}setFitView(){}resize(){}setZoomAndCenter(){}}
 const element=()=>({style:{},dataset:{},isConnected:true,setAttribute(){},closest(){return null;}}),host=element();host.replaceChildren=()=>{};
 globalThis.window={AMap:{Map,Marker,Polyline:class{},Pixel:class{}},addEventListener(){},matchMedia:()=>({matches:false})};
 globalThis.document={createElement:element,getElementById:id=>id==='map-host'?host:null,querySelector:()=>null};
 Object.defineProperty(globalThis,'navigator',{value:{onLine:true},configurable:true});globalThis.requestAnimationFrame=fn=>fn();globalThis.fetch=async()=>Response.json({enabled:true});
 const {attachMap,markChatPlaces,focusMapPlace}=await import('../public/demo/map.js');
 const hotel={id:'amap-HOTEL1',providerId:'HOTEL1',name:'测试酒店',location:{longitude:120,latitude:30}},cafe={id:'amap-CAFE01',providerId:'CAFE01',provider_id:'CAFE01',name:'测试咖啡馆',location:{longitude:120.001,latitude:30}};
 const data={tripId:'test-trip',day:1,city:'杭州',places:[hotel,cafe],rows:[{id:'a',place:hotel.id,day:1,duration:30}],selected:'a',routeSource:'amap'};
 await attachMap(host,data,()=>{});markChatPlaces([cafe],'HOTEL1');focusMapPlace(cafe);
 const temporary=all.filter(m=>m.options.content.className?.includes('explore-marker'));assert.equal(temporary.length,2);
 await attachMap(host,{...data,rows:[...data.rows,{id:'b',place:cafe.id,day:1,duration:20}],selected:'a'},()=>{});
 assert.ok(temporary.every(m=>removed.includes(m)),'both old name overlays must be removed');
 const numbered=all.filter(m=>!removed.includes(m)&&m.options.content.className?.includes('map-pin'));
 assert.deepEqual(numbered.map(m=>m.options.content.textContent),['1','2']);
});
