import {resolveDeparture} from './preference-start-time.mjs';

// Interpret the requested result against the original utterance. A supplier's
// answer can fill a research question, but cannot grant permission to edit.
const pacing=/轻松|宽松|放慢|慢慢(?:逛|走)|松一点|松一些|别赶|不(?:想|要|用)?(?:太)?(?:赶|急)|从容/u;
const middayWord=/午餐|午饭|中午|晌午|午膳|lunch/iu;
const afternoonPause=s=>/下午|午后|afternoon/iu.test(s)&&/休息|歇|坐|喝茶|茶座|茶馆|rest|break/iu.test(s);
const selfSelect=/自己(?:再|来)?(?:挑|找|选|定)|(?:别|不用|不必|不要)(?:替我|帮我|你)?(?:选|找|订|定)(?:餐馆|饭店|菜馆|店)/u;
const selectShop=/(?:选|找|安排|挑|定).*(?:餐馆|饭店|菜馆|餐厅|家.{0,4}店|家.{0,5}吃)/u;
const genericUpdate=/^(?:(?:请|帮我|替我|麻烦|把这些|一起|重新|都)\s*)*(?:排进|排入|排到|加进|更新|调整|安排好|安排|重排|重新排一下|规划)(?:(?:今天|当天|这天|的|我|一下|这三站|时间|行程卡?|计划|安排|日程))*$/u;
const extraOperation=/(?:取消|删掉|去掉|替换|换成|挪到|锁定|先去|改成|跨天|分成.{0,3}天|晚饭|晚餐|住宿|酒店|排(?:在|到)第|→|\d+\s*(?:分钟|小时)|\d{1,2}[:：]\d{2})/u;

export async function interpretTravelTurn(input,context,run) {
  const {trip,question}=input;
  const clauses=question.split(/[，,。！!？?；;\n]+/u).map(s=>s.trim()).filter(Boolean);
  const numbered=clauses.map((words,i)=>[i+1,words]);
  function literal(value) {
    if(Array.isArray(value))return value.map(literal).filter(Boolean).join('，')||null;
    if(Number.isInteger(value))return clauses[value-1]||null;
    if(typeof value!=='string')return null;
    const words=value.trim();
    if(/^\d+$/.test(words))return clauses[Number(words)-1]||null;
    return words.length>=2&&question.includes(words)?words:null;
  }
  const classify={question,clauses:numbered,discussion:input.scope,active_day:input.day,
    days:trip.days.map(({day,date,start})=>({day,date,start})),stops:context.trip.activities.map(({id,name,day,duration})=>({id,name,day,duration})),
    prior_guide:context.previous_guide_available,pending:context.conversation.pending?.status,
    history:input.memory.history.slice(-4).map(m=>({role:m.role,content:m.content.slice(0,650)}))};
  let value;
  const valid=new Set(['guide','paced_day','change','read','previous','other']);
  const usable=v=>valid.has(v?.outcome)&&(!['change','paced_day'].includes(v.outcome)||literal(v.authority));
  try {
    value=await run.model('turn_outcome',classify);
    if(!usable(value))value=await run.model('turn_outcome',{...classify,
      correction:'返回 outcome 和原句编号。修改或规划的 authority 必须是 clauses 中授权改动的编号，其余引用也可用编号。'});
  } catch(error) {
    run.signal.throwIfAborted();run.trace.push({stage:'turn_outcome',result:'unavailable',reason:error.code||error.name});return null;
  }
  if(!usable(value)){run.trace.push({stage:'turn_outcome',result:'unresolved',suggested:value?.outcome,reason:'invalid_outcome_or_authority'});return null;}
  let kind=value.outcome;
  // A model may cite the right clause but misunderstand its polarity.
  // A refusal to change the itinerary is never a grant of edit authority.
  const decline=/^(?:请|先|这次|暂时)*(?:暂不|不要|别|不用|不必|先不|不需要)(?:先|再|实际|帮我|替我|直接|去)*(?:动|改|更改|调整|更新|修改|变更)(?:(?:我的|现有|原有|当天|今天)?(?:行程卡?|计划|日程|安排))?(?:了|哈)?$/u;
  const adviceOnly=/^(?:只|先只)(?:要|给|听|看)(?:我)?(?:个|些)?建议$/u;
  const readLimit=words=>decline.test(words.trim())||adviceOnly.test(words.trim());
  const last=clauses.at(-1)||'';
  let authority=literal(value.authority);
  if(['read','guide','other'].includes(kind)&&genericUpdate.test(last)&&pacing.test(question)&&
      (middayWord.test(question)||clauses.some(afternoonPause))&&
      !clauses.some(readLimit)&&!/(?:如果|假如|假设|比如|举例|要是|暂时只)/u.test(question)){
    kind='change';authority=last;
  }
  if(['other','change','paced_day'].includes(kind)&&readLimit(last))kind='read';
  if(['change','paced_day'].includes(kind)){
    const cited=authority.split(/[，,。；;]/u);
    if(cited.every(readLimit))kind='read';
  }
  const day=trip.days.some(d=>d.day===value.day)?value.day:input.day;
  const item={kind,day};
  if(kind==='change'||kind==='paced_day'){
    item.authority=authority;
    const departure=resolveDeparture(value.departure,input,day,clauses);
    if(departure?.clarify)item.clarify_departure=true;
    else if(departure){item.departure=departure;item.kind='change';}
    item.duration_quote=literal(value.duration_quote);
    const pace=literal(value.pace)||clauses.find(s=>pacing.test(s));
    const midday=clauses.find(words=>middayWord.test(words));
    const lunch=literal(value.lunch_quote);
    const rest=clauses.find(afternoonPause)||literal(value.rest_quote);
    // A general "change" decision with the same complete list of subtasks
    // has the same completion contract as a pacing decision. A duplicate
    // citation for the lunch, break, or generic update isn't a fourth edit.
    const other=literal(value.other_change)?.split(/[，,。；;]/u)||[];
    const covered=s=>genericUpdate.test(s)||pacing.test(s)||afternoonPause(s)||
      (middayWord.test(s)&&(selectShop.test(s)||selfSelect.test(s)||/留.*(?:吃饭|用餐|时间)/u.test(s)))||
      /^(?:饭后|餐后)(?:想|要|可以)?(?:歇歇|歇一会儿?|休息|小坐)(?:一下|一会儿?)?$/u.test(s);
    const paced=pace&&(kind==='paced_day'||lunch||midday||rest)&&
      !extraOperation.test(question)&&!other.some(s=>!covered(s));
    if(paced&&!departure&&trip.activities.some(a=>a.day===day)&&!context.conversation.draft&&context.conversation.pending?.status!=='preview'){
      item.kind='paced_day';item.pace=pace;item.companions=literal(value.companions);
      item.lunch=lunch&&['reserve','choose'].includes(value.lunch)?value.lunch:null;
      item.lunch_quote=lunch;item.rest=rest;item.food_constraint=literal(value.food_constraint);
      if(midday&&!item.food_constraint){
        const cuisine=midday.match(/(?:川|湘|粤|鲁|闽|苏|浙|徽|赣|鄂|东北|本帮)菜(?=馆|餐厅|店|[，。]|$)/u);
        if(cuisine)item.food_constraint=cuisine[0];
      }
      // Audit a missed meal against its own clause. "中午" alone is not a
      // request for food; an explicit restaurant selection is one even if the
      // classifier only copied the cuisine and price into its result.
      if(midday){
        const previous=item.lunch;
        if(!item.lunch){
          try{
            const meals=await run.model('meal_edit_scope',{question,history:classify.history,current:classify.stops});
            if(meals?.select?.includes('lunch'))item.lunch='choose';
            else if(meals?.reserve?.includes('lunch'))item.lunch='reserve';
          }catch{run.signal.throwIfAborted();}
        }
        const next=clauses[clauses.indexOf(midday)+1]||'';
        if(selfSelect.test(midday)||selfSelect.test(next)){
          if(item.lunch||/吃饭|吃午|午餐|用餐|留.*时间/u.test(midday))item.lunch='reserve';
        }else if(selectShop.test(midday)&&!/(?:不要|不用|不必|别|不想|自己).*(?:选|找|安排|挑|定)/u.test(midday)){
          item.lunch='choose';
        }
        if(item.lunch&&!item.lunch_quote)item.lunch_quote=midday;
        if(item.lunch&&item.lunch!==previous)run.trace.push({stage:'turn_meal_recovery',meal:'lunch',mode:item.lunch});
      }
      const budgetQuote=literal(value.budget_quote);
      if(budgetQuote&&Number.isFinite(value.meal_budget)&&value.meal_budget>0&&
          (budgetQuote.match(/\d+(?:\.\d+)?/g)||[]).map(Number).includes(value.meal_budget))item.meal_budget=value.meal_budget;
      if(midday&&item.lunch&&!item.meal_budget){
        const cap=midday.match(/(?:人均|每人)\s*(?:上限|不超过|最多|不高于)\s*[¥￥]?\s*(\d+(?:\.\d+)?)|(?:人均|每人)\s*[¥￥]?\s*(\d+(?:\.\d+)?)\s*(?:元|块)?(?:以[内下]|封顶)/u);
        if(cap&&Number(cap[1]||cap[2])>0)item.meal_budget=Number(cap[1]||cap[2]);
      }
      const rows=trip.activities.filter(a=>a.day===day);
      const anchor=(id,rawMention)=>{
        const row=rows.find(a=>a.id===id);
        const name=trip.place_refs[row?.place]?.name;
        if(!name)return null;
        const short=name.replace(trip.city,'').replace(/(?:风景名胜区|景区|博物馆)$/u,'');
        const mention=literal(rawMention);
        return question.includes(name)||short.length>=2&&question.includes(short)||
          mention&&mention.length>=2&&short.includes(mention)?id:null;
      };
      item.lunch_host=anchor(value.lunch_host,value.lunch_place_quote);item.rest_host=anchor(value.rest_host,value.rest_place_quote);
    }else item.kind='change';
  }
  if(kind==='guide'){
    const subject=typeof value.place==='string'?value.place.trim():'';
    const selected=input.scope.type==='place'?input.scope.name:null;
    const saved=Object.values(trip.place_refs).find(p=>p.name===subject);
    item.name=subject&&(question.includes(subject)||selected===subject||saved&&question.includes(subject.replace(/景区$/u,'')))?subject:selected;
    if(!item.name)return null;
    item.focus=['performances','practical','visit'].includes(value.focus)?value.focus:'visit';
    item.verify=literal(value.verify);item.complement=literal(value.complement);
    item.depth=value.depth==='brief'?'brief':'detailed';
  }
  run.trace.push({stage:'turn_outcome',...item});
  return item;
}

export function expertPlan(outcome){
  return {intent:'place',day:outcome.day,anchor:outcome.name,kinds:['visit'],answer_kind:'guide',visitor:{
    kind:'guide',place:outcome.name,requirements:[],focus:outcome.focus,
    experts:{lead:'flyai',depth:outcome.depth,complement:outcome.complement,verify:outcome.verify}}};
}
