import test from 'node:test';
import assert from 'node:assert/strict';
import {main,SITE_ORIGIN,checkedBackend,createBrowserProbeFetch} from '../scripts/verify-suppliers-browser.mjs';

test('browser wrapper dry runs do not launch Chrome or read credential files',async()=>{
  let launched=0;
  for(const argv of [[],['--collect'],['--collect','--env-file','/not-to-be-read'],['--live','--help']]){
    const result=await main(argv,{launchBrowser:async()=>{launched++;throw Error('forbidden');},print:()=>{}});
    assert.equal(result.requests_sent,0);
  }
  assert.equal(launched,0);
});

test('only the configured public site origin is accepted before Chrome launches',async()=>{
  assert.equal(checkedBackend(SITE_ORIGIN),SITE_ORIGIN+'/api/suppliers/probe');
  assert.throws(()=>checkedBackend('https://another-site.example'),/ORIGIN_NOT_ALLOWED/);
  let launched=false;
  await assert.rejects(main(['--collect','--live','--backend-url','https://another-site.example'],{launchBrowser:async()=>{launched=true;}}),/ORIGIN_NOT_ALLOWED/);
  assert.equal(launched,false);
});

test('same-origin probes use browser transport while Amap and Search stay native',async()=>{
  const evaluations=[],native=[];
  const page={url:()=>SITE_ORIGIN+'/',evaluate:async(_fn,arg)=>{evaluations.push(arg);if(arg?.path)return {status:200,statusText:'OK',headers:[['content-type','application/json']],body:'{"evidence_mode":"live_hosted_supplier"}'};}};
  const transport=createBrowserProbeFetch(page,SITE_ORIGIN,{nativeFetch:async url=>{native.push(url);return Response.json({ok:true});}});
  const result=await transport(SITE_ORIGIN+'/api/suppliers/probe',{method:'POST',headers:{Authorization:'Bearer synthetic-test-token'},body:'{"provider":"flyai"}'});
  assert.equal((await result.json()).evidence_mode,'live_hosted_supplier');
  assert.equal(evaluations.find(x=>x?.path).path,'/api/suppliers/probe');
  assert.equal(evaluations.find(x=>x?.path).headers.authorization,'Bearer synthetic-test-token');
  await transport('https://restapi.amap.com/v5/place/text');await transport('https://api.deepseek.com/v1/tools/search');
  assert.equal(native.length,2);
  await assert.rejects(transport('https://elsewhere.example/api/suppliers/probe',{method:'POST',body:'{}'}),/ORIGIN_MISMATCH/);
  const signal=AbortSignal.abort();
  await assert.rejects(transport(SITE_ORIGIN+'/api/suppliers/probe',{method:'POST',body:'{}',signal}),error=>error.name==='AbortError');
  assert.equal(evaluations.length,3);
});
