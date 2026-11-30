import test from 'node:test';import assert from 'node:assert/strict';
test('existing map locate control centers without zooming; drag suspends following and off removes position overlays',async()=>{
 const handlers={},centers=[],removed=[],zooms=[];let success,watches=0;
 class Marker{constructor(o){this.options=o;}setPosition(p){this.position=p;}}
 class Circle{setCenter(p){this.center=p;}setRadius(r){this.radius=r;}}
 class Map{on(name,fn){handlers[name]=fn;}add(){}remove(o){removed.push(o);}setCenter(p){centers.push(p);}setFitView(){}resize(){}setZoomAndCenter(...args){zooms.push(args);}}
 const node=()=>({style:{},dataset:{},isConnected:true,setAttribute(){},append(){},appendChild(){},replaceChildren(){},addEventListener(){},closest(){return null;}}),host=node(),bar=node(),page={querySelector:s=>s==='.current-location-status'?bar:null};host.replaceChildren=()=>{};
 globalThis.window={AMap:{Map,Marker,Circle,Polyline:class{},Pixel:class{}},addEventListener(){},matchMedia:()=>({matches:false})};
 globalThis.document={createElement:node,getElementById:id=>id==='map-host'?host:null,querySelector:s=>s==='.map-page'?page:null};
 Object.defineProperty(globalThis,'navigator',{value:{onLine:true,geolocation:{watchPosition(fn){success=fn;watches++;return 8;},clearWatch(){}}},configurable:true});
 globalThis.requestAnimationFrame=fn=>fn();globalThis.fetch=async(url,opts)=>{if(url==='/api/location/convert'){const p=JSON.parse(opts.body);return Response.json({ok:true,location:{longitude:p.longitude+.01,latitude:p.latitude+.01}});}return Response.json({enabled:true});};
 const {attachMap,mapControl}=await import('../public/demo/map.js'),{currentLocation}=await import('../public/demo/current-location.js');
 const hotel={id:'amap-HOTEL1',providerId:'HOTEL1',name:'测试酒店',location:{longitude:120,latitude:30}};
 await attachMap(host,{tripId:'loc-test',day:1,city:'杭州',places:[hotel],rows:[{id:'a',place:hotel.id,day:1,duration:30}],selected:'a',routeSource:'amap'},()=>{});
 const start=mapControl('locate');success({coords:{longitude:120,latitude:30,accuracy:15},timestamp:Date.now()});await start;assert.ok(centers.length);assert.deepEqual(centers.at(-1),[120.01,30.01]);assert.equal(zooms.length,0);
 handlers.dragstart();const count=centers.length;success({coords:{longitude:121,latitude:31,accuracy:15},timestamp:Date.now()});await new Promise(r=>setTimeout(r,0));assert.equal(centers.length,count);
 await mapControl('locate');assert.deepEqual(centers.at(-1),[121.01,31.01]);assert.equal(zooms.length,0);currentLocation.stop();assert.ok(removed.some(x=>x instanceof Circle));currentLocation.manual({longitude:119,latitude:29});handlers.dragstart();const deviceCalls=watches;await mapControl('locate');await mapControl('locate');assert.deepEqual(centers.at(-1),[119,29]);assert.equal(watches,deviceCalls,'recenter a manual point must never acquire device location');assert.equal(zooms.length,0);currentLocation.stop();
});
