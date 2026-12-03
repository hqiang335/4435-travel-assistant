// Retrieval can be permissive; accepting an identity remains conservative.
export const canonicalPlaceName=value=>String(value||'').normalize('NFKC').toLowerCase()
  .replace(/[\s·•・,，。._—–-]/gu,'').replace(/分店(?=\)|$)/gu,'店')
  .replace(/(?:旅游)?(?:风景名胜区|风景区|景区)$/u,'');
export function placeNameQueries(name,{brand='',city=''}={}){
  const raw=String(name||'').trim(),base=raw.replace(/[（(][^()（）]*[)）]$/u,'').trim();
  const local=raw.replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'');
  const variants=[raw,brand||base,raw.normalize('NFKC').replace(/[·•・]/gu,' '),base.replace(/[·•・].*$/u,''),local];
  return [...new Set(variants.map(v=>v.trim()).filter(v=>v.length>=2))].slice(0,4).map(v=>v.slice(0,80));
}
export async function resolveMapName(name,{search,city='',brand='',accept,signal}){
  const candidates=new Map(),queries=[],names=placeNameQueries(name,{brand,city});
  for(const query of names){
    signal?.throwIfAborted();queries.push(query);
    const found=await search(query);
    if(found.ok===false){
      if(['PROVIDER_DAILY_QUOTA','PROVIDER_REJECTED','PROVIDER_UNAVAILABLE','PLACES_UNCONFIGURED'].includes(found.code))break;
      continue;
    }
    for(const p of found.candidates||[])if(p.provider_id&&p.city_match!==false&&
      (!p.city||p.city.replace(/市$/u,'')===city.replace(/市$/u,'')))candidates.set(p.provider_id,p);
    const rows=[...candidates.values()];
    const match=accept?accept(rows):(()=>{
      const target=canonicalPlaceName(name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'');
      const same=rows.filter(p=>canonicalPlaceName(p.name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'')===target);
      if(same.length===1)return same[0];
      // 名称细微差别兜底（如"炳胜品味(珠江新城旗舰店)"与"炳胜品味(珠江新城店)"）：
      // 去掉分店括注后的基础名完全相同时认定同一地点；基础名不同的
      // （如"宽窄巷子停车场"）不接受，多分店同基础名也不猜，交回上层辨析。
      const baseOf=s=>canonicalPlaceName(s).replace(/[（(][^()（）]*[)）]$/u,'');
      const targetBase=baseOf(name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'');
      const near=rows.filter(p=>baseOf(p.name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'')===targetBase);
      return near.length===1?near[0]:null;
    })();
    if(match)return {place:match,candidates:rows,queries};
  }
  return {place:null,candidates:[...candidates.values()],queries};
}
