import {placeShelf} from '../public/demo/day-shortlists.js';
import {pendingMeal} from '../public/demo/pending-meals.js';
import {clone,isTrip,placeReference} from '../public/demo/trip.js';
import {commitmentErrors} from '../public/demo/overnight.js';
import {hasActivityPayment,findParentActivity,hierarchyErrors} from '../public/demo/trip-groups.js';
import {mealNames,breakNames} from '../public/demo/meal-breaks.js';
import {transportLabel} from '../public/demo/leg-transport.js';
import {visitCount} from './edit-goals.mjs';
import {formatDayTime as time} from './day-transport.mjs';

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fixed=(a,trip)=>a.locked||a.done||a.planned_start!=null||hasActivityPayment(a,trip);
const editKey=c=>c.activity_id||c.key;

function mealClauses(text){
  return text.split(/[，,、；;。！!\n]|(?:以及|和|并且)(?=\s*(?:午饭|午餐|晚饭|晚餐))/u).map(s=>s.trim()).filter(Boolean);
}

function namedMealChoices(question,places){
  const choices=new Map(),text=question.normalize('NFKC');
  if(/[?？]|只(?:查|比较|看看)|先(?:不改|别动)|暂不(?:改|安排)/u.test(text))return choices;
  const clauses=mealClauses(text);
  for(const [i,clause] of clauses.entries()){
    const preceding=clauses[i-1]?.match(/(?:新增|加上|加入|安排|预订)(午饭|午餐|晚饭|晚餐)$/u);
    const assignment=preceding&&/^(?:吃|选|去|定在)/u.test(clause)?preceding[1]+clause:clause;
    const selection=assignment.match(/^(午饭|午餐|晚饭|晚餐)\s*(?:就)?(?:选|去|吃|在|定在|安排在|放在)?\s*[「“"]?(.+?)[」”"]?$/u);
    if(!selection)continue;
    const meal=selection[1].startsWith('午')?'lunch':'dinner',name=selection[2].trim();
    const matches=places.filter(p=>[p.name,p.mention].filter(Boolean).some(v=>{
      const normalized=v.normalize('NFKC');
      if(normalized===name)return true;
      // Only a unique, already verified candidate may ground a short brand.
      // Parallel clauses are resolved separately; a brand shared by branches stays ambiguous.
      const compact=s=>s.replace(/[·•\s]/gu,'');
      if(compact(name).length>=2&&compact(normalized).startsWith(compact(name)))return true;
      // Map spellings can correct a single character in the brand of the same named branch.
      const branch=name.match(/\(.+\)$/u)?.[0];
      return branch&&normalized.endsWith(branch)&&normalized.length===name.length&&
        [...normalized].filter((c,i)=>c!==name[i]).length===1;
    }));
    if(matches.length===1)choices.set(meal,matches[0].provider_id);
  }
  return choices;
}

export function pendingMealSelections(question,trip,day,places){
  const clauses=mealClauses(question.normalize('NFKC'));
  if(!clauses.length||clauses.some(clause=>!/^(?:午饭|午餐|晚饭|晚餐)\s*(?:就)?(?:选|去|吃|定在|安排在)\s*\S/u.test(clause)))return null;
  const choices=namedMealChoices(question,places);
  if(choices.size!==clauses.length)return null;
  const changes=[];
  for(const [meal,id] of choices){
    const slots=trip.activities.filter(a=>a.day===day&&a.pending_place&&a.meal_period===meal);
    if(slots.length!==1||fixed(slots[0],trip))return null;
    changes.push({action:'add',key:meal+'-selection',meal,new_place_id:id});
  }
  return changes;
}

export async function confirmMealChanges(trip,draft,patch,input,run,cache,named=[]){
  const pending=trip.activities.filter(a=>a.day===draft.day&&a.pending_place);
  const unassigned=patch.changes.filter(c=>c.action==='add'&&!c.meal&&c.new_place_id&&(()=>{const p=named.find(p=>p.provider_id===c.new_place_id);return placeShelf(p)==='meal'&&!['cafe','tea'].includes(p?.kind)&&!/^050[569]/.test(p?.typecode||'');})());
  if(!draft.changes.some(c=>c.meal)&&!(pending.length&&unassigned.length)&&!/(?:餐|午饭|晚饭|吃饭|两顿|lunch|dinner|supper|meal)/iu.test(input.question))return;
  const key='meals-'+draft.day;
  if(!cache.has(key)){
    const current=trip.activities.filter(a=>a.day===draft.day).map(a=>({id:a.id,name:trip.place_refs[a.place].name,
      pending_place:a.pending_place,duration:a.duration,duration_source:a.duration_source,meal:a.meal_period,breaks:a.meal_breaks?.map(b=>b.meal)}));
    const intent=await run.model('meal_edit_scope',{question:input.question,history:input.memory.history.filter(h=>h.content!==input.question).slice(-4),current,
      changes:patch.changes.map(c=>({...c,place:named.find(p=>p.provider_id===c.new_place_id)?.name,place_kind:placeShelf(named.find(p=>p.provider_id===c.new_place_id))})),
      pending_meals:draft.changes.filter(c=>c.meal).map(c=>({meal:c.meal,action:c.action,place_id:c.new_place_id,after:c.after_activity_id})),
      known_candidates:named.map(p=>({id:p.provider_id,name:p.name}))});
    if(!Array.isArray(intent?.reserve)||!Array.isArray(intent?.select))throw Error('还未能核对本轮的用餐要求，请保留现有安排并重新核算。');
    cache.set(key,intent);
  }
  const {reserve,select,limits=[],estimate_stays:estimate}=cache.get(key);
  const assigned=namedMealChoices(input.question,named);
  // Let the semantic review bind a named restaurant to the meal under discussion.
  // A lone unresolved meal is the default destination of a restaurant choice.
  // A semantic review must cite the latest explicit extra-meal request to leave it separate.
  const extra=cache.get(key).additional_meal_quote;
  const explicitExtra=typeof extra==='string'&&extra.trim().length>=2&&input.question.includes(extra.trim());
  const meal=select.length===1?select[0]:!select.length&&!explicitExtra&&pending.length===1?pending[0].meal_period:null;
  let rebound=false;
  for(const patchChange of unassigned){
    const match=[...assigned].filter(([,id])=>id===patchChange.new_place_id);
    const period=match.length===1?match[0][0]:unassigned.length===1?meal:null;
    if(!period)continue;
    const change=draft.changes.find(c=>c.key===patchChange.key&&c.new_place_id===patchChange.new_place_id);
    if(change){patchChange.meal=change.meal=period;if(!select.includes(period))select.push(period);rebound=true;}
  }
  if(rebound)Object.assign(draft,mergeLocalDraft(draft,{day:draft.day,changes:[]},trip));
  const words=[input.question,...input.memory.history.filter(h=>h.role==='user').map(h=>h.content)];
  const literal=input.question.normalize('NFKC').match(/每(?:一)?[餐顿](?:饭)?(?:的)?(?:人均|每人)(?:的)?(?:预算)?(上限|不超过|最多|不高于|限)?\s*[¥￥]?\s*(\d+(?:\.\d+)?)\s*(?:元|块)(以[内下]|封顶)?/u);
  const explicitCap=literal&&(literal[1]||literal[3])?Number(literal[2]):undefined;
  for(const edit of draft.changes.filter(c=>c.meal&&['add','replace','reserve'].includes(c.action))){
    const cap=Array.isArray(limits)&&limits.find(l=>l.meal===edit.meal&&Number.isFinite(l.amount)&&l.amount>0&&
      typeof l.quote==='string'&&words.some(text=>text.includes(l.quote))&&
      (l.quote.normalize('NFKC').match(/\d+(?:\.\d+)?/g)||[]).map(Number).includes(l.amount));
    const amount=cap?.amount??explicitCap;
    if(amount>0)edit.budget_per_person=amount;
    else if(patch.changes.some(c=>c.meal===edit.meal&&c.budget_per_person!=null)){
      const requested=edit.budget_per_person;
      const saved=trip.meal_budget_per_person===requested||input.memory.items?.some(m=>m.active!==false&&m.key==='dining_budget'&&m.amount_scope!=='group'&&Number(m.value)===requested);
      if(!saved){
        delete edit.budget_per_person;
        for(const change of patch.changes.filter(c=>c.meal===edit.meal))delete change.budget_per_person;
      }
    }
  }
  for(const change of patch.changes){
    if(!change.meal||!change.new_place_id||!['add','replace'].includes(change.action)||select.includes(change.meal)||assigned.get(change.meal)===change.new_place_id)continue;
    const edit=draft.changes.find(c=>c.meal===change.meal&&c.action==='add'&&c.new_place_id===change.new_place_id);
    if(edit&&change.action==='add'&&reserve.includes(change.meal)&&!assigned.has(change.meal)){
      // The traveler authorized a time slot. A restaurant suggested by the model
      // may still be shown as a candidate without turning it into a saved visit.
      for(const item of new Set([change,edit])){item.action='reserve';delete item.new_place_id;delete item.travel_mode;}
      continue;
    }
    throw Error('旅客本轮没有选择'+mealNames[change.meal]+'门店。请移除这项新增或替换，保留已有空档与其他已指定的改动。');
  }
  for(const meal of new Set([...select,...assigned.keys()])){
    if(!Object.hasOwn(mealNames,meal))continue;
    const id=assigned.get(meal);
    const chosen=draft.changes.some(c=>c.meal===meal&&['add','replace'].includes(c.action)&&c.new_place_id&&(!id||c.new_place_id===id));
    const already=trip.activities.some(a=>a.day===draft.day&&!a.pending_place&&a.meal_period===meal&&(!id||trip.place_refs[a.place].providerId===id));
    if(!chosen&&!already)throw Error('旅客已选定'+mealNames[meal]+'门店，请用 add、meal 和同城门店的 new_place_id 填入这顿饭，和排序一起预览。');
  }
  for(const meal of reserve.filter(m=>Object.hasOwn(mealNames,m)&&!assigned.has(m))){
    const latest=draft.changes.findLast(c=>c.meal===meal);
    const already=trip.activities.some(a=>a.day===draft.day&&(a.pending_place&&a.meal_period===meal||a.meal_breaks?.some(b=>b.meal===meal)));
    if(latest?latest.action!=='reserve':!already)throw Error('旅客要求给'+mealNames[meal]+'留空档。请用 reserve、meal、after_activity_id 和分钟数将它加入同一份预览，餐馆先作为备选。');
  }
  // Generic "other stops unchanged" preservation must not also protect the
  // unresolved venue that the traveler has just selected for this very meal.
  const filled=new Set(pending.filter(a=>draft.changes.some(c=>c.meal===a.meal_period&&c.new_place_id&&['add','replace'].includes(c.action))).map(a=>a.id));
  if(filled.size){draft.keep_activity_ids=draft.keep_activity_ids.filter(id=>!filled.has(id));if(patch.keep_activity_ids)patch.keep_activity_ids=patch.keep_activity_ids.filter(id=>!filled.has(id));}
  if(estimate?.quote&&input.question.includes(estimate.quote)&&Array.isArray(estimate.activity_ids)){
    const pending=trip.activities.filter(a=>a.day===draft.day&&a.duration_source==='default'&&!fixed(a,trip)&&
      estimate.activity_ids.includes(a.id)&&!draft.changes.some(c=>c.activity_id===a.id&&(c.minutes!=null||c.action==='remove')));
    if(pending.length)throw Error('这些景点的停留仍是未评估的默认值：'+pending.map(a=>a.id).join('、')+'。旅客委托安排各站用时，请用 update、minutes 和 estimated:true 表达逐站建议，并连同餐段一起预览。');
  }
}

export async function confirmVisitRemovals(trip,draft,input,run,cache=new Map()){
  const changes=draft.changes.filter(c=>c.action==='remove'||c.action==='replace'&&c.new_place_id).map(c=>{
    const row=trip.activities.find(a=>a.id===c.activity_id);
    return row&&!(c.action==='replace'&&row.pending_place)&&{id:row.id,action:c.action,name:trip.place_refs[row.place].name};
  }).filter(Boolean);
  if(!changes.length)return;
  const key=JSON.stringify(changes);
  if(!cache.has(key)){
    const history=input.memory.history.slice(-10),result=await run.model('confirm_visit_removals',{
      question:input.question,history,day:draft.day,visits:trip.activities.filter(a=>a.day===draft.day).map(a=>({id:a.id,name:trip.place_refs[a.place].name})),changes});
    const words=[input.question,...history.filter(m=>m.role==='user').map(m=>m.content)];
    const confirmed=Array.isArray(result?.authorized)?result.authorized:[];
    cache.set(key,changes.filter(c=>!confirmed.some(a=>a.id===c.id&&a.action===c.action&&typeof a.quote==='string'&&a.quote.trim()&&words.some(q=>q.includes(a.quote)))));
  }
  const denied=cache.get(key);
  if(denied.length)throw Error('请保留原活动「'+denied.map(c=>c.name).join('、')+'」。旅客没有明确授权让它从行程消失。增加餐馆请使用 add、meal 和相邻站 ID，同时保留原景点顺序。');
}

function normalizeEditReferences(previous,patch,trip){
  const rows=trip.activities.filter(a=>a.day===patch.day),aliases=new Map();
  const add=(value,id)=>{if(value){const key=value.normalize('NFKC').trim();if(!aliases.has(key))aliases.set(key,new Set());aliases.get(key).add(id);}};
  for(const row of rows){
    const ref=trip.place_refs[row.place];
    for(const value of [row.id,row.place,ref?.providerId,ref?.name])add(value,row.id);
  }
  const changes=[...(patch.reset?[]:previous?.changes||[]),...patch.changes];
  for(const change of changes.filter(c=>c.action==='replace'&&c.activity_id)){
    const target=rows.some(r=>r.id===change.activity_id)?change.activity_id:[...(aliases.get(change.activity_id.normalize('NFKC').trim())||[])];
    const id=typeof target==='string'?target:target.length===1?target[0]:null;
    if(id)for(const value of [change.key,change.key&&'local-'+change.key,change.new_place_id])add(value,id);
  }
  const keys=new Set(changes.filter(c=>c.key&&['add','reserve'].includes(c.action)).flatMap(c=>[c.key,'local-'+c.key]));
  const resolve=(value,allowNew=false)=>{
    if(!value||rows.some(a=>a.id===value))return value;
    if(allowNew&&keys.has(value))return value;
    const matches=aliases.get(value.normalize('NFKC').trim());
    if(matches?.size>1)throw Error('「'+value+'」对应当天多个活动，请使用具体活动 ID 或说明是哪一次。');
    return matches?.size===1?[...matches][0]:value;
  };
  const next={...patch,changes:patch.changes.map(c=>({...c}))};
  for(const field of ['scope_activity_ids','keep_activity_ids','keep_position_ids','release_activity_ids','order'])
    if(patch[field])next[field]=patch[field].map(id=>resolve(id,field==='order'));
  for(const edit of next.changes){
    for(const field of ['activity_id','before_activity_id','after_activity_id','park_activity_id'])
      if(edit[field])edit[field]=resolve(edit[field],true);
    if(edit.action==='replace'){
      const slot=rows.find(r=>r.id===edit.activity_id&&r.pending_place);
      if(slot)edit.meal=slot.meal_period;
    }
  }
  return next;
}

export function mergeLocalDraft(previous,patch,trip){
  patch=normalizeEditReferences(previous,patch,trip);
  const reuse=previous&&!patch.reset;
  if(reuse&&(previous.trip_id!==trip.id||previous.base_version!==trip.version||previous.day!==patch.day))
    throw Error('已有草案属于其他日期或行程版本，请先确认要重新开始的调整');
  const draft=reuse?clone(previous):{trip_id:trip.id,base_version:trip.version,day:patch.day,scope_activity_ids:[],keep_activity_ids:[],changes:[]};
  if(patch.day_starts?.length){
    const starts=new Map((draft.day_starts||[]).map(s=>[s.day,s]));
    for(const s of patch.day_starts)starts.set(s.day,{day:s.day,start:s.start});
    draft.day_starts=[...starts.values()].sort((a,b)=>a.day-b.day);
  }
  if(patch.changes.some(c=>c.action!=='discard'&&c.activity_id&&patch.keep_activity_ids?.includes(c.activity_id)&&
    !(c.action==='replace'&&trip.activities.some(r=>r.id===c.activity_id&&r.pending_place))))
    throw Error('一站同时列入了 changes 和 keep_activity_ids。只保持顺序可省略 order，keep_activity_ids 仅填原话要求整站保留的其他活动，请修正参数。');
  const released=new Set(patch.release_activity_ids||[]);
  const oldPositions=draft.keep_position_ids??draft.keep_activity_ids;
  draft.keep_position_ids=[...new Set([...oldPositions.filter(id=>!released.has(id)),...(patch.keep_position_ids||[])])];
  draft.keep_activity_ids=[...new Set([...draft.keep_activity_ids.filter(id=>!released.has(id)),...(patch.keep_activity_ids||[])])];
  if(patch.order){
    if(patch.order.length)draft.order=patch.order;
    else delete draft.order;
  }
  const rows=trip.activities.filter(a=>a.day===draft.day);
  for(const change of patch.changes){
    const edit={...change};
    // A follow-up can refer to an unsaved new visit by its preview ID.
    const prior=draft.changes.find(c=>c.key&&('local-'+c.key===edit.activity_id||edit.meal&&c.meal===edit.meal));
    if(prior&&(!edit.activity_id||edit.activity_id==='local-'+prior.key)){edit.key=prior.key;delete edit.activity_id;}
    if(!edit.key&&edit.meal&&['add','reserve'].includes(edit.action)){
      edit.key=trip.activities.some(a=>a.id==='local-'+edit.meal)?'day-'+draft.day+'-'+edit.meal:edit.meal;
    }
    if(edit.action==='reserve'&&(!edit.meal||edit.activity_id||edit.new_place_id))throw Error('预留用餐需要指定午餐或晚餐及相邻站，无需门店。');
    const key=editKey(edit);
    if(!key||edit.action==='add'&&(!edit.key||edit.activity_id))throw Error('每一站需要正式活动 ID，新增站需要唯一的 key');
    const index=draft.changes.findIndex(c=>editKey(c)===key);
    if(edit.action==='discard'){
      if(index<0)throw Error('草案中没有这项修改');
      const [removed]=draft.changes.splice(index,1);
      if(removed.key&&draft.order)draft.order=draft.order.filter(id=>id!==removed.key&&id!=='local-'+removed.key);
    }else if(index<0)draft.changes.push(edit);
    else{
      const old=draft.changes[index];
      const merged=edit.action==='remove'?edit:{...old,...edit,action:edit.action==='update'&&['add','replace','reserve'].includes(old.action)?old.action:edit.action};
      if(edit.before_activity_id&&!edit.after_activity_id)delete merged.after_activity_id;
      if(edit.after_activity_id&&!edit.before_activity_id)delete merged.before_activity_id;
      draft.changes[index]=merged;
    }
    if(edit.action==='remove'&&draft.order)draft.order=draft.order.filter(id=>id!==edit.activity_id);
  }
  if(draft.changes.length>16)throw Error('一次局部调整最多 16 项');
  const newKeys=new Set(draft.changes.filter(c=>c.action==='add').flatMap(c=>[c.key,'local-'+c.key]));
  const ordered=(patch.order||[]).filter(id=>rows.some(a=>a.id===id));
  const anchors=[...draft.scope_activity_ids,...(patch.scope_activity_ids||[]),...ordered,...draft.changes.flatMap(c=>[c.activity_id,c.after_activity_id,c.before_activity_id]).filter(Boolean)];
  for(const c of draft.changes.filter(c=>c.park_activity_id)){
    anchors.push(c.park_activity_id,...rows.filter(a=>a.parent_activity_id===c.park_activity_id).map(a=>a.id));
  }
  for(const c of draft.changes.filter(c=>c.meal&&c.before_activity_id&&!c.after_activity_id)){
    const index=rows.findIndex(a=>a.id===c.before_activity_id);
    if(index>0)anchors.push(rows[index-1].id);
  }
  const mealHosts=rows.filter(row=>draft.changes.some(c=>c.meal&&(row.pending_place&&row.meal_period===c.meal||row.meal_breaks?.some(slot=>c.meal===slot.meal))));
  anchors.push(...mealHosts.map(row=>row.id));
  const indices=anchors.filter(id=>!newKeys.has(id)||rows.some(a=>a.id===id)).map(id=>rows.findIndex(a=>a.id===id));
  const departureOnly=draft.day_starts?.length&&!draft.changes.length&&!draft.order?.length;
  if(!trip.days.some(d=>d.day===draft.day)||rows.length&&!indices.length&&!departureOnly||indices.includes(-1))throw Error('请明确同一天行程中要修改的站点');
  draft.scope_activity_ids=rows.slice(Math.min(...indices),Math.max(...indices)+1).map(a=>a.id);
  draft.base_places=Object.fromEntries(rows.filter(a=>draft.scope_activity_ids.includes(a.id)).map(a=>[a.id,a.place]));
  if([...draft.keep_activity_ids,...draft.keep_position_ids].some(id=>!rows.some(a=>a.id===id)))throw Error('保留项不在当天行程中');
  return draft;
}

export function rebaseLocalDraft(draft,trip){
  if(!draft||draft.trip_id!==trip.id||!draft.base_places)throw Error('请按最新行程重新指定要调整的站点');
  for(const id of draft.scope_activity_ids){
    const row=trip.activities.find(a=>a.id===id&&a.day===draft.day);
    if(!row||row.place!==draft.base_places[id])throw Error('草案中的地点或日期已被手动更换，请重新指定要调整的站点');
  }
  return {...draft,base_version:trip.version};
}

function arrangeRows(rows, additions, reservations, order) {
  const oldById=new Map(rows.map(a=>[a.id,a]));
  const addedById=new Map(additions.map(item=>[item.row.id,item]));
  // A meal without a venue is a time slot on the preceding visit. Accept a timeline
  // that spells out that slot as well as one that lists only the physical stops.
  const slots=new Map(reservations.map(item=>['local-'+item.key,item]));
  const resolve=id=>additions.find(item=>item.edit.key&&(item.edit.key===id||'local-'+item.edit.key===id))?.row.id||(oldById.has(id)||addedById.has(id)||slots.has(id)?id:'local-'+id);
  const explicit=[];
  const seen=new Set();
  for(const value of order||[]){
    const id=resolve(value);
    if(seen.has(id))throw Error('排序重复引用了同一站或餐段，请各列一次。');
    seen.add(id);
    const slot=slots.get(id);
    if(!slot){explicit.push(id);continue;}
    const previous=explicit.at(-1);
    if(!previous||(slot.anchor&&resolve(slot.anchor)!==previous))throw Error(breakNames[slot.slot.meal]+'的排序与所选用餐位置冲突，请紧接该餐的前一站。');
    slot.anchor=previous;
  }
  if(order&&(rows.some(a=>!seen.has(a.id))||explicit.some(id=>!oldById.has(id)&&!addedById.has(id))))
    throw Error('排序请使用这些原站的活动 ID 各一次：'+rows.map(a=>a.id).join('、')+'。预留餐段可省略，新增地点用其 key。若只改停留和餐段，请传 order: [] 保持原顺序。');
  const ids=order?explicit:rows.map(a=>a.id);
  const pending=additions.filter(({row})=>!ids.includes(row.id));
  const lastAfter=new Map();
  while(pending.length){
    const i=pending.findIndex(({edit})=>[edit.after_activity_id,edit.before_activity_id].filter(Boolean).every(id=>ids.includes(resolve(id))));
    if(i<0)throw Error('新增位置引用了已移除的站或相互依赖，请指定相邻原站。');
    const [{row,edit}]=pending.splice(i,1);
    const after=edit.after_activity_id&&resolve(edit.after_activity_id),before=edit.before_activity_id&&resolve(edit.before_activity_id);
    if(!after&&!before&&ids.length)throw Error('新增站需要给出前后位置，或在 order 中列出它的 key。');
    const slot=before?ids.indexOf(before):after?ids.indexOf(lastAfter.get(after)||after)+1:ids.length;
    ids.splice(slot,0,row.id);
    if(after)lastAfter.set(after,row.id);
  }
  for(const {row,edit} of additions){
    const index=ids.indexOf(row.id);
    if(edit.after_activity_id&&(!ids.includes(resolve(edit.after_activity_id))||ids.indexOf(resolve(edit.after_activity_id))>=index)||
       edit.before_activity_id&&(!ids.includes(resolve(edit.before_activity_id))||ids.indexOf(resolve(edit.before_activity_id))<=index))
      throw Error('完整顺序与指定的新增位置冲突。');
  }
  return ids.map(id=>oldById.get(id)||addedById.get(id).row);
}

function mealSettings(edit,previous,mealLimit) {
  const clock=edit.not_before?.split(':').map(Number);
  const caps=edit.meal==='rest'?[]:[edit.budget_per_person??previous?.budget_per_person,mealLimit].filter(Number.isFinite);
  const budget=caps.length?Math.min(...caps):undefined;
  return {meal:edit.meal,...(edit.meal==='rest'&&edit.venue&&{venue:edit.venue,venue_id:edit.venue_id}),...(budget!=null&&{budget_per_person:budget}),minutes:edit.minutes??previous?.minutes??60,
    earliest:clock?clock[0]*60+clock[1]:previous?.earliest??(edit.meal==='rest'?780:edit.meal==='lunch'?690:1050)};
}

function departureDays(base,starts=[]){
  const days=base.days.slice();
  for(const {day,start} of starts){
    const original=base.days[day-1];
    if(!original||original.day!==day||!Number.isInteger(start)||start<0||start>=1440)throw Error('请选择行程中的日期和当天有效的出发时间。');
    if(original.end!=null&&start>=original.end)throw Error('第 '+day+' 天的出发时间须早于当天结束时间 '+time(original.end)+'。');
    days[day-1]={...original,start};
  }
  return days;
}

export function constructLocalTrip(base,draft,records={},mealLimit){
  if(draft.trip_id!==base.id||draft.base_version!==base.version)throw Error('草案对应的行程已变化，请重新核算');
  const next=clone(base),scope=new Set(draft.scope_activity_ids),keep=new Set(draft.keep_activity_ids);
  if(draft.day_starts?.length)next.days=departureDays(next,draft.day_starts);
  const places=Object.fromEntries(Object.values(records).filter(Boolean).map(p=>['amap-'+p.provider_id,p]));
  const additions=[],reservations=[],filledMeals=new Map(),inferredParents=new Map();
  const rows=next.activities.filter(a=>scope.has(a.id)&&a.day===draft.day);
  const insideAnchors=new Map(rows.filter(a=>a.within_parent).map(a=>[a.parent_activity_id,a.id]));
  for(const c of draft.changes){
    let row=rows.find(a=>a.id===c.activity_id);
    let host,slot;
    const unresolved=c.meal&&rows.find(a=>a.pending_place&&a.meal_period===c.meal);
    if(unresolved&&c.action==='add')row=unresolved;
    const filling=!!unresolved&&unresolved===row&&['add','replace'].includes(c.action);
    if(filling&&fixed(row,base))throw Error(breakNames[c.meal]+'是固定或已付安排，请先解锁时段再选店。');
    if(c.meal){
      if(c.meal==='rest'&&c.action!=='reserve')throw Error('园内休息须放在所选景点内');
      host=rows.find(a=>a.meal_breaks?.some(b=>b.meal===c.meal));
      const prior=host?.meal_breaks.find(b=>b.meal===c.meal)||(unresolved?{minutes:unresolved.duration,earliest:unresolved.earliest_start,budget_per_person:unresolved.meal_budget_per_person}:undefined);
      slot=mealSettings(c,prior,mealLimit);
      if(host){
        host.meal_breaks=host.meal_breaks.filter(b=>b.meal!==c.meal);
        if(!host.meal_breaks.length)delete host.meal_breaks;
      }
    }
    if(c.action==='reserve'&&unresolved){unresolved.duration=slot.minutes;unresolved.earliest_start=slot.earliest;if(slot.budget_per_person!=null)unresolved.meal_budget_per_person=slot.budget_per_person;if(c.before_activity_id||c.after_activity_id){rows.splice(rows.indexOf(unresolved),1);additions.push({row:unresolved,edit:c});}continue;}
    if(c.action==='reserve'){
      reservations.push({key:c.key,anchor:c.after_activity_id||(c.before_activity_id?null:host?.id),before:c.before_activity_id,slot});continue;
    }
    if(c.action!=='add'){
      if(!row)throw Error('只可修改当天指定的活动');
      if(!filling&&keep.has(row.id)||fixed(row,base))throw Error(base.place_refs[row.place].name+' 是保留、固定或已付安排');
      if(['remove','replace'].includes(c.action)&&(row.day_pinned||next.activities.some(a=>a.parent_activity_id===row.id)))
        throw Error(base.place_refs[row.place].name+' 已固定日期或包含园内活动，请先处理这项约束');
    }
    if(c.action==='remove'){rows.splice(rows.indexOf(row),1);continue;}
    if(c.action==='add'||c.action==='replace'){
      const record=records[c.new_place_id];
      if(!record?.location||record.city?.replace(/市$/,'')!==base.city.replace(/市$/,''))throw Error('需要核对本市的具体门店或景点');
      const ref=placeReference(record,base.city);next.place_refs[ref.id]??=ref;
      if(c.meal&&ref.planning_kind!=='meal')throw Error('选定地点的资料未证实是餐馆，请核对分店。');
      const limits=ref.planning_kind==='meal'?[slot?.budget_per_person,row?.meal_budget_per_person,mealLimit].filter(Number.isFinite):[];
      const limit=limits.length?Math.min(...limits):null;
      if(limit!=null){
        if(!Number.isFinite(record.average_spend))throw Error(record.name+' 的参考人均待核对，无法确认符合每餐 '+limit+' 元的上限。可保留空档或选择有价格资料的店。');
        if(record.average_spend>limit)throw Error(record.name+' 参考人均 '+record.average_spend+' 元，超过每餐 '+limit+' 元的上限。');
        if(slot)slot.budget_per_person=limit;
      }
      const parent=filling?null:findParentActivity(next,record,draft.day,places);
      if(c.park_activity_id&&(c.action!=='add'||c.meal||parent?.id!==c.park_activity_id||!scope.has(parent.id)))
        throw Error('尚未核实 '+record.name+' 属于指定园区，无法排入园内时段');
      if(c.action==='add'&&!unresolved){
        row={id:'local-'+c.key,day:draft.day,place:ref.id,duration:slot?.minutes??c.minutes??60,duration_source:c.minutes==null?'default':'manual'};
        if(next.activities.some(a=>a.id===row.id))throw Error('新增活动的 key 已使用，请选一个未用的 key。');
        const edit=c.park_activity_id?{...c,before_activity_id:undefined,after_activity_id:insideAnchors.get(parent.id)||parent.id}:
          host&&!c.before_activity_id&&!c.after_activity_id?{...c,after_activity_id:host.id}:c;
        if(c.park_activity_id){row.within_parent=true;insideAnchors.set(parent.id,row.id);}
        additions.push({row,edit});
      }else{
        row.place=ref.id;delete row.pending_place;
        if(filling)filledMeals.set(row.id,c);
        const oldParent=row.parent_activity_id;
        if(!filling&&parent?.id!==oldParent){delete row.parent_activity_id;delete row.within_parent;}
        if(row.visit_kind!==ref.planning_kind){delete row.visit_kind;delete row.earliest_start;delete row.meal_period;delete row.meal_budget_per_person;}
      }
      if(ref.planning_kind)row.visit_kind=ref.planning_kind;
      if(limit!=null)row.meal_budget_per_person=limit;
      if(parent&&parent.id!==row.id){
        if(c.park_activity_id)row.parent_activity_id=parent.id;
        else if(!row.parent_activity_id)inferredParents.set(row.id,parent.id);
      }
    }
    if(slot&&row.visit_kind==='meal'){
      row.earliest_start=slot.earliest;row.duration=slot.minutes;row.meal_period=slot.meal;
      if(slot.budget_per_person!=null)row.meal_budget_per_person=slot.budget_per_person;
    }
    if(c.minutes!=null){row.duration=c.minutes;row.duration_source=c.estimated?'suggested':'manual';}
    if(!c.meal&&c.not_before){const [h,m]=c.not_before.split(':').map(Number);row.earliest_start=h*60+m;}
    if(c.travel_mode){row.travel_mode=c.travel_mode;row.route_choice=0;delete row.route_from;}
  }
  const order=draft.order?.map(id=>[...filledMeals].find(([,edit])=>edit.key&&(id===edit.key||id==='local-'+edit.key))?.[0]||id);
  if(order?.length){for(const row of rows.slice()){
    const fill=filledMeals.get(row.id);
    if((!row.pending_place&&!fill)||order.includes(row.id)&&!(fill?.after_activity_id||fill?.before_activity_id))continue;
    const index=rows.indexOf(row),previous=rows.slice(0,index).findLast(a=>!a.pending_place),following=rows[index+1];
    const position=fill?.after_activity_id||fill?.before_activity_id?fill:{key:fill?.key,after_activity_id:previous?.id,...(!previous&&following&&{before_activity_id:following.id})};
    rows.splice(index,1);additions.push({row,edit:position});
  }}
  const arranged=arrangeRows(rows,additions,reservations,order);
  for(const {anchor,before,slot} of reservations){
    const beforeIndex=before?arranged.findIndex(a=>a.id===before||a.id==='local-'+before):-1;
    const host=anchor?arranged.find(a=>a.id===anchor||a.id==='local-'+anchor):arranged[beforeIndex-1];
    if(!host)throw Error('请指定在哪一站之后预留'+breakNames[slot.meal]+'。');
    if(before&&arranged.indexOf(host)>=beforeIndex)throw Error(breakNames[slot.meal]+'空档与指定的相邻站顺序冲突。');
    if(slot.meal==='rest')host.meal_breaks=[...(host.meal_breaks||[]),slot].sort((a,b)=>a.earliest-b.earliest);
    else {const r=pendingMeal(next,{id:'local-'+(reservations.find(v=>v.slot===slot)?.key||slot.meal),day:draft.day,...slot});arranged.splice(arranged.indexOf(host)+1,0,r);}
  }
  const insertion=next.activities.findIndex(a=>scope.has(a.id)||a.day>draft.day);
  next.activities=next.activities.filter(a=>!scope.has(a.id));
  next.activities.splice(insertion<0?next.activities.length:insertion,0,...arranged);
  const dayRows=next.activities.filter(a=>a.day===draft.day);
  for(const [index,row] of dayRows.entries()){
    const parent=inferredParents.get(row.id),previous=dayRows[index-1],following=dayRows[index+1];
    if(parent&&(previous?.id===parent||previous?.parent_activity_id===parent)&&!following?.within_parent)
      row.parent_activity_id=parent;
  }
  const scheduledMeals=new Set();
  for(const a of dayRows){
    for(const meal of [a.meal_period,...(a.meal_breaks||[]).map(b=>b.meal)].filter(Boolean)){
      if(scheduledMeals.has(meal))throw Error('当天已有'+breakNames[meal]+'，请指定要替换的时段。');
      if(meal==='lunch'&&scheduledMeals.has('dinner'))throw Error('当前顺序会先吃晚餐再吃午餐，请把晚餐空档放在较后的站点再核算。');
      scheduledMeals.add(meal);
    }
  }
  const issues=validateLocalChanges(base,next,draft.day,draft);
  if(issues.length)throw Error(issues[0]);
  return next;
}

export function validateLocalChanges(base,next,day,draft){
  if(!draft||draft.trip_id!==base.id||draft.base_version!==base.version||draft.day!==day)return ['草案范围或版本已失效'];
  if(!isTrip(next)){
    const canCheckGroups=Array.isArray(next?.days)&&next.days.every(d=>d&&Number.isInteger(d.day))&&
      Array.isArray(next.activities)&&next.activities.every(a=>a&&typeof a.id==='string');
    const groups=canCheckGroups?hierarchyErrors(next):[];
    return groups.length?groups:['这份预览的地点或时段数据未通过校验，无法保存。请重新核算这次改动。'];
  }
  const errors=commitmentErrors(base,next);
  if(draft.visit_goal&&visitCount(next,day)!==draft.visit_goal.count)
    errors.push('旅客明确要求「'+draft.visit_goal.quote+'」，本次应有 '+draft.visit_goal.count+' 站游览活动，当前只有 '+visitCount(next,day)+' 站。请修正新增、替换或锚点以满足原要求，不要为了通过核算增减站数。');
  let days;
  try{days=departureDays(base,draft.day_starts);}catch(error){return [error.message];}
  if(!same({...next,activities:base.activities,place_refs:base.place_refs},{...base,days}))errors.push('只能更改草案指定的出发时间，日期、住宿与账目须保留');
  const old=base.activities.filter(a=>a.day===day),rows=next.activities.filter(a=>a.day===day);
  const scope=new Set(draft.scope_activity_ids),keep=new Set(draft.keep_activity_ids);
  const byId=new Map(draft.changes.map(c=>[c.activity_id||base.activities.find(a=>a.pending_place&&a.day===day&&a.meal_period===c.meal&&['add','reserve'].includes(c.action))?.id||'local-'+(c.key||c.meal),c]));
  const departureOnly=draft.day_starts?.length&&!draft.changes.length&&!draft.order?.length&&same(old,rows);
  if((old.length&&!scope.size&&!departureOnly)||[...scope].some(id=>!old.some(a=>a.id===id)))errors.push('局部范围无效');
  if(!same(base.activities.filter(a=>a.day!==day),next.activities.filter(a=>a.day!==day)))errors.push('其他日期应保留原样');
  const first=old.findIndex(a=>scope.has(a.id)),last=old.findLastIndex(a=>scope.has(a.id));
  const prefix=old.slice(0,first),suffix=old.slice(last+1);
  if(!same(rows.slice(0,prefix.length),prefix)||suffix.length&&!same(rows.slice(-suffix.length),suffix))errors.push('修改越过了指定范围');
  const meals=new Set(draft.changes.map(c=>c.meal).filter(Boolean));
  const outsideMealEdit=a=>{
    if(!a||!meals.size)return a;
    const copy={...a},slots=a.meal_breaks?.filter(b=>!meals.has(b.meal));
    if(slots?.length)copy.meal_breaks=slots;else delete copy.meal_breaks;
    return copy;
  };
  for(const row of old){
    const index=rows.findIndex(a=>a.id===row.id),nextRow=rows[index],edit=byId.get(row.id);
    if((!edit||keep.has(row.id)||fixed(row,base))&&!same(outsideMealEdit(row),outsideMealEdit(nextRow)))errors.push('未指定、保留和固定的活动应保留原样');
    if(((draft.keep_position_ids??draft.keep_activity_ids).includes(row.id)||fixed(row,base))&&index>=0){
      const oldIndex=old.indexOf(row);
      const crossed=old.some((other,i)=>{
        const nextIndex=rows.findIndex(r=>r.id===other.id);
        return nextIndex>=0&&(i<oldIndex&&nextIndex>index||i>oldIndex&&nextIndex<index);
      });
      if(crossed||rows.length===old.length&&oldIndex!==index)errors.push('保留和固定活动的站序应保留');
    }
  }
  for(const row of rows)if(!old.some(a=>a.id===row.id)&&!['add','reserve'].includes(byId.get(row.id)?.action))errors.push('不应新增未指定的活动');
  if(Object.entries(base.place_refs).some(([id,ref])=>!same(ref,next.place_refs[id])))errors.push('原有地点资料应保留');
  if(rows.some((a,i)=>a.done&&rows.slice(0,i).some(b=>!b.done)))errors.push('已完成活动应保留在当天开头');
  return [...new Set(errors)];
}

export function describeImpacts(base,next,before,after,draft){
  const direct=[],derived=[];
  for(const {day,start} of draft.day_starts||[]){
    const prior=base.days[day-1].start;
    if(prior!==start)direct.push({id:'day-start-'+day,name:'第 '+day+' 天出发',changes:[time(prior)+' → '+time(start)]});
  }
  const ordered=new Set(draft.order);
  const beforeIds=before.map(row=>row.id).filter(id=>ordered.has(id));
  const afterIds=after.map(row=>row.id).filter(id=>ordered.has(id));
  const priorOrder=beforeIds.filter(id=>afterIds.includes(id));
  const newOrder=afterIds.filter(id=>beforeIds.includes(id));
  for(const row of before){
    const orig=base.activities.find(a=>a.id===row.id),updated=next.activities.find(a=>a.id===row.id),newTime=after.find(a=>a.id===row.id)?.time;
    const changes=[];
    if(orig&&!updated)changes.push('移除');
    if(orig&&updated){
      if(orig.place!==updated.place)changes.push('替换为'+next.place_refs[updated.place].name);
      if(orig.duration!==updated.duration)changes.push('停留 '+orig.duration+' → '+updated.duration+' 分钟');
      if(!same(orig.meal_breaks,updated.meal_breaks))for(const slot of updated.meal_breaks||[])if(!orig.meal_breaks?.some(b=>same(b,slot)))changes.push('预留'+breakNames[slot.meal]+' '+slot.minutes+' 分钟');
      if(orig.travel_mode!==updated.travel_mode)changes.push('交通改为'+transportLabel({mode:updated.travel_mode}));
      if(priorOrder.indexOf(row.id)!==newOrder.indexOf(row.id))changes.push('调整站序');
    }
    if(changes.length)direct.push({id:row.id,name:row.name,changes});
    else if(newTime&&row.time!==newTime)derived.push({id:row.id,name:row.name,before:row.time,after:newTime});
  }
  for(const row of after)if(!row.hotel_boundary&&!before.some(a=>a.id===row.id))direct.push({id:row.id,name:row.name,changes:['新增，停留 '+row.duration+' 分钟']});
  return {direct,derived};
}
