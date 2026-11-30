import {env} from 'cloudflare:workers';
import {handleLocationRequest} from '../../../../lib/location-service.mjs';
export async function POST(request:Request){return handleLocationRequest(request,env);}
