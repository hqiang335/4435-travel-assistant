import {amapPlaceUrl} from './place-content.mjs';
import {point,metersBetween} from './place-discovery.mjs';
import {containmentEvidence} from '../public/demo/place-containment.js';
import {navigationUrl} from '../public/demo/navigation.js';

const compact=text=>String(text||'').normalize('NFKC').replace(/[\p{P}\p{Z}\s]+/gu,'');
const near=metersBetween;
const usable=p=>p?.provider_id&&p.location&&p.city_match!==false;
function fromPark(p,park){
  if(p.provider_id===park.provider_id)return false;
  if(containmentEvidence(p,park))return true;
  if(p.city&&park.city&&p.city.replace(/市$/,'')!==park.city.replace(/市$/,''))return false;
  const prefix=compact(park.name);
  if(!prefix||!compact(p.name).startsWith(prefix))return false;
  const suffix=compact(p.name).slice(prefix.length);
  return !!suffix&&!/^(附近|对面|旁|门外|周边)/.test(suffix);
}
const isGate=p=>/(?:门|入口|检票处|门售票处)[）)]?$/.test(p.name)&&!/^.*[-·]检票处$/.test(p.name)&&!/停车|地铁|高速|码头|商店|餐厅|门店|出口路/.test(p.name)&&!/^15|^19|^05/.test(p.typecode||'');
const mapSource=p=>({id:'walk-poi-'+p.provider_id,label:p.name+' · 高德地图',url:amapPlaceUrl(p.provider_id)});
const marker=p=>'[walk-poi-'+p.provider_id+']';

export async function walkingAdvice({request,park,origin,city,departure,run,search,route}){
  const gateOnly=request.type==='entrance';
  if(!park?.name||gateOnly&&!origin?.location)return null;
  const queries=new Map();
  const query=async term=>{
    if(!queries.has(term))queries.set(term,search(term).then(result=>(result.candidates||[]).filter(usable)));
    return queries.get(term);
  };
  const qualify=term=>compact(term).includes(compact(park.name))?term:park.name+term;
  const namedGates=[...new Set((request.gates||[]).map(qualify))].slice(0,4);
  const gates=new Map();
  const collectGates=async term=>{for(const p of await query(term))if(fromPark(p,park)&&isGate(p))gates.set(p.provider_id,p);};
  for(const term of namedGates)await collectGates(term);
  // An entrance comparison can need additional gates. A short park tour needs a verified entry.
  if(!gates.size || gateOnly && namedGates.length<4)await collectGates(park.name+'入口');
  const stops=new Map();
  if(!gateOnly)for(const hint of (request.stops||[])){
    const options=await query(qualify(hint));
    const name=compact(hint).replace(compact(park.name),'');
    const same=options.find(p=>fromPark(p,park)&&!isGate(p)&&compact(p.name).replace(compact(park.name),'')===name);
    if(same)stops.set(same.provider_id,same);
  }
  if(!gates.size||!gateOnly&&stops.size<2)return null;
  const memo=new Map();
  const leg=(a,b)=>{
    const key=a.provider_id+'>'+b.provider_id;
    if(!memo.has(key)){
      const q={city,city_code:a.city_code||park.city_code,origin:point(a),destination:point(b),coordinate_system:'GCJ-02',mode:'walking',departure_at:departure};
      memo.set(key,route(q).then(v=>(v.alternatives||[]).find(x=>x.mode==='walking'&&Number.isFinite(x.minutes)&&Number.isFinite(x.distance_m)&&x.distance_m>0)||null));
    }
    return memo.get(key);
  };
  const results=[];
  if(gateOnly){
    for(const g of [...gates.values()].sort((a,b)=>near(origin,a)-near(origin,b)).slice(0,3)){
      const p=await leg(origin,g);if(p)results.push({g,p});
    }
    results.sort((a,b)=>a.p.distance_m-b.p.distance_m);
    if(!results.length)return null;
    const {g,p}=results[0],roads=[...new Set((p.steps||[]).map(s=>s.road).filter(Boolean))];
    const url=navigationUrl(origin,g,'walking');
    const answer='从**'+origin.name+'**出发，建议走**'+g.name+'**。高德步行路线约 '+p.distance_m+' 米、'+p.minutes+' 分钟。'+marker(g)+(roads.length?'\n\n沿'+roads.slice(0,3).join('、')+'走，终点已设在这个门口。[walk-route]':'');
    return {answer,blocks:[{type:'route',from:origin,to:g,route:p,navigation_url:url}],sources:[mapSource(g),{id:'walk-route',label:'到园门的步行路线 · 高德',url}]};
  }
  const pairs=[];
  for(const first of stops.values())for(const second of stops.values())if(first!==second){
    const gate=[...gates.values()].sort((a,b)=>near(first,a)-near(first,b))[0];
    const outward=near(gate,first)+near(first,second);
    pairs.push({gate,first,second,outward});
  }
  pairs.sort((a,b)=>a.outward-b.outward);
  let partial=null;
  for(const {gate,first,second} of pairs.slice(0,4)){
    const initial=await leg(gate,first),middle=await leg(first,second);
    const hard=p=>p?.steps?.some(step=>/台阶|阶梯|楼梯|陡坡|轮渡|摆渡船/.test(step.instruction||''));
    if(initial&&!hard(initial)&&(!request.minutes||initial.minutes<=request.minutes)&&!partial)partial={gate,first,initial};
    if(!initial||!middle)continue;
    const lastGate=[...gates.values()].sort((a,b)=>near(second,a)-near(second,b))[0];
    const back=await leg(second,lastGate);
    if(!back||[initial,middle,back].some(hard)||request.minutes&&[initial,middle,back].some(p=>p.minutes>request.minutes))continue;
    const links=[gate,first,second,lastGate].map(mapSource);
    const segments=[[gate,first,initial],[first,second,middle],[second,lastGate,back]];
    const steps=segments.map(([a,b,p],index)=>{
      const id='walk-leg-'+(index+1);links.push({id,label:a.name+' → '+b.name+' · 高德步行',url:navigationUrl(a,b,'walking')});
      return a.name+' → '+b.name+'，步行约 '+p.distance_m+' 米、'+p.minutes+' 分钟。['+id+']';
    });
    const rest=request.minutes?'按你说的每走约 '+request.minutes+' 分钟想歇一歇，':'';
    run.trace.push({stage:'verified_walking_legs',stops:[first.name,second.name],minutes:segments.map(s=>s[2].minutes)});
    return {answer:'建议看**'+first.name+'**和**'+second.name+'**，从'+gate.name+'进。两处之间走陆路即可。\n\n'+steps.map(s=>'- '+s).join('\n')+'\n\n'+rest+'到第一处先歇，再决定是否走第二段。地图用时只算步行；遇到长台阶可以留在下方看外景，或趁体力还够原路返回。',
      blocks:[],sources:[...new Map(links.map(s=>[s.id,s])).values()]};
  }
  if(partial){
    const {gate,first,initial}=partial,url=navigationUrl(gate,first,'walking');
    return {answer:'先从**'+gate.name+'**走到**'+first.name+'**，地图步行约 '+initial.distance_m+' 米、'+initial.minutes+' 分钟。[walk-route]\n\n可以把这里当作折返点，休息后沿来路返回。第二处的步行距离还没有核实。',
      blocks:[],sources:[{id:'walk-route',label:'园门至首站步行路线',url}]};
  }
  return null;
}
