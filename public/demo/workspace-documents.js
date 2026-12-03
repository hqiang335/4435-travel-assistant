import {isTrip} from './trip.js';
import {HISTORY_LIMIT} from './trip-store.js';

export const PROFILE = '__preference_profile__';
export const WORKSPACE_DOCUMENT_LIMIT = 960 * 1024;
export const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(id) &&
  !['constructor','prototype','__proto__', PROFILE, '__workspace_sync__'].includes(id);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pick = (value, names) => Object.fromEntries(names.filter(k => value[k] !== undefined).map(k => [k, value[k]]));
const emptyProfile = () => ({id:PROFILE,schema:2,revision:0,items:[],tombstones:[]});
const emptyMemory = () => ({revision:0,items:[],tombstones:[]});
const hasOnly = (v, keys) => record(v) && Object.keys(v).every(k => keys.includes(k));
const scopeKeys = ['type','day','place_id','name','activity_id','city','trip_id','party'];
const threadKeys = ['id','tripId','city','party','tripTitle','tripDate','title','scope','updated','messages','contextResetIndex','conversation_state'];
const messageKeys = ['id','role','content','scope','partial','partial_note','accepted','invalidated','preference_response','blocks','preference_receipt','task','sources','planning_basis'];
const taskKeys = ['intent','operation','city','day','anchor','kinds','scope','keyword','answer_kind','response_focus','topics','requested_count','change_choices',
  'budget','exclude_terms','destination','mode','visitor','planning_days','rest_days','area_only','single_adult_admission','check_inventory'];
const privateKeys = new Set(['__proto__','constructor','prototype','evidence_session','source_records','source_record','observability',
  'route_evidence','client_timing','raw_response','raw_payload','raw_text','raw_content','current_location','position_route','nearby_query','location_action']);
function containsPrivateField(v) {
  return v !== null && typeof v === 'object' && Object.keys(v).some(k => privateKeys.has(k) || containsPrivateField(v[k]));
}
function publicLink(value){
  try{
    const url=new URL(value);
    if((url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='dpurl.cn'))||url.username||url.password)return false;
    return ![...url.searchParams.keys()].some(k=>/^(?:key|token|api[_-]?key|access_token|signature|jwt)$/i.test(k));
  }catch{return false;}
}

export function sameDocument(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a == null || b == null || typeof a !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && sameDocument(a[k],b[k]));
}

// Only the user's transcript, its discussion scope and actionable itinerary drafts
// travel with a thread. Supplier responses, POI caches, device positions and run traces
// stay in the browser that retrieved them.
export function threadDocument(thread) {
  if (!thread?.messages?.length && !thread?.title) return null;
  if (!validId(thread?.id) || !validId(thread.tripId) || !Array.isArray(thread.messages)) return null;
  if (!thread.messages.length && thread.openedByBrowsing) return null;
  const doc = pick(thread,['id','tripId','city','party','tripTitle','tripDate','title']);
  doc.title ||= '旅行对话';
  doc.scope = pick(thread.scope || {type:'trip'},scopeKeys);
  doc.updated = thread.updated || 0;
  doc.messages = thread.messages.filter(m => m.role === 'user' || m.role === 'assistant').map(m => {
    const message = pick(m,['id','role','content','partial','partial_note','accepted','invalidated','preference_response','preference_receipt']);
    if (m.scope) message.scope = pick(m.scope,scopeKeys);
    if (record(m.task)) message.task=pick(m.task,taskKeys);
    const sources=(m.sources || []).filter(s=>typeof s?.id==='string'&&publicLink(s.url)).map(s=>pick(s,['id','label','url']));
    if(sources.length)message.sources=sources;
    const proposals = (m.blocks || []).filter(b => b.type === 'proposal' && b.proposal?.trip_id === thread.tripId && !containsPrivateField(b.proposal));
    const itineraryDraft=m.blocks?.find(b=>b.type==='itinerary_draft'&&Number.isInteger(b.day));
    if (proposals.length||itineraryDraft) message.blocks = [...proposals.map(b => ({type:'proposal',proposal:b.proposal})),
      ...(itineraryDraft?[pick(itineraryDraft,['type','day','days'])]:[])];
    if (m.planning_basis && validProposal(m.planning_basis,thread.tripId) && !containsPrivateField(m.planning_basis)) message.planning_basis=m.planning_basis;
    return message;
  });
  const reset = thread.memory?.context_reset_index;
  if (reset) doc.contextResetIndex = reset;
  if (thread.conversation_state?.trip_id === thread.tripId && !containsPrivateField(thread.conversation_state)) {
    doc.conversation_state = pick(thread.conversation_state,['trip_id','entities','candidate_order','candidate_names','preview_stops','discussion_plan','discussion_days','draft_pins','preview_pins','last_place_id','pending','draft']);
  }
  return doc;
}

export function preferenceDocument(profile) {
  if (!profile || !(profile.items.length + profile.tombstones.length)) return null;
  return pick(profile,['id','schema','revision','items','tombstones']);
}

const validScope = v => hasOnly(v,scopeKeys) && ['global','trip','place','day','party','city'].includes(v.type);
const validHistory = (v, expected) => hasOnly(v,['expected','past','future']) && v.expected === expected &&
  [v.past,v.future].every(list => Array.isArray(list) && list.length <= HISTORY_LIMIT && list.every(step =>
    hasOnly(step,['fields','remove','version']) && record(step.fields) && !('id' in step.fields) && !('version' in step.fields) &&
    Array.isArray(step.remove) && step.remove.every(k => typeof k === 'string' && k !== 'id' && k !== 'version') && Number.isSafeInteger(step.version)));
const validProposal = (p, tripId) => record(p) && validId(p.id) && p.trip_id === tripId && typeof p.signature === 'string' &&
  isTrip(p.next) && p.next.id === tripId && Array.isArray(p.before) && Array.isArray(p.after);
const validDay=n=>Number.isInteger(n)&&n>=1&&n<=14;
const validDraftBlock=b=>hasOnly(b,['type','day','days'])&&b.type==='itinerary_draft'&&validDay(b.day)&&
  (b.days===undefined||Array.isArray(b.days)&&b.days.length>0&&b.days.length<=14&&b.days[0]===b.day&&b.days.every(validDay));
const validPreference = p => record(p) && validId(p.id) && validScope(p.scope) && typeof p.key === 'string' && typeof p.text === 'string';
export function isWorkspaceDocument(key, value) {
  if (!record(value) || containsPrivateField(value)) return false;
  if (key === 'preferences') return hasOnly(value,['id','schema','revision','items','tombstones']) && value.schema === 2 &&
    value.id === PROFILE && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    Array.isArray(value.items) && value.items.every(validPreference) && Array.isArray(value.tombstones) &&
    value.tombstones.every(t => record(t) && validId(t.id));
  const [kind, id, extra] = key.split(':');
  if (!validId(id) || extra !== undefined) return false;
  if (kind === 'trip') return hasOnly(value,['trip','history','undo']) && isTrip(value.trip) && value.trip.id === id &&
    (!value.history || validHistory(value.history,value.trip.version)) && (!value.undo ||
      (value.undo.expected === value.trip.version && isTrip(value.undo.state) && value.undo.state.id === id));
  return kind === 'thread' && hasOnly(value,threadKeys) && value.id === id && validId(value.tripId) &&
    typeof value.title === 'string' && validScope(value.scope) && Number.isFinite(value.updated) && Array.isArray(value.messages) &&
    (!value.conversation_state || (record(value.conversation_state) && value.conversation_state.trip_id === value.tripId)) &&
    value.messages.every(m => hasOnly(m,messageKeys) && validId(m.id) && ['user','assistant'].includes(m.role) && typeof m.content === 'string' &&
      (!m.scope || validScope(m.scope)) && (!m.task || hasOnly(m.task,taskKeys)) &&
      (!m.preference_receipt || (record(m.preference_receipt) && typeof m.preference_receipt.mode==='string' && Array.isArray(m.preference_receipt.entries))) &&
      (!m.sources || (Array.isArray(m.sources) && m.sources.every(s=>hasOnly(s,['id','label','url'])&&typeof s.id==='string'&&publicLink(s.url)))) &&
      (!m.planning_basis || validProposal(m.planning_basis,value.tripId)) && (!m.blocks || (Array.isArray(m.blocks) && m.blocks.every(b =>
        validDraftBlock(b)||hasOnly(b,['type','proposal']) && b.type === 'proposal' && validProposal(b.proposal,value.tripId)))));
}

export function restoreThread(doc, previous) {
  // Keep richer per-device evidence on unchanged messages when another device appends a turn.
  const old = new Map((previous?.messages || []).map(m => [m.id,m]));
  const oldDocs = new Map((previous && threadDocument(previous)?.messages || []).map(m => [m.id,m]));
  const thread = {...doc,messages:doc.messages.map(m => sameDocument(m,oldDocs.get(m.id)) ? old.get(m.id) : m),
    events:previous?.events || [],draft:previous?.draft || '',scrollTop:previous?.scrollTop || 0,status:'idle',
    memory:{...emptyMemory(),context_reset_index:doc.contextResetIndex || 0}};
  delete thread.contextResetIndex;
  return thread;
}

export function mergePreferences(local, remote, base) {
  if (!local || !remote) return local || remote || null;
  const profile = emptyProfile();
  const items = new Map(remote.items.map(p => [p.id,p]));
  const tombs = new Map(remote.tombstones.map(t => [t.id,t]));
  for (const item of local.items) {
    const other = items.get(item.id);
    if (!other || (item.updated_at || 0) > (other.updated_at || 0) ||
        (item.updated_at === other.updated_at && item.active === false && other.active !== false)) items.set(item.id,item);
  }
  for (const t of local.tombstones) if (!tombs.has(t.id)) tombs.set(t.id,t);
  profile.revision = Math.max(local.revision,remote.revision) + 1;
  profile.items = [...items.values()].map(item => {
    // A forgotten preference stays forgotten even when an offline device retained an old active copy.
    if (tombs.has(item.id) && item.active) return {...item,active:false,status:'forgotten',revision:profile.revision};
    return item;
  });
  profile.tombstones = [...tombs.values()];
  if (sameDocument(profile.items,remote.items) && sameDocument(profile.tombstones,remote.tombstones)) return remote;
  // Concurrent offline edits can allocate the same per-item revision. Touch only
  // changed records so affected conversations invalidate their previous preview,
  // while an edit on an unrelated trip keeps its original memory revision.
  const prior = new Map((base?.items || []).map(item => [item.id,item]));
  profile.items = profile.items.map(item => sameDocument(prior.get(item.id),item) ? item : {...item,revision:++profile.revision});
  return profile;
}
