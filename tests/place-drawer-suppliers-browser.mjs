import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE_PATH?pathToFileURL(path.join(process.env.PLAYWRIGHT_MODULE_PATH,'index.mjs')).href:'playwright');

// Browser-only regression with synthetic responses: no model/supplier requests.
(async()=>{
  const root=fileURLToPath(new URL('../public/demo',import.meta.url));
  let document=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/demo/style.css"><div id="fixture"><button data-place-question="推荐附近去处">打开测试对话</button><button data-open-chat>继续历史对话</button><input name="visit-date" value="" type="hidden"></div><script type="module">
        import {mountPlaceAssistant} from '/demo/place-details.js';
        window.seenPlaces=[];window.mapClicks=[];
        mountPlaceAssistant(document.querySelector('#fixture'),{tripId:'synthetic-trip',city:'成都',providerId:'BTEST001',name:'测试景区',prepareMap(){},returnPlace(){},mapSuggestions(places){window.seenPlaces.push(places);},showRecommendation(id){window.mapClicks.push(id);}});
      </script>`;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const origin='http://drawer.test';
    let requests=0,replayResult;
    const original='平台原文 <script>window.injected=true</script>\n'+'有依据的旅行建议。'.repeat(100)+'原文结尾';
    const candidate={provider_id:'BTEST002',name:'可定位候选',category:'博物馆',location:{longitude:104,latitude:30}};
    await page.route('**/*',async route=>{
      const request=route.request();
      if(!request.url().startsWith(origin+'/'))return route.abort();
      const pathname=new URL(request.url()).pathname;
      if(pathname==='/')return route.fulfill({contentType:'text/html',body:document});
      if(pathname!=='/api/places/ask'){
        const file=path.resolve(root,pathname.replace(/^\/demo\//,''));
        if(!pathname.startsWith('/demo/')||!file.startsWith(root+path.sep))return route.fulfill({status:404,body:''});
        try{return route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:await fs.readFile(file)});}
        catch{return route.fulfill({status:404,body:''});}
      }
      requests++;
      if(replayResult)return route.fulfill({json:replayResult});
      const common={ok:true,place:{provider_id:'BTEST001'},visit_date:null,sources:[{id:'supplier-meituan-test',label:'示例来源',kind:'supplier_record',record_id:'test-record'}]};
      return route.fulfill({json:requests===1?{...common,answer:'**综合建议**\n\n可去看看。[supplier-meituan-test]',blocks:[{type:'places',places:[candidate]},{type:'supplier_advice',record_id:'test-record',provider:'meituan',queried_at:'2026-11-14T00:00:00Z',text:original,sources:[{url:'javascript:alert(1)',label:'不可用链接'}]}],recommendations:[candidate]}:
        {...common,answer:'旧格式回答',phone:'028-12345678',recommendations:[{provider_id:'BLEGACY1',name:'历史格式候选',category:'公园',outward:{minutes:8},back:{minutes:9}}]}});
    });
    await page.goto(origin);
    await page.getByRole('button',{name:'打开测试对话'}).click();
    const message=page.locator('.place-chat-message.assistant').first();
    await message.locator('.assistant-supplier').waitFor({state:'attached'});
    assert.equal(await message.locator('.chat-sources').getAttribute('open'),null);
    await message.locator('.source-record-cite').click();
    assert.equal(await message.locator('.chat-sources').evaluate(node=>node.open),true);
    assert.equal(await message.locator('.assistant-supplier').evaluate(node=>node.open),true);
    assert.equal(await message.locator('.assistant-supplier-text').textContent(),original);
    assert.equal(await message.locator('script').count(),0);
    assert.equal(await message.locator('a[href^="javascript:"]').count(),0);
    assert.equal(await message.locator('strong').first().textContent(),'综合建议');
    assert.equal(await message.locator('.chat-poi').count(),1);
    assert.equal(await page.evaluate(()=>window.seenPlaces[0][0].location.longitude),104);
    await message.locator('.chat-poi').click();
    assert.deepEqual(await page.evaluate(()=>window.mapClicks),['BTEST002']);
    const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('manxing-place-conversations-v1'))[0].messages.at(-1));
    assert.equal(saved.blocks[0].text,original);
    assert.deepEqual(saved.recommendations,[{provider_id:'BTEST002',name:'可定位候选'}]);
    // Reload through the real persistence path, then append a legacy reply.
    await page.reload();await page.getByRole('button',{name:'打开测试对话'}).click();
    await page.locator('.place-chat-message.assistant').nth(1).waitFor();
    assert.equal(await page.locator('.assistant-supplier-text').textContent(),original);
    await page.locator('.place-chat-message.assistant').first().locator('.source-record-cite').click();
    assert.equal(await page.locator('.place-chat-message.assistant').first().locator('.assistant-supplier').evaluate(node=>node.open),true);
    const legacy=page.locator('.place-chat-message.assistant').nth(1);
    assert.match(await legacy.innerText(),/旧格式回答/);
    assert.match(await legacy.locator('.chat-poi').innerText(),/步行约 8 分钟.*返回约 9 分钟/);
    assert.equal(await legacy.locator('.guide-call').getAttribute('href'),'tel:02812345678');
    assert.equal(await page.locator('[data-assistant-add],[data-assistant-route]').count(),0);
    assert.deepEqual(errors,[]);assert.equal(requests,2);
    await page.screenshot({path:process.env.DRAWER_SCREENSHOT||'/private/tmp/place-drawer-suppliers.png'});
    console.log('PASS synthetic drawer: full supplier text, safe formatting, map selection, reload, legacy reply');
    if(process.env.DRAWER_CAPTURE){
      const capturePath=path.resolve(process.env.DRAWER_CAPTURE),bytes=await fs.readFile(capturePath),capture=JSON.parse(bytes);
      assert.equal(capture.evidence_mode,'live');
      const entry=capture.cases.find(c=>c.task.id===(process.env.DRAWER_CASE||'kuanzhai_guide'));
      assert.ok(entry,'Requested real capture case is missing');
      const blocks=entry.supplier_results.filter(r=>r.result.ok&&r.result.content?.text).map(({result:r})=>({type:'supplier_advice',provider:r.provider,queried_at:r.queried_at,text:r.content.text,sources:r.sources}));
      assert.equal(blocks.length,2);
      const label=entry.task.entity?.name||entry.task.city;
      document=document.replaceAll('测试景区',label);
      replayResult={ok:true,place:{provider_id:'BTEST001'},visit_date:null,
        answer:'**已采集资料回放**\n\n展开下方平台建议，可查看本机实测保存的完整原文。此画面验证显示和历史保存，不代表线上实时问答。',blocks,
        sources:blocks.flatMap(b=>b.sources||[])};
      await page.evaluate(()=>localStorage.clear());await page.goto(origin);
      await page.getByRole('button',{name:'打开测试对话'}).click();
      await page.locator('.assistant-supplier').nth(1).waitFor();
      assert.deepEqual(await page.locator('.assistant-supplier-text').allTextContents(),blocks.map(b=>b.text));
      await page.reload();await page.getByRole('button',{name:'继续历史对话'}).click();
      await page.locator('.assistant-supplier').nth(1).waitFor();
      assert.deepEqual(await page.locator('.assistant-supplier-text').allTextContents(),blocks.map(b=>b.text));
      const directory=path.resolve(process.env.DRAWER_EVIDENCE_DIR||'docs/verification/supplier-integration/browser');
      await fs.mkdir(directory,{recursive:true});
      const views=[{name:'mobile',width:375,height:812},{name:'desktop',width:1280,height:900}],screenshots=[];
      for(const view of views){
        await page.setViewportSize({width:view.width,height:view.height});
        await page.locator('.assistant-supplier').evaluateAll(nodes=>nodes.forEach(n=>{n.open=true;}));
        await page.locator('.chat-scroll').evaluate(node=>{node.scrollTop=0;});
        const overflow=await page.locator('.chat-scroll').evaluate(node=>node.scrollWidth>node.clientWidth+1);
        assert.equal(overflow,false,view.name+' has horizontal overflow');
        const screenshot=path.join(directory,entry.task.id+'-'+view.name+'-replay.png');
        await page.screenshot({path:screenshot,fullPage:true});
        await page.locator('.chat-scroll').evaluate(node=>{node.scrollTop=node.scrollHeight;});
        const bottomScreenshot=path.join(directory,entry.task.id+'-'+view.name+'-replay-end.png');
        await page.screenshot({path:bottomScreenshot,fullPage:true});
        screenshots.push({viewport:view,path:screenshot,bottom_path:bottomScreenshot,horizontal_overflow:overflow});
      }
      assert.deepEqual(errors,[]);
      await fs.writeFile(path.join(directory,'drawer-replay.json'),JSON.stringify({evidence_mode:'real_supplier_response_ui_replay',capture_path:capturePath,capture_sha256:createHash('sha256').update(bytes).digest('hex'),captured_at:capture.captured_at,case:entry.task.id,providers:blocks.map(b=>({provider:b.provider,characters:b.text.length})),supplier_requests_sent:0,model_requests_sent:0,hosted_application_verified:false,checks:{complete_original_text:true,history_after_reload:true,safe_synthetic_rendering:true,legacy_reply:true,map_click:true},screenshots},null,2));
      console.log('PASS real supplier response UI replay; no live provider/model requests; evidence: '+directory);
    }
  }finally{await browser?.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
