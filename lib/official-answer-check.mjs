// Preserve source qualifications after composition, without another model call.
// These checks do not certify the truth of a website or image transcription.
export function enforceOfficialAnswerBounds(answer,context,evidence) {
  const checks=[],official=(evidence.materials||[]).filter(m=>m.source_kind==='official_document'&&m.complete_block);
  const activityQuestion=/活动|展览|演出|表演/.test(context.question||'');
  const freeShow=/包含在门票|含在门票|免费(?:观看|观演)|免费观看|无需另行购票/;
  if(activityQuestion&&official.length&&!official.some(m=>freeShow.test(m.value))){
    answer=answer.split(/\n\s*\n/).map(paragraph=>paragraph.split(/(?<=[。；;])(?=.)/u).filter(part=>{
      if(!freeShow.test(part))return true;
      checks.push({rule:'unsupported_show_admission',action:'removed',original:part});return false;
    }).join('').trim()).filter(Boolean).join('\n\n');
  }
  for(const material of official){
    const value=String(material.value||'');
    // A dated override of a weekly closure is not a permanent weekly rule.
    if(activityQuestion&&/\d{1,2}[./月]\d{1,2}日不停演/.test(value)&&context.visit_date){
      const match=/周([一二三四五六日天])[（(][^）)]*\d{1,2}[./月]\d{1,2}日不停演/.exec(value);
      if(match&&answer.includes('周'+match[1]+'不停演')){
        answer=answer.replaceAll('周'+match[1]+'不停演',context.visit_date+'（周'+match[1]+'）不停演');
        checks.push({rule:'dated_weekday_exception',action:'qualified',claim_id:material.claim_id});
      }
    }
    const exceptions=[...value.matchAll(/[（(]([^）)]*(?:另含|例外|除外)[^）)]*)[）)]/g)].map(m=>m[1]);
    const weekdays=exceptions.flatMap(text=>[...text.matchAll(/周[一二三四五六日天]/g)].map(m=>m[0]));
    if(!weekdays.length)continue;
    const amounts=(material.ticket_facts||[]).map(f=>f.amount);
    const paragraphs=answer.split(/\n\s*\n/).filter(p=>amounts.some(n=>p.includes(n+'元'))&&material.source_ids.some(id=>p.includes('['+id+']')));
    if(paragraphs.length&&!paragraphs.some(p=>weekdays.every(day=>p.includes(day)))){
      answer+='\n\n**指定日票的适用条件**：'+value+material.source_ids.map(id=>'['+id+']').join('');
      checks.push({rule:'ticket_date_exception',action:'restored_source_row',claim_id:material.claim_id});
    }
  }
  // Tiny proper names in an image are less reliable than the numerical row.
  // Preserve the weekday restriction while refusing to certify that name from
  // OCR alone. The complete original transcription remains in the evidence.
  for(const material of official.filter(m=>m.limitations?.includes('image_transcription_not_independently_verified'))){
    for(const match of String(material.value).matchAll(/[（(]([^（）()]{2,30})期间另含每?周[一二三四五六日天]/g)){
      const name=match[1];
      if(!answer.includes(name)||official.some(m=>!m.limitations?.includes('image_transcription_not_independently_verified')&&String(m.value).includes(name)))continue;
      answer=answer.replaceAll(name,'相关活动（具体名称请对照官网原图）');
      checks.push({rule:'unverified_image_event_name',action:'qualified',claim_id:material.claim_id});
    }
  }
  return {answer,checks};
}
