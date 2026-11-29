export const LOCATION_MAX_AGE=120000;
export function usableLocation(p,now=Date.now()){return !!p&&Number.isFinite(p.longitude)&&Number.isFinite(p.latitude)&&Math.abs(p.longitude)<=180&&Math.abs(p.latitude)<=90&&p.coordinate_system==='GCJ-02'&&Number.isFinite(p.accuracy)&&p.accuracy>=0&&p.accuracy<=5000&&now-p.captured_at<=LOCATION_MAX_AGE&&p.captured_at<=now+10000;}
export async function convertDevicePosition(position,{signal}={}){
  const r=await fetch('/api/location/convert',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal,body:JSON.stringify({longitude:position.coords.longitude,latitude:position.coords.latitude})});
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.message||'定位坐标转换未完成，请重试');return data.location;
}
export function createLocationController({geolocation=globalThis.navigator?.geolocation,convert=convertDevicePosition,visibility=globalThis.document,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let state={phase:'off',enabled:false,following:false,position:null,message:''},watch=null,generation=0,sample=0,conversion=null,waiter=null,deadline=null;
  const listeners=new Set(),emit=()=>{for(const fn of listeners)fn({...state,position:state.position?{...state.position}:null});};
  const clear=()=>{if(watch!==null)geolocation?.clearWatch(watch);watch=null;conversion?.abort();conversion=null;clearTimer(deadline);deadline=null;};
  const finish=(err,p)=>{if(waiter){const w=waiter;waiter=null;err?w.reject(err):w.resolve(p);}clearTimer(deadline);deadline=null;};
  const fail=(error,g)=>{if(g!==generation)return;clear();state={...state,phase:'error',following:false,message:error.code===1?'位置权限未开启，请在浏览器或系统设置中允许定位，或手动选点。':error.code===3?'定位超时，请重试或手动选点。':error.message||'暂时无法取得位置，请重试或手动选点。'};finish(Error(state.message));emit();};
  function start(){
    if(state.phase==='locating'&&waiter)return waiter.promise;
    clear();generation++;const g=generation;state={...state,enabled:true,following:true,phase:'locating',message:'正在获取位置…'};emit();
    let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});waiter={promise,resolve,reject};
    if(!geolocation?.watchPosition){fail(Error('此浏览器不支持定位，可以手动选点。'),g);return promise;}
    deadline=setTimer(()=>fail({code:3},g),18000);
    try{watch=geolocation.watchPosition(async raw=>{
      if(g!==generation)return;
      const seq=++sample;conversion?.abort();conversion=new AbortController();
      try{
        if(!Number.isFinite(raw.coords.accuracy)||raw.coords.accuracy<0)throw Error('定位精度不可用，请重试');
        const p=await convert(raw,{signal:conversion.signal});if(g!==generation||seq!==sample)return;
        const position={longitude:p.longitude,latitude:p.latitude,coordinate_system:'GCJ-02',accuracy:raw.coords.accuracy,captured_at:Math.round(raw.timestamp||now()),source:'device'};
        if(!Number.isFinite(position.longitude)||!Number.isFinite(position.latitude))throw Error('定位坐标不可用，请重试');
        state={...state,phase:'ready',position,message:position.accuracy>5000?'定位范围较大，建议手动选点后查询附近。':''};finish(null,{...position});emit();
      }catch(err){if(g===generation&&seq===sample&&err.name!=='AbortError')fail(err,g);}
    },err=>fail(err,g),{enableHighAccuracy:true,maximumAge:15000,timeout:12000});}catch(err){fail(err,g);}
    return promise;
  }
  function stop(){generation++;clear();finish(Object.assign(Error('已关闭定位'),{name:'AbortError'}));state={phase:'off',enabled:false,following:false,position:null,message:''};emit();}
  function manual(p){stop();if(!Number.isFinite(p.longitude)||!Number.isFinite(p.latitude)||Math.abs(p.longitude)>180||Math.abs(p.latitude)>90)throw Error('请选择有效的地图位置');state={phase:'ready',enabled:false,following:false,message:'手动选择的位置',position:{longitude:p.longitude,latitude:p.latitude,accuracy:0,captured_at:now(),coordinate_system:'GCJ-02',source:'manual'}};emit();return {...state.position};}
  const changed=()=>{if(!state.enabled)return;if(visibility.hidden){generation++;clear();finish(Object.assign(Error('页面已转入后台，请返回后重试'),{name:'AbortError'}));state={...state,phase:'paused',message:'定位已暂停，返回前台后更新'};emit();}else void start().catch(()=>{});};
  visibility?.addEventListener?.('visibilitychange',changed);
  return {start,stop,manual,get:()=>({...state,position:state.position?{...state.position}:null}),snapshot:()=>state.phase==='ready'&&usableLocation(state.position,now())?{...state.position}:null,
    follow(){state={...state,following:true};emit();},unfollow(){state={...state,following:false};emit();},subscribe(fn){listeners.add(fn);fn({...state});return ()=>listeners.delete(fn);},dispose(){stop();visibility?.removeEventListener?.('visibilitychange',changed);listeners.clear();}};
}
export const currentLocation=createLocationController();
