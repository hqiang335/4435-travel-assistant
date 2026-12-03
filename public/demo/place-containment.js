const id=p=>p?.provider_id||p?.providerId;
const city=p=>(p?.city||'').replace(/市$/,'');
const text=s=>(s||'').replace(/\s/g,'');
export function areaName(p){
  let name=text(p?.name);const town=city(p);
  if(town&&name.startsWith(town))name=name.slice(town.length);
  return name.replace(/(?:风景名胜区|风景区|景区|步行街)$/,'');
}
function distance(a,b){
  if(!a?.location||!b?.location)return Infinity;
  const rad=Math.PI/180,lat=(a.location.latitude+b.location.latitude)/2*rad;
  return Math.hypot((a.location.longitude-b.location.longitude)*111320*Math.cos(lat),(a.location.latitude-b.location.latitude)*111320);
}
// Provider parentage has priority. Explicit indoor/address evidence is a separately
// labelled inference; proximity or a station in an address never establishes containment.
export function containmentEvidence(child,parent,records={}){
  if(!id(child)||!id(parent)||id(child)===id(parent)||city(child)&&city(parent)&&city(child)!==city(parent))return null;
  if(child.parent_id===id(parent))return {basis:'provider_parent',score:100,path:[id(child),id(parent)]};
  if(parent.children?.some(p=>id(p)===id(child)))return {basis:'provider_children',score:100,path:[id(child),id(parent)]};
  const byId=new Map(Object.values(records).filter(Boolean).map(p=>[id(p),p])),seen=new Set([id(child)]),path=[id(child)];let current=child;
  for(let depth=0;depth<3&&current?.parent_id&&!seen.has(current.parent_id);depth++){
    path.push(current.parent_id);if(current.parent_id===id(parent))return {basis:'provider_ancestry',score:90,path};
    seen.add(current.parent_id);current=byId.get(current.parent_id);
  }
  const name=areaName(parent);
  if(name.length<3||!/(?:公园|游乐场|游乐园|主题乐园|欢乐谷|广场|景区|风景|商场|购物中心|步行街|古镇|校园|大学|博物馆)/.test((parent.category||'')+' '+parent.name)||distance(child,parent)>1800)return null;
  // Drop directions in parentheses, especially "某景区地铁站..." reference addresses.
  const address=text(child.address).replace(/[（(][^）)]*[）)]/g,'');
  const index=address.indexOf(name);if(index<0)return null;
  const suffix=address.slice(index+name.length);
  if(/^(?:附近|旁|外|对面|周边|地铁|公交|路口)/.test(suffix))return null;
  const indoor=/^(?:内|园内|景区内|商场内|[A-Z]?[-负]?\d+(?:层|楼|栋|号)|地下|地上|[东西南北](?:广场|区|座)|[一二三四五六七八九十]+(?:层|楼)|B\d)/i.test(suffix);
  if(!indoor&&!/^[\p{Script=Han}]{2,12}(?:主题)?区(?:内|$)/u.test(suffix))return null;
  return {basis:'explicit_site_address',score:70,parent_name:parent.name,address:child.address,path:[id(child),id(parent)]};
}
