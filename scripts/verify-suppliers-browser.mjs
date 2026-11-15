// Real hosted probes through ordinary Chrome when the public site rejects raw
// Node HTTP. No mocked responses, protection bypasses, or browser token storage.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {main as harnessMain,parseArgs,probeUrl,queryHostedSupplier,redact} from './verify-supplier-integration.mjs';

export const SITE_ORIGIN='https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site';
export function checkedBackend(value){
  const endpoint=probeUrl(value);
  if(new URL(endpoint).origin!==SITE_ORIGIN)throw Error('BROWSER_BACKEND_ORIGIN_NOT_ALLOWED');
  return endpoint;
}

export function createBrowserProbeFetch(page,backend,{nativeFetch=fetch,onRequest=()=>{}}={}){
  const endpoint=checkedBackend(backend);
  return async function browserProbeFetch(url,options={}){
    const target=new URL(typeof url==='string'?url:url.url||url.toString());
    if(target.pathname!=='/api/suppliers/probe')return nativeFetch(url,options);
    if(target.href!==endpoint||new URL(page.url()).origin!==SITE_ORIGIN)throw Error('BROWSER_PROBE_ORIGIN_MISMATCH');
    if(options.method!=='POST'||typeof options.body!=='string')throw Error('BROWSER_PROBE_INVALID_REQUEST');
    options.signal?.throwIfAborted();
    const id=randomUUID();
    // The page retains only an AbortController, never the token/request body.
    await page.evaluate(requestId=>{
      globalThis.__manxingProbeControllers??=new Map();
      globalThis.__manxingProbeControllers.set(requestId,new AbortController());
    },id);
    const cancel=()=>{void page.evaluate(requestId=>globalThis.__manxingProbeControllers?.get(requestId)?.abort(),id).catch(()=>{});};
    options.signal?.addEventListener('abort',cancel,{once:true});
    try{
      if(options.signal?.aborted){cancel();options.signal.throwIfAborted();}
      onRequest({path:target.pathname,method:'POST'});
      const response=await page.evaluate(async({requestId,path,headers,body})=>{
        const controllers=globalThis.__manxingProbeControllers,controller=controllers.get(requestId);
        try{
          const result=await fetch(path,{method:'POST',headers,body,signal:controller.signal,cache:'no-store',redirect:'error',credentials:'same-origin'});
          return {status:result.status,statusText:result.statusText,headers:[...result.headers].filter(([key])=>['content-type','cache-control'].includes(key)),body:await result.text()};
        }catch(error){return {error:error.name==='AbortError'?'BROWSER_PROBE_ABORTED':'BROWSER_PROBE_FETCH_FAILED'};}
        finally{controllers.delete(requestId);}
      },{requestId:id,path:target.pathname,headers:Object.fromEntries(new Headers(options.headers)),body:options.body});
      options.signal?.throwIfAborted();
      if(response.error)throw Error(response.error);
      return new Response(response.body,{status:response.status,statusText:response.statusText,headers:response.headers});
    }finally{
      options.signal?.removeEventListener('abort',cancel);
      await page.evaluate(requestId=>globalThis.__manxingProbeControllers?.delete(requestId),id).catch(()=>{});
    }
  };
}

async function localEnvironment(path){
  const env={...process.env};
  if(path)for(const raw of (await readFile(path,'utf8')).split(/\r?\n/)){
    const match=raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
    if(match&&!Object.hasOwn(env,match[1]))env[match[1]]=match[2].replace(/^(['"])(.*)\1$/,'$2');
  }
  return env;
}

export async function main(argv=process.argv.slice(2),{runHarness=harnessMain,launchBrowser,print=console.log}={}){
  const smoke=argv.includes('--smoke-poi'),args=argv.filter(arg=>arg!=='--smoke-poi');
  const options=parseArgs(args);
  // All dry-run/plan/help paths stop before imports, credential reads or Chrome.
  if(!options.live||options.mode==='plan'||options.help)return runHarness(args,{print});
  if(options.mode!=='collect')throw Error('BROWSER_WRAPPER_COLLECT_ONLY');
  if(!options.backendUrl)throw Error('BROWSER_BACKEND_URL_REQUIRED');
  const endpoint=checkedBackend(options.backendUrl);
  const output=resolve(fileURLToPath(new URL('../docs/verification/supplier-integration/',import.meta.url)),options.output||'hosted-v13');
  const finalArgs=options.output?args:[...args,'--output','hosted-v13'];
  const browser=launchBrowser?await launchBrowser():await (await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE_PATH,'index.mjs')).href:'playwright')).chromium.launch({channel:'chrome',headless:true});
  const transport={mode:'normal_chrome_same_origin_hosted_probe',site_origin:SITE_ORIGIN,started_at:new Date().toISOString(),browser_probe_requests:[],credentials_persisted:false,protection_bypass:false};
  try{
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    const navigation=await page.goto(SITE_ORIGIN,{waitUntil:'domcontentloaded',timeout:30000});
    transport.navigation={status:navigation.status(),title:await page.title(),url:page.url()};
    if(navigation.status()!==200||new URL(page.url()).origin!==SITE_ORIGIN)throw Error('BROWSER_SITE_UNAVAILABLE');
    const supplierFetch=createBrowserProbeFetch(page,endpoint,{onRequest:request=>transport.browser_probe_requests.push({...request,at:new Date().toISOString()})});
    await mkdir(output,{recursive:true});
    if(smoke){
      const env=await localEnvironment(options.envFile);
      const result=await queryHostedSupplier({provider:'flyai',tool:'poi',query:'四川博物院',city:'成都',visit_date:'2026-11-21',scope:'place',entity:{name:'四川博物院'},parameters:{keyword:'四川博物院'},expected_kind:'place'},env,{backendUrl:endpoint,supplierFetch,signal:AbortSignal.timeout(options.timeoutMs)});
      await writeFile(resolve(output,'smoke-poi.json'),JSON.stringify(redact({evidence_mode:'live_hosted_supplier_browser_transport',queried_at:new Date().toISOString(),result},env),null,2));
      print(JSON.stringify({stage:'smoke_complete',provider:result.provider,status:result.status,error:result.error?.code||null,items:result.items?.length||0}));
      return result;
    }
    return await runHarness(finalArgs,{print,loadRuntime:async()=>({...await import('../lib/travel-suppliers.mjs'),...await import('../lib/assistant-research.mjs'),fetch:supplierFetch})});
  }finally{
    transport.finished_at=new Date().toISOString();
    await mkdir(output,{recursive:true});
    await writeFile(resolve(output,smoke?'browser-smoke-transport.json':'browser-transport.json'),JSON.stringify(transport,null,2));
    await browser.close();
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{
  console.error(JSON.stringify({ok:false,code:/^[A-Z_]+$/.test(error?.message||'')?error.message:'BROWSER_VERIFICATION_FAILED'}));process.exitCode=1;
});
