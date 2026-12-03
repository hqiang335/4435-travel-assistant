import {normalizeResponseCitations} from './response-citations.mjs';
import {chinaDate} from './place-fact-validation.mjs';
import {previewTimetable} from './discussion-plan.mjs';

function presentAttribution(answer,sources=[]) {
  const brands={flyai:'飞猪',meituan:'美团'};
  const experts=sources.filter(s=>brands[s.provider]&&s.record_id);
  return answer.split('\n').map(line=>{
    const cited=experts.filter(s=>line.includes('['+s.id+']'));
    const providers=[...new Set((cited.length?cited:experts).map(s=>s.provider))];
    const introduction=providers.length===1?brands[providers[0]]+'提供的介绍':'参考资料';
    return line.replace(/供应商资料建议/g,'建议').replace(/供应商行程线索/g,'游玩建议')
      .replace(/供应商资料/g,introduction).replace(/供应商建议/g,'建议');
  }).join('\n');
}
function removeAdjacentDuplicates(answer){
  const lines=answer.split('\n').filter((line,i,all)=>!(i>0&&line===all[i-1]&&/^\s*[-*]\s+/.test(line)));
  return lines.join('\n').split(/\n\s*\n/).filter((part,i,all)=>!(i>0&&part===all[i-1]&&part.trim().length>0)).join('\n\n');
}

// Review the actual full deliverable, not the short tool observation. Edits
// refer to original line numbers so correct paragraphs and Markdown survive.
export async function integrateAnswer(result,input,run,{materials=[]}={}) {
  if(!result.answer||!result.live_status&&!result.blocks?.some(b=>['guide_source','guide_followup_source','venue_source'].includes(b.type)))return result;
  const lines=result.answer.split('\n'),started=Date.now();
  try{
    const review=await run.model('answer_integration',{
      question:input.question,city:input.trip.city,date:input.trip.days[input.day-1]?.date,
      clock:{as_of_date:chinaDate(),time_zone:'Asia/Shanghai'},requested_date:result.live_status?.requested_date||null,
      history:input.memory.history.slice(-4),constraints:input.memory.items.filter(m=>m.active!==false),
      lines:lines.map((text,i)=>[i+1,text]),sources:result.sources||[],live_status:result.live_status||null,
      completed_answers:materials.map(p=>({answer:p.answer,sources:p.sources,live_status:p.live_status})),
      guides:result.blocks?.some(b=>['guide_source','venue_source'].includes(b.type))?
        (result.blocks||[]).filter(b=>b.type==='supplier_advice').map(b=>({provider:b.provider,record_id:b.record_id,text:b.text})):[],
      formal_trip_version:input.trip.version,has_pending_preview:result.blocks?.some(b=>b.type==='proposal')||false,
    });
    if(review?.read_complete===false||!Array.isArray(review.edits))throw Error('INCOMPLETE_INTEGRATION');
    const edited=[...lines],seen=new Set();let rejected=0;
    for(const edit of review.edits){
      const line=typeof edit?.line==='string'&&/^\d+$/.test(edit.line)?Number(edit.line):edit?.line;
      if(!Number.isInteger(line)||line<1||line>lines.length+1||typeof edit.text!=='string'||seen.has(line)){rejected++;continue;}
      seen.add(line);edited[line-1]=edit.text;
    }
    const answer=normalizeResponseCitations(removeAdjacentDuplicates(presentAttribution(edited.join('\n'),result.sources)).replace(/\n{3,}/g,'\n\n').trim(),result.sources||[]);
    if(!answer)throw Error('EMPTY_INTEGRATION');
    run.trace.push({stage:'answer_integration',status:'reviewed',input_chars:result.answer.length,output_chars:answer.length,edited_lines:seen.size,rejected_edits:rejected,milliseconds:Date.now()-started});
    // 预览时间表是结构化事实：无论模型怎么编辑，交付前从 proposal 确定性重渲染，
    // 正文时间与可保存方案必须一致（start+duration=end 由 proposal 保证）。
    const proposal=result.blocks?.find(b=>b.type==='proposal')?.proposal;
    if(proposal?.after?.length){
      const table=previewTimetable(proposal);
      const markdownTable=/^\s*\|[^\n]+\|\s*\n\s*\|\s*:?-{3,}[^\n]*\n(?:\s*\|[^\n]*\|\s*(?:\n|$))*/mu;
      answer=markdownTable.test(answer)?answer.replace(markdownTable,table+'\n'):table+'\n\n'+answer;
      // prose 时间机械校验：正文里"HH:MM–HH:MM"的起点与某行计划相同但终点不同时，
      // 用 proposal 的规范区间修正（诊断: 午餐12:01–12:16却写75分钟）。
      const byStart=new Map(proposal.after.map(r=>[r.start,r]));
      const fmt=n=>Number.isFinite(n)?String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'):null;
      answer=answer.replace(/(\d{1,2}):(\d{2})\s*[-–~至]\s*(\d{1,2}):(\d{2})/g,(m,h1,min1,h2,min2)=>{
        const s=Number(h1)*60+Number(min1),e=Number(h2)*60+Number(min2);
        const row=byStart.get(s);
        if(row&&Number.isFinite(row.end)&&row.end!==e&&fmt(row.end))return fmt(s)+'–'+fmt(row.end);
        return m;
      });
    }
    return {...result,answer,answer_review:{status:'reviewed',input_chars:result.answer.length,complete:true}};
  }catch(error){
    run.signal.throwIfAborted();
    run.trace.push({stage:'answer_integration',status:'unavailable',input_chars:result.answer.length,reason:error.code||error.message,milliseconds:Date.now()-started});
    return {...result,answer_review:{status:'unavailable',complete:false}};
  }
}
