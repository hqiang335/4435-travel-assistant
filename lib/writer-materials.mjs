// The full receipt stays in the evidence ledger. Only the material sent over the
// model boundary is bounded. Rank complete clauses across the entire document.
export function searchTerms(text) {
  const chunks=String(text||'').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu)||[];
  return new Set(chunks.flatMap(word=>/^[a-z0-9]+$/.test(word)||word.length<2?[word]:
    Array.from({length:word.length-1},(_,i)=>word.slice(i,i+2))));
}
function scoreText(terms,text) {
  const tokens=searchTerms(text);
  let score=0;for(const term of terms)if(tokens.has(term))score++;
  return score;
}
export function relevantClauses(text,query,limit=3200) {
  const value=String(text||'');if(value.length<=limit)return value;
  const terms=query instanceof Set?query:searchTerms(query);
  const rows=value.split(/\n+|(?<=[。！？])|(?<=；)/u).map((line,index)=>({text:line.trim(),index})).filter(r=>r.text);
  const order=rows.map(row=>({...row,score:scoreText(terms,row.text)})).sort((a,b)=>b.score-a.score||a.index-b.index);
  const selected=new Map();let size=0;
  for(const row of order){
    const heading=rows.findLast(r=>r.index<row.index&&r.text.length<45&&/[：:]$/.test(r.text));
    const additions=[heading,row].filter(r=>r&&!selected.has(r.index));
    const length=additions.reduce((sum,r)=>sum+r.text.length+1,0);
    if(size+length>limit)continue;
    for(const r of additions)selected.set(r.index,r.text);
    size+=length;
  }
  return [...selected].sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join('\n');
}
export function compactWriterContext(context,question,run) {
  const before=JSON.stringify(context).length;
  const tokens=run?.usage?35000-run.usage.input_tokens-run.usage.output_tokens:35000;
  const limit=Math.max(4200,Math.min(14000,Math.floor(tokens*.53)));
  if(before<=limit)return context;
  const terms=searchTerms([question,...(context.topics||[]),...(context.delivery?.requirements||[])].join(' '));
  const grouped=context.evidence_groups||[],choices=[];
  for(const [g,group] of grouped.entries()){
    const seen=new Set();
    for(const [i,statement] of group.statements.entries()){
      const text=relevantClauses(statement.text,terms,1300);
      if(!text||seen.has(text))continue;
      seen.add(text);
      const rank=scoreText(terms,text)+(group.source_kind==='official_document'?9:0);
      choices.push({g,i,rank,statement:{claim_id:statement.claim_id,text,...(statement.date_applicability?{date_applicability:statement.date_applicability}:{}),...(statement.conflicts?.length?{conflicts:statement.conflicts}:{} )}});
    }
  }
  const priority=choices.sort((a,b)=>b.rank-a.rank||a.i-b.i);
  // Give relevant independent sources a chance before taking more rows from one.
  const first=new Set(),leaders=[],rest=[];
  for(const row of priority){if(first.has(row.g))rest.push(row);else{first.add(row.g);leaders.push(row);}}
  const slim={...context,venue_notices:[],evidence_groups:[],candidates:(context.candidates||[]).map(({name,provider_id,citation,address,kind})=>({name,provider_id,citation,address,kind})),
    citation_sources:(context.citation_sources||[]).map(({id,number})=>({id,number})),sources:(context.sources||[]).map(({id,kind})=>({id,kind}))};
  let room=Math.max(2100,limit-JSON.stringify(slim).length);const accepted=new Map();
  for(const row of [...leaders,...rest]){
    const group=grouped[row.g],descriptor={entity:group.entity,source_kind:group.source_kind,source_ids:group.source_ids,citations:group.citations,boundaries:group.boundaries,statements:[]};
    const cost=JSON.stringify(row.statement).length+(accepted.has(row.g)?0:JSON.stringify(descriptor).length);
    if(cost>room)continue;
    if(!accepted.has(row.g))accepted.set(row.g,descriptor);
    accepted.get(row.g).statements.push(row.statement);room-=cost;
  }
  slim.evidence_groups=[...accepted.values()];
  const count=slim.evidence_groups.reduce((n,g)=>n+g.statements.length,0);
  run?.trace?.push({stage:'writer_evidence_window',chars_before:before,chars_after:JSON.stringify(slim).length,available:choices.length,selected:count,selected_claims:slim.evidence_groups.flatMap(g=>g.statements.map(s=>s.claim_id))});
  return slim;
}
