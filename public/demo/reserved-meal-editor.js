import {esc} from './ui-controls.js';
import {mealNames} from './meal-breaks.js';
import {updateReservedMeal} from './reserved-meals.js';

export function openReservedMealEditor({id,meal,getTrip,readonly,modal,commit,close,toast,time}){
  if(readonly)return;
  const trip=getTrip(),host=trip.activities.find(a=>a.id===id),slot=host?.meal_breaks?.find(b=>b.meal===meal);
  if(!slot||!Object.hasOwn(mealNames,meal)){toast('这个用餐空档已改变，请重新打开。');return;}
  const rows=trip.activities.filter(a=>a.day===host.day&&a.visit_kind!=='meal'&&a.visit_kind!=='stay');
  modal('调整'+mealNames[meal]+'空档',`<form id="reserved-meal-form"><label class="field">放在哪一站之后<select name="after">${rows.map(a=>`<option value="${esc(a.id)}" ${a.id===id?'selected':''}>${esc(trip.place_refs[a.place].name)}</option>`).join('')}</select></label><div class="edit-row"><label class="field">最早开始时间<input type="time" name="earliest" value="${time(slot.earliest)}" required></label><label class="field">用餐时长（分钟）<input type="number" name="minutes" min="15" max="1439" value="${slot.minutes}" required></label></div><p class="muted">选定餐馆后，会按实际位置重算接驳。</p><button type="button" class="danger" data-remove-reserved-meal>移除这个空档</button><p role="status" class="reserved-meal-feedback"></p></form>`,
    '<button type="button" class="secondary" data-action="close">取消</button><button type="submit" class="primary" form="reserved-meal-form">保存修改</button>');
  const form=document.querySelector('#reserved-meal-form');let saving=false;
  async function save(remove=false){
    if(saving)return;saving=true;
    try{
      if(getTrip().id!==trip.id||getTrip().version!==trip.version)throw Error('行程已更新，请重新打开用餐空档。');
      const values=new FormData(form),clock=String(values.get('earliest')).split(':').map(Number);
      const next=updateReservedMeal(trip,id,meal,{remove,afterId:String(values.get('after')),minutes:Number(values.get('minutes')),earliest:clock[0]*60+clock[1]});
      if(await commit(next)){close();toast(remove?'已移除用餐空档。':'用餐空档已更新。');}
    }catch(error){if(form.isConnected)form.querySelector('[role=status]').textContent=error.message;}
    finally{saving=false;}
  }
  form.addEventListener('submit',event=>{event.preventDefault();event.stopPropagation();void save();});
  form.querySelector('[data-remove-reserved-meal]').addEventListener('click',event=>{event.stopPropagation();void save(true);});
}
