// Share provider pacing between background cards, chat and itinerary calculations.
// Custom fetch dependencies bypass this adapter in deterministic tests.
const starts=new Map();
const pause=(ms,signal)=>new Promise((resolve,reject)=>{
  if(signal?.aborted){reject(signal.reason);return;}
  const stop=()=>{clearTimeout(timer);reject(signal.reason);};
  const timer=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},Math.max(0,ms));
  signal?.addEventListener('abort',stop,{once:true});
});
export async function amapFetch(url,options={}) {
  const {onAttempt,...fetchOptions}=options;
  const path=new URL(url).pathname;
  for(let attempt=0;attempt<2;attempt++) {
    const now=Date.now(),start=Math.max(now,starts.get(path)||0);starts.set(path,start+700);
    await pause(start-now,options.signal);
    onAttempt?.({path,attempt:attempt+1});
    const response=await fetch(url,fetchOptions);
    if(!attempt&&response.ok){const body=await response.clone().json().catch(()=>null);if(['10019','10020','10021'].includes(String(body?.infocode))){await pause(1100,options.signal);continue;}}
    return response;
  }
}
