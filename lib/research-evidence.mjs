// Deterministic provenance and material selection, not a semantic fact verifier.
// Raw records remain with the caller. No network, model calls, or cross-user state.
import {datedMapHours,insideSight} from './visit-access.mjs';
export const evidenceVersion = 'research-evidence/1.4.0';
const string = value => typeof value === 'string' ? value : '';
const list = value => Array.isArray(value) ? value : [];
const unique = values => [...new Set(values)];
const normalized = value => string(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const cityName = value => normalized(value).replace(/市$/, '');
const nameKey = value => normalized(value).replace(/[()]/g,'').replace(/全国|景区|分店|总店|店/g,'');
const hash = value => { let h=2166136261; for (const c of string(value)) h=Math.imul(h^c.charCodeAt(0),16777619); return (h>>>0).toString(36); };
const labelFor = provider => ({meituan:'美团',flyai:'飞猪',amap:'高德地图'})[provider] || provider;
const topicRules = {
  recommendations:/推荐|选店|餐厅|餐馆|吃什么|好吃|美食|用餐|火锅|川菜|restaurant|recommendation/i,
  dishes:/菜品|推荐菜|招牌|菜单|点菜|点什么|锅底|毛肚|虾滑|鸭血|配菜|口味|dishes|menu/i,
  booking:/订位|订座|包间|包厢|预订|等位|排队|booking/i,
  reservation:/预约|实名|入场|reservation/i,
  ticket:/门票|购票|票价|售票|ticket/i,
  features:/看点|特色|历史|建筑|殿|文化|景观|书店|故居|features/i,
  activities:/体验|活动|演出|表演|节目|展览|展期|特展|川剧|茶园|喝茶|游玩|逛|activities/i,
  itinerary:/游船|轮渡|索道|缆车|摆渡车|接驳车|停航|停运|路线|顺序|走法|先.*再|行程|itinerary/i,
  duration:/时长|多久|停留|小时|分钟|duration/i,
  opening:/停航|停运|开航|复航|复运|营业|开放|闭馆|入园时间|几点|opening/i,
  contact:/电话|联系|地址|contact/i,
  guide_service:/讲解|导览|讲解员|语音导览|guide_service/i,
  price:/价格|人均|费用|预算|元|price/i,
};
const criticalTopics = new Set(['booking','reservation','ticket','dishes','opening']);
const topicLabels = {recommendations:'选店',dishes:'门店菜品',booking:'订位方式与规则',reservation:'预约规则',ticket:'门票与入场项目',features:'看点',activities:'体验',itinerary:'游览顺序',duration:'停留时间',opening:'开放时间',contact:'联系方式',guide_service:'讲解与导览',price:'价格',overview:'地点介绍'};
const classifyTopics = text => Object.entries(topicRules).filter(([,rule])=>rule.test(text)).map(([topic])=>topic);
const withoutMarkup = text => text.replace(/<\/?(?:answer|think|analysis)[^>]*>/gi,'').replace(/!\[[^\]]*\]\([^\n]*?\)/g,'').replace(/\[([^\]]+)\]\(https?:\/\/[^\n]*?\)/g,'$1').replace(/https?:\/\/[^\s]+/g,'').replace(/^[#>*\s-]+/g,'').replace(/\*\*/g,'').trim();
const unavailability = /(?:未能?|没有|无法|未)(?:找到|查到|查得|查询到|检索到|获取到|获取|提供|收录|确认)|暂无(?:.*?)(?:资料|数据|记录)|数据(?:库)?(?:中)?不(?:包含|提供)|查无(?:资料|实体|结果)|(?:没有|无).{0,60}(?:记录|结果|资料)|无(?:该|本)?(?:门店|品牌).*(?:实体|数据)|并不包含|不能提供|^\|.*(?:能否提供|❌|✅)/;
const uncertainty = /无法确认|尚未确认|未确认|不确定|不能(?:确认|断言)|未知|未核验|以.*为准/;
const processOnly = /^(?:好呀|来.*旅行.*重头戏|小团|我(?:们)?(?:在|已|对|查询|检索)|(?:美团|飞猪)(?:数据|这边|未找到|没有)|(?:几个容易混淆|检索过程|检索说明|查询结果|数据来源)|provider_id\b)|按.*检索|均非|已在地图上.*标注|按你的要求.*只做信息|全程只做信息|随时告诉小团/i;
const dietaryGuarantee=/完全无内脏|不含内脏|无内脏负担|完全不辣|清淡不辣|不会辣|适合不能吃辣|和.*忌口最匹配/;
const cookingSeconds=text=>/(?:涮|煮|烹|即起)/.test(text)&&/\d+\s*(?:[–—-]\s*\d+)?\s*秒/.test(text);
const generalAdvice=/通用(?:常识|建议|点菜|川味|火锅)|通行(?:习惯|点菜|逻辑)|非(?:本|该)店(?:的)?(?:菜单|官方)|不代表.*(?:实际菜单|菜量|价格)|一般(?:搭配|点菜)/;

export function requiredEvidenceTopics(context = {}) {
  if (list(context.required_topics).length) return unique(context.required_topics.flatMap(value=>topicRules[value]||value==='overview'?[value]:classifyTopics(string(value))));
  const text = [context.question,...list(context.topics)].join(' '), topics = classifyTopics(text);
  if (context.answer_kind==='dishes') topics.push('dishes');
  if (context.answer_kind==='guide' && /攻略|指南|怎么玩/.test(text)) topics.push('features','activities','itinerary');
  if (context.intent==='discover') topics.push('recommendations');
  return unique(topics.length?topics:['overview']).filter(topic=>!(topic==='recommendations' && context.answer_kind==='dishes' && context.intent!=='discover'));
}

function entityOf(value = {}, city = '') {
  const ids = {...value.provider_ids};
  if (value.provider_id) ids[value.provider || 'amap']=value.provider_id;
  return {name:string(value.name),city:string(value.city)||city,address:string(value.address),aliases:list(value.aliases),provider_ids:ids};
}
const branchOf = name => normalized(name).match(/[（(]([^）)]+)[）)]/)?.[1] || '';
const branchKey = branch => branch.replace(/景区|全国|分店|总店|店/g,'');
function entityIdentity(text, target, inherited) {
  if (!target.name) return {status:'context_only',entity:target};
  const value=normalized(text), name=normalized(target.name), branch=branchOf(name);
  let stem=name.split('(')[0];
  const short=stem.replace(/火锅|餐厅|餐馆|川菜|茶社|茶馆/g,'');
  if(short.length>=2)stem=short;
  // A matching brand is insufficient when the returned text explicitly names another branch.
  if(branch && value.includes(stem)) {
    const at=value.indexOf(stem), other=value.slice(at+stem.length).match(/^[^。！？;\n(]{0,12}\(([^)]+)\)/)?.[1];
    if(other && branchKey(other)!==branchKey(branch)) return {status:'mismatch',entity:{...target,name:withoutMarkup(text),provider_ids:{}}};
  }
  if ([name,...target.aliases.map(normalized)].filter(Boolean).some(alias=>value.includes(alias))) return {status:'text_matched',entity:target};
  if(nameKey(target.name).length>=3 && nameKey(text).includes(nameKey(target.name)))return {status:'text_matched',entity:target};
  if (branch && value.includes(stem) && value.includes(branchKey(branch))) return {status:'text_matched',entity:target};
  return inherited || {status:'context_only',entity:target};
}

function passages(raw) {
  const result=[];
  // Offsets always refer to the untouched original text, including Markdown.
  for (const match of raw.matchAll(/[^\n。！？]+[。！？]?/g)) {
    const quote=match[0], text=withoutMarkup(quote);
    if(text&&/[\p{L}\p{N}]/u.test(text))result.push({text,quote,start:match.index,end:match.index+quote.length});
  }
  return result;
}
function scopeStatus(place, context) {
  const relation=place.scope_status || place.relation?.kind;
  if(relation==='outside' || ['inside','contained'].includes(context.scope) && ['nearby','outside'].includes(relation))return 'outside';
  if(place.city && context.city && cityName(place.city)!==cityName(context.city))return 'outside';
  if(['inside','contained'].includes(context.scope))return ['inside','contained','area'].includes(relation)?'supported':'unknown';
  if(relation==='supported' || ['inside','contained','area','city','along_route'].includes(relation))return 'supported';
  return context.scope==='city' && (!place.city || cityName(place.city)===cityName(context.city))?'supported':'unknown';
}
function temporal(source, visitDate) {
  const effective=source.effective_date || source.valid_from || null, until=source.valid_until || null;
  return {queried_at:source.queried_at || source.checked_at || null,published_at:source.published_at || null,effective_date:effective,valid_until:until,
    applicability:visitDate && ((until && visitDate>until) || (effective && visitDate<effective))?'outside_validity':'not_established'};
}
function policyValue(text) {
  if(uncertainty.test(text)||/建议|最好|更稳妥/.test(text))return null;
  if(/无需预约|无须预约|不需要预约|不用预约|免预约/.test(text))return 'not_required';
  if(/必须预约|必须提前预约|须提前预约|需要提前预约|需预约/.test(text))return 'required';
  return null;
}
function namedHeading(quote) {
  const label=quote.match(/^\s*(?:\*\*)?\[([^\]]+)\]\(https?:\/\//)?.[1] || quote.match(/^\s*(?:#{1,6}\s*)?\*\*([^*]+)\*\*\s*(?:$|[：:]|\r?\n)/ )?.[1];
  const name=withoutMarkup(string(label)).replace(/^\d+[.、]\s*/, '').trim();
  return name && /店|餐厅|餐馆|火锅|砂锅|川菜|私房菜|茶社|茶馆|书店|景区|宫|故居|公园|博物馆|美术馆|科技馆|文化馆|研究基地|主题乐园|coffee|cafe/i.test(name) && !/推荐|建议|小贴士|怎么|规则|预约|名单|餐厅选择|餐厅特色|座位类型|设施服务|参考|思路|通用|清单|门店招牌|品牌代表|品牌菜品|本店特色/.test(name)?name:null;
}
function locationSubject(text) {
  const subject=text.match(/^(.{2,70}?)(?:位于|坐落于|坐落在|地处|位处)/)?.[1]?.trim();
  return subject && /店|餐厅|餐馆|火锅|川菜|茶社|茶馆|coffee|cafe/i.test(subject) && !/^(?:这家店|这家餐厅|餐厅|该店|本店|位置|地址)$/.test(subject)?subject:null;
}
function explicitInsideLocation(text,target) {
  if(!target.name || !/(?:位于|坐落于|坐落在|地处|位处|地址[：:]|位置[：:])/.test(text))return false;
  const value=normalized(text);
  if(/不在|不属于|并非|未确认|无法确认|附近|周边|紧邻|外围|景区外|园区外/.test(value))return false;
  const area=normalized(target.name).replace(/(?:风景名胜区|风景区|景区|园区)$/,'');
  // A branch name or an introduction headed "inside" is never location proof.
  const location=value.split(/位于|坐落于|坐落在|地处|位处|地址[:：]|位置[:：]/).slice(1).join(' ');
  return /^(?:该|本)?(?:景区|园区|园|区域)(?:内|里面)/.test(location) || Boolean(area&&[area+'内',area+'里面',area+'景区内',area+'园区内'].some(label=>location.startsWith(label)));
}

// Both the fast ticket answer and a mixed itinerary question need the same
// qualifiers. Only the two validated extraction paths produce context prices.
function boundArticleFragments(blocks,visitDate) {
  return blocks.flatMap((block,index)=>{
    if(block.date_check?.status==='outside')return [];
    const isContextPrice=['context_model','recurring_tariff'].includes(block.extraction)&&Boolean(block.context_quote);
    const quote=isContextPrice?block.context_quote:(block.source_quote||block.text);
    let facts=list(block.ticket_facts);
    if(isContextPrice){
      const priceKind=block.context_price_kind==='reported_reference'?'reported_reference':block.context_from_price?'from_price':'source_reference';
      facts=facts.map(fact=>({...fact,price_kind:priceKind,availability:'not_checked',product:block.context_product||block.product_name,
        ...(block.context_unit?{unit:block.context_unit}:{}),conditions:block.conditions||null,
        source_quote:quote,...(block.context_attribution?{attribution:block.context_attribution}:{})}));
    }
    if(block.marketplace_section)facts=facts.map(fact=>({...fact,product:block.product_name||null,section:block.marketplace_section,source_quote:quote}));
    const dated=block.selected_date&&block.selected_date===visitDate;
    const saleStatus=dated&&['available','sold_out','not_on_sale'].includes(block.sale_status)?block.sale_status:null;
    if(dated)facts=facts.map(f=>({...f,selected_date:visitDate,availability:saleStatus||'not_checked'}));
    return [{saleStatus,text:block.text,quote,block:index,topics:block.topics,format:block.format,date_check:block.date_check,ticket_facts:facts,extraction:block.extraction}];
  });
}

/** Build fragments with provenance. Topic and entity rules select material; they never certify its truth. */
export function supplierRecordId(result) {
  const identity=result.request_id||JSON.stringify([result.tool,result.queried_at,string(result.content?.text),result.items]);
  return 'record-'+(result.provider||'supplier')+'-'+hash(identity);
}

export function buildResearchEvidence(context = {}) {
  const target=entityOf(context.place || context.entity || {},context.city || ''), required=requiredEvidenceTopics(context);
  const claims=[],records=[],excluded=[],diagnostics=[],textCandidates=[],sourceMap=new Map(), rawSources=new Map(list(context.sources).map(s=>[s.id,s]));
  const addSource=source=>{if(source?.id)sourceMap.set(source.id,{...source});};
  const addClaim=data=>{
    const claim={claim_id:'claim-'+hash(JSON.stringify([data.raw_record_id,data.raw_ref,data.field,data.value])),topic:data.topics?.[0] || 'overview',...data,
      verification:{status:data.verification_status || 'not_independently_verified',verified:false,source_read:Boolean(data.support?.quote),direct_policy_verified:false},conflict_ids:[]};
    delete claim.verification_status;
    if(claim.entity_status==='mismatch'||claim.scope_status==='outside'||claim.dates.applicability==='outside_validity') {
      if(claim.scope_status==='outside')for(const old of claims)if(old.raw_record_id===claim.raw_record_id&&normalized(old.entity.name)===normalized(claim.entity.name))old.scope_status='outside';
      excluded.push({claim_id:claim.claim_id,entity_name:claim.entity.name,reason:claim.entity_status==='mismatch'?'wrong_branch':claim.scope_status==='outside'?'outside_scope':'outside_validity',raw_record_id:claim.raw_record_id});return;
    }
    claims.push(claim);
  };
  const allPlaces=[...(context.place?[context.place]:[]),...list(context.candidates)];
  for(const [index,place] of allPlaces.entries()) {
    const entity=entityOf(place,context.city),sourceId=place.source_id || (index===0&&context.place?'amap-place':'poi-'+place.provider_id),recordId='record-amap-'+hash(place.provider_id||JSON.stringify(entity));
    const source={...(rawSources.get(sourceId)||{}),id:sourceId,provider:'amap',label:place.name+' · 高德地图',kind:'platform_fields',url:place.url || rawSources.get(sourceId)?.url || (place.provider_id?'https://uri.amap.com/poidetail?poiid='+encodeURIComponent(place.provider_id):null)};
    addSource(source);
    const scope=scopeStatus(place,context);
    for(const field of ['name','category','address','rating','average_spend','tags','opening_hours','phone','telephone','tel']) {
      let value=place[field];if(value==null||value==='')continue;
      if(field==='opening_hours' && insideSight(context,place)){
        excluded.push({entity_name:place.name,field,reason:'poi_hours_do_not_establish_gate_access',raw_record_id:recordId});
        continue;
      }
      if(field==='opening_hours' && context.deliverable==='itinerary_draft'){
        value=datedMapHours(context,place);
        if(!value){excluded.push({entity_name:place.name,field,reason:'hours_not_applicable_to_visit_date',raw_record_id:recordId});continue;}
      }
      const topics=field==='tags'?['dishes']:field==='average_spend'?['price']:field==='opening_hours'?['opening']:['phone','telephone','tel'].includes(field)?['contact']:['overview',...(field==='name'?['recommendations']:[])];
      addClaim({field,value,topics,entity,entity_status:'mapped',scope_status:scope,source_ids:[sourceId],raw_record_id:recordId,raw_ref:{collection:index===0&&context.place?'place':'candidates',index:index-(context.place?1:0),field},support:{quote:typeof value==='string'?value:JSON.stringify(value)},channel:'amap',publisher:'高德地图',source_kind:field==='tags'?'platform_tags':'platform_field',dates:temporal({checked_at:place.source?.fetched_at},context.visit_date),verification_status:'structured_field'});
    }
    const curated=place.content;
    if(curated?.status==='curated_verified') {
      for(const [i,fact] of [curated.summary,...list(curated.facts)].filter(Boolean).entries()) {
        if(!fact.text)continue;
        const ids=list(fact.source_ids).filter(id=>list(curated.sources).some(s=>s.id===id));
        for(const id of ids)addSource({...curated.sources.find(s=>s.id===id),kind:'curated_source'});
        addClaim({field:fact.topic||'summary',value:fact.text,topics:classifyTopics([fact.topic,fact.text].join(' ')),entity,entity_status:'mapped',scope_status:scope,source_ids:ids,raw_record_id:recordId,raw_ref:{collection:'place.content',index:i},support:{quote:fact.text},channel:'curated',publisher:ids.map(id=>sourceMap.get(id)?.provider).filter(Boolean).join('、')||null,source_kind:'curated_summary',dates:temporal({checked_at:curated.verified_at},context.visit_date),verification_status:'historically_curated'});
      }
    }
  }
  for(const [index,result] of list(context.supplier_results).entries()) {
    const raw=string(result.content?.text),recordId=supplierRecordId(result);
    records.push({record_id:recordId,source_id:recordId,provider:result.provider,request_id:result.request_id||null,queried_at:result.queried_at||null,raw_ref:{collection:'supplier_results',index},related_links:list(result.sources).map(s=>({...s,source_read:false}))});
    if(!result.ok){diagnostics.push({record_id:recordId,provider:result.provider,status:result.status,error_code:result.error?.code||null});continue;}
    const source={id:recordId,record_id:recordId,kind:'supplier_record',provider:result.provider,label:labelFor(result.provider)+'生成资料',url:null,checked_at:result.queried_at||null,verified:false};
    // A provider's venue-level dining guidance is useful even if every named
    // outlet cannot be bound to a map ID. Keep its original attribution and
    // offsets. Never promote this material to a confirmed store or map action.
    if(context.scope==='inside'&&context.intent==='discover'&&context.kinds?.some(k=>['food','restaurant','cafe','tea'].includes(k))&&target.name&&raw.includes(target.name)){
      for(const fragment of passages(raw)){
        if(!/区|园内|用餐|错峰/.test(fragment.text)||!/餐|烧烤|小吃|错峰/.test(fragment.text)||/园外|园区外|门外|附近|周边|出园|园区入口|园门口|正门外/.test(fragment.text)||processOnly.test(fragment.text)||unavailability.test(fragment.text))continue;
        addSource(source);
        addClaim({field:'area_advice',value:fragment.text,topics:['recommendations'],entity:target,entity_status:'text_matched',scope_status:'unknown',source_ids:[recordId],raw_record_id:recordId,raw_ref:{collection:'supplier_results',index,start:fragment.start,end:fragment.end},support:{quote:fragment.quote},channel:result.provider,source_kind:'supplier_ai',dates:temporal(result,context.visit_date),limitations:['area_advice_only']});
      }
    }
    let inheritedIdentity=null,headingTopics=[],inheritedScope='unknown',rejectedType=false,isGeneral=false;
    for(const fragment of passages(raw)) {
      const discovery=context.intent==='discover'||context.scope==='city';
      const named=namedHeading(fragment.quote)||(discovery?locationSubject(fragment.text):null);
      let identity=named&&discovery?{status:'text_matched',entity:entityOf({name:named},context.city)}:discovery&&inheritedIdentity?inheritedIdentity:entityIdentity(fragment.text,target,inheritedIdentity);
      if(named&&!discovery&&target.name&&entityIdentity(named,target,null).status!=='text_matched')identity={status:'mismatch',entity:entityOf({name:named},context.city)};
      if(generalAdvice.test(fragment.text))isGeneral=true;
      if(named)isGeneral=false;
      if(isGeneral)identity={status:'context_only',entity:entityOf({name:'一般用餐建议'},context.city)};
      if(named&&discovery){inheritedScope=scopeStatus(identity.entity,context);rejectedType=list(context.kinds).includes('restaurant')&&/书店|coffee|cafe|咖啡/i.test(named);}
      if(identity.status==='mismatch')inheritedIdentity=identity;
      if(rejectedType){excluded.push({raw_record_id:recordId,entity_name:identity.entity.name,reason:'wrong_type'});continue;}
      if(context.kinds?.includes('hotel')&&/(?:¥|￥|人民币|报价|房价)\s*['“"]?\s*[¥￥]?\s*\d+[xX＊*]{1,}/.test(fragment.text))continue;
      const explicitTopics=classifyTopics(fragment.text);
      if(/^\s*#{1,6}\s|^\s*\*\*/.test(fragment.quote)&&explicitTopics.length)headingTopics=explicitTopics;
      if(/^\s*#{1,6}\s/.test(fragment.quote)&&!named)continue;
      const topics=unique([...explicitTopics,...headingTopics]);
      if(discovery && (named||inheritedIdentity?.entity.name!==target.name))topics.push('recommendations');
      if(!topics.length)topics.push('overview');
      if(unavailability.test(fragment.text)||processOnly.test(fragment.text)||/随时(?:告诉|问)|欢迎(?:咨询|联系)|我是(?:小团|飞猪)/.test(fragment.text)) {
        diagnostics.push({record_id:recordId,provider:result.provider,status:'omitted_process_or_absence',topics,raw_ref:{start:fragment.start,end:fragment.end}});continue;
      }
      if(cookingSeconds(fragment.text)){excluded.push({raw_record_id:recordId,reason:'unsupported_cooking_instruction',raw_ref:{start:fragment.start,end:fragment.end}});continue;}
      if(identity.status==='text_matched')inheritedIdentity=identity;
      if(['inside','contained'].includes(context.scope) && (/景区外|园区外|街区外|不在景区内/.test(fragment.text)||target.name&&normalized(fragment.text).includes(normalized(target.name).replace(/景区$/,''))&&/附近|周边|紧邻/.test(fragment.text)))inheritedScope='outside';
      if(!topics.some(topic=>required.includes(topic)||topic==='overview'||required.includes('overview')&&['features','activities'].includes(topic)) && required.length)continue;
      addSource(source);
      addClaim({field:named&&discovery?'name':'statement',value:fragment.text,topics,entity:identity.entity,entity_status:identity.status,scope_status:discovery?inheritedScope:scopeStatus(identity.entity,context),source_ids:[recordId],raw_record_id:recordId,raw_ref:{collection:'supplier_results',index,field:'content.text',start:fragment.start,end:fragment.end},support:{quote:fragment.quote},channel:result.provider,publisher:null,source_kind:'supplier_ai',dates:temporal(result,context.visit_date),limitations:[...(isGeneral?['general_advice_not_menu']:[]),...(dietaryGuarantee.test(fragment.text)?['dietary_not_verified']:[])]});
      if(named&&discovery)textCandidates.push({name:named,city:context.city,address:'',kind:null,scope_status:inheritedScope,entity_status:'text_matched',source_ids:[recordId],claim_ids:[claims.at(-1)?.claim_id].filter(Boolean)});
    }
    for(const [itemIndex,item] of list(result.items).entries()) {
      if(result.tool==='hotel'&&item.result_kind==='hotel'&&item.name&&result.stay?.check_in_date&&result.stay.check_in_date===context.stay?.check_in_date&&result.stay.check_out_date===context.stay?.check_out_date){
        if(item.city&&cityName(item.city)!==cityName(context.city))continue;
        const amount=typeof item.price==='string'&&/^[¥￥]\s*\d+(?:\.\d{1,2})?$/.test(item.price.trim())?item.price.trim():null;
        if(context.budget!=null&&(!amount||Number(amount.slice(1))>context.budget))continue;
        addSource(source);
        const itemSource=item.url&&list(result.sources).find(s=>s.url===item.url);if(itemSource)addSource(itemSource);
        const value=[item.name,result.stay.check_in_date+' 入住、'+result.stay.check_out_date+' 退房',amount?'平台展示报价 '+amount:'',item.address].filter(Boolean).join('，');
        addClaim({field:'hotel_offer',value,offer_price:amount,offer_address:item.address||'',topics:['recommendations','price'],entity:entityOf(item,context.city),entity_status:'text_matched',scope_status:'unknown',source_ids:[itemSource?.id||recordId],raw_record_id:recordId,raw_ref:{collection:'supplier_results',index,item_index:itemIndex},support:{quote:value},channel:result.provider,source_kind:'supplier_structured',dates:temporal(result,context.visit_date),limitations:['room_terms_not_verified']});continue;
      }
      if(!item.name || !['place','restaurant'].includes(item.result_kind))continue;
      const entity=entityOf({...item,provider:result.provider},context.city),identity=entityIdentity(item.name,target),scope=scopeStatus(item,context);
      if(identity.status==='mismatch'||scope==='outside'){excluded.push({record_id:recordId,reason:identity.status==='mismatch'?'wrong_branch':'outside_scope',item_index:itemIndex});continue;}
      addSource(source);
      addClaim({field:'name',value:item.name,topics:['recommendations','overview'],entity,entity_status:target.name?identity.status:'text_matched',scope_status:scope,source_ids:[recordId],raw_record_id:recordId,raw_ref:{collection:'supplier_results',index,field:'items',item_index:itemIndex},support:{quote:item.name},channel:result.provider,publisher:null,source_kind:'supplier_structured',dates:temporal(result,context.visit_date)});
      textCandidates.push({name:item.name,city:entity.city,address:entity.address,kind:item.result_kind,scope_status:scope,entity_status:target.name?identity.status:'text_matched',source_ids:[recordId],claim_ids:[claims.at(-1)?.claim_id].filter(Boolean)});
    }
  }
  // Strict area discovery requires a per-entity location basis. The supplier's
  // list heading and an area name inside a branch label cannot supply it.
  const strictInside=['inside','contained'].includes(context.scope)&&(context.intent==='discover'||required.includes('recommendations'));
  const mappedInside=list(context.candidates).filter(p=>p.provider_id&&['inside','contained','area'].includes(p.relation?.kind)&&scopeStatus(p,context)==='supported');
  const locationProof=new Map();
  for(const [index,article] of list(context.articles).entries()) {
    if(!article.passage || !article.id)continue; // Search titles/snippets and unread links are not passages.
    const identity=entityIdentity(article.passage,target),source={...article,kind:'web_passage'};
    delete source.passage;delete source.evidence_blocks;addSource(source);
    const requestedChild=article.entity_bound===true&&article.parent_entity_name===target.name&&article.entity_name&&
      (context.question||'').includes(article.entity_name);
    const checkedVenue=article.publisher_verified===true&&article.source_kind==='official_document'&&article.entity_bound===true&&article.research_subject===article.entity_name;
    let current=requestedChild||checkedVenue?{status:'text_matched',entity:entityOf({name:article.entity_name},context.city)}:identity;
    const bound=article.entity_bound===true&&(article.entity_name===target.name||requestedChild||checkedVenue);
    const fragments=bound&&list(article.evidence_blocks).length?boundArticleFragments(article.evidence_blocks,context.visit_date):passages(article.passage);
    for(const fragment of fragments) {
      const named=strictInside?(namedHeading(fragment.quote)||locationSubject(fragment.text)):null;
      if(named)current={status:'text_matched',entity:entityOf({name:named},context.city)};
      const topics=unique([...classifyTopics(fragment.text),...list(fragment.topics)]);if(strictInside&&current.entity.name!==target.name)topics.push('recommendations');
      addClaim({field:'statement',value:fragment.text,topics,entity:current.entity,entity_status:current.status,scope_status:bound?'supported':scopeStatus(current.entity,context),source_ids:[article.id],raw_record_id:'record-'+article.id,raw_ref:{collection:'articles',index,field:bound?'evidence_blocks':'passage',block:fragment.block,start:fragment.start,end:fragment.end},support:{quote:fragment.quote},channel:'web',publisher:article.publisher||article.provider||null,source_kind:article.publisher_verified===true&&['official_document','merchant_document'].includes(article.source_kind)?article.source_kind:'web_passage',dates:{...temporal(article,context.visit_date),...(fragment.date_check?{applicability:fragment.date_check.status,ranges:fragment.date_check.ranges}: {})},verification_status:'passage_read',complete_block:bound,ticket_facts:fragment.ticket_facts||[],limitations:bound?[...(fragment.saleStatus?[]:['published_not_live_inventory']),...(fragment.extraction==='vision_transcription'?['image_transcription_not_independently_verified']:[])]:[]});
      if(named)textCandidates.push({name:named,city:context.city,address:'',kind:null,scope_status:'unknown',entity_status:'text_matched',source_ids:[article.id],claim_ids:[claims.at(-1)?.claim_id].filter(Boolean)});
    }
  }
  if(strictInside)for(const claim of claims) {
    if(claim.entity_status==='text_matched'&&nameKey(claim.entity.name)!==nameKey(target.name)&&explicitInsideLocation(string(claim.value),target))locationProof.set(claim.raw_record_id+'|'+nameKey(claim.entity.name),claim.claim_id);
  }
  // Only detect explicit opposite policy assertions. Other semantic disputes remain unverified.
  for(const claim of claims) {
    const value=policyValue(string(claim.value));if(!value)continue;
    for(const other of claims)if(other!==claim&&normalized(other.entity.name)===normalized(claim.entity.name)&&policyValue(string(other.value))&&policyValue(string(other.value))!==value)claim.conflict_ids.push(other.claim_id);
  }
  const materials=[];const duplicates=new Map();
  for(const claim of claims) {
    if(claim.scope_status==='outside')continue;
    if(strictInside) {
      const areaTopics=nameKey(claim.entity.name)===nameKey(target.name)?claim.topics.filter(topic=>required.includes(topic)&&!['recommendations','dishes'].includes(topic)):[];
      const mapped=mappedInside.find(p=>nameKey(p.name)===nameKey(claim.entity.name));
      const proof=locationProof.get(claim.raw_record_id+'|'+nameKey(claim.entity.name));
      if(claim.field==='area_advice'){claim.scope_basis={kind:'area_advice_only'};}
      else if(areaTopics.length){claim.topics=areaTopics;claim.scope_basis={kind:'area_information'};}
      else if(mapped){claim.scope_status='supported';claim.scope_basis={kind:'mapped_inside',provider_id:mapped.provider_id};}
      else if(proof){claim.scope_status='supported';claim.scope_basis={kind:'entity_location_text',claim_id:proof};}
      else {excluded.push({claim_id:claim.claim_id,entity_name:claim.entity.name,raw_record_id:claim.raw_record_id,reason:'inside_scope_unconfirmed'});continue;}
    }
    if(context.intent==='discover'||context.scope==='city') {
      const sameName=value=>nameKey(typeof value==='string'?value:value?.name)===nameKey(claim.entity.name);
      const known=allPlaces.find(p=>sameName(p));
      const ignored=list(context.excluded_places).some(sameName)||list(context.exclude_ids).some(id=>Object.values(claim.entity.provider_ids).includes(id))||list(context.exclude_terms).some(term=>term&&normalized(claim.entity.name+' '+(known?.category||'')).includes(normalized(term)));
      const overBudget=!context.kinds?.includes('hotel')&&typeof context.budget==='number'&&known?.average_spend!=null&&known.average_spend>context.budget;
      if(ignored||overBudget){excluded.push({claim_id:claim.claim_id,entity_name:claim.entity.name,raw_record_id:claim.raw_record_id,reason:ignored?'excluded_by_user':'over_budget'});continue;}
      if(typeof context.budget==='number'&&known?.average_spend==null)claim.limitations=unique([...(claim.limitations||[]),'budget_unconfirmed']);
    }
    const contextualFacts=list(claim.ticket_facts).filter(f=>f.source_quote);
    const key=JSON.stringify([claim.entity.name,claim.field,claim.value,claim.source_kind,...contextualFacts]);
    if(duplicates.has(key)){const first=duplicates.get(key);first.claim_ids.push(claim.claim_id);first.source_ids=unique([...first.source_ids,...claim.source_ids]);continue;}
    const material={...claim,claim_ids:[claim.claim_id]};duplicates.set(key,material);materials.push(material);
  }
  const gaps=required.flatMap(topic=>{
    const relevant=materials.filter(m=>topic==='overview'?['overview','features','activities'].some(t=>m.topics.includes(t))&&!['platform_field','platform_tags','supplier_structured'].includes(m.source_kind)&&normalized(string(m.value))!==normalized(m.entity.name):m.topics.includes(topic)),ids=relevant.flatMap(m=>m.claim_ids);
    if(relevant.some(m=>m.conflict_ids.length))return [{topic,kind:'conflict',reason:'conflicting_statements',claim_ids:ids}];
    // Evidence of a supplier statement is not independent evidence of a current policy/menu.
    const direct=relevant.some(m=>['official_document','merchant_document'].includes(m.source_kind)&&['mapped','text_matched'].includes(m.entity_status)&&m.support.quote&&!unavailability.test(m.support.quote));
    // This only indicates that a known publisher's actual passage is available to interpret.
    // It does not mark a policy/current menu verified or manufacture missing dates/conditions.
    if(criticalTopics.has(topic) && !direct && (topic!=='dishes'||relevant.length))return [{topic,kind:'basis',reason:'direct_current_evidence_not_verified',claim_ids:ids}];
    if(!relevant.length)return [{topic,kind:'content',reason:'no_applicable_material',claim_ids:[]}];
    return [];
  });
  const usedSources=new Set(materials.flatMap(m=>m.source_ids)),sources=[...sourceMap.values()].filter(s=>usedSources.has(s.id));
  const citation_sources=sources.map((source,index)=>({number:index+1,id:source.id,citation:'['+source.id+']',label:source.label,kind:source.kind,record_id:source.record_id||null,claim_ids:claims.filter(c=>c.source_ids.includes(source.id)).map(c=>c.claim_id)}));
  const text_candidates=textCandidates.filter(candidate=>!excluded.some(e=>['outside_scope','excluded_by_user','over_budget','wrong_type'].includes(e.reason)&&nameKey(e.entity_name)===nameKey(candidate.name))&&(!strictInside||materials.some(m=>nameKey(m.entity.name)===nameKey(candidate.name)&&m.scope_status==='supported'))).map(candidate=>strictInside?{...candidate,scope_status:'supported'}:candidate);
  return {version:evidenceVersion,required_topics:required,claims,materials,records,sources,citation_sources,gaps,usable_providers:unique(materials.filter(m=>m.source_kind.startsWith('supplier_')).map(m=>m.channel)),text_candidates,excluded,diagnostics};
}

/** An allowlist prevents raw prose, failure logs, and unrelated previous answers becoming writer evidence. */
export function prepareWriterContext(context = {}, evidence = buildResearchEvidence(context)) {
  const result={};
  for(const key of ['question','city','visit_date','party_size','stay','intent','answer_kind','deliverable','requested_count','trip_context','scope','topics','budget','kinds','keyword','exclude_terms','exclude_ids','excluded_places','preferences'])if(context[key]!==undefined)result[key]=structuredClone(context[key]);
  // The coordinator already resolves intent. Only user turns relevant to a
  // short referential follow-up are needed; old assistant prose is not evidence.
  const followup=/^(?:那|这个|这家|这里|它|便宜|不要|换|是的|对)/.test(context.question||'');
  result.history=list(context.history).filter(item=>item.role==='user'&&/预算|\d+\s*(?:人|元)|[两二三四五六七八九十]人|忌口|过敏|不吃|不要|少辣|微辣|不辣|素食|必须|保留/.test(item.content));
  if(followup)result.history=[...new Map([...result.history,...list(context.history).filter(item=>item.role==='user').slice(-2)].map(item=>[item.content,item])).values()];
  if(context.intent==='discover')result.history=list(context.history).slice(-6).map(({role,content})=>({role,content}));
  const relevant=new Set(evidence.required_topics);
  result.as_of_date=context.as_of_date||new Date(Date.now()+8*60*60*1000).toISOString().slice(0,10);
  result.response_focus={question:context.question,topics:[...relevant],detail:'Match the user question. Keep useful distinctions; omit unrelated fields, repeated caveats and generic tips.'};
  if(context.kinds?.includes('visit')&&(context.intent==='discover'||relevant.has('activities'))){if(!['inside','contained'].includes(context.scope))relevant.add('opening');relevant.add('activities');}
  if(relevant.has('ticket'))relevant.add('price');
  if(relevant.has('overview')){relevant.add('features');relevant.add('activities');}
  if(relevant.has('itinerary')){relevant.add('opening');relevant.add('features');relevant.add('activities');relevant.add('duration');}
  const pruning={total:evidence.materials.length,selected:0,irrelevant:0,expired:0};
  const groups=new Map();
  const projectPlace=p=>({provider_id:p.provider_id,name:p.name,city:p.city,kind:p.kind,
    ...(['contact','itinerary','recommendations'].some(topic=>relevant.has(topic))?{address:p.address}:{}),
    ...(['price','recommendations','dishes'].some(topic=>relevant.has(topic))?{rating:p.rating,average_spend:p.average_spend}:{}),
    ...(relevant.has('dishes')?{tags:p.tags}:{}),
    ...(relevant.has('opening')&&!insideSight(context,p)?{opening_hours:datedMapHours(context,p)}:{}),
    ...(['contact','ticket','reservation','booking','guide_service','opening','recommendations'].some(topic=>relevant.has(topic))?{phone:p.phone,telephone:p.telephone||p.tel}:{}),
    relation:p.relation,source_id:p.source_id||'poi-'+p.provider_id,citation:'['+(p.source_id||'poi-'+p.provider_id)+']',evidence_label:'高德地点字段；标签不是当前菜单，人均不是实付保证'});
  result.target=entityOf(context.place||context.entity||{},context.city||'');
  result.candidates=list(context.candidates).filter(p=>(['inside','contained'].includes(context.scope)?scopeStatus(p,context)==='supported':scopeStatus(p,context)!=='outside')&&!evidence.excluded.some(e=>['excluded_by_user','over_budget'].includes(e.reason)&&nameKey(e.entity_name)===nameKey(p.name))).map(projectPlace);
  if(context.place)result.place={...projectPlace(context.place),source_id:'amap-place',citation:'[amap-place]'};
  // Each source/entity group is self-contained for reading. The complete claim
  // ledger, offsets and originals are retained separately for audit.
  for(const material of evidence.materials) {
    if(['platform_field','platform_tags'].includes(material.source_kind))continue;
    // Unverified advance-booking numbers and early-entry surcharges are not
    // useful actionable policy. Keep the official rule or its explicit gap.
    if(/预约/.test(context.question||'')&&!/票价|优惠票|多少钱/.test(context.question||'')&&material.source_kind==='web_passage'&&/提前\s*\d+\s*[天日]|补(?:交|收).{0,10}\d+\s*元/.test(material.value)){pruning.irrelevant++;continue;}
    if(!material.conflict_ids?.length&&!material.topics?.some(topic=>relevant.has(topic))){pruning.irrelevant++;continue;}
    let value=material.complete_block?string(material.value):focusStatement(string(material.value),evidence.required_topics);
    if(!value){pruning.irrelevant++;continue;}
    const ageSpecific=/儿童|老人|老年|学生|毕业生|团体|成人团|中小学生团/;
    if(!material.complete_block&&relevant.has('ticket')&&/成人票|成人门票/.test(context.question||'')&&!/优惠|票种/.test(context.question||'')&&!ageSpecific.test(JSON.stringify([context.question,context.preferences,list(context.history).filter(item=>item.role==='user')]))&&ageSpecific.test(value)&&!/(?:成人|全价|标准)(?:全日)?票/.test(value)){pruning.irrelevant++;continue;}
    if(expiredEvent(value,context.visit_date)&&!/历史|以前|去年|过去|往年/.test(context.question||'')){pruning.expired++;continue;}
    if(cookingSeconds(value))continue;
    if(material.source_kind==='supplier_ai'&&dietaryGuarantee.test(value))value=value.split(/[，；;]/).filter(part=>!dietaryGuarantee.test(part)).join('，').trim();
    const wrongFoodCategory=material.source_kind==='supplier_ai'&&/素菜[^。；]*(?:鸭血|黄喉|千层肚|毛肚|牛肉|虾滑)/.test(value);
    if(wrongFoodCategory)value=value.replace(/素菜与配菜推荐|素菜和配菜|素菜(?:类)?[：:]/g,'菜品');
    if(!value||processOnly.test(value)||unavailability.test(value)||/^(?:本次|本回复)仅提供|资料.*(?:未包含|尚未覆盖|未覆盖)/.test(value))continue;
    pruning.selected++;
    const general=list(material.limitations).includes('general_advice_not_menu');
    const boundaries=[];
    if(material.source_kind==='supplier_ai')boundaries.push('供应商生成线索，不能作为商家规则、当前菜单或独立核验');
    if(general)boundaries.push('一般搭配建议，未确认目标门店提供；只能在实际菜单允许时采用');
    if(material.entity_status==='context_only'&&!general)boundaries.push('仅上下文相关，不足以证明对应具体分店');
    if(material.field==='hotel_offer')boundaries.push('指定入离店日期的平台报价。房型、计价单位、取消条件和余房须看商品，不把搜索结果当成交或可订保证');
    if(material.source_kind==='supplier_ai'&&context.intent==='discover'&&context.kinds?.includes('visit'))boundaries.push('可作场所与玩法线索；不可单凭此记录把某分馆的展览或服务确认为其他馆区或本次日期的安排');
    if(material.field==='area_advice')boundaries.push('可作为选区、口味和错峰的建议；具名门店只能归属平台建议，不能据此确认营业或定位，不能宣称没有其他餐厅');
    if(material.scope_status==='unknown')boundaries.push('地理范围未独立确认');
    if(list(material.limitations).includes('dietary_not_verified'))boundaries.push('未证实整店无内脏或完全不辣，按具体菜品确认');
    if(list(material.limitations).includes('budget_unconfirmed'))boundaries.push('价格未独立确认，不能计作已满足硬预算');
    if(wrongFoodCategory)boundaries.push('上游食材分类存在冲突；保留菜名线索，不复述其荤素分类');
    if(['web_passage','curated_summary'].includes(material.source_kind))boundaries.push('仅支持所给片段及其日期，不能推出当前供应或全品牌招牌');
    if(material.ticket_facts?.some(f=>f.selected_date&&f.availability&&f.availability!=='not_checked'))boundaries.push('选日商品已读，售价和可订状态只适用于所列渠道、票种、日期和查询时间');
    else if(material.complete_block)boundaries.push('公布资料，不证明指定日期在售价或余位；票种、人群、日期、时段及例外必须成组保留；第三方转述不能升级为官方确认');
    if(list(material.limitations).includes('image_transcription_not_independently_verified'))boundaries.push('由官网图片转录，非人工复核；不能补充看不清的小字');
    const descriptor={entity:material.entity.name,city:material.entity.city,source_kind:material.source_kind,source_ids:material.source_ids,dates:material.dates,boundaries};
    const key=JSON.stringify(descriptor);
    if(!groups.has(key))groups.set(key,{...descriptor,evidence_label:general?'一般用餐建议':material.source_kind==='supplier_ai'?'供应商AI陈述':material.source_kind==='official_document'?'已读取的官方正文':material.source_kind==='merchant_document'?'已读取的商家正文':material.source_kind==='curated_summary'?'历史人工整理资料':'已读取的第三方网页片段',citations:material.source_ids.map(id=>'['+id+']'),statements:[]});
    groups.get(key).statements.push({claim_id:material.claim_id,text:value,...(material.complete_block?{date_applicability:material.dates.applicability,ticket_facts:material.ticket_facts}:{}),...(material.conflict_ids.length?{conflicts:material.conflict_ids}:{})});
  }
  result.evidence_groups=[...groups.values()];
  result.venue_notices=result.evidence_groups.filter(group=>group.source_kind==='official_document'&&
    context.articles?.some(article=>article.research_subject===group.entity&&group.source_ids.includes(article.id)))
    .map(group=>({venue:group.entity,source_ids:group.source_ids,notices:group.statements.map(s=>s.text)
      .filter(text=>/周[一二三四五六日天]|常设|展出|展期/.test(text)).slice(0,4)})).filter(group=>group.notices.length);
  result.fact_constraints={entity:result.target.name,visit_date:context.visit_date||null,weekday:context.visit_date?'周'+['日','一','二','三','四','五','六'][new Date(context.visit_date+'T12:00:00+08:00').getUTCDay()]:null,
    travelers:'同行人数不代表成人数量；未明确要求总价时不计算总价；泛问票价按同行需求选择常见票种；问全票种时再列明细',prices:'公布价、指定日期在售价及库存分别说明；不从公布价推断有票',conditions:'相同票种的价格、人群、日期、时段、括号例外必须保留；星期几不证明平日票或节日优惠适用',dates:'只把日期检查为applicable的活动描述为适用于访问日；unknown明确未确认；不凭模型记忆计算农历节日或放假日',scope:'只回答当前地点；优先本轮官网正文；第三方转述须归属第三方，不能作为官网确认。不要为预约问题额外展开无关票价。'};
  const requested=[context.question,JSON.stringify(context.preferences||{})].join(' ');
  if(/内脏/.test(requested))result.task_rules=['不把鳝鱼、兔头、鸭唇当作内脏；店中有内脏菜不证明整店无法满足忌口。','供应商声称不含内脏或完全不辣不是保证；需按实际菜品与做法确认。'];
  result.unresolved=evidence.gaps.map(g=>({topic:g.topic,subject:topicLabels[g.topic]||g.topic,state:g.kind==='conflict'?'conflicting_evidence':'not_confirmed'}));
  result.sources=evidence.sources.map(s=>({id:s.id,provider:s.provider,kind:s.kind,label:s.label}));
  result.citation_sources=evidence.citation_sources.map(s=>({id:s.id,citation:s.citation,record_id:s.record_id}));
  result.evidence_version=evidence.version;
  result.material_selection=pruning;
  result.answer_contract={map_actions:'only_candidate_ids',evidence:'evidence_groups_and_place_fields_only',supplier_links:'unread_related_links_are_not_evidence',raw_records:'available_separately',history:'context_not_external_evidence'};
  return result;
}

// Select whole source clauses for a narrow follow-up. Never alter numbers,
// negate a condition, or apply this pruning to compound/itinerary questions.
// The full raw quote and ledger remain available in the source drawer.
export function focusStatement(text,topics) {
  if(topics.length!==1||!['duration','ticket'].includes(topics[0]))return text;
  const duration=topics[0]==='duration';
  const clauses=text.split(/(?<=[，,；;])\s*/);
  let removedSchedule=false;
  const kept=clauses.filter(clause=>{
    if(/(?:开放|营业|闭馆|闭园|入场|入园|开门|关门)(?:时间|时段)|\d{1,2}[:：]\d{2}|(?:交通|地址|地铁|公交|乘车|步行)/.test(clause)){removedSchedule=true;return false;}
    if(removedSchedule&&/^(?:所以|因此|故|也就是说)/.test(clause))return false;
    if(duration&&/门票|票价|免费|收费|预约|购票/.test(clause))return false;
    if(!duration&&/限流\d|限流人数|每日限流|放票|预约周期|预约时间|可预约未来|提前\s*\d+\s*天|第\d+天|中秋.*余票/.test(clause)&&!/(?:免费|收费|\d\s*元)/.test(clause))return false;
    return true;
  }).join('').replace(/^[，,；;\s]+|[，,；;\s]+$/g,'').trim();
  if(!kept)return '';
  if(duration&&!/(?:时长|多久|停留|小时|分钟|半天|一天|一整天|全天|\d\s*天|排队|体力|兴趣)/.test(kept))return '';
  if(!duration&&!/(?:票价|价格|免费|收费|\d\s*元|门票|购票|售票|预约|官方)/.test(kept))return '';
  return kept;
}

export function expiredEvent(text,visitDate) {
  if(!visitDate||!/展期|展览|特展|活动|优惠|门票|票价|限时|有效期/.test(text))return false;
  const range=text.match(/(20\d{2})年\s*\d{1,2}月\s*\d{1,2}日?\s*(?:至|到|—|–|~|～|-)\s*(?:(20\d{2})年)?\s*(\d{1,2})月\s*(\d{1,2})日?/);
  if(!range)return false;
  const end=`${range[2]||range[1]}-${range[3].padStart(2,'0')}-${range[4].padStart(2,'0')}`;
  return end<visitDate;
}
