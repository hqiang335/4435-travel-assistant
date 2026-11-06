import { env } from 'cloudflare:workers';
import { handleRouteRequest } from '../../../lib/route-service.mjs';
export async function GET(request: Request) { return handleRouteRequest(request, env); }
