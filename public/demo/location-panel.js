import {currentLocation} from './current-location.js';
export function openLocationPanel({onPickMap,onUse}={}){
  const existing=document.querySelector('.location-panel');if(existing){existing.focus();return;}
  const d=document.createElement('dialog');d.className='location-panel assistant-navigation';d.setAttribute('aria-label','我的位置');
  const close=()=>{unsubscribe();d.close();d.remove();};
  d.innerHTML='<div class="dialog-head"><h2>我的位置</h2><button type="button" data-location-close aria-label="关闭定位面板">✕</button></div><div class="dialog-body"><p>定位用于地图显示；查询附近时，会将本次位置交给服务查询地点和路线。位置不写入行程、账目或分享。</p><p role="status" data-location-message></p><div class="navigation-buttons"><button class="primary" data-location-use>使用此位置继续</button><button class="secondary" data-location-start>使用我的实际位置</button><button class="secondary" data-location-manual>手动地图选点</button><button class="secondary" data-location-off>关闭定位</button></div></div>';
  document.body.append(d);d.showModal();
  const unsubscribe=currentLocation.subscribe(s=>{const point=currentLocation.snapshot();d.querySelector('[data-location-message]').textContent=s.message||(s.position?s.position.source==='manual'?'已手动选点':`位置已获取 · 精度约 ${Math.round(s.position.accuracy)} 米`:'点击获取位置后，浏览器会请求定位权限。');const start=d.querySelector('[data-location-start]');start.disabled=s.phase==='locating';start.textContent=s.position?.source==='manual'?'使用我的实际位置':s.position?'重新获取设备位置':'获取当前位置';d.querySelector('[data-location-use]').hidden=!onUse||!point;});
  d.addEventListener('cancel',ev=>{ev.preventDefault();close();});
  d.addEventListener('click',async ev=>{
    if(ev.target.closest('[data-location-close]'))return close();
    if(ev.target.closest('[data-location-use]')){const p=currentLocation.snapshot();if(p){close();onUse?.(p);}return;}
    if(ev.target.closest('[data-location-off]')){currentLocation.stop();close();return;}
    if(ev.target.closest('[data-location-manual]')){close();try{const p=await onPickMap?.();if(p){const selected=currentLocation.manual(p);onUse?.(selected);}}catch{}return;}
    if(ev.target.closest('[data-location-start]'))try{const p=await currentLocation.start();if(d.isConnected){close();onUse?.(p);}}catch(err){if(d.isConnected)d.querySelector('[data-location-message]').textContent=err.message;}
  });
}
