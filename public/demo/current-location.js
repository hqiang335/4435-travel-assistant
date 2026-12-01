import {newId} from './id.js';
export const LOCATION_MAX_AGE=120000;
export function usableLocation(p,now=Date.now()){return !!p&&Number.isFinite(p.longitude)&&Number.isFinite(p.latitude)&&Math.abs(p.longitude)<=180&&Math.abs(p.latitude)<=90&&p.coordinate_system==='GCJ-02'&&Number.isFinite(p.accuracy)&&p.accuracy>=0&&p.accuracy<=5000&&Number.isFinite(p.captured_at)&&p.captured_at<=now+10000&&(p.source==='manual'||now-p.captured_at<=LOCATION_MAX_AGE);}
export async function convertDevicePosition(position,{signal}={}){
  const r=await fetch('/api/location/convert',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',signal,body:JSON.stringify({longitude:position.coords.longitude,latitude:position.coords.latitude})});
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.message||'定位坐标转换未完成，请重试');return data.location;
}
export function createLocationController({geolocation=globalThis.navigator?.geolocation,convert=convertDevicePosition,visibility=globalThis.document,now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout}={}){
  let state={phase:'off',enabled:false,following:false,position:null,message:''},watch=null,generation=0,conversion=null,queued=null,waiter=null,deadline=null,recoveryTimer=null,conversionTimer=null,retries=0,started=0;
  const namespace=newId();let revision=0;
  const diagnostics=[],listeners=new Set();
  const record=(stage,code)=>{diagnostics.push({stage,code,elapsed_ms:Math.max(0,now()-started),source:state.position?.source||null,age_ms:state.position?Math.max(0,now()-state.position.captured_at):null,accuracy_m:state.position?.accuracy??null});if(diagnostics.length>20)diagnostics.shift();};
  const emit=()=>{for(const fn of listeners)fn({...state,position:state.position?{...state.position}:null});};
  const clear=()=>{if(watch!==null)geolocation?.clearWatch(watch);watch=null;conversion?.abort();conversion=null;queued=null;clearTimer(conversionTimer);conversionTimer=null;clearTimer(deadline);deadline=null;clearTimer(recoveryTimer);recoveryTimer=null;};
  const finish=(error,position)=>{
    if(waiter){
      const pending=waiter;
      waiter=null;
      if(error)pending.reject(error);
      else pending.resolve(position);
    }
    clearTimer(deadline);
    deadline=null;
  };
  const fail=(error,g,stage='acquisition')=>{
    if(g!==generation)return;if(error.code===1&&state.position?.source==='device')revision++;record(stage,error.code||'UNAVAILABLE');clear();generation++;
    const manual=state.position?.source==='manual',fresh=usableLocation(state.position,now());
    const message=error.code===1?'位置权限未开启，请在浏览器或系统设置中允许定位，或手动选点。':error.code===3?'定位超时，请重试或手动选点。':error.message||'暂时无法取得位置，请重试或手动选点。';
    state={...state,phase:fresh&&(manual||error.code!==1)?'ready':'error',enabled:manual||error.code===1?false:state.enabled,following:false,...(!manual&&error.code===1?{position:null}:{}),message:manual?'设备定位未成功，保留手动选点。'+message:error.code!==1&&state.position?'位置更新暂时失败，保留上次位置。'+message:message};
    finish(Error(message));emit();
    if(!manual&&state.position&&error.code!==1&&retries<1&&!visibility?.hidden){const retryGeneration=generation;retries++;recoveryTimer=setTimer(()=>{if(generation===retryGeneration&&!visibility?.hidden)void begin(true).catch(()=>{});},1500);}
  };
  async function process(raw,g){
    if(g!==generation)return;
    if(conversion){queued=raw;return;}
    const abort=new AbortController();conversion=abort;
    const conversionDeadline=setTimer(()=>fail({code:3},g,'conversion'),12000);conversionTimer=conversionDeadline;
    try{
      if(!Number.isFinite(raw.coords.accuracy)||raw.coords.accuracy<0)throw Error('定位精度不可用，请重试');
      const p=await convert(raw,{signal:abort.signal});if(g!==generation)return;
      const position={longitude:p.longitude,latitude:p.latitude,coordinate_system:'GCJ-02',accuracy:raw.coords.accuracy,captured_at:Math.round(raw.timestamp||now()),source:'device'};
      if(!Number.isFinite(position.longitude)||!Number.isFinite(position.latitude))throw Error('定位坐标不可用，请重试');
      if(!state.position||state.position.source!==position.source||state.position.longitude!==position.longitude||state.position.latitude!==position.latitude)revision++;
      record('conversion','SUCCESS');retries=0;state={...state,phase:'ready',position,message:position.accuracy>5000?'定位范围较大，建议手动选点后查询附近。':''};finish(null,{...position});emit();
    }catch(err){if(g===generation&&err.name!=='AbortError')fail(err,g,'conversion');}
    finally{clearTimer(conversionDeadline);if(g===generation){conversionTimer=null;conversion=null;const next=queued;queued=null;if(next)void process(next,g);}}
  }
  function begin(recovery=false){
    if(state.phase==='locating'&&waiter)return waiter.promise;
    clear();generation++;if(!recovery)retries=0;const g=generation;started=now();
    state={...state,enabled:true,following:recovery?state.following:true,phase:'locating',message:recovery?'正在重试更新位置…':'正在获取位置…'};emit();
    let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});waiter={promise,resolve,reject};
    if(!geolocation?.watchPosition){fail(Error('此浏览器不支持定位，可以手动选点。'),g);return promise;}
    // Native acquisition has its own timeout; this guard also bounds a stuck permission request.
    deadline=setTimer(()=>fail({code:3},g,'overall_wait'),30000);
    try{const id=geolocation.watchPosition(raw=>{if(g===generation)void process(raw,g);},err=>fail(err,g),{enableHighAccuracy:true,maximumAge:15000,timeout:12000});if(g===generation)watch=id;else geolocation.clearWatch(id);}catch(err){fail(err,g);}
    return promise;
  }
  function stop(){revision++;record('cancel','STOPPED');generation++;clear();finish(Object.assign(Error('已关闭定位'),{name:'AbortError'}));state={phase:'off',enabled:false,following:false,position:null,message:''};emit();}
  function manual(p){stop();if(!Number.isFinite(p.longitude)||!Number.isFinite(p.latitude)||Math.abs(p.longitude)>180||Math.abs(p.latitude)>90)throw Error('请选择有效的地图位置');state={phase:'ready',enabled:false,following:true,message:'手动选择的位置',position:{longitude:p.longitude,latitude:p.latitude,accuracy:0,captured_at:now(),coordinate_system:'GCJ-02',source:'manual'}};emit();return {...state.position};}
  const changed=()=>{if(!state.enabled)return;if(visibility.hidden){record('cancel','BACKGROUND');generation++;clear();finish(Object.assign(Error('页面已转入后台，请返回后重试'),{name:'AbortError'}));state={...state,phase:'paused',message:'定位已暂停，返回前台后更新'};emit();}else void begin(true).catch(()=>{});};
  visibility?.addEventListener?.('visibilitychange',changed);
  return {start:()=>begin(),stop,manual,get:()=>({...state,position:state.position?{...state.position}:null}),snapshot:()=>state.phase!=='off'&&usableLocation(state.position,now())?{...state.position}:null,
    availability(){const p=this.snapshot();return {available:!!p,...(p?{source:p.source,revision:namespace+':'+revision,age_ms:Math.max(0,now()-p.captured_at)}:{})};},diagnostics:()=>diagnostics.map(x=>({...x})),
    follow(){state={...state,following:true};emit();},unfollow(){state={...state,following:false};emit();},subscribe(fn){listeners.add(fn);fn({...state,position:state.position?{...state.position}:null});return ()=>listeners.delete(fn);},dispose(){stop();visibility?.removeEventListener?.('visibilitychange',changed);listeners.clear();}};
}
export const currentLocation=createLocationController();
