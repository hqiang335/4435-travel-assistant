import {namedLinks} from '../public/demo/markdown-links.js';
import {publicHttpsUrl} from './official-sources.mjs';
import {attractionSource} from './ticket-page-context.mjs';
import {fliggyTicketUrl} from './fliggy-ticket-page.mjs';
import {fliggyItemId} from './fliggy-product-page.mjs';
import {ticketIdentity,ticketProductAllowed} from './attraction-ticket-scope.mjs';

export function supplierPageLeads(results=[],place={}) {
  const leads=new Map();
  for(const result of results.filter(r=>r.ok)){
    const links=[...namedLinks(result.content?.text||'').map(l=>({url:l.url,label:l.label})),
      ...(result.items||[]).flatMap(item=>[item.url,item.jumpUrl,item.detailUrl].filter(Boolean).map(url=>({url,label:item.name}))),...(result.sources||[])];
    for(const link of links){
      const url=publicHttpsUrl(link.url);if(!url)continue;
      const source=attractionSource(url,place);if(source.type!=='travel_platform')continue;
      const key=fliggyTicketUrl(url)||url;
      if(!leads.has(key))leads.set(key,{url:key,lead_url:url,title:link.label||place.name,content:'',provider:source.provider,origin:'expert_link'});
    }
  }
  const key=s=>String(s||'').replace(/\s|[()（）]/g,'').replace(/(?:风景名胜区|景区)$/,'');
  const values=[...leads.values()],exact=values.filter(l=>key(l.title)===key(place.name));
  // A parent ticket question must not spend its reading budget opening every
  // sub-venue mentioned in a long guide (museum, nursery, shop, restaurant).
  const products=values.filter(l=>fliggyItemId(l.url)&&ticketIdentity({title:l.title,content:''},place).matched&&ticketProductAllowed(l.title,'',place));
  return [...new Map([...products,...(exact.length?exact:values)].map(l=>[l.url,l])).values()]
    .sort((a,b)=>Number(!!fliggyItemId(b.url))-Number(!!fliggyItemId(a.url))||Number(!!fliggyTicketUrl(b.url))-Number(!!fliggyTicketUrl(a.url))).slice(0,3);
}
