// The model selects already-reviewed sentences. Dates, exceptions and citation
// tokens cannot be rewritten or supplied by the presentation step.
export async function conciseFacts(answer,input,run) {
  if(input.area_only){
    const paragraphs=answer.split(/\n+/).map(text=>text.trim()).filter(text=>text&&!/^(?:#{1,6}\s+[^\n]+|\*\*[^*]+\*\*[:：]?)$/.test(text));
    if(paragraphs.length<2)return answer;
    const choice=await run.model('lodging_paragraph',{question:input.question,history:(input.history||[]).slice(-3),paragraphs:paragraphs.map((text,index)=>({index,text}))});
    const paragraph=Number.isInteger(choice?.index)?paragraphs[choice.index]:null;
    const name=typeof choice?.area==='string'?choice.area.trim():'';
    const cited=text=>/\[[^\]\n]+\]/.test(text);
    if(paragraph&&name&&paragraph.replace(/\*\*/g,'').split(/[。！？\n]/)[0].includes(name)&&(!cited(answer)||cited(paragraph))){
      return paragraph;
    }
    // If the model paraphrased the district name but confirmed the selected
    // paragraph names its own subject, keep the original reviewed paragraph.
    if(choice?.standalone===true && paragraph && (!cited(answer)||cited(paragraph)))return paragraph;
    return answer;
  }
  const snippets=[];
  for(const paragraph of answer.split(/\n+/)){
    if(/^(?:#{1,6}\s+[^\n]+|\*\*[^*]+\*\*[:：]?)$/.test(paragraph.trim()))continue;
    // Unwrap inline emphasis before finding sentence boundaries and trailing citations.
    for(const line of paragraph.replace(/\*\*/g,'').match(/[^。！？\n]+(?:[。！？]+(?:[ \t]*\[[^\]\n]+\])*)?/g)||[]){
      const text=line.trim();
      if(text&&!/^\[[^\]\n]+\]$/.test(text))snippets.push(text);
    }
  }
  if(snippets.length<5)return answer;
  const decision=await run.model('brief_facts',{question:input.question,history:(input.history||[]).slice(-3),topic:input.required_topics[0],visit_date:input.visit_date,subject:input.place?.name||input.entity?.name,snippets});
  if(decision.keep_all||!Array.isArray(decision.indices))return answer;
  const ids=[...new Set(decision.indices)];
  if(!ids.length||ids.length>=snippets.length||ids.some(i=>!Number.isInteger(i)||i<0||i>=snippets.length))return answer;
  const selected=ids.map(i=>snippets[i]);
  if(input.required_topics[0]==='opening' && /^\d{4}-\d{2}-\d{2}$/.test(input.visit_date||'')){
    const [year,month,day]=input.visit_date.split('-').map(Number);
    const anchors=[input.visit_date,year+'年'+month+'月'+day+'日',month+'月'+day+'日'];
    const applicable=snippets.find(s=>anchors.some(t=>s.includes(t)) && /\d{1,2}[:：]\d{2}/.test(s) && /\[[^\]]+\]/.test(s));
    if(applicable && !selected.includes(applicable))selected.unshift(applicable);
  }
  if(/\[[^\]]+\]/.test(answer)&&!selected.some(s=>/\[[^\]]+\]/.test(s)))return answer;
  return selected.join('\n\n');
}

export async function conciseItinerary(answer,input,run) {
  if(!run?.model || !answer.includes('\n') || input.trip_context?.activities?.length>0)return null;
  // Decide the requested format from the traveler alone. The long, detailed
  // material returned by suppliers cannot decide how detailed the answer should be.
  const style=input.trip_context?.style;
  if(style==='detailed')return null;
  if(style!=='brief'){
    const intent=await run.model('itinerary_layout',{question:input.question,history:(input.history||[]).slice(-3)});
    if(intent?.compact!==true)return null;
  }
  const rows=[];
  let heading='';
  for(const line of answer.split(/\n+/)){
    const text=line.replace(/^\s*(?:#{1,6}|[-*>])\s*/,'').replace(/\*\*/g,'').trim();
    if(!text)continue;
    const headingOnly=/^#{1,6}\s/.test(line) || /^\s*\*\*[^*]+\*\*[:：]?\s*$/.test(line);
    if(headingOnly){heading=text;continue;}
    const sourceIds=[...new Set(text.match(/\[[^\]\n]+\]/g)||[])];
    for(const group of text.match(/[^。！？\n]+(?:[。！？]+(?:\s*\[[^\]\n]+\])*)?/g)||[]){
      const tokens=group.match(/\[[^\]\n]+\]/g)||[];
      const plain=group.replace(/\[[^\]\n]+\]/g,'').trim();
      if(plain)rows.push({heading,text:plain,citations:tokens.length?tokens:sourceIds.length===1?sourceIds:[]});
    }
  }
  if(rows.length<4)return null;
  const choices=await run.model('itinerary_outline',{question:input.question,history:(input.history||[]).slice(-3),
    rows:rows.map(({heading,text,citations},row)=>({row,heading,text,sourced:citations.length>0}))});
  const rowIndex=value=>Number.isInteger(value)?value:typeof value==='string' && /^\d+$/.test(value)?Number(value):null;
  const periods=[['morning','上午'],['lunch','午间'],['afternoon','下午'],['evening','晚上可选']];
  const used=new Set(),headingsShown=new Set(),slots=new Map(),places=new Set();
  for(const [key,label] of periods){
    const index=rowIndex(choices?.[key]);
    if(!Number.isInteger(index)||!rows[index]||used.has(index))continue;
    const row=rows[index];
    // The editor can select a reviewed sentence, never supply prose or facts.
    const heading=row.heading.replace(/^\*+|\*+$/g,'').trim();
    const text=row.text.replace(/^[，。:：；;\s]+|[，,；;。！\s]+$/g,'');
    if(!text)continue;
    const title=heading.replace(/^(?:清晨|早上|早晨|上午|中午|午间|午后|下午|傍晚|晚上|晚间)(?:到晚上)?\s*[：:、]\s*/, '');
    const showTitle=title&&!headingsShown.has(title)&&!text.includes(title);
    const body=showTitle?title+'。'+text:text;
    if(title)headingsShown.add(title);
    const ids=row.citations.join('');
    slots.set(label,'**'+label+'**　'+body+'。'+ids);
    places.add(row.text+' '+heading);used.add(index);
  }
  run.trace?.push({stage:'itinerary_selected_rows',available:rows.length,offered:Object.fromEntries(periods.map(([key])=>[key,rowIndex(choices?.[key])])),periods:[...slots.keys()]});
  if(!slots.has('上午')||!slots.has('下午'))return null;
  if(!slots.has('午间'))slots.set('午间','**午间**　在上午的游览点附近吃饭、坐一会儿，再去下午那一站。');
  const composed=periods.filter(([,label])=>slots.has(label)).map(([,label])=>slots.get(label)).join('\n\n');
  if(answer.includes('[')&&!composed.includes('['))return null;
  const selected=(input.candidates||[]).filter(p=>[...places].some(line=>line.includes(p.name))).map(p=>p.name);
  return {answer:composed,places:selected};
}
