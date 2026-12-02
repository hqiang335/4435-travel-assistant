// Same live model and synthetic, fixed map/supplier evidence for each pinned implementation.
// Never accepts a proposal or reads personal browser storage. Output distinguishes this from live service QA.
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {createTrip,placeReference} from '../public/demo/trip.js';
import {records,fixtureMap} from '../tests/fixtures/conversation-trip.mjs';

const candidate=fileURLToPath(new URL('..',import.meta.url));
const versions={pr50:'/private/tmp/manxing-assistant-comparison-20261201/pr50',current:'/private/tmp/manxing-assistant-comparison-20261201/current',candidate};
const venues=[
  {id:'BRECOV001',name:'宽席·我家小院(熊猫基地店)',type:'餐饮服务',typecode:'050100',location:'104.158,30.738',business:{rating:'4.5',cost:'88'}},
  {id:'BRECOV002',name:'陈有才江湖菜·自贡头牌火爆菜(太古里店)',type:'餐饮服务',typecode:'050100',location:'104.081,30.655',business:{rating:'4.5',cost:'65'}},
  {id:'BRECOV003',name:'四川美术馆',type:'美术馆',typecode:'140100',location:'104.065,30.663',business:{rating:'4.5'}},
  {id:'BRECOV004',name:'四川科技馆',type:'科技馆',typecode:'140100',location:'104.066,30.663',business:{rating:'4.5'}}
  ].map(p=>({...p,cityname:'成都市',citycode:'028',adcode:'510105',address:'成都市',photos:[]}));
const places=[...records,...venues];
const diningVisits=[
  {...records[0],name:'成都大熊猫繁育研究基地',location:'104.149,30.739'},
  {...records[1],name:'成都武侯祠博物馆',location:'104.048,30.646'},
  {...records[2],name:'宽窄巷子景区',location:'104.052,30.670'},
  {...records[2],id:'BRECOV005',name:'成都太古里',location:'104.082,30.653'}
];
function tripFor(id){
  const trip=createTrip({city:'成都',startDate:'2026-12-01',endDate:id==='reschedule'?'2026-12-02':'2026-12-01',title:'隔离助手验收'});
  if(['brief','draft'].includes(id))return trip;
  for(const p of records.slice(0,3)){const ref=placeReference({provider_id:p.id,name:p.name,typecode:p.typecode,city:'成都'});trip.place_refs[ref.id]=ref;}
  trip.activities=Object.values(trip.place_refs).map((p,i)=>({id:['park','lanes','museum'][i],place:p.id,day:1,duration:i===1?180:60,duration_source:'manual',travel_mode:'walking',route_choice:0}));
  if(id==='addition')trip.activities=trip.activities.slice(0,2);
  if(id==='rain')Object.assign(trip.activities[0],{locked:true,fixed:540,meal_breaks:[{meal:'lunch',minutes:60,earliest:720}]});
  if(id==='dining'){
    trip.place_refs={};
    trip.activities=diningVisits.map((p,i)=>{const ref=placeReference({provider_id:p.id,name:p.name,typecode:p.typecode,city:'成都'});trip.place_refs[ref.id]=ref;
      return {id:['park','lanes','museum','taikoo'][i],place:ref.id,day:1,duration:[180,90,90,90][i],duration_source:'manual',travel_mode:'auto',route_choice:0};});
    trip.activities[0].meal_breaks=[{meal:'lunch',minutes:60,earliest:720}];
    trip.activities[3].meal_breaks=[{meal:'dinner',minutes:60,earliest:1050}];
  }
  return trip;
}
export const recoveryCases={
  draft:['帮我规划成都一天的行程','喜欢历史文化、建筑和特色街区，节奏轻松一点。你来选三站，先给我行程草案，不要排进正式行程。','午餐先留一小时，具体餐馆以后再选。请在刚才草案上调整，仍然只讨论草案。','把刚才草案排进这一天，保留三站和午餐空档，给我正式预览。'],
  brief:['帮我做旅游攻略','想看人文历史、吃当地特色，不想太赶。按你的判断选三站，九点开始，午餐留一个小时，餐馆先不定，给我完整预览。'],
  revision:['把今天第一站改成45分钟，第二站改成90分钟，第三站保留原样，先给我预览。','先只告诉我正式行程第一站现在还是多久，不要改草案。','在刚才草案上把第二站改成75分钟，其他修改保留。'],
  dining:['请核对宽席·我家小院(熊猫基地店)和陈有才江湖菜·自贡头牌火爆菜(太古里店)的位置，先不改行程。','午餐选宽席、晚餐选陈有才，填入这两餐空档，原景点都保留，给我联合预览。'],
  addition:['宽窄巷子保持3小时，在它后面加四川美术馆和四川科技馆，其他原站和停留保持，新增两站的停留你来估计。请直接给完整联合预览。'],
  rain:['假设下午下雨，请帮我把下午两站换成两个室内场馆，你来选择组合并给预览。上午人民公园九点的固定安排保持，不要说成真实天气预报。'],
  reschedule:['把整趟行程往后推一周，仍然是两天，已有站点不增删，历史账目的日期和金额保持，先给我预览。']
};
const out=process.env.EVIDENCE_DIR||resolve(candidate,'evidence/assistant-recovery');
await mkdir(out,{recursive:true});
const selectedVersions=(process.env.VERSIONS||'pr50,current,candidate').split(',');
const selectedCases=(process.env.CASES||Object.keys(recoveryCases).join(',')).split(',');
function checks(id,input,result,index){
  const p=result.blocks?.find(b=>b.type==='proposal')?.proposal;
  const checks={reply_ok:result.ok===true,no_unrelated_two_date_requirement:!result.answer?.includes('至少两个已有日期'),no_implicit_accept:!result.accept_preview};
  if(['brief','draft'].includes(id)&&index===0){checks.useful_followup=/[？?]|更想|偏好|兴趣|节奏|选择/.test(result.answer||'');checks.no_unrequested_preview=!p;}
  if(id==='draft'&&[1,2].includes(index)){checks.discussion_draft=result.discussion_draft===true||result.blocks?.some(b=>b.type==='itinerary_draft');checks.no_formal_preview=!p;checks.formal_trip_unchanged=input.trip.activities.length===0;checks.draft_has_schedule=(result.answer.match(/\d{1,2}[:：]\d{2}/g)||[]).length>=4;checks.draft_has_lunch=/午餐|午间/.test(result.answer);checks.usable_cards=result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places).length>=2;}
  if(id==='draft'&&index===3){checks.preview=!!p;checks.three_visits=p?.next.activities.filter(a=>a.visit_kind!=='meal').length===3;checks.lunch_reserved=p?.next.activities.some(a=>a.meal_breaks?.some(b=>b.meal==='lunch'));}
  if(id==='brief'&&index===1){checks.preview=!!p;checks.three_visits=p?.next.activities.filter(a=>a.visit_kind!=='meal').length===3;}
  if(id==='revision'&&index===0){checks.preview=!!p;checks.durations=JSON.stringify(p?.next.activities.map(a=>a.duration))===JSON.stringify([45,90,60]);}
  if(id==='revision'&&index===1){checks.read_preserves_preview=!p&&(result.conversation_state?.pending?.proposal_id||result.conversation_state?.pending_change?.proposal_id)===(input.conversation_state?.pending?.proposal_id||input.conversation_state?.pending_change?.proposal_id);}
  if(id==='dining'&&index===0)checks.both_selectable_cards=venues.slice(0,2).every(v=>result.blocks?.some(b=>b.type==='places'&&b.places.some(p=>p.provider_id===v.id)));
  if(id==='revision'&&index===2){checks.preview=!!p;checks.cumulative_durations=JSON.stringify(p?.next.activities.map(a=>a.duration))===JSON.stringify([45,75,60]);}
  if(id==='dining'&&index===1){checks.preview=!!p;checks.both_restaurants=venues.slice(0,2).every(v=>p?.next.activities.some(a=>p.next.place_refs[a.place]?.providerId===v.id));checks.all_visits_retained=input.trip.activities.every(a=>p?.next.activities.some(b=>a.id===b.id&&a.place===b.place));}
  if(id==='rain'){checks.preview=!!p;checks.fixed_preserved=JSON.stringify(p?.next.activities.find(a=>a.id==='park'))===JSON.stringify(input.trip.activities[0]);checks.two_indoor=p?.next.activities.filter(a=>a.id!=='park'&&[records[2],...venues.slice(2)].some(v=>p.next.place_refs[a.place]?.providerId===v.id)).length===2;}
  if(id==='addition'){checks.preview=!!p;checks.keeps_three_hours=p?.next.activities.find(a=>a.id==='lanes')?.duration===180;checks.both_additions=venues.slice(2).every(v=>p?.next.activities.some(a=>p.next.place_refs[a.place]?.providerId===v.id));checks.keeps_others=JSON.stringify(p?.next.activities.find(a=>a.id==='park'))===JSON.stringify(input.trip.activities[0]);}
  if(id==='reschedule'){checks.preview=!!p;checks.dates=JSON.stringify(p?.next.days.map(d=>d.date))===JSON.stringify(['2026-12-08','2026-12-09']);checks.day_count=p?.next.days.length===2;}
  return checks;
}
async function runVersion(version){
  const root=versions[version];if(!root)throw Error('Unknown version '+version);
  const {handleTravelAssistantRequest}=await import(pathToFileURL(join(root,'lib/travel-assistant.mjs')));
  const sourceFiles=['lib/jchen-dialogue.mjs','lib/place-name-resolution.mjs','lib/trip-field-tools.mjs','lib/venue-map-identity.mjs','lib/venue-recommendations.mjs','lib/agent-skills.mjs','lib/agent-runtime.mjs','lib/conversation-agent.mjs','lib/conversation-tools.mjs','lib/local-adjustment.mjs','lib/edit-goals.mjs','lib/travel-assistant.mjs','lib/turn-outcome.mjs','lib/preference-start-time.mjs'];
  const source_manifest=Object.fromEntries(await Promise.all(sourceFiles.map(async name=>[name,await readFile(join(root,name)).then(content=>createHash('sha256').update(content).digest('hex')).catch(()=>null)])));
  for(const id of selectedCases){
    const trip=tripFor(id),memory={history:[],items:[],summary:[],revision:0};
    const env={DEEPSEEK_API_KEY:process.env.DEEPSEEK_API_KEY,DEEPSEEK_BASE_URL:process.env.DEEPSEEK_BASE_URL,DEEPSEEK_MODEL:process.env.DEEPSEEK_MODEL,
      DEEPSEEK_REASONING_EFFORT:process.env.DEEPSEEK_REASONING_EFFORT,PROPOSAL_SIGNING_KEY:'isolated-recovery-evaluation',AMAP_WEB_SERVICE_KEY:'replay-only'};
    if(process.env.FIXED_SUPPLIERS==='1')Object.assign(env,{FLYAI_BRIDGE_URL:'https://fixed-supplier.invalid',FLYAI_BRIDGE_TOKEN:'synthetic-fixture-token'});
    let state,session;const turns=[];
    for(const [index,question] of recoveryCases[id].entries()){
      const at=Date.now(),maps=[],rawModel=[];
      const providerFetch=fixtureMap(maps,id==='dining'?[...diningVisits,...venues]:places,url=>{
        const q=url.searchParams,point=key=>q.get(key)?.split(',').map(Number),a=point('origin'),b=point('destination');
        const rad=x=>x*Math.PI/180,lat=rad(b[1]-a[1]),lon=rad(b[0]-a[0]);
        const chord=Math.sin(lat/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(lon/2)**2;
        const distance=Math.max(100,Math.ceil(6371000*2*Math.atan2(Math.sqrt(chord),Math.sqrt(1-chord))*1.2));
        const speed=url.pathname.includes('driving')?400:url.pathname.includes('bicycling')?220:70;
        const duration=Math.ceil(distance/speed)*60;
        return Response.json({status:'1',route:{paths:[{distance:String(distance),duration:String(duration),cost:{duration:String(duration)},steps:[{instruction:'按固定回放路段前行',distance:String(distance),polyline:q.get('origin')+';'+q.get('destination')}]}]}});
      });
      const input={question,trip,day:1,scope:{type:'day',day:1},memory:{...memory,history:memory.history.slice(-12)},conversation_id:'recovery-'+version+'-'+id,
        conversation_protocol:1,...(state&&{conversation_state:state}),...(session&&{evidence_session:session})};
      const record={index,question};
      try{
        const response=await handleTravelAssistantRequest(new Request('http://isolated.test/api/assistant',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/x-ndjson','CF-Connecting-IP':crypto.randomUUID()},body:JSON.stringify(input)}),env,{
          modelFetch:async(url,options)=>{const body=JSON.parse(options.body);rawModel.push({role:body.messages[0]?.content?.slice(0,50),model:body.model});return fetch(url,options);},
          providerFetch,webFetch:async()=>{throw Error('Public web disabled in fixed evidence evaluation');},
          supplierQuery:async q=>({provider:q.provider,tool:'consult',ok:true,status:'ok',queried_at:new Date().toISOString(),request_id:'replay-'+q.provider,
            content:{text:process.env.FIXED_SUPPLIERS==='1'?'**人民公园**\n适合散步与休息。\n\n**宽窄巷子景区**\n适合看传统街巷与建筑。\n\n**成都博物馆**\n可了解成都历史，是室内场馆。\n\n**四川美术馆**\n可参观艺术展览。':'固定回放资料：人民公园可安排散步与休息；宽窄巷子适合看传统街巷；成都博物馆、四川美术馆和四川科技馆为室内场馆。此段只用于隔离测试，不提供真实开放或价格承诺。'},sources:[],metrics:{requests:1}})
        });
        const text=await response.text();let result;
        if(response.headers.get('Content-Type')?.includes('ndjson')){
          const events=text.trim().split('\n').map(line=>JSON.parse(line));result=events.findLast(e=>e.type==='result')?.result;
          if(!result)throw Error(events.at(-1)?.message||'Missing final result');
        }else result=JSON.parse(text);
        state=result.conversation_state;session=result.evidence_session;
        memory.history.push({role:'user',content:question},{role:'assistant',content:(result.answer||'').slice(0,2400)});
        Object.assign(record,{checks:checks(id,input,result,index),result});
      }catch(error){Object.assign(record,{error:error.message,checks:{completed:false}});}
      Object.assign(record,{elapsed_ms:Date.now()-at,map_requests:maps,model_calls:rawModel.length});turns.push(record);
      await writeFile(join(out,version+'-'+id+'.json'),JSON.stringify({version,source_root:root,source_manifest,mode:'live model; fixed synthetic map and supplier evidence; no accepts',model:process.env.DEEPSEEK_MODEL||'deepseek-flash',checked_at:new Date().toISOString(),turns},null,2));
      console.log(version,id,index,Object.values(record.checks).every(Boolean)?'PASS':'FAIL',Math.round(record.elapsed_ms/1000)+'s',JSON.stringify(record.checks),record.error||'');
    }
  }
}
for(let i=0;i<selectedVersions.length;i+=2)await Promise.all(selectedVersions.slice(i,i+2).map(runVersion));
