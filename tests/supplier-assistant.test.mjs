import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip} from '../public/demo/trip.js';
import {answerTravelQuestion,handleTravelAssistantRequest} from '../lib/travel-assistant.mjs';
import {answerPlaceQuestion} from '../lib/place-assistant.mjs';
import {collectBaseEvidence,collectSupplierEvidence,supplementEvidence,writeEvidenceAnswer} from '../lib/assistant-research.mjs';
import {createPlaceDiscovery} from '../lib/place-discovery.mjs';
import {safeMarkdown} from '../public/demo/assistant-blocks.js';

const env={DEEPSEEK_API_KEY:'unit-model-secret',AMAP_WEB_SERVICE_KEY:'unit-amap-secret'};
const source={id:'supplier-meituan-test',label:'美团查询所附资料',provider:'meituan',url:'https://example.com/travel',verified:false};
const supplier={ok:true,status:'ok',provider:'meituan',tool:'consult',result_kind:'supplier_advice',queried_at:'2026-11-14T12:00:00Z',content:{text:'供应商建议：景区有历史建筑，适合安排散步；具体预约须核对。'},sources:[source],items:[],coverage:{verified:false,original_reviews:false},metrics:{requests:1}};
const failed={ok:false,status:'error',provider:'flyai',content:{text:''},sources:[],items:[],error:{code:'timeout',message:'查询超时'},metrics:{requests:1}};
const old={id:'BOLD0001',name:'旧中心点',cityname:'成都市',location:'104,30',typecode:'110000',type:'风景名胜'};
const restaurant={id:'BRESTA01',name:'远处川菜馆',cityname:'成都市',address:'成都其他街区',location:'104.2,30.2',typecode:'050100',type:'餐饮服务;中餐厅',business:{rating:'4.6',cost:'70',tag:'川菜'}};
const site={id:'BNEW0001',name:'测试景区',cityname:'成都市',address:'成都示例街',location:'104.01,30.01',typecode:'110000',type:'风景名胜'};
const complete=value=>Response.json({model:'unit-returned-model',choices:[{message:{content:JSON.stringify(value)},finish_reason:'stop'}],usage:{prompt_tokens:30,completion_tokens:20}});
const inputFor=(question,scope={type:'trip'})=>({question,trip:createTrip({city:'成都',startDate:'2026-11-21',endDate:'2026-11-21'}),day:1,scope,memory:{revision:0,items:[],summary:[],history:[]},recent_places:[],exclude_ids:[]});

test('city request precedes old anchor handling, retains partial supplier success and never mutates the trip',async()=>{
 const input=inputFor('整个成都最推荐的餐厅',{type:'place',place_id:old.id,name:old.name}),before=structuredClone(input.trip),requests=[];
 let calls=0,writerInput;
 const result=await answerTravelQuestion(input,env,{supplierResults:[supplier,failed],allowWebResearch:false,
  providerFetch:async url=>{const u=new URL(url);requests.push(u);assert.ok(!u.pathname.endsWith('/around'));return Response.json({status:'1',pois:[u.pathname.endsWith('/detail')?old:restaurant]});},
  modelFetch:async(url,{body})=>{calls++;const request=JSON.parse(body);if(calls===1)return complete({intent:'clarify',scope:'nearby',anchor:'需要一个街区',clarification:'哪个街区？'});writerInput=JSON.parse(request.messages[1].content);return complete({answer:'可以先比较川菜等场景，美团建议提供了参考。[supplier-meituan-test]',selected:[{id:restaurant.id,reason:'已核对同城，参考人均在预算附近。'}],tip:'按口味选择，不必围绕旧中心点。',needs_research:[]});},
 });
 assert.equal(result.task.scope,'city');assert.equal(result.task.anchor,null);assert.ok(requests.some(u=>u.pathname.endsWith('/text')&&u.searchParams.get('region')==='成都'));
 assert.equal(writerInput.supplier_results[0].content.text,supplier.content.text);assert.equal(writerInput.supplier_results[0].coverage.verified,false);
 assert.ok(result.blocks.some(b=>b.type==='places'&&b.places.some(p=>p.provider_id===restaurant.id)));
 assert.deepEqual(result.blocks.filter(b=>b.type==='supplier_advice').map(b=>b.text),[supplier.content.text]);
 assert.match(result.answer,/小贴士/);assert.equal(result.supplier_results.find(r=>r.provider==='flyai').error.code,'timeout');assert.deepEqual(input.trip,before);
});

test('city discovery uses city text search without coordinates and unknown spend does not satisfy a hard budget',async()=>{
 const paths=[];
 const discovery=createPlaceDiscovery(env,{providerFetch:async url=>{const u=new URL(url);paths.push(u);return Response.json({status:'1',pois:[restaurant,{...restaurant,id:'BNOPRICE',name:'未知价格店',business:{rating:'4.9'}}]});}});
 const result=await discovery.search({city:'成都',scope:'city',kinds:['restaurant'],budget:80});
 assert.deepEqual(result.candidates.map(p=>p.provider_id),[restaurant.id]);assert.equal(paths[0].searchParams.has('location'),false);assert.equal(paths[0].searchParams.has('radius'),false);
});

test('compound place answer keeps useful supplier material while Search supplements only the policy gap',async()=>{
 const input=inputFor('测试景区有什么特色、需要预约吗、逛多久',{type:'place',place_id:site.id,name:site.name});
 let models=0,webCalls=0,writerInput;
 const result=await answerTravelQuestion(input,env,{supplierResults:[supplier],
  providerFetch:async()=>Response.json({status:'1',pois:[site]}),
  webFetch:async()=>{webCalls++;return Response.json({results:[{url:'https://official.example/guide',title:'测试景区参观指南',content:'测试景区有历史建筑。入场预约规则需要按参观日期查看官方入口。'}]});},
  modelFetch:async(url,{body})=>{models++;if(models===1)return complete({intent:'place',anchor:site.name,answer_kind:'guide',topics:['特色','预约','停留']});writerInput=JSON.parse(JSON.parse(body).messages[1].content);return complete({answer:'**特色**\n可关注历史建筑和散步体验。[supplier-meituan-test]\n\n**预约**\n还需要按访问日期核对具体规则。\n\n**停留**\n可按自己的兴趣安排，不将建议当成官方要求。',selected:[],needs_research:[]});},
 });
 assert.equal(webCalls,1);assert.equal(result.research_status.research_reason,'policy_verification');assert.equal(writerInput.articles.length,1);assert.equal(writerInput.place.provider_id,site.id);
 assert.match(result.answer,/特色/);assert.match(result.answer,/预约/);assert.match(result.answer,/停留/);assert.ok(result.blocks.some(b=>b.type==='supplier_advice'));
});

test('Search is disabled in a controlled source-only comparison and unavailable configuration is explicit',async()=>{
 const context={question:'需要预约吗',city:'成都',topics:['预约'],supplier_results:[supplier]};
 let calls=0;
 const disabled=await supplementEvidence(context,env,{allowWebResearch:false,webFetch:async()=>{calls++;throw Error('not allowed');}});
 assert.equal(calls,0);assert.equal(disabled.research_reason,null);
 const missing=await supplementEvidence(context,{},{});assert.equal(missing.errors[0].code,'not_configured');
});

test('shared writer retains a complete long answer and source IDs without imposing an output length quota',async()=>{
 const answer='具体看点与旅行建议。'.repeat(800)+'[supplier-meituan-test]';let observed;
 const result=await writeEvidenceAnswer({question:'详细介绍',city:'成都',supplier_results:[supplier],sources:[]},env,{onWriterInput:value=>observed=value,
  modelFetch:async(url,{body})=>{const sent=JSON.parse(body);assert.equal(sent.max_tokens,undefined);assert.equal(sent.max_completion_tokens,undefined);return complete({answer,tip:'',selected:[],needs_research:[]});},
 });
 assert.equal(result.answer,answer);assert.ok(result.answer.length>6500);assert.equal(result.sources[0].id,source.id);assert.equal(observed.model,'deepseek-flash');assert.ok(!JSON.stringify(observed).includes(env.DEEPSEEK_API_KEY));
});

test('writer repairs citation shapes observed in the real R2 and R4 comparison without deleting ordinary brackets',async()=>{
 const id='supplier-meituan-3aaf7d4e-e1e9-46ab-a482-0494db27effe-2';
 const sources=[{...source,id,label:'成都宴资料线索'}];let context;
 // Actual failure shapes from local-initial-comparison: R4 prefixes the field
 // name and R2 invents a supplier-prose placeholder instead of a source ID.
 const observed='美团建议“成都宴（桐梓林店）”为黑珍珠一钻、适合商务宴请[source_id:'+id+']；美团小团另给出一组平台建议[供应商原文]。平台资料['+id.replace(/^supplier-/,'供应商-')+']。菜单上的[素食]或[vegan]标签仍需自行核对。';
 const result=await writeEvidenceAnswer({question:'按场景推荐',city:'成都',sources},env,{onWriterInput:input=>context=JSON.parse(input.messages[1].content),modelFetch:async()=>complete({answer:observed+'平台资料[citation:1][citation:999]',tip:'平台建议[1]；[source_id:supplier-meituan-missing]不是可引用来源。',selected:[],needs_research:[]})});
 assert.match(result.answer,new RegExp('\\['+id+'\\]'));assert.ok(!result.answer.includes('[source_id:'));assert.ok(!result.answer.includes('[供应商原文]'));
 assert.ok(result.answer.includes('[素食]或[vegan]'));assert.ok(!result.answer.includes('[供应商-'));assert.ok(!result.answer.includes('[citation:'));assert.equal(context.citation_sources[0].number,1);assert.equal(context.citation_sources[0].citation,'['+id+']');
 assert.equal(result.tip,'平台建议['+id+']；不是可引用来源。');assert.equal(result.sources[0].id,id);
 const html=safeMarkdown(result.answer,result.sources);assert.ok(html.includes('href="https://example.com/travel"'));assert.match(html,/>\[1\]<\/a>/);
});

test('base evidence gives the shared writer curated text, not merely official links',async()=>{
 const evidence=await collectBaseEvidence({question:'预约',city:'成都',scope:'place',entity:{provider_id:'B001C7Y7I2'}},env,{providerFetch:async()=>Response.json({status:'1',pois:[{...site,id:'B001C7Y7I2',name:'四川博物院'}]})});
 assert.ok(evidence.place.content.facts.some(f=>f.topic==='预约'));assert.ok(evidence.sources.some(s=>s.id==='museum-guide'));
});

test('the standalone bound place endpoint uses the same supplier writer and preserves source-only permissions',async()=>{
 let webCalls=0,modelCalls=0;
 const result=await answerPlaceQuestion({question:'推荐菜是什么',city:'成都',provider_id:restaurant.id},env,{supplierResults:[supplier],allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:[restaurant]}),webFetch:async()=>{webCalls++;throw Error('not allowed');},modelFetch:async()=>{modelCalls++;return complete({answer:'资料只提供一般建议，尚不能确认本店当前菜品。[supplier-meituan-test]',selected:[],needs_research:['分店菜单']});}});
 assert.equal(modelCalls,1);assert.equal(webCalls,0);assert.equal(result.place.provider_id,restaurant.id);assert.ok(result.blocks.some(b=>b.type==='supplier_advice'));
});

test('public request cannot inject frozen supplier evidence or disable research permissions',async()=>{
 const input={...inputFor('从哪里出发'),supplierResults:[supplier],allowWebResearch:false};let calls=0;
 const response=await handleTravelAssistantRequest(new Request('https://demo.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'supplier-injection-test'},body:JSON.stringify(input)}),env,{modelFetch:async()=>{calls++;return complete({intent:'clarify',clarification:'请告诉我起点。'});}});
 const result=await response.json();assert.equal(calls,1);assert.equal(result.blocks.length,0);assert.ok(!JSON.stringify(result).includes(supplier.content.text));
});

test('configured production supplier transport is actually called and counted, without frozen evidence',async()=>{
 let supplierCalls=0,models=0,writerInput;
 const input=inputFor('整个成都有什么餐厅推荐');
 const result=await answerTravelQuestion(input,{...env,MEITUAN_DEVELOPER_TOKEN:'unit-meituan-secret'},{allowWebResearch:false,
  supplierFetch:async(url,{body,headers})=>{supplierCalls++;assert.equal(new URL(url).hostname,'mcp-open-cater.meituan.com');assert.equal(headers.Authorization,'unit-meituan-secret');assert.match(body,/成都/);return Response.json({code:0,data:'美团返回：按川菜和火锅比较，适合不同口味。 https://example.com/restaurant'});},
  providerFetch:async()=>Response.json({status:'1',pois:[restaurant]}),
  modelFetch:async(url,{body})=>{models++;if(models===1)return complete({intent:'discover',scope:'city',kinds:['restaurant']});writerInput=JSON.parse(JSON.parse(body).messages[1].content);return complete({answer:'平台建议按菜系比较，以下地点已在高德核对。',selected:[],needs_research:[]});},
 });
 assert.equal(supplierCalls,1);assert.equal(result.observability.usage.supplier_calls,1);assert.equal(writerInput.supplier_results[0].status,'ok');
 assert.match(result.blocks.find(b=>b.type==='supplier_advice').text,/美团返回/);assert.ok(!JSON.stringify(result).includes('unit-meituan-secret'));
});

test('a missing map identity preserves supplier text without claiming a verified map place',async()=>{
 let models=0,writerInput;
 const result=await answerTravelQuestion(inputFor('未知景区有什么特色'),env,{supplierResults:[supplier],allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:[]}),
  modelFetch:async(url,{body})=>{models++;if(models===1)return complete({intent:'place',anchor:'未知景区'});writerInput=JSON.parse(JSON.parse(body).messages[1].content);return complete({answer:'平台给出了旅行建议；此地点尚未在地图核对。',needs_research:[]});},
 });
 assert.equal(writerInput.place,null);assert.equal(writerInput.entity.name,'未知景区');assert.equal(writerInput.errors[0].stage,'place_identity');
 assert.ok(result.blocks.some(b=>b.type==='supplier_advice'));assert.ok(!result.blocks.some(b=>b.type==='places'));
});

test('a single mismatching restaurant branch is not silently bound as base evidence',async()=>{
 const result=await collectBaseEvidence({question:'有什么推荐菜',city:'成都',scope:'place',entity:{name:'川菜馆(北店)'}},env,{providerFetch:async()=>Response.json({status:'1',pois:[{...restaurant,name:'川菜馆(南店)'}]})});
 assert.equal(result.place,null);assert.equal(result.errors[0].code,'ambiguous');assert.deepEqual(result.sources,[]);
});

// Names/IDs/categories mirror the real v13 Amap candidates that previously
// returned a clarification before any supplier call. These are fixture replays.
for(const sample of [
 {name:'宽窄巷子',question:'宽窄巷子怎么玩、有什么体验、怎么安排顺序？',places:[
  {id:'B001C7YCM4',name:'宽窄巷子景区',typecode:'061000|110000',type:'购物服务;特色商业街|风景名胜;旅游景点'},
  {id:'BV10536811',name:'宽窄巷子(地铁站)',typecode:'150500',type:'交通设施服务;地铁站'},
  {id:'B0FFHHHXGE',name:'宽窄巷子步行街',typecode:'061001|190301',type:'购物服务;步行街|地名地址信息;道路名'}]},
 {name:'青羊宫',question:'青羊宫有什么值得看、需要预约吗、逛多久？',places:[
  {id:'B001C04CFE',name:'青羊宫',typecode:'110205',type:'风景名胜;寺庙道观'},
  {id:'BV10707810',name:'青羊宫(地铁站)',typecode:'150500',type:'交通设施服务;地铁站'},
  {id:'B0KUN7L6NW',name:'青羊宫',typecode:'190700',type:'地名地址信息;热点地名'}]},
 {name:'大妙火锅宽窄店',question:'四人微辣，大妙火锅宽窄店推荐怎么点菜？',places:[
  {id:'B001C8P4OQ',name:'大妙火锅(宽窄店)',typecode:'050117',type:'餐饮服务;中餐厅;火锅店'}]},
])test('unbound place research continues with the live candidate shape: '+sample.name,async()=>{
 let calls=0,writerInput,supplierInput;
 const input=inputFor(sample.question),before=structuredClone(input.trip);
 const result=await answerTravelQuestion(input,{...env,MEITUAN_DEVELOPER_TOKEN:'unit-configured-token'},{allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:sample.places.map(p=>({...p,cityname:'成都市',location:'104.05,30.66'}))}),
  supplierQuery:async request=>{supplierInput=request;return supplier;},
  modelFetch:async(_url,{body})=>{calls++;if(calls===1)return complete({intent:'place',anchor:sample.name,scope:'inside'});writerInput=JSON.parse(JSON.parse(body).messages[1].content);return complete({answer:'平台提供了有关地点的建议，具体门店和政策仍按对应来源确认。',selected:[],needs_research:[]});},
 });
 assert.equal(calls,2);assert.equal(supplierInput.entity.name,sample.name);assert.equal(supplierInput.entity.provider_id,undefined);
 assert.equal(writerInput.place,null);assert.equal(writerInput.errors[0].code,'ambiguous');
 assert.ok(result.blocks.some(b=>b.type==='supplier_advice'));assert.ok(!result.blocks.some(b=>b.type==='places'));assert.deepEqual(input.trip,before);
});

test('a selected different branch cannot replace the named branch during read-only research',async()=>{
 let calls=0,supplierInput;
 const result=await answerTravelQuestion(inputFor('大妙火锅(北店)有什么推荐菜',{type:'place',place_id:restaurant.id}),{...env,MEITUAN_DEVELOPER_TOKEN:'unit-configured-token'},{allowWebResearch:false,
  providerFetch:async()=>Response.json({status:'1',pois:[{...restaurant,name:'大妙火锅(南店)'}]}),supplierQuery:async request=>{supplierInput=request;return supplier;},
  modelFetch:async()=>++calls===1?complete({intent:'place',anchor:'大妙火锅(北店)'}):complete({answer:'仅提供北店相关建议，尚未核对地图分店。',needs_research:[]}),
 });
 assert.equal(supplierInput.entity.name,'大妙火锅(北店)');assert.equal(supplierInput.entity.provider_id,undefined);assert.equal(result.place,null);
});

test('ambiguous navigation still requires a selected destination and never calls suppliers',async()=>{
 let calls=0,supplierCalls=0;
 const result=await answerTravelQuestion(inputFor('怎么去青羊宫'),{...env,MEITUAN_DEVELOPER_TOKEN:'unit-configured-token'}, {
  providerFetch:async()=>Response.json({status:'1',pois:[{...site,id:'B001C04CFE',name:'青羊宫'},{...site,id:'B0KUN7L6NW',name:'青羊宫',type:'地名地址信息;热点地名'}]}),
  supplierQuery:async()=>{supplierCalls++;return supplier;},modelFetch:async()=>{calls++;return complete({intent:'navigate',anchor:'青羊宫',destination:'青羊宫'});},
 });
 assert.equal(calls,1);assert.equal(supplierCalls,0);assert.match(result.answer,/哪一个地点/);assert.ok(result.blocks.some(b=>b.type==='places'));
});

test('supplier queries retain parsed follow-up conditions and user history',async()=>{
 let received;
 await collectSupplierEvidence({question:'换几家',city:'成都',scope:'city',budget:150,kinds:['restaurant'],keyword:'川菜',exclude_terms:['火锅'],exclude_ids:['BRESTA01'],excluded_places:[{provider_id:'BRESTA01',name:'远处川菜馆'}],history:[{role:'user',content:'不要辣'},{role:'assistant',content:'未经确认的建议'}]},env,{supplierProviders:['meituan'],supplierQuery:async input=>{received=input;return supplier;}});
 assert.equal(received.preferences.budget,150);assert.deepEqual(received.preferences.exclude_terms,['火锅']);assert.equal(received.preferences.excluded_places[0].name,'远处川菜馆');
 assert.deepEqual(received.preferences.user_history,[{role:'user',content:'不要辣'}]);
});
