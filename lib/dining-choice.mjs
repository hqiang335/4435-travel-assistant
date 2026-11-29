// A counted recommendation and its map action share the same selected record.
export async function chooseDiningPlace(input, context, evidence, run) {
  const normalize=value=>String(value||'').normalize('NFKC').replace(/\s+/g,'');
  const sources=new Set(evidence.sources.map(s=>s.id));
  const options=[];
  const add=(name,providerId,sourceId,address,description)=>{
    if(!name||!sources.has(sourceId)||options.some(row=>normalize(row.name)===normalize(name)))return;
    const bound=evidence.materials.filter(m=>normalize(m.entity?.name)===normalize(name)&&!m.conflict_ids?.length&&m.source_ids?.some(id=>sources.has(id)));
    const notes=bound.filter(m=>m.field==='statement'&&typeof m.value==='string').map(m=>({value:m.value,source:m.source_ids.find(id=>sources.has(id))}));
    if(description)notes.unshift({value:description,source:sourceId});
    options.push({name,providerId,sourceId,address,notes});
  };
  for(const p of context.candidates){
    const raw=input.candidates.find(item=>item.provider_id===p.provider_id);
    const facts=[raw?.category,...[raw?.tags].flat()].filter(value=>typeof value==='string'&&value).join('，');
    add(p.name,p.provider_id,p.source_id,p.address,facts);
  }
  for(const p of evidence.text_candidates||[]){
    if(p.scope_status==='outside'||p.entity_status==='mismatch')continue;
    add(p.name,null,p.source_ids?.find(id=>sources.has(id)),p.address,'');
  }
  if(!options.length)return null;
  const result=await run.model('dining_choice',{question:input.question,history:context.history,preferences:input.preferences,area:context.target,keyword:input.keyword,budget:input.budget,
    options:options.map((p,index)=>({index,name:p.name,address:p.address,has_map:!!p.providerId,notes:p.notes.map(n=>n.value)}))});
  if(result?.sufficient!==true||!Number.isInteger(result.index)||!options[result.index])return null;
  const selected=options[result.index];
  // The optional detail is copied from a single record. Free-form explanations
  // would allow the writer to reintroduce another business or an unsupported dish.
  const note=Number.isInteger(result.note_index)?selected.notes[result.note_index]:null;
  const quote=typeof result.quote==='string'?result.quote.trim():'';
  const otherNames=options.filter(p=>p!==selected).map(p=>normalize(p.name));
  const valid=quote&&quote.length<=90&&note?.value.includes(quote)&&!otherNames.some(n=>normalize(quote).includes(n))&&!/[\n\[\]【】*<>]/.test(quote);
  const lead='推荐**'+selected.name+'**。['+selected.sourceId+']';
  const details=valid?quote.replace(/[。；;，、\s]+$/,'')+'。['+note.source+']':'';
  const address=selected.address?'地址是'+selected.address.replace(/[。；;，\s]+$/,'')+'。['+selected.sourceId+']':'';
  return {answer:[lead,details,address].filter(Boolean).join('\n\n'),selected:selected.providerId?[{id:selected.providerId}]:[]};
}

// A supplier may name a restaurant even when a map lookup has failed. Keep the
// original record as the citation and label the map action as a name search.
export async function supplierDiningChoice(input, context, evidence, run) {
  const known = new Set(evidence.sources.map(source => source.id));
  const records = (evidence.records || []).flatMap(record => {
    const supplier = input.supplier_results?.[record.raw_ref?.index];
    if (!known.has(record.source_id) || !supplier?.ok || typeof supplier.content?.text !== 'string') return [];
    return [{id:record.source_id, text:supplier.content.text}];
  });
  const area = context.target?.name || input.anchor || input.city;
  if (!area) return null;
  const searchAction = name => ({
    id:'dining-map-search', label:'在高德搜索'+name,
    url:'https://uri.amap.com/search?'+new URLSearchParams({keyword:name, city:input.city || '', src:'manxing', callnative:'0'})
  });
  const fallback = () => {
    const keyword = [area, input.keyword || '餐厅'].join(' ');
    return {answer:'这次没有核实到一家能按店名找到的餐馆。可以在地图上查看**'+keyword+'**附近的门店。[dining-map-search]', selected:[], extra_sources:[searchAction(keyword)]};
  };
  if (!records.length) return fallback();
  const answer = await run.model('named_supplier_restaurant', {question:input.question, history:context.history, area,
    preferences:input.preferences, budget:input.budget, exclusions:input.exclude_terms, records});
  const {name, quote, source_id:source, address, detail} = answer || {};
  const record = records.find(row => row.id === source);
  if (!record || typeof name !== 'string' || name.trim().length < 2 || name.length > 70 ||
      typeof quote !== 'string' || !quote.includes(name) || !record.text.includes(quote)) return fallback();
  // A field label followed by a colon is insufficient evidence of a business name.
  const occurrences = quote.split(name).slice(1);
  if (occurrences.every(tail => /^[\s*]*[:：]/.test(tail))) return fallback();
  const safe = text => text.replace(/[\[\]*<>\n]/g,'').trim();
  const note = typeof detail === 'string' && detail.length <= 85 && record.text.includes(detail) ? safe(detail) : '';
  const location = typeof address === 'string' && address.length <= 100 && record.text.includes(address) ? safe(address) : '';
  const merchant = safe(name);
  return {answer:'可以考虑**'+merchant+'**。['+source+']'+(note?' '+note+'。['+source+']':'')+
    (location?'\n\n地址是'+location+'。['+source+']':'')+'\n\n在高德按店名查位置。[dining-map-search]',
    selected:[], extra_sources:[searchAction(merchant)]};
}
