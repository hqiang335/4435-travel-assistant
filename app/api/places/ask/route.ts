import { env } from 'cloudflare:workers';
import { handlePlaceAssistantRequest } from '../../../../lib/place-assistant.mjs';
export async function POST(request: Request) { return handlePlaceAssistantRequest(request, env); }
