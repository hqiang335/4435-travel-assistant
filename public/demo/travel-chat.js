import {planningPrompts} from './planning-prompts.js';
import {icon} from './mobile-ui.js';
import {isDesktop, panelMotion, installDraggableLauncher} from './ui-interactions.js';
import {newId} from './id.js';
import {threadsFor,newThread,updateThread,migrateOldThreads,memoryContext,deleteThread} from './assistant-memory.js';
import {renderBlocks,revealSourceRecord,escapeHTML as e} from './assistant-blocks.js';
import {rememberPlace,detailHeaders} from './places-client.js';
import {rememberRoute} from './route-cache.js';
import {readAssistantStream} from './assistant-stream.js';
import {applyPreferenceTurn,preferenceAnswer,preferenceScope,preferenceText} from './preference-records.js';
export function installTravelAssistant(hooks) {
  const bubble=document.createElement('button');bubble.type='button';bubble.className='assistant-bubble';bubble.setAttribute('aria-label','打开旅行助手');bubble.innerHTML='<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3c1 5.5 3.5 8 9 9-5.5 1-8 3.5-9 9-1-5.5-3.5-8-9-9 5.5-1 8-3.5 9-9Z"/></svg><span class="launcher-label">旅行助手</span>';document.body.append(bubble);
  let drawer=null,thread=null,context=null,busy=false,controller=null,progress=[],error='',historyOpen=false,threads=[],scroll=0,draftTimer=null;
  const save=change=>updateThread(thread.id,t=>{if(!t)throw Error('对话已失效');change(t);t.updated=Date.now();return t;}).then(t=>thread=t);
  const launcher=installDraggableLauncher(bubble);
  // A synchronous tab-local copy closes the debounce/unload window. IndexedDB
  // remains the durable conversation store; the copy is cleared when sent.
  const draftKey=id=>'manxing-assistant-draft:'+id;
  function stashDraft(id,value){try{sessionStorage.setItem(draftKey(id),value);}catch{/* IndexedDB still saves the conversation. */}}
  function restoredDraft(t){try{return sessionStorage.getItem(draftKey(t.id))??t.draft;}catch{return t.draft;}}

  function refresh(){
    const current=hooks.getContext();
    bubble.hidden=!current||!!drawer;
    if (drawer && current?.trip.id === thread?.tripId) {
      context=current;
      reflectAcceptedProposals();
    }
    launcher.refresh();
  }
  function reflectAcceptedProposals() {
    for (const button of drawer.querySelectorAll('[data-previously-accepted]')) {
      const active=context.trip.accepted_proposals?.includes(button.dataset.assistantAccept);
      button.textContent=active?'已保存到行程':'曾保存到行程';
    }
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
    isolateBackground(true);
  }
  window.visualViewport?.addEventListener('resize',viewport);
  window.visualViewport?.addEventListener('scroll',viewport);
  window.addEventListener('resize',viewport);
  window.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&drawer&&!document.querySelector('#modal[open]')){ev.preventDefault();close();}});
  async function open(scope,question,extra={}) {
    const fresh=hooks.getContext();if(!fresh)return;
    if(busy&&context?.trip.id!==fresh.trip.id)controller?.abort();
    context=fresh;hooks.prepare?.();
    try {
      await migrateOldThreads();threads=await threadsFor(context.trip.id);
      if(!thread||thread.tripId!==context.trip.id||scope&&(thread.scope.place_id!==scope.place_id||thread.scope.type!==scope.type||thread.scope.day!==scope.day)) {
        thread=scope?threads.find(t=>t.scope.type===scope.type&&t.scope.place_id===scope.place_id&&t.scope.day===scope.day):threads[0];
        if(!thread) {thread=newThread(context,scope);await updateThread(thread.id,()=>thread);}
        scroll=0;
      }
      thread=await updateThread(thread.id,t=>{t.draft=restoredDraft(t);return t;});
      if(thread.status==='running'&&!busy) {await save(t=>{t.status='interrupted';for(const message of t.messages)if(message.partial)message.partial_note='回答尚未完成，以上内容已保留。';t.events.push({type:'interrupted',at:Date.now()});});error='上次查询被中断。已显示的内容已保存，可以继续上一问。';}
      const entering=!drawer;
      if(!drawer){drawer=document.createElement('section');drawer.className='travel-chat assistant-v2';drawer.setAttribute('role','dialog');drawer.setAttribute('aria-label','旅行助手');document.body.append(drawer);document.body.classList.add('chat-is-open');bind();}
      render();viewport();refresh();if(entering){void panelMotion(drawer,true,isDesktop()?'x':'y');drawer.querySelector('.chat-back').focus({preventScroll:true});}if(question)void ask(question,false,extra,false);
    }catch(err){hooks.toast(err.message);}
  }
  function title(){return thread.scope.type==='place'?thread.scope.name:thread.scope.type==='day'?'DAY '+thread.scope.day+' · '+context.trip.city:context.trip.city+'之旅';}
  function promptButtons(trip){return '<div class="planning-prompts">'+planningPrompts(trip,thread.scope).map(p=>'<button data-chat-prompt="'+e(p.question)+'"'+(p.action?' data-planning-action="'+e(p.action)+'"':'')+'>'+e(p.label)+'</button>').join('')+'</div>';}
  function render(toEnd=false) {
    if(!drawer)return;
    const memories=thread.memory.items.filter(m=>m.active),current=hooks.getContext();
    const chips=promptButtons(current.trip);
    drawer.innerHTML=`<header class="chat-head"><button type="button" class="chat-back" aria-label="收起旅行助手" data-chat-close>‹</button><div><small>慢行 · 旅行助手</small><h2>${e(title())}</h2></div><button class="assistant-history" data-chat-history aria-label="历史对话" aria-expanded="${historyOpen}" aria-controls="assistant-history-list">${historyOpen?'返回对话':'历史'}</button></header>
      <div class="assistant-context"><label>正在讨论 <select aria-label="讨论范围" data-chat-scope ${busy?'disabled':''}><option value="trip" ${thread.scope.type==='trip'?'selected':''}>整段旅行</option>${current.trip.days.map(d=>`<option value="day-${d.day}" ${thread.scope.type==='day'&&thread.scope.day===d.day?'selected':''}>DAY ${d.day} · ${e(d.date.slice(5))}</option>`).join('')}${thread.scope.place_id?`<option value="place" ${thread.scope.type==='place'?'selected':''}>${e(thread.scope.name)}</option>`:''}</select></label><button data-chat-memory>偏好${memories.length?' · '+memories.length:''}</button></div>
      <div class="chat-scroll place-chat">${historyOpen?`<section class="assistant-history-list" id="assistant-history-list" aria-label="历史对话列表"><button data-chat-new>＋ 新对话</button>${threads.map(t=>`<div><button data-chat-thread="${e(t.id)}">${e(t.title)}<small>${e(t.scope.name||('DAY '+(t.scope.day||1)))}</small></button><button data-chat-delete="${e(t.id)}" aria-label="删除对话：${e(t.title)}">删除</button></div>`).join('')}<p class="small">删除只移除对话。旅行偏好可在“偏好”中忘记。</p></section>`:''}

      ${(historyOpen?[]:thread.messages).map(m=>`<article class="place-chat-message ${m.role==='user'?'user':'assistant'}" data-message-id="${e(m.id)}">${m.role==='user'?'<p>'+e(m.content)+'</p>'+receiptNote(m):renderBlocks(m)}</article>`).join('')}
      ${!historyOpen&&!busy?(thread.messages.length?'<details class="chat-followup-prompts"><summary>可问的问题</summary>'+chips+'</details>':'<div class="assistant-welcome"><span>'+icon('sparkle')+'</span><h3>一起把这趟旅行安排好</h3>'+chips+'</div>'):''}
      <div class="place-chat-status" role="status">${e(busy?progress.at(-1)||'正在查询…':error)}${error&&!busy?'<button data-chat-retry>继续上一问</button>':''}</div><span class="chat-announcer" aria-live="polite"></span></div>
      <form class="place-question-form chat-compose"><input name="question" aria-label="追问" maxlength="1000" placeholder="说说你想怎么安排…" value="${e(thread.draft)}" autocomplete="off" required><button type="${busy?'button':'submit'}" class="primary" ${busy?'data-chat-stop':''}>${busy?'停止':'发送'}</button></form>`;
    reflectAcceptedProposals();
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
  async function capturePreferences(message,runId,threadId,fresh){
    const revision=thread.memory.revision;
    const recent=memoryContext(thread);
    const history=recent.history.at(-1)?.role==='user'&&recent.history.at(-1).content===message.content?recent.history.slice(0,-1):recent.history;
    const payload={question:message.content,history:history.slice(-6),city:fresh.trip.city,days:fresh.trip.days.length,
      day:thread.scope.day||fresh.day,place:thread.scope.type==='place'?{id:thread.scope.place_id,name:thread.scope.name}:null,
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
    const q=question?.trim();if(!q||busy)return;
    const fresh=hooks.getContext();if(!fresh||fresh.trip.id!==thread.tripId){error='当前旅行已切换，请重新打开助手';render();return;}
    historyOpen=false;context=fresh;busy=true;error='';progress=[];controller=new AbortController();stashDraft(thread.id,'');
    const runId=newId(),threadId=thread.id;
    const previousPartial=retry&&thread.messages.at(-1)?.partial?thread.messages.at(-1):null;
    const answerId=previousPartial?.id||newId();let streamed=false,completed=false;
    const timing={started_at:performance.now(),first_status_ms:null,first_content_ms:null,complete_ms:null};
    try {
      await save(t=>{t.draft='';t.status='running';t.run_id=runId;if(!retry){const m={id:newId(),role:'user',content:q,scope:structuredClone(t.scope)};t.messages.push(m);if(t.messages.length===1)t.title=q.slice(0,36);}t.events.push({type:'started',id:runId,at:Date.now(),question:q});});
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
      const previous=thread.messages.slice(thread.memory.context_reset_index||0).reverse().find(m=>m.role==='assistant'&&m.task);
      const previousPlaces=(thread.messages.slice(thread.memory.context_reset_index||0).findLast(m=>m.blocks?.some(b=>b.type==='places'))?.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
      const response=await fetch('/api/assistant',{method:'POST',headers:{...detailHeaders(fresh.trip.city,thread.scope.place_id),'Content-Type':'application/json',Accept:'application/x-ndjson'},cache:'no-store',signal:controller.signal,body:JSON.stringify({question:q,trip:fresh.trip,day:thread.scope.type==='day'?thread.scope.day:fresh.day,scope:thread.scope,memory,conversation_id:thread.id,evidence_session:thread.evidence_session,previous:previous?.task,recent_places:previousPlaces.slice(0,6).map(p=>({provider_id:p.provider_id,name:p.name})),exclude_ids:previousPlaces.map(p=>p.provider_id).slice(0,30),...extra})});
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
        if(event.type==='answer'&&event.answer){
          if(timing.first_content_ms===null)timing.first_content_ms=performance.now()-timing.started_at;
          const locating=event.blocks?.some(b=>b.type==='venue_source');
          const message={id:answerId,role:'assistant',content:event.answer,sources:event.sources||[],blocks:event.blocks||[],partial:true,partial_note:locating?'正在标注推荐门店…':event.complete?'':'正在补充其余内容…',run_id:runId};
          const stored=await updateThread(threadId,t=>{
            if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。');
            const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
            return t;
          });
          streamed=true;if(thread.id===threadId){thread=stored;patchAnswer(message);}
        }
      });
      if(!result.ok)throw Error(result.message||'这次查询没有完成');
      timing.complete_ms=performance.now()-timing.started_at;
      const stored=await updateThread(threadId,t=>{
        if(t.run_id!==runId||t.memory.revision!==sentRevision)throw Error('偏好已改变，已停止旧条件的回答。请重新提问');
        for(const entry of result.route_evidence || [])rememberRoute(entry.query,entry.result);
        const message={id:answerId,role:'assistant',content:result.answer,blocks:result.blocks,sources:result.sources,task:result.task,steps:progress,observability:result.observability,client_timing:timing};
        const index=t.messages.findIndex(m=>m.id===answerId);if(index<0)t.messages.push(message);else t.messages[index]=message;
        t.evidence_session=result.evidence_session||t.evidence_session;t.status='idle';t.updated=Date.now();t.events.push({type:'completed',run_id:runId,at:Date.now()});return t;
      });
      completed=true;if(thread.id===threadId){thread=stored;patchAnswer(thread.messages.find(m=>m.id===answerId));}
      for(const p of (result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places))if(p.location)rememberPlace(p);
      const venues=result.blocks?.some(b=>b.type==='venue_source');
      const places=(result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
      if(venues||places.length)hooks.recommend?.(places,result.anchor?.id);
    }catch(err){error=err.name==='AbortError'?'已停止查询，已显示的内容保留。':err.message;const stored=await updateThread(threadId,t=>{if(t?.run_id===runId){t.status='interrupted';const message=t.messages.find(m=>m.id===answerId);if(message){message.partial=true;message.partial_note='回答尚未完成，以上内容已保留。';message.client_timing=timing;message.observability=err.details?.observability;}t.events.push({type:'interrupted',run_id:runId,at:Date.now(),code:err.details?.code});}return t;}).catch(()=>null);if(stored&&thread.id===threadId){thread=stored;const message=thread.messages.find(m=>m.id===answerId);if(message)patchAnswer(message);}}
    finally{
      busy=false;
      if(drawer&&thread.id===threadId){
        if(!streamed&&!completed){scroll=drawer.querySelector('.chat-scroll')?.scrollTop||0;render();}
        else{const button=drawer.querySelector('.chat-compose button');if(button){button.type='submit';button.removeAttribute('data-chat-stop');button.textContent='发送';}const select=drawer.querySelector('[data-chat-scope]');if(select)select.disabled=false;
          const scrollArea=drawer.querySelector('.chat-scroll'),statusNode=scrollArea?.querySelector('.place-chat-status');
          if(statusNode&&!historyOpen&&!scrollArea.querySelector('.chat-followup-prompts'))statusNode.insertAdjacentHTML('beforebegin','<details class="chat-followup-prompts"><summary>可问的问题</summary>'+promptButtons(hooks.getContext().trip)+'</details>');
          const status=drawer.querySelector('.place-chat-status');if(status)status.innerHTML=e(error)+(error?'<button data-chat-retry>继续上一问</button>':'');}
      }
    }
  }
  function bind() {
    drawer.addEventListener('load',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=false;},true);
    drawer.addEventListener('error',ev=>{if(ev.target.matches('.assistant-photos img'))ev.target.hidden=true;},true);
    drawer.addEventListener('input',ev=>{if(ev.target.name==='question'){thread.draft=ev.target.value;stashDraft(thread.id,thread.draft);clearTimeout(draftTimer);const id=thread.id,value=thread.draft;draftTimer=setTimeout(()=>updateThread(id,t=>{t.draft=value;return t;}).catch(err=>hooks.toast(err.message)),180);}});
    drawer.addEventListener('submit',ev=>{ev.preventDefault();clearTimeout(draftTimer);void ask(drawer.querySelector('[name=question]').value);});
    drawer.addEventListener('change',async ev=>{if(ev.target.matches('[data-chat-scope]')&&!busy){const value=ev.target.value;await save(t=>{t.scope=value==='trip'?{type:'trip'}:value.startsWith('day-')?{type:'day',day:Number(value.slice(4))}:t.scope;});render();}});
    drawer.addEventListener('click',async ev=>{
      const b=ev.target.closest('button');if(!b)return;
      try {
        if(b.dataset.sourceRecord){revealSourceRecord(b);return;}
        if(b.hasAttribute('data-chat-close')){close();return;}
        if(b.hasAttribute('data-chat-stop')){controller?.abort();return;}
        if(b.hasAttribute('data-chat-history')){if(!historyOpen)scroll=drawer.querySelector('.chat-scroll').scrollTop;historyOpen=!historyOpen;render();threads=await threadsFor(context.trip.id);if(historyOpen)render();drawer?.querySelector('[data-chat-history]')?.focus({preventScroll:true});return;}
        if(b.hasAttribute('data-chat-memory')){await hooks.preferences?.(context.readonly?'global':'trip');return;}
        if(busy)return;
        if(b.dataset.chatDelete){try{sessionStorage.removeItem(draftKey(b.dataset.chatDelete));}catch{/* optional */}await deleteThread(b.dataset.chatDelete);threads=await threadsFor(context.trip.id);if(thread.id===b.dataset.chatDelete){thread=threads[0]||newThread(context);thread=await updateThread(thread.id,t=>t||thread);}render();return;}
        if(b.dataset.chatThread){thread=await updateThread(b.dataset.chatThread,t=>{if(t)t.draft=restoredDraft(t);return t;})||thread;historyOpen=false;scroll=0;error='';render(true);return;}
        if(b.hasAttribute('data-chat-new')){thread=newThread(context);thread=await updateThread(thread.id,()=>thread);historyOpen=false;scroll=0;error='';render();return;}
        if(b.dataset.chatPrompt){void ask(b.dataset.chatPrompt,false,b.dataset.planningAction?{planning_action:b.dataset.planningAction}:{},false);return;}
        if(b.hasAttribute('data-chat-retry')){void ask([...thread.messages].reverse().find(m=>m.role==='user')?.content,true);return;}
        if(b.dataset.venueMap){
          const places=thread.messages.find(m=>m.id===b.dataset.venueMap)?.blocks?.find(x=>x.type==='places')?.places;
          if(places?.length){places.forEach(rememberPlace);await close();hooks.recommend?.(places,thread.scope.place_id);}
          return;
        }
        if(b.dataset.assistantViewRoute){const block=thread.messages.find(m=>m.id===b.dataset.assistantViewRoute)?.blocks?.find(x=>x.type==='route');if(block){close();hooks.showRoute?.(block,()=>open());}return;}
        if(b.dataset.assistantShelf){
          if(context.readonly){hooks.toast('只读行程不能修改');return;}
          b.disabled=true;
          const targetDay=b.dataset.night?Number(b.dataset.night):undefined;
          if(targetDay){
            const place=thread.messages.flatMap(m=>(m.blocks||[]).filter(block=>block.type==='overnight_choices'&&block.night===targetDay)
              .flatMap(block=>block.choices.map(choice=>choice.place))).find(p=>p?.provider_id===b.dataset.assistantShelf);
            if(place?.location)rememberPlace(place);
          }
          const saved=await hooks.saveCandidate(b.dataset.assistantShelf,b.dataset.kind,targetDay);
          if(saved)b.textContent=targetDay?'已存入第 '+targetDay+' 晚备选':'已存入当天备选';else b.disabled=false;
          return;
        }
        const id=b.dataset.assistantMap||b.dataset.assistantAdd||b.dataset.assistantRoute;
        if(id) {
          const places=thread.messages.flatMap(m=>(m.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places));const p=places.findLast(p=>p.provider_id===id);
          if(b.dataset.assistantRoute){void ask('从'+(thread.scope.name||'当前行程的第一站')+'到'+(p?.name||'这个地点')+'怎么去？',false,{selected_destination:id});return;}
          if(b.dataset.assistantAdd){close();await hooks.addPlace(id,()=>open());return;}
          close();await hooks.showPlace(id,()=>open());return;
        }
        if(b.dataset.assistantAccept) {
          const proposalId=b.dataset.assistantAccept;
          const m=thread.messages.find(m=>m.blocks?.some(block=>block.type==='proposal'&&block.proposal.id===proposalId)),proposal=m?.blocks.find(block=>block.type==='proposal').proposal;if(!proposal)return;
          b.disabled=true;b.textContent='正在保存…';
          const accepted=await hooks.accept(proposal,thread.id,m.route_evidence);
          if(accepted){await save(t=>{t.messages.find(x=>x.id===m.id).accepted=true;t.events.push({type:'proposal_accepted',proposal_id:proposal.id,at:Date.now()});});context=hooks.getContext();render();}else{b.disabled=false;b.textContent='接受并更新行程';}
        }
      }catch(err){error=err instanceof TypeError?'这一步未完成，请重新打开对话后再试':err.message;render();}
    });
  }
  bubble.onclick=()=>{
    const active=hooks.getContext()?.day;
    void open(thread?.scope.type==='day'&&thread.scope.day!==active?{type:'day',day:active}:undefined);
  };refresh();
  return {open,close,refresh,reloadPreferences};
}
