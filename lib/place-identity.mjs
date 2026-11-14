const compact=s=>(s||'').replace(/[\s·・]/g,'');
const base=s=>compact(s).replace(/[（(].*$/,'').replace(/(?:书店|书城)$/,'');
export function requestedPlaceName(question){
  const match=question.match(/(?:想去|想加|添加|加入|加)(?:上|入)?(?:一[个家站]|个|家)?([^，。；\n]{2,60})/);
  if(!match)return null;
  const name=match[1].replace(/(?:到|进)(?:第[一二三\d]天|今天|行程).*$/,'').replace(/(?:帮我|请|并|然后|停留|逛|休息).*$/,'').trim();
  const subject=name.split('的').at(-1);
  if(/^(?:一[个家站])?(?:餐厅|餐馆|正餐|茶馆|咖啡馆|书店|景点|地方|店铺|行程|预算|时间)(?:$|.*(?:附近|分钟|小时))/.test(subject)||/^(?:一家|一个|人均|预算)/.test(subject))return null;
  return name||null;
}
export async function resolveRequestedPlace(name,{search,detail}){
  // The optional "X里的Y" qualifier is part of identity, not a nearby-search anchor.
  const parts=name.split('的'),qualifier=parts.length>1?compact(parts.slice(0,-1).join('的')).replace(/(?:里面|内)$/,'').replace(/(公园|景区|商场|古镇|广场)里$/,'$1'):'',requested=base(parts.at(-1));
  const query=parts.length>1?parts.join(' '):name;
  let result=await search(query);
  const candidates=(result.candidates||[]).filter(p=>{
    const candidate=base(p.name),full=compact(p.name+' '+(p.address||''));
    return requested.length>=2&&(candidate===requested||candidate.includes(requested)||requested.includes(candidate)&&candidate.length>=2)&&(!qualifier||full.includes(qualifier));
  });
  if(candidates.length!==1)return {place:null,candidates:candidates.slice(0,5)};
  const place=await detail(candidates[0].provider_id);
  return {place:place||null,candidates:place?[]:candidates};
}
