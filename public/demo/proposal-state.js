// One source of truth for streamed, reopened and expired proposal controls.
export function proposalControl(message, proposal, {trip, pending, busy=false, saving=false, now=Date.now()}={}) {
  if(message.accepted && (!trip || trip.accepted_proposals?.includes(proposal.id)))return {disabled:true,label:'已保存到行程'};
  if(trip && proposal.base_version!==trip.version)return {disabled:true,label:'行程已更新，请重新生成'};
  if(pending?.status==='cancelled')return {disabled:true,label:'已取消这份预览'};
  if(pending?.proposal_id && pending.proposal_id!==proposal.id)return {disabled:true,label:'已有更新的预览'};
  if(message.invalidated)return {disabled:true,label:message.invalidated};
  if(busy||saving)return {disabled:true,label:saving?'正在保存…':'查询完成后可接受'};
  if(message.partial)return {disabled:true,label:'回答尚未完成，请继续查询'};
  if(proposal.expires_at && now>=proposal.expires_at)return {disabled:false,refresh:true,label:'更新核算这份方案'};
  return {disabled:false,label:'接受并更新行程'};
}
export function syncProposalControls(root,thread,options={}) {
  for(const button of root.querySelectorAll('[data-assistant-accept]')){
    const message=thread.messages.find(m=>m.blocks?.some(b=>b.type==='proposal'&&b.proposal.id===button.dataset.assistantAccept));
    const proposal=message?.blocks.find(b=>b.type==='proposal').proposal;if(!proposal)continue;
    const state=proposalControl(message,proposal,{...options,pending:thread.conversation_state?.pending_change});
    button.disabled=state.disabled;button.textContent=state.label;
    if(state.refresh)button.dataset.assistantRefresh=proposal.id;else delete button.dataset.assistantRefresh;
  }
}
