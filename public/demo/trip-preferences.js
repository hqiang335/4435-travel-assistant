import {newId} from './id.js';
export const preferenceChoices={
 interests:['历史文化','建筑','自然风光','博物馆','特色街区','美食','咖啡茶馆'],
 tastes:['喜欢辣','清淡','偏甜','本地风味'],
 avoids:['辣','海鲜','牛肉','羊肉','花生','酒精'],
 spending:['未设置','节省','适中','宽松'],pace:['未设置','轻松','适中','紧凑']
};
export function normalizePreferences(raw={}) {
 const p={};for(const key of ['interests','tastes','avoids'])p[key]=[...new Set(Array.isArray(raw[key])?raw[key].filter(x=>preferenceChoices[key].includes(x)):[])];
 for(const key of ['spending','pace'])p[key]=preferenceChoices[key].includes(raw[key])?raw[key]:'未设置';
 const amount=raw.dining_budget===''||raw.dining_budget==null?null:Number(raw.dining_budget);
 if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>10000))throw Error('餐饮人均上限请填写0–10000元，或留空。');
 p.dining_budget=amount;p.notes=String(raw.notes||'').trim().slice(0,500);return p;
}
export function hasPreferences(p){return p&&(['interests','tastes','avoids'].some(k=>p[k]?.length)||p.spending!=='未设置'||p.pace!=='未设置'||p.dining_budget!=null||!!p.notes);}
export function readPreferences(memory,tripId){const item=(memory?.items||[]).findLast(m=>m.active&&m.key==='manual_preferences'&&m.scope?.trip_id===tripId);return normalizePreferences(item?.value);}
export function writePreferences(thread,raw){
 const p=normalizePreferences(raw),now=Math.max(Date.now(),...(thread.memory.items||[]).map(x=>(x.updated_at||0)+1));
 for(const item of thread.memory.items)if(item.active&&item.key==='manual_preferences'&&item.scope?.trip_id===thread.tripId){item.active=false;item.status='superseded';item.updated_at=now;}
 if(hasPreferences(p)){const id=newId();thread.memory.items.push({id,key:'manual_preferences',value:p,text:'手动设置的旅行偏好',source_id:'manual-'+id,scope:{type:'trip',trip_id:thread.tripId},explicitness:'manual',active:true,status:'active',created_at:now,updated_at:now+1});}
 thread.memory.revision++;return p;
}
