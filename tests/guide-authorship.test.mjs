import test from 'node:test';
import assert from 'node:assert/strict';
import {answerVisitor} from '../lib/visitor-answer.mjs';
import {scheduledVisit} from '../lib/guide-experts.mjs';
import {skills} from '../lib/agent-skills.mjs';
import {openEvidenceSession} from '../lib/assistant-evidence-cache.mjs';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {supplierQueryText} from '../lib/travel-suppliers.mjs';
import {renderBlocks} from '../public/demo/assistant-blocks.js';
import {initial} from '../public/demo/trip.js';

const env={DEEPSEEK_API_KEY:'fixture',MEITUAN_DEVELOPER_TOKEN:'fixture',MEITUAN_ENABLED:'1',FLYAI_BRIDGE_URL:'https://bridge.example.org',FLYAI_BRIDGE_TOKEN:'fixture'};
const base={city:'成都',name:'宽窄巷子',as_of_date:'2026-11-30',question:'宽窄巷子的详细游玩攻略和注意事项',
  visitor:{kind:'guide',requirements:[],experts:{lead:'flyai',depth:'detailed'}},
  preferences:[{scope:{type:'trip'},value:'人均150以内'},{scope:{type:'global'},value:'更喜欢地铁'}],
  scheduled_visit:{name:'宽窄巷子',day:1,date:'2026-12-01',minutes:120,locked:false}};
const record=(provider,text)=>({provider,ok:true,status:'ok',tool:'consult',request_id:provider+'-run',queried_at:'2026-11-30T09:00:00Z',content:{text},items:[],sources:[],metrics:{requests:1}});
const all=(documents)=>({selections:documents.map(d=>({provider:d.provider,keep:d.lines.map(([n])=>n)}))});
const closure='2026年12月1日，乙展厅临时闭馆，甲展厅照常开放。';
const page='舟城博物馆参观公告。'.repeat(6)+closure;
async function exercise({task=base,results={},select=all,assign,check=()=>({id:'web-1',quote:closure}),searched=page,fetched=page,webAnswer,environment=env}={}){
  const queries=[],models=[],web=[],trace=[];
  const run={signal:new AbortController().signal,trace,usage:{supplier_calls:0},setRoute(){},report(){},async tool(name,input,work){return work();},async model(role,data){
    models.push({role,data});
    if(role==='guide_assignment'&&assign)return assign(data);
    if(role==='guide_selection')return select(data.documents,data);
    if(role==='visitor_sources')return {read:[{id:'web-1',role:'场馆公告'}]};
    if(role==='guide_fact_check')return check(data);
    if(role==='visitor_answer')return webAnswer||{};
    throw Error('unexpected role '+role);
  }};
  const answer=await answerVisitor(task,environment,{run,signal:run.signal,supplierQuery:async input=>{
    queries.push(input);const result=results[input.provider];
    if(typeof result==='string')return record(input.provider,result);
    return {provider:input.provider,tool:'consult',status:'error',ok:false,content:{text:''},metrics:{requests:1},error:{code:'timeout'}};
  },webFetch:async(url,opts)=>{
    web.push({url,...JSON.parse(opts.body)});
    if(url.endsWith('/search'))return Response.json({results:searched?[{url:'https://museum.example.org/news',title:'舟城博物馆公告',site_name:'舟城博物馆',content:searched}]:[]});
    return Response.json({content:fetched});
  },detail:async()=>{throw Error('guide must not require map detail');}});
  return {answer,queries,models,web,trace};
}
test('the default detailed sightseeing answer retains preferred transit, original structure, deep links and late advice beyond the old excerpt',async()=>{
  const repeat=Array.from({length:100},(_,i)=>'- 第'+i+'处古建的院落和门头值得慢看，途中留出坐下来喝茶的时间。').join('\n');
  const guide='# 游览动线\n地铁到宽巷子，再到井巷子。\n'+repeat+'\n## 注意事项\n[三联韬奋书店](https://travel.example.org/store_(chengdu))可以中途休息，150元是用餐预算。';
  const {answer,queries,models,web}=await exercise({results:{flyai:'<think>私有过程</think><answer>'+guide+'</answer>'}});
  assert.deepEqual(queries.map(q=>q.provider),['flyai']);assert.deepEqual(web,[]);
  assert.deepEqual(queries[0].preferences.memory,base.preferences);assert.equal(queries[0].preferences.guide.scheduled_visit.minutes,120);
  assert.equal(answer.answer,guide);assert.deepEqual(answer.routing.authors,['flyai']);
  assert.doesNotMatch(JSON.stringify(models),/travel\.example|私有过程/);assert.match(JSON.stringify(models),/三联韬奋书店/);
  const html=renderBlocks({content:answer.answer,blocks:answer.blocks,sources:answer.sources});
  assert.ok(html.indexOf('飞猪攻略')<html.indexOf('assistant-prose'));assert.match(html,/href="https:\/\/travel.example.org\/store_\(chengdu\)"/);
  assert.ok(html.indexOf('150元')<html.indexOf('<details'));assert.doesNotMatch(html,/&lt;\/answer|私有过程/);
});
test('an in-store ordering question is Meituan-led and an unasked-for verification or extra expert is ignored',async()=>{
  const task={...base,question:'我们两个人在这家茶馆怎么点？',visitor:{kind:'order',experts:{lead:'meituan',complement:'当晚住宿',verify:'确认余房'}}};
  const {answer,queries,web}=await exercise({task,results:{meituan:'可以先选一盏盖碗茶配小点心。</answer>'}});
  assert.equal(answer.answer,'可以先选一盏盖碗茶配小点心。');assert.deepEqual(queries.map(q=>q.provider),['meituan']);assert.deepEqual(web,[]);
});
const food='想尝当地特色晚餐',verify='明天乙展厅是否临时闭馆';
const mixed={...base,name:'舟城博物馆',city:'舟城',scheduled_visit:null,question:'给我一份参观攻略，'+food+'，请核实'+verify+'。',
  visitor:{kind:'guide',experts:{lead:'flyai',depth:'detailed',complement:food,verify}}};
test('a mixed guide credits two authors, looks up just the specific dated fact and cites a verbatim page passage',async()=>{
  const {answer,queries,web}=await exercise({task:mixed,results:{flyai:'先看陶器常设展。',meituan:'晚餐可在河畔食堂点清炖鱼。\n先看陶器常设展。'},
    select:docs=>({selections:docs.map(d=>({provider:d.provider,keep:[1]}))})});
  assert.deepEqual(queries.map(q=>q.provider),['flyai','meituan']);assert.equal(queries[1].preferences.guide.focus,food);
  assert.equal(answer.answer.match(/陶器常设展/g).length,1);assert.match(answer.answer,/美团建议/);assert.ok(answer.answer.includes(closure));
  assert.equal(web.filter(w=>w.query).length,1);assert.match(web[0].query,/2026-12-01/);assert.doesNotMatch(web[0].query,/食堂|晚餐|攻略/);
  assert.equal(answer.routing.verification_status,'sourced');assert.equal(answer.sources.at(-1).url,'https://museum.example.org/news');
});
test('search-index-only or paraphrased statements do not certify a closure even if a model assigns the page id',async()=>{
  for(const content of ['访问验证','正文只公布往年入馆动线，可从西门参观。'.repeat(8)]){
    const {answer}=await exercise({task:mixed,results:{flyai:'看陶器。',meituan:'尝鱼汤。\n暂未查询到官方发布的临时封闭通知，街区正常开放。'},fetched:content});
    assert.equal(answer.routing.verification_status,'unconfirmed');assert.doesNotMatch(answer.answer,/乙展厅临时闭馆，甲/);
    assert.match(answer.answer,/看陶器/);assert.match(answer.answer,/尝鱼汤/);assert.match(answer.answer,/待核实/);assert.doesNotMatch(answer.answer,/街区正常开放/);assert.equal(answer.sources.length,2);
  }
});
test('a backup author can answer after either a transport failure or an irrelevant guide without misattribution',async()=>{
  for(const wrong of [null,'另一座城市的同名门店']){
    const {answer,queries,web}=await exercise({results:{flyai:wrong,meituan:'逛完院落可在井巷子坐下喝茶。'},
      select:docs=>all(docs.filter(d=>d.provider==='meituan'))});
    assert.deepEqual(queries.map(q=>q.provider),['flyai','meituan']);assert.deepEqual(web,[]);assert.deepEqual(answer.routing.authors,['meituan']);
    assert.doesNotMatch(answer.answer,/另一座城市/);assert.equal(answer.sources.length,1);assert.equal(answer.sources[0].label,'美团攻略原文');
  }
});
test('an editor can request a second domain for a missing, explicitly asked subtask',async()=>{
  const task={...base,question:'看完古建'+food+'，有哪些选择？'};
  const {answer,queries}=await exercise({task,results:{flyai:'先看古建。',meituan:'晚上尝当地豆花。'},
    select:docs=>({...all(docs),complement:food})});
  assert.equal(queries.length,2);assert.deepEqual(answer.routing.authors,['flyai','meituan']);assert.match(answer.answer,/当地豆花/);
});
test('invalid selections or unsupported output never become expert claims; useful web evidence can still answer',async()=>{
  const {answer,queries}=await exercise({results:{flyai:'错馆专场',meituan:'错误城市'},select:docs=>({selections:docs.map(d=>({provider:d.provider,keep:[0,-1,'1',500]}))}),
    webAnswer:{lead:{text:'先参观常设展。',refs:['web-1'],type:'fact'}}});
  assert.equal(queries.length,2);assert.equal(answer.routing.strategy,'web_guide_fallback');assert.match(answer.answer,/常设展/);assert.doesNotMatch(answer.answer,/错馆|错误城市/);
  assert.deepEqual(answer.blocks,[]);
});
test('a scoped visit uses the actual saved duration with repeat visits, and rejects ambiguity and an unrelated place',()=>{
  const trip=initial(true);trip.activities=[{id:'a',day:1,place:'kuan',duration:97},{id:'b',day:2,place:'kuan',duration:120}];
  assert.equal(scheduledVisit(trip,'宽窄巷子景区','成都',2,{type:'place',name:'宽窄巷子',place_id:'B001C7YCM4'}).minutes,120);
  assert.equal(scheduledVisit(trip,'宽窄巷子','成都',3,{}),null);assert.equal(scheduledVisit(trip,'宽窄巷子','上海',1,{}),null);
  assert.equal(scheduledVisit(trip,'其他古街','成都',1,{}),null);assert.equal(scheduledVisit(trip,'宽窄巷子','成都',1,{name:'宽窄巷子',place_id:'UNRELATED'}),null);
  trip.activities.push({id:'evening',day:2,place:'kuan',duration:30});
  assert.equal(scheduledVisit(trip,'宽窄巷子','成都',2,{}),null);
  assert.equal(scheduledVisit(trip,'宽窄巷子','成都',2,{activity_id:'evening',name:'宽窄巷子',place_id:'B001C7YCM4'}).minutes,30);
});

test('irrelevant or mutable claims cannot be restored with valid-looking line numbers',async()=>{
  const text=['沿老街从西往东逛。','营业时间为09:00–22:30。','官方建议游览五小时。','现在肯定有房。','人多时可以先去看院落。'].join('\n');
  const {answer}=await exercise({results:{flyai:text},select:()=>({selections:[{provider:'flyai',keep:[1,2,3,4,5]}]})});
  assert.match(answer.answer,/看院落/);assert.doesNotMatch(answer.answer,/09:00|官方建议|肯定有房/);
  assert.ok(answer.blocks.some(b=>b.reviewed_excerpt&&b.text.includes('看院落')));
  assert.doesNotMatch(answer.blocks.map(b=>b.text).join(' '),/09:00|官方建议|肯定有房/);
});

test('venue names in a selected table keep unambiguous published links without restoring stale schedules or unrelated venues',async()=>{
  const text=['| 场所 | 位置 |','| --- | --- |','| 窄巷剧院 | 老街三号 |','| 老城茶楼 | 老街八号 |',
    '[窄巷剧院](https://example.org/theatre) 20:00 开演','[江畔戏台](https://example.org/other) 21:00 开演',
    '[老城茶楼](https://example.org/one) 与 [老城茶楼](https://example.org/two)'].join('\n');
  const {answer}=await exercise({results:{flyai:text},select:()=>({selections:[{provider:'flyai',keep:[1,2,3,4]}]})});
  assert.match(answer.answer,/\[窄巷剧院\]\(https:\/\/example\.org\/theatre\)/u);
  assert.doesNotMatch(answer.answer,/20:00|江畔戏台|example\.org\/(?:one|two|other)/u);
});

test('performance advice keeps named venues and payment types without an unsupported claim of exhaustive coverage',async()=>{
  const task={...base,question:'这里有哪些表演，要另外买票吗',visitor:{...base.visitor,focus:'performances',experts:{lead:'flyai',verify:'要另外买票吗'}}};
  const article='景区内只有一家演出场所。\n[窄巷剧场](https://example.org/one)在窄巷子3号，可以单独购票。\n街口茶座在窄巷子31号，按茶位消费。';
  const {answer,web}=await exercise({task,results:{flyai:article}});
  assert.deepEqual(web,[]);assert.match(answer.answer,/窄巷剧场/);assert.match(answer.answer,/街口茶座/);
  assert.doesNotMatch(answer.answer,/只有一家/);
});

test('mixed guide and booking text can use the bound official ticket column even when search only offers an unrelated site',async()=>{
  const name='成都大熊猫繁育研究基地',fact='普通成人票55元，参观当日凭本人身份证入场。';
  const task={...base,name,question:'门票信息以及攻略',visitor:{...base.visitor,experts:{lead:'flyai',verify:null}},
    scheduled_visit:{...base.scheduled_visit,name}};
  const article='可沿园内指引选择短线，途中留时间休息。\n| 时段 | 开园 | 清园 |\n|---|---|---|\n|冬季|08:33|17:55|';
  const {answer,web}=await exercise({task,results:{flyai:article},fetched:(name+'票务服务。').repeat(5)+fact,
    check:({pages})=>({id:pages.find(p=>p.url.includes('panda.org.cn'))?.id,quote:fact})});
  assert.ok(web.some(call=>call.url==='https://www.panda.org.cn/cn/service/ticket/'));
  assert.equal(answer.routing.verification_status,'sourced');assert.match(answer.answer,/55元/);
  assert.doesNotMatch(answer.answer,/08:33|17:55/);
});

test('a missing initial assignment recovers two explicit subquestions by their original clause numbers',async()=>{
  const task={...mixed,visitor:{kind:'guide'},question:'带我看看古建筑，想在河边吃鱼，明天有没有闭馆公告？'};
  const {answer,queries,web}=await exercise({task,results:{flyai:'看城门和陶器。',meituan:'去河畔食堂尝鱼汤。'},
    assign:({clauses})=>{assert.deepEqual(clauses.map(c=>c[0]),[1,2,3]);return {lead:'flyai',complement:[2,8],verify:[3]};}});
  assert.deepEqual(queries.map(q=>q.provider),['flyai','meituan']);assert.equal(queries[0].preferences.guide.focus,'带我看看古建筑，明天有没有闭馆公告');
  const instructions=supplierQueryText({...queries[0],query:queries[0].question});
  assert.match(instructions,/本段范围/);assert.doesNotMatch(instructions,/\b(?:delegated|focus|previous_advice)\b/);
  assert.equal(queries[0].question,'带我看看古建筑，明天有没有闭馆公告');assert.equal(queries[1].question,'想在河边吃鱼');
  assert.equal(queries[1].preferences.guide.focus,'想在河边吃鱼');assert.equal(web.filter(w=>w.query).length,1);
  assert.match(answer.answer,/陶器/);assert.match(answer.answer,/鱼汤/);assert.match(answer.answer,/2026年12月1日/);
});

test('a conversational follow-up reuses only the saved guide for the same trip version and preference revision',async()=>{
  const trip=initial(true);
  trip.activities=[{id:'visit',place:'kuan',day:1,duration:97,duration_source:'manual'}];
  const scope={type:'place',name:'宽窄巷子',place_id:trip.place_refs.kuan.providerId};
  const input={trip,day:1,scope,memory:{revision:1,items:[],history:[],summary:[]},recent_places:[],exclude_ids:[]};
  const session=openEvidenceSession({tripId:trip.id,conversationId:'saved-guide-test'});
  const previousFlags=[],calls=[];
  const options={evidenceSession:session,supplierResults:[record('flyai','用97分钟，先看院落，再看门头。')],
    providerFetch:()=>assert.fail('unexpected map query'),webFetch:()=>assert.fail('unexpected web query'),
    modelFetch:async(_url,{body})=>{
      const {messages}=JSON.parse(body),role=Object.keys(skills).find(k=>skills[k]===messages[0].content);
      const data=JSON.parse(messages[1].content);
      calls.push(role);
      let output;
      if(role==='coordinator'){
        previousFlags.push(data.previous_guide_available);
        output={intent:'place',anchor:scope.name,day:1,use_previous_guide:true,response_focus:'other',visitor:base.visitor};
      }else if(role==='guide_selection'){output=all(data.documents);}
      else if(role==='guide_followup'){
        assert.match(data.prior,/看院落/);assert.equal(data.saved_visit.minutes,97);
        assert.equal(data.saved_visit.locked,false);assert.equal(data.trip.activities[0].day_pinned,false);
        output={sufficient:true,answer:'先看院落，门头留作顺路的短停。',refs:[data.sources[0].id,'made-up-id']};
      }else assert.fail('unexpected model role '+role);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(output)}}]});
    }};
  const first=await answerTravelQuestion({...input,question:base.question},env,options);
  assert.deepEqual(first.routing.authors,['flyai']);
  // Reopening a pre-picker thread adds its unique itinerary visit to the scope.
  input.scope={...scope,day:1,activity_id:'visit'};
  const follow=()=>answerTravelQuestion({...input,question:'按刚才的游览建议和我的时间，哪些可以舍掉？'},env,options);
  calls.length=0;
  const next=await follow();
  assert.equal(next.routing.strategy,'saved_guide');assert.deepEqual(calls,['coordinator','guide_followup']);
  assert.equal(next.observability.usage.tool_calls,0);assert.equal(next.sources.length,1);assert.equal(next.proposal,undefined);
  trip.version++;
  assert.equal((await follow()).routing.strategy,'expert_guide');
  input.memory.revision++;
  assert.equal((await follow()).routing.strategy,'expert_guide');
  assert.deepEqual(previousFlags,[false,true,false,false]);
});
