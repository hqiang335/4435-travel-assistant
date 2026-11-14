import { env } from 'cloudflare:workers';
import { handlePlaceRequest } from '../../../../lib/place-service.mjs';
export async function GET(request: Request) { return handlePlaceRequest(request, env); }
