import {env} from 'cloudflare:workers';
import {handleTravelAssistantRequest} from '../../../../lib/travel-assistant.mjs';
export async function POST(request:Request){return handleTravelAssistantRequest(request,env);}
