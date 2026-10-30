import { upstream } from '../../../lib/map-service.mjs';
export async function GET(request:Request) {
 const result=upstream(request,process.env);
 if(result.error)return Response.json({error:'MAP_SERVICE_UNAVAILABLE'},{status:result.error});
 try {const response=await fetch(result.url!,{signal:AbortSignal.timeout(12000),redirect:'error'});
 return new Response(response.body,{status:response.status,headers:{'Content-Type':response.headers.get('Content-Type')||'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return Response.json({error:'MAP_PROVIDER_UNAVAILABLE'},{status:502});}
}
