import {esc,icon} from './ui-controls.js';
import {preferenceSettings} from './assistant-memory.js';
import {preferenceLabels} from './preference-records.js';
import {preferenceChoices,normalizePreferenceForm,projectPreferenceForm,preferenceSnapshot} from './preference-form.js';

export async function openPreferenceEditor({trip,account=false,initial='trip',modal,onChange}){
  modal('旅行偏好','<section class="preference-editor" aria-label="偏好设置"></section>',
    '<button type="button" class="secondary" data-pref-clear>清空选项</button><button type="submit" form="rich-preference-form" class="primary">保存偏好</button>');
  const dialog=document.querySelector('#modal'),panel=dialog.querySelector('.preference-editor');
  const regions=trip?['trip','global']:['global'],drafts=new Map();
  let scope=regions.includes(initial)?initial:regions[0],reading=0,saving=false,extraEditing=null;
  const current=()=>drafts.get(scope);
  function custom(field,active){return '<label class="field" data-custom="'+field+'" '+(active?'':'hidden')+'>其他（最多500字）<textarea name="custom_'+field+'" maxlength="500" rows="2" '+(active?'':'disabled')+'>'+esc(current().values['custom_'+field])+'</textarea></label>';}
  function checks(field,title){const value=current().values;return '<fieldset><legend>'+title+'</legend><div class="preference-checks">'+preferenceChoices[field].map(v=>
    '<label><input type="checkbox" name="'+field+'" value="'+esc(v)+'" '+(value[field].includes(v)?'checked':'')+'>'+esc(v)+'</label>').join('')+
    '<label><input type="checkbox" data-other="'+field+'" '+(value['custom_'+field]?'checked':'')+'>其他</label></div>'+custom(field,!!value['custom_'+field])+'</fieldset>';}
  function select(field,title){const value=current().values;return '<label class="field">'+title+'<select name="'+field+'" data-other-select="'+field+'">'+preferenceChoices[field].map(v=>'<option '+(value[field]===v?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'+custom(field,value[field]==='其他');}
  function render(feedback=''){
    const data=current(),values=data.values,extra=projectPreferenceForm(data.rows).extra;
    panel.innerHTML='<nav class="preference-tabs" aria-label="偏好范围">'+regions.map(s=>'<button type="button" data-pref-scope="'+s+'" aria-pressed="'+(scope===s)+'">'+preferenceLabels[s]+'</button>').join('')+'</nav>'+
      '<p class="preference-hint">全部可选。'+(scope==='trip'?'用于「'+esc(trip.title)+'」的推荐。':account?'保存到账号，之后每趟旅行都能用。':'保存在这个浏览器，之后每趟旅行都能用。')+'保存偏好不会修改行程或账目。</p>'+
      '<form id="rich-preference-form" class="preference-form">'+checks('interests','想看的景点类型')+checks('tastes','餐饮口味')+checks('avoids','忌口／排除')+select('spending','消费偏好')+
      '<label class="field">餐饮人均上限（元／餐，可选）<input name="dining_budget" type="number" min="1" max="10000" step="1" placeholder="留空" value="'+(values.dining_budget??'')+'"></label>'+select('pace','游览节奏')+
      '<label class="field">其他偏好<textarea name="notes" maxlength="500" rows="3" placeholder="例如：偏爱有地方特色的建筑；少去网红打卡点">'+esc(values.notes)+'</textarea></label></form>'+
      (extra.length?'<details class="preference-extra"><summary>其他已保存的要求（'+extra.length+'）</summary><ul class="preference-list">'+extra.map(row=>'<li><div><strong>'+esc(row.text)+'</strong><small>'+esc(row.scope.type==='day'?'DAY '+row.scope.day:row.scope.type==='place'?'指定地点':'其他要求')+'</small></div><div class="preference-actions"><button type="button" aria-label="编辑'+esc(row.text)+'" data-pref-edit="'+esc(row.id)+'">'+icon('edit')+'</button><button type="button" aria-label="删除'+esc(row.text)+'" data-pref-delete="'+esc(row.id)+'">'+icon('trash')+'</button></div></li>').join('')+'</ul></details>':'')+
      (extraEditing?'<form class="preference-extra-form"><label class="field">修改这条要求<textarea name="preference" rows="2" maxlength="240" required>'+esc(extraEditing.text)+'</textarea></label><div class="preference-submit"><button type="button" class="secondary" data-pref-cancel>取消修改</button><button type="submit" class="primary">保存这条要求</button></div></form>':'')+
      '<p role="status" class="preference-feedback">'+esc(feedback)+'</p>';
  }
  function capture(){
    const form=panel.querySelector('#rich-preference-form');if(!form||!current())return;
    const data=new FormData(form);current().values=Object.fromEntries([...['interests','tastes','avoids'].map(k=>[k,data.getAll(k)]),
      ...['spending','pace','dining_budget','notes',...['interests','tastes','avoids','spending','pace'].map(k=>'custom_'+k)].map(k=>[k,data.get(k)])]);
  }
  async function load(){const token=++reading;try{
    if(!drafts.has(scope)){const rows=await preferenceSettings(trip,scope);if(token!==reading||!panel.isConnected)return;drafts.set(scope,{rows,values:projectPreferenceForm(rows).values});}
    render();
  }catch(error){panel.textContent=error.message;}}
  async function save(edit){
    if(saving)return;saving=true;
    const data=current(),unsaved=structuredClone(data.values);let committed=false;
    dialog.querySelectorAll('button:not([data-action="close-modal"])').forEach(b=>b.disabled=true);
    panel.querySelectorAll('input,select,textarea').forEach(el=>el.disabled=true);
    try{
      data.rows=await preferenceSettings(trip,scope,edit);committed=true;
      data.values=edit.action==='save_form'?projectPreferenceForm(data.rows).values:unsaved;extraEditing=null;
      await onChange?.();render('已保存到'+preferenceLabels[scope]+'。');
    }catch(error){render(committed?'偏好已保存，界面刷新失败，请重新打开。':error.message);}
    finally{saving=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}
  }
  panel.addEventListener('change',ev=>{
    const key=ev.target.dataset.other||ev.target.dataset.otherSelect;
    if(key){const active=ev.target.matches('select')?ev.target.value==='其他':ev.target.checked,field=panel.querySelector('[data-custom="'+key+'"]');field.hidden=!active;field.querySelector('textarea').disabled=!active;}
    capture();panel.querySelector('[role=status]').textContent='有未保存的修改。';
  });
  panel.addEventListener('input',()=>{capture();panel.querySelector('[role=status]').textContent='有未保存的修改。';});
  panel.addEventListener('click',async ev=>{
    const btn=ev.target.closest('button');if(!btn||saving)return;capture();
    if(btn.dataset.prefScope){scope=btn.dataset.prefScope;extraEditing=null;await load();return;}
    const id=btn.dataset.prefEdit||btn.dataset.prefDelete,row=current().rows.find(r=>r.id===id);
    if(btn.dataset.prefDelete&&row){await save({action:'forget',id:row.id,revision:row.revision});return;}
    if(btn.dataset.prefEdit&&row){extraEditing=row;render();panel.querySelector('.preference-extra-form textarea').focus();}
    if(btn.hasAttribute('data-pref-cancel')){extraEditing=null;render();}
  });
  panel.addEventListener('submit',ev=>{
    ev.preventDefault();ev.stopPropagation();if(saving)return;
    if(ev.target.matches('.preference-extra-form')){void save({action:'save',id:extraEditing.id,revision:extraEditing.revision,text:String(new FormData(ev.target).get('preference')).trim()});return;}
    capture();void save({action:'save_form',values:current().values,base:preferenceSnapshot(current().rows)});
  });
  dialog.querySelector('[data-pref-clear]').addEventListener('click',()=>{if(saving||!current())return;current().values=normalizePreferenceForm();extraEditing=null;render('选项已清空，点击“保存偏好”后生效。');});
  await load();
}
