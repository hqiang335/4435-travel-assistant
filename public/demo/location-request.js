import {currentLocation} from './current-location.js';
import {readAssistantStream} from './assistant-stream.js';

// Position is sent only after a model tool requests it. Both requests belong to
// one user turn and one assistant message; no intermediate denial is rendered.
export async function requestAssistantWithLocation(payload,{signal,headers={},onEvent=()=>{},fetcher=fetch,location=currentLocation}={}){
  let next={...payload,location_status:location.availability()},transferred=!!payload.location_context;
  for(;;){
    signal?.throwIfAborted();
    const response=await fetcher('/api/assistant',{method:'POST',headers:{...headers,'Content-Type':'application/json',Accept:'application/x-ndjson'},cache:'no-store',signal,body:JSON.stringify(next)});
    const result=await readAssistantStream(response,event=>{
      if(event.type==='answer'&&event.blocks?.some(b=>b.type==='location_request')&&location.snapshot()&&!transferred)return;
      return onEvent(event);
    });
    const requested=result.needs_location||result.blocks?.some(b=>b.type==='location_request');
    if(!requested||transferred)return result;
    const snapshot=location.snapshot();
    if(!snapshot)return result.needs_location?{...result,answer:'当前没有可用位置，请获取当前位置或手动选点后继续。',blocks:[{type:'location_request'}]}:result;
    signal?.throwIfAborted();transferred=true;
    next={...next,location_status:location.availability(),location_context:structuredClone(snapshot),evidence_session:result.evidence_session||next.evidence_session,conversation_state:result.conversation_state||next.conversation_state};
  }
}
