// Select displayed POIs separately from retaining raw search evidence.
export function displayCandidates(candidates,query=''){
  const unique=[...new Map(candidates.map(p=>[p.provider_id,p])).values()],ids=new Set(unique.map(p=>p.provider_id));
  return unique.filter(p=>{
    const explicit=query&&p.name===query;
    if(!explicit&&(/公交车站|公交站|停车场|出入口|售票处|检票口|地铁站/.test(p.category||'')||/^(1507|1505|1509|1603)/.test(p.typecode||'')||/\((?:公交站|地铁站)\)|（(?:公交站|地铁站)）|[东西南北]门$|售票处$|停车场$/.test(p.name)))return false;
    return explicit||!p.parent_id||!ids.has(p.parent_id);
  });
}
