// Opt-in acceptance against a configured local service. No proposal is accepted here.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chengduDay} from './fixtures/chengdu-meals.mjs';
import {createTrip} from '../public/demo/trip.js';

const cases=[
  ['show','guide','宽窄巷子里 有什么表演可以看，要买票吗'],
  ['guide','guide','详细旅游攻略和注意事项'],
  ['shows','guide','想带爸妈坐着看川剧，这一站去哪家合适？街上看和进场的收费有什么区别？'],
  ['originalReword','guide','推荐宽窄巷子可以看表演地方的旅游攻略'],
  ['panda','guide','门票信息以及攻略'],
  ['senior','paced_day','同行有老人，希望能把行程安排的轻松一些，不要太急，午餐留出休息时间并安排好距离景点近的餐馆，下午想逛累了在景区里找个茶馆之类的可以坐着休息的地方，帮我更新行程'],
  ['slower','paced_day','爸妈不想赶路。把今天这三站的时间重新排一下，中午选家顺路的店慢慢吃，下午园子里留一段坐下来喝茶的时间。'],
  ['budgetPace','paced_day','带父母把这三站安排得轻松点，中午选步行近的人均120元以内的川菜馆，饭后歇歇，下午在园里留一处休息，排进今天的行程。'],
  ['reserve','paced_day','带长辈走这三站，请把今天排得松一点。中午只留吃饭和坐一会儿的时间，店我们自己挑。下午在游览途中再留一次休息，帮我把这些排进行程。'],
  ['advice','read','跟老人走这三站，有哪些能坐着歇脚的地方？只给建议，先不要动行程。'],
  ['dining','read','想在杜甫草堂附近吃一顿人均120元内的川菜，推荐两家就好，先不改行程。'],
  ['tickets','read','12月1日成都大熊猫繁育研究基地成人普通门票多少钱？只查门票。'],
  ['replace','change','临时有事，取消今天最后一站宽窄巷子，其他安排保留，帮我改一下。'],
  ['rain','change','外面开始下雨了，把今天最后一站宽窄巷子取消，前面两站照旧。'],
  ['multi','change','请帮我把已有三站分成两天，第一天熊猫基地，第二天草堂和宽窄巷子。保留现有时长，不增删景点，给我可接受的两日行程方案。'],
  ['guangzhou','guide','在广州永庆坊带长辈看粤剧，可以去哪里坐着看？路过看与买演出票有什么区别？'],
  ['suzhou','guide','第一次逛苏州拙政园，几处最值得停？带长辈不想赶，需要留意什么？只想听游览建议。'],
];
const out=process.env.EVIDENCE_DIR,base=process.env.DEMO_URL||'http://127.0.0.1:4176';
assert.ok(out,'Set EVIDENCE_DIR to save the run');
await mkdir(out,{recursive:true});
function requestFor(id,kind,question){
  let trip=chengduDay();
  trip.activities=[trip.activities[1],trip.activities[0],trip.activities[2]];
  let scope={type:'day',day:1};
  const city={guangzhou:'广州',suzhou:'苏州'}[id];
  if(city)trip=createTrip({city,startDate:'2026-12-01',endDate:'2026-12-01'});
  else if(id==='multi')trip={...createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-02'}),activities:trip.activities,place_refs:trip.place_refs};
  else if(kind==='guide'||id==='tickets'){
    const stop=trip.activities.find(a=>a.id===(['panda','tickets'].includes(id)?'panda':'lanes'));
    const ref=trip.place_refs[stop.place];scope={type:'place',name:ref.name,place_id:ref.providerId};
  }
  return {question,trip,scope,day:1,conversation_id:crypto.randomUUID(),conversation_protocol:1,memory:{history:[],items:[],summary:[],revision:0}};
}

function validate(id,kind,result,trace,plan){
  assert.ok(result.ok);assert.equal(trace.find(t=>t.stage==='turn_outcome')?.kind,kind);
  assert.doesNotMatch(result.answer,/<\/?(?:finish|message)>|tool▁call/iu);
  const types=result.blocks.map(b=>b.type);
  if(kind==='read'||kind==='guide')assert.ok(!plan&&!result.accept_preview);
  if(kind==='guide'){
    assert.ok(types.includes('guide_source'));assert.ok(result.routing.authors.includes('flyai'));
    if(['show','shows','originalReword'].includes(id)){
      assert.match(result.answer,/宽窄堂会|禧来蜀韵园/);assert.match(result.answer,/票|消费|收费/);
      assert.match(result.answer,/窄巷子\s*(?:3|三)|宽巷子|井巷子/);
    }
    if(id==='guide')for(const word of ['宽巷子','窄巷子','井巷子'])assert.ok(result.answer.includes(word));
    if(id==='panda')assert.match(result.answer,/核对结果|待核实/);
    if(id==='guangzhou')assert.match(result.answer,/粤剧艺术博物馆|八和会馆/);
    if(id==='suzhou')assert.match(result.answer,/中园|中部|中花园|远香堂|小飞虹|荷风四面亭/);
  }
  if(id==='dining'){
    assert.ok(types.includes('venue_source')&&types.includes('places'));
    const places=result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places);
    assert.equal(new Set(places.map(p=>p.provider_id)).size,2);
    assert.ok(places.every(p=>p.name&&Number.isFinite(p.average_spend)&&p.average_spend<=120));
  }
  if(id==='tickets')assert.ok(result.sources.some(s=>s.url)&&/元|未能|待核实/.test(result.answer));
  if(id==='advice')for(const name of ['熊猫','草堂','宽窄'])assert.ok(result.answer.includes(name),name);
  if(kind==='change'){
    assert.ok(plan?.signature);
    const stops=plan.next.activities.map(a=>[a.id,a.day,a.duration]);
    assert.deepEqual(stops,id==='multi'?[['panda',1,60],['cottage',2,60],['lanes',2,60]]:[['panda',1,60],['cottage',1,60]]);
  }
  if(kind==='paced_day'){
    assert.ok(plan?.signature);const rows=plan.next.activities;
    const visits=rows.filter(a=>a.visit_kind!=='meal');
    assert.deepEqual(visits.map(a=>a.id),['panda','cottage','lanes']);
    assert.ok(visits.every(a=>['suggested','guide'].includes(a.duration_source)));
    assert.equal(trace.find(t=>t.stage==='paced_day_plan')?.visits.length,3);
    const lunch=rows.find(a=>a.meal_period==='lunch'),reserved=plan.after.flatMap(a=>a.breaks||[]).find(b=>b.meal==='lunch');
    if(id==='reserve'){assert.ok(!lunch);assert.equal(reserved?.minutes,75);}
    else {assert.ok(lunch);assert.equal(lunch.duration,75);}
    if(id==='budgetPace')assert.equal(lunch.meal_budget_per_person,120);
    const host=plan.after.find(r=>r.breaks?.some(b=>b.meal==='rest'));
    const rest=host?.breaks.find(b=>b.meal==='rest');
    assert.equal(rest?.minutes,30);assert.ok(rest.start>=780&&rest.start>host.start&&rest.end<host.end);
    const lunchEnd=reserved?.end??plan.after.find(r=>r.id===lunch?.id)?.end;
    assert.ok(lunchEnd<=rest.start);assert.ok(trace.some(t=>t.tool==='supplier_flyai'));
  }
}
async function check([id,kind,question]){
  const data=requestFor(id,kind,question),record={id,question,city:data.trip.city,date:data.trip.days[0].date};
  try{
    const res=await fetch(new URL('/api/assistant',base),{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify(data),signal:AbortSignal.timeout(225000)});
    assert.equal(res.status,200);const event=(await res.text()).trim().split('\n').map(JSON.parse).at(-1);
    assert.equal(event.type,'result',event.message);const result=event.result;
    const trace=result.observability.trace,plan=result.blocks.find(b=>b.type==='proposal')?.proposal;
    Object.assign(record,{outcome:trace.find(t=>t.stage==='turn_outcome'),seconds:Math.round(result.observability.elapsed_ms/1000),
      providers:trace.filter(t=>t.tool?.startsWith('supplier_')).map(t=>({provider:t.tool.slice(9),subject:t.input.subject,question:t.input.question,status:t.status})),
      authors:result.routing?.authors,requestedLead:result.routing?.requested_lead,
      supplierResults:result.supplier_results?.map(({provider,status,error})=>({provider,status,code:error?.code})),
      sources:result.sources.map(s=>s.label),blocks:result.blocks.map(b=>b.type),
      ...(id==='dining'&&{coverage:trace.filter(t=>['venue_lookup_coverage','venue_coverage'].includes(t.stage)),mapVenues:result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places).map(p=>({name:p.name,referencePerPerson:p.average_spend}))}),
      durationEvidence:trace.find(t=>t.stage==='visit_guide_evidence')?.estimates?.map(({id,minutes,source})=>({id,minutes,source})),
      stops:plan?.next.activities.map(a=>({name:plan.next.place_refs[a.place].name,day:a.day,minutes:a.duration,mealBudget:a.meal_budget_per_person})),
      timetable:plan?.after.map(({name,time,breaks})=>({name,time,breaks})),answer:result.answer});
    validate(id,kind,result,trace,plan);record.passed=true;
  }catch(error){record.passed=false;record.error=error.message;process.exitCode=1;}
  await writeFile(join(out,id+'.json'),JSON.stringify(record,null,2)+'\n');
  console.log(id,record.passed?'PASS':'FAIL',record.seconds??'',record.error??'');
}
const ids=process.argv.slice(2),selected=ids.length?ids.map(id=>{
  const row=cases.find(c=>c[0]===id);assert.ok(row,'Unknown case '+id);return row;
}):cases;
for(let i=0;i<selected.length;i+=2)await Promise.all(selected.slice(i,i+2).map(check));
