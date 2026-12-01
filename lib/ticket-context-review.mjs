import {createTicketContextJudge,validateTicketContextRows} from './ticket-context-model.mjs';
import {attractionSource,contextReviewReason,listingFacts,recurringTariffRows} from './ticket-page-context.mjs';

// Document order is stable. Limit each venue to a single model turn and preserve omitted or duplicate occurrences in the audit.
export async function reviewTicketDocuments(documents,context,env,options={}){
  const results=[],queue=[],seen=new Map();
  for(const doc of documents){
    const entity=doc.place||context.place,source=attractionSource(doc.url,entity);
    const reason=contextReviewReason(doc,entity,context.question,source.type);
    if(!reason||recurringTariffRows(doc,entity,context.question,context.visit_date).length)continue;
    const row={id:doc.id,url:doc.url,reason,decision:'pending',blocks:[],rejected:[]};
    results.push(row);
    const prior=seen.get(doc.content);
    if(prior&&prior.url.split('#')[0]===doc.url.split('#')[0]){row.decision='duplicate_body';continue;}
    seen.set(doc.content,row);
    if(entity.name!==context.place.name){row.decision='separate_entity';continue;}
    const material=reason==='translated_listing'?{...doc,content:listingFacts(doc)}:doc;
    queue.push({doc:material,row,source});
  }
  const priority={translated_listing:0,attributed_price_notice:1,mixed_navigation:2,reported_price_range:3};
  queue.sort((a,b)=>priority[a.row.reason]-priority[b.row.reason]);
  for(const entry of queue.slice(4))entry.row.decision='review_budget';
  const chosen=queue.slice(0,4);
  if(!chosen.length)return {status:'not_needed',documents:results};
  const judge=options.ticketContextJudge||createTicketContextJudge(env,options);
  const response=await judge({...context,documents:chosen.map(item=>item.doc)});
  for(const {doc,row,source} of chosen){
    const choice=response.decisions?.find(d=>d.doc_id===doc.id);
    row.decision=choice?.disposition||response.status;
    row.model_reason=choice?.reason;
    if(row.decision!=='reference')continue;
    if(row.reason==='reported_price_range'){row.decision='lead';row.rejected.push({reason:'range_is_not_a_unit_price'});continue;}
    const checked=validateTicketContextRows(doc,choice,{...context,source_type:source.type,reason:row.reason});
    row.rejected=checked.rejected;
    row.blocks=checked.blocks;
    if(!row.blocks.length)row.decision='no_valid_quote';
  }
  return {status:response.status,documents:results,usage:response.usage,model:response.model,request_sha256:response.request_sha256};
}
