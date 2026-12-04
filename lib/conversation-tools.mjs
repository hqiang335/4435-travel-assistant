import { Annotation, StateGraph, START, END } from '@langchain/langgraph';
import {withBookingEntries} from './live-travel-evidence.mjs';
import {integrateAnswer} from './answer-integration.mjs';
import {nearbyInput,weatherInput,locationRouteInput} from './trip-field-tools.mjs';
import {z} from 'zod';
import {tool as structuredTool} from '@langchain/core/tools';
import {toJsonSchema} from '@langchain/core/utils/json_schema';
import {mergeLocalDraft,rebaseLocalDraft,confirmVisitRemovals,confirmMealChanges} from './local-adjustment.mjs';
import {routeModes} from '../public/demo/leg-transport.js';
import {mealNames} from '../public/demo/meal-breaks.js';
import {requestedVisitGoal} from './edit-goals.mjs';
import {resolveDeparture} from './preference-start-time.mjs';
import {normalizeResponseCitations} from './response-citations.mjs';
import {discussionPlanSchema,validateDiscussionPlan,missingPreviewMeals,previewTimetable} from './discussion-plan.mjs';
import {budgetNumbers} from './travel-amounts.mjs';
import {metersBetween} from './place-discovery.mjs';
import {canonicalPlaceName} from './place-name-resolution.mjs';
import {draftPin,locateDiscussionRows,inheritDiscussionSchedule,isDraftPreviewRequest,requestsDiscussionDraft,discussionAnchor,discussionRows,discussionSections,referencedDiscussionDays,requestsParkPlacement,inheritParkTimes} from './discussion-continuity.mjs';
import {amapPlaceUrl} from './place-content.mjs';

const activity=z.string().min(1).max(96),placeId=z.string().regex(/^[a-z0-9]{5,32}$/i);
const day=z.number().int().min(1).max(14), ids=z.array(activity).max(80);
const place=z.object({provider_id:placeId,name:z.string().min(1).max(120)});
const pin=place.extend({location:z.object({longitude:z.number().min(-180).max(180),latitude:z.number().min(-90).max(90)}),
  city:z.string().max(80).optional(),address:z.string().max(300).optional(),category:z.string().max(240).optional()});
const edits=z.array(z.object({
  action:z.enum(['add','reserve','replace','update','remove','discard']),activity_id:activity.optional(),
  key:z.string().regex(/^[a-z0-9_-]{1,50}$/i).optional(),new_place_id:placeId.optional(),
  minutes:z.number().int().min(15).max(1439).optional(),travel_mode:z.enum(['auto',...routeModes]).optional(),
  estimated:z.boolean().optional().describe('时长为你给出的建议时填 true，游客明确指定分钟数时省略。'),
  meal:z.enum(['lunch','dinner','rest']).optional().describe('reserve 指定预留哪一餐，add 指定填入哪一餐。'),
  venue_id:placeId.optional(),
  venue:z.string().min(1).max(120).optional().describe('只用于已核对位于景区内的休息地点。'),
  budget_per_person:z.number().positive().max(1000000).optional().describe('仅限用户给出的每餐每人最高金额（元），不要用全天总额。'),
  not_before:z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).optional().describe('这站游览或用餐最早开始时间 HH:mm；用来表达旅客要求的“几点以后”，不要靠拉长其他景点停留凑时刻。'),
  before_activity_id:activity.optional(),after_activity_id:activity.optional(),
  park_activity_id:activity.optional().describe('把新增设施排进已保存园区时使用其正式活动 ID，必须有园内归属证据，园区的总时段保留。')
}).strict()).max(16);
const patch=z.object({day,scope_activity_ids:ids.optional(),
  day_starts:z.array(z.object({day,start:z.number().int().min(0).max(1439)}).strict()).min(1).max(14).optional().describe('明确要求更改的日序和当天出发时间（从午夜起的分钟数）。'),
  keep_activity_ids:ids.optional().describe('保留站点的全部字段，例如其停留时长。可按 order 调动其位置。仅要求不删景点无需填此栏；正在改停留的站不可填。'),
  keep_position_ids:ids.optional().describe('只填旅客明确锁定原站序位置的站，全部保留景点或保留其他停留时长不锁站序。'),
  release_activity_ids:ids.optional().describe('旅客明确改变此前约定时解除该站的草案保留项，不能解除正式行程锁。'),changes:edits,
  order:ids.optional().describe('使用正式活动的 id（不是地点名或 provider_id）。重排时列范围内全部保留的原站。新增地点用锚点或 key，预留餐段不用列入顺序。要恢复原站序传 []。'),reset:z.boolean().optional()}).strict();
const draft=patch.omit({reset:true,release_activity_ids:true}).extend({trip_id:activity,base_version:z.number().int(),base_places:z.record(activity).optional(),basis_id:activity.optional(),visit_goal:z.object({count:z.number().int().min(1).max(30),quote:z.string().min(2).max(180)}).optional()});
const pending=z.object({status:z.enum(['preview','awaiting_place','conflict','cancelled','accepted','stale']),proposal_id:activity.optional(),
  base_version:z.number().int(),memory_revision:z.number().int(),operation:z.string().max(24).optional(),days:z.array(day).max(14).optional()});
export const conversationStateSchema=z.object({trip_id:activity,entities:z.array(place).max(30),candidate_order:z.array(placeId.nullable()).max(12),
  candidate_names:z.array(z.string().max(120)).max(12).optional(),
  preview_stops:z.array(z.object({id:activity,day,name:z.string().max(160),minutes:z.number().int().nonnegative(),
    time:z.string().max(40).optional(),meal:z.enum(['lunch','dinner','rest']).optional()})).max(120).optional(),
  discussion_plan:discussionPlanSchema.optional(),
  discussion_days:z.array(z.object({plan:discussionPlanSchema,pins:z.array(pin).max(16),legacy:z.literal(true).optional()})).max(14).optional(),
  draft_pins:z.array(pin).max(16).optional(),
  preview_pins:z.array(pin).max(24).optional(),last_place_id:placeId.nullable(),pending:pending.nullable(),draft:draft.nullable()});

export function initialConversation(input){
  let state=input.conversation_state?.trip_id===input.trip.id?structuredClone(input.conversation_state):null;
  const recent=input.recent_places||[];
  state??={trip_id:input.trip.id,entities:recent,candidate_names:recent.map(p=>p.name),candidate_order:recent.map(p=>p.provider_id),last_place_id:null,pending:null,draft:null};
  if(!state.discussion_days&&state.discussion_plan)state.discussion_days=[{plan:state.discussion_plan,pins:state.draft_pins||[],legacy:true}];
  if(state.discussion_days&&input.trip.days)state.discussion_days=state.discussion_days.filter(row=>input.trip.days.some(d=>d.day===row.plan.day));
  const current=state.discussion_days?.find(row=>row.plan.day===input.day);
  if(current){state.discussion_plan=current.plan;state.draft_pins=current.pins;}
  else{delete state.discussion_plan;delete state.draft_pins;}
  if(state.pending){
    const accepted=input.trip.accepted_proposals?.includes(state.pending.proposal_id);
    if(accepted){state.pending.status='accepted';state.draft=null;}
    else if(state.pending.status==='conflict'&&!state.pending.proposal_id){state.pending=null;state.draft=null;}
    else if(state.pending.status==='accepted'||state.pending.base_version!==input.trip.version||state.pending.memory_revision!==input.memory.revision){
      if(state.pending.status==='accepted')state.draft=null;
      state.pending.status='stale';
    }
    if(!state.pending||['accepted','cancelled'].includes(state.pending.status)){delete state.preview_stops;delete state.preview_pins;}
  }
  return state;
}

export function recordDiscussionPlan(state,plan,places){
  const ids=new Set([...plan.visits.map(v=>v.place_id),...(plan.schedule||[]).flatMap(r=>(r.options||[]).map(p=>p.place_id))]);
  const previous=state.discussion_days?.find(row=>row.plan.day===plan.day);
  const pins=[...new Map([...(previous?.pins||[]),...places.map(draftPin).filter(Boolean)]
    .filter(p=>ids.has(p.provider_id)).map(p=>[p.provider_id,p])).values()].slice(0,16);
  const changed=JSON.stringify(previous?.plan)!==JSON.stringify(plan);
  state.discussion_days=[...(state.discussion_days||[]).filter(row=>row.plan.day!==plan.day),{plan,pins}].sort((a,b)=>a.plan.day-b.plan.day);
  state.discussion_plan=plan;state.draft_pins=pins;
  return changed;
}

export function observeResult(state,result,input,{shown=true,selected=false}={}){
  const candidates=(result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
  const route=result.blocks?.find(b=>b.type==='route');
  const registry=new Map(state.entities.map(p=>[p.provider_id,p]));
  for(const p of [...candidates,route?.from,route?.to].filter(Boolean)){
    if(!placeId.safeParse(p.provider_id).success)continue;
    registry.delete(p.provider_id);registry.set(p.provider_id,{provider_id:p.provider_id,name:p.name});
  }
  state.entities=[...registry.values()].slice(-30);
  const groups=(result.blocks||[]).flatMap((b,i,blocks)=>{
    if(b.type!=='venue_source')return [];
    const pins=blocks[i+1]?.type==='places'?blocks[i+1].places:[];
    return (b.venues||[]).map((name,index)=>({name,id:pins.find(p=>p.supplier_rank===index+1)?.provider_id||null}));
  });
  if(shown&&groups.length&&!selected){
    // A shop mentioned first in the expert's prose may still have no unique map pin.
    const shownVenues=[...new Map(groups.map(p=>[p.id||p.name,p])).values()].slice(0,12);
    state.candidate_names=shownVenues.map(p=>p.name.slice(0,120));
    state.candidate_order=shownVenues.map(p=>p.id);
    state.last_place_id=state.candidate_order.length===1?state.candidate_order[0]:null;
  }else if(shown&&candidates.length){
    const visible=candidates.filter(p=>registry.has(p.provider_id)).slice(0,12);
    state.candidate_order=visible.map(p=>p.provider_id);
    state.candidate_names=visible.map(p=>p.name);
    state.last_place_id=visible.length===1?visible[0].provider_id:null;
  }
  if(route?.to?.provider_id)state.last_place_id=route.to.provider_id;
  const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
  if(proposal){
    state.preview_stops=proposal.after.filter(a=>!a.hotel_boundary).slice(0,120).map(a=>({id:a.id,day:a.day,name:a.name.slice(0,160),minutes:a.duration,
      ...(a.time&&{time:a.time}),...(a.meal_period&&{meal:a.meal_period})}));
    state.pending={status:'preview',proposal_id:proposal.id,operation:proposal.operation,days:proposal.scope_days||[proposal.day],base_version:input.trip.version,memory_revision:input.memory.revision};
    if(proposal.operation!=='local')state.draft=null;
  }
}

const deliver=z.boolean().optional().describe('这是用户唯一或最后一项任务，直接交付完整工具正文与卡片时为 true；需要看结果再决定时为 false。');
export const discoveryKinds=z.array(z.enum(['restaurant','tea','cafe','visit','food','hotel'])).max(6);
export const discoveryScope=z.enum(['city','inside','nearby','along_route']);
const consultation=z.object({intent:z.enum(['place','discover','calculate','draft','clarify']),
  map_fallback:z.boolean().optional().describe('用户明确要求地图范围结果，或推荐服务已失败后才设为 true。'),
  kinds:discoveryKinds.nullish(),scope:discoveryScope.nullish(),anchor:z.string().nullish().describe('已知景点或商圈的全名')}).passthrough();
const explicitAccept=new Set(['接受','确认保存','保存到行程','接受并保存','更新行程卡','帮我更新行程卡','确认更新行程卡']);
export const asksToAcceptPreview=question=>explicitAccept.has(question.trim().replace(/[。！!]+$/u,''));
const definitions={
  get_weather:['读取行程城市中指定日期、行政区或地点的和风逐小时预报，可限定起止小时。',weatherInput],
  search_nearby_location:['根据本轮设备定位或手动选点找我附近的地点，按需核验餐标和实际步行上限。点名景点附近请用 consult_travel。',nearbyInput],
  route_from_location:['从本轮实际位置或所选点到候选地点查路线。使用已展示的高德地点 ID。',locationRouteInput],
  read_trip:['读取正式行程、偏好、按上次显示顺序的候选和仍在讨论的草案，不调用地图。',z.object({day:day.optional()})],
  ask_preferences:['缺少会显著影响玩法的条件时，结合已知城市、日期和偏好提出一至两个具体问题。可给少量选择；不要重复问已知内容，用户委托你决定时先按合理假设做草案，明确要求预览才核算正式预览。此工具不保存偏好、不改行程。',z.object({question:z.string().min(1).max(1200),topics:z.array(z.enum(['interest','pace','companions','food','budget','transport','time'])).min(1).max(2),choices:z.array(z.string().min(1).max(160)).max(4).optional()})],
  create_itinerary_draft:['先生成可讨论的行程草案：基于有效偏好和推荐资料给建议地点、顺序、停留、用餐及假设，并追问真正影响取舍的未知项。适合初次“帮我规划一天”、回答偏好后“先来一版”。草案只是建议，不生成接受按钮，不改变正式行程或已有待接受预览。用户明确要求排入／修改／正式预览时才用 preview_changes。',z.object({day:day.optional(),question:z.string().max(1000).optional()})],
  use_previous_guide:['直接用上一份已审攻略、其来源、当前停留时间及偏好回答取舍。previous_guide_available 为真且用户只问如何取舍时选此工具，避免补写未经查询的实地细节。',z.object({})],
  find_place:['按明确的地点全名核对真实候选和 ID，优先复用已知地点。找推荐餐馆或酒店使用 consult_travel。',z.object({name:z.string().min(1).max(120),deliver})],
  get_live_travel_info:['读取景点当前票价、官方票务、旅游平台商品页、开放公告或演出时刻。直接给实际对象和城市，不需先定位或加入行程。一轮询问多个地点（如"核实A、B、C的营业时间"）时，逐个地点调用本工具，每个都要取到，缺一个就如实说缺哪个。topics 只列本轮明确询问的事项；查价格和几点开门无需附加 activities。每次重新取证，返回缺失信息及购票入口；部分结果不等于已查到选日价。混合玩法与票价先用 consult_travel 取完整专家攻略及返回链接，再补查缺失票务。',z.object({name:z.string().trim().min(2).max(120),city:z.string().trim().min(1).max(30).optional(),date:z.string().regex(/^20\d{2}-\d{2}-\d{2}$/).optional().describe('已知游玩日期；省略时使用原话或当前行程日期'),topics:z.array(z.enum(['ticket','reservation','opening','activities'])).min(1).max(4),question:z.string().min(1).max(1000).optional(),check_inventory:z.boolean().optional()})],
  show_places:['从已查到的候选中明确精选给用户的卡片与地图点，顺序就是显示顺序。不要选地铁站、门或景区内商店充当主景区。',z.object({place_ids:z.array(placeId).min(1).max(8)})],
  consult_travel:['查询攻略、餐宿、票务和预算资料。景点附近选餐用 intent=discover、kinds=["restaurant"]、scope=nearby、anchor=景点全名。question 只写资料子题；复核后由你结合行程回答。',z.object({plan:consultation,place_id:activity.optional().describe('可选：正式活动 ID、行程地点引用或已知高德 ID'),question:z.string().max(1000).optional(),deliver})],
  route_between:['查两点间路线，ID 可用当前活动、正式地点或候选。起终点也可给明确名称。整日排程会自行核算所有相邻路段。',z.object({origin_id:activity.optional(),destination_id:activity.optional(),origin:z.string().max(120).optional(),destination:z.string().max(120).optional(),mode:z.enum(['auto','fastest',...routeModes]).optional(),day:day.optional(),deliver})],
  plan_itinerary:['统筹多日、当日顺序、住宿衔接或整日交通。多站局部改动与续改草案用 preview_changes。',z.object({operation:z.enum(['multi_day','compare_stays','reorder','transport','transport_advice']),day:day.optional(),conditions:z.record(z.unknown()).optional(),deliver})],
  preview_changes:['在正式行程基础上联合核算所指定的同日改动。对已有草案只传新增/修改的项目，其他保留；草案中列出的全部站点（含备选里的选定项）都要加入，任何删减必须在正文说明理由。缺地点可先登记草案，查到后补全；重算传空 changes。正式行程或偏好更新后，旅客要求按新条件重算可用 rebase=true。留用餐空档用 reserve+meal+after_activity_id+minutes+not_before；选定门店后 add+meal+new_place_id 可填入相同空档。更改日出发时间时 departure 引用原话，含 days 和 minutes（午夜起分钟数）或 shift（增减分钟）。',patch.extend({rebase:z.boolean().optional(),departure:z.object({days:z.array(day).min(1).max(14),quote:z.string().min(1).max(300),minutes:z.number().int().min(0).max(1439).optional(),from_previous:z.boolean().optional()}).optional(),deliver})],
  accept_preview:['旅客本轮明确要求把已经展示的当前方案原样保存/更新行程卡时提交它。若本轮提出新改动，先给新预览。',z.object({proposal_id:activity})],
  cancel_draft:['用户要求放弃当前修改时取消待接受的草案。',z.object({deliver})],
  finish:['你负责最终回答。讨论草案用 message 写完整 Markdown 时间表、午晚餐、假设和选择理由；discussion_plan 记录这条主路线的真实地点和餐段，供后续讨论继承，不写正式行程。follow_up 最多两个有用问题。正式预览依据工具真实 timetable 解释。',z.object({message:z.string().max(10000).optional(),discussion_plan:discussionPlanSchema.optional(),follow_up:z.array(z.string().min(1).max(400)).max(2).optional()})]
};
const tools=Object.entries(definitions).map(([name,[description,schema]])=>({type:'function',function:{name,description,parameters:toJsonSchema(schema)}}));
export const conversationTools=tools;

function compactResult(result){
  const blocks=result.blocks||[],proposal=blocks.find(b=>b.type==='proposal')?.proposal,leg=blocks.find(b=>b.type==='route');
  const full=!!result.live_status||blocks.some(b=>['guide_source','guide_followup_source','venue_source'].includes(b.type));
  return {...(result.discussion_draft&&{draft_only:true,next_action:'可讨论草案已生成，尚未排入行程。finish.follow_up 的第一条必须主动询问是否要把这份安排生成可保存的正式预览（例如「需要我按这份安排生成可保存的预览吗？回复“实行”或“生成预览”即可」），第二条可问真正影响下一步的未知项；不要自动转成正式预览。'}),...(result.needs_itinerary&&{next_action:"已完成餐宿子题。按原话用 preview_changes 处理正式景点、餐段和停留，并说明安排。"}),answer:result.answer?.slice(0,result.live_status?6000:1600),candidates:blocks.filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>({id:p.provider_id,name:p.name,rank:p.supplier_rank,category:p.category,address:p.address,average_spend:p.average_spend}))).slice(0,12),
    ...(full&&{answer:result.answer,answer_complete:true,reading_instruction:'这是完整待整合正文，通读后按原话交付，保留原有 Markdown，只改补查缺口与衔接。不要复述内部供应商标签。'}),
    ...(result.draft_evidence&&{draft_evidence:result.draft_evidence}),sources:result.sources||[],
    ...(result.live_status&&{live_status:result.live_status,next_action:result.live_status.next_action}),
    ...(result.booking_entries?.length&&{booking_entries:result.booking_entries}),
    selected_place_facts:blocks.filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>({id:p.provider_id,name:p.name,address:p.address,average_spend:p.average_spend,tags:p.tags,opening_hours:p.opening_hours}))).slice(0,12),
    ...(leg&&{route:{from:leg.from.provider_id,to:leg.to.provider_id,mode:leg.route.mode,minutes:leg.route.minutes,distance_m:leg.route.distance_m}}),
    proposal:proposal&&{status:'reviewed_preview',id:proposal.id,day:proposal.day,changes:proposal.impacts?.direct,comparison:proposal.comparison,timetable:proposal.after.map(({id,day,name,time,start,end,duration,leg,breaks,pending_place,meal_period})=>({id,day,name,time,start,end,duration,breaks,pending_place,meal_period,transport:leg&&{from:leg.from,mode:leg.label,minutes:leg.minutes}}))},blocks:blocks.map(b=>b.type)};
}

async function reviewConversationText(text,parts,input,run,fallback){
  const plan=parts.flatMap(p=>p.blocks||[]).find(b=>b.type==='proposal')?.proposal;
  const spans={},intervals=new Set();
  const mealWindows=[];
  const interval=(start,end)=>{if(Number.isFinite(start)&&Number.isFinite(end))intervals.add(start+'-'+end);};
  const stops=new Map((plan?.after||[]).map(row=>[row.id,row])),transfers=[];
  for(const row of plan?.after||[]){
    if(!Number.isFinite(row.start)||!Number.isFinite(row.end))continue;
    const span=spans[row.day]??={start:row.start,end:row.end};
    span.start=Math.min(span.start,row.start);
    span.end=Math.max(span.end,row.departure??row.end);
    span.total_minutes=span.end-span.start;
    interval(row.start,row.end);
    if(row.pending_place&&mealNames[row.meal_period]){const prior=(plan.after||[])[plan.after.indexOf(row)-1];mealWindows.push({meal:mealNames[row.meal_period],after:prior?.name||'上一站',start:row.start,end:row.end,minutes:row.duration});}
    for(const slot of row.breaks||[]){
      interval(slot.start,slot.end);
      if(slot.meal!=='rest')mealWindows.push({meal:mealNames[slot.meal],after:row.name,start:slot.start,end:slot.end,minutes:slot.minutes});
    }
    const prior=stops.get(row.leg?.from_id),departure=prior?.departure??prior?.end;
    if(Number.isFinite(departure)&&Number.isFinite(row.leg?.minutes)){
      interval(departure,departure+row.leg.minutes);
      transfers.push({from:prior.name,to:row.name,departure,arrival:departure+row.leg.minutes,minutes:row.leg.minutes});
    }
  }
  for(const span of Object.values(spans))interval(span.start,span.end);
  const official=input.trip.activities.filter(a=>a.day===input.day||a.day===plan?.day).map(a=>({
    name:input.trip.place_refs[a.place].name,day:a.day,minutes:a.duration,time_labels:contextualTime(a.id),meal:a.meal_period,meals_after:a.meal_breaks?.map(b=>b.meal)}));
  function contextualTime(id){return input.trip.activities.find(a=>a.id===id)?.time_labels;}
  const lines=text.split('\n');
  const venueText=parts.filter(p=>p.blocks?.some(b=>b.type==='venue_source')).map(p=>p.answer).join('\n');
  const guideText=parts.filter(p=>p.blocks?.some(b=>b.type==='guide_source')).map(p=>p.answer).join('\n');
  const mealCaps=plan?.next.activities.filter(a=>a.day===plan.day).flatMap(a=>[a.meal_budget_per_person,...(a.meal_breaks||[]).map(b=>b.budget_per_person)]).filter(Number.isFinite)||[];
  try{
    const verdict=await run.model('conversation_summary_review',{question:input.question,official,party_size:input.trip.party,day_spans:spans,
      traveler_constraints:input.memory.items.filter(m=>m.active!==false),traveler_history:input.memory.history.filter(m=>m.role==='user').slice(-6),verified_transfers:transfers,
      reserved_meals_before_departure:mealWindows,verified_attraction_facts:guideText||'本轮没有景区事实资料，景点部分仅给出行程取舍和建议时长。',
      evidence:parts.map(compactResult),lines:lines.map((value,i)=>[i+1,value]).filter(([,value])=>value.trim())});
    if(!Array.isArray(verdict?.edits))return fallback;
    for(const edit of verdict.edits){
      if(!Number.isInteger(edit?.line)||edit.line<1||edit.line>lines.length||typeof edit.text!=='string')return fallback;
      lines[edit.line-1]=edit.text.trim();
    }
    const admittedFacts=venueText+'\n'+guideText;
    const checked=plan?lines.map(line=>{
      // A venue-free meal is scheduled before leaving its host. If a departure
      // in the prose consumes that slot, explain the actual sequence instead.
      const departures=line.matchAll(/(\d{1,2})\s*(?:[:：](\d{2})|[点时](?:\s*(\d{1,2})分?)?)\s*[^，,。；;：:\d\n]{0,10}(?:出发|离开)/gu);
      for(const [,hour,minute,spoken] of departures){
        const at=Number(hour)*60+Number(minute||spoken||0),slot=mealWindows.find(s=>at>=s.start&&at<s.end);
        if(slot)return '按这份预览，游览'+slot.after+'后先留出 '+slot.minutes+' 分钟吃'+slot.meal+'，用餐后再出发。选在下一站附近吃时，会把接驳排在用餐前并重算时刻。';
      }
      // A checked timetable establishes when to visit. Empirical claims about a site require a source of their own.
      const factual=/进食|投喂|喂食|动物活动|(?:清晨|早上|上午|午后|傍晚|夜间|动物|幼崽)[^。；]{0,15}(?:活跃|出没)|(?:开门|开馆|开园)(?:前|后|头|时)|(?:才|准时|每天)[^。；]{0,5}(?:开门|闭园|闭馆)/u;
      const sentences=line.match(/[^。；;]+[。；;]?/gu)||[];
      return sentences.filter(s=>!factual.test(s)||guideText.includes(s.trim().replace(/[。；;]$/u,''))).join('').replace(/[；;]$/u,'。');
    }).filter(line=>{
      const listedPrice=/^\s*[-*\d]/u.test(line)&&line.match(/人均\s*(?:约|参考价|价格)?\s*[¥￥]?\s*(\d+(?:\.\d+)?)\s*元/u);
      if(listedPrice&&mealCaps.length&&Number(listedPrice[1])>Math.max(...mealCaps))return false;
      return Array.from(line.matchAll(/(\d{1,2})[:：](\d{2})\s*[–—~～至到-]\s*(\d{1,2})[:：](\d{2})/gu)).every(([quote,sh,sm,eh,em])=>
        intervals.has((Number(sh)*60+Number(sm))+'-'+(Number(eh)*60+Number(em)))||admittedFacts.includes(quote));
    }):lines;
    let answer=checked.join('\n').replace(/\n{3,}/g,'\n\n').trim()||fallback;
    const exclusions=input.memory.items.filter(m=>m.active!==false&&m.key==='exclude_food');
    if(exclusions.length){
      const foodLines=answer.split('\n');
      const reminder='点单时向店员说明：'+exclusions.map(m=>m.original||m.text||String(m.value)).join('；')+'。具体菜品食材、做法和当日供应请店员确认。';
      const dietary=await run.model('dietary_claim_review',{question:input.question,traveler_constraints:exclusions.map(({original,text,value})=>({original,text,value})),
        traveler_history:input.memory.history.filter(m=>m.role==='user').slice(-6),lines:foodLines.map((text,i)=>({line:i+1,text})).filter(r=>r.text.trim())});
      for(const issue of dietary?.unsupported||[]){
        const at=issue.line-1;
        if(!Number.isInteger(at)||at<0||at>=foodLines.length||typeof issue.claim!=='string'||!issue.claim||!foodLines[at].includes(issue.claim))continue;
        foodLines[at]=reminder;
      }
      let previousText='';
      answer=foodLines.filter(line=>{if(!line.trim())return true;const repeated=line===reminder&&previousText===reminder;previousText=line;return !repeated;}).join('\n').replace(/\n{3,}/g,'\n\n');
    }
    return answer;
  }catch{run.signal.throwIfAborted();return fallback;}
}

export const conversationGraph = new StateGraph(Annotation.Root({
  decision: Annotation(), step: Annotation(), next: Annotation(), result: Annotation(),
}))
  .addNode('execute_tools', (state, config) => config.context.turn().round(state.decision, state.step))
  .addNode('coordinator', async (state, config) => ({
    decision: await config.context.turn().choose(), step: state.step + 1,
  }))
  .addNode('budget_reached', async (_, config) => ({ result: await config.context.turn().exhausted() }))
  .addEdge(START, 'execute_tools')
  .addConditionalEdges('execute_tools', s => s.next, { done: END, coordinator: 'coordinator', budget: 'budget_reached' })
  .addEdge('coordinator', 'execute_tools')
  .addEdge('budget_reached', END)
  .compile({ name: 'conversation_tools' });

export async function runConversation({discussionPreview=false,groundedLocalEdit=false,first,input,context,state,run,lookup,readPlace,workflow,preview,readBasis,checkpoint,fieldTool}){
  const modelLed=context.dialogue_policy==='jchen',maxSteps=modelLed?22:12;
  // A literal refusal is a write boundary, not an intent-classification step.
  const explicitNoEdit=context.outcome?.read_only||input.question.split(/[，,。；;！？!?\n]+/u).some(clause=>
    /^(?:请|先|这次|暂时)*(?:暂不|不要|别|不用|不必|先不|不需要)(?:先|再|实际|帮我|替我|直接|去)*(?:动|改|更改|调整|更新|修改|变更)(?:(?:我的|现有|原有|当天|今天)?(?:行程卡?|计划|日程|安排))?(?:了|哈)?$/u.test(clause.trim()));
  const availableTools=new Map(Object.entries(definitions).filter(([name])=>name!=='finish').map(([name,[description,schema]])=>[
    name,structuredTool(args=>execute(name,args),{name,description,schema}),
  ]));
  const history=[],results=[],memo=new Map(),issued=new Map(),editPermissions=new Map(),planningResponses=new Set(),failedCalls=new Map();
  const mentions=new Map(),readingSubjects=new WeakMap();
  const auxiliaryPlaces=new Map(),selectedCards=new Set(),identityReviews=new Map(),busySuppliers=new Set();
  let lastAuxiliary=null,lastIssue='',reviewedState=null;
  let askedForPlan=false,unresolvedPreview=false,attemptedPreview=false;
  const deliveredDays=new Set();
  let requestedStarts;
  const offered=state.pending?.status==='preview'?state.pending.proposal_id:null;
  if(modelLed&&offered)reviewedState=structuredClone({pending:state.pending,preview_stops:state.preview_stops,draft:state.draft});
  const namedPlaces=()=>{
    const all=new Map(Object.values(input.trip.place_refs).filter(p=>p.providerId).map(p=>[p.providerId,{...p,provider_id:p.providerId}]));
    for(const p of state.entities)all.set(p.provider_id,{...all.get(p.provider_id),...p});
    for(const [id,p] of auxiliaryPlaces)all.set(id,{...all.get(id),...p});
    return [...all.values()].map(p=>({...p,mention:mentions.get(p.provider_id)}));
  };
  const known=id=>auxiliaryPlaces.get(id)||state.entities.find(p=>p.provider_id===id)||state.discussion_days?.some(({plan})=>plan.visits.some(v=>v.place_id===id)||plan.schedule?.some(r=>r.options?.some(v=>v.place_id===id)))||Object.values(input.trip.place_refs).find(p=>p.providerId===id);
  function mapId(value){
    if(!value)return undefined;
    const stop=input.trip.activities.find(a=>a.id===value),id=input.trip.place_refs[stop?.place||value]?.providerId||value;
    if(known(id)||id===input.scope.place_id||id===input.selected_destination)return id;
    throw Error('找不到这个地点引用。请使用已知活动 ID、高德 ID，或用完整地点名查询。');
  }
  const changeRequested=context.outcome?.kind==='change';
  const informationOnly=['read','guide','previous'].includes(context.outcome?.kind);
  const missingPlan=()=>(changeRequested||isDraftPreviewRequest(input.question)||!informationOnly&&!results.some(r=>r.discussion_draft)&&results.some(r=>r.needs_itinerary))&&!results.some(r=>r.clarification||r.blocks?.some(b=>b.type==='proposal'))&&
    !unresolvedPreview;
  const planReminder='资料查询只是这一步的结果，旅客要求的行程还没有预览。请用 preview_changes 核算，或说明具体缺少的条件。';
  const finish=async(extra='',followUp=[],discussion,strict=true)=>{
    // Some compatible models return serialized tool delimiters in their final
    // text even though the API supplied no actual tool call. Keep the answer
    // assembled from the completed tools and discard that protocol fragment.
    extra=(extra||'').split(/<[|｜]{1,2}tool[▁_ ]calls?[▁_ ](?:begin|end)[|｜]{1,2}>/iu,1)[0]
      .replace(/<\/?(?:finish|message)>/giu,'').trim();
    const parts=results.filter(r=>r.answer);
    if(!parts.length&&!extra&&lastAuxiliary)parts.push(lastAuxiliary);
    if(attemptedPreview&&unresolvedPreview&&reviewedState){
      lastIssue||='这次修改还需要确定替换或新增的地点。';
      Object.assign(state,structuredClone(reviewedState));
    }
    const blockedPreview=(state.pending?.status==='conflict'||attemptedPreview&&unresolvedPreview)&&lastIssue&&!parts.some(r=>r.blocks?.some(b=>b.type==='proposal'));
    if(blockedPreview)extra='这次调整还没有可保存的预览。'+lastIssue+(state.pending?.status==='preview'?' 先前的有效预览仍保留。':'');
    const hasTable=/^\s*\|.+\|\s*\n\s*\|\s*:?-{3,}/mu.test(extra),hasProposal=parts.some(p=>p.blocks?.some(b=>b.type==='proposal'));
    const sections=modelLed&&strict&&hasTable&&!hasProposal&&!attemptedPreview&&!explicitNoEdit&&input.scope.type==='trip'
      ?discussionSections(extra,input.trip.days):[];
    const requested=referencedDiscussionDays(input.question,input.trip.days);
    const planningTurn=discussion||sections.length>1||/草案|行程|路线|安排|想去|想玩|(?:改|换|调|挪|移)(?:成|到|为)/u.test(input.question);
    if(sections.length&&planningTurn&&!informationOnly&&!isDraftPreviewRequest(input.question)&&!blockedPreview){
      const plans=[],missing=[];
      const available=[...auxiliaryPlaces.values(),...state.discussion_days?.flatMap(row=>row.pins)||[]];
      const targets=requested.length?sections.filter(s=>requested.includes(s.day)):sections;
      for(const section of targets){
        const seed=discussion?.day===section.day?{...discussion,visits:discussion.visits.filter(v=>known(v.place_id))}:{day:section.day,visits:[],meals:[]};
        // The explicitly dated table owns this revision. A prior day's POIs
        // can resolve names but cannot add stops to the latest table.
        const rows=discussionRows(section.text);
        const resolved=await locateDiscussionRows(section.text,seed,{lookup,readPlace,signal:run.signal,places:available});
        for(const p of resolved.places)auxiliaryPlaces.set(p.provider_id,p);
        if(!resolved.plan.schedule?.some(r=>r.place_id)){missing.push(section.day);continue;}
        if(rows.some(r=>r.name)&&resolved.plan.unmapped?.length)missing.push(section.day);
        validateDiscussionPlan(resolved.plan,known);
        plans.push(resolved);
      }
      if(plans.length||targets.length){
        const checked=await reviewConversationText(extra,parts,{...input,trip:context.trip},run,extra);
        for(const {plan,places} of plans){
          const changed=recordDiscussionPlan(state,plan,places);
          deliveredDays.add(plan.day);
          const pendingDays=state.pending?.days||(state.draft?[state.draft.day]:[]);
          if(changed&&state.pending?.status==='preview'&&pendingDays.includes(plan.day)){
            state.pending={...state.pending,status:'cancelled'};
            state.draft=null;delete state.preview_stops;delete state.preview_pins;
          }
        }
        const days=targets.map(s=>s.day);
        return {ok:true,answer:checked+(missing.length?'\n\n第 '+missing.join('、')+' 天仍有地点待核实。':'')+
          (offered&&state.pending?.status==='cancelled'?'\n\n旧预览对应的是修改前的安排。可以按这份草案生成新预览。':''),
        discussion_draft:true,sources:parts.flatMap(p=>p.sources||[]),blocks:[{type:'itinerary_draft',day:days[0],days}]};
      }
    }
    let located;
    const missingIdentity=discussion?.visits.some(v=>!known(v.place_id));
    if(modelLed&&hasTable&&(!discussion||missingIdentity)&&!hasProposal){
      const intended=requestsDiscussionDraft(input.question)||parts.some(p=>p.discussion_draft);
      const rows=discussionRows(extra);
      if(intended&&lookup&&rows.some(r=>r.name)){
        const name=discussionAnchor(extra,input.question);
        const anchor=name?await lookup(name).catch(()=>null):null;
        run.signal.throwIfAborted();
        const trusted=discussion?.visits.filter(v=>known(v.place_id))||[];
        const visit=anchor?.place;
        const seed={day:input.day,visits:trusted.length?trusted:visit?[{place_id:visit.provider_id,name:visit.name,minutes:60}]:[],meals:discussion?.meals||[]};
        const recovered=await locateDiscussionRows(extra,seed,{lookup,readPlace,signal:run.signal,
          places:[visit,...auxiliaryPlaces.values()].filter(Boolean)});
        if(recovered.plan.schedule?.some(row=>row.place_id)){
          located=recovered;discussion=recovered.plan;
          for(const p of located.places)auxiliaryPlaces.set(p.provider_id,p);
        }
      }
      if(!discussion&&!parts.some(p=>p.discussion_draft)){
        const purpose=await run.model('discussion_delivery_review',{question:input.question,history:input.memory.history.slice(-6),answer:extra});
        if(purpose?.day_plan)throw Error('这份回答重新编排了讨论用的一天。请同时用 finish.discussion_plan 记录正文选中的真实地点、对应分钟数和餐段，再交付；复用已有资料也需要核对同名地点，不覆盖原待接受预览。');
      }
    }
    if(modelLed&&discussion&&!hasProposal&&!parts.some(p=>p.discussion_draft))parts.push({ok:true,answer:'',sources:[],blocks:[{type:'itinerary_draft',day:discussion.day}],discussion_draft:true,draft_evidence:{reused_research:true}});
    if(modelLed&&extra&&!parts.length&&readPlace){
      const referenced=[...new Set([...extra.matchAll(/\[poi-([a-z0-9]{5,32})\]/gi)].map(m=>m[1]))].filter(known).slice(0,8);
      for(const id of referenced){
        try{const p=await readPlace(id);if(p?.provider_id===id){auxiliaryPlaces.set(id,p);selectedCards.add(id);}}catch{run.signal.throwIfAborted();}
      }
    }
    if(modelLed&&extra&&!parts.length&&selectedCards.size){
      const places=[...selectedCards].map(id=>auxiliaryPlaces.get(id)).filter(Boolean);
      if(places.length)parts.push({ok:true,answer:'',sources:places.map(p=>({id:'poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)})),blocks:[{type:'places',places}]});
    }
    if(!parts.length){
      if(modelLed&&extra&&input.memory.items.some(m=>m.active!==false&&m.key==='exclude_food'))extra=await reviewConversationText(extra,[],{...input,trip:context.trip},run,extra);
      return {ok:true,answer:normalizeResponseCitations(missingPlan()?(lastIssue||'尚未生成可接受的行程预览。请确认要调整的日期或站点。'):extra||lastIssue||'请告诉我想查看哪一站或怎样调整。'),blocks:[],sources:[]};
    }
    if(missingPlan())extra=lastIssue||'尚未生成可接受的行程预览，当前查询只完成了资料核对。';
    const activeDraft=modelLed&&!attemptedPreview&&parts.find(r=>r.discussion_draft&&r.draft_evidence);
    if(activeDraft){
      if(!strict)return {...activeDraft,answer:'已取得相关资料，但这轮尚未完成完整时间安排。可以继续讨论；正式行程保持原样。',blocks:activeDraft.blocks.filter(b=>b.type!=='places')};
      if(!extra||!/^\s*\|.+\|\s*\n\s*\|\s*:?-{3,}/mu.test(extra))throw Error('请由你综合已有资料，用 finish.message 交付完整 Markdown 时间表，列出建议起止、地点、停留和餐段。酒店未知只影响首段接驳，不阻止起草。');
      if(!discussion)throw Error('请在 finish.discussion_plan 记录选定主路线的真实地点 ID、建议分钟数及餐段；二选一只选一组。');
      validateDiscussionPlan(discussion,known);
      if(readPlace){
        const key=JSON.stringify(discussion.visits.map(v=>v.place_id));
        let issue=identityReviews.get(key);
        if(issue===undefined){
          const city=canonicalPlaceName(input.trip.city).replace(/市$/u,'');
          const localName=name=>{const value=canonicalPlaceName(name);return value.startsWith(city)?value.slice(city.length).replace(/^市/u,''):value;};
          const ids=new Set(discussion.visits.map(v=>v.place_id));
          const entities=[...new Map([...state.entities,...Object.values(input.trip.place_refs).map(p=>({provider_id:p.providerId,name:p.name}))].filter(p=>p.provider_id).map(p=>[p.provider_id,p])).values()];
          const ambiguous=entities.filter(p=>!ids.has(p.provider_id)&&discussion.visits.some(v=>localName(v.name)===localName(p.name))).slice(0,6);
          const places=(await Promise.all([...discussion.visits.map(v=>v.place_id),...ambiguous.map(p=>p.provider_id)].map(async id=>{
            try{return await readPlace(id);}catch{run.signal.throwIfAborted();return null;}
          }))).filter(Boolean);
          const selected=places.filter(p=>ids.has(p.provider_id));
          const distances=selected.flatMap((a,i)=>selected.slice(i+1).flatMap(b=>{
            const meters=metersBetween(a,b);return meters==null?[]:[{from:a.provider_id,to:b.provider_id,meters}];
          }));
          issue=null;
          if(ambiguous.length||distances.some(d=>d.meters>30000)){
            const review=await run.model('discussion_identity_review',{question:input.question,history:input.memory.history.slice(-6),visits:discussion.visits,
              places:places.map(p=>({id:p.provider_id,name:p.name,address:p.address,city:p.city,location:p.location})),distances});
            issue=review?.issues?.find(i=>ids.has(i.id)&&typeof i.reason==='string')||null;
          }
          identityReviews.set(key,issue);
        }
        if(issue)throw Error('讨论草案的同名地点或地理关系尚未核对：'+issue.reason+'。请选核实过的对应地点 ID 后重新 finish，不要把同市其他区县的同名地点当作所讨论的景区。');
      }
      const timings=[...extra.matchAll(/(\d{1,2}):(\d{2})\s*[–—~-]\s*(\d{1,2}):(\d{2})/gu)].map(m=>({start:Number(m[1])*60+Number(m[2]),end:Number(m[3])*60+Number(m[4])}));
      for(const meal of ['lunch','dinner']){
        const crosses=timings.some(t=>t.start<=(meal==='lunch'?720:1080))&&timings.some(t=>t.end>=(meal==='lunch'?840:1140));
        if(crosses&&!discussion.meals.some(m=>m.meal===meal))throw Error('完整草案还缺'+mealNames[meal]+'。请补进时间表和 discussion_plan.meals，未选店可以预留空档。');
      }
      extra=await reviewConversationText(extra,parts,{...input,trip:context.trip},run,extra);
      const enhanced=located||await locateDiscussionRows(extra,discussion,{lookup,readPlace,signal:run.signal,
        places:[...auxiliaryPlaces.values(),...parts.flatMap(r=>(r.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places))]});
      for(const place of enhanced.places)auxiliaryPlaces.set(place.provider_id,place);
      discussion=enhanced.plan;
      validateDiscussionPlan(discussion,known);
      recordDiscussionPlan(state,discussion,enhanced.places);
      if(discussion.unmapped?.length)extra+='\n\n暂未在地图上核实：'+discussion.unmapped.join('、')+'。';
      deliveredDays.add(discussion.day);
      if(followUp.length)extra+='\n\n'+followUp.map(q=>'- '+q).join('\n');
    }
    if(parts.length===1&&!missingPlan()&&!blockedPreview&&!parts[0].needs_itinerary){
      const only=parts[0];
      if(modelLed&&!only.discussion_draft&&!only.blocks?.some(b=>['route','proposal'].includes(b.type))&&
        (only.live_status||only.blocks?.some(b=>b.type==='guide_source')))
        return {...only,answer:withBookingEntries(only.answer,/门票|票价|票钱|购票|订票|选日|余票|多少钱|入场费/.test(input.question||'')?(only.booking_entries||[]):[])};
      if(only.discussion_draft&&!(modelLed&&only.draft_evidence))return {...only,answer:only.answer+(followUp.length?'\n\n'+followUp.map(q=>'- '+q).join('\n'):'')};
      // A reviewed standalone answer owns its prose and its source IDs.
      if((!extra||extra.trim()===only.answer.trim()||(!modelLed&&!only.blocks?.some(b=>['route','proposal'].includes(b.type))&&
          (only.sources?.length||only.blocks?.some(b=>['guide_source','venue_source','supplier_advice'].includes(b.type)))))&&
          !(modelLed&&only.blocks?.some(b=>b.type==='proposal')))return only;
    }
    const last=parts.at(-1);
    const previewPart=parts.find(p=>p.blocks?.some(b=>b.type==='proposal'));
    const venueParts=parts.filter(p=>p.blocks?.some(b=>b.type==='venue_source'));
    const separateAnswers=informationOnly&&parts.length>1&&parts.every(p=>(p.sources?.length||p.blocks?.some(b=>['guide_source','venue_source'].includes(b.type)))&&
      !p.blocks?.some(b=>['route','proposal'].includes(b.type)));
    if(separateAnswers)extra='';
    else if(!activeDraft&&(previewPart||venueParts.length||modelLed&&parts.some(p=>p.sources?.length))&&!missingPlan()&&!blockedPreview){
      const fallback=previewPart?.answer||parts.findLast(p=>p.sources?.length)?.answer||venueParts.map(p=>p.answer).join('\n\n');
      if(extra?.trim())extra=await reviewConversationText(extra,parts,{...input,trip:context.trip||input.trip},run,fallback);
      else if(!previewPart&&venueParts.length===parts.length)extra=fallback;
    }
    // Sources use per-workflow IDs. Keep each citation attached to its original answer.
    const sources=[],blocks=[],texts=[],evidence=[];
    for(const [index,part] of parts.entries()){
      const supporting=!separateAnswers&&(part.needs_itinerary||parts.length>1||!!extra)&&part.blocks?.some(b=>['venue_source','guide_source'].includes(b.type));
      const hasCardSummary=extra&&part.blocks?.some(b=>b.type==='route'||b.type==='proposal');
      let answer=supporting||hasCardSummary||modelLed&&extra?'':part.answer;
      const names=new Map();
      for(const source of part.sources||[]){
        const old=sources.find(s=>s.id===source.id);
        if(old&&JSON.stringify(old)!==JSON.stringify(source))names.set(source.id,'step'+(index+1)+'-'+source.id);
        if(!old||names.has(source.id))sources.push(names.has(source.id)?{...source,id:names.get(source.id)}:source);
      }
      for(const [old,id] of names)answer=answer.replaceAll('['+old+']','['+id+']');
      const subject=separateAnswers&&readingSubjects.get(part);
      texts.push(subject&&answer?'### '+subject+'\n\n'+answer:answer);
      blocks.push(...(part.blocks||[]).map(b=>supporting&&['venue_source','guide_source'].includes(b.type)?{...b,supporting:true}:b));evidence.push(...(part.route_evidence||[]));
    }
    let answer=[...texts,extra].filter(Boolean).join('\n\n');
    if(modelLed&&previewPart?.blocks.find(b=>b.type==='proposal')?.proposal.after?.length){
      const {proposal}=previewPart.blocks.find(b=>b.type==='proposal');
      const table=previewTimetable(proposal);
      const markdownTable=/^\s*\|[^\n]+\|\s*\n\s*\|\s*:?-{3,}[^\n]*\n(?:\s*\|[^\n]*\|\s*(?:\n|$))*/mu;
      const pendingMeal=proposal.next?.activities?.some(a=>a.pending_place&&proposal.after.some(row=>row.id===a.id));
      answer=markdownTable.test(answer)?answer.replace(markdownTable,table+'\n'):table+'\n\n'+(extra||
        ('接受后会保存到行程。'+(pendingMeal?'选定餐馆后会重算相关接驳。':'')));
    }
    // 购票入口只在本轮与票价/购票相关时追加，营业时间、攻略等轮次不附票价入口（诊断: 免费街区营业查询末尾附票价说明）。
    const wantsTicket=/门票|票价|票钱|购票|订票|选日|余票|多少钱|入场费/.test(input.question||'');
    const booking_entries=wantsTicket?[...new Map(parts.flatMap(p=>p.booking_entries||[]).map(e=>[e.url,e])).values()]:[];
    const live_lookups=parts.flatMap(p=>p.live_lookups||p.live_status&&[p.live_status]||[]);
    return {...last,...(activeDraft&&{discussion_draft:true}),...(followUp.length&&{suggestions:followUp}),answer:withBookingEntries(normalizeResponseCitations(answer,sources),booking_entries),sources,blocks,route_evidence:evidence,booking_entries,
      ...(live_lookups.length&&{live_lookups,live_status:live_lookups.at(-1)})};
  };
  async function execute(name,args){
    if(name==='get_live_travel_info'){
      const plan={intent:'place',anchor:args.name,city:args.city||input.trip.city,topics:args.topics,answer_kind:'policy',check_inventory:args.check_inventory===true,
        research_needs:args.topics.map(topic=>({topic,entity:args.name,terms:args.question||input.question}))};
      const result=await run.withSupplementBudget(()=>workflow(plan,{question:args.question||input.question,deliver:false,
        liveLookup:{date:args.date||null,topics:args.topics}}));
      if(result)readingSubjects.set(result,args.name);
      return {result};
    }
    if(name==='read_trip')return {observation:{trip:{...context.trip,activities:context.trip.activities.filter(a=>!args.day||a.day===args.day)},preferences:context.memory.items,state}};
    if(name==='ask_preferences')return {result:{ok:true,answer:args.question+(args.choices?.length?'\n\n'+args.choices.map((v,i)=>(i+1)+'. '+v).join('\n'):''),
      clarification:{topics:args.topics,choices:args.choices||[]},blocks:[],sources:[]}};
    if(name==='create_itinerary_draft'){
      const result=await workflow({intent:'draft',day:args.day||input.day,itinerary_style:'detailed'},
        {question:args.question||input.question,deliver:false,draftEvidenceOnly:modelLed});
      return {result:{...result,discussion_draft:true,blocks:[{type:'itinerary_draft',day:args.day||input.day},...(result.blocks||[])]}};
    }
    if(name==='use_previous_guide'){
      if(!context.previous_guide_available)throw Error('本段对话暂时没有可用的已审攻略，请围绕实际问题选择资料工具。');
      return {result:await workflow({intent:'place',day:input.day,use_previous_guide:true},{deliver:true})};
    }
    if(name==='accept_preview'){
      if(context.outcome?.departure)throw Error('先预览这次更改的出发时间，再接受新方案。');
      if(!offered||args.proposal_id!==offered||state.pending?.proposal_id!==offered||state.pending.status!=='preview')
        throw Error('请选择本段对话最新展示的预览。');
      // Only a standalone assent may request a write. Questions, conditions and new edits keep their preview.
      const words=input.question.trim();
      if(!asksToAcceptPreview(words)){
        const consent=await run.model('confirm_itinerary_write',{message:words,preview:state.preview_stops,history:input.memory.history.slice(-3)});
        if(consent?.decision!=='accept_current'||consent.quote!==words)
          throw Error('这条消息还不能直接确认原样保存。请处理其中的新条件，或指向已有的接受按钮。');
      }
      return {result:{ok:true,answer:'正在核对并保存刚才的方案。',accept_preview:offered,blocks:[],sources:[]}};
    }
    if(name==='cancel_draft'){
      if(!state.pending||['cancelled','accepted'].includes(state.pending.status))return {result:{ok:true,answer:'当前没有待取消的调整。',blocks:[],sources:[]}};
      state.pending={...state.pending,status:'cancelled'};state.draft=null;
      delete state.preview_stops;
      return {result:{ok:true,answer:'已取消这份草案，正式行程保持原样。',blocks:[],sources:[]}};
    }
    if(name==='find_place'){
      const saved=[...state.entities,...Object.values(input.trip.place_refs).map(p=>({provider_id:p.providerId,name:p.name}))].filter(p=>p.provider_id&&p.name===args.name);
      const ids=[...new Set(saved.map(p=>p.provider_id))];
      if(ids.length===1&&!args.deliver)return {observation:{candidates:[{id:ids[0],name:args.name}]}};
      const found=await lookup(args.name),candidates=found.place?[found.place]:found.candidates||[];
      if(found.place)mentions.set(found.place.provider_id,args.name);
      return {result:{ok:true,answer:candidates.length?'已找到'+args.name+'的地点资料。':'这次没有找到可确认的地点。',blocks:candidates.length?[{type:'places',places:candidates}]:[],sources:[]},auxiliary:modelLed||!args.deliver};
    }
    if(name==='show_places'){
      const places=await Promise.all(args.place_ids.map(async id=>{
        let place=auxiliaryPlaces.get(id)||results.flatMap(r=>r.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places).find(p=>p.provider_id===id);
        if(!place&&known(id)&&readPlace){place=await readPlace(id);if(place?.provider_id===id)auxiliaryPlaces.set(id,place);else place=null;}
        return place;
      }));
      if(places.some(p=>!p))throw Error('只能展示本轮实际查到的候选 ID。请先 find_place 或 consult_travel。');
      for(const p of places)selectedCards.add(p.provider_id);
      return {observation:{shown:places.map(p=>({id:p.provider_id,name:p.name,address:p.address,average_spend:p.average_spend,tags:p.tags,citation:'[poi-'+p.provider_id+']'})),
        evidence_boundary:'高德标签只是菜品线索，不保证当前菜单；人均只是参考。不复用历史助手新增的忌口。'}};
    }
    if(name==='preview_changes'){
      attemptedPreview=true;unresolvedPreview=true;
      let edit=patch.parse(Object.fromEntries(Object.entries(args).filter(([key])=>!['deliver','rebase','departure'].includes(key))));
      const explicitDays=referencedDiscussionDays(input.question,input.trip.days,{includeUnavailable:true});
      if(modelLed&&input.scope.type==='trip'&&explicitDays.length===1&&edit.day!==explicitDays[0]&&!args.departure)
        throw Error('本轮指的是第 '+explicitDays[0]+' 天，请核对日期和活动。');
      if(modelLed&&state.draft&&edit.reset&&!/重新开始|从头|重新做|放弃|清空|推倒重来/u.test(input.question))delete edit.reset;
      const datedDiscussion=state.discussion_days?.find(row=>row.plan.day===edit.day)?.plan||state.discussion_plan;
      if(modelLed&&requestsParkPlacement(input.question))edit=inheritParkTimes(datedDiscussion,edit,input.trip);
      const mealFollowup=/夜宵|宵夜|午餐|午饭|晚餐|晚饭/u.test(input.question)&&edit.changes.length>0&&edit.changes.every(c=>c.meal);
      const canInherit=!state.draft&&(!state.pending||['cancelled','accepted'].includes(state.pending.status));
      const inherited=modelLed&&canInherit&&!edit.reset&&(mealFollowup||isDraftPreviewRequest(input.question)&&
        !/换成|改成|不去|移除|只保留|重新排序/u.test(input.question))&&inheritDiscussionSchedule(datedDiscussion,edit,input.trip);
      const usedDiscussion=inherited&&inherited!==edit;
      if(usedDiscussion)edit=inherited;
      // A venue-free add with a meal is a reservation, not an unresolved POI.
      for(const change of edit.changes)if(change.action==='add'&&change.meal&&!change.new_place_id)change.action='reserve';
      let base=state.draft;
      const priorPlan=!base&&state.preview_stops?.length&&['preview','stale'].includes(state.pending?.status)&&state.pending.operation!=='local';
      const basisId=!edit.reset&&(base?.basis_id||(priorPlan&&state.pending.proposal_id));
      const basis=basisId?await readBasis(basisId,issued.get(basisId)):null,trip=basis?.next||input.trip;
      if(basis&&!(basis.scope_days||[basis.day]).includes(edit.day))throw Error('这一天在上一份预览的范围之外，请确认要单独开始调整');
      if(base&&state.pending?.status==='stale'&&!edit.reset){
        if(!args.rebase)throw Error('正式行程或偏好已更新，请确认要按新条件重算草案');
        base=rebaseLocalDraft(base,trip);
      }
      // Departure clocks are grounded in the traveler's own sentence, so every
      // dialogue policy resolves them; the model-led turn outcome is a hint,
      // not the only source of authority to edit a day start.
      const departure=context.outcome?.departure||resolveDeparture(args.departure,input,edit.day,
        input.question.split(/[，,。；;！？!?\n]+/u).map(v=>v.trim()).filter(Boolean));
      if(departure?.clarify)throw Error('上文存在多个出发时刻，请只确认实际采用的一个。');
      if(args.departure&&!departure)throw Error('这段引用没有要求更改当天出发时间，请保留预约或用餐钟点，修正相应改动。');
      if(departure){
        if(basis&&departure.days.some(d=>!(basis.scope_days||[basis.day]).includes(d)))throw Error('出发日期超出了上一份预览的范围，请单独调整。');
        // A retry of the same tool call must not apply a relative interval twice.
        const signature=JSON.stringify(departure);
        if(requestedStarts?.signature!==signature)requestedStarts={signature,rows:departure.days.map(day=>{
          const agreed=!edit.reset&&base?.day_starts?.find(s=>s.day===day);
          const start=departure.minutes??((agreed?agreed.start:trip.days[day-1].start)+departure.shift);
          if(start<0||start>=1440)throw Error('调整后会跨到另一天，请指定当天的出发时间。');
          return {day,start};
        })};
        edit.day_starts=requestedStarts.rows;
      }else if(edit.day_starts?.some(s=>edit.reset||!base?.day_starts?.some(old=>old.day===s.day&&old.start===s.start))){
        throw Error('请核对旅客本轮要求更改的出发日期和钟点。其他时段不能作为每天的出发时间。');
      }
      if(!basis&&!base&&edit.day===context.outcome?.day&&context.visit_estimates?.length){
        for(const estimate of context.visit_estimates){
          if(edit.keep_activity_ids?.includes(estimate.id)||edit.scope_activity_ids&&!edit.scope_activity_ids.includes(estimate.id))continue;
          const existing=edit.changes.find(c=>c.activity_id===estimate.id);
          if(!existing)edit.changes.push({action:'update',activity_id:estimate.id,minutes:estimate.minutes,estimated:true});
          else if(existing.action==='update'&&(existing.estimated||existing.minutes==null)){
            existing.minutes=estimate.minutes;existing.estimated=true;
          }
        }
      }
      const draft=mergeLocalDraft(base,edit,trip);
      for(const change of draft.changes)if(change.action==='add'&&change.meal&&!change.new_place_id)change.action='reserve';
      const visitGoal=requestedVisitGoal({...input,trip});
      if(visitGoal)draft.visit_goal=visitGoal;
      if(basis)draft.basis_id=basis.id;
      if(state.pending?.status==='preview'&&JSON.stringify(draft)===JSON.stringify(base)){
        const current=results.find(r=>r.blocks?.some(b=>b.proposal?.id===state.pending.proposal_id));
        if(current)return {result:current};
      }
      if(!basis&&!draft.changes.length&&!draft.order?.length&&!draft.day_starts?.length&&base){
        state.pending={...state.pending,status:'cancelled'};state.draft=null;
        return {result:{ok:true,answer:'草案中的调整已全部移除，正式行程保持原样。',blocks:[],sources:[]}};
      }
      for(const change of edit.changes)if(change.venue||change.venue_id)throw Error('只有已核对园内归属的地点可写入休息时间。请先预留园内休息，店名作为备选。');
      if(readPlace&&trip.activities.some(a=>a.day===draft.day&&a.pending_place))for(const c of edit.changes){
        if(c.action!=='add'||c.meal||!c.new_place_id||auxiliaryPlaces.has(c.new_place_id))continue;
        const record=await readPlace(c.new_place_id);if(record?.provider_id===c.new_place_id)auxiliaryPlaces.set(c.new_place_id,record);
      }
      await confirmMealChanges(trip,draft,edit,input,run,editPermissions,namedPlaces());
      for(const c of draft.changes)if(c.new_place_id&&!known(c.new_place_id))throw Error('请从已展示的候选或正式行程中选择地点，或先查询地点 ID');
      await confirmVisitRemovals(trip,draft,input,run,editPermissions);
      const previous=state.draft;
      if(draft.changes.some(c=>['replace','add'].includes(c.action)&&!c.new_place_id)){
        state.draft=draft;
        state.pending={status:'awaiting_place',operation:'local',base_version:input.trip.version,memory_revision:input.memory.revision};
        delete state.preview_stops;
        if(!reviewedState)checkpoint?.(structuredClone(state));
        return {result:{ok:true,answer:'已保留这几项修改，还需要确定要换入或新增的地点。',sources:[],blocks:[]},auxiliary:!args.deliver};
      }
      const result=await preview(draft,edit,previous,basis);
      if(usedDiscussion&&datedDiscussion?.unmapped?.length&&result.blocks.some(b=>b.type==='proposal')){
        result.answer+='\n\n位置尚未核实，这次暂未排入：'+datedDiscussion.unmapped.join('、')+'。';
      }
      const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
      if(modelLed&&proposal){
        if(proposal.after?.length>=2){
          const verdict=await run.model('itinerary_choice_review',{question:input.question,history:input.memory.history,current:context.trip,discussion:state.discussion_plan,
            proposed:proposal.after.map(({id,name,day,time,start,end,breaks,within_parent,parent_activity_id})=>({id,name,day,time,start,end,breaks,within_parent,parent_activity_id}))});
          const issue=verdict?.issues?.find(e=>typeof e.quote==='string'&&input.question.includes(e.quote));
          if(issue)throw Error('实际预览还未满足本轮要求：'+issue.reason+'。请修正已委托的取舍或时段后重算；未被用户锁定的建议停留可以调整，不要直接交付不符合要求的预览。');
        }
        const startsEmpty=!trip.activities.some(a=>a.day===draft.day);
        const addedVisits=draft.changes.filter(c=>c.action==='add'&&!c.meal&&c.new_place_id).length;
        const missing=startsEmpty||addedVisits>=2?missingPreviewMeals(proposal):[];
        if(missing.length){
          const exemptions=await run.model('meal_coverage_exception',{question:input.question,history:input.memory.history,missing,official:context.trip});
          const words=[input.question,...input.memory.history.filter(m=>m.role==='user').map(m=>m.content)];
          const authorized=missing.every(m=>exemptions?.exceptions?.some(e=>e.day===m.day&&e.meal===m.meal&&e.quote&&words.some(w=>w.includes(e.quote))));
          if(!authorized)throw Error('这份跨用餐时段的预览遗漏了'+missing.map(m=>'第'+m.day+'天'+mealNames[m.meal]).join('、')+'。请在同一草案添加 reserve 餐段并重算；无需先选餐馆。');
        }
      }
      if(context.duration_sources&&result.blocks.some(b=>b.type==='proposal'))result.sources=[...(result.sources||[]),...context.duration_sources];
      if(basis&&result.blocks.some(b=>b.type==='proposal'))result.planning_basis=basis;
      if(!proposal)return {result,conflict:true};
      state.draft=draft;
      return {result};
    }
    if(['get_weather','search_nearby_location','route_from_location'].includes(name)){
      if(name==='search_nearby_location'&&input.scope.type==='place'&&input.scope.name&&!/我(?:现在|当前)?(?:的)?(?:位置|附近)|当前(?:位置|定位)|现在位置|定位|我(?:现在)?(?:在|这)[^，。]{0,20}附近/u.test(input.question))
        throw Error('本轮有明确讨论地点 '+input.scope.name+'。“附近”以该地点为锚点，用 consult_travel(scope=nearby,anchor=该名称)；只有明确个人位置才需要 GPS。');
      return {result:await fieldTool(name,args)};
    }
    if(name==='route_between'){
      const plan={intent:'navigate',day:args.day||input.day,origin:args.origin,destination:args.destination,mode:args.mode||'auto'};
      const result=await workflow(plan,{origin:mapId(args.origin_id),destination:mapId(args.destination_id),deliver:args.deliver});
      return {result,auxiliary:!args.deliver&&!result.sources?.length&&!result.blocks?.length};
    }
    if(name==='plan_itinerary'){
      const day=args.day||input.day;
      if(args.operation==='multi_day'&&input.trip.days.length<2)
        throw Error('当前行程只有一天，不适用跨日分配。请继续完成用户的单日目标：条件不足时用 ask_preferences 询问兴趣或节奏，已有方向或已委托你决定时查地点并用 preview_changes 生成同日预览。不要要求游客增加日期。');
      if(context.outcome?.departure&&args.operation!=='transport_advice')throw Error('请用 preview_changes 把出发时间和本轮其他改动合并核算。');
      if(context.visit_estimates?.length&&['reorder','transport'].includes(args.operation))
        throw Error('已核到逐站适宜时长。请在 preview_changes 中把本轮明确要求的时长、顺序与其他改动合并核算。');
      if(['reorder','transport'].includes(args.operation)){
        // A pure reorder cannot create the meal blocks a traveler also asked to schedule.
        const patch={day,changes:[]};
        await confirmMealChanges(input.trip,patch,patch,input,run,editPermissions,namedPlaces()).catch(error=>{
          throw Error(error.message+' 同日改站、留餐和排序请用 preview_changes 一起核算。');
        });
      }
      return {result:await workflow({...args.conditions,intent:'optimize',operation:args.operation,day},{deliver:args.deliver})};
    }
    // A generated sub-question is not new traveler authority. In particular,
    // never divide a daily per-person Trip budget into an invented meal cap.
    if(results.some(r=>r.discussion_draft)&&args.plan?.intent==='discover'&&!args.plan.map_fallback){
      const provider=args.plan.kinds?.includes('hotel')?'flyai':args.plan.kinds?.some(k=>['restaurant','food','tea','cafe'].includes(k))?'meituan':null;
      if(busySuppliers.has(provider))throw Error('这条推荐来源本轮已明确繁忙，不要换锚点继续重复查询。先用已知景点完成讨论时间表和用餐空档，门店可稍后再选；确需地图降级时明确 map_fallback。');
    }
    const utterances=[input.question,...input.memory.history.filter(m=>m.role==='user').map(m=>m.content)];
    const amounts=new Set(budgetNumbers(utterances).map(n=>n.value));
    for(const item of input.memory.items.filter(m=>m.active!==false&&['dining_budget','hotel_budget'].includes(m.key)&&m.amount_scope!=='group'))if(Number.isFinite(Number(item.value)))amounts.add(Number(item.value));
    if(input.trip.meal_budget_per_person!=null)amounts.add(input.trip.meal_budget_per_person);
    const quoted=[...(args.question||'').matchAll(/(?:[¥￥]\s*)?(\d+(?:\.\d+)?)\s*(?:元|块)/gu)].map(m=>Number(m[1]));
    if(args.plan?.budget!=null)quoted.push(args.plan.budget);
    if(modelLed&&args.plan?.intent==='discover'&&quoted.some(n=>!amounts.has(n)))throw Error('资料子问题增加了旅客原话和有效餐宿偏好里没有的金额限制。请移除擅自推算的预算；Trip 的全天预算不等于每餐上限，也不能按同行人数再次均分。');
    const place=mapId(args.place_id);
    const consult=()=>workflow(args.plan,{place,question:args.question,deliver:args.deliver});
    const result=await (args.deliver?consult():run.withSupplementBudget(consult));
    const mapped=result?.sources?.find(s=>s.id==='amap-place'&&s.label?.endsWith(' · 高德地图'));
    const subject=(place&&known(place)?.name)||mapped?.label.slice(0,-' · 高德地图'.length)||args.plan.visitor?.place||args.plan.anchor;
    if(result&&subject)readingSubjects.set(result,subject);
    return {result,auxiliary:!args.deliver&&!result.sources?.length&&!result.blocks?.length};
  }
  const done = result => ({ next: 'done', result });
  async function round(decision, step) {
    const {message}=decision,calls=message.tool_calls||[];
    if(!calls.length){
      if(!missingPlan()||askedForPlan){
        try{return done(await finish(message.content));}catch(error){lastIssue=error.message;history.push(message,{role:'user',content:error.message});return {next:step<maxSteps-1?'coordinator':'budget'};}
      }
      askedForPlan=true;
      history.push(message,{role:'user',content:planReminder});
      return { next: step < maxSteps-1 ? 'coordinator' : 'budget' };
    }
    if(calls.length>8)throw Error('单轮计划包含过多工具调用');
    history.push(message);
    for(const call of calls){
      const name=call.function?.name;
      let output,terminal=false,conflict,callKey;
      try{
        if(!Object.hasOwn(definitions,name))throw Error('未知工具');
        const args=definitions[name][1].parse(JSON.parse(call.function.arguments||'{}'));
        if(explicitNoEdit&&['preview_changes','plan_itinerary','accept_preview','cancel_draft'].includes(name)&&args.operation!=='transport_advice')
          throw Error('本轮是咨询，请保留行程和待接受的草案。');
        if(name==='finish'){
          if(missingPlan()&&!askedForPlan){askedForPlan=true;throw Error(planReminder);}
          run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:'ok',terminal:true});
          return done(await finish(args.message,args.follow_up,args.discussion_plan));
        }
        const readOnly=['create_itinerary_draft','get_weather','search_nearby_location','route_from_location','get_live_travel_info','consult_travel','route_between','find_place'].includes(name);
        const query={...args};if(name!=='find_place')delete query.deliver;
        const key=JSON.stringify([name,query]);
        callKey=key;
        if((failedCalls.get(key)||0)>=2)throw Object.assign(Error('相同参数已核对两次仍未通过，不能继续重复这一尝试。'+lastIssue),{code:'REPEATED_TOOL_FAILURE'});
        if(readOnly&&memo.has(key)){
          const hit=memo.get(key);output=hit.output;
          terminal=!modelLed&&hit.deliverable&&call===calls.at(-1)&&(args.deliver===true||calls.length===1&&results.length===1&&!missingPlan());
        }
        else{
          const {result,observation,auxiliary,conflict:needsCorrection}=await availableTools.get(name).invoke(args,{signal:run.signal});
          // The traveler specified this exact departure. Moving another stop or
          // trying the same clock again cannot resolve a collision with a booking.
          if(needsCorrection&&context.outcome?.departure?.only){
            state.draft=null;
            state.pending={status:'conflict',operation:'local',base_version:input.trip.version,memory_revision:input.memory.revision};
            delete state.preview_stops;delete state.preview_pins;
            checkpoint?.(structuredClone(state));
            run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:'conflict',terminal:true});
            return done(result);
          }
          if(name==='preview_changes')unresolvedPreview=needsCorrection||state.pending?.status==='awaiting_place';
          if(discussionPreview&&name==='preview_changes'&&!result?.blocks?.some(b=>b.type==='proposal')){
            return done({...result,answer:'这份草案还不能生成可保存的预览。'+(result?.answer||'请核对需要调整的项目。')});
          }
          // An optional location lookup cannot discard an already prepared
          // preview or dining candidates. Return its limitation to the main
          // agent so it can finish using the known itinerary anchor.
          if(result?.needs_location&&!results.length)return done(result);
          if(result){
            for(const b of result.blocks||[])if(b.type==='venue_source'&&b.status==='unavailable'&&b.reason==='upstream_busy')busySuppliers.add(b.provider);
            if(args.deliver&&['find_place','route_between'].includes(name)&&!results.some(r=>r.blocks?.some(b=>b.type==='proposal'))){
              const verdict=await run.model('lookup_delivery',{question:input.question,history:input.memory.history.slice(-3),tool:name});
              if(verdict?.needs_itinerary&&verdict.quote?.trim()&&input.question.includes(verdict.quote)){
                result.needs_itinerary=true;
                planningResponses.add(result);
              }
            }
            observeResult(state,result,input,{shown:!auxiliary});
            const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
            if(proposal){
              lastIssue='';
              reviewedState=structuredClone({pending:state.pending,preview_stops:state.preview_stops,draft:state.draft});
              if(name==='preview_changes')checkpoint?.(structuredClone(state));
            }
            if(proposal&&proposal.operation!=='local')issued.set(proposal.id,proposal);
            if(name==='cancel_draft'||name==='preview_changes'&&state.pending?.status==='cancelled')reviewedState=null;
            if(proposal||name==='cancel_draft'||name==='preview_changes'&&!reviewedState){
              for(let i=results.length-1;i>=0;i--)if(results[i].blocks?.some(b=>b.type==='proposal')||proposal&&planningResponses.has(results[i]))results.splice(i,1);
            }
            if(name==='plan_itinerary'&&args.operation!=='transport_advice')planningResponses.add(result);
            if(needsCorrection){
              conflict=result.answer;lastIssue=conflict;
              // Trying another arrangement within this turn cannot revoke the already
              // reviewed option for the same request. A later user turn starts fresh.
              if(reviewedState){Object.assign(state,structuredClone(reviewedState));checkpoint?.(structuredClone(state));}
            }
            else if(!auxiliary||args.deliver){
              results.push(result);
            }else{
              lastAuxiliary=result;
              if(name==='find_place')for(const block of result.blocks||[])if(block.type==='places')
                for(const place of block.places)auxiliaryPlaces.set(place.provider_id,place);
            }
            if(groundedLocalEdit&&name==='preview_changes'&&proposal){
              run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:'ok',terminal:true});
              return done(await finish());
            }
          }
          output=observation||compactResult(result);
          if(result?.draft_evidence)output={...output,draft_evidence:result.draft_evidence,sources:result.sources,
            next_action:'研究已完成。由你基于当前真实 Trip 综合 Markdown 时间表与餐段，使用 finish.message + discussion_plan 交付，不照抄平台原文，不要求酒店作为起草前提。'};
          if(needsCorrection&&reviewedState)output.next_action='这次试算有冲突。同一轮先前已核准的预览仍可接受。以该预览的实际时间表解释安排。';
          if(result?.needs_itinerary&&results.some(r=>r.blocks?.some(b=>b.type==='proposal')))
            output.next_action='整日预览已核算。用已审门店和预览中的餐段回答，门店位置有别时说明怎样接驳。选店前不要改已核算的时间。';
          const explainMeals=name==='preview_changes'&&result?.blocks.some(b=>b.proposal?.after.some(a=>a.breaks?.length))&&
            results.some(r=>r.blocks?.some(b=>b.type==='venue_source'));
          if(explainMeals)output.next_action='时间表和餐馆资料都已就绪。请用 finish 说明各站建议停留、实际接驳，以及已预留的餐段适合在哪一站附近解决。用餐时段以 timetable 为准。';
          if(result&&auxiliary&&name==='preview_changes')output.pending=state.pending;
          if(readOnly)memo.set(key,{output,deliverable:!!result&&!auxiliary&&!result.needs_itinerary});
          terminal=!!result?.accept_preview||!needsCorrection&&!result?.needs_itinerary&&!explainMeals&&(['use_previous_guide','ask_preferences'].includes(name)||!modelLed&&args.deliver===true)&&!!result&&call===calls.at(-1);
        }
        run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:conflict?'conflict':'ok',...(conflict&&{reason:conflict.slice(0,160)}),terminal});
      }catch(error){
        run.signal.throwIfAborted();
        if(error.code==='REPEATED_TOOL_FAILURE'){
          run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:'stopped',code:error.code});
          return done(await finish('这项修改还没有完成，已保留讨论内容，正式行程没有改变。'+lastIssue));
        }
        if(callKey)failedCalls.set(callKey,(failedCalls.get(callKey)||0)+1);
        if(error.code?.includes('BUDGET')){
          if(results.length||lastAuxiliary)return done(await finish('',[],undefined,false));
          throw error;
        }
        const fields=error instanceof z.ZodError?error.issues.map(i=>i.path.join('.')):undefined;
        output={error:fields?'参数无效：'+error.issues.map(i=>i.path.join('.')+' '+i.message).join('、'):error.message};
        if(error.code!=='SUPPLEMENT_LIMIT'||!lastIssue)lastIssue=output.error;
        run.trace.push({stage:'conversation_tool',tool:name,step:step+1,status:'error',fields,...(error.code&&{code:error.code}),...(!fields&&{reason:output.error.slice(0,160)})});
        if(name==='preview_changes'&&modelLed&&reviewedState)Object.assign(state,structuredClone(reviewedState));
        if(name==='preview_changes'&&(discussionPreview||context.outcome?.departure?.only))return done({ok:true,answer:lastIssue,blocks:[],sources:[]});
      }
      if(terminal&&!missingPlan())return done(await finish());
      if(terminal&&missingPlan())output={...output,next_action:planReminder};
      history.push({role:'tool',tool_call_id:call.id,content:JSON.stringify(output)});
    }
    // A tool round can involve expert or review model calls as well. Reserve one final response.
    const exhausted = step >= maxSteps-1 || run.usage.model_calls >= run.limits.models || run.usage.input_tokens + run.usage.output_tokens >= run.limits.tokens;
    return { next: exhausted ? 'budget' : 'coordinator' };
  }
  async function exhausted() {
    if(state.pending?.status==='preview'&&results.some(r=>r.blocks?.some(b=>b.proposal?.id===state.pending.proposal_id)))return finish();
    if(results.length&&!attemptedPreview&&!results.some(r=>r.discussion_draft))return finish('',[],undefined,false);
    return finish('这轮核对尚未全部完成。'+(lastIssue||'可以接着核对余下的安排。'),[],undefined,false);
  }
  const turn = { round, exhausted, choose: () => run.model(modelLed?'jchen_conversation':'conversation_turn', context, {tools, history}) };
  const final = await conversationGraph.invoke({ decision:first, step:0 }, {
    context:{turn:()=>turn}, signal:run.signal, recursionLimit:maxSteps*2+4,
  });
  const result=final.result;
  const deliveredPlans=result.discussion_draft?(state.discussion_days||[]).filter(row=>deliveredDays.has(row.plan.day)):[];
  const discussionPlaceIds=deliveredPlans.flatMap(({plan})=>[...plan.visits.map(v=>v.place_id),
    ...(plan.schedule||[]).flatMap(r=>(r.options||[]).map(p=>p.place_id))]);
  if(modelLed&&(selectedCards.size||result.discussion_draft)&&!result.blocks?.some(b=>b.type==='proposal')){
    const selection=result.discussion_draft?new Set(discussionPlaceIds):selectedCards;
    const all=(result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
    const places=[...selection].map(id=>all.find(p=>p.provider_id===id)).filter(Boolean);
    result.blocks=(result.blocks||[]).filter(b=>b.type!=='places');
    if(places.length)result.blocks.push({type:'places',places});
  }
  const hasPreview=result.blocks?.some(b=>b.type==='proposal');
  if(hasPreview)result.blocks=result.blocks.filter(b=>b.type!=='places');
  const visible=new Set((result.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places.map(p=>p.provider_id)));
  const picked=modelLed?new Set([...(result.discussion_draft?[]:selectedCards),...discussionPlaceIds,...(result.blocks||[]).filter(b=>b.type==='proposal').flatMap(b=>b.proposal.after.map(a=>b.proposal.next.place_refs[a.place]?.providerId))]):null;
  if(modelLed&&readPlace&&!hasPreview){
    const ids=[...discussionPlaceIds,...(result.blocks||[]).filter(b=>b.type==='proposal').flatMap(b=>b.proposal.after.filter(a=>!a.hotel_boundary).map(a=>b.proposal.next.place_refs[a.place]?.providerId))].filter(Boolean);
    for(const id of new Set(ids))if(!visible.has(id)&&!auxiliaryPlaces.has(id)){
      try{const place=await readPlace(id);if(place?.provider_id===id)auxiliaryPlaces.set(id,place);}catch{run.signal.throwIfAborted();}
    }
  }
  const cards=[...auxiliaryPlaces.values()].filter(p=>!visible.has(p.provider_id)&&(!picked||picked.has(p.provider_id))).slice(0,result.discussion_draft?16:8);
  if(cards.length&&!hasPreview)result.blocks=[...(result.blocks||[]),{type:'places',places:cards}];
  if(hasPreview&&readPlace){
    const proposal=result.blocks.find(b=>b.type==='proposal').proposal;
    const ids=[...new Set(proposal.after.filter(r=>!r.hotel_boundary).map(r=>proposal.next.place_refs[r.place]?.providerId).filter(Boolean))].slice(0,24);
    state.preview_pins=(await Promise.all(ids.map(async id=>{
      try{return draftPin(auxiliaryPlaces.get(id)||await readPlace(id));}catch{run.signal.throwIfAborted();return null;}
    }))).filter(Boolean);
  }
  if(modelLed)observeResult(state,result,input,{selected:!!selectedCards.size||!!result.discussion_draft});
  return integrateAnswer(result,input,run,{materials:results});
}
