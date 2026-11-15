import {queryTravelSupplier,SUPPLIER_REQUEST_LIMIT} from './travel-suppliers.mjs';

function authorized(request,env) {
  const expected=env.SUPPLIER_PROBE_TOKEN;
  const supplied=request.headers.get('authorization')?.replace(/^Bearer /,'');
  if(typeof expected!=='string'||expected.length<32||typeof supplied!=='string'||supplied.length!==expected.length)return false;
  let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^supplied.charCodeAt(i);
  return mismatch===0;
}

export async function handleSupplierProbe(request,env,{query=queryTravelSupplier}={}) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'no-store'}});
  if(!authorized(request,env))return reply({error:'unauthorized'},401);
  if(request.method!=='POST')return reply({error:'method_not_allowed'},405);
  const declared=Number(request.headers.get('content-length'));
  if(declared>SUPPLIER_REQUEST_LIMIT)return reply({error:'request_too_large'},413);
  const reader=request.body?.getReader();
  if(!reader)return reply({error:'invalid_request'},400);
  const chunks=[];let size=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>SUPPLIER_REQUEST_LIMIT){await reader.cancel();return reply({error:'request_too_large'},413);}chunks.push(value);}
    const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
    const input=JSON.parse(new TextDecoder().decode(bytes));
    if(!['meituan','flyai'].includes(input.provider)||!['consult','poi','keyword','hotel','train'].includes(input.tool))return reply({error:'invalid_request'},400);
    // Never accept endpoint, credentials, argv or execution options from callers.
    const task={provider:input.provider,tool:input.tool,query:input.query,city:input.city,visit_date:input.visit_date,scope:input.scope,entity:input.entity,topics:input.topics,preferences:input.preferences,parameters:input.parameters,expected_kind:input.expected_kind};
    const result=await query(task,env,{signal:request.signal,timeoutMs:120000});
    return reply({evidence_mode:'live_hosted_supplier',result});
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:'invalid_json'},400);
    return reply({error:request.signal.aborted?'cancelled':'probe_failed'},request.signal.aborted?499:502);
  }
}
