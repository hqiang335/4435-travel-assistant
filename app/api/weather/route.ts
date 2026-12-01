import { env } from 'cloudflare:workers';
import { handleWeatherRequest } from '../../../lib/weather-service.mjs';
export async function GET(request: Request) { return handleWeatherRequest(request, env); }
