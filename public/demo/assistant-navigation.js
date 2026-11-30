import {searchPlaces,fetchPlace,livePlace} from './places-client.js';
import {navigationUrl} from './navigation.js';
import {rememberRoute} from './route-cache.js';
import {schedule,time} from './core.js';
import {enhanceTimeInputs} from './time-picker.js';
import {escapeHTML as e,renderBlocks} from './assistant-blocks.js';
export const routeModes=[['walking','步行'],['cycling','骑行'],['transit','公交／地铁'],['driving','打车／驾车']];
const point=p=>[p.location.longitude,p.location.latitude].join(',');
export const sameEndpoint=(a,b)=>!!a&&!!b&&(a.provider_id===b.provider_id||a.location&&b.location&&point(a)===point(b));
export function installAssistantNavigation({getContext,toast}) {
  const record=async(id,signal)=>livePlace('amap-'+id)||(await fetchPlace(getContext().trip.city,id,signal,{priority:'interactive'})).place;
  function dialog(title) {
    const d=document.createElement('dialog');d.className='assistant-navigation';d.setAttribute('aria-label',title);
    d.innerHTML=`<div class="dialog-head"><h2>${e(title)}</h2><button type="button" class="icon-btn" data-nav-close aria-label="关闭${e(title)}">✕</button></div><div class="dialog-body"></div>`;
    document.body.append(d);d.showModal();return d;
  }
  function pickPlace({title='选择地点',onPick,onCancel=()=>{}}={}) {
    const context=getContext(),d=dialog(title),body=d.querySelector('.dialog-body');let search=null,sequence=0;
    const finish=()=>{search?.abort();d.close();d.remove();};
    const cancel=()=>{finish();onCancel();};
    const options=context.trip.days.map(day=>{
      const rows=context.trip.activities.filter(a=>a.day===day.day&&context.trip.place_refs[a.place].providerId);
      return rows.length?`<section><h3>DAY ${day.day} · ${e(day.date)}</h3>${rows.map(a=>`<button type="button" class="place-choice" data-nav-place="${e(context.trip.place_refs[a.place].providerId)}" data-nav-activity="${e(a.id)}"><strong>${e(context.trip.place_refs[a.place].name)}</strong><small>${a.arrangement?'已设置安排时间':'行程地点'}</small></button>`).join('')}</section>`:'';
    }).join('');
    body.innerHTML=`<form data-nav-search class="navigation-search"><label class="field">搜索${e(context.trip.city)}其他地点<input name="query" maxlength="80" placeholder="地点或分店名称" required></label><button class="secondary">搜索</button></form><p role="status" data-nav-status></p><div data-nav-results></div><div class="navigation-saved">${options||'<p>行程里还没有地点，可以搜索选择。</p>'}</div>`;
    d.addEventListener('cancel',ev=>{ev.preventDefault();cancel();});
    d.querySelector('[data-nav-close]').onclick=cancel;
    d.addEventListener('submit',async ev=>{
      ev.preventDefault();ev.stopPropagation();search?.abort();search=new AbortController();const request=++sequence;
      body.querySelector('[data-nav-status]').textContent='正在搜索…';
      try{const result=await searchPlaces(context.trip.city,new FormData(ev.target).get('query'),search.signal);
        if(!d.isConnected||request!==sequence)return;
        body.querySelector('[data-nav-results]').innerHTML=(result.candidates||[]).map(p=>`<button class="place-choice" data-nav-place="${e(p.provider_id)}"><strong>${e(p.name)}</strong><small>${e(p.address||p.district||p.city)}</small></button>`).join('');
        body.querySelector('[data-nav-status]').textContent=result.candidates.length?'搜索结果，选择一个地点':'没有找到，请换个名称';
      }catch(err){if(d.isConnected&&request===sequence&&err.name!=='AbortError')body.querySelector('[data-nav-status]').textContent=err.message;}
    });
    d.addEventListener('click',async ev=>{
      const b=ev.target.closest('[data-nav-place]');if(!b)return;
      b.disabled=true;
      try{const p=await record(b.dataset.navPlace);if(!d.isConnected)return;
        if(getContext().trip.id!==context.trip.id)throw Error('旅行已切换，请重新选择');
        const activity=context.trip.activities.find(a=>a.id===b.dataset.navActivity);finish();await onPick(p,activity);
      }catch(err){toast(err.message);b.disabled=false;}
    });
  }
  async function route(destinationId,scope={},onClose=()=>{}) {
    const context=getContext(),trip=context.trip;let destination,origin=null;
    try{destination=await record(destinationId);}catch(err){toast(err.message);onClose();return;}
    if(getContext().trip.id!==trip.id)return;
    if(scope.type==='place'&&scope.place_id)try{origin=await record(scope.place_id);}catch{/* Explicit selection remains available. */}
    const d=dialog('查路线'),body=d.querySelector('.dialog-body');let request=null,sequence=0,mode='',result=null,error='';
    const day=trip.days.find(x=>x.day===scope.day)||trip.days.find(x=>x.day===context.day)||trip.days[0];
    const originActivity=trip.activities.find(a=>a.id===scope.activity_id)||trip.activities.find(a=>a.day===day.day&&trip.place_refs[a.place].providerId===origin?.provider_id);
    const row=originActivity&&schedule(trip,day.day).find(a=>a.id===originActivity.id);
    let scheduledDeparture=Number.isInteger(row?.end)&&row.end<1440;
    const now=new Date(),current=now.getHours()*60+now.getMinutes();
    let date=day.date,departure=Number.isInteger(row?.end)&&row.end<1440?time(row.end):time(current);
    const finish=()=>{request?.abort();d.close();d.remove();onClose();};
    d.addEventListener('cancel',ev=>{ev.preventDefault();finish();});d.querySelector('[data-nav-close]').onclick=finish;
    function render(){
      body.innerHTML=`<div class="route-endpoints"><span>从</span><button class="place-choice" data-nav-origin><strong>${e(origin?.name||'选择出发地点')}</strong><small>行程地点或搜索其他地点 · 点击更换</small></button><span>到</span><strong>${e(destination.name)}</strong></div><p class="small muted">讨论对象不会改变。查询不会改动行程。</p><div class="edit-row"><label class="field">出发日期<input name="route_date" type="date" value="${e(date)}" required></label><label class="field">出发时间<input name="route_time" type="time" value="${e(departure)}" required></label></div><p class="small muted" data-nav-time-note>${row?.end!=null?'默认按起点行程的离开时间':'默认时刻取当前时间，可修改'}；日期为所选行程日。驾车为查询时路况估算。</p><fieldset class="route-mode-picker"><legend>选择交通方式</legend>${routeModes.map(([value,label])=>`<label><input type="radio" name="route_mode" value="${value}" ${value===mode?'checked':''}>${label}</label>`).join('')}</fieldset><p role="status" data-nav-status>${e(error)}</p><div class="navigation-buttons"><button class="primary" data-nav-query ${!origin||!mode||request?'disabled':''}>${request?'正在查询…':'查询所选路线'}</button>${request?'<button class="secondary" data-nav-cancel>取消查询</button>':''}</div><div data-nav-route>${result?renderBlocks({blocks:[{type:'route',from:origin,to:destination,route:result,navigation_url:navigationUrl(origin,destination,mode,true)}]}):''}</div>`;
      const timeInput=body.querySelector('[name=route_time]');timeInput.dataset.date=date;enhanceTimeInputs(body);
      body.querySelector('[data-nav-time-note]').textContent=(scheduledDeparture?'默认按起点行程的离开时间':'默认时刻取当前时间，可修改')+'；日期为所选行程日。驾车为查询时路况估算。';
      // A route card already has a direct navigation link; no inert map action.
      body.querySelector('[data-assistant-view-route]')?.remove();
    }
    function invalidate(){sequence++;request?.abort();request=null;result=null;error='';}
    body.addEventListener('change',ev=>{
      if(ev.target.name==='route_date')date=ev.target.value;
      if(ev.target.name==='route_time')departure=ev.target.value;
      if(ev.target.name==='route_mode')mode=ev.target.value;
      invalidate();render();
    });
    body.addEventListener('click',async ev=>{
      if(ev.target.closest('[data-nav-origin]')){invalidate();pickPlace({title:'从哪里出发？',onCancel:render,onPick:(p,a)=>{origin=p;const r=a&&schedule(trip,a.day).find(x=>x.id===a.id);scheduledDeparture=Number.isInteger(r?.end)&&r.end<1440;if(a)date=trip.days.find(x=>x.day===a.day).date;departure=scheduledDeparture?time(r.end):time(current);render();}});return;}
      if(ev.target.closest('[data-nav-cancel]')){invalidate();error='已取消查询，可重新查询；行程保持原样。';render();return;}
      if(!ev.target.closest('[data-nav-query]'))return;
      if(sameEndpoint(origin,destination)){error='起点和终点是同一位置，请更换出发地点。';render();return;}
      if(!origin?.location||!destination?.location){error='缺少地点坐标，请重新选择地点。';render();return;}
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d{2}:\d{2}$/.test(departure)){error='请填写出发日期和时间。';render();return;}
      const stamp=++sequence;request=new AbortController();const query={city:trip.city,city_code:origin.city_code||'',origin:point(origin),destination:point(destination),coordinate_system:'GCJ-02',mode,departure_at:date+'T'+departure+':00+08:00'};render();
      try{const response=await fetch('/api/routes?'+new URLSearchParams(query),{cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(28000)])});const data=await response.json();
        if(!d.isConnected||stamp!==sequence)return;
        if(!response.ok||!data.ok)throw Error(data.message||'路线暂时不可用，请重试');
        rememberRoute(query,data);result=data.alternatives?.find(r=>r.minutes!=null);if(!result)throw Error('没有查到可用路线，可换一种交通方式。');
        error=routeModes.find(([v])=>v===mode)[1]+' · '+date+' '+departure+' 出发 · 高德估算';
      }catch(err){if(d.isConnected&&stamp===sequence)error=err.name==='TimeoutError'?'路线查询超时，请重试':err.message;}
      finally{if(d.isConnected&&stamp===sequence){request=null;render();}}
    });
    render();
  }
  return {pickPlace,route};
}
