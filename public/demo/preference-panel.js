import {readPreferences,writePreferences,preferenceChoices,hasPreferences} from './trip-preferences.js';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function openPreferencePanel(thread,{save,onSaved,toast}) {
 const existing=document.querySelector('.trip-preference-panel');if(existing){existing.showModal();return;}
 const p=readPreferences(thread.memory,thread.tripId),dialog=document.createElement('dialog');dialog.className='trip-preference-panel';dialog.setAttribute('aria-label','这次旅行的偏好');
 const checks=(key,title)=>`<fieldset><legend>${title}</legend><div class="preference-checks">${preferenceChoices[key].map(v=>`<label><input type="checkbox" name="${key}" value="${esc(v)}" ${p[key].includes(v)?'checked':''}>${esc(v)}</label>`).join('')}</div></fieldset>`;
 const select=(key,title)=>`<label class="field">${title}<select name="${key}">${preferenceChoices[key].map(v=>`<option ${p[key]===v?'selected':''}>${v}</option>`).join('')}</select></label>`;
 dialog.innerHTML=`<form><header><h2>这次旅行的偏好</h2><button type="button" data-pref-close aria-label="关闭偏好">×</button></header><div class="preference-fields"><p class="small">全部可选，只用于这份旅行的推荐。保存偏好不会修改行程或账目。</p>${checks('interests','想看的景点类型')}${checks('tastes','餐饮口味')}${checks('avoids','忌口／排除')}${select('spending','消费偏好')}
 <label class="field">餐饮人均上限（元／餐，可选）<input name="dining_budget" type="number" min="0" max="10000" step="1" value="${p.dining_budget??''}" placeholder="不知道就留空"></label>${select('pace','游览节奏')}
 <label class="field">其他偏好<textarea name="notes" maxlength="500" rows="3" placeholder="例如：偏爱有地方特色的建筑，少去网红打卡点">${esc(p.notes)}</textarea></label><p class="preference-status" role="status">${hasPreferences(p)?'已保存的偏好可在这里修改或清空。':'暂未设置偏好。'}</p></div>
 <footer><button type="button" class="secondary" data-pref-clear>清空偏好</button><button type="submit" class="primary">保存偏好</button></footer></form>`;
 const finish=()=>{dialog.close();dialog.remove();};dialog.querySelector('[data-pref-close]').onclick=finish;dialog.addEventListener('cancel',ev=>{ev.preventDefault();finish();});
 async function persist(value){try{await save(t=>writePreferences(t,value));onSaved();toast('偏好已保存到这份旅行。');finish();}catch(e){dialog.querySelector('.preference-status').textContent=e.message;}}
 dialog.querySelector('form').onsubmit=ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);void persist(Object.fromEntries([...['interests','tastes','avoids'].map(k=>[k,f.getAll(k)]),...['spending','dining_budget','pace','notes'].map(k=>[k,f.get(k)])]));};
 dialog.querySelector('[data-pref-clear]').onclick=()=>void persist({});document.body.append(dialog);dialog.showModal();
}
