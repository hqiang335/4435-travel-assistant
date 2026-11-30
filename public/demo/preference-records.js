import {newId} from './id.js';

export const preferenceLabels={trip:'本次行程要求',global:'长期旅游偏好'};
const singular=new Set(['day_start','pace','transport','dining_budget','hotel_budget']);
export const preferenceKeys=['preference','pace','day_start','transport','dining_budget','hotel_budget','taste','exclude_food','first_stop','morning_anchor','accessibility','interest','lodging'];
export const preferenceScope=item=>item.scope?.type==='global'||item.scope?.type==='city'?'global':'trip';

export function preferenceText(item){
  // Some legacy records copied an entire mixed message into every preference.
  if(!item.origin&&item.scope?.type==='global'){
    const labels={dining_budget:'用餐预算',taste:'口味',exclude_food:'不吃',pace:'旅行节奏',transport:'交通'};
    const wording={relaxed:'轻松游览',transit:'优先公共交通'};
    if(labels[item.key])return labels[item.key]+' · '+(wording[item.value]||[].concat(item.value).join('、'))+(item.key==='dining_budget'?' 元':'');
  }
  return item.text;
}

export function effectivePreferences(items){
  const active=items.filter(i=>i.active!==false);
  const overridden=new Set(active.filter(i=>i.scope?.type==='trip'&&singular.has(i.key)).map(i=>i.key));
  return active.filter(i=>!overridden.has(i.key)||preferenceScope(i)!=='global');
}

export function retirePreference(memory,item,status,messageCount){
  if(!item?.active)return;
  item.active=false;item.status=status;item.updated_at=Math.max(Date.now(),(item.updated_at||0)+1);
  memory.tombstones.push({id:item.id,source_id:item.source_id,revision:++memory.revision,message_index:messageCount});
}

export function writePreference(memory,{scope,key='preference',value,text,source,origin,original,messageCount,amount_scope},replaces=null){
  const clean=text?.trim();
  if(!clean||clean.length>240)throw Error('请填写 1 至 240 字的要求');
  if(!scope||!['global','trip','day','place','city','party'].includes(scope.type))throw Error('请选择保存范围');
  const sameScope=item=>Object.entries(scope).every(([k,v])=>item.scope[k]===v)&&item.scope.type===scope.type;
  const duplicate=memory.items.find(i=>i.active&&sameScope(i)&&i.text===clean);
  if(duplicate&&(!replaces||duplicate.id===replaces.id))return duplicate;
  if(replaces)retirePreference(memory,replaces,'superseded',messageCount);
  if(duplicate)return duplicate;
  const prior=memory.items.filter(i=>i.active&&sameScope(i)&&singular.has(key)&&i.key===key);
  for(const old of prior)retirePreference(memory,old,'superseded',messageCount);
  const now=Date.now(),id=newId();
  const item={id,memory_id:id,key,value:value??clean,text:clean,original:original||clean,scope,
    source_id:source,source_message_ids:origin==='chat'?[source]:[],origin,explicitness:'explicit',
    status:'active',active:true,created_at:now,updated_at:now,revision:++memory.revision,
    supersedes:[...new Set([...(replaces?[replaces.id]:[]),...prior.map(i=>i.id)])]};
  if(key==='dining_budget'||key==='hotel_budget')Object.assign(item,{currency:'CNY',amount_scope:amount_scope||(key==='hotel_budget'?'per_room_night':'per_person'),includes:key==='hotel_budget'?'lodging':'dining'});
  memory.items.push(item);
  return item;
}

// Only a user-authored turn can be a source. The caller supplies the active trip,
// never a trip ID or arbitrary database operation returned by a model.
export function applyPreferenceTurn(thread,message,decision){
  if(message.preference_receipt)return message.preference_receipt;
  const receipts=[],retired=thread.memory.tombstones.length;
  for(const op of decision.operations){
    const old=op.target?thread.memory.items.find(i=>i.id===op.target&&i.active):null;
    if(old&&op.action==='save'&&preferenceScope(old)!==op.scope)throw Error('偏好范围已改变，请重新确认');
    if(op.target&&!old)throw Error('这条偏好已有变化，请重新确认');
    if(op.action==='forget'){
      if(!old)throw Error('找不到要忘记的偏好');
      retirePreference(thread.memory,old,'forgotten',thread.messages.length);
      receipts.push({action:'forget',scope:preferenceScope(old),text:preferenceText(old)});
      continue;
    }
    let scope=op.scope==='global'?{type:'global'}:{type:'trip',trip_id:thread.tripId};
    if(op.scope==='trip'&&op.day)scope={...scope,type:'day',day:op.day};
    if(old&&op.scope===preferenceScope(old)&&!op.day)scope=old.scope;
    const item=writePreference(thread.memory,{scope,key:op.key,text:op.text,value:op.value,
      source:message.id,origin:'chat',original:op.quote,messageCount:thread.messages.length,amount_scope:op.amount_scope},old);
    receipts.push({action:'save',scope:preferenceScope(item),text:preferenceText(item)});
  }
  if(thread.memory.tombstones.length>retired)thread.memory.context_reset_index=Math.max(0,thread.messages.findIndex(m=>m.id===message.id));
  return message.preference_receipt={mode:decision.mode,entries:receipts,lookup:decision.lookup};
}

export function preferenceAnswer(receipt,items){
  const lines=receipt.entries.map(r=>(r.action==='forget'?'已忘记':'已记入')+'「'+preferenceLabels[r.scope]+'」 · '+r.text);
  if(receipt.mode==='list'){
    for(const scope of receipt.lookup==='trip'||receipt.lookup==='global'?[receipt.lookup]:['trip','global']){
      const matches=items.filter(i=>i.active&&preferenceScope(i)===scope);
      lines.push('**'+preferenceLabels[scope]+'**\n'+(matches.map(i=>'- '+preferenceText(i)).join('\n')||'还没有保存条目。'));
    }
  }
  return lines.join('\n\n')||'没有改动已保存的偏好。';
}
