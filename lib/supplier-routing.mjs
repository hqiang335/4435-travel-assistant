// Server-owned policy: HTTP callers cannot choose providers or override evidence.
export const supplierRoutingVersion='supplier-routing/2.1.1';
const foodKinds=new Set(['restaurant','food','tea','cafe']);
const compact=value=>typeof value==='string'?value:'';
export function researchTopics(task={}) {
  if(task.required_topics?.length)return [...new Set(task.required_topics)];
  const text=[task.question,...(task.topics||[])].filter(Boolean).join(' '),topics=(task.research_needs||[]).map(n=>n.topic);
  // A presentation hint may fill an unspecified brief, but cannot add a research task.
  const useFormatHint=topics.length===0;
  if(/订位|订座|订桌|包间|包厢|等位|排队|booking/.test(text))topics.push('booking');
  if(/预约|入场|reservation/.test(text))topics.push('reservation');
  if(/门票|票价|购票|入场费|ticket/.test(text))topics.push('ticket');
  if(/讲解|导览|guide_service/.test(text))topics.push('guide_service');
  const explicitDishes=/推荐菜|招牌|菜单|点菜|点什么|怎么点|dishes|menu/.test(task.intent==='discover'?compact(task.question):text);
  if(explicitDishes||task.intent!=='discover'&&(/吃什么/.test(text)||useFormatHint&&task.answer_kind==='dishes'))topics.push('dishes');
  if(/餐厅推荐|餐厅|餐馆|好吃|美食|吃饭|吃什么|用餐场景|recommendation/.test(text)&&task.intent==='discover')topics.push('recommendations');
  if(/看点|值得看|特色|景点|features/.test(text))topics.push('features');
  if(/体验|项目|表演|活动|演出|展览|特展|展期|activities/.test(text))topics.push('activities');
  if(/怎么玩|游玩|游览|攻略|指南|顺序|走法|itinerary/.test(text)||useFormatHint&&task.answer_kind==='guide'&&!task.topics?.includes('overview'))topics.push('itinerary');
  if(/逛多久|玩多久|参观多久|游览多久|停留|时长|duration/.test(text))topics.push('duration');
  if(/营业|开放时间|闭馆|闭园|几点|opening/.test(text))topics.push('opening');
  if(/电话|地址|联系方式|contact/.test(text))topics.push('contact');
  return [...new Set(topics.length?topics:[task.intent==='discover'?'recommendations':'overview'])];
}
export function planSupplierRoute(task={}, {strategy='domain',configuredProviders=[]}={}) {
  if(!['domain','dual'].includes(strategy))throw Error('INVALID_SUPPLIER_STRATEGY');
  const available=[...new Set(configuredProviders)].filter(p=>['meituan','flyai'].includes(p));
  const question=[task.question,...(task.topics||[])].filter(Boolean).join(' '),required_topics=researchTopics(task);
  const food=/餐厅|餐馆|餐饮|美食|吃什么|好吃|点菜|订位|订座|订桌|火锅|茶馆|咖啡|菜品|菜单|dishes/.test(question)||task.kinds?.some(kind=>foodKinds.has(kind))||/^05/.test(compact(task.place?.typecode));
  const touring=/怎么玩|游玩|游览|攻略|指南|看点|参观|景点|游览顺序/.test(compact(task.question));
  const mapOnly=task.intent==='navigate'||required_topics.every(topic=>topic==='contact')&&!/预约|订位|预订/.test(question);
  const domain=task.deliverable==='itinerary_draft'?'attraction':mapOnly?'map':task.kinds?.includes('hotel')?'lodging':food&&touring?'mixed':food?'food':'attraction';
  const official_facts=domain==='attraction'&&task.intent!=='discover'&&required_topics.some(t=>['ticket','reservation','opening','activities'].includes(t))&&required_topics.every(t=>['ticket','reservation','opening','activities','contact'].includes(t));
  if(official_facts&&strategy==='domain')return {version:supplierRoutingVersion,strategy,domain,official_facts:true,required_topics,initial_providers:task.live_lookup&&available.includes('flyai')?['flyai']:[],secondary_provider:null,available_providers:available};
  const preferred=domain==='map'?[]:domain==='mixed'?['flyai','meituan']:[domain==='food'?'meituan':'flyai'];
  const initial_providers=strategy==='dual'&&domain!=='map'?available:preferred.filter(p=>available.includes(p));
  // 美团关闭时，餐饮没有供应商主源：保持地图主源，不把飞猪错派去选餐厅。
  if(!initial_providers.length&&domain!=='map'&&available.length&&domain!=='food')initial_providers.push(available[0]);
  const secondary_provider=strategy==='domain'&&domain!=='mixed'&&domain!=='map'?available.find(p=>!initial_providers.includes(p))||null:null;
  return {version:supplierRoutingVersion,strategy,domain,required_topics,initial_providers,secondary_provider,available_providers:available};
}
export function decideSupplierSupplement(route,evidence={}) {
  if(!route.secondary_provider)return {provider:null,reason:'no_complementary_provider',topics:[]};
  const allowed=route.domain==='food'?new Set(['recommendations','dishes','overview']):new Set(['features','activities','itinerary','duration','overview','recommendations']);
  const gaps=(evidence.gaps||[]).filter(gap=>gap.kind==='content'&&allowed.has(gap.topic));
  // Missing current rules/menu proof is a basis gap, not a reason to ask a
  // second AI for the same policy. Only applicable missing content triggers it.
  return gaps.length?{provider:route.secondary_provider,reason:'missing_applicable_content',topics:[...new Set(gaps.map(gap=>gap.topic))]}:{provider:null,reason:'no_complementary_content_gap',topics:[]};
}
