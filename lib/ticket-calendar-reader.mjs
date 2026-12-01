import {publicHttpsUrl} from './official-sources.mjs';
import {validDate} from './place-fact-validation.mjs';

// Server capabilities only. The assistant HTTP schema does not accept a browser or tool response.
export async function readTicketCalendar(request,env,options={}) {
  if(!publicHttpsUrl(request.url)||!validDate(request.date)||!request.name)return {status:'invalid_target',evidence:[]};
  const action=options.readTicketCalendar;
  if(!action&&!env.TICKET_CALENDAR?.fetch)return {status:'browser_unconfigured',evidence:[]};
  const signal=AbortSignal.any([AbortSignal.timeout(12000),...(options.signal?[options.signal]:[])]);
  try{
    let result;
    if(action)result=await action(request,{signal});
    else {
      const response=await env.TICKET_CALENDAR.fetch(new Request('https://ticket-calendar.internal/select-date',{
        method:'POST',body:JSON.stringify(request),headers:{'Content-Type':'application/json'},signal}));
      if(!response.ok)return {status:'browser_unavailable',evidence:[]};
      result=await response.json();
    }
    signal.throwIfAborted();
    if(!Array.isArray(result?.evidence))return {status:'invalid_observation',evidence:[]};
    const evidence=result.evidence.filter(row=>row?.selected_date===request.date&&typeof row.text==='string'&&row.text.length<=1500&&row.product_name&&row.entity_name===request.name);
    return {status:evidence.length?'date_quote_observed':String(result.status||'no_matching_product').slice(0,80),evidence};
  }catch{
    options.signal?.throwIfAborted();
    return {status:signal.aborted?'browser_timeout':'browser_unavailable',evidence:[]};
  }
}
