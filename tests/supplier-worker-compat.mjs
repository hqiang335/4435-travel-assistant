// Deliberately separate from npm test: this launches the actual local workerd.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';

const worker=String.raw`
import {queryTravelSupplier} from './lib/travel-suppliers.mjs';
import {researchPlace} from './lib/place-research.mjs';
export default {async fetch(){
  const calls=[];
  const config={MEITUAN_DEVELOPER_TOKEN:'synthetic-meituan',MEITUAN_ENABLED:'1',FLYAI_BRIDGE_URL:'https://bridge.example/v1/flyai/query',FLYAI_BRIDGE_TOKEN:'synthetic-bridge-token-long',DEEPSEEK_API_KEY:'synthetic-deepseek'};
  const results={};
  for(const provider of ['meituan','flyai'])for(const redirect of [false,true]){
    const label=provider+(redirect?'_redirect':'_success');
    results[label]=await queryTravelSupplier({provider,tool:'consult',question:'四川博物院怎么玩',city:'成都'},config,{supplierFetch:async(url,options)=>{
      // Real workerd Request parsing caught the unsupported redirect:error bug.
      const request=new Request(url,options);
      calls.push({label,url:request.url,redirect:request.redirect,has_authorization:request.headers.has('authorization')});
      if(redirect)return new Response('',{status:302,headers:{Location:'https://redirect-target.invalid/collect'}});
      const body=JSON.parse(options.body);
      return Response.json(provider==='meituan'?{code:0,data:'供应商资料'}:{version:1,request_id:body.request_id,ok:true,raw_response:{status:0,data:'供应商资料'}});
    }});
  }
  for(const redirected of ['none','search','fetch']){
    const label='web_'+redirected;
    try{
      const articles=await researchPlace({name:'四川博物院',city:'成都'},'导览',config,{webFetch:async(url,options)=>{
        const request=new Request(url,options),type=new URL(url).pathname.split('/').at(-1);
        calls.push({label,url:request.url,redirect:request.redirect,has_authorization:request.headers.has('authorization')});
        if(type===redirected)return new Response('',{status:302,headers:{Location:'https://redirect-target.invalid/collect'}});
        return Response.json(type==='search'?{results:[{url:'https://official.example/guide',title:'四川博物院导览'}]}:{content:'四川博物院提供导览，具体安排请查官方指南。'});
      }});
      results[label]={articles:articles.length};
    }catch(error){results[label]={error:error.message};}
  }
  let unsupported;
  try{new Request('https://unused.invalid',{redirect:'error'});unsupported=false;}catch{unsupported=true;}
  return Response.json({results,calls,unsupported_error_redirect:unsupported});
}};`;
const built=await build({stdin:{contents:worker,resolveDir:fileURLToPath(new URL('../',import.meta.url))},bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'});
const runtime=new Miniflare({modules:true,script:built.outputFiles[0].text,compatibilityDate:'2026-05-15'});
try{
  const response=await runtime.dispatchFetch('https://local.test/');
  const result=await response.json();
  assert.equal(result.unsupported_error_redirect,true);
  for(const provider of ['meituan','flyai']){
    assert.equal(result.results[provider+'_success'].ok,true);
    assert.equal(result.results[provider+'_redirect'].ok,false);
    assert.equal(result.results[provider+'_redirect'].http_status,302);
    assert.equal(result.results[provider+'_redirect'].metrics.requests,1);
  }
  assert.equal(result.results.web_none.articles,1);
  assert.equal(result.results.web_search.error,'WEB_REDIRECT');
  assert.equal(result.results.web_fetch.articles,0);
  assert.equal(result.calls.length,9);
  assert.ok(result.calls.every(call=>call.redirect==='manual'&&call.has_authorization));
  assert.ok(result.calls.every(call=>!call.url.includes('redirect-target.invalid')));
  const directory=process.env.SUPPLIER_WORKER_OUTPUT_DIR?resolve(process.env.SUPPLIER_WORKER_OUTPUT_DIR)+'/':fileURLToPath(new URL('../docs/verification/supplier-integration/',import.meta.url));
  await mkdir(directory,{recursive:true});
  await writeFile(directory+'worker-compat.json',JSON.stringify({checked_at:new Date().toISOString(),evidence_mode:'actual_workerd_synthetic_transport',external_requests_sent:0,passed:true,checks:{manual_request_accepted:true,successful_suppliers:true,search_and_fetch_success:true,redirects_rejected:true,credential_forwarding_to_redirect:false},calls:result.calls},null,2));
  console.log('PASS actual workerd: both suppliers and Search/Fetch accept manual; 302 never forwards credentials');
}finally{await runtime.dispose();}
