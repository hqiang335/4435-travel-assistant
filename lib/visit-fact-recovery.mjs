// When review cannot relate a claim to its cited page, only verbatim material
// from a bound first-party page may substitute for the rejected prose.
export function reservationSourceExcerpt(input){
  if(input.required_topics?.length!==1||input.required_topics[0]!=='reservation')return null;
  const target=input.place?.name||input.entity?.name;
  const norm=s=>String(s||'').normalize('NFKC').replace(/[()\s]/g,'');
  const pages=(input.articles||[]).filter(a=>a.publisher_verified&&a.source_kind==='official_document'&&a.entity_bound&&norm(a.entity_name)===norm(target));
  for(const a of pages){
    for(const b of a.evidence_blocks||[]){
      if(b.date_check?.status==='outside')continue;
      const clauses=(b.text||'').split(/[。\n]+/).map(s=>s.trim()).filter(s=>s.length>=12&&s.length<=240);
      const policy=clauses.find(s=>/分时.{0,5}(?:全)?预约|实名.{0,8}预约|参观.{0,5}须预约|无需预约/.test(s)&&!/团队|团体|讲解|特展|课程|研学/.test(s)&&
        (!/免预约|无需预约/.test(s)||/本馆|全体|普通观众|散客/.test(s)));
      if(!policy)continue;
      return {answer:policy+'。['+a.id+']',id:a.id};
    }
  }
  return null;
}

export function removeUnsupportedDraftClosures(answer,input){
  if(input.deliverable!=='itinerary_draft')return answer;
  const sources=(input.articles||[]).filter(a=>a.publisher_verified&&a.source_kind==='official_document');
  const recurring=/(?:每?周|星期)[一二三四五六日天](?:通常|常规|一般|正常)?[休闭][馆园]|(?:[休闭][馆园]日).{0,6}(?:周|星期)[一二三四五六日天]/;
  const norm=s=>s.normalize('NFKC').replace(/[\p{P}\p{S}\s]/gu,'');
  return answer.split('\n').map(line=>(line.match(/[^。！？]+[。！？]*(?:[ \t]*\[[^\]\n]+\])*/g)||[]).filter(clause=>{
    if(!recurring.test(clause))return true;
    const key=norm(clause.replace(/\[[^\]]*\]/g,''));
    return sources.some(a=>clause.includes('['+a.id+']')&&norm(a.passage||'').includes(key));
  }).join('')).join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
