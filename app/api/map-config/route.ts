import { config } from '../../../lib/map-service.mjs';
export async function GET() {return Response.json(config(process.env),{headers:{'Cache-Control':'no-store'}});}
