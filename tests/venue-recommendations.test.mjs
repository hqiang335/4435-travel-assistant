import test from 'node:test';
import assert from 'node:assert/strict';
import {answerVenueRecommendations,venueProvider} from '../lib/venue-recommendations.mjs';
import {aliasCandidates,matchVenue,locateVenueAddress} from '../lib/venue-map-identity.mjs';
import {renderBlocks} from '../public/demo/assistant-blocks.js';

const city='杭州',anchor={name:'湖滨公园',city,provider_id:'BPARK01',location:{longitude:120,latitude:30}};
const domain={kind:'food',shelf:'meal'},context={city,domain,anchor,scope:'nearby'};
const name='青禾小馆（湖滨店）',first={name:'青禾小馆(杭州总店)',id:'BSHOP01',cityname:'杭州市',type:'餐饮服务;中餐厅',typecode:'050100',location:'120,30.0135',address:'湖滨路18号'};
const original='[**'+name+'**](https://example.com/store(branch))\n距公园约1.5公里。';
const venue={name,brand:'青禾小馆',distance_quote:'距公园约1.5公里',address:''};
const task={question:'附近想吃本地菜',intent:'discover',scope:'nearby',city,kinds:['restaurant'],entity:anchor};
async function replay({data=[first],text=original,rows=[venue],aliases={},failure=null,lookupFailure=false,geocodes=[],review,provider='meituan'}={}){
  const trace=[],events=[],queries=[],reviews=[];
  const signal=new AbortController().signal;
  const run={signal,trace,setRoute(){},publish(event){events.push(event);},report(){},tool:(_name,_input,work)=>work(),
    model:async(role,context)=>{
      if(role!=='supplier_venues')return aliases;
      reviews.push(context);return review??{keep:context.lines.map(([id])=>id),venues:rows};
    }};
  const supplier={provider,tool:'consult',ok:!failure,status:failure?'error':'ok',content:{text},error:failure?{code:failure}:null,sources:[]};
  const request=provider==='meituan'?task:{...task,question:'公园附近住哪里',kinds:['hotel']};
  const result=await answerVenueRecommendations(request,provider,{AMAP_WEB_SERVICE_KEY:'test'},{run,supplierResults:[supplier],
    providerFetch:async url=>{const u=new URL(url);
      if(u.pathname==='/v3/geocode/geo')return Response.json({status:'1',geocodes});
      // 地图候选发现检索（地图优先主源）：固定返回无候选，聚焦测选店定位。
      if(/\/v[35]\/place\/(?:around|text)$/.test(u.pathname)&&u.searchParams.has('location'))return Response.json({status:'1',pois:[]});
      assert.equal(u.pathname,'/v3/place/text');queries.push(u.searchParams.get('keywords'));
      if(lookupFailure)return new Response(null,{status:503});return Response.json({status:'1',pois:data});}});
  return {result,events,queries,reviews,cards:result.blocks.find(b=>b.type==='places')?.places||[]};
}

test('matching merchant, independent distance and a unique branch on the map retain a differently named flagship',async()=>{
  const {result,cards,queries,events}=await replay({text:'<answer>\n'+original+'\n</answer>'});
  assert.equal(result.answer,original);assert.equal(events[0].answer,original);assert.deepEqual(queries,[name,'青禾小馆']);
  assert.equal(cards[0].supplier_name,name);assert.equal(cards[0].name,first.name);assert.equal(cards[0].provider_id,first.id);
  assert.equal(cards[0].venue_alias.basis,'reported_distance');assert.equal(cards[0].supplier_rank,1);
  const html=renderBlocks({id:'M',content:result.answer,blocks:result.blocks,sources:[]});
  assert.match(html,/高德标为/);assert.match(html,/地图上看 1 家/);assert.ok(html.includes('href="https://example.com/store(branch)"'));assert.ok(!html.includes('**'));
});

test('two nearby branches stay separate even if the model volunteered one of the IDs',async()=>{
  const second={...first,id:'BSHOP02',name:'青禾小馆(公园南店)',address:'清河街9号',location:'120.001,30.0136'};
  const {result,cards}=await replay({data:[first,second],aliases:{matches:[{index:0,id:first.id}]}});
  assert.equal(cards.length,0);
  assert.equal(result.blocks[0].ambiguous[0].options.length,2);
  assert.equal(result.answer,original);
});

test('a general outlet designation and independently supported proximity allow a likely pin without a numeric quote',async()=>{
  const description='这家店就在公园附近',stub={...venue,distance_quote:description};
  const {cards}=await replay({text:original.split('\n')[0]+'\n'+description,rows:[stub],aliases:{conflicts:[{index:0,id:first.id,supplier_location:'湖滨',map_location:'杭州总店'}]}});
  assert.equal(cards[0].venue_alias.basis,'unique_near_anchor');assert.equal(cards[0].provider_id,first.id);
});

test('actual geographic conflicts veto a nearby alias even for the same merchant',async()=>{
  const {cards}=await replay({text:original+' 地址在城北公园。',rows:[{...venue,landmark:'城北公园'}],aliases:{conflicts:[{index:0,id:first.id,supplier_location:'城北公园',map_location:'湖滨路'}]}});
  assert.equal(cards.length,0);
});

test('a numbered address beside a map intersection can locate the same merchant despite different street descriptions',async()=>{
  const address='杭州市湖滨片区柳林街160号';
  const point={city:'杭州市',level:'门址',street:'柳林街',number:'160号',formatted_address:'浙江省杭州市柳林街160号',location:'120.0005,30.0135'};
  const road={...first,address:'湖滨路与江边巷交叉口东南200米'};
  const {cards}=await replay({data:[road],text:original.split('\n')[0]+'\n门店地址：'+address,rows:[{name,brand:'青禾小馆',address}],
    aliases:{conflicts:[{index:0,id:first.id,supplier_location:'柳林街',map_location:'湖滨路'}]},geocodes:[point]});
  assert.equal(cards[0].venue_alias.basis,'geocoded_address');assert.ok(cards[0].venue_alias.address_gap_m<60);
  const fetcher=async()=>Response.json({status:'1',geocodes:[{...point,level:'道路'},{...point,city:'上海市'},{...point,number:'19号',formatted_address:'杭州市柳林街19号'}]});
  assert.deepEqual(await locateVenueAddress(address,city,{AMAP_WEB_SERVICE_KEY:'test'},fetcher),[]);
});

test('distant places, another city, contradictory door numbers and invented names cannot create map actions',async()=>{
  const wrongCity={...first,cityname:'南京市'};
  const away={...first,location:'120,30.15'};
  const withAddress={...venue,address:'青云街22号'};
  for(const [data,rows,text] of [[[wrongCity],[venue],original],[[away],[venue],original],[[first],[withAddress],original+' 地址：青云街22号。'],[[first],[{...venue,name:'新商号'}],original]]){
    const {cards}=await replay({data,rows,text,aliases:{matches:[{index:0,id:first.id}]}});
    assert.equal(cards.length,0);
  }
});

test('a price or geographic quote from another listed business cannot corroborate an alias',async()=>{
  const {result,cards}=await replay({text:original.split('\n')[0]+'\n推荐另一家晚风小馆。距公园约1.5公里。',rows:[venue,{name:'晚风小馆'}]});
  assert.equal(cards.length,0);
  assert.ok(result.answer.includes('晚风小馆'));
});

test('hotel full names in alternative branch formats match, while city recommendations need independent alias evidence',()=>{
  const hotel={city,city_match:true,name:'松庭酒店(杭州南站店)',provider_id:'BHOTEL01',typecode:'100100',location:anchor.location};
  const stay={city,scope:'city',domain:{kind:'hotel',shelf:'stay'}};
  assert.equal(matchVenue({name:'松庭（金标）-杭州南站店'},[hotel],stay)?.provider_id,hotel.provider_id);
  assert.deepEqual(aliasCandidates({name:'松庭酒店（西湖店）',brand:'松庭'},[hotel],stay),[]);
});

test('a hotel can move its brand and branch punctuation; different buildings at the same street number remain distinct',()=>{
  const stay={...context,domain:{kind:'hotel',shelf:'stay'}};
  const hotel={city,city_match:true,provider_id:'BHOTEL01',location:anchor.location,typecode:'100100',name:'松庭酒店(杭州南站北广场店)',address:'云林路99号商场1幢1楼'};
  const alternate={...hotel,name:'松庭酒店(杭州南站店)',address:'云林路99号5幢',provider_id:'BHOTEL02'};
  const shop={name:'松庭杭州南站北广场酒店',address:'杭州市云林路99号1幢'};
  assert.equal(matchVenue(shop,[hotel,alternate],stay).provider_id,hotel.provider_id);
  const otherName={...shop,name:'松庭杭州南站站前中心酒店'};
  assert.deepEqual(aliasCandidates(otherName,[hotel,alternate],stay).map(c=>c.p.provider_id),[hotel.provider_id]);
  assert.equal(matchVenue(shop,[{...hotel,address:alternate.address}],stay),null);
});

test('a failed provider reports its own status and a failed lookup still returns the supplier answer',async()=>{
  const limited=await replay({failure:'rate_limited'});assert.match(limited.result.answer,/美团.*限额/);assert.equal(limited.queries.length,0);
  const missing=await replay({lookupFailure:true});assert.equal(missing.result.answer,original);assert.equal(missing.cards.length,0);
  const noNames=await replay({text:'这里适合先选商圈。',rows:[]});assert.equal(noNames.queries.length,0);assert.equal(noNames.result.answer,'这里适合先选商圈。');
});

test('only read-only single-domain venue selections use the specialist recommendation route',()=>{
  assert.equal(venueProvider(task),'meituan');assert.equal(venueProvider({...task,kinds:['hotel']}),'flyai');
  for(const change of [{intent:'navigate'},{intent:'optimize'},{area_only:true},{check_inventory:true},{kinds:['visit','restaurant']}])assert.equal(venueProvider({...task,...change}),null);
});

test('only admitted lines can become visible text, mapped candidates or streamed content for either specialist',async()=>{
  for(const provider of ['meituan','flyai']){
    const accepted=provider==='flyai'?'青禾酒店（湖滨店）':'青禾小馆（湖滨店）';
    const text=['把原景点换成锦里。',accepted,'领优惠券！'].join('\n');
    const review={keep:[2,800,'1'],venues:[{name:accepted},{name:'锦里'}]};
    const direct=await replay({provider,review,text,data:[]});
    assert.equal(direct.reviews[0].source,provider==='meituan'?'美团':'飞猪');
    assert.equal(direct.result.answer,accepted);assert.deepEqual(direct.result.blocks[0].venues,[accepted]);
    assert.equal(direct.events.length,1);assert.equal(direct.events[0].answer,accepted);
    const supporting=await replay({provider,review:{...review,needs_itinerary:true},text,data:[]});
    assert.equal(supporting.result.needs_itinerary,true);assert.deepEqual(supporting.events,[]);
    const empty=await replay({provider,review:{keep:['1',-1],venues:[{name:'锦里'}]},text});
    assert.deepEqual(empty.events,[]);assert.deepEqual(empty.queries,[]);assert.equal(empty.result.blocks[0].status,'unavailable');
    assert.doesNotMatch(empty.result.answer,/优惠券|锦里/);
  }
});

for(const outcome of ['two in second search','same one twice','one different shop each time']){
  const twoInSecond=outcome==='two in second search',complementary=outcome==='one different shop each time';
  test('an explicit two-restaurant request preserves the budget and confirmed outlets · '+outcome,async()=>{
    const supplierNames=['湖边小馆','新街饭屋','暂无线索'];
    const calls=[],published=[],trace=[];
    const run={signal:new AbortController().signal,started:Date.now(),usage:{model_calls:0,supplier_calls:0},limits:{models:14},
      setRoute(){},report(){},trace,publish:event=>published.push(event),tool:(_name,_input,work)=>work(),
      model:async(role,input)=>{assert.equal(role,'supplier_venues');return {keep:input.lines.map(([id])=>id),
        venues:input.lines.map(([,name])=>({name}))};}};
    const countFromCoordinator=twoInSecond?{}:{requested_count:2};
    const result=await answerVenueRecommendations({...task,...countFromCoordinator,question:'推荐两家附近的人均一百以内的餐馆',budget:100},
      'meituan',{AMAP_WEB_SERVICE_KEY:'fixture',MEITUAN_DEVELOPER_TOKEN:'fixture',MEITUAN_ENABLED:'1'},{run,supplierProviders:['meituan'],
        supplierQuery:async query=>{
          calls.push(query.question);
          const names=calls.length===2&&complementary?[supplierNames[1],supplierNames[2]]:
            [supplierNames[0],calls.length===2&&twoInSecond?supplierNames[1]:supplierNames[2]];
          const text=names.map(name=>complementary?'['+name+'](https://www.meituan.com/'+supplierNames.indexOf(name)+')':name).join('\n');
          return {ok:true,status:'ok',provider:'meituan',tool:'consult',content:{text},sources:[],metrics:{requests:1}};
        },
        providerFetch:async raw=>{
          const word=new URL(raw).searchParams.get('keywords'),i=supplierNames.indexOf(word);
          const pois=i>=0&&i<2?[{...first,id:'BLOCAL0'+i,name:word,biz_ext:{cost:'66'}}]:[];
          return Response.json({status:'1',count:String(pois.length),pois});
        }});
    const cards=result.blocks.find(b=>b.type==='places').places;
    assert.equal(calls.length,2);assert.match(calls[1],/暂无线索/);
    assert.deepEqual(cards.map(p=>p.name),supplierNames.slice(0,twoInSecond||complementary?2:1));
    assert.ok(cards.every(p=>p.average_spend<=100));assert.equal(published.filter(e=>e.complete).length,1);
    assert.deepEqual(trace.find(e=>e.stage==='venue_coverage'),{stage:'venue_coverage',requested:2,first:1,alternative:twoInSecond?2:1,...(complementary&&{combined:2})});
    if(complementary){
      for(const [index,name] of supplierNames.slice(0,2).entries())assert.ok(result.answer.includes('['+name+'](https://www.meituan.com/'+index+')'));
      assert.doesNotMatch(result.answer,/暂无线索/);assert.equal(result.sources.length,2);assert.equal(result.supplier_results.length,2);
    }
  });
}

test('empty full-title and brand reads can recover a punctuation-free merchant query without dropping the source name',async()=>{
  const sourceName='青禾·湖滨小馆（西湖店）',mapName='青禾湖滨小馆(西湖店)',queries=[],order=[];
  const run={signal:new AbortController().signal,trace:[],usage:{supplier_calls:0},setRoute(){},report(){},publish(){},
    tool:(_n,_a,work)=>work(),model:async(role,ctx)=>{
      assert.equal(role,'supplier_venues');return {keep:ctx.lines.map(([id])=>id),venues:[{name:sourceName,brand:'青禾',address:'湖滨路18号'}]};
    }};
  const result=await answerVenueRecommendations({...task,entity:anchor},'meituan',{AMAP_WEB_SERVICE_KEY:'fixture',MEITUAN_DEVELOPER_TOKEN:'fixture',MEITUAN_ENABLED:'1'},{
    run,supplierQuery:async()=>{order.push('supplier');return {provider:'meituan',tool:'consult',ok:true,status:'ok',content:{text:sourceName+'\n地址：湖滨路18号'},sources:[]};},
    providerFetch:async url=>{const u=new URL(url),query=u.searchParams.get('keywords');
      if(/\/v[35]\/place\/around$/.test(u.pathname)&&u.searchParams.has('location'))return Response.json({status:'1',pois:[]});
      order.push('map');queries.push(query);
      return Response.json({status:'1',pois:query==='青禾 湖滨小馆(西湖店)'?[{...first,name:mapName}]:[]});}
  });
  assert.deepEqual(order.slice(0,2),['supplier','map']); // 美团同步返回；地图发现检索随后（有内部节流延迟）
  assert.ok(queries.includes('青禾 湖滨小馆(西湖店)'),JSON.stringify({queries,result}));
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].supplier_name,sourceName);
  assert.equal(result.blocks.find(b=>b.type==='places').places[0].provider_id,first.id);
  assert.ok(result.answer.includes(sourceName));
});

test('a supplier busy message is an unavailable service, not a failed venue-name lookup',async()=>{
  const {result,queries}=await replay({text:'很抱歉～小团现在有点忙不过来了，可以先告诉我你的需求，一有空马上回复您',rows:[]});
  assert.match(result.answer,/暂时繁忙/);assert.equal(result.blocks[0].reason,'upstream_busy');assert.equal(queries.length,0);
});
