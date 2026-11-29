import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';
import {officialTextBlocks} from '../lib/official-document.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildResearchEvidence,prepareWriterContext} from '../lib/research-evidence.mjs';
import {sightCard,boundAccessRequest,visitAccessAnswer,conciseSights} from '../lib/visit-access.mjs';
import {accommodationConnections} from '../lib/accommodation-connections.mjs';
import {conversationMapReader,createMapTransport} from '../lib/amap-fetch.mjs';
import {handlePlaceRequest,placeFromReceipt} from '../lib/place-service.mjs';

test('a contained feature retains its identity and loses its independent map opening claim in the writer and the card',()=>{
  const place={provider_id:'PARENT',name:'花城公园',city:'花城'};
  const inner={provider_id:'CHILD',name:'沿江长廊',city:'花城',parent_id:'PARENT',relation:{kind:'inside'},opening_today:'全天',opening_hours:'24小时营业'};
  const outside={...inner,provider_id:'OTHER',name:'城北书店',parent_id:null,relation:{kind:'nearby'}};
  const context={place,city:'花城',scope:'inside',kinds:['visit'],intent:'discover',question:'挑两个看点',candidates:[inner,outside]};
  const facts=buildResearchEvidence(context),writer=prepareWriterContext(context,facts);
  assert.ok(facts.excluded.some(e=>e.field==='opening_hours' && e.entity_name===inner.name));
  assert.equal(writer.candidates[0].opening_hours,undefined);
  assert.equal(sightCard(context,inner).opening_today,undefined);
  assert.equal(sightCard(context,outside).opening_today,'全天');
  assert.equal(inner.opening_hours,'24小时营业');
});

test('ordinary entry, visitors already inside, independent sessions and expired exceptions retain their own scopes',async()=>{
  const site='城市花园',subject='玻璃花房',question='晚上八点能进玻璃花房吗？';
  const input={visit_date:'2026-12-01',question,access_request:boundAccessRequest({site,subject},[site,question])};
  assert.equal(boundAccessRequest({site:'其他公园',subject},[site,question]),null);
  const lines=[
    '城市花园普通园门09:00至19:00，18:00停止入园。',
    '玻璃花房日间10:00至20:00。',
    '玻璃花房夜场单独检票，19:30至21:00，20:30停止检票。',
  ];
  const article={id:'source',title:site,entity_name:site,source_kind:'official_document',entity_bound:true,publisher_verified:true,
    evidence_blocks:lines.map(text=>({text,date_check:{status:'applicable'}}))};
  const windows=[['site','09:00','19:00','18:00'],['subject','10:00','20:00',null],['separate','19:30','21:00','20:30']]
    .map(([kind,opens,closes,last_entry],row)=>({kind,row,opens,closes,last_entry,quote:lines[row]}));
  const answer=async(chosen,access=input.access_request,source=article)=>visitAccessAnswer({...input,access_request:access,articles:[source]},
    {model:async()=>({arrival_quote:'晚上八点',windows:chosen})});
  assert.match((await answer(windows.slice(0,2))).answer,/20:00 已经不能从园门入园/);
  assert.match((await answer(windows.slice(0,2))).answer,/最迟 19:00/);
  assert.match((await answer(windows.slice(0,2),{...input.access_request,inside:true})).answer,/20:00 已经闭园/);
  assert.match((await answer(windows)).answer,/专场，时段 19:30–21:00，20:30 停止检票/);
  const unsupported=await answer([{...windows[0],closes:'23:00'},windows[2]],input.access_request,
    {...article,evidence_blocks:[...article.evidence_blocks.slice(0,2),{text:lines[2],date_check:{status:'outside'}}]});
  assert.deepEqual(unsupported.ids,[]);
  assert.deepEqual((await answer(windows,input.access_request,{...article,publisher_verified:false})).ids,[]);
});

test('the user correction or explicit departure in the itinerary is honored and ungrounded stations cannot become endpoints',async()=>{
  const city='海城',mk=(name,id,x,category)=>({name,provider_id:id,category,city,location:{longitude:x,latitude:31}});
  const places=[mk('松桥(地铁站)','metro',121,'地铁站'),mk('江畔步道','walk',121.01,'公园广场'),mk('海城西站','west',121.02,'火车站'),mk('海城南站','south',121.03,'火车站')];
  async function check(ref,question,history=[],itinerary=[]){
    let routed;
    const data=await accommodationConnections({question,history,itinerary,city,date:'2026-12-01',
      run:{model:async()=>({onward_quote:'要赶车',departure:ref,area_anchor:'松桥地铁站',leisure_anchors:['江畔步道'],transport:'rail'})},
      search:async()=>({candidates:places}),route:async q=>{
        if(q.mode==='transit'){routed=q.destination;return {alternatives:[{minutes:20,steps:[{mode:'transit',line:'2号线'}]}]};}
        return {alternatives:[{mode:'walking',minutes:8,distance_m:500}]};
      }});
    return {routed,data};
  }
  const current='要赶车，刚才说错了，是海城西站。';
  const yes=await check({source:'question',index:0,name:'海城西站',quote:'是海城西站'},current,['海城南站出发']);
  assert.equal(yes.routed,'121.020000,31.000000');assert.match(yes.data.answer,/你要去的\*\*海城西站/);
  assert.doesNotMatch(yes.data.answer,/海城南站/);
  assert.equal((await check({source:'question',name:'海城南站',quote:'从海城南站'},current)).routed,undefined);
  const trip=[{name:'海城南站',description:'从海城南站乘车返程'}];
  assert.match((await check({source:'itinerary',index:0,name:'海城南站',quote:'从海城南站乘车返程'},'要赶车，按行程上的返程站安排',[],trip)).data.answer,/你要去的\*\*海城南站/);
  assert.equal((await check({source:'itinerary',index:0,name:'海城南站',quote:'海城南站'},'要赶车',[],[{name:'海城南站',description:''}])).routed,undefined);
});

test('identical normalized reads share one upstream, while changed route inputs, live turns and failures do not',async()=>{
  const urls=[];let code='1';
  const session=new Map();const store={get:(k,key)=>session.get(k+key),set:(k,key,v)=>session.set(k+key,v)};
  const start=freshness=>conversationMapReader(async url=>{urls.push(url);return Response.json({status:code});},{session:store,freshness});
  const first=start(10000),base='https://restapi.amap.com/v3/place/text?';
  await Promise.all([first(base+'city=a&keywords=b'),first(base+'keywords=b&city=a')]);assert.equal(urls.length,1);
  await start(10000)(base+'city=a&keywords=b');assert.equal(urls.length,1);
  await start(0)(base+'city=a&keywords=b');assert.equal(urls.length,2);
  const route='https://restapi.amap.com/v5/direction/transit?origin=1&destination=2&date=';
  await first(route+'2026-12-01');await first(route+'2026-12-02');assert.equal(urls.length,4);
  code='0';await first(base+'city=c');await first(base+'city=c');assert.equal(urls.length,6);
});

test('a daily limit suppresses only the same product and credential; transient QPS is retried once',async()=>{
  const hits=[],events=[];let ts=100000,code='10044';
  const read=createMapTransport({now:()=>ts,wait:async()=>{},send:async url=>{hits.push(url);return Response.json({status:code==='10000'?'1':'0',infocode:code});}});
  const text='https://restapi.amap.com/v3/place/text?key=private&keywords=松桥';
  const opts={onAttempt:e=>events.push(e),onMapEvent:e=>events.push(e)};
  await read(text,opts);await read(text+'2',opts);assert.equal(hits.length,1);
  code='10000';await read(text.replace('place/text','direction/transit'),opts);assert.equal(hits.length,2);
  ts+=300001;await read(text,opts);assert.equal(hits.length,3);
  code='10019';await read(text,opts);assert.equal(hits.length,5);
  assert.ok(events.some(e=>e.state==='daily_cooldown'));assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('a fresh UI detail receipt can be reused only for its server-verified city, id and freshness policy',async()=>{
  const request=new Request('https://workspace.test/api/places/detail?city=海城&id=ABC123');
  const response=await handlePlaceRequest(request,{AMAP_WEB_SERVICE_KEY:'example'},async()=>Response.json({status:'1',pois:[{id:'ABC123',name:'展览馆',cityname:'海城市',location:'121.1,30.1'}]}));
  const json=await response.json(),receipt=json.place_receipt;
  assert.ok(receipt);assert.equal(placeFromReceipt(receipt,'海城','ABC123').name,'展览馆');
  assert.equal(placeFromReceipt(receipt,'邻城','ABC123'),null);assert.equal(placeFromReceipt(receipt,'海城','OTHER'),null);
  assert.equal(placeFromReceipt(receipt,'海城','ABC123',0),null);assert.equal(placeFromReceipt('forged','海城','ABC123'),null);
});

test('grouped season, entry deadline and child retain source order when the reading model is unavailable',async()=>{
  const site='城市花园',subject='江边展厅';
  const bulletin='4月1日至10月31日\n公园（19:00停止入园）\n07:00–21:00\n11月1日至次年3月31日\n公园（17:00停止入园）\n08:00–18:00\n江边展厅\n09:00–16:00';
  const blocks=officialTextBlocks(bulletin,['opening'],'2027-02-10',{reference:'2027-02-10'});
  const article={id:'calendar',title:site,entity_name:site,entity_bound:true,publisher_verified:true,source_kind:'official_document',evidence_blocks:blocks};
  const result=await visitAccessAnswer({question:'晚上八点还能进吗？',articles:[article],access_request:{site,subject,inside:false},visit_date:'2027-02-10'},{model:async()=>{throw Error('unavailable')}});
  assert.match(result.answer,/20:00 已经不能从园门入园/);
  assert.match(result.answer,/17:00 停止入园/);
  assert.match(result.answer,/16:00 结束参观/);
  assert.doesNotMatch(result.answer,/21:00/);
});

test('an unresolved holiday exception cannot guarantee that the independently ticketed session runs',async()=>{
  const site='水乡公园',subject='水上夜游',text='水上夜游专场，18:00–22:00，21:00停止检票。每周一停演，节假日除外。';
  const source={id:'gov',title:subject+'安排',entity_name:subject,source_kind:'official_document',entity_bound:true,publisher_verified:true,evidence_blocks:[{text}]};
  const ask=async date=>visitAccessAnswer({access_request:{site,subject},visit_date:date,question:'21:15还能进吗？',articles:[source]},
    {model:async()=>({windows:[{row:0,kind:'separate',opens:'18:00',closes:'22:00',last_entry:'21:00',quote:text}]})});
  assert.deepEqual((await ask('2026-11-30')).ids,[]);
  assert.match((await ask('2026-12-01')).answer,/21:15 已经过了专场入场时间/);
});

test('a short sightseeing answer uses distinct already-grounded statements and retains their references',async()=>{
  const draft='- 望江台适合看江湾全景。[south]\n- 柳荫桥沿路能看老城街景。[north]\n- 望江台24小时营业。[map]';
  let provided;
  const run={model:async(role,input)=>{provided=input.snippets;return {choices:[{id:'s0',name:'望江台'},{id:'s1',name:'柳荫桥'}]};}};
  const result=await conciseSights(draft,{question:'只挑两个值得看的地方。',requested_count:2},run);
  assert.equal(provided.length,2);assert.deepEqual(result.names,['望江台','柳荫桥']);
  assert.match(result.answer,/\[south\]/);assert.match(result.answer,/\[north\]/);assert.doesNotMatch(result.answer,/24小时/);
  const unsupported=await conciseSights(draft,{requested_count:2},{model:async()=>({choices:[{id:'s0',name:'另一座桥'}]})});
  assert.equal(unsupported,null);
  const grouped=await conciseSights('甲亭／乙泉：沿山有一条赏花步道。[a]',{requested_count:1},
    {model:async()=>({choices:[{id:'s0',name:'甲亭／乙泉'}]})});
  assert.equal(grouped,null);
});

test('separately formatted headings keep their own cited statement when a selection is incomplete',async()=>{
  const answer='**半月桥**\n\n到了桥上可以眺望对岸钟楼。[left]\n\n**小花房**\n\n在温室能看到本地的湿生植物。[right]\n\n淡季17:00闭园。[clock]';
  const result=await conciseSights(answer,{requested_count:2},{model:async()=>({choices:[]})});
  assert.deepEqual(result.names,['半月桥','小花房']);assert.match(result.answer,/半月桥，.*钟楼。\[left\]/);
  assert.doesNotMatch(result.answer,/17:00/);
});

test('the chat entry honors a stated visit day even if the selected itinerary day is in a different season',async()=>{
  const trip=createTrip({city:'苏州',startDate:'2026-12-01',endDate:'2026-12-01'});
  const input={question:'2027年4月2日城市花园里的江边展厅晚上八点还能进吗？',trip,day:1,scope:{type:'trip'},memory:{revision:0,items:[],summary:[],history:[]}};
  const plan={intent:'place',scope:'inside',anchor:'城市花园',topics:['opening'],kinds:['visit'],access_window:{site:'城市花园',subject:'江边展厅',inside:false}};
  const run=(question,scopePlan)=>answerTravelQuestion({...input,question},{DEEPSEEK_API_KEY:'fixture'},{as_of_date:'2026-11-29',supplierResults:[],allowWebResearch:false,
    baseEvidence:{place:null,candidates:[],sources:[],errors:[]},providerFetch:async()=>Response.json({status:'1',pois:[]}),
    modelFetch:async()=>Response.json({choices:[{message:{content:JSON.stringify(scopePlan)},finish_reason:'stop'}]})});
  const result=await run(input.question,plan);
  assert.equal(result.visit_date,'2027-04-02');
  assert.match(result.answer,/江边展厅/);
  const corrected='原本是12月1日。实际改到2027年4月2日，城市花园里的江边展厅开吗？';
  const next=await run(corrected,{...plan,access_window:{...plan.access_window,date_quote:'2027年4月2日'}});
  assert.equal(next.visit_date,'2027-04-02');
  const unresolved=await run('城市花园里的江边展厅12月1日和4月2日开放时间一样吗？',plan);
  assert.match(unresolved.answer,/哪一天/);
});

test('two lakeside districts change order when only the actual departure changes',async()=>{
  const city='滨湖市';
  const p=(name,id,lon,category)=>({name,provider_id:id,city,category,location:{longitude:lon,latitude:30}});
  const all=[p('东湾(地铁站)','e',119.01,'地铁站'),p('西岸(地铁站)','w',119.02,'地铁站'),
    p('东湾滨湖公园','lake-e',119.03,'公园'),p('西岸滨湖步道','lake-w',119.04,'广场'),
    p('滨湖东站','rail-e',119.05,'铁路客运站'),p('滨湖西站','rail-w',119.06,'铁路客运站')];
  const coords=which=>all[which].location.longitude.toFixed(6)+',30.000000';
  async function stay(name,priority='departure'){
    const question='第二天从'+name+'出发',trace=[],searches=[];
    const result=await accommodationConnections({question,city,date:'2026-12-01',activeDay:'2026-12-01',run:{trace,model:async()=>({
      purpose:'onward',transport:'rail',departure_next_day:true,departure:{source:'question',name,quote:question},
      area_anchor:'东湾地铁站',leisure_anchors:['东湾滨湖公园'],alternative_area:{area_anchor:'西岸地铁站',leisure_anchors:['西岸滨湖步道']},priority})},
      search:async term=>{searches.push(term);return {candidates:all};},route:async q=>{
        const east=q.origin===coords(0);
        if(q.mode==='walking')return {alternatives:[{mode:'walking',minutes:east?6:9,distance_m:east?400:700}]};
        assert.equal(q.departure_at,'2026-12-02T09:00:00+08:00');
        const right=q.destination===coords(4)?east:!east;
        return {alternatives:[{minutes:right?14:42,steps:[{mode:'transit',line:'3号线'}]}]};
      }});
    assert.equal(searches.filter(term=>term===name).length,1);
    return {result,choice:trace.find(e=>e.stage==='lodging_access').selected};
  }
  const east=await stay('滨湖东站'),west=await stay('滨湖西站'),walkFirst=await stay('滨湖西站','leisure');
  assert.equal(east.choice,'东湾地铁站');assert.equal(west.choice,'西岸地铁站');assert.equal(walkFirst.choice,'东湾地铁站');
  assert.match(west.result.answer,/42 分钟/);assert.match(west.result.answer,/14 分钟/);
  assert.ok(west.result.sources.find(s=>s.id==='area-comparison').url.includes('mode=bus'));
});

test('obsolete seasonal POI fields stay out of itinerary evidence, candidate presentation and cards in two cities',()=>{
  for(const [city,name,old,mixed] of [
    ['西安','城墙','2月15日至2月23日 08:00-23:00','1月至3月 08:30-18:00，11月1日至次年3月31日 09:00-17:00'],
    ['南京','临湖展馆','4月1日至9月30日 08:00-21:00','4月1日至9月30日 08:00-21:00；11月1日至次年3月31日 09:00-17:00']
  ]){
    const point={provider_id:'SITE1234',city,name,opening_hours:old,opening_week:old};
    const context={city,question:'轻松的一日游',deliverable:'itinerary_draft',scope:'city',kinds:['visit'],visit_date:'2026-12-01',candidates:[point],required_topics:['itinerary']};
    const evidence=buildResearchEvidence(context),writer=prepareWriterContext(context,evidence);
    assert.ok(evidence.excluded.some(e=>e.reason==='hours_not_applicable_to_visit_date'));
    assert.equal(writer.candidates[0].opening_hours,undefined);
    assert.equal(sightCard(context,point).opening_week,undefined);
    const keep=sightCard(context,{...point,opening_hours:mixed}).opening_hours;
    assert.match(keep,/09:00-17:00/);assert.doesNotMatch(keep,/08:00-21:00|08:30-18:00/);
  }
});


test('an inherited trip budget does not turn a request to shorten a verified purchase into budget allocation',async()=>{
  const {openEvidenceSession,cacheKey}=await import('../lib/assistant-evidence-cache.mjs');
  const trip=createTrip({city:'海城',startDate:'2026-12-01',endDate:'2026-12-02'});
  const scope={type:'place',place_id:'SITE1234',name:'湖畔游乐园'};
  const previous={intent:'place',single_adult_admission:true,admission_group:{value:3,quote:'三个成人'}};
  const quote='普通日场每人80元。[official]\n\n三人的门票预算240元。';
  const session=openEvidenceSession({tripId:trip.id,conversationId:'quote'});
  session.set('answer','latest',{answer:quote,sources:[{id:'official'}],blocks:[],scope,conditions:cacheKey([trip.id,trip.days,trip.party,0]),task:previous});
  const history=[{role:'user',content:'我和朋友三个成人进园。'},{role:'assistant',content:quote}];
  const input={question:'就告诉我们三个人进场要留多少，把其他解释拿掉。',trip,day:1,scope,memory:{revision:0,items:[],summary:[],history},recent_places:[],exclude_ids:[]};
  const data=async(_url,{body})=>{
    const ctx=JSON.parse(JSON.parse(body).messages[1].content);
    const choice=ctx.trip?{intent:'calculate',spending:{total:{value:600,quote:'600元'},per_person:false,per_day:false}}:{kind:'repeat_purchase'};
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(choice)}}]});
  };
  const result=await answerTravelQuestion(input,{DEEPSEEK_API_KEY:'fixture'},{modelFetch:data,evidenceSession:session});
  assert.equal(result.answer,quote);assert.deepEqual(result.sources,[{id:'official'}]);
  assert.equal(result.observability.usage.provider_calls,0);
});

test('a stay correction retains a verified walking start and the onward date without joining different districts',async()=>{
  const mk=(name,provider_id,x,category)=>({name,provider_id,category,city:'滨城',location:{longitude:x,latitude:30}});
  const places=[mk('湖湾(地铁站)','l',119.1,'地铁站'),mk('滨河公园','f',119.2,'公园'),mk('滨城北站','r',119.3,'火车站')];
  const stay={anchorName:places[0].name,leisureName:places[1].name,travelDate:'2026-12-02'};
  const run={model:async()=>({same_stay:true,purpose:'onward',area_anchor:'湖湾地铁站',leisure_anchors:['不存在的码头'],transport:'rail',departure:{source:'question',name:'滨城北站',quote:'换成滨城北站'}})};
  const call=async(priorStay)=>accommodationConnections({question:'换成滨城北站',city:'滨城',date:'2026-12-01',priorStay,run,
    search:async name=>({candidates:name==='不存在的码头'?[]:places}),route:async q=>{
      if(q.mode==='walking')return {alternatives:[{mode:'walking',distance_m:300,minutes:5}]};
      if(priorStay)assert.equal(q.departure_at,'2026-12-02T09:00:00+08:00');
      return {alternatives:[{minutes:20,steps:[{mode:'transit',line:'1号线'}]}]};
    }});
  const reused=await call(stay);assert.match(reused.answer,/滨河公园/);assert.match(reused.answer,/12-02/);
  const onlyTrain=await call(null);assert.equal(onlyTrain.needs_area,false);assert.match(onlyTrain.answer,/湖湾地铁站附近/);assert.match(onlyTrain.answer,/落点还没有核实/);
});

test('a relaxed itinerary selects sourced stops and drops unrelated side trips after composition',async()=>{
  const {conciseItinerary}=await import('../lib/concise-facts.mjs');
  const answer='沿河园看花。[a]\n\n老街吃午饭。[b]\n\n河畔听船歌。[c]\n\n异地车站也可租车。[d]';
  const result=await conciseItinerary(answer,{question:'轻松排一天',candidates:['沿河园','老街','河畔'].map(name=>({name}))},
    {model:async()=>({compact:true,morning:0,lunch:1,afternoon:2,evening:null})});
  assert.deepEqual(result.places,['沿河园','老街','河畔']);assert.doesNotMatch(result.answer,/租车/);assert.match(result.answer,/\[c\]/);
});


test('unused edit metadata cannot block a real budget request, on the first or repaired coordinator response',async()=>{
  const trip=createTrip({city:'海城',startDate:'2026-12-01',endDate:'2026-12-01'});
  const input={question:'我们有120元，已经付了20元，剩多少钱？',trip,day:1,scope:{type:'trip'},memory:{revision:0,items:[],summary:[],history:[]},recent_places:[]};
  const spend={total:{value:120,quote:'120元'},deductions:[{value:20,quote:'20元'}],per_person:false,per_day:false};
  const reply=v=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(v)}}]});
  for(const repair of [false,true]){
    let calls=0;
    const actual=await answerTravelQuestion(input,{DEEPSEEK_API_KEY:'fixture'},{modelFetch:async()=>{
      calls++;
      return reply(repair&&calls===1?{intent:'invalid'}:{intent:'calculate',operation:repair?null:{type:'none'},day:repair?null:1,spending:spend});
    }});
    assert.match(actual.answer,/100 元/);assert.equal(calls,repair?2:1);
  }
  const incompatible={intent:'optimize',operation:{type:'unrecognized'}};
  await assert.rejects(()=>answerTravelQuestion({...input,question:'重新安排已有活动'},{DEEPSEEK_API_KEY:'fixture'},{modelFetch:async()=>reply(incompatible)}),{code:'COORDINATOR_SCHEMA'});
});

test('a descriptive caption cannot replace the sight named in the preceding section',async()=>{
  const answer='**临水楼**\n\n看点在临江的旧船坞：可以看见来往船只和岸边石刻。[east]\n\n**照影桥**\n\n看点在脚下的桥洞：潮水穿过弧形大桥投下圆影。[west]';
  const run={model:async()=>({choices:[{id:'s0',name:'临水楼'},{id:'s1',name:'照影桥'}]})};
  const got=await conciseSights(answer,{question:'只挑两处',requested_count:2},run);
  assert.deepEqual(got.names,['临水楼','照影桥']);
  assert.match(got.answer,/临水楼，.*石刻。\[east\]/);
  assert.match(got.answer,/照影桥，.*圆影。\[west\]/);
  const noSupport='看点在船坞：晨间可以看见靠岸的木船。[east]\n\n看点在石壁：花草旁有依水留下的石刻。[west]';
  assert.equal(await conciseSights(noSupport,{requested_count:2},run),null);
});

test('the user chooses itinerary detail before the source clauses are ranked',async()=>{
  const {conciseItinerary}=await import('../lib/concise-facts.mjs');
  const answer='柳岸公园去看晨景。[a]\n\n老街坐下吃午饭。[b]\n\n博物馆看看船模。[c]\n\n郊外古寺另需坐车。[d]';
  const question='初次来，想一天走得慢一点。',roles=[];
  const run={model:async(role,data)=>{
    roles.push(role);
    if(role==='itinerary_layout'){assert.equal(data.question,question);assert.equal(data.rows,undefined);return {compact:true};}
    return {morning:'0',lunch:1,afternoon:2,evening:null};
  }};
  const compact=await conciseItinerary(answer,{question},run);
  assert.deepEqual(roles,['itinerary_layout','itinerary_outline']);
  const alreadyBound=await conciseItinerary(answer,{question,trip_context:{style:'brief',activities:[]}},
    {model:async role=>{assert.equal(role,'itinerary_outline');return {morning:0,afternoon:2};}});
  assert.match(alreadyBound.answer,/博物馆/);
  assert.match(compact.answer,/柳岸公园/);assert.match(compact.answer,/博物馆/);assert.doesNotMatch(compact.answer,/郊外/);
  assert.equal(await conciseItinerary(answer,{question:'要三天逐段详细路线。'},{model:async role=>{
    assert.equal(role,'itinerary_layout');return {compact:false};
  }}),null);
});
