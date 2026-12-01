import {esc,icon} from './ui-controls.js';
import {preferenceSettings} from './assistant-memory.js';
import {preferenceLabels} from './preference-records.js';
import {preferenceCategories} from './preference-categories.js';

export async function openPreferenceEditor({trip,account=false,initial='trip',modal,onChange}){
  modal('旅行偏好','<section class="preference-editor" aria-label="偏好设置"></section>');
  const panel=document.querySelector('#modal .preference-editor');
  let scope=initial,rows=[],editing=null,removing=null,reading=0,saving=false;
  let category=null,draftText='',quickValue,entryKey;
  const regions=trip?['trip','global']:['global'];
  function render(feedback=''){
    const label=preferenceLabels[scope],hint=scope==='global'?(account?'保存到账号，之后每趟旅行都能用。':'保存在这个浏览器，之后每趟旅行都能用。'):'仅用于「'+trip.title+'」，同一行程的新对话也能用。';
    panel.innerHTML='<nav class="preference-tabs" aria-label="偏好范围">'+regions.map(s=>
      '<button type="button" data-pref-scope="'+s+'" aria-pressed="'+(scope===s)+'">'+preferenceLabels[s]+'</button>').join('')+'</nav>'+
      '<p class="preference-hint">'+esc(hint)+'</p><ul class="preference-list">'+rows.map(r=>{
        const sub=[r.needs_scope?'待确认适用范围':'',r.scope.type==='day'?'DAY '+r.scope.day:r.scope.type==='city'?r.scope.city:r.scope.type==='place'?'指定地点':'',r.origin==='manual'?'手动添加':'来自对话'].filter(Boolean).join(' · ');
        const actions=removing===r.id?'<button type="button" data-pref-remove="'+esc(r.id)+'">确认删除</button><button type="button" data-pref-cancel>取消</button>':
          '<button type="button" aria-label="编辑'+esc(r.text)+'" data-pref-edit="'+esc(r.id)+'">'+icon('edit')+'</button><button type="button" aria-label="删除'+esc(r.text)+'" data-pref-delete="'+esc(r.id)+'">'+icon('trash')+'</button>';
        return '<li><div><strong>'+esc(r.text)+'</strong><small>'+esc(sub)+'</small></div><div class="preference-actions">'+actions+'</div></li>';
      }).join('')+'</ul>'+(!rows.length?'<p class="preference-empty">还没有保存的'+label+'。</p>':'')+
      '<form class="preference-form"><fieldset class="preference-categories"><legend>从一个类别开始，也可以直接填写</legend><div class="preference-category-tabs">'+preferenceCategories.map(c=>'<button type="button" data-pref-category="'+c.id+'" aria-pressed="'+(category===c.id)+'">'+c.label+'</button>').join('')+'</div>'+
      (category?'<div class="preference-quick-options">'+preferenceCategories.find(c=>c.id===category).options.map(([label],i)=>'<button type="button" data-pref-option="'+i+'">'+esc(label)+'</button>').join('')+'</div>':'')+'</fieldset><label class="field">'+(editing?'修改这条偏好':'添加一条')+'<textarea name="preference" rows="2" maxlength="240" required placeholder="'+(scope==='global'?'例如，旅行时喜欢坐公共交通':'例如，这次带爸妈，每天下午留时间休息')+'">'+esc(draftText)+'</textarea></label>'+
      (editing&&trip?'<label class="preference-destination">适用范围 <select name="destination">'+regions.map(s=>'<option value="'+s+'" '+(s===scope?'selected':'')+'>'+preferenceLabels[s]+'</option>').join('')+'</select></label>':'')+
      '<div class="preference-submit">'+(editing?'<button type="button" class="text-btn" data-pref-cancel>取消修改</button>':'')+'<button type="submit" class="primary">'+(editing?'保存修改':'添加')+'</button></div></form><p role="status" class="preference-feedback">'+esc(feedback)+'</p>';
  }
  async function load(message=''){
    const token=++reading;
    try{
      const result=await preferenceSettings(trip,scope);
      if(token!==reading||!panel.isConnected)return;
      rows=result;render(message);
    }catch(err){if(token===reading)panel.textContent=err.message;}
  }
  async function change(edit,dest){
    if(saving)return;
    saving=true;
    try{
      await preferenceSettings(trip,scope,edit);
      await onChange?.();
      scope=dest||scope;editing=null;removing=null;draftText='';category=null;quickValue=undefined;entryKey=undefined;
      await load(edit.action==='forget'?'已删除。':'已保存到'+preferenceLabels[scope]+'。');
      panel.querySelector('textarea')?.focus({preventScroll:true});
    }catch(err){const status=panel.querySelector('[role=status]');if(status)status.textContent=err.message;}
    finally{saving=false;}
  }
  panel.addEventListener('click',async ev=>{
    const btn=ev.target.closest('button');if(!btn||saving)return;
    const {prefScope,prefEdit,prefDelete,prefRemove,prefCategory,prefOption}=btn.dataset;
    if(prefCategory){category=prefCategory;render();return;}
    if(prefOption!==undefined&&category){const c=preferenceCategories.find(c=>c.id===category),choice=c?.options[Number(prefOption)];if(choice){draftText=c.label+'：'+choice[0];quickValue=choice[1];entryKey=c.key;render();panel.querySelector('textarea').focus();}return;}
    if(prefScope){scope=prefScope;editing=null;removing=null;draftText='';category=null;quickValue=undefined;entryKey=undefined;await load();return;}
    if(prefRemove){const item=rows.find(r=>r.id===prefRemove);if(item)await change({action:'forget',id:item.id,revision:item.revision});return;}
    if(prefEdit||prefDelete||btn.hasAttribute('data-pref-cancel')){
      editing=prefEdit?rows.find(r=>r.id===prefEdit):null;removing=prefDelete||null;draftText=editing?.text||'';category=null;quickValue=undefined;entryKey=undefined;render();
      if(editing)panel.querySelector('textarea').focus();
      else if(removing)panel.querySelector('[data-pref-remove]').focus();else panel.querySelector('textarea').focus();
    }
  });
  panel.addEventListener('input',ev=>{if(ev.target.name==='preference'){draftText=ev.target.value;quickValue=undefined;entryKey=preferenceCategories.find(c=>c.id===category)?.key;}});
  panel.addEventListener('submit',ev=>{
    ev.preventDefault();
    const fields=new FormData(ev.target),destination=fields.get('destination')||scope;
    void change({action:'save',id:editing?.id,revision:editing?.revision,text:String(fields.get('preference')).trim(),key:entryKey,value:quickValue,destination},destination);
  });
  await load();
}
