import {officialProfile,officialTopics,inOfficialScope,matchesOfficialDocument,publicHttpsUrl} from './official-sources.mjs';
import {parseOfficialHtml,officialTextBlocks,selectOfficialBlocks} from './official-document.mjs';
import {readPublic,readOfficialImage,needsOfficialImage,limitedBody} from './official-vision.mjs';
import {chinaDate,dateApplicability,validDate} from './place-fact-validation.mjs';
import {ticketProductAllowed} from './attraction-ticket-scope.mjs';

const timed=(signal,ms)=>AbortSignal.any([...(signal?[signal]:[]),AbortSignal.timeout(ms)]);
export function officialCoverage(articles,topics) {
  const blocks=articles.flatMap(a=>a.evidence_blocks||[]);
  return topics.filter(topic=>{
    if(topic==='ticket')return blocks.some(b=>b.ticket_facts?.length&&!/成人团|学生团|年票|年卡/.test(b.text)||/免费开放|免费参观|免门票/.test(b.text));
    if(topic==='activities')return blocks.some(b=>b.topics.includes('activities')&&b.date_check?.status==='applicable'&&/展览|演出|表演|节目|展期|活动/.test(b.text));
    if(topic==='reservation')return blocks.some(b=>/预约|预订|实名/.test(b.text)&&!b.ticket_facts?.length&&b.text.length>35);
    return blocks.some(b=>b.topics.includes(topic)&&b.text.length>35);
  });
}

export async function readOfficialEvidence(place,topic,env,options={}) {
  const {webFetch=fetch,signal,report=()=>{},idPrefix='article',onOfficialEvent=()=>{}}=options;
  signal?.throwIfAborted();
  const topics=options.researchTopics?.length?options.researchTopics:officialTopics(topic),profile=officialProfile(place,options.officialDirectory);
  if(!profile||!topics.length)return {articles:[],covered:[],profile:null};
  const visitDate=validDate(options.visit_date)?options.visit_date:(String(topic).match(/20\d{2}-\d{2}-\d{2}/)?.[0]||chinaDate());
  const reference=options.as_of_date||chinaDate(),deadline=timed(signal,options.officialTimeoutMs||25000);
  const articles=[],pages=[],seen=new Set();let imageUsed=false;
  const origins=profile.roots.map(root=>new URL(root).origin);
  const callFetch=async url=>{
    for(let attempt=0;attempt<2;attempt++){
      const response=await webFetch('https://api.deepseek.com/v1/tools/fetch',{method:'POST',redirect:'manual',signal:timed(deadline,5000),
        headers:{Authorization:'Bearer '+env.DEEPSEEK_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({url})});
      if(response.status===429||response.status>=500){
        if(attempt===0){await new Promise(r=>setTimeout(r,500));continue;}
        throw Error('OFFICIAL_FETCH_FAILED');
      }
      if(!response.ok)throw Error('OFFICIAL_FETCH_FAILED');
      const body=JSON.parse(new TextDecoder().decode(await limitedBody(response,400000)));
      return {title:body.title||'',content:typeof body.content==='string'?body.content:'',blocks:[],links:[],images:[]};
    }
  };
  const read=async column=>{
    if(seen.has(column.url)||!inOfficialScope(column.url,profile)||seen.size>=3||deadline.aborted)return;
    seen.add(column.url);const ordinal=seen.size,started=Date.now();let page,method='fetch',status='unavailable';
    try{
      if(column.html){
        try{const raw=await readPublic(column.url,{webFetch,signal:timed(deadline,6000),allowedOrigins:origins});
          if(!/text\/html/i.test(raw.type))throw Error('NOT_HTML');
          page=parseOfficialHtml(new TextDecoder().decode(raw.bytes),column.url,topics,visitDate,{reference});method='html';
        }catch{signal?.throwIfAborted();page=await callFetch(column.url);}
      }else page=await callFetch(column.url);
      if(!matchesOfficialDocument({url:column.url,...page},profile)){status='identity_or_content_rejected';return;}
      // Markdown supplied by Fetch may retain useful links/images. Only a link
      // reached from the bound origin is eligible for automatic column reading.
      for(const m of page.content.matchAll(/(!?)\[([^\]]*)\]\(([^\s)]+)(?:\s+[^)]*)?\)/g)){
        const url=publicHttpsUrl(m[3],column.url);if(!url||!inOfficialScope(url,profile))continue;
        if(m[1])page.images.push({url,label:m[2],context:column.label});
        else page.links.push({url,label:m[2],topics:officialTopics(m[2])});
      }
      const proseTopics=topics.filter(t=>!(t==='activities'&&page.blocks.some(b=>b.topics.includes('activities')&&b.format==='table_row')));
      const rawBlocks=[...page.blocks,...(proseTopics.length?officialTextBlocks(page.content,proseTopics,visitDate,{reference}):[])];
      // Publisher identity never makes an unrelated evening event, guide or
      // package into the visitor's ordinary admission product.
      const productMatches=b=>{
        if(!b.ticket_facts?.length)return true;
        const line=b.text.split('\n').find(s=>/[¥￥]\s*\d|\d\s*元/.test(s))||b.text;
        const label=b.product_name||(line.includes('|')?line.split('|').map(s=>s.trim()).filter(Boolean)[0]:line.split(/[¥￥]|\d+(?:\.\d+)?\s*元/)[0]);
        return ticketProductAllowed(label||b.text.split('\n')[0],topic);
      };
      let blocks=selectOfficialBlocks(rawBlocks.filter(productMatches)),vision=null,imageAttempted=false;
      if(!imageUsed&&needsOfficialImage(blocks,topics,page.images)&&!deadline.aborted){
        imageUsed=true;imageAttempted=true;report('正在读取官网图片中的价格或活动条件');
        try{vision=await readOfficialImage(page.images[0],profile,env,{webFetch,signal:timed(deadline,options.ordinaryAdmission?12500:8000),ordinaryAdmission:options.ordinaryAdmission===true,onOfficialEvent});
          blocks=selectOfficialBlocks([...vision.blocks.map(b=>({...b,date_check:dateApplicability(b.text,visitDate,{reference})})).filter(productMatches),...blocks]);
        }catch(error){signal?.throwIfAborted();onOfficialEvent({phase:'vision',status:error.message||'failed',url:page.images[0].url});}
      }
      pages.push({...page,url:column.url});
      if(blocks.length){
        const article={id:`${idPrefix}-official-${ordinal}`,label:`${profile.name} · ${column.label||page.title||'官方资料'}`,provider:column.publisher||'场所官方',url:column.url,
          checked_at:new Date().toISOString(),published_at:null,passage:profile.name+'\n'+blocks.map(b=>b.text).join('\n\n'),
          entity_name:place.name,entity_bound:true,publisher_type:'official',publisher_verified:true,source_kind:'official_document',retrieval_kind:method,
          verification_status:'unverified',evidence_blocks:blocks,
          read_checks:{visit_date:visitDate,excluded_blocks:rawBlocks.filter(b=>b.date_check?.status==='outside').length,price_kind:'published',availability:'not_checked',...(vision?{image_url:vision.image_url,image_sha256:vision.image_sha256,vision_read_at:vision.read_at,unreadable:vision.unreadable}:{}),
            image_attempted:imageAttempted,limits:'来源读取及结构检查；不等于价格、余位或图中文字的独立核验'}};
        articles.push(article);status='read';
      }else status='no_relevant_blocks';
    }catch(error){signal?.throwIfAborted();status=error.name==='TimeoutError'?'timeout':'unavailable';}
    finally{onOfficialEvent({phase:'official_page',status,url:column.url,method,milliseconds:Date.now()-started});}
  };
  report('正在读取官网相关栏目');
  const columns=profile.columns.map(c=>({...c,score:c.topics.filter(t=>topics.includes(t)).length})).sort((a,b)=>b.score-a.score);
  const first=columns.filter(c=>c.score>0).slice(0,2);
  await Promise.all((first.length?first:columns.slice(0,1)).map(read));
  const missing=topics.filter(t=>!officialCoverage(articles,topics).includes(t));
  if(missing.length&&!deadline.aborted){
    const links=pages.flatMap(p=>p.links).filter(l=>!seen.has(l.url)&&inOfficialScope(l.url,profile)&&l.topics.some(t=>missing.includes(t)));
    // Site pages with useful body text need not incur a second read simply
    // because some unexposed inventory field remains unknown.
    const extra=[...new Map(links.map(l=>[l.url,l])).values()].slice(0,2);
    await Promise.all(extra.map(read));
  }
  signal?.throwIfAborted();
  return {articles:articles.slice(0,3),covered:officialCoverage(articles,topics),profile};
}
