// Resolve only actual sources. Ordinary bracketed prose and Markdown links survive.
export function normalizeResponseCitations(text,sources=[]) {
  const known=new Set(sources.map(source=>source.id));
  const labels=new Map();
  for(const source of sources)if(source.label){
    const label=source.label.trim();
    labels.set(label,labels.has(label)?null:source.id);
  }
  let answer=String(text||'').replace(/\[([^\]\n]+)\](?!\()/g,(token,value)=>{
    const id=value.trim();
    if(known.has(id))return '['+id+']';
    if(labels.get(id))return '['+labels.get(id)+']';
    if(/^B[A-Z0-9]{9}$/.test(id))return known.has('poi-'+id)?'[poi-'+id+']':'';
    const prefixed=/^(?:source_id|citation|source)\s*[:：]\s*(.+)$/i.exec(id);
    if(prefixed){
      const reference=prefixed[1].trim();
      if(known.has(reference))return '['+reference+']';
      return /^[1-9]\d*$/.test(reference)&&sources[Number(reference)-1]?'['+sources[Number(reference)-1].id+']':'';
    }
    const translated=id.replace(/^供应商-/,'supplier-');
    if(translated!==id)return known.has(translated)?'['+translated+']':'';
    if(/^[1-9]\d*$/.test(id))return sources[Number(id)-1]?'['+sources[Number(id)-1].id+']':'';
    if(/^(?:citation_sources?|source_ids?|curated_summary|evidence_groups?|claim_ids?|raw_ref)(?:\s*[:：].*)?$/i.test(id)||
      id==='供应商原文'||/^(?:supplier-|record-|claim-|poi-|amap-|article-|web-|near-)[A-Za-z0-9_-]+$/.test(id))return '';
    return token;
  });
  for(const source of sources.filter(s=>s.kind==='supplier_record'&&s.label)){
    // Keep valid bracketed citations; prose does not need a storage-record ID.
    answer=answer.split(source.id).map((part,index,parts)=>index<parts.length-1&&part.endsWith('[')&&parts[index+1].startsWith(']')?part+source.id:part+(index<parts.length-1?source.label:'')).join('');
  }
  return answer;
}
