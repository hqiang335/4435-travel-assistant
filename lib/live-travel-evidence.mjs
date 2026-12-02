import {publicHttpsUrl} from './official-sources.mjs';

function entryKey(value) {
  const safe=publicHttpsUrl(value);if(!safe)return null;
  const url=new URL(safe);
  for(const key of [...url.searchParams.keys()])if(/^(?:utm_|from_|_fli_|_proj|_use_)/i.test(key)||['source','source=','krt','krid','is_from_site_redirect','renderPlatform','scm','scene','hybrid','disableNav','titleBarHidden','pc','propertyParam'].includes(key))url.searchParams.delete(key);
  url.searchParams.sort();return url.href;
}

// A usable booking entrance is not a price or inventory observation. Keep it
// outside the prose so another model's summary cannot silently discard it.
export function bookingEntries(articles=[]) {
  const entries=articles.flatMap(article=>[...(article.booking_entry?[article.booking_entry]:[]),...(article.booking_channel?[article.booking_channel]:[]),
    ...(article.publisher_verified&&article.entity_bound&&/门票|票务|票价|购票/.test(article.label||'')?[{label:article.entity_name+' · 官方票务资料',url:article.url,
      entity_name:article.entity_name,checked_at:article.checked_at,read_status:'page_read',availability:'not_checked'}]:[])]);
  const unique=new Map();
  for(const entry of entries){
    const key=entry?.label&&entryKey(entry.url);if(!key)continue;
    const previous=unique.get(key);
    if(!previous||previous.read_status!=='page_read'&&entry.read_status==='page_read')unique.set(key,entry);
  }
  const values=[...unique.values()];
  const preferred=values.filter(e=>e.read_status!=='unavailable'||!values.some(other=>other!==e&&other.entity_name===e.entity_name&&other.provider===e.provider&&other.read_status==='page_read'));
  // One useful entrance per venue and platform. Campaign and SKU variations
  // do not need four identical "飞猪" links after the same answer.
  return [...new Map(preferred.sort((a,b)=>Number(b.read_status==='page_read')-Number(a.read_status==='page_read'))
    .map(e=>[e.entity_name+'|'+(e.provider||new URL(e.url).hostname),e]).reverse()).values()].slice(0,4);
}

export function liveEvidenceStatus(task,articles=[],{calendarConfigured=false}={}) {
  const topics=task.required_topics||task.topics||[],rows=articles.filter(a=>a.entity_bound).flatMap(a=>(a.evidence_blocks||[]).map(b=>({article:a,block:b})));
  const prices=rows.filter(({block:b})=>b.ticket_facts?.length);
  const dated=prices.filter(({block:b})=>b.selected_date===task.visit_date&&b.ticket_facts.every(f=>f.price_kind==='date_display'));
  const missing=[];
  if(topics.includes('ticket')&&!prices.length)missing.push('ticket_price');
  // A parent resort quote cannot cover every independently named child park.
  const entities=[...new Set(rows.map(({block:b,article:a})=>b.product_entity||a.entity_name).filter(Boolean))];
  if(topics.includes('ticket')&&task.visit_date&&(!dated.length||entities.some(name=>!dated.some(({block:b,article:a})=>(b.product_entity||a.entity_name)===name))))missing.push('selected_date_price');
  if(task.check_inventory&&(!dated.length||entities.some(name=>!dated.some(({block:b,article:a})=>(b.product_entity||a.entity_name)===name&&['available','sold_out','not_on_sale'].includes(b.sale_status)))))missing.push('availability');
  for(const topic of topics.filter(t=>['opening','reservation','activities'].includes(t)))
    if(!rows.some(({block:b})=>b.topics?.includes(topic)&&b.date_check?.status==='applicable'))missing.push(topic+'_for_date');
  const onlyCalendarGap=missing.length&&missing.every(m=>m==='selected_date_price'||m==='availability')&&!calendarConfigured;
  return {status:missing.length?'partial':'observed',entity:task.entity?.name||task.place?.name||null,requested_topics:topics,requested_date:task.visit_date||null,checked_at:new Date().toISOString(),
    price_observations:prices.map(({article:a,block:b})=>({entity:b.product_entity||a.entity_name,product:b.product_name||null,
      selected_date:b.selected_date||null,availability:b.sale_status||'not_checked',price_kinds:[...new Set(b.ticket_facts.map(f=>f.price_kind||'source_reference'))],
      // Quotes already belong to the source evidence and the full reviewed
      // answer. Repeating whole scraped paragraphs once per price exhausted
      // the main agent's token budget on large catalogs.
      prices:b.ticket_facts.map(f=>({amount:f.amount,currency:f.currency})),conditions:b.conditions||null,
      source_id:a.id,source_class:a.publisher_type,publisher_verified:a.publisher_verified===true,retrieval_kind:a.retrieval_kind})).slice(0,24),
    missing,calendar_reader:calendarConfigured?'configured':'not_configured',booking_entries:bookingEntries(articles),
    next_action:onlyCalendarGap?'已尝试现有页面读取能力。保留读到的票价与条件；若已有商品链接，可补查该商品的选日数据。不要重复相同查询。仍未读到的日期或库存字段集中说明一次限制，通读并整合攻略。':missing.length?'查询已执行，但请求仍有缺口。按原问题决定是否补查所缺字段；不要重复相同查询。保留已取得的有效资料和购票入口，分别说明公示价、展示起价与选日价；入口不证明有票。':'按取得的日期、票种和来源回答；未观察到库存时不要声称有票。'};
}

export function withBookingEntries(answer,entries=[]) {
  const linked=new Set([...answer.matchAll(/https:\/\/[^\s)<>]+/g)].map(m=>entryKey(m[0])));
  const missing=bookingEntries(entries.map(booking_entry=>({booking_entry}))).filter(e=>!linked.has(entryKey(e.url)));
  if(!missing.length)return answer;
  const label=s=>String(s).replace(/[\[\]\\\n\r]/g,' ').trim();
  return answer+'\n\n票务与购票入口（按页面核对日期、票种与余票）：\n'+missing.map(e=>'- ['+label(e.label)+']('+e.url+')'+(e.read_status==='unavailable'?'（本次未能读取，备用入口）':'')).join('\n');
}
