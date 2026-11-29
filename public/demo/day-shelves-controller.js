import {dailyCandidates, setCandidate, setStay, stayFor, nightDate, addShelfVisit, returnShelfVisit, stopRole, shelfNames, visitShelf, placeShelf} from './day-shortlists.js';
import {icon, button, esc} from './ui-controls.js';
import {loadStationHint,stationHint} from './shortlist-route-hints.js';
import {searchPlaces, livePlace, fetchPlace} from './places-client.js';

export function createDayShelves({get, token, place, ensureRef, commit, render, modal, close, toast, grouping, prepareGroup}) {
  let expandedDay='', opened=new Set(), pending=null, modalToken='';
  const current=()=>{const {trip,day}=get();return trip.id+':'+day;};
  function expanded(kind) {
    if(expandedDay!==current()){opened=new Set();expandedDay=current();}
    return opened.has(kind);
  }
  const placement=()=>{if(pending&&pending.token!==token())pending=null;return pending;};
  const dismiss=()=>close({dismiss:true});
  function show(title,body,footer='') {
    modalToken=token();
    modal(title,body,footer);
  }
  const data=kind=>'data-kind="'+kind+'"';
  const cmd=(action,label,kind,id,cls='secondary',extra='')=>button('shelf-'+action,label,esc(label),cls,id,data(kind)+' '+extra);

  async function save(mutate, key=token()) {
    if(!key||key!==token()){toast('行程已改变，请重新操作。');return false;}
    const {trip}=get(), next=structuredClone(trip);
    try {
      if(mutate(next)===false)return false;
      return JSON.stringify(next)===JSON.stringify(trip)||await commit(next);
    } catch(error){toast(error.message);return false;}
  }
  async function saveCandidate(id,kind,key=token()) {
    if(!Object.hasOwn(shelfNames,kind))return false;
    const {day}=get();
    const ok=await save(next=>{
      if(!ensureRef(id,next))return false;
      const ref=next.place_refs[id];
      if(ref.provider!=='amap'||!ref.providerId){toast('请搜索并选择实际门店。');return false;}
      setCandidate(next,day,kind,id);
    },key);
    if(ok)toast('已存入当天'+shelfNames[kind]+'备选');
    return ok;
  }
  async function fromAssistant(providerId,kind) {
    const key=token(),{trip}=get();
    if(!key){toast('请先打开可编辑的行程。');return false;}
    const id='amap-'+providerId;
    try{
      if(!trip.place_refs[id]&&!livePlace(id))await fetchPlace(trip.city,providerId,undefined,{priority:'interactive'});
      return await saveCandidate(id,kind,key);
    }catch(error){toast(error.message);return false;}
  }
  function pick(kind) {
    const {trip,day}=get(), key=token(), name=shelfNames[kind], selected=dailyCandidates(trip,day,kind);
    const rows=items=>items.map(p=>{
      const id=p.id||'amap-'+p.provider_id, saved=selected.includes(id);
      const where=[p.category?.split(/[;；]/).filter(Boolean).at(-1),p.address||p.area||[p.city,p.district].filter(Boolean).join(' · ')].filter(Boolean).join(' · ');
      return button('shelf-save',(saved?'已选':'添加')+p.name,'<span><strong>'+esc(p.name)+'</strong><small>'+esc(where)+'</small></span>'+(saved?icon('check'):icon('plus')),'shelf-choice',id,data(kind)+(saved?' disabled':''));
    }).join('');
    const refs=Object.values(trip.place_refs).filter(p=>p.provider==='amap'&&p.providerId).map(p=>place(p.id)).filter(p=>p&&
      (placeShelf(p)===kind||trip.favorites.includes(p.id)&&!placeShelf(p)));
    refs.sort((a,b)=>Number(trip.favorites.includes(b.id))-Number(trip.favorites.includes(a.id)));
    show('添加'+name+'备选','<form id="shelf-search" class="shelf-search"><input name="q" type="search" aria-label="搜索'+name+'" placeholder="搜索'+esc(trip.city)+'的'+name+'或具体店名" required maxlength="80"><button class="primary">搜索</button></form><div class="shelf-results" aria-live="polite">'+
      (refs.length?'<h3>行程和收藏中的地点</h3>'+rows(refs):'')+'</div>');
    const form=document.querySelector('#shelf-search'), results=document.querySelector('.shelf-results');
    let search;
    form.onsubmit=async event=>{
      event.preventDefault();event.stopPropagation();
      const q=form.elements.q.value.trim();if(!q)return;
      search?.abort();search=new AbortController();const {signal}=search;
      results.textContent='正在查找…';
      try{
        const list=await searchPlaces(trip.city,q,signal,kind);
        if(signal.aborted||!form.isConnected||key!==token())return;
        const normalize=name=>name.trim().normalize('NFKC').toLowerCase().replace(/\s+/g,'');
        const city=normalize(trip.city).replace(/市$/,'');
        const localName=name=>{const n=normalize(name);return n.startsWith(city)?n.slice(city.length).replace(/^市/,''):n;};
        const wanted=localName(q);
        const rank=p=>Number(localName(p.name)===wanted)*2+Number(placeShelf(p)===kind);
        const matches=list.candidates.filter(p=>p.city_match&&(placeShelf(p)===kind||!p.typecode&&!p.category)).sort((a,b)=>rank(b)-rank(a));
        const heading=matches.some(p=>localName(p.name)===wanted)?'':'<h3>相关'+name+' · 请核对门店和地址</h3>';
        if(matches.length)results.innerHTML=heading+rows(matches);
        else results.textContent='没有找到与「'+q+'」匹配的'+name+'，可以换个店名或街道。';
      }catch(e){if(!signal.aborted&&form.isConnected)results.textContent=e.message;}
    };
  }
  function startPosition(id,kind,repeat=false) {
    const {trip,day}=get();
    if(!token()||!dailyCandidates(trip,day,kind).includes(id))return;
    const already=trip.activities.some(a=>a.day===day&&a.place===id&&visitShelf(trip,a)===kind);
    if(kind==='meal'&&already&&!repeat){detail(id,kind);return;}
    dismiss();
    pending={id,kind,repeat,token:token()};
    render();
    const first=document.querySelector('.gap-button:not([disabled])');
    first?.focus({preventScroll:true});first?.scrollIntoView({block:'nearest'});
  }
  async function insert({id,kind,repeat=false,token:key},before,parent) {
    const {day,trip}=get();
    // A known parent relationship can be checked locally. Resolve an explicit
    // nested drop if its venue records have not yet been read in this session.
    const record=livePlace(id)||place(id);
    const rows=trip.activities.filter(a=>a.day===day);
    const index=before?rows.findIndex(a=>a.id===before):rows.length;
    const prev=rows[index-1],nearbyOwner=parent||prev?.parent_activity_id||prev?.id;
    if(nearbyOwner&&kind==='meal'&&record?.providerId&&!livePlace(id)){
      try{await fetchPlace(trip.city,record.providerId);}catch{/* existing identity can still have parent evidence */}
    }
    if(nearbyOwner&&kind==='meal'&&(record?.provider_id||record?.providerId))await prepareGroup(livePlace(id)||record,nearbyOwner);
    const chosen=livePlace(id)||record;
    const ok=await save(next=>{
      if(!addShelfVisit(next,{day,id,kind,before,parent,record:chosen,records:grouping(chosen),repeat})){
        toast(kind==='stay'?'这里已经是这家酒店了。':'这家店已排入，可在备选详情中再安排一次用餐。');
        return false;
      }
    },key);
    if(ok){pending=null;render();toast('已排入当天安排');}
    return ok;
  }
  async function moveBack(activityId,key=token()) {
    const ok=await save(next=>returnShelfVisit(next,activityId),key);
    if(ok){dismiss();toast('已移回当天备选');}
    return ok;
  }
  function detail(id,kind) {
    const {trip,day,readonly}=get(), p=place(id), night=kind==='stay'&&stayFor(trip,day,id);
    const visits=trip.activities.filter(a=>a.day===day&&a.place===id);
    if(!p)return;
    const choices=[];
    if(!readonly){
      if(kind==='stay')choices.push(cmd('night',night?'调整入住日期':'选为今晚住宿',kind,id));
      choices.push(cmd('place',visits.length&&kind==='meal'?'再安排一次用餐':'排入当天安排',kind,id,'primary',visits.length&&kind==='meal'?'data-repeat':''));
      for(const a of visits.filter(a=>!a.done&&!a.locked))choices.push(cmd('edit','编辑第 '+(trip.activities.filter(b=>b.day===day).findIndex(b=>b.id===a.id)+1)+' 站',kind,a.id));
      if(!visits.length&&!night)choices.push(cmd('remove','移出当天备选',kind,id,'text-btn'));
    }
    const station=kind==='stay'&&stationHint(trip,day,id);
    show(p.name,(station?'<p data-station-hint>'+esc(station.text)+'</p>':'')+'<p class="small">'+esc(p.address||p.area||trip.city)+'</p>'+(night?'<p>'+night.label+' · '+nightDate(trip,night.from)+' 至 '+nightDate(trip,night.to)+'</p>':'')+'<div class="shelf-modal-actions">'+choices.join('')+'</div>');
    const out=document.querySelector('[data-station-hint]');
    if(out)void loadStationHint(trip,day,id).then(h=>{if(out.isConnected&&h)out.textContent=h.text;});
  }
  function nightForm(id) {
    const {trip,day}=get(),night=stayFor(trip,day,id), currentNight=trip.days[day-1].overnight_place===id;
    const from=currentNight?night.from:day, end=currentNight?night.to:day+1;
    const options=(lo,hi,chosen)=>Array.from({length:hi-lo+1},(_,i)=>lo+i).map(n=>'<option value="'+n+'" '+(n===chosen?'selected':'')+'>'+nightDate(trip,n)+'</option>').join('');
    show('安排住宿','<p>'+esc(place(id).name)+'</p><form id="shelf-night"><div class="time-fields"><label class="field">入住<select name="from">'+options(1,trip.days.length,from)+'</select></label><label class="field">退房<select name="to">'+options(from+1,trip.days.length+1,end)+'</select></label></div></form>',
      (currentNight?cmd('clear-night','取消这段住宿','stay',id,'text-btn'):'')+'<button class="primary" form="shelf-night">保存住宿</button>');
    const form=document.querySelector('#shelf-night'), key=token();
    form.elements.from.onchange=()=>{const start=Number(form.elements.from.value);form.elements.to.innerHTML=options(start+1,trip.days.length+1,Math.max(start+1,Number(form.elements.to.value)));};
    form.onsubmit=async event=>{
      event.preventDefault();event.stopPropagation();if(key!==token())return;
      const start=Number(form.elements.from.value), until=Number(form.elements.to.value);
      const apply=(next,replace)=>{
        if(currentNight)for(let n=night.from;n<night.to;n++)delete next.days[n-1].overnight_place;
        return setStay(next,start,until,id,replace);
      };
      const conflicts=apply(structuredClone(trip),false);
      if(conflicts.length){
        show('替换已有住宿','<p>'+esc(nightDate(trip,start)+' 至 '+nightDate(trip,until)+' 与 '+conflicts.map(v=>place(v).name).join('、')+' 的住宿重叠。')+'</p>',button('close','保留原住宿','保留原住宿','secondary')+'<button class="primary" id="shelf-replace">替换重叠夜晚</button>');
        document.querySelector('#shelf-replace').onclick=async()=>{if(await save(next=>apply(next,true),key)){dismiss();toast('住宿已更新');}};
      }else if(await save(next=>apply(next,false),key)){dismiss();toast('住宿已保存');}
    };
  }
  function edit(id) {
    const {trip,day}=get(),rows=trip.activities.filter(a=>a.day===day),a=rows.find(a=>a.id===id);
    if(!a||a.done||a.locked)return;
    const kind=visitShelf(trip,a), key=token();
    if(!kind)return;
    show(place(a.place).name,'<p>'+esc(kind==='stay'?stopRole(rows,a):'用餐安排')+'</p><form id="shelf-visit-edit">'+(kind==='meal'?'<label class="field">用餐时长（可选，分钟）<input type="number" name="minutes" min="15" max="1439" placeholder="待定" value="'+(a.duration||'')+'"></label>':'')+'<label class="field">备注（可选）<input maxlength="80" name="note" value="'+esc(a.visit_note||'')+'"></label></form>',
      cmd('return','移回备选',kind,id,'text-btn')+'<button class="primary" form="shelf-visit-edit">保存</button>');
    const form=document.querySelector('#shelf-visit-edit');
    form.onsubmit=async event=>{
      event.preventDefault();event.stopPropagation();
      if(await save(next=>{
        const row=next.activities.find(v=>v.id===id);
        if(form.elements.minutes){row.visit_kind=kind;row.duration=Number(form.elements.minutes.value);}
        const note=form.elements.note.value.trim();if(note)row.visit_note=note;else delete row.visit_note;
      },key)){dismiss();toast('安排已保存');}
    };
  }
  async function click(el) {
    const {action,id,kind}=el.dataset,{trip,day,readonly}=get();
    if(readonly&&!['shelf-expand','shelf-detail'].includes(action))return;
    if(el.closest('#modal')&&action!=='shelf-source'&&action!=='shelf-edit'&&modalToken!==token()&&!readonly){toast('行程已改变，请重新打开。');return;}
    switch(action){
      case 'shelf-expand': if(expanded(kind))opened.delete(kind);else opened.add(kind);render();break;
      case 'shelf-pick': pick(kind);break;
      case 'shelf-detail': detail(id,kind);break;
      case 'shelf-save': {
        if(await saveCandidate(id,kind))dismiss();
        break;
      }
      case 'shelf-source': if(await saveCandidate(id,kind))dismiss();break;
      case 'shelf-night':nightForm(id);break;
      case 'shelf-clear-night': {
        const n=stayFor(trip,day,id);
        if(n&&await save(next=>{for(let i=n.from;i<n.to;i++)delete next.days[i-1].overnight_place;})){dismiss();toast('已取消这段住宿');}
        break;
      }
      case 'shelf-place':startPosition(id,kind,el.hasAttribute('data-repeat'));break;
      case 'shelf-cancel':pending=null;render();break;
      case 'shelf-gap': {const gap=el.closest('.place-gap');if(placement())await insert(pending,gap.dataset.before,gap.dataset.parent);break;}
      case 'shelf-edit':edit(id);break;
      case 'shelf-return':await moveBack(id);break;
      case 'shelf-remove':if(await save(next=>setCandidate(next,day,kind,id,false))){dismiss();toast('已移出当天备选');}break;
    }
  }
  return {expanded,placement,insert,moveBack,click,fromAssistant,
    cancel(refresh=true){if(pending){pending=null;if(refresh)render();}},
    returnKind(id){const {trip}=get(),a=trip.activities.find(x=>x.id===id);return a&&!a.done&&!a.locked&&!trip.activities.some(x=>x.parent_activity_id===id)&&visitShelf(trip,a);}};
}
