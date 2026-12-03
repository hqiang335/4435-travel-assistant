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
      // 名称细微差别兜底：同一地点在平台/地图上的名称可能括注不同，也可能
      // 基础名多几个字（"炳胜品味"↔"炳胜品味餐厅"、"小龙翻大江"↔"小龙翻大江火锅"）
      // 或少几个字（"炳胜"↔"炳胜品味"）。规则：
      // a) 去掉分店括注后的基础名完全相同；
      // b) 去掉餐饮/店铺类后缀词（火锅/食府/餐厅/料理/面馆/茶馆…）后相同；
      // c) 一方完整包含另一方且差额 ≤3 字、差额不是设施词（停车场/售票处/入口…）。
      // 多个候选同时命中不猜，交回上层按地址等继续辨析。
      const baseOf=s=>canonicalPlaceName(s).replace(/[（(][^()（）]*[)）]$/u,'');
      const foodSuffix=/火锅(?:店)?|食府|酒楼|酒家|饭店|饭庄|饭馆|餐厅|料理(?:店)?|小吃(?:店)?|面馆|粉店|甜品(?:店)?|茶楼|茶馆|咖啡馆?|咖啡店?|大排档|烧烤(?:店)?|斋|餐厅|饭店|店$/u;
      const facility=/停车场|售票处?|售票厅|出入口?|入口|出口|游客中心|服务中心|地铁站|公交站|卫生间|厕所|便利店|充电站$/u;
      const targetBase=baseOf(name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'');
      const trim=b=>b.replace(foodSuffix,'');
      const near=rows.filter(p=>{
        const b=baseOf(p.name).replace(new RegExp('^'+String(city).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'市?','u'),'');
        if(b===targetBase||trim(b)===trim(targetBase))return true;
        const [long,short]=b.length>=targetBase.length?[b,targetBase]:[targetBase,b];
        return short.length>=4&&long.includes(short)&&long.length-short.length<=3&&!facility.test(long);
      });
      return near.length===1?near[0]:null;
    })();
    if(match)return {place:match,candidates:rows,queries};
  }
  return {place:null,candidates:[...candidates.values()],queries};
}
