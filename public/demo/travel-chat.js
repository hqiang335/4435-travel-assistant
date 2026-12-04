import {planningPrompts} from './planning-prompts.js';
import {schedule} from './core.js';
import {icon} from './mobile-ui.js';
import {isDesktop, panelMotion, installDraggableLauncher, installChatResize} from './ui-interactions.js';
import {newId} from './id.js';
import {threadsFor,newThread,updateThread,migrateOldThreads,memoryContext,discussionReferences,deleteThread,conversationIndex} from './assistant-memory.js';
import {scopedKey,workspaceAccount} from './workspace-context.js';
import {historyListHTML} from './chat-history.js';
import {discussionChoices,discussionLabel,discussionOptions,resolveDiscussion,sameDiscussion} from './assistant-scope.js';
import {renderBlocks,revealSourceRecord,escapeHTML as e} from './assistant-blocks.js';
import {rememberPlace,detailHeaders} from './places-client.js';
import {rememberRoute} from './route-cache.js';
import {requestAssistantWithLocation} from './location-request.js';
import {currentLocation} from './current-location.js';
import {openLocationPanel} from './location-panel.js';
import {privateLocationBlocks,locationRoute} from './location-routes.js';
import {proposalControl,proposalTiming,recordConversationState} from './conversation-proposal.js';
import {applyPreferenceTurn,preferenceAnswer,preferenceScope,preferenceText} from './preference-records.js';
export function installTravelAssistant(hooks) {
  const bubble=document.createElement('button');bubble.type='button';bubble.className='assistant-bubble';bubble.setAttribute('aria-label','打开旅行助手');bubble.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3c1 5.5 3.5 8 9 9-5.5 1-8 3.5-9 9-1-5.5-3.5-8-9-9 5.5-1 8-3.5 9-9Z"/></svg><span class="launcher-label">旅行助手</span>';document.body.append(bubble);
  let drawer=null,thread=null,context=null,busy=false,controller=null,progress=[],error='',historyOpen=false,historyEntries=[],scroll=0,draftTimer=null,expiryTimer=null;
  let resizeChat=null;
  let navigating=false,saving=false,navigationVersion=0,historyVersion=0,historyError='';
  const changedThreads=new Set();
  const save=async change=>{
    const id=thread.id;
    const stored=await updateThread(id,t=>{if(!t)throw Error('对话已失效');change(t);t.updated=Date.now();return t;});
    if(thread?.id===id)thread=stored;
    return stored;
  };
  const launcher=installDraggableLauncher(bubble);
  // A synchronous tab-local copy closes the debounce/unload window. IndexedDB
  // remains the durable conversation store; the copy is cleared when sent.
  const draftKey=id=>scopedKey(workspaceAccount(),'manxing-assistant-draft:'+id);
  function stashDraft(id,value){try{sessionStorage.setItem(draftKey(id),value);}catch{/* IndexedDB still saves the conversation. */}}
  function restoredDraft(t){try{return sessionStorage.getItem(draftKey(t.id))??t.draft;}catch{return t.draft;}}
  function saveView(){
    if(!thread||!drawer)return;
    clearTimeout(draftTimer);
    const draft=drawer.querySelector('[name=question]')?.value??thread.draft;
    if(!historyOpen)scroll=drawer.querySelector('.chat-scroll')?.scrollTop??scroll;
    const top=scroll;
    stashDraft(thread.id,draft);
    return updateThread(thread.id,t=>{if(t){t.draft=draft;t.scrollTop=top;}return t;});
  }
  function syncNavigation(){
    if(!drawer)return;
    for(const control of drawer.querySelectorAll('[data-chat-scope],[data-chat-new],[data-chat-thread],[data-chat-delete]')){
      control.disabled=busy||navigating||saving;
    }
    const input=drawer.querySelector('[name=question]');
    if(input)input.readOnly=navigating||saving;
    if(changedThreads.size&&!busy&&!navigating&&!saving)queueMicrotask(()=>void refreshSyncedThreads([]));
  }

  function refresh(){
    const current=hooks.getContext();
    bubble.hidden=!current||!!drawer;
    if (drawer && current?.trip.id === thread?.tripId) {
      const dayChanged=current.day!==context?.day;
      if(current.trip.version!==context?.trip.version){
        const select=drawer.querySelector('[data-chat-scope]');
        if(select)select.innerHTML=discussionOptions(thread.scope,discussionChoices(current.trip));
      }
      context=current;
      reflectAcceptedProposals();
      if(dayChanged&&!busy&&thread.scope.type==='trip'&&thread.conversation_state?.discussion_days?.length)restoreDiscussionMap(current);
    }
    launcher.refresh();
  }
  function reflectAcceptedProposals() {
    clearTimeout(expiryTimer);
    if(!drawer||!thread)return;
    let expires=Infinity;
    const trip=hooks.getContext().trip;
    for (const button of drawer.querySelectorAll('[data-assistant-accept]')) {
      const id=button.dataset.assistantAccept;
      const proposal=thread.messages.flatMap(m=>m.blocks||[]).find(b=>b.proposal?.id===id)?.proposal;
      if(!proposal)continue;
      const control=proposalControl(thread,trip,proposal,{busy:busy||saving});
      button.disabled=control.disabled;button.textContent=control.label;
      const recalc=drawer.querySelector('[data-assistant-recalculate="'+CSS.escape(id)+'"]');if(recalc)recalc.disabled=control.disabled;
      const label=drawer.querySelector('[data-proposal-status="'+CSS.escape(id)+'"]');
      if(label)label.textContent=trip.accepted_proposals?.includes(id)?'这份预览已写入行程。':
        control.disabled&&control.label!=='等待本轮查询完成'?control.label+'。':proposalTiming(proposal);
      if(!control.disabled&&!control.refresh)expires=Math.min(expires,proposal.expires_at);
    }
    if(Number.isFinite(expires))expiryTimer=setTimeout(reflectAcceptedProposals,Math.max(1,expires-Date.now()+1));
  }
  function isolateBackground(open) {
    const app=document.getElementById('app'), mobile=open&&!isDesktop();
    document.body.classList.toggle('mobile-chat-open',mobile);
    if(app){app.inert=mobile;if(mobile)app.setAttribute('aria-hidden','true');else app.removeAttribute('aria-hidden');}
  }
  function close(){
    if(!drawer)return;
    navigationVersion++;historyVersion++;clearTimeout(expiryTimer);
    void saveView()?.catch(err=>hooks.toast(err.message));
    const old=drawer;drawer=null;resizeChat=null;old.inert=true;old.setAttribute('aria-hidden','true');
    return panelMotion(old,false,isDesktop()?'x':'y').then(()=>{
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
    resizeChat?.();
    isolateBackground(true);
  }
  window.visualViewport?.addEventListener('resize',viewport);
  window.visualViewport?.addEventListener('scroll',viewport);
  window.addEventListener('resize',viewport);
  window.addEventListener('keydown',ev=>{
    if(ev.key!=='Escape'||ev.defaultPrevented||!drawer||document.querySelector('#modal[open]'))return;
    if(CSS.supports('selector(select:open)')&&drawer.querySelector('select:open'))return;
    ev.preventDefault();close();
  });
  function restoreDiscussionMap(active=hooks.getContext()){
    const state=thread?.conversation_state;
    if(!active||!state||state.trip_id!==active.trip.id){hooks.recommend?.([]);return;}
    const discussionDay=thread.scope.day||active.day;
    const pins=state.discussion_days?.find(row=>row.plan.day===discussionDay)?.pins??(state.discussion_plan?.day===discussionDay?state.draft_pins||[]:[]);
    const pending=state.pending;
    const proposal=pending?.status==='preview'&&pending.base_version===active.trip.version&&pending.memory_revision===thread.memory.revision&&
      thread.messages.flatMap(m=>m.blocks||[]).find(b=>b.proposal?.id===pending.proposal_id)?.proposal;
    const plannedIds=new Set((proposal?.after||[]).filter(r=>r.day===discussionDay).map(r=>proposal.next.place_refs[r.place]?.providerId));
    const visible=proposal&&(proposal.scope_days||[proposal.day]).includes(discussionDay)
      ?[...new Map([...pins,...(state.preview_pins||[])].filter(p=>plannedIds.has(p.provider_id)).map(p=>[p.provider_id,p])).values()]
      :pins;
    const savedIds=new Set(active.trip.activities.filter(a=>a.day===discussionDay).map(a=>active.trip.place_refs[a.place]?.providerId));
    hooks.recommend?.(visible.filter(p=>!savedIds.has(p.provider_id)),undefined,proposal?plannedIds:undefined);
  }
  async function open(scope,question,extra={},navigation={}) {
    const fresh=hooks.getContext();if(!fresh)return;
    if(navigating||saving)return;
    const choices=discussionChoices(fresh.trip);
    const requested=scope&&resolveDiscussion(scope,choices);
    if(busy&&(fresh.trip.id!==thread?.tripId||question||navigation.id||navigation.create||
        requested&&!sameDiscussion(requested,resolveDiscussion(thread.scope,choices)))){
      if(fresh.trip.id!==thread?.tripId)controller?.abort();
      hooks.toast('请先停止当前查询，再切换对话。');return;
    }
    const version=++navigationVersion;historyVersion++;
    navigating=true;syncNavigation();
    if(!navigation.fromDrawer)hooks.prepare?.();
    try {
      if(!busy)await saveView();
      if(!navigation.fromDrawer)await migrateOldThreads();
      const available=await threadsFor(fresh.trip.id);
      if(version!==navigationVersion||hooks.getContext()?.trip.id!==fresh.trip.id)return;
      let existing;
      if(navigation.id){
        existing=available.find(t=>t.id===navigation.id);
        if(!existing)throw Error('这段对话已删除，请重新选择。');
      }else if(!navigation.create){
        existing=requested?available.find(t=>sameDiscussion(resolveDiscussion(t.scope,choices),requested)):
          available.find(t=>t.id===thread?.id)||available[0];
      }
      const target=existing||newThread(fresh,requested);
      if(!existing&&!navigation.create)target.openedByBrowsing=true;
      const stored=await updateThread(target.id,t=>{
        if(existing&&!t)throw Error('这段对话已删除，请重新选择。');
        const next=t||target;
        next.scope=resolveDiscussion(next.scope,choices);
        next.tripTitle=fresh.trip.title;next.tripDate=fresh.trip.days[0]?.date;
        next.draft=restoredDraft(next);if(!t||!workspaceAccount())next.updated=Date.now();return next;
      });
      if(version!==navigationVersion||hooks.getContext()?.trip.id!==fresh.trip.id)return;
      const changed=thread?.id!==stored.id;
      context=fresh;thread=stored;
      if(changed||navigation.fromDrawer||requested){historyOpen=false;scroll=thread.scrollTop||0;error='';}
      if(thread.status==='running'&&!busy) {await save(t=>{t.status='interrupted';for(const message of t.messages)if(message.partial)message.partial_note='回答尚未完成，以上内容已保留。';t.events.push({type:'interrupted',at:Date.now()});});error='上次查询被中断。已显示的内容已保存，可以继续上一问。';}
      const entering=!drawer;
      if(!drawer){
        drawer=document.createElement('section');drawer.className='travel-chat assistant-v2';drawer.setAttribute('role','dialog');drawer.setAttribute('aria-label','旅行助手');
        const content=document.createElement('div');content.className='chat-layout';content.id='chat-layout-'+newId();
        drawer.append(content);document.body.append(drawer);document.body.classList.add('chat-is-open');
        resizeChat=installChatResize(drawer,content);bind();
      }
      render();viewport();refresh();
      if(!busy)restoreDiscussionMap(fresh);
      if(entering){void panelMotion(drawer,true,isDesktop()?'x':'y');drawer.querySelector('.chat-back').focus({preventScroll:true});}
    }catch(err){hooks.toast(err.message);return;}
    finally{navigating=false;syncNavigation();}
    if(navigation.fromDrawer)drawer?.querySelector(navigation.create?'[name=question]':'[data-chat-scope]')?.focus({preventScroll:true});
    if(question)void ask(question,false,extra,false);
  }
  function title(topic){return topic.type==='place'?topic.name:topic.type==='day'?'DAY '+topic.day+' · '+context.trip.city:context.trip.city+'之旅';}
  async function refreshHistory(){
    const version=navigationVersion,request=++historyVersion,owner=context.trip.id,account=workspaceAccount();
    const current=()=>drawer&&historyOpen&&request===historyVersion&&version===navigationVersion&&hooks.getContext()?.trip.id===owner&&workspaceAccount()===account;
    historyError='';
    try{
      const entries=await conversationIndex({tripId:context.readonly?owner:undefined});
      if(!current())return;
      historyEntries=entries;
    }catch{
      if(!current())return;
      historyError='历史记录暂时未能读取，已保存的对话仍保留。';
    }
    render();
  }
  function promptButtons(trip){return '<div class="planning-prompts">'+planningPrompts(trip,thread.scope).map(p=>'<button data-chat-prompt="'+e(p.question)+'"'+(p.action?' data-planning-action="'+e(p.action)+'"':'')+'>'+e(p.label)+'</button>').join('')+'</div>';}
  function render(toEnd=false) {
    if(!drawer)return;
    const memories=thread.memory.items.filter(m=>m.active),current=hooks.getContext();
    const choices=discussionChoices(current.trip), topic=resolveDiscussion(thread.scope,choices);
    const newChat='<button type="button" class="chat-new-topic" data-chat-new title="'+e('为「'+discussionLabel(topic)+'」新建对话')+'">'+icon('plus')+'新对话</button>';
    const chips=promptButtons(current.trip);
    drawer.querySelector('.chat-layout').innerHTML=`<header class="chat-head"><button type="button" class="chat-back" aria-label="收起旅行助手" data-chat-close>‹</button><div><small>慢行 · 旅行助手${!historyOpen&&topic.type==='place'&&topic.day?' · DAY '+e(topic.day):''}</small><h2>${historyOpen?'历史对话':e(title(topic))}</h2></div><button class="assistant-history" data-chat-history aria-label="历史对话" aria-expanded="${historyOpen}" aria-controls="assistant-history-list">${historyOpen?'返回对话':'历史'}</button></header>
      ${historyOpen?`<div class="assistant-context assistant-history-context"><span>${current.readonly?'这份行程的对话':'所有行程的对话'}</span><span role="status">${historyEntries===null?'':historyEntries.length+' 条'}</span></div>`:`<div class="assistant-context"><label><span>正在讨论</span><select aria-label="讨论范围" data-chat-scope>${discussionOptions(topic,choices)}</select></label>${newChat}<button data-chat-memory>偏好${memories.length?' · '+memories.length:''}</button><button type="button" data-chat-nearby class="chat-nearby" aria-label="按当前位置找附近">找附近</button></div>`}
      <div class="chat-scroll place-chat">${historyOpen?`<section class="assistant-history-list" id="assistant-history-list" aria-label="历史对话列表">${newChat}${historyError?'<p role="alert">'+e(historyError)+' <button type="button" data-chat-history-retry>重新读取</button></p>':''}${historyEntries===null?(historyError?'':'<p role="status">正在读取历史…</p>'):historyListHTML(historyEntries,current.readonly?[current.trip]:hooks.savedTrips(),current.trip.id,thread.id)}</section>`:''}

      ${(historyOpen?[]:thread.messages).map(m=>`<article class="place-chat-message ${m.role==='user'?'user':'assistant'}" data-message-id="${e(m.id)}">${m.role==='user'?'<p>'+e(m.content)+'</p>'+receiptNote(m):renderBlocks(m)}</article>`).join('')}
      ${!historyOpen&&!busy?(thread.messages.length?'<details class="chat-followup-prompts"><summary>可问的问题</summary>'+chips+'</details>':'<div class="assistant-welcome"><span>'+icon('sparkle')+'</span><h3>一起把这趟旅行安排好</h3>'+chips+'</div>'):''}
      <div class="place-chat-status" role="status">${e(busy?progress.at(-1)||'正在查询…':error)}${error&&!busy?'<button data-chat-retry>继续上一问</button>':''}</div><span class="chat-announcer" aria-live="polite"></span></div>
      <form class="place-question-form chat-compose" ${historyOpen&&!busy?'hidden':''}><input name="question" aria-label="追问" maxlength="1000" placeholder="说说你想怎么安排…" value="${e(thread.draft)}" autocomplete="off" required><button type="${busy?'button':'submit'}" class="primary" ${busy?'data-chat-stop':''}>${busy?'停止':'发送'}</button></form>`;
    syncNavigation();reflectAcceptedProposals();
    const sc=drawer.querySelector('.chat-scroll'),last=drawer.querySelector('.place-chat-message:last-of-type');
    sc.scrollTop=historyOpen?0:toEnd?(last&&!busy?last.offsetTop-sc.offsetTop:sc.scrollHeight):scroll;
  }
  function receiptNote(message){
    const receipt=message.preference_receipt;
    const note=message.preference_unavailable?'这条消息的偏好未保存，可手动添加。':
      receipt?.mode==='answer'&&receipt.entries.length?preferenceAnswer(receipt,[]):'';
    return note?'<small class="chat-preference-note">'+e(note).replaceAll('\n','<br>')+'</small>':'';
  }
  async function reloadPreferences(){
    if(!thread||!drawer)return;
    const id=thread.id,latest=await updateThread(id,t=>t);
    if(!latest||thread.id!==id)return;
    thread=latest;scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;
    if(!busy)render();
  }
  async function refreshSyncedThreads(keys){
    if(!drawer)return;
    for(const key of keys)changedThreads.add(key);
    if(busy||navigating||saving||!changedThreads.size)return;
    const touchesCurrent=changedThreads.has('thread:'+thread.id);
    changedThreads.clear();
    if(historyOpen){await refreshHistory();return;}
    if(!touchesCurrent)return;
    const id=thread.id,version=navigationVersion,latest=await updateThread(id,t=>t);
    if(!drawer||thread.id!==id||version!==navigationVersion)return;
    if(!latest){await close();hooks.toast('这段对话已在另一台设备删除');return;}
    const input=drawer.querySelector('[name=question]'),editing=input===document.activeElement;
    const selection=editing?[input.selectionStart,input.selectionEnd]:null;
    latest.draft=input?.value??latest.draft;
    scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;
    thread=latest;render();
    if(editing){const next=drawer.querySelector('[name=question]');next?.focus({preventScroll:true});next?.setSelectionRange(...selection);}
  }
  async function capturePreferences(message,runId,threadId,fresh){
    const revision=thread.memory.revision;
    const recent=memoryContext(thread);
    const history=recent.history.at(-1)?.role==='user'&&recent.history.at(-1).content===message.content?recent.history.slice(0,-1):recent.history;
    const payload={question:message.content,history:history.slice(-6),city:fresh.trip.city,days:fresh.trip.days.length,
      pending_proposal:['preview','awaiting_place','conflict','stale'].includes(thread.conversation_state?.pending?.status)?thread.conversation_state.pending.status:undefined,
      day:thread.scope.day||fresh.day,place:thread.scope.place_id?{id:thread.scope.place_id,name:thread.scope.name}:null,
      items:thread.memory.items.filter(i=>i.active).map(i=>({id:i.id,scope:preferenceScope(i),key:i.key,text:preferenceText(i),day:i.scope.day,city:i.scope.city,place_id:i.scope.place_id}))};
    let decision;
    try{
      const response=await fetch('/api/assistant/preferences',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(payload),signal:controller.signal,cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error('偏好暂时无法识别');
      decision=data.decision;
    }catch(err){if(controller.signal.aborted)throw err;}
    const stored=await updateThread(threadId,t=>{
      if(t.run_id!==runId||t.memory.revision!==revision)throw Error('偏好已改变，请重新发送这条消息');
      const user=t.messages.find(m=>m.id===message.id);
      if(!user)throw Error('当前对话已改变');
      if(decision){delete user.preference_unavailable;applyPreferenceTurn(t,user,decision);}
      else user.preference_unavailable=true;
      return t;
    });
    if(thread?.id!==threadId)throw Error('已切换对话');
    thread=stored;
    return stored.messages.find(m=>m.id===message.id);
  }
  function patchAnswer(message) {
    if(!drawer||historyOpen)return;
    const pane=drawer.querySelector('.chat-scroll'),top=pane.scrollTop,follow=pane.scrollHeight-pane.clientHeight-top<72;
    let node=[...pane.querySelectorAll('[data-message-id]')].find(item=>item.dataset.messageId===message.id);
    const wasAtAnswerStart=!node||node.getBoundingClientRect().top>=pane.getBoundingClientRect().top-12;
    if(!node){node=document.createElement('article');node.className='place-chat-message assistant streaming';node.dataset.messageId=message.id;pane.insertBefore(node,pane.querySelector('.place-chat-status'));}
    const open=[...node.querySelectorAll('details[open]')].map(item=>item.dataset.sourceRecordDetail||item.className);
    node.setAttribute('aria-busy',message.partial?'true':'false');node.innerHTML=renderBlocks(message);
    reflectAcceptedProposals();
    for(const details of node.querySelectorAll('details'))if(open.includes(details.dataset.sourceRecordDetail||details.className))details.open=true;
    // When the result arrives with tall cards, keep the recommendation in view.
    // Someone who already scrolled through the message can continue following its end.
    if(follow&&wasAtAnswerStart){
      const answerTop=pane.scrollTop+node.getBoundingClientRect().top-pane.getBoundingClientRect().top;
      pane.scrollTop=Math.max(0,answerTop-8);
    }else pane.scrollTop=follow?pane.scrollHeight:top;
    scroll=pane.scrollTop;
    const announcer=drawer.querySelector('.chat-announcer');if(announcer)announcer.textContent=message.partial?'回答已有新内容':'回答已完成';
  }
  async function ask(question,retry=false,extra={},capture=true) {
    const q=question?.trim();if(!q||busy||navigating||saving)return;
    const fresh=hooks.getContext();if(!fresh||fresh.trip.id!==thread.tripId){error='当前旅行已切换，请重新打开助手';render();return;}
    const scope=resolveDiscussion(thread.scope,discussionChoices(fresh.trip));
    if(scope.day&&!fresh.trip.days.some(d=>d.day===scope.day)){hooks.toast('这一天已从行程中移除，请选择当前日期或地点。');return;}
    historyOpen=false;context=fresh;busy=true;error='';progress=[];controller=new AbortController();stashDraft(thread.id,'');
    const runId=newId(),threadId=thread.id;
    const previousPartial=retry&&thread.messages.at(-1)?.partial?thread.messages.at(-1):null;
    const answerId=previousPartial?.id||newId();let streamed=false,completed=false;
    const timing={started_at:performance.now(),first_status_ms:null,first_content_ms:null,complete_ms:null};
    try {
      await save(t=>{t.scope=scope;t.draft='';t.status='running';t.run_id=runId;if(!retry){const m={id:newId(),role:'user',content:q,scope:structuredClone(t.scope)};if(extra.position_route)m.location_action={position_route:extra.position_route};if(extra.nearby_query)m.location_action={nearby_query:extra.nearby_query};t.messages.push(m);if(t.messages.length===1)t.title=q.slice(0,36);}t.events.push({type:'started',id:runId,at:Date.now(),question:q});});
      render(true);
      let user=thread.messages.findLast(m=>m.role==='user');
      if(capture&&!fresh.readonly&&!user.preference_receipt){
        user=await capturePreferences(user,runId,threadId,fresh);
        if(user.preference_receipt?.entries.length||user.preference_unavailable)render(true);
      }
      if(user.preference_receipt&&user.preference_receipt.mode!=='answer'){
        await save(t=>{
          const content=preferenceAnswer(user.preference_receipt,t.memory.items);
          t.messages.push({id:answerId,role:'assistant',preference_response:true,content,blocks:[]});
          t.status='idle';
        });
        render(true);return;
      }
      const memory=memoryContext(thread),sentRevision=memory.revision;
      // The fresh official trip always replaces any old conversation summary.
      const recent=thread.messages.slice(thread.memory.context_reset_index||0);
      const previous=recent.findLast(m=>m.role==='assistant'&&m.task);
      const conversation=thread.conversation_state;
      const hasDatedDrafts=(conversation?.discussion_days?.filter(row=>!row.legacy).length??0)>=fresh.trip.days.length;
      const refs=hasDatedDrafts?[]:discussionReferences(recent,scope);
      const lastPlaces=(thread.messages.slice(thread.memory.context_reset_index||0).findLast(m=>m.blocks?.some(b=>b.type==='places'))?.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
      const previousPlaces=lastPlaces.length?lastPlaces:(conversation?.entities||[]);
      const basisId=conversation?.draft?.basis_id||(['preview','stale'].includes(conversation?.pending?.status)&&conversation.pending.proposal_id);
      const basis=basisId?(thread.messages.findLast(m=>m.planning_basis?.id===basisId)?.planning_basis||thread.messages.flatMap(m=>m.blocks||[]).find(b=>b.proposal?.id===basisId)?.proposal):undefined;
      const payload={question:q,trip:fresh.trip,day:scope.day||fresh.day,scope,memory,conversation_id:thread.id,conversation_protocol:1,conversation_state:conversation,preview_basis:basis,evidence_session:thread.evidence_session,previous:previous?.task,
        ...(refs.length&&{discussion_references:refs}),recent_places:previousPlaces.slice(0,6).map(p=>({provider_id:p.provider_id,name:p.name})),exclude_ids:previousPlaces.map(p=>p.provider_id).slice(0,30),...extra};
      payload.current_timetable=fresh.trip.days.flatMap(d=>schedule(fresh.trip,d.day)).map(row=>({activity_id:row.id,day:row.day,start:row.start,end:row.end,departure:row.departure}));
      const result=await requestAssistantWithLocation(payload,{signal:controller.signal,headers:detailHeaders(fresh.trip.city,scope.place_id),onEvent:async event=>{
        if(controller.signal.aborted)return;
        if(event.type==='draft'){
          const stored=await updateThread(threadId,t=>{
            if(t.run_id===runId&&t.memory.revision===sentRevision)recordConversationState(t,event.state);
            return t;
          });
          if(thread.id===threadId){thread=stored;reflectAcceptedProposals();}
          return;
        }
        if(event.type==='session'){
          const stored=await updateThread(threadId,t=>{if(t?.run_id===runId)t.evidence_session=event.evidence_session;return t;});if(thread.id===threadId)thread=stored;return;
        }
        if(event.type==='progress'){
          const label=event.label;if(timing.first_status_ms===null)timing.first_status_ms=performance.now()-timing.started_at;
          if(progress.at(-1)!==label)progress.push(label);if(drawer&&thread.id===threadId)drawer.querySelector('.place-chat-status').textContent=label;
          await updateThread(threadId,t=>{if(t?.run_id===runId)t.events.push({type:'progress',run_id:runId,label,at:Date.now()});return t;});return;
        }
        if(event.type==='answer'&&event.answer){
          if(timing.first_content_ms===null)timing.first_content_ms=performance.now()-timing.started_at;
          const locating=event.blocks?.some(b=>b.type==='venue_source');
          const message={id:answerId,role:'assistant',content:event.answer,sources:event.sources||[],blocks:privateLocationBlocks(event.blocks||[]),partial:true,partial_note:locating?'正在标注推荐门店…':event.complete?'':'正在补充其余内容…',run_id:runId};
          const stored=await updateThread(threadId,t=>{
            if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。');
            const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
            return t;
          });
          streamed=true;if(thread.id===threadId){thread=stored;patchAnswer(message);}
        }
      }});
      if(!result.ok)throw Error(result.message||'这次查询没有完成');
      timing.complete_ms=performance.now()-timing.started_at;
      const stored=await updateThread(threadId,t=>{
        if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。请重新提问');
        for(const entry of result.route_evidence || [])rememberRoute(entry.query,entry.result);
        const message={id:answerId,role:'assistant',scope,content:result.answer,blocks:privateLocationBlocks(result.blocks||[]),planning_basis:result.planning_basis,sources:result.sources,task:result.task,steps:progress,observability:result.observability,client_timing:timing};
        const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
        recordConversationState(t,result.conversation_state);
        t.evidence_session=result.evidence_session||t.evidence_session;t.status='idle';t.updated=Date.now();t.events.push({type:'completed',run_id:runId,at:Date.now()});return t;
      });
      completed=true;if(thread.id===threadId){thread=stored;patchAnswer(thread.messages.find(m=>m.id===answerId));}
      if(result.accept_preview&&thread.id===threadId){
        let content;
        try{
          if(fresh.readonly||hooks.getContext()?.trip.id!==fresh.trip.id)throw Error('当前行程不能保存这份预览。');
          await applyPreview(result.accept_preview,{receipt:true});
          content='已保存到行程。今日安排和地图已更新，可以撤回上次修改。';
        }catch(err){content='未能保存。'+err.message;}
        await save(t=>{const message=t.messages.find(m=>m.id===answerId);if(message)message.content=content;});
        render();
      }
      for(const p of (result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places))if(p.location)rememberPlace(p);
      const venues=result.blocks?.some(b=>b.type==='venue_source');
      const places=(result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
      if(result.blocks?.some(b=>b.type==='proposal'||b.type==='itinerary_draft'&&thread.conversation_state?.discussion_days?.length))restoreDiscussionMap(fresh);
      else if(venues||places.length)hooks.recommend?.(places,result.anchor?.id);
    }catch(err){error=err.name==='AbortError'?'已停止查询，已显示的内容保留。':err.message;const stored=await updateThread(threadId,t=>{if(t?.run_id===runId){t.status='interrupted';const message=t.messages.find(m=>m.id===answerId);if(message){message.partial=true;message.partial_note='回答尚未完成，以上内容已保留。';message.client_timing=timing;message.observability=err.details?.observability;}t.events.push({type:'interrupted',run_id:runId,at:Date.now(),code:err.details?.code});}return t;}).catch(()=>null);if(stored&&thread.id===threadId){thread=stored;const message=thread.messages.find(m=>m.id===answerId);if(message)patchAnswer(message);}}
    finally{
      busy=false;
      syncNavigation();reflectAcceptedProposals();
      if(drawer&&thread.id===threadId){
        if(!streamed&&!completed){scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;render();}
        else{const button=drawer.querySelector('.chat-compose button');if(button){button.type='submit';button.removeAttribute('data-chat-stop');button.textContent='发送';}
          const scrollArea=drawer.querySelector('.chat-scroll'),statusNode=scrollArea?.querySelector('.place-chat-status');
          if(statusNode&&!historyOpen&&!scrollArea.querySelector('.chat-followup-prompts'))statusNode.insertAdjacentHTML('beforebegin','<details class="chat-followup-prompts"><summary>可问的问题</summary>'+promptButtons(hooks.getContext().trip)+'</details>');
          const status=drawer.querySelector('.place-chat-status');if(status)status.innerHTML=e(error)+(error?'<button data-chat-retry>继续上一问</button>':'');}
      }
    }
  }
  async function applyPreview(proposalId,{button,receipt=false,forceRefresh=false}={}) {
    const matches=block=>block.type==='proposal'&&block.proposal.id===proposalId;
    const m=thread.messages.find(m=>m.blocks?.some(matches)),proposal=m?.blocks.find(matches)?.proposal;
    if(!proposal)throw Error('当前预览已无法读取，请重新生成。');
    const control=proposalControl(thread,hooks.getContext().trip,proposal,{busy:busy&&!receipt});
    if(control.disabled){if(receipt)throw Error(control.label);reflectAcceptedProposals();return;}
    if(control.refresh||forceRefresh){
      if(receipt)throw Error('这份预览已过期，请在卡片上重新核算后再接受。');
      const index=thread.messages.indexOf(m),original=thread.messages.slice(0,index).findLast(x=>x.role==='user');
      void ask(proposal.operation==='local'?'重新核算刚才这份草案，保留所有已讨论的修改。':original?.content||'请重新核算刚才的方案。',
        false,{refresh_proposal:proposal.id},false);return;
    }
    saving=true;syncNavigation();if(button){button.disabled=true;button.textContent='正在保存…';}
    try{
      const accepted=await hooks.accept(proposal,thread.id);
      if(!accepted){if(receipt)throw Error('这份方案未能写入，请检查卡片状态。');return;}
      await save(t=>{
        t.messages.find(x=>x.id===m.id).accepted=true;
        if(t.conversation_state?.pending?.proposal_id===proposal.id){
          t.conversation_state.pending.status='accepted';
          t.conversation_state.draft=null;
        }
        t.events.push({type:'proposal_accepted',proposal_id:proposal.id,at:Date.now()});
      });
      context=hooks.getContext();render();restoreDiscussionMap(context);return true;
    }finally{saving=false;syncNavigation();reflectAcceptedProposals();}
  }
  function bind() {
    drawer.addEventListener('load',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=false;},true);
    drawer.addEventListener('error',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=true;},true);
    drawer.addEventListener('input',ev=>{if(ev.target.name==='question'){thread.draft=ev.target.value;stashDraft(thread.id,thread.draft);clearTimeout(draftTimer);const id=thread.id,value=thread.draft;draftTimer=setTimeout(()=>updateThread(id,t=>{t.draft=value;return t;}).catch(err=>hooks.toast(err.message)),180);}});
    drawer.addEventListener('submit',ev=>{ev.preventDefault();clearTimeout(draftTimer);void ask(drawer.querySelector('[name=question]').value);});
    drawer.addEventListener('change',ev=>{
      if(!ev.target.matches('[data-chat-scope]')||busy||navigating||saving)return;
      const choices=discussionChoices(hooks.getContext().trip);
      const choice=choices.find(c=>c.value===ev.target.value);
      if(choice)void open(choice.scope,null,{}, {fromDrawer:true});
      else if(ev.target.value==='search'){
        ev.target.innerHTML=discussionOptions(thread.scope,choices);
        hooks.pickTopic(scope=>open(scope,null,{}, {fromDrawer:true}));
      }
    });
    drawer.addEventListener('click',async ev=>{
      const b=ev.target.closest('button');if(!b)return;
      try {
        if(b.dataset.sourceRecord){revealSourceRecord(b);return;}
        if(b.hasAttribute('data-chat-close')){close();return;}
        if(b.hasAttribute('data-chat-stop')){controller?.abort();return;}
        if(b.hasAttribute('data-chat-history-retry')){await refreshHistory();return;}
        if(b.hasAttribute('data-chat-history')){
          if(navigating||saving)return;
          const pendingView=!historyOpen?saveView():null;
          const request=++historyVersion;historyEntries=null;historyError='';
          historyOpen=!historyOpen;render();
          if(historyOpen){
            await pendingView;
            if(drawer&&historyOpen&&request===historyVersion)await refreshHistory();
          }
          drawer?.querySelector('[data-chat-history]')?.focus({preventScroll:true});return;
        }
        if(b.hasAttribute('data-chat-memory')){await hooks.preferences?.(context.readonly?'global':'trip');return;}
        if(busy||navigating||saving)return;
        const messageId=b.closest('[data-message-id]')?.dataset.messageId;
        const messageIndex=thread.messages.findIndex(m=>m.id===messageId);
        const messageBlocks=thread.messages[messageIndex]?.blocks||[];
        const withPosition=onUse=>{
          const point=currentLocation.snapshot();
          if(point)onUse(point);
          else openLocationPanel({onPickMap:hooks.pickLocation,onUse});
        };
        if(b.hasAttribute('data-chat-nearby')){
          const preferences=memoryContext(thread).items;
          const query=preferences.length?{}:{nearby_query:{kinds:['visit','restaurant']}};
          const question=preferences.length?'按我已保存的偏好，找我当前位置附近的景点和餐厅。':'找我附近的景点和餐厅';
          withPosition(point=>void ask(question,false,{...query,location_context:point},false));return;
        }
        if(b.hasAttribute('data-assistant-location')){
          const original=thread.messages.slice(0,messageIndex).findLast(m=>m.role==='user');
          if(original)withPosition(point=>void ask(original.content,original.id===thread.messages.findLast(m=>m.role==='user')?.id,{...original.location_action,location_context:point},false));
          return;
        }
        if(b.dataset.positionRoute){
          withPosition(point=>void ask('从现在的位置到'+b.dataset.destinationName+'怎么去？',false,{location_context:point,position_route:{destination_id:b.dataset.positionRoute,mode:b.dataset.mode||'walking'}},false));
          return;
        }
        if(b.dataset.chatDelete){
          if(thread.id===b.dataset.chatDelete)clearTimeout(draftTimer);
          try{sessionStorage.removeItem(draftKey(b.dataset.chatDelete));}catch{/* optional */}
          const version=navigationVersion;
          await deleteThread(b.dataset.chatDelete);
          if(!drawer||version!==navigationVersion)return;
          if(thread.id===b.dataset.chatDelete){
            const remaining=await threadsFor(context.trip.id);
            if(!drawer||version!==navigationVersion)return;
            const target=remaining[0]||newThread(context,thread.scope);
            const stored=await updateThread(target.id,t=>t||target);
            if(!drawer||version!==navigationVersion)return;
            thread=stored;scroll=thread.scrollTop||0;
          }
          await refreshHistory();return;
        }
        if(b.dataset.chatThread){
          const row=historyEntries?.find(t=>t.id===b.dataset.chatThread);
          if(row&&row.tripId!==context.trip.id){if(!context.readonly)await hooks.previewConversation(row.id);return;}
          await open(null,null,{}, {fromDrawer:true,id:b.dataset.chatThread});return;
        }
        if(b.hasAttribute('data-chat-new')){await open(thread.scope,null,{}, {fromDrawer:true,create:true});return;}
        if(b.dataset.chatPrompt){void ask(b.dataset.chatPrompt,false,b.dataset.planningAction?{planning_action:b.dataset.planningAction}:{},false);return;}
        if(b.hasAttribute('data-chat-retry')){void ask([...thread.messages].reverse().find(m=>m.role==='user')?.content,true);return;}
        if(b.dataset.venueMap){
          const blocks=thread.messages.find(m=>m.id===b.dataset.venueMap)?.blocks||[];
          const places=[...new Map(blocks.filter(x=>x.type==='places').flatMap(x=>x.places).map(p=>[p.provider_id,p])).values()];
          if(places?.length){places.forEach(rememberPlace);await close();hooks.recommend?.(places,thread.scope.place_id);}
          return;
        }
        if(b.dataset.assistantViewRoute){const block=thread.messages.find(m=>m.id===b.dataset.assistantViewRoute)?.blocks?.[Number(b.dataset.blockIndex)];if(block?.type==='route'){const route=locationRoute(block);if(route){await close();hooks.showRoute?.(route,()=>open());}else render();}return;}
        if(b.dataset.assistantShelf){
          if(context.readonly){hooks.toast('只读行程不能修改');return;}
          b.disabled=true;
          const targetDay=b.dataset.night?Number(b.dataset.night):undefined;
          if(targetDay){
            const place=thread.messages.flatMap(m=>(m.blocks||[]).filter(block=>block.type==='overnight_choices'&&block.night===targetDay)
              .flatMap(block=>block.choices.map(choice=>choice.place))).find(p=>p?.provider_id===b.dataset.assistantShelf);
            if(place?.location)rememberPlace(place);
          }
          const saved=await hooks.saveCandidate(b.dataset.assistantShelf,b.dataset.kind,targetDay||thread.scope.day);
          if(saved)b.textContent=targetDay?'已存入第 '+targetDay+' 晚备选':'已存入当天备选';else b.disabled=false;
          return;
        }
        const id=b.dataset.assistantMap||b.dataset.assistantAdd||b.dataset.assistantRoute;
        if(id) {
          const p=messageBlocks.filter(item=>item.type==='places').flatMap(item=>item.places).find(p=>p.provider_id===id);
          if(p?.location)rememberPlace(p);
          if(b.dataset.assistantRoute&&p?.location_origin){
            const saved=messageBlocks.find(item=>item.type==='route'&&item.to?.provider_id===id);
            const route=saved&&locationRoute(saved);
            if(route){await close();hooks.showRoute?.(route,()=>open());}
            else withPosition(point=>void ask('从现在的位置到'+p.name+'怎么去？',false,{location_context:point,position_route:{destination_id:id,mode:'walking'}},false));
            return;
          }
          if(b.dataset.assistantRoute){void ask('从'+(thread.scope.name||'当前行程的第一站')+'到'+(p?.name||'这个地点')+'怎么去？',false,{selected_destination:id});return;}
          if(b.dataset.assistantAdd){close();await hooks.addPlace(id,()=>open());return;}
          close();await hooks.showPlace(id,()=>open());return;
        }
        if(b.dataset.assistantRecalculate){await applyPreview(b.dataset.assistantRecalculate,{button:b,forceRefresh:true});return;}
        if(b.dataset.assistantAccept)await applyPreview(b.dataset.assistantAccept,{button:b});
      }catch(err){error=err instanceof TypeError?'这一步未完成，请重新打开对话后再试':err.message;render();}
    });
  }
  bubble.onclick=()=>{
    const active=hooks.getContext();
    if(active)void open(thread?.scope.type==='day'&&context?.trip.id===active.trip.id&&context.day!==active.day?{type:'day',day:active.day}:undefined);
  };refresh();
  return {open,close,refresh,reloadPreferences,refreshSyncedThreads};
}
