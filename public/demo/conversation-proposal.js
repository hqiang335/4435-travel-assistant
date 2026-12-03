// The thread owns the current draft. TripStore owns the formal, accepted itinerary.
export function proposalControl(thread,trip,proposal,{busy=false,now=Date.now()}={}){
  const message=thread.messages.find(m=>m.blocks?.some(b=>b.proposal?.id===proposal.id));
  if(trip.accepted_proposals?.includes(proposal.id))return {disabled:true,label:'已保存到行程'};
  if(message?.accepted)return {disabled:true,label:'曾保存到行程'};
  if(message?.invalidated)return {disabled:true,label:message.invalidated};
  const pending=thread.conversation_state?.pending;
  if(pending?.status==='cancelled')return {disabled:true,label:'已取消这份预览'};
  const outdated=trip.version!==proposal.base_version||thread.memory.revision!==proposal.memory_revision;
  if(outdated&&pending?.proposal_id===proposal.id&&(thread.conversation_state?.draft||pending.operation==='local_group'))
    return {disabled:busy||thread.status==='running',refresh:true,label:'按最新条件重新核算'};
  if(outdated)return {disabled:true,label:'行程或偏好已更新，请重新规划'};
  if(pending&&(pending.status!=='preview'||pending.proposal_id!==proposal.id))return {disabled:true,label:'已有后续调整'};
  if(busy||thread.status==='running'||message?.partial)return {disabled:true,label:'等待本轮查询完成'};
  if(proposal.expires_at<=now)return {disabled:false,refresh:true,label:'重新核算这份草案'};
  return {disabled:false,label:'接受并更新行程'};
}

export function recordConversationState(thread,state){
  if(!state||state.trip_id!==thread.tripId)return;
  const pending=state.pending;
  if(pending&&['preview','conflict','awaiting_place','cancelled','stale'].includes(pending.status)){
    for(const message of thread.messages){
      const p=message.blocks?.find(b=>b.type==='proposal')?.proposal;
      if(p?.id===pending.proposal_id&&pending.status==='preview'&&message.invalidated==='已有后续调整')delete message.invalidated;
      if(p&&!message.accepted&&!message.invalidated&&p.id!==pending.proposal_id)
        message.invalidated=pending.status==='cancelled'?'已取消这份预览':'已有后续调整';
    }
  }
  thread.conversation_state=state;
}

export function assertCurrentProposal(thread,trip,proposal){
  const control=proposalControl(thread,trip,proposal);
  if(control.disabled||control.refresh)throw Error(control.label);
}

export function proposalTiming(proposal,now=Date.now()){
  if(!proposal.expires_at)return '接受后保存到当前旅行，可撤回。';
  const stamp=t=>new Date(t).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  return '核算于 '+stamp(proposal.expires_at-300000)+(now>=proposal.expires_at?' · 已过期，草案保留，请更新核算':' · 有效至 '+stamp(proposal.expires_at)+'（5分钟）');
}
