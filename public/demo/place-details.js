import {detailHeaders,fetchPlace} from './places-client.js';
import { icon } from './mobile-ui.js';
import { newId } from './id.js';
import { renderBlocks, revealSourceRecord } from './assistant-blocks.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function href(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}
const anchor = (text,url,cls='') => href(url) ? `<a class="${cls}" href="${escape(href(url))}" target="_blank" rel="noopener noreferrer">${escape(text)}</a>` : escape(text);
function metric(value,label) {
  return `<div><strong>${escape(value)}</strong><span>${label}</span></div>`;
}
const sessionArticles = new Map(), guides = new Map();
const placeKey = p => p.city.replace(/市$/,'')+'|'+p.provider_id;
function addArticles(key, incoming) {
  const items = new Map((sessionArticles.get(key)||[]).map(a => [a.url,a]));
  for(const a of incoming||[]) if (href(a.url)) items.set(a.url,a);
  sessionArticles.set(key,[...items.values()].slice(0,6));
}
function articlesHTML(items) {
  if (!items.length) return '';
  return '<h3>提到这里的文章</h3>'+items.map(s => '<div class="guide-article"><small>'+escape(s.provider)+' '+escape(s.published_at||'')+'</small>'+anchor(s.label+' ↗',s.url)+'</div>').join('');
}
export function placeContentHTML(record, date = '') {
  const c=record.content;
  const type=record.category?.split(';').filter(Boolean).at(-1);
  const food=/餐饮|餐厅|茶馆|茶艺馆/.test(record.category || '');
  const questions=c.questions || [];
  const tel=String(record.phone||'').split(/[;,；]/).map(p=>p.trim()).find(p=>/^[+\d][\d\s()-]{4,30}$/.test(p));
  const facts=c.facts.filter(f=>f.topic!=='茶座');
  return `<div class="place-guide">
    <div class="guide-location">${[record.city,record.district,type].filter(Boolean).map(escape).join(' · ')}</div>
    <div class="guide-intro">${c.summary ? '<p class="guide-summary">'+escape(c.summary.text)+'</p>' : ''}</div>
    <div class="guide-metrics">${record.rating!=null?metric(record.rating+' / 5','高德评分'):''}${food&&record.average_spend!=null?metric('¥'+record.average_spend,'参考人均'):''}${record.opening_hours?metric(record.opening_hours,'营业时间'):''}</div>
    <section class="guide-ask" id="place-assistant"><div class="guide-section-head"><h3>问旅行助手</h3><button type="button" class="guide-text" data-open-chat>自由提问 ↗</button></div>
    <div class="guide-prompts">${questions.map(q=>`<button type="button" data-place-question="${escape(q)}">${escape(q)}</button>`).join('')}</div>
    <input type="hidden" name="visit-date" value="${escape(date)}"></section>
    <section class="guide-arrival"><h3>到店信息</h3>${record.address?`<p>${icon('map')} ${escape(record.address)}</p>`:''}
    <div class="guide-links">${tel?`<a class="place-phone" href="tel:${escape(tel.replace(/[^+\d]/g,''))}">拨打电话</a>`:''}
    ${c.external_links.map(o=>anchor(o.kind==='map_app'?'高德导航':o.label,o.url)).join('')}</div></section>
    ${facts.length?`<section><h3>出发前知道</h3>${facts.map(f=>`<p class="guide-fact"><b>${escape(f.topic)}</b>　${escape(f.text)} ${f.source_ids.map(id=>c.sources.find(s=>s.id===id)).filter(Boolean).map(s=>anchor('↗',s.url,'guide-cite')).join('')}</p>`).join('')}</section>`:''}
    <section class="guide-articles">${articlesHTML([...new Map([...c.sources,...(sessionArticles.get(placeKey(record))||[])].map(s=>[s.url,s])).values()])}</section>
    </div>`;
}
// Enrich only a chosen place. Provider records, photos and research cards live in this session.
export async function enrichSelectedCard(record, root) {
  if (!root || record.content.summary) return;
  // The same interactive detail read also serves the optional preview. A search
  // card may render before it finishes; never launch a competing detail lookup.
  if(!detailHeaders(record.city,record.provider_id)['X-Place-Receipt']){
    try{await fetchPlace(record.city,record.provider_id,undefined,{priority:'interactive'});}
    catch{return;}
    if(!root.isConnected)return;
  }
  const key = placeKey(record);
  if (!guides.has(key)) {
    const request = fetch('/api/places/ask',{method:'POST',headers:{...detailHeaders(record.city,record.provider_id),'Content-Type':'application/json'},cache:'no-store',
      body:JSON.stringify({city:record.city,provider_id:record.provider_id,question:'写一句地点简介。先搜索同城同分店可读的原文。从报道里选一个典型体验、招牌菜或具体看点，紧跟引用。只写这个细节，省略营业时间、人均、评级和地址。'})})
      .then(async r=>r.ok?await r.json():null).catch(()=>null);
    guides.set(key,request);
  }
  const result = await guides.get(key);
  if(!result?.ok) { guides.delete(key); return; }
  if(result.place?.provider_id!==record.provider_id) return;
  const cited=(result.sources||[]).filter(s=>s.id.startsWith('article-') && href(s.url));
  addArticles(key,result.articles);
  if(!root.isConnected) return;
  if(cited.length) {
    const normalized = result.answer.replace(/([。！？])\s*((?:\[[a-z][a-z0-9-]*\])+)/g,'$2$1');
    const sentences=(normalized.match(/[^。！？\n]+[。！？]?(?:\[[a-z0-9-]+\])*/g)||[]).filter(s=>s.trim());
    const clean = sentences.filter(s => s.trim() && !/营业时间|评分|人均|[0-9]{2}:[0-9]{2}|待核实|无法核实|没有查到/.test(s));
    const lead=clean.filter(s=>cited.some(c=>s.includes('['+c.id+']')) && s.replace(/\[[a-z0-9-]+\]/g,'').trim().length>5).slice(0,2).join('')
      .replace(/\[[a-z0-9-]+\]/g,'').replace(/[*#]/g,'').trim();
    if(lead && lead.length<=220) root.querySelector('.guide-intro').innerHTML='<p class="guide-summary">'+escape(lead)+' '+anchor('↗',cited[0].url,'guide-cite')+'</p>';
  }
  root.querySelector('.guide-articles').innerHTML=articlesHTML(sessionArticles.get(key)||[]);
}
const storageKey='manxing-place-conversations-v1';
let ephemeral=[], active=null;
function readThreads() {
  try {
    const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(Array.isArray(saved)) return saved.filter(t=>t && Array.isArray(t.messages) && typeof t.id==='string' && t.place?.id);
  } catch { /* A private window can keep using the current session. */ }
  return ephemeral;
}
function save(thread) {
  const threads=[thread,...readThreads().filter(t=>t.id!==thread.id)].slice(0,30);
  ephemeral=threads;
  const stored=threads.map(t=>({...t,messages:t.messages.map(m=>{
    if(m.role!=='assistant') return m;
    return {...m,recommendations:(m.recommendations||[]).map(p=>({provider_id:p.provider_id,name:p.name}))};
  })}));
  try { localStorage.setItem(storageKey,JSON.stringify(stored)); } catch { /* Session stays usable. */ }
}
function createThread(ctx,date) {
  return {id:newId(),trip:ctx.tripId,city:ctx.city,date,place:{id:ctx.providerId,name:ctx.name},messages:[],title:ctx.name};
}
function recommendationsFor(message) {
  const places=[...(message.blocks||[]).filter(b=>b?.type==='places').flatMap(b=>b.places||[]),...(message.recommendations||[])];
  return [...new Map(places.filter(p=>p?.provider_id).map(p=>[p.provider_id,p])).values()];
}
function citedMessage(message) {
  // Reuse the main chat's safe formatting and complete supplier original-text
  // renderer. This read-only drawer keeps its existing map-only place actions.
  const blocks=(message.blocks||[]).filter(b=>['supplier_advice','contact'].includes(b?.type));
  const content=renderBlocks({...message,blocks,recommendations:[],steps:[]});
  const phone=String(message.phone||'').split(/[;,；]/)[0].replace(/[^+\d]/g,'');
  return `${content}${phone && !blocks.some(b=>b.type==='contact') ? '<a class="guide-call" href="tel:'+escape(phone)+'">拨打门店电话 ↗</a>' : ''}${recommendationsFor(message).map(p=>`<button type="button" class="chat-poi" data-map-poi="${escape(p.provider_id)}"><span><b>${escape(p.name)}</b><small>${escape(p.category)}${p.outward?' · 步行约 '+p.outward.minutes+' 分钟':''}${p.back?' · 返回约 '+p.back.minutes+' 分钟':''}</small></span><span>地图 ↗</span></button>`).join('')}`;
}
async function receive(response,onProgress) {
  if(!response.ok) { const e=await response.json().catch(()=>({})); throw Error(e.message||'查询暂时不可用，稍后再试'); }
  if(!response.headers.get('Content-Type')?.includes('application/x-ndjson')) return response.json();
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let pending='';
  try {
    while(true){
      const {done,value}=await reader.read();
      pending+=decoder.decode(value,{stream:!done});
      const lines=pending.split('\n'); pending=lines.pop();
      for(const line of lines.filter(Boolean)){
        const event=JSON.parse(line);
        if(event.type==='progress') onProgress(event.label);
        if(event.type==='result') return event.result;
        if(event.type==='error') throw Error(event.message);
      }
      if(done) throw Error('连接中断，点重试继续');
    }
  } finally { reader.releaseLock(); }
}
export function resumePlaceChat() { return active?.resume || null; }
export function closePlaceChat() { active?.dispose(false); }
export function mountPlaceAssistant(root,ctx) {
  if (!root) return;
  root.onclick = e=>{
    const trigger=e.target.closest('[data-place-question],[data-open-chat]');
    if(!trigger) return;
    if(ctx.openChat){ctx.openChat(trigger.dataset.placeQuestion);return;}
    const date=root.querySelector('[name="visit-date"]').value;
    const saved=readThreads().find(t=>t.trip===ctx.tripId && t.place.id===ctx.providerId && t.date===date);
    showChat(ctx,saved||createThread(ctx,date),trigger.dataset.placeQuestion);
  };
}
function showChat(ctx,thread,question) {
  closePlaceChat();
  ctx.prepareMap?.(thread.place.id);
  const drawer=document.createElement('section');
  drawer.className='travel-chat'; drawer.setAttribute('role','dialog');drawer.setAttribute('aria-label','旅行助手');
  document.body.append(drawer); document.body.classList.add('chat-is-open');
  let busy=false, controller, disposed=false, progress=[], error='', failed='', draft='';
  function dispose(back=true) {
    if(disposed)return;
    disposed=true; controller?.abort(); drawer.remove(); document.body.classList.remove('chat-is-open');
    window.removeEventListener('keydown',onKey);window.removeEventListener('popstate',onPop);
    active=null;
    if(back) ctx.returnPlace(thread.place.id);
  }
  const onPop=()=>dispose();
  const onKey=e=>{if(e.key==='Escape' && !e.defaultPrevented && !document.querySelector('#modal[open]')){e.preventDefault();backToPlace();}};
  function backToPlace(){ if(history.state?.placeChat) history.back(); else dispose(); }
  if(!history.state?.placeChat) history.pushState({...history.state,placeChat:true},'','');
  window.addEventListener('popstate',onPop);window.addEventListener('keydown',onKey);
  active={dispose,resume:()=>showChat(ctx,thread)};
  function render() {
    const threads=readThreads().filter(t=>t.trip===ctx.tripId && t.city===ctx.city);
    drawer.innerHTML=`<header class="chat-head"><button type="button" class="chat-back" aria-label="返回地点">‹</button><div><small>慢行 · 旅行助手</small><h2>${escape(thread.place.name)}</h2></div>
      <details class="chat-menu"><summary aria-label="历史对话">历史 ▾</summary><div><button data-new-chat>＋ 新对话</button>${threads.map(t=>`<button data-thread="${escape(t.id)}">${escape(t.title)}<small>${escape(t.place.name)} · ${escape(t.date||'不限日期')}</small></button>`).join('')}</div></details></header>
      <div class="chat-context"><label>行程日期 <input type="date" name="chat-date" value="${escape(thread.date||'')}" ${busy?'disabled':''}></label></div>
      <div class="chat-scroll place-chat">${thread.messages.map(m=>`<article class="place-chat-message ${m.role==='user'?'user':'assistant'}">${m.role==='user'?`<p>${escape(m.content)}</p>`:citedMessage(m)+ (m.steps?.length?`<details class="chat-steps"><summary>查看查询过程</summary>${m.steps.map(s=>'<div>'+escape(s)+'</div>').join('')}</details>`:'')}</article>`).join('')}
      ${!thread.messages.length?'<p class="chat-empty">想了解这个地方的特色、费用，还是附近的去处？</p>':''}
      <div class="place-chat-status" role="status">${busy?escape(progress.at(-1)||'正在查询…'):escape(error)}${error?' <button type="button" data-retry>重试</button>':''}</div></div>
      <form class="place-question-form chat-compose"><input aria-label="追问" name="question" maxlength="1000" placeholder="继续问旅行助手…" value="${escape(draft)}" autocomplete="off" required><button type="submit" class="primary" ${busy?'disabled':''}>发送</button></form>`;
    const scroll=drawer.querySelector('.chat-scroll');scroll.scrollTop=scroll.scrollHeight;
  }
  async function ask(q,retry=false){
    q=q?.trim();if(!q||busy)return;
    busy=true;draft='';error='';failed='';progress=[];
    const previous=retry?thread.messages.slice(0,-1):thread.messages;
    const historyMessages=previous.slice(-6).map(m=>({role:m.role,content:m.content.slice(0,2500)}));
    if(!retry){if(!thread.messages.length)thread.title=q.slice(0,36);thread.messages.push({role:'user',content:q});}
    save(thread);controller=new AbortController();render();
    try{
      const response=await fetch('/api/places/ask',{method:'POST',headers:{...detailHeaders(ctx.city,thread.place.id),'Content-Type':'application/json',Accept:'application/x-ndjson'},cache:'no-store',signal:controller.signal,
        body:JSON.stringify({city:ctx.city,provider_id:thread.place.id,visit_date:thread.date||null,question:q,history:historyMessages})});
      const result=await receive(response,label=>{
        if(disposed)return;
        if(progress.at(-1)!==label)progress.push(label);
        drawer.querySelector('.place-chat-status').textContent=label;
      });
      if(disposed)return;
      if(!result.ok || result.place?.provider_id!==thread.place.id || result.visit_date!==(thread.date||null))throw Error('请重新打开当前地点');
      addArticles(ctx.city.replace(/市$/,'')+'|'+thread.place.id,result.articles);
      const recommendations=recommendationsFor(result);
      ctx.mapSuggestions?.(recommendations, thread.place.id);
      thread.messages.push({role:'assistant',phone:result.phone,content:result.answer,sources:result.sources,steps:progress,
        blocks:(result.blocks||[]).filter(b=>['supplier_advice','contact'].includes(b?.type)),
        recommendations:recommendations.map(p=>({provider_id:p.provider_id,name:p.name,category:p.category,outward:p.outward,back:p.back}))});
      if(thread.messages.length>24)thread.messages.splice(0,thread.messages.length-24);
      save(thread);
    }catch(e){if(!disposed){error=e.message||'连接中断';failed=q;}}
    finally{if(!disposed){busy=false;render();}}
  }
  drawer.addEventListener('input',e=>{if(e.target.name==='question')draft=e.target.value;});
  drawer.addEventListener('submit',e=>{e.preventDefault();ask(drawer.querySelector('[name=question]').value);});
  drawer.addEventListener('change',e=>{
    if(e.target.name==='chat-date'&&!busy){const date=e.target.value;thread=readThreads().find(t=>t.trip===ctx.tripId&&t.place.id===thread.place.id&&t.date===date)||createThread({...ctx,providerId:thread.place.id,name:thread.place.name},date);error=failed=draft='';render();}
  });
  drawer.addEventListener('click',e=>{
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.sourceRecord){revealSourceRecord(b);return;}
    if(b.matches('.chat-back')){backToPlace();return;}
    if(b.dataset.mapPoi){ctx.showRecommendation(b.dataset.mapPoi,()=>showChat(ctx,thread));return;}
    if(b.hasAttribute('data-retry')){ask(failed,true);return;}
    if(busy)return;
    if(b.hasAttribute('data-new-chat'))thread=createThread({...ctx,providerId:thread.place.id,name:thread.place.name},thread.date);
    else if(b.dataset.thread)thread=readThreads().find(t=>t.id===b.dataset.thread&&t.trip===ctx.tripId&&t.city===ctx.city)||thread;
    else return;
    ctx.prepareMap?.(thread.place.id);
    error=failed=draft='';render();
  });
  render();drawer.querySelector('.chat-back').focus({preventScroll:true});
  if(question)void ask(question);
}
