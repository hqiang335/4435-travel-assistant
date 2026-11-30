export function conversationState(thread,trip){
 const state=structuredClone(thread?.conversation_state||{entities:[],last_place_id:null,pending_change:null});
 const entities=new Map((state.entities||[]).map(p=>[p.provider_id,p]));
 for(const m of thread?.messages||[])for(const b of m.blocks||[]){
  if(b.type==='places')for(const p of b.places||[])entities.set(p.provider_id,{provider_id:p.provider_id,name:p.name,...(p.city?{city:p.city}:{})});
  if(b.type==='proposal')for(const p of Object.values(b.proposal.next?.place_refs||{}))if(p.providerId)entities.set(p.providerId,{provider_id:p.providerId,name:p.name});
 }
 state.entities=[...entities.values()].slice(-20);
 if(state.pending_change?.proposal_id&&trip.accepted_proposals?.includes(state.pending_change.proposal_id))state.pending_change={...state.pending_change,status:'accepted'};
 else if(state.pending_change?.status==='accepted'){state.pending_change={status:'unavailable',issue:'之前保存的调整已撤回或被后续修改替代，请以当前正式行程为准。'};state.local_draft=null;}
 if(state.pending_change?.base_version!==undefined&&state.pending_change.base_version!==trip.version&&state.pending_change.status!=='accepted'){state.pending_change={status:'unavailable',issue:'正式行程已更新，旧方案须重新核算。'};state.local_draft=null;}
 return state;
}
export function readingPosition(pane){return pane?{top:pane.scrollTop,atBottom:pane.scrollHeight-pane.clientHeight-pane.scrollTop<72}:{top:0,atBottom:true};}
