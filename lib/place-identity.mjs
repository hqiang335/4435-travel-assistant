const compact=s=>(s||'').replace(/[\s·・]/g,'');
const base=s=>compact(s).replace(/[（(].*$/,'').replace(/(?:书店|书城)$/,'');
export function requestedPlaceName(question){
  const positive=question.replace(/(?:不想去|不去)[^，。；\n]*/g,'');
  const match=positive.match(/(?:想去|想加|添加|加入|加)(?:上|入)?(?:一[个家站]|个|家)?([^，。；\n]{2,60})/);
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
  const direct=candidates.filter(p=>compact(p.name)===compact(name)||compact(p.name)===compact(parts.at(-1)));
  const filtered=direct.length===1?direct:candidates.filter(p=>!/地铁站|公交车站|停车场|售票处|检票口/.test(p.name+' '+(p.category||''))||/地铁|公交|停车|售票|检票/.test(name));
  if(filtered.length!==1)return {place:null,candidates:filtered.slice(0,5)};
  const place=await detail(filtered[0].provider_id);
  return {place:place||null,candidates:place?[]:candidates};
}
