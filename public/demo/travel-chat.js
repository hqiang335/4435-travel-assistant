import {conversationState,readingPosition} from './conversation-state.js';
import {openPreferencePanel} from './preference-panel.js';
import {readPreferences,hasPreferences} from './trip-preferences.js';
import {discussionChoices,sameScope} from './assistant-scope.js';
import {icon} from './mobile-ui.js';
import {isDesktop, panelMotion, installDraggableLauncher} from './ui-interactions.js';
import {newId} from './id.js';
import {threadsFor,newThread,updateThread,migrateOldThreads,memoryContext,forgetMemory,deleteThread} from './assistant-memory.js';
import {renderBlocks,revealSourceRecord,escapeHTML as e} from './assistant-blocks.js';
import {rememberPlace} from './places-client.js';
import {readAssistantStream} from './assistant-stream.js';
import {syncProposalControls} from './proposal-state.js';
import {currentLocation} from './current-location.js';
import {openLocationPanel} from './location-panel.js';
import {privateLocationBlocks,locationRoute} from './location-routes.js';
export function installTravelAssistant(hooks) {
  const bubble=document.createElement('button');bubble.type='button';bubble.className='assistant-bubble';bubble.setAttribute('aria-label','打开旅行助手');bubble.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3c1 5.5 3.5 8 9 9-5.5 1-8 3.5-9 9-1-5.5-3.5-8-9-9 5.5-1 8-3.5 9-9Z"/></svg><span class="launcher-label">旅行助手</span>';document.body.append(bubble);
  let drawer=null,thread=null,context=null,busy=false,saving=false,controller=null,progress=[],error='',historyOpen=false,memoryOpen=false,threads=[],scroll=0,draftTimer=null;
  const save=change=>updateThread(thread.id,t=>{if(!t)throw Error('对话已失效');change(t);t.updated=Date.now();return t;}).then(t=>thread=t);
  const launcher=installDraggableLauncher(bubble);
  const syncControls=()=>{if(drawer&&thread)syncProposalControls(drawer,thread,{trip:hooks.getContext()?.trip,busy,saving});};
  const proposalClock=setInterval(syncControls,1000);
  window.addEventListener('pagehide',()=>clearInterval(proposalClock),{once:true});
  // A synchronous tab-local copy closes the debounce/unload window. IndexedDB
  // remains the durable conversation store; the copy is cleared when sent.
  const draftKey=id=>'manxing-assistant-draft:'+id;
  function stashDraft(id,value){try{sessionStorage.setItem(draftKey(id),value);}catch{/* IndexedDB still saves the conversation. */}}
  function restoredDraft(t){try{return sessionStorage.getItem(draftKey(t.id))??t.draft;}catch{return t.draft;}}

  function refresh(){
    bubble.hidden=!hooks.getContext()||!!drawer;
    launcher.refresh();
  }
  function isolateBackground(open) {
    const app=document.getElementById('app'), mobile=open&&!isDesktop();
    document.body.classList.toggle('mobile-chat-open',mobile);
    if(app){app.inert=mobile;if(mobile)app.setAttribute('aria-hidden','true');else app.removeAttribute('aria-hidden');}
  }
  function close(){
    if(!drawer)return;
    clearTimeout(draftTimer);const draft=thread.draft;stashDraft(thread.id,draft);
    void updateThread(thread.id,t=>{t.draft=draft;return t;}).catch(err=>hooks.toast(err.message));
    if(!historyOpen)scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;
    const old=drawer;drawer=null;old.inert=true;old.setAttribute('aria-hidden','true');
    void panelMotion(old,false,isDesktop()?'x':'y').then(()=>{
      old.remove();
      if(!drawer){document.body.classList.remove('chat-is-open');isolateBackground(false);refresh();bubble.focus({preventScroll:true});}
    });
  }
  function viewport(){
    if(!drawer)return;
    const visible=window.visualViewport,desktop=isDesktop();
    const top=desktop?Math.max(80,document.querySelector('.app-header')?.getBoundingClientRect().bottom+12||80):(visible?.offsetTop||0);
    const height=desktop?innerHeight-top-12:(visible?.height||innerHeight);
    drawer.style.top=top+'px';drawer.style.height=Math.max(0,height)+'px';
    drawer.classList.toggle('keyboard-open',!desktop&&height<innerHeight-120);
    isolateBackground(true);
  }
  window.visualViewport?.addEventListener('resize',viewport);
  window.visualViewport?.addEventListener('scroll',viewport);
  window.addEventListener('resize',viewport);
  window.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&drawer&&!document.querySelector('#modal[open], .trip-preference-panel[open]')){ev.preventDefault();close();}});
  async function open(scope,question) {
    const fresh=hooks.getContext();if(!fresh)return;
    if(busy&&(question||scope&&!sameScope(thread?.scope,scope))){hooks.toast('请先停止当前查询，再切换讨论对象或提问。');return;}
    if(busy&&context?.trip.id!==fresh.trip.id)controller?.abort();
    context=fresh;hooks.prepare?.();
    try {
      await migrateOldThreads();threads=await threadsFor(context.trip.id);
      if(!thread||thread.tripId!==context.trip.id||scope&&!sameScope(thread.scope,scope)) {
        thread=scope?threads.find(t=>sameScope(t.scope,scope)):threads[0];
        if(!thread) {thread=newThread(context,scope);await updateThread(thread.id,()=>thread);}
        scroll=0;
      }
      thread=await updateThread(thread.id,t=>{t.draft=restoredDraft(t);return t;});
      if(thread.status==='running'&&!busy) {await save(t=>{t.status='interrupted';for(const message of t.messages)if(message.partial)message.partial_note='回答尚未完成，以上内容已保留。';t.events.push({type:'interrupted',at:Date.now()});});error='上次查询被中断。已显示的内容已保存，可以继续上一问。';}
      const entering=!drawer;
      if(!drawer){drawer=document.createElement('section');drawer.className='travel-chat assistant-v2';drawer.setAttribute('role','dialog');drawer.setAttribute('aria-label','旅行助手');document.body.append(drawer);document.body.classList.add('chat-is-open');bind();}
      render();viewport();refresh();if(entering){void panelMotion(drawer,true,isDesktop()?'x':'y');drawer.querySelector('.chat-back').focus({preventScroll:true});}if(question)void ask(question);
    }catch(err){hooks.toast(err.message);}
  }
  function title(){return thread.scope.type==='place'?thread.scope.name:thread.scope.type==='day'?'DAY '+thread.scope.day+' · '+context.trip.city:context.trip.city+'之旅';}
  function render(toEnd=false) {
    if(!drawer)return;
    const preferences=readPreferences(thread.memory,thread.tripId),memories=hasPreferences(preferences)?[preferences]:[],current=hooks.getContext();
    thread.conversation_state=conversationState(thread,current.trip);
    for(const m of thread.messages){const p=m.blocks?.find(b=>b.type==='proposal')?.proposal,pending=thread.conversation_state?.pending_change;if(!p)continue;if(m.accepted&&!current.trip.accepted_proposals?.includes(p.id)){m.accepted=false;m.invalidated='已撤回或被后续修改替代';}if(m.accepted)continue;if(p.base_version!==current.trip.version)m.invalidated='行程已更新，请重新生成';else if(pending?.status==='cancelled')m.invalidated='已取消这份预览';else if(pending?.proposal_id&&pending.proposal_id!==p.id)m.invalidated='已有更新的预览';}
    const choices=discussionChoices(current.trip),picked=choices.find(c=>sameScope(c.scope,thread.scope));
    const scopeOptions=choices.map(c=>`<option value="${e(c.value)}" ${sameScope(c.scope,thread.scope)?'selected':''}>${c.group?'　↳ ':''}${e(c.label)}</option>`).join('');
    drawer.innerHTML=`<header class="chat-head"><button type="button" class="chat-back" aria-label="收起旅行助手" data-chat-close>‹</button><div><small>慢行 · 旅行助手</small><h2>${e(title())}</h2></div><button class="assistant-history" data-chat-history aria-label="历史对话" aria-expanded="${historyOpen}" aria-controls="assistant-history-list">${historyOpen?'返回对话':'历史'}</button></header>
      <div class="assistant-context"><label>正在讨论 <select aria-label="讨论范围" data-chat-scope ${busy?'disabled':''}>${scopeOptions}${!picked&&thread.scope.place_id?`<option value="external" selected>${e(thread.scope.name)}</option>`:''}<option value="search">搜索其他地点…</option></select></label><button data-chat-memory>偏好${memories.length?' · '+memories.length:''}</button><button type="button" class="chat-nearby" data-chat-nearby aria-label="按当前位置找附近">找附近</button></div>
      <div class="chat-scroll place-chat">${historyOpen?`<section class="assistant-history-list" id="assistant-history-list" aria-label="历史对话列表"><button data-chat-new>＋ 新对话</button>${threads.map(t=>`<div><button data-chat-thread="${e(t.id)}">${e(t.title)}<small>${e(t.scope.name||('DAY '+(t.scope.day||1)))}</small></button><button data-chat-delete="${e(t.id)}" aria-label="删除对话：${e(t.title)}">删除</button></div>`).join('')}<p class="small">删除只移除对话。旅行偏好可在“偏好”中忘记。</p></section>`:''}
      ${(historyOpen?[]:thread.messages).map(m=>`<article class="place-chat-message ${m.role==='user'?'user':'assistant'}" data-message-id="${e(m.id)}">${m.role==='user'?'<p>'+e(m.content)+'</p>':renderBlocks(m)}</article>`).join('')}
      ${!historyOpen&&!thread.messages.length?`<div class="assistant-welcome"><span>${icon('sparkle')}</span><h3>一起把这趟旅行安排好</h3><p>找一家想坐下来的茶馆，或把今天的路线排得更顺。</p><div><button data-chat-prompt="帮我优化第${context.day}天的景点顺序">优化 DAY ${context.day}</button><button data-chat-prompt="宽窄巷子有哪些正餐和茶馆值得去？">找正餐和茶馆</button></div></div>`:''}
      <div class="place-chat-status" role="status">${e(busy?progress.at(-1)||'正在查询…':error)}${error&&!busy?'<button data-chat-retry>继续上一问</button>':''}</div><span class="chat-announcer" aria-live="polite"></span></div>
      <form class="place-question-form chat-compose"><input name="question" aria-label="追问" maxlength="1000" placeholder="说说你想怎么安排…" value="${e(thread.draft)}" autocomplete="off" required><button type="${busy?'button':'submit'}" class="primary" ${busy?'data-chat-stop':''}>${busy?'停止':'发送'}</button></form>`;
    syncControls();
    const sc=drawer.querySelector('.chat-scroll'),last=drawer.querySelector('.place-chat-message:last-of-type');
    sc.scrollTop=historyOpen?0:toEnd?(last&&!busy?last.offsetTop-sc.offsetTop:sc.scrollHeight):scroll;
  }
  function patchAnswer(message) {
    if(!drawer||historyOpen)return;
    const pane=drawer.querySelector('.chat-scroll'),top=pane.scrollTop,follow=pane.scrollHeight-pane.clientHeight-top<72;
    let node=[...pane.querySelectorAll('[data-message-id]')].find(item=>item.dataset.messageId===message.id);
    if(!node){node=document.createElement('article');node.className='place-chat-message assistant streaming';node.dataset.messageId=message.id;pane.insertBefore(node,pane.querySelector('.place-chat-status'));}
    const open=[...node.querySelectorAll('details[open]')].map(item=>item.dataset.sourceRecordDetail||item.className);
    node.setAttribute('aria-busy',message.partial?'true':'false');node.innerHTML=renderBlocks(message);syncControls();
    for(const details of node.querySelectorAll('details'))if(open.includes(details.dataset.sourceRecordDetail||details.className))details.open=true;
    if(follow)pane.scrollTop=pane.scrollHeight;else pane.scrollTop=top;
    scroll=pane.scrollTop;
    const announcer=drawer.querySelector('.chat-announcer');if(announcer)announcer.textContent=message.partial?'回答已有新内容':'回答已完成';
  }
  async function ask(question,retry=false,extra={}) {
    const q=question?.trim();if(!q||busy)return;if(saving){hooks.toast('正在保存行程，请保存完成后再发送。');return;}
    const fresh=hooks.getContext();if(!fresh||fresh.trip.id!==thread.tripId){error='当前旅行已切换，请重新打开助手';render();return;}
    historyOpen=false;context=fresh;busy=true;error='';progress=[];controller=new AbortController();stashDraft(thread.id,'');
    const runId=newId(),threadId=thread.id;
    const previousPartial=retry&&thread.messages.at(-1)?.partial?thread.messages.at(-1):null;
    const answerId=previousPartial?.id||newId();let streamed=false,completed=false,continueLocation=false;
    const timing={started_at:performance.now(),first_status_ms:null,first_content_ms:null,complete_ms:null};
    try {
      await save(t=>{t.draft='';t.status='running';t.run_id=runId;if(!retry){const m={id:newId(),role:'user',content:q,scope:structuredClone(t.scope)};t.messages.push(m);if(t.messages.length===1)t.title=q.slice(0,36);}t.events.push({type:'started',id:runId,at:Date.now(),question:q});});
      render(true);
      if(thread.messages.at(-1)?.memory_action?.type==='forget'){
        const count=thread.messages.at(-1).memory_action.count;
        await save(t=>{t.messages.push({id:newId(),role:'assistant',content:'已忘记这 '+count+' 条偏好，后续建议不再沿用。',blocks:[]});t.status='idle';});return;
      }
      const memory=memoryContext(thread),sentRevision=memory.revision;
      // The fresh official trip always replaces any old conversation summary.
      const previous=thread.messages.slice(thread.memory.context_reset_index||0).reverse().find(m=>m.role==='assistant'&&m.task);
      const previousPlaces=(thread.messages.slice(thread.memory.context_reset_index||0).findLast(m=>m.blocks?.some(b=>b.type==='places'))?.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
      const response=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},cache:'no-store',signal:controller.signal,body:JSON.stringify({question:q,trip:fresh.trip,day:thread.scope.day||fresh.day,scope:thread.scope,memory,conversation_id:thread.id,evidence_session:thread.evidence_session,conversation_state:conversationState(thread,fresh.trip),previous:previous?.task,recent_places:previousPlaces.slice(0,6).map(p=>({provider_id:p.provider_id,name:p.name})),exclude_ids:previousPlaces.map(p=>p.provider_id).slice(0,30),...extra})});
      const result=await readAssistantStream(response,async event=>{
        if(controller.signal.aborted)return;
        if(event.type==='session'){
          const stored=await updateThread(threadId,t=>{if(t?.run_id===runId)t.evidence_session=event.evidence_session;return t;});if(thread.id===threadId)thread=stored;return;
        }
        if(event.type==='progress'){
          const label=event.label;if(timing.first_status_ms===null)timing.first_status_ms=performance.now()-timing.started_at;
          if(progress.at(-1)!==label)progress.push(label);if(drawer&&thread.id===threadId)drawer.querySelector('.place-chat-status').textContent=label;
          await updateThread(threadId,t=>{if(t?.run_id===runId)t.events.push({type:'progress',run_id:runId,label,at:Date.now()});return t;});return;
        }
        if(event.type==='checkpoint'){event.blocks=privateLocationBlocks(event.blocks);
          const stored=await updateThread(threadId,t=>{if(t.run_id!==runId||t.memory.revision!==sentRevision)return t;
            if(event.conversation_state)t.conversation_state=event.conversation_state;
            const message={id:answerId,role:'assistant',content:'已取得以下资料，正在完成回答。',blocks:event.blocks||[],sources:event.sources||[],route_evidence:event.route_evidence||[],partial:true,run_id:runId};
            const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else if(t.messages[index].partial)t.messages[index]=message;return t;});
          streamed=true;if(thread.id===threadId){thread=stored;patchAnswer(thread.messages.find(m=>m.id===answerId));}return;
        }
        if(event.type==='answer'&&event.answer){event.blocks=privateLocationBlocks(event.blocks);
          if(timing.first_content_ms===null)timing.first_content_ms=performance.now()-timing.started_at;
          const message={id:answerId,role:'assistant',content:event.answer,sources:event.sources||[],blocks:event.blocks||[],partial:true,partial_note:event.complete?'':'正在补充其余内容…',run_id:runId};
          const stored=await updateThread(threadId,t=>{
            if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。');
            const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
            return t;
          });
          streamed=true;if(thread.id===threadId){thread=stored;patchAnswer(message);}
        }
      });
      if(!result.ok)throw Error(result.message||'这次查询没有完成');
      result.blocks=privateLocationBlocks(result.blocks);
      continueLocation=!extra.location_context&&result.blocks.some(b=>b.type==='location_request')&&!!currentLocation.snapshot();
      timing.complete_ms=performance.now()-timing.started_at;
      const stored=await updateThread(threadId,t=>{
        if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。请重新提问');
        const message={id:answerId,role:'assistant',content:result.answer,blocks:result.blocks,sources:result.sources,task:result.task,steps:progress,observability:result.observability,client_timing:timing,route_evidence:result.route_evidence};
        const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
        if(result.conversation_state){t.conversation_state=result.conversation_state;const pending=t.conversation_state.pending_change;for(const old of t.messages){const oldProposal=old.blocks?.find(b=>b.type==='proposal')?.proposal;if(oldProposal&&!old.accepted&&((pending?.status==='cancelled')||(pending?.proposal_id&&pending.proposal_id!==oldProposal.id)))old.invalidated=pending.status==='cancelled'?'已取消这份预览':'已有更新的预览';}}
        t.evidence_session=result.evidence_session||t.evidence_session;t.status='idle';t.updated=Date.now();t.events.push({type:'completed',run_id:runId,at:Date.now()});return t;
      });
      completed=true;if(thread.id===threadId){thread=stored;patchAnswer(thread.messages.find(m=>m.id===answerId));for(const old of thread.messages.filter(m=>m.invalidated))patchAnswer(old);}
      for(const p of (result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places))if(p.location)rememberPlace(p);
      hooks.recommend?.((result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places),result.anchor?.id);
    }catch(err){error=err.name==='AbortError'?'已停止查询，已显示的内容保留。':err.message;const stored=await updateThread(threadId,t=>{if(t?.run_id===runId){t.status='interrupted';const message=t.messages.find(m=>m.id===answerId);if(message){message.partial=true;message.partial_note=err.name==='AbortError'?'用户已停止这次查询，不自动续答；以上资料保留。':'回答尚未完成，以上内容已保留。';message.client_timing=timing;message.observability=err.details?.observability;}else if(err.name==='AbortError'){t.messages.push({id:answerId,role:'assistant',content:'用户已停止这次查询，不自动续答。正式行程及原有待接受方案保持。',blocks:[],run_id:runId});}t.events.push({type:'interrupted',run_id:runId,at:Date.now(),code:err.details?.code});}return t;}).catch(()=>null);if(stored&&thread.id===threadId){thread=stored;const message=thread.messages.find(m=>m.id===answerId);if(message)patchAnswer(message);}}
    finally{
      busy=false;
      syncControls();
      if(drawer&&thread.id===threadId){
        if(!streamed&&!completed){scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;render();}
        else{const button=drawer.querySelector('.chat-compose button');if(button){button.type='submit';button.removeAttribute('data-chat-stop');button.textContent='发送';}const select=drawer.querySelector('[data-chat-scope]');if(select)select.disabled=false;const status=drawer.querySelector('.place-chat-status');if(status)status.innerHTML=e(error)+(error?'<button data-chat-retry>继续上一问</button>':'');}
      }
    }
    if(continueLocation&&drawer&&thread.id===threadId&&thread.run_id===runId){const snapshot=currentLocation.snapshot();if(snapshot)void ask(q,true,{location_context:snapshot});}
  }
  function bind() {
    drawer.addEventListener('load',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=false;},true);
    drawer.addEventListener('error',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=true;},true);
    drawer.addEventListener('input',ev=>{if(ev.target.name==='question'){thread.draft=ev.target.value;stashDraft(thread.id,thread.draft);clearTimeout(draftTimer);const id=thread.id,value=thread.draft;draftTimer=setTimeout(()=>updateThread(id,t=>{t.draft=value;return t;}).catch(err=>hooks.toast(err.message)),180);}});
    drawer.addEventListener('submit',ev=>{ev.preventDefault();clearTimeout(draftTimer);void ask(drawer.querySelector('[name=question]').value);});
    drawer.addEventListener('change',async ev=>{if(ev.target.matches('[data-chat-scope]')&&!busy){const value=ev.target.value;
      if(value==='search'){scroll=readingPosition(drawer.querySelector('.chat-scroll')).top;render();hooks.pickTopic?.(async scope=>{await changeScope(scope);});return;}
      const choice=discussionChoices(hooks.getContext().trip).find(c=>c.value===value);if(choice)await changeScope(choice.scope);
    }});
    drawer.addEventListener('click',async ev=>{
      const b=ev.target.closest('button');if(!b)return;
      try {
        if(b.dataset.sourceRecord){revealSourceRecord(b);return;}
        if(b.hasAttribute('data-chat-close')){close();return;}
        if(b.hasAttribute('data-chat-stop')){controller?.abort();return;}
        if(b.dataset.chatForget){controller?.abort();await save(t=>forgetMemory(t,b.dataset.chatForget));render();return;}
        if(b.hasAttribute('data-chat-history')){if(!historyOpen)scroll=drawer.querySelector('.chat-scroll').scrollTop;historyOpen=!historyOpen;render();threads=await threadsFor(context.trip.id);if(historyOpen)render();drawer?.querySelector('[data-chat-history]')?.focus({preventScroll:true});return;}
        if(b.hasAttribute('data-chat-memory')){if(busy||saving){hooks.toast('当前查询或保存完成后可编辑偏好。');return;}scroll=readingPosition(drawer.querySelector('.chat-scroll')).top;openPreferencePanel(thread,{save,onSaved:()=>render(),toast:hooks.toast});return;}
        if(busy||saving)return;
        if(b.hasAttribute('data-chat-nearby')){openLocationPanel({onPickMap:hooks.pickLocation,onUse:p=>void ask('以我当前选择的位置为中心，结合已保存的偏好，推荐附近值得去的景点和餐厅，各精选两家；只推荐，不改行程。',false,{location_context:p})});return;}
        if(b.hasAttribute('data-assistant-location')){const q=[...thread.messages].reverse().find(m=>m.role==='user')?.content;openLocationPanel({onPickMap:hooks.pickLocation,onUse:p=>{if(q)void ask(q,true,{location_context:p});}});return;}
        if(b.dataset.assistantRefresh){void ask('更新核算当前待接受的调整草案，地点、停留、顺序与交通方式都按草案保留。先给新预览，不要保存。');return;}
        if(b.dataset.chatDelete){try{sessionStorage.removeItem(draftKey(b.dataset.chatDelete));}catch{/* optional */}await deleteThread(b.dataset.chatDelete);threads=await threadsFor(context.trip.id);if(thread.id===b.dataset.chatDelete){thread=threads[0]||newThread(context);thread=await updateThread(thread.id,t=>t||thread);}render();return;}
        if(b.dataset.chatThread){thread=await updateThread(b.dataset.chatThread,t=>{if(t)t.draft=restoredDraft(t);return t;})||thread;historyOpen=false;scroll=0;error='';render(true);return;}
        if(b.hasAttribute('data-chat-new')){thread=newThread(context);await updateThread(thread.id,()=>thread);historyOpen=false;scroll=0;error='';render();return;}
        if(b.dataset.chatPrompt){void ask(b.dataset.chatPrompt);return;}
        if(b.hasAttribute('data-chat-retry')){void ask([...thread.messages].reverse().find(m=>m.role==='user')?.content,true);return;}
        if(b.dataset.assistantPreview){const button=[...drawer.querySelectorAll('[data-assistant-accept]')].find(x=>x.dataset.assistantAccept===b.dataset.assistantPreview),pane=drawer.querySelector('.chat-scroll');if(button&&pane){const card=button.closest('.assistant-proposal');pane.scrollTop+=card.getBoundingClientRect().top-pane.getBoundingClientRect().top-8;scroll=pane.scrollTop;}return;}
        if(b.dataset.assistantChoose){const id=b.dataset.assistantChoose,p=thread.messages.flatMap(m=>(m.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places)).findLast(p=>p.provider_id===id);if(p)void ask('选择这家：'+p.name+'，按刚才的位置和停留要求给我预览。',false,{selected_candidate_id:id});return;}
        if(b.dataset.assistantViewRoute){const [mid,index]=b.dataset.assistantViewRoute.split('|'),message=thread.messages.find(m=>m.id===mid),saved=index===undefined?message?.blocks?.find(x=>x.type==='route'):message?.blocks?.[Number(index)];if(!saved)return;const block=locationRoute(saved);if(block){close();hooks.showRoute?.(block,()=>open());}else{void ask('按我当前的位置，重新查询到'+saved.to.name+'的'+({walking:'步行',cycling:'骑行',driving:'驾车',transit:'公交',subway:'地铁'}[saved.route.mode]||'步行')+'路线，不改行程。');}return;}
        const id=b.dataset.assistantMap||b.dataset.assistantAdd||b.dataset.assistantRoute;
        if(id) {
          const places=thread.messages.flatMap(m=>(m.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places));const p=places.findLast(p=>p.provider_id===id);
          if(b.dataset.assistantRoute){const scope=structuredClone(thread.scope);close();await hooks.routePlace?.(id,scope,()=>open());return;}
          if(b.dataset.assistantAdd){close();await hooks.addPlace(id,()=>open());return;}
          close();await hooks.showPlace(id,()=>open());return;
        }
        if(b.dataset.assistantAccept) {
          const proposalId=b.dataset.assistantAccept;
          const m=thread.messages.find(m=>m.blocks?.some(block=>block.type==='proposal'&&block.proposal.id===proposalId)),proposal=m?.blocks.find(block=>block.type==='proposal').proposal;if(!proposal||m.invalidated)return;if(Date.now()>=proposal.expires_at){void ask('更新核算当前待接受的调整草案，地点、停留、顺序与交通方式都按草案保留。先给新预览，不要保存。');return;}
          scroll=readingPosition(drawer.querySelector('.chat-scroll')).top;
          saving=true;for(const field of drawer.querySelectorAll('.chat-compose input,.chat-compose button,[data-chat-scope]'))field.disabled=true;
          b.disabled=true;b.textContent='正在保存…';
          try{const accepted=await hooks.accept(proposal,thread.id,m.route_evidence);
          if(accepted){await save(t=>{t.messages.find(x=>x.id===m.id).accepted=true;t.messages.find(x=>x.id===m.id).task={...t.messages.find(x=>x.id===m.id).task,status:'accepted'};if(t.conversation_state?.pending_change?.proposal_id===proposal.id)t.conversation_state.pending_change.status='accepted';t.events.push({type:'proposal_accepted',proposal_id:proposal.id,at:Date.now()});});context=hooks.getContext();render();}else{b.disabled=false;b.textContent='接受并更新行程';}
          }finally{saving=false;if(drawer){scroll=readingPosition(drawer.querySelector('.chat-scroll')).top;render();}}
        }
      }catch(err){error=err instanceof TypeError?'这一步未完成，请重新打开对话后再试':err.message;render();}
    });
  }
  async function changeScope(scope){scroll=readingPosition(drawer?.querySelector('.chat-scroll')).top;await save(t=>{t.scope=scope;t.evidence_session=undefined;t.memory.context_reset_index=t.messages.length;});error='';render();}
  async function askAboutPlace(place,question){await open();if(!busy)void ask(place.name+'：'+question,false,{query_place_id:place.place_id});}
  bubble.onclick=()=>void open();refresh();
  return {open,close,refresh,askAboutPlace,getScope:()=>thread?.tripId===hooks.getContext()?.trip.id?structuredClone(thread.scope):null};
}
