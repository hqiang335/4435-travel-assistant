import {env} from 'cloudflare:workers';
import {handleSupplierProbe} from '../../../../lib/supplier-probe.mjs';
export async function POST(request:Request){return handleSupplierProbe(request,env);}
