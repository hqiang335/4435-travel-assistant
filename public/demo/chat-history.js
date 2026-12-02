import {esc, icon} from './ui-controls.js';
import {discussionLabel} from './assistant-scope.js';
import {renderBlocks, revealSourceRecord} from './assistant-blocks.js';
import {tripDatesLabel} from './trip-library.js';

export function historyListHTML(entries,trips,activeTrip,currentThread) {
  const groups=new Map(),owners=new Map(trips.map(trip=>[trip.id,trip]));
  for(const row of entries){
    if(!groups.has(row.tripId))groups.set(row.tripId,[]);
    groups.get(row.tripId).push(row);
  }
  if(!groups.size)return '<p class="history-empty">还没有保存的对话。发送消息、留下草稿或新建对话后，会显示在这里。</p>';
  return Array.from(groups,([id,rows])=>{
    const owner=owners.get(id), first=rows.find(row=>row.tripTitle)||rows[0];
    const name=owner?.title||first.tripTitle||first.city||'之前的行程';
    const date=owner?tripDatesLabel(owner):first.tripDate;
    const meta=[date,id===activeTrip?'当前行程':!owner?'原行程已移除':''].filter(Boolean).join(' · ');
    const items=rows.map(row=>`<div class="history-row"><button type="button" data-chat-thread="${esc(row.id)}"${row.id===currentThread?' aria-current="true"':''}><strong>${esc(row.label)}</strong><small>${esc(discussionLabel(row.scope))}</small></button><button type="button" data-chat-delete="${esc(row.id)}" aria-label="删除对话：${esc(row.label)}" title="删除对话">${icon('trash')}</button></div>`).join('');
    return `<section class="history-trip"><h3>${esc(name)}</h3><p>${esc(meta)}</p>${items}</section>`;
  }).join('');
}

export function showConversationPreview(thread,owner,{modal,back,resume}) {
  const origin=owner?.title||thread.tripTitle||thread.city||'之前的行程';
  const detail=[origin,owner?tripDatesLabel(owner):thread.tripDate,discussionLabel(thread.scope)].filter(Boolean).join(' · ');
  modal(thread.title||'历史对话',
    `<p class="history-origin">${esc(detail)}</p><div class="history-transcript assistant-v2"></div>`,
    '<button type="button" class="secondary" data-archive-back>返回历史</button>'+
    (owner?'<button type="button" class="primary" data-archive-resume>回到原行程继续</button>':'<small class="history-unavailable">原行程已移除 · 仅供查阅</small>'));
  const dialog=document.getElementById('modal'),body=dialog.querySelector('.history-transcript');
  const template=document.createElement('template');
  template.innerHTML=thread.messages.map(m=>`<article class="place-chat-message ${m.role==='user'?'user':'assistant'}">${m.role==='user'?'<p>'+esc(m.content)+'</p>':renderBlocks(m)}</article>`).join('');
  // An archived proposal or place card must never operate on the viewing trip.
  for(const button of template.content.querySelectorAll('button:not([data-source-record])')){
    if(button.hasAttribute('data-previously-accepted'))button.replaceWith(document.createTextNode(button.textContent));
    else button.remove();
  }
  body.append(template.content);
  if(thread.draft?.trim()){
    const draft=document.createElement('p');draft.className='archive-draft';draft.textContent='草稿 · '+thread.draft;body.append(draft);
  }else if(!thread.messages.length)body.textContent='这段对话还没有消息';
  body.onclick=event=>{const citation=event.target.closest('[data-source-record]');if(citation)revealSourceRecord(citation);};
  dialog.querySelector('[data-archive-back]').onclick=back;
  const go=dialog.querySelector('[data-archive-resume]');
  if(go)go.onclick=async()=>{go.disabled=true;try{await resume();}finally{go.disabled=false;}};
}
