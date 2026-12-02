// Server-owned, bounded and ephemeral. A token is an unguessable conversation
// capability, never an invitation to trust evidence supplied by the browser.
const sessions=new Map();
const SESSION_TTL=20*60_000,MAX_SESSIONS=32,MAX_SESSION_BYTES=400_000;
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
export const cacheKey=value=>JSON.stringify(stable(value));
export function evidenceConditions(task) {
  return cacheKey({city:task.city,entity:task.place?.provider_id||task.entity?.provider_id||task.entity?.name||task.place?.name,
    visit_date:task.visit_date||new Date(Date.now()+8*3600000).toISOString().slice(0,10),party_size:task.party_size,scope:task.scope,intent:task.intent,kinds:task.kinds,area_only:task.area_only,access_request:task.access_request,admission_count:task.admission_count,deliverable:task.deliverable,requested_count:task.requested_count,
    stay:task.stay??null,budget:task.budget,exclude_terms:task.exclude_terms,exclude_ids:task.exclude_ids,keyword:task.keyword,
    preferences:task.preferences});
}
export function evidenceFreshness(task) {
  if(task.live_lookup)return 0;
  const text=[task.question,...(task.required_topics||[]),...(task.topics||[])].join(' ');
  if(/实时|余票|余位|库存|有票|有位|最新|重新查|再查一次|刷新|现在.*(?:营业|开门|排队)|当天.*(?:票价|价格)|今天.*(?:多少钱|票价)|明天.*(?:多少钱|票价)|20\d{2}[年-]\d{1,2}[月-]\d{1,2}日?.*(?:票价|价格|门票|多少钱)/i.test(text))return 0;
  return /预约|订位|订座|门票|票价|价格|营业|开放|菜单|过敏|忌口|活动|演出|展览|booking|ticket|reservation|opening|dishes|activities/.test(text)?2*60_000:15*60_000;
}
export function openEvidenceSession({token,tripId,conversationId}, {now=Date.now}={}) {
  const at=now(),binding=cacheKey([tripId,conversationId]);
  for(const [id,entry] of sessions)if(at-entry.touched>=SESSION_TTL)sessions.delete(id);
  let entry=typeof token==='string'?sessions.get(token):null;
  const reason=entry?(entry.binding===binding?'resumed':'scope_changed'):token?'session_expired_or_other_instance':'new_session';
  if(!entry||entry.binding!==binding){
    token=crypto.randomUUID();entry={binding,touched:at,values:new Map()};sessions.set(token,entry);
    while(sessions.size>MAX_SESSIONS)sessions.delete(sessions.keys().next().value);
  }
  entry.touched=at;const events=[];
  const record=(kind,status,reason)=>events.push({kind,status,reason});
  const trim=()=>{while(entry.values.size>12||cacheKey([...entry.values]).length*2>MAX_SESSION_BYTES)entry.values.delete(entry.values.keys().next().value);};
  return {token,events,reason,
    beginTurn(){const turn=entry.turn=(entry.turn||0)+1;return id=>{if(entry.turn===turn)entry.preview=id;};},
    currentPreview(){return entry.preview;},
    get(kind,key,maxAgeMs=SESSION_TTL){
      const row=entry.values.get(kind+':'+key);
      if(!maxAgeMs){record(kind,'miss','fresh_lookup_required');return null;}
      if(!row){record(kind,'miss','not_cached');return null;}
      if(now()-row.at>=maxAgeMs){record(kind,'miss','expired');return null;}
      record(kind,'hit','applicable');return structuredClone(row.value);
    },
    set(kind,key,value,{preserveAge=false}={}){const old=entry.values.get(kind+':'+key);entry.values.set(kind+':'+key,{at:preserveAge&&old?old.at:now(),value:structuredClone(value)});entry.touched=now();trim();},
    delete(kind,key){entry.values.delete(kind+':'+key);},
    stats(){return {scope:'server_conversation',persistence:'ephemeral',session:reason,hits:events.filter(e=>e.status==='hit').length,misses:events.filter(e=>e.status==='miss').length,events:[...events]};},
  };
}

