import {modelResponse} from './langchain-chat.mjs';
import {publicHttpsUrl} from './official-sources.mjs';
import {parseModelJSON} from './model-json.mjs';
import {ticketFacts} from './place-fact-validation.mjs';
import {buildTicketCatalog,regularAdultEntry} from './ticket-presentation.mjs';
import {officialImageDetail} from './official-image-detail.mjs';
import {deepseekReasoning} from './assistant-model.mjs';

const cache=new Map(),ttl=5*60*1000;
export async function limitedBody(response,maxBytes) {
  if(Number(response.headers.get('content-length'))>maxBytes)throw Error('BODY_TOO_LARGE');
  const reader=response.body?.getReader();if(!reader)return new Uint8Array();
  const chunks=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw Error('BODY_TOO_LARGE');chunks.push(value);}}
  catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}return bytes;
}
export async function readPublic(url,{webFetch=fetch,signal,maxBytes=1024*1024,allowedOrigins=[]}={}) {
  const safe=publicHttpsUrl(url);
  if(!safe||!allowedOrigins.includes(new URL(safe).origin))throw Error('PUBLIC_URL_SCOPE');
  const response=await webFetch(safe,{redirect:'manual',signal,headers:{Accept:'text/html,image/png,image/jpeg,image/webp;q=0.9'}});
  // No credentials, cookies, or automatically followed redirects to a new host.
  if(!response.ok||response.status>=300&&response.status<400)throw Error('PUBLIC_READ_UNAVAILABLE');
  return {bytes:await limitedBody(response,maxBytes),type:response.headers.get('content-type')||''};
}
const base64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
function imageType(bytes) {
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  if(bytes.slice(0,8).join(',')==='137,80,78,71,13,10,26,10')return 'image/png';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'image/webp';
  return null;
}
export function needsOfficialImage(blocks,topics,images) {
  if(!images.length)return false;
  if(topics.includes('ticket')){
    // Group-only rates do not cover ordinary admission. An annual pass is not
    // a single visit either. Preserve all rows when reading the image.
    return !blocks.some(b=>(b.ticket_facts?.length||/免费(?:开放|参观)|免门票/.test(b.text))&&!/成人团|学生团|团队|团体|年票|年卡/.test(b.text));
  }
  return topics.includes('activities')&&!blocks.some(b=>/展期|展览时间|表演节目|演出名称/.test(b.text));
}
export async function readOfficialImage(image,profile,env,{webFetch=fetch,signal,ordinaryAdmission=false,onOfficialEvent=()=>{}}={}) {
  const started=Date.now(),model='deepseek-flash',reasoning=deepseekReasoning(env);
  const origins=profile.roots.map(root=>new URL(root).origin);
  const {bytes}=await readPublic(image.url,{webFetch,signal,maxBytes:3*1024*1024,allowedOrigins:origins});
  const mime=imageType(bytes);if(!mime)throw Error('IMAGE_TYPE_UNSUPPORTED');
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
  const key=JSON.stringify([profile.name,image.url,digest,model,reasoning.reasoning_effort||'off',ordinaryAdmission?'ordinary-admission-v1':'transcription-v2']);
  for(const [k,v] of cache)if(Date.now()-v.at>ttl)cache.delete(k);
  if(cache.has(key)){onOfficialEvent({phase:'vision',status:'cache_hit',milliseconds:Date.now()-started});return structuredClone(cache.get(key).value);}
  const section=ordinaryAdmission?'upper':'lower';
  const detail=await officialImageDetail(bytes,mime,section);signal?.throwIfAborted();
  const prompt='逐行读取图片所有票种（含免票）或活动名称、价格及适用范围。只转录可见中文，不翻译英文、不补全小字、不编造共同说明。后图若存在，是首图同一张表格的放大细节，不能当另一份证据或重复行。返回JSON {rows:[{label:"票种或活动名称原文",price_cny:null,conditions:"这一行适用范围的中文原文，包括身高年龄、时段、指定日期及括号例外",unreadable:false}],unreadable:["看不清的区域"]}。没有价格填null。条件字太小无法确认就令该行unreadable为true，不能猜。逐行对应列，不改变不限人群的含义，不省略日期例外。';
  async function transcribe(instruction,extra) {
    const response=await modelResponse(webFetch,'https://api.deepseek.com/chat/completions',{method:'POST',redirect:'manual',signal,
      headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model,...reasoning,response_format:{type:'json_object'},max_tokens:3000,messages:[
        {role:'system',content:'你是图中文字转录工具，只提供图内可见证据，不补充知识或预约库存状态。'},
        {role:'user',content:[{type:'text',text:instruction},{type:'image_url',image_url:{url:`data:${mime};base64,${base64(bytes)}`,detail:'original'}},...(extra?[{type:'image_url',image_url:{url:`data:${extra.mime};base64,${base64(extra.bytes)}`,detail:'original'}}]:[])]},
      ]})},{role:'official_vision',decode:async value=>JSON.parse(new TextDecoder().decode(await limitedBody(value,60000)))});
    if(!response.ok)throw Error('VISION_UNAVAILABLE');
    const body=await response.json();
    if(body.choices?.[0]?.finish_reason==='length')throw Error('VISION_INCOMPLETE');
    const parsed=parseModelJSON(body.choices?.[0]?.message?.content||'').value;
    if(!Array.isArray(parsed.rows)||parsed.rows.length>50)throw Error('VISION_FORMAT');
    const blocks=[];
    for(const row of parsed.rows){
      if(typeof row.label!=='string'||!row.label.trim()||typeof row.conditions!=='string'||row.unreadable!==false)continue;
      if(row.price_cny!==null&&(!Number.isFinite(row.price_cny)||row.price_cny<0||row.price_cny>100000))continue;
      const text=`${row.label}：${row.price_cny===null?'':row.price_cny+'元；'}${row.conditions}`;
      if(text.length>3000)continue;
      blocks.push({text,format:'image_row',topics:row.price_cny===null?['activities','ticket']:['ticket'],ticket_facts:ticketFacts(text),image_url:image.url,image_sha256:digest,extraction:'vision_transcription'});
    }
    return {blocks,unreadable:Array.isArray(parsed.unreadable)?parsed.unreadable.filter(s=>typeof s==='string').slice(0,20):[]};
  }
  const focus='本次游客问普通散客日场票。先在整张图从上往下找对应票种名称与这一行的单价，然后转录其他可读行。区分无条件散客、人数门槛、时段及优惠资格。';
  const first=await transcribe(prompt+(ordinaryAdmission?focus:''),detail);
  function coversRequest(blocks) {
    const article={id:'image',url:image.url,entity_bound:true,entity_name:profile.name,publisher_type:'official',publisher_verified:true,evidence_blocks:blocks};
    const catalog=buildTicketCatalog({place:{name:profile.name},articles:[article],single_adult_admission:true,required_topics:['ticket']});
    return catalog.entries.some(regularAdultEntry);
  }
  let {blocks,unreadable}=first;
  if(ordinaryAdmission&&!coversRequest(blocks)){
    onOfficialEvent({phase:'vision',status:'retry_missing_requested_price',milliseconds:Date.now()-started,rows:blocks.length});
    try{
      const reread=await transcribe(prompt+focus+'只看这一张完整原图，核对先前未辨清的普通散客适用行。未见该票种就留空。',null);
      const seen=new Set(blocks.map(b=>b.text));
      blocks=[...blocks,...reread.blocks.filter(b=>!seen.has(b.text))];
      unreadable=[...new Set([...unreadable,...reread.unreadable])];
    }catch(error){signal?.throwIfAborted();onOfficialEvent({phase:'vision',status:'focused_read_failed'});}
  }
  if(!blocks.length)throw Error('VISION_NO_READABLE_ROWS');
  const value={blocks,image_url:image.url,image_sha256:digest,read_at:new Date().toISOString(),unreadable,model,detail_region:detail?.region||null};
  if((!ordinaryAdmission||coversRequest(blocks))&&JSON.stringify(value).length<24000){if(cache.size>=32)cache.delete(cache.keys().next().value);cache.set(key,{at:Date.now(),value});}
  onOfficialEvent({phase:'vision',status:'read',milliseconds:Date.now()-started,rows:blocks.length});
  return value;
}
