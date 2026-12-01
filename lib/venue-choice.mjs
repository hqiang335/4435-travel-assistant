// Read-only decision for an explicitly compared pair of branches or a single
// venue choice with current, bound first-party material. Rows retain the page ID.
export function venueDecisionRows(input){
  if(!input.visit_date||input.deliverable)return [];
  const rows=[];
  for(const a of input.articles||[]){
    if(!a.publisher_verified||a.source_kind!=='official_document'||a.research_subject!==a.entity_name||!a.entity_bound)continue;
    for(const b of a.evidence_blocks||[]){
      if(b.date_check?.status==='outside')continue;
      const text=b.text||'';
      if(!/闭馆|休馆|闭园|常设|展出|展期|陈列|展览/.test(text)||text.length>1300)continue;
      rows.push({venue:a.entity_name,source:a.id,text});
    }
  }
  return rows;
}

export async function composeVenueDecision(input,rows,run) {
  if(!rows.length)return null;
  const weekday='周'+['日','一','二','三','四','五','六'][new Date(input.visit_date+'T12:00:00+08:00').getUTCDay()];
  const groups=[...new Set(rows.map(r=>r.venue))].map(venue=>{
    const items=rows.filter(r=>r.venue===venue);
    const closure=items.find(r=>r.text.includes(weekday+'闭馆')||r.text.includes(weekday+'休馆')||r.text.includes(weekday+'闭园'));
    const open=items.find(r=>/开放时间|停止入[馆场]|开馆时间/.test(r.text)&&/(?:周|星期)[一二三四五六日天](?:休馆|闭馆|闭园)/.test(r.text));
    return {venue,closure,open};
  });
  const subset=groups.flatMap(g=>{
    const list=rows.filter(r=>r.venue===g.venue);
    const exhibits=list.filter(r=>/展出|展期|陈列|常设/.test(r.text));
    return [...new Set([g.closure,g.open,...exhibits.slice(0,5),...list.slice(0,2)].filter(Boolean))];
  }).map((r,index)=>({...r,index}));
  const compare=input.compared_venues?.length>1;
  const result=await run.model('venue_choice',{question:input.question,history:(input.history||[]).slice(-4),date:input.visit_date,weekday,compare,
    venues:groups.map(g=>({name:g.venue,regular_closure_on_visit_day:!!g.closure})),evidence:subset});
  const g=groups.find(g=>g.venue===result.venue);
  const proof=subset.find(row=>row.index===result.evidence_index);
  if(!g||!proof||result.sufficient!==true||typeof result.reason!=='string'||!result.reason.trim()||result.reason.length>230)return null;
  if(proof.venue!==g.venue&&!proof.text.includes(g.venue))return null;
  if(!compare&&g.closure)return null;
  const reason=result.reason.trim().replace(/\[[^\]]*\]/g,'').replace(/[。！；;]+$/,'');
  const entry=g.closure?input.visit_date+'（'+weekday+'）按馆方常规安排闭馆。':'';
  const lead=g.closure?'**'+g.venue+'**可看你问的展览，但要换一个开放日。':'推荐**'+g.venue+'**。';
  const link=id=>'['+id+']';
  const hours=g.open?.text.split('\n').find(line=>/\d{1,2}[:：]\d{2}/.test(line))?.trim().replace(/[。；;]+$/,'');
  const schedule=g.closure?entry+link(g.closure.source):hours?hours+'。'+link(g.open.source):'';
  const answer=[lead+reason+'。'+link(proof.source),schedule].filter(Boolean).join('\n\n');
  return {answer,sources:[...new Set([proof.source,g.closure?.source||g.open?.source].filter(Boolean))],venue:g.venue};
}
