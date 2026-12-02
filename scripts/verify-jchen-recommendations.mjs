// Real read-only supplier, model and AMap integration. No personal Trip or saves.
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createFlyaiBridgeHandler} from '../services/flyai-bridge/bridge.mjs';
let bridge;
if(!process.env.FLYAI_BRIDGE_URL&&process.env.FLYAI_API_KEY&&process.env.FLYAI_BRIDGE_TOKEN){
  bridge=createServer(createFlyaiBridgeHandler());await new Promise(resolve=>bridge.listen(0,'127.0.0.1',resolve));
  process.env.FLYAI_BRIDGE_URL='http://127.0.0.1:'+bridge.address().port;
}
import {answerVenueRecommendations} from '../lib/venue-recommendations.mjs';
import {createRuntime} from '../lib/agent-runtime.mjs';
import {amapFetch} from '../lib/amap-fetch.mjs';
import {resolve_places} from '../lib/place-service.mjs';
import {resolveMapName} from '../lib/place-name-resolution.mjs';
const out=process.env.EVIDENCE_DIR||'evidence/assistant-recovery/jchen/live-recommendations';
await mkdir(out,{recursive:true});
for(const [provider,kinds,anchor,question] of [
  ['meituan',['restaurant'],'宽窄巷子景区','成都宽窄巷子附近推荐两家能吃到辣味本地菜的具体餐馆，人均每餐120元以内，给完整分店名和门店地址。'],
  ['flyai',['hotel'],'成都太古里','成都太古里周边推荐两家位置方便的具体酒店，给完整酒店名和准确地址。此次先比较位置，不查实时房价或库存。']
]){
  const order=[],raw=[],run=createRuntime(process.env,{deadline:120000});run.conversationCapacity();
  const providerFetch=(url,opts)=>{const path=new URL(url).pathname;order.push({type:'map',path});run.providerAttempt({path,attempt:1});return amapFetch(url,opts);};
  try{
    const result=await answerVenueRecommendations({question,traveler_request:question,city:'成都',intent:'discover',scope:'nearby',answer_kind:'recommendations',
      kinds,topics:['recommendations'],entity:{name:anchor,city:'成都'},preferences:[],history:[],requested_count:2,
      ...(provider==='meituan'?{budget:120}:{})},provider,process.env,{run,signal:run.signal,providerFetch,
      onSupplierResult:result=>{order.push({type:'recommendation_received'});raw.push({provider:result.provider,status:result.status,text:result.content?.text,error:result.error});},
      resolveVenueAnchor:async()=>{const r=await resolveMapName(anchor,{city:'成都',signal:run.signal,search:text=>resolve_places({city:'成都',text},process.env,providerFetch)});return r.place;}});
    const places=result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places);
    const summary={provider,mode:'real supplier + live configured model + real AMap; public sample query; no writes',
      checked_at:new Date().toISOString(),question,order,raw,
      checks:{supplier_before_map:order.findIndex(x=>x.type==='recommendation_received')>=0&&order.findIndex(x=>x.type==='recommendation_received')<order.findIndex(x=>x.type==='map'),
        no_radius_discovery:!order.some(x=>x.path?.endsWith('/around')),received_recommendations:!!result.blocks.find(b=>b.type==='venue_source')?.venues?.length,
        mapped:places.length>0},result,observability:run.finish()};
    await writeFile(out+'/'+provider+'.json',JSON.stringify(summary,null,2));
    console.log(provider,JSON.stringify(summary.checks),places.map(p=>({recommended:p.supplier_name,map:p.name,id:p.provider_id})));
  }catch(error){
    await writeFile(out+'/'+provider+'.json',JSON.stringify({provider,error:error.message,order,observability:run.finish()},null,2));
    console.log(provider,'FAILED',error.message);
  }finally{run.dispose();}
}

if(bridge)await new Promise(resolve=>bridge.close(resolve));
