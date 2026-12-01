import {writePreference,retirePreference} from './preference-records.js';

// Catalogue and grouping from jchen PR #50, d53ee22:trip-preferences.js.
export const preferenceChoices={
  interests:['历史文化','建筑','自然风光','博物馆','美术展览','特色街区','主题乐园'],
  tastes:['喜欢辣','清淡','偏甜','本地风味','偏酸','咸鲜'],avoids:['辣','海鲜','牛肉','羊肉','花生','酒精'],
  spending:['未设置','节省','适中','宽松','其他'],pace:['未设置','轻松','适中','紧凑','其他']
};
const groups=['interests','tastes','avoids'],selects=['spending','pace'];
const fields=[...groups,...selects,'dining_budget','notes'];
const keys={interests:'interest',tastes:'taste',avoids:'exclude_food',spending:'preference',pace:'pace',dining_budget:'dining_budget',notes:'preference'};
const labels={interests:'兴趣',tastes:'口味',avoids:'忌口',spending:'消费偏好',pace:'游览节奏',dining_budget:'每人每餐上限',notes:'其他偏好'};
const paceValues={轻松:'relaxed',适中:'moderate',紧凑:'packed'};
export const preferenceSnapshot=rows=>rows.map(r=>[r.id,r.revision]).sort((a,b)=>a[0].localeCompare(b[0]));
export function normalizePreferenceForm(raw={}){
  const out={};
  const text=key=>{const value=String(raw[key]??'').trim();if(value.length>500)throw Error('自定义偏好最多 500 字');return value;};
  for(const field of groups){
    const value=raw[field]??[];
    if(!Array.isArray(value)||value.some(v=>!preferenceChoices[field].includes(v)))throw Error('请选择有效的偏好选项');
    out[field]=preferenceChoices[field].filter(v=>value.includes(v));out['custom_'+field]=text('custom_'+field);
  }
  for(const field of selects){
    const value=raw[field]||'未设置';if(!preferenceChoices[field].includes(value))throw Error('请选择有效的偏好选项');
    out[field]=value;out['custom_'+field]=value==='其他'?text('custom_'+field):'';
  }
  const budget=raw.dining_budget;
  out.dining_budget=budget==null||budget===''?null:Number(budget);
  if(out.dining_budget!==null&&(!Number.isInteger(out.dining_budget)||out.dining_budget<1||out.dining_budget>10000))throw Error('每餐人均上限请填写 1 至 10000 元的整数，或留空');
  out.notes=text('notes');return out;
}
function fieldFor(row){
  if(row.needs_scope||!['trip','global'].includes(row.scope?.type))return null;
  if(fields.includes(row.form_field))return row.form_field;
  if(row.key==='dining_budget'&&row.amount_scope&&row.amount_scope!=='per_person')return null;
  return {interest:'interests',taste:'tastes',exclude_food:'avoids',pace:'pace',dining_budget:'dining_budget'}[row.key]||
    (row.key==='preference'&&/^消费(?:习惯|偏好)?[：:]/u.test(row.text)?'spending':null);
}
function valueFor(form,field){
  if(groups.includes(field))return [...form[field],...(form['custom_'+field]?[form['custom_'+field]]:[])];
  if(selects.includes(field))return form[field]==='未设置'?null:form[field]==='其他'?form['custom_'+field]||null:form[field];
  return form[field]||null;
}
export function projectPreferenceForm(rows){
  const values=normalizePreferenceForm(),managed={},extra=[];
  const aliases={人文历史:'历史文化',自然风景:'自然风光',当地特色:'本地风味',经济实惠:'节省',消费适中:'适中',预算宽松:'宽松',relaxed:'轻松',moderate:'适中',packed:'紧凑'};
  for(const row of rows){
    const field=fieldFor(row);if(!field){extra.push(row);continue;}
    const draft=structuredClone(values);
    if(groups.includes(field)){
      const raw=Array.isArray(row.value)?row.value:[row.value];
      if(raw.some(v=>typeof v!=='string')){extra.push(row);continue;}
      for(let v of raw){v=aliases[v]||v;if(field==='avoids')v=v.replace(/^不吃/u,'');
        if(preferenceChoices[field].includes(v))draft[field].push(v);
        else draft['custom_'+field]=[draft['custom_'+field],v].filter(Boolean).join('；');}
    }else if(selects.includes(field)){
      const v=aliases[row.value]||String(row.value);draft[field]=preferenceChoices[field].includes(v)?v:'其他';draft['custom_'+field]=draft[field]==='其他'?v:'';
    }else draft[field]=row.value;
    try{Object.assign(values,normalizePreferenceForm(draft));(managed[field]??=[]).push(row);}catch{extra.push(row);}
  }
  return {values,managed,extra};
}
export function applyPreferenceForm(memory,{rows,raw,scope,base}){
  const values=normalizePreferenceForm(raw),prior=projectPreferenceForm(rows);
  if(JSON.stringify(base)!==JSON.stringify(preferenceSnapshot(rows)))throw Error('这些偏好已在另一处修改，请重新打开后再保存。');
  let changed=false;
  for(const field of fields){
    const value=valueFor(values,field),old=valueFor(prior.values,field);
    if(JSON.stringify(value)===JSON.stringify(old))continue;
    changed=true;
    for(const row of prior.managed[field]||[])retirePreference(memory,memory.items.find(r=>r.id===row.id),value==null||Array.isArray(value)&&!value.length?'forgotten':'superseded');
    if(value==null||Array.isArray(value)&&!value.length)continue;
    const original=labels[field]+'：'+(Array.isArray(value)?value.join('、'):value)+(field==='dining_budget'?' 元':'');
    const row=writePreference(memory,{scope,key:keys[field],value:field==='pace'?paceValues[value]||value:value,
      text:original.length>240?original.slice(0,239)+'…':original,original,source:'manual-form-'+crypto.randomUUID(),origin:'manual',
      ...(field==='dining_budget'?{amount_scope:'per_person'}:{})});
    row.form_field=field;
  }
  return changed;
}
