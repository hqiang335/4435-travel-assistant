import {durationRequest} from './assistant-intent.mjs';

export const entityKey=value=>String(value||'').normalize('NFKC').replace(/[（(][^）)]*[）)]/g,'').replace(/[\s·・]/g,'').replace(/风景名胜区|风景区|景区/g,'').replace(/[了吧啊呀]$/,'');
export function matchingActivities(trip,day,name) {
  if(!name)return [];
  const rows=trip.activities.filter(a=>a.day===day),key=entityKey(name);
  const literal=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
  const precise=rows.filter(a=>a.id===name||trip.place_refs[a.place]?.providerId===name||literal(trip.place_refs[a.place]?.name)===literal(name));
  if(precise.length)return precise;
  const exact=rows.filter(a=>entityKey(trip.place_refs[a.place]?.name)===key);
  if(exact.length)return exact;
  if(/^(?:这家|这个|该)?酒店$/.test(key))return rows.filter(a=>a.arrangement?.kind==='hotel'||/酒店|饭店|宾馆/.test(trip.place_refs[a.place]?.name));
  return key.length<2?[]:rows.filter(a=>{const n=entityKey(trip.place_refs[a.place]?.name);return n.includes(key)||key.includes(n);});
}
export function pendingReply(input) {
  const q=input.question,p=input.previous,cancelText=q.replace(/(?:不要|别|不|无需|不用)(?:取消|放弃)[^，。；]*/g,'');
  if(/(?:取消|放弃|算了|先别|不要再|不加了|不换了)/.test(cancelText)&&/(?:这次|新增|替换|调整|加入|加了|换了|算了)/.test(q))return {answer:'已取消这次待处理的调整，原行程没有改变。',task:{intent:'clarify',status:'cancelled',operation:null}};
  if(['failed','unavailable'].includes(p?.status)&&p.issue&&/为什么|什么.*检查|说明|原因|怎么处理/.test(q))return {answer:p.issue,task:p};
  if(p?.status==='conflict'&&p.issue&&/为什么|什么.*(?:检查|冲突)|哪些|选项|怎么处理|怎么调整|说明|原因/.test(q))return {answer:p.issue+'\n\n可以选择：\n1. 取消这次新增或替换，保留原计划。\n2. 缩短新地点的停留，再重新核算路线。\n3. 如果你愿意改变原有安排，请明确告诉我要调整哪一站或哪项时间。\n\n车票、缓冲和原有停留不会自动修改。',task:p};
  return null;
}

// The model owns language interpretation. These guards bind explicit user
// references and prevent a single duration token from changing the operation.
export function bindEditTask(input,raw) {
  let plan={...raw};const q=input.question,p=input.previous;
  const pending=p&&['awaiting_place','conflict','preview','failed','unavailable'].includes(p.status)&&['add','replace'].includes(p.operation)&&(!p.trip_id||p.trip_id===input.trip.id);
  const ordinal=q.match(/(?:第([一二三四五六1-6])(?:个|家|间)|就这家|就它|选这家)/);
  const continuation=pending&&(ordinal||/^(?:那就|那|请(?:用|选|换成|把(?:它|这家|第))|就|改为|改成|停留|待|换成|是|对|没错|不需要检查|不用检查|只需要排入)/.test(q)&&!/(?:附近有什么|有什么特色|怎么去|查路线)/.test(q));
  if(continuation) {
    plan={...p,...Object.fromEntries(Object.entries(plan).filter(([k,v])=>['new_place','minutes','kinds','keyword'].includes(k)&&v!=null&&v!=='')),intent:'optimize'};
    if(ordinal){const n=ordinal[1],index=n?(/\d/.test(n)?Number(n)-1:'一二三四五六'.indexOf(n)):0;const candidate=p.candidates?.[index];if(candidate){plan.new_place_id=candidate.provider_id;plan.new_place=candidate.name;}}
  }
  const explicitReplace=/(?:替换|换成|换为)/.test(q)&&!/(?:不|不要|无需)替换/.test(q);
  const newObjectPlacement=/(?:找|推荐|选)[^，。；]{0,60}(?:一家|一个|一处|新)[^，。；]*/.test(q)&&/(?:放在|排在|插在|安排在)[^，。；]{0,60}(?:之后|之前|前面|后面)/.test(q);
  const explicitAdd=newObjectPlacement||/(?:新增|添加|加入|加进|加到|加在|加(?:一家|一个|一处|一站|家|个|处)|排入|安排进|安排在[^，。；]{0,45}(?:之后|后面|之前|前面))/.test(q)&&!/(?:取消|放弃|不再|不要)(?:这次)?(?:新增|添加|加入|排入)/.test(q);
  plan.explicit_change=!!(explicitReplace||explicitAdd||continuation);
  if(explicitReplace){plan.operation='replace';plan.intent='optimize';}
  else if(explicitAdd){plan.operation='add';plan.intent='optimize';}
  if(!['add','replace','duration'].includes(plan.operation))return plan;
  const rows=input.trip.activities.filter(a=>a.day===plan.day);
  const bind=(name,id)=>{const matches=matchingActivities(input.trip,plan.day,id||name);return matches.length===1?matches[0]:null;};
  const byPosition=direction=>{
    const matches=[];
    for(const clause of q.split(/[，。；、]/)) {
      const parts=clause.split(direction);if(parts.length<2)continue;
      const reference=parts[0].replace(/^.*(?:加在|安排在|放在|排在|在)/,'').trim();
      matches.push(...matchingActivities(input.trip,plan.day,reference));
    }
    return [...new Map(matches.map(a=>[a.id,a])).values()];
  };
  if(plan.operation==='add') {
    const after=byPosition(/之后|后面|结束后/),before=byPosition(/之前|前面/);
    const a=after.length===1?after[0]:bind(plan.after,plan.after_id),b=before.length===1?before[0]:bind(plan.before,plan.before_id);
    if(a)plan.after_id=a.id;if(b)plan.before_id=b.id;
    if(!a&&!b&&plan.target){const old=bind(plan.target);if(old&&/(?:之后|后面)/.test(q))plan.after_id=old.id;}
    plan.target=null;plan.target_id=null;
  } else {
    let target=bind(plan.target,plan.target_id);
    if(!target&&plan.operation==='replace') {
      const mentioned=rows.filter(a=>q.includes(input.trip.place_refs[a.place]?.name)||entityKey(q).includes(entityKey(input.trip.place_refs[a.place]?.name)));
      const rejected=mentioned.filter(a=>['不想去','不去','把','将'].some(prefix=>entityKey(q).includes(prefix+entityKey(input.trip.place_refs[a.place]?.name))));
      if(rejected.length===1)target=rejected[0];
    }
    if(target){plan.target_id=target.id;plan.target=input.trip.place_refs[target.place].name;}
  }
  if(plan.operation==='replace'){
    const named=q.match(/(?:替换成|替换为|换成|换为)([^，。；]{2,80})/);
    if(named)plan.new_place=named[1].replace(/(?:其他|其它|先给|先让我|必要时|并且|停留).*$/,'').trim();
    if(/^它$|^这个地方$|^另一个地方$/.test(plan.new_place||'')||/(?:找一个|找一家|不想去)/.test(plan.new_place||'')||matchingActivities(input.trip,plan.day,plan.new_place).some(a=>a.id===plan.target_id))plan.new_place=null;
  }
  const stay=durationRequest(q);
  if(stay&&['add','replace'].includes(plan.operation)){
    const clauses=q.split(/[，。；]/),specific=clauses.filter(c=>durationRequest(c)&&!/(?:原有|原来|原本|本身|不要改|保留)/.test(c));
    const attributed=specific.find(c=>/咖啡|新(?:地点|景点|增)|在那里/.test(c)||plan.new_place&&c.includes(plan.new_place));
    if(attributed)plan.minutes=durationRequest(attributed).minutes;else if(specific.length===1)plan.minutes=durationRequest(specific[0]).minutes;else if(plan.minutes==null)plan.minutes=stay.minutes;
  }
  const explicitCafe=/咖啡馆|咖啡店|喝咖啡/.test(q);
  if(explicitCafe)plan.kinds=['cafe'];
  const scoped=bind(null,input.scope.activity_id||input.scope.place_id);
  const anchor=bind(plan.anchor,plan.anchor_id)||bind(null,plan.after_id)||bind(null,plan.before_id)||(plan.operation==='replace'?bind(plan.target,plan.target_id):null)||scoped;
  if(anchor){plan.anchor_id=anchor.id;plan.anchor=input.trip.place_refs[anchor.place].name;}
  if(plan.new_place&&/^(?:一家|一个)?(?:咖啡馆|咖啡店|餐馆|餐厅|景点|地方)$/.test(plan.new_place))plan.new_place=null;
  plan.status='planning';plan.trip_id=input.trip.id;plan.base_version=input.trip.version;
  return plan;
}
