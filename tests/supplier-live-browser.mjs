import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

// Explicitly live only: this script never runs in the unit-test glob and never
// imports a browser, reads credentials, or makes requests without --live.
const cases = [
  {id:'city_restaurants',question:'推荐整个成都最值得去的餐厅，按不同用餐场景说明推荐理由，先给可用选择。'},
  {id:'kuanzhai_guide',question:'宽窄巷子怎么玩？值得看什么、有什么体验、怎么安排顺序，有哪些实用提醒？'},
  {id:'qingyang_compound',question:'青羊宫有什么特色、有什么值得看的？需要预约吗、怎么约？游玩多久合适？'},
  {id:'damiao_dishes',question:'四个人去成都大妙火锅宽窄店，微辣，推荐怎么点菜？请区分这家门店菜单、品牌代表菜和平台建议。'},
  {id:'city_constraints',question:'整个成都有哪些适合的餐厅？人均不超过150元，不吃内脏，不太能吃辣。人均未知不要说符合预算。'},
  {id:'restaurant_type_regression',question:'查询成都蜀大侠火锅总府路全国总店（商业场街1号2层）的餐厅资料和点菜建议；不要返回酒店或不相关旅游商品。'},
  {id:'zifei_reservation',question:'成都宽窄巷子的子非餐厅需要订位吗？'},
  {id:'kuanzhai_dining',question:'宽窄巷子里面有什么好吃的推荐？按用餐场景给选择，不要混入景区外的店。'},
];
const arguments_ = process.argv.slice(2);
const value = name => {const index=arguments_.indexOf(name);return index<0?undefined:arguments_[index+1];};
const base = value('--url') || process.env.DEMO_URL || 'https://manxing-chengdu-prototype-q1030.qohn.chatgpt.site';
const directory = path.resolve(value('--output') || 'docs/verification/supplier-integration/live-chat-v13');
const selected = value('--cases')?.split(',') || cases.map(item=>item.id);
if(selected.some(id=>!cases.some(item=>item.id===id)))throw Error('Unknown case selector');
const supplierPolicy = value('--supplier-policy') || 'both';
if(!['both','observed'].includes(supplierPolicy))throw Error('Unknown supplier policy');
const visitDate = value('--visit-date') || '2026-11-21';
if(!arguments_.includes('--live')) {
  console.log(JSON.stringify({mode:'plan_only',network_requests:0,base,visit_date:visitDate,supplier_policy:supplierPolicy,output:directory,cases:cases.filter(item=>selected.includes(item.id)),instruction:'Pass --live to send the selected actual user questions through isolated Chrome contexts.'},null,2));
  process.exit(0);
}
const target = new URL(base);
if(target.protocol!=='https:')throw Error('Live published browser verification requires HTTPS');
const playwrightPath=process.env.PLAYWRIGHT_MODULE_PATH;
const {chromium}=await import(playwrightPath ? pathToFileURL(playwrightPath.endsWith('.mjs')?playwrightPath:path.join(playwrightPath,'index.mjs')).href : 'playwright');
await fs.mkdir(directory,{recursive:true});
if(await fs.access(path.join(directory,'results.json')).then(()=>true,()=>false))throw Error('Evidence already exists; choose a new --output directory to preserve the original run');
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const safe = value => Array.isArray(value)?value.map(safe):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,item])=>[key,/^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|supplier_probe_token|password|secret)$/i.test(key)?'[REDACTED]':safe(item)])):value;
const writeJSON=async(name,value)=>fs.writeFile(path.join(directory,name),JSON.stringify(safe(value),null,2));
const results={evidence_mode:'live_hosted_browser_chat',started_at:new Date().toISOString(),base,release_label:value('--release-label')||'v13',release_label_provenance:'caller supplied; not independently inferred from hostname',browser_channel:'chrome',headless:true,physical_device:false,network_mocking:false,isolated_context_per_case:true,visit_date:visitDate,supplier_policy:supplierPolicy,cases:[]};
const browser=await chromium.launch({channel:'chrome',headless:true});
results.browser_version=browser.version();

async function readTrip(page) {
  return page.evaluate(()=>{const library=JSON.parse(localStorage.getItem('manxing-trips-v2'));return library?.trips?.[library.active_id]||null;});
}

async function screenshots(page,id) {
  const shots=[];
  for(const viewport of [{name:'mobile',width:390,height:844},{name:'desktop',width:1440,height:960}]) {
    await page.setViewportSize({width:viewport.width,height:viewport.height});
    await page.waitForTimeout(300);
    const pane=page.locator('.chat-scroll');
    if(await pane.count())await pane.evaluate(node=>{node.scrollTop=0;});
    const top=id+'-'+viewport.name+'.png';
    await page.screenshot({path:path.join(directory,top),fullPage:true,animations:'disabled'});
    const overflow=await page.evaluate(()=>({document:document.documentElement.scrollWidth>innerWidth+1,chat:(()=>{const node=document.querySelector('.chat-scroll');return node?node.scrollWidth>node.clientWidth+1:null;})()}));
    const supplier=page.locator('.assistant-supplier').first();
    let supplierShot=null;
    if(await supplier.count()) {
      // Layer two nests originals inside a shared source drawer. Open the real
      // disclosure first so the screenshot records content visible to users.
      for(const sources of await page.locator('.chat-sources').all())if(!await sources.evaluate(node=>node.open))await sources.locator(':scope > summary').click();
      await page.locator('.assistant-supplier').evaluateAll(nodes=>nodes.forEach(node=>{node.open=true;}));
      await supplier.evaluate(node=>{const pane=node.closest('.chat-scroll');if(pane)pane.scrollTop+=node.getBoundingClientRect().top-pane.getBoundingClientRect().top;});
      supplierShot=id+'-'+viewport.name+'-supplier-original.png';
      await page.screenshot({path:path.join(directory,supplierShot),fullPage:true,animations:'disabled'});
      await page.locator('.assistant-supplier').evaluateAll(nodes=>nodes.forEach(node=>{node.open=false;}));
      await page.locator('.chat-sources').evaluateAll(nodes=>nodes.forEach(node=>{node.open=false;}));
    }
    shots.push({viewport,path:top,supplier_original_path:supplierShot,horizontal_overflow:overflow});
  }
  return shots;
}

try {
  for(const testCase of selected.map(id=>cases.find(item=>item.id===id))) {
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'zh-CN',timezoneId:'Asia/Shanghai',serviceWorkers:'block'});
    const page=await context.newPage();page.setDefaultTimeout(45000);
    const entry={...testCase,started_at:new Date().toISOString(),page_errors:[],assistant_requests:[],status:'running'};
    results.cases.push(entry);
    page.on('pageerror',error=>entry.page_errors.push(error.message));
    page.on('request',request=>{
      if(new URL(request.url()).pathname==='/api/assistant')entry.assistant_requests.push({at:new Date().toISOString(),method:request.method(),pathname:'/api/assistant',body:safe(request.postDataJSON())});
    });
    try {
      await page.goto(base,{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'下一站，想去哪？'}).waitFor();
      await page.getByRole('button',{name:'开始一份旅行',exact:true}).click();
      await page.locator('#new-trip-form [name=city]').fill('成都');
      await page.locator('#new-trip-form [name=startDate]').fill(visitDate);
      await page.locator('#new-trip-form [name=endDate]').fill(visitDate);
      await page.locator('#new-trip-form [name=party]').fill('4');
      await page.getByRole('button',{name:'创建行程',exact:true}).click();
      await page.locator('#modal').waitFor({state:'hidden'});
      entry.trip_before=await readTrip(page);
      if(entry.trip_before?.activities?.length!==0)throw Error('Expected a newly created empty trip');
      await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      await page.locator('.chat-compose input').waitFor();
      entry.ui_scope=await page.locator('[data-chat-scope]').inputValue();
      const responsePromise=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/assistant',{timeout:240000});
      await page.locator('.chat-compose input').fill(testCase.question);
      await page.evaluate(()=>{
        const state=globalThis.__manxingAnswerTiming={started_at:performance.now(),first_visible_assistant_text:null};
        const observer=new MutationObserver(()=>{
          const text=document.querySelector('.place-chat-message.assistant')?.textContent?.trim();
          if(text&&!state.first_visible_assistant_text){state.first_visible_assistant_text={milliseconds:performance.now()-state.started_at,text};observer.disconnect();}
        });
        observer.observe(document.body,{childList:true,subtree:true,characterData:true});
      });
      const started=Date.now();
      await page.getByRole('button',{name:'发送',exact:true}).click();
      const response=await responsePromise;
      entry.http_status=response.status();entry.content_type=response.headers()['content-type'];
      // Only response body and non-secret metadata are retained; no request or
      // response authorization headers/cookies are collected.
      const body=await response.text();
      entry.elapsed_ms=Date.now()-started;
      entry.response_ndjson_file=testCase.id+'-response.ndjson';
      await fs.writeFile(path.join(directory,entry.response_ndjson_file),body);
      entry.events=body.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
      const responseResult=entry.events.find(event=>event.type==='result')?.result;
      entry.result=responseResult||null;
      entry.stream_errors=entry.events.filter(event=>event.type==='error');
      await page.getByRole('button',{name:'发送',exact:true}).waitFor({timeout:240000});
      entry.rendered_answer=await page.locator('.place-chat-message.assistant').allTextContents();
      entry.render_timing=await page.evaluate(()=>globalThis.__manxingAnswerTiming);
      entry.ui_status=await page.locator('.place-chat-status').innerText();
      entry.rendered_supplier_originals=await page.locator('.assistant-supplier-text').allTextContents();
      entry.citations=await page.locator('.place-chat-message.assistant').evaluateAll(messages=>messages.flatMap(message=>[...message.querySelectorAll('.guide-cite')].map(node=>{
        const record=node.dataset.sourceRecord;
        return {type:node.tagName==='BUTTON'?'record':'external',text:node.textContent,record_id:record||null,url:node.tagName==='A'?node.href:null,
          matching_record_count:record?[...message.querySelectorAll('[data-source-record-detail]')].filter(detail=>detail.dataset.sourceRecordDetail===record).length:null};
      })));
      const recordCite=page.locator('.place-chat-message.assistant .guide-cite[data-source-record]').first();
      if(await recordCite.count()){
        const record=await recordCite.getAttribute('data-source-record');await recordCite.click();
        entry.record_citation_open=await recordCite.evaluate((node,record)=>{
          const message=node.closest('.place-chat-message.assistant'),detail=[...message.querySelectorAll('[data-source-record-detail]')].find(item=>item.dataset.sourceRecordDetail===record);
          return {record_id:record,detail_open:detail?.open===true,parent_sources_open:detail?.closest('.chat-sources')?.open===true};
        },record);
        await page.locator('.assistant-supplier,.chat-sources').evaluateAll(nodes=>nodes.forEach(node=>{node.open=false;}));
      }
      const originalBlocks=(responseResult?.blocks||[]).filter(block=>block.type==='supplier_advice');
      entry.supplier_blocks=originalBlocks.map(block=>({provider:block.provider,characters:block.text?.length||0,queried_at:block.queried_at,source_count:block.sources?.length||0}));
      entry.trace_summary={usage:responseResult?.observability?.usage||null,trace:responseResult?.observability?.trace||[],research_status:responseResult?.research_status||null,supplier_results:responseResult?.supplier_results||null};
      entry.trip_after=await readTrip(page);
      entry.checks={
        one_real_ui_send:entry.assistant_requests.length===1,
        new_empty_trip:entry.trip_before?.activities.length===0,
        discussion_scope_unchanged:entry.ui_scope.startsWith('day-')
          ? entry.assistant_requests[0]?.body?.scope?.type==='day'&&entry.assistant_requests[0]?.body?.scope?.day===Number(entry.ui_scope.slice(4))
          : entry.assistant_requests[0]?.body?.scope?.type===entry.ui_scope,
        completed_result:responseResult?.ok===true,
        answer_rendered:entry.rendered_answer.length===1&&Boolean(responseResult?.answer),
        supplier_originals_complete:JSON.stringify(entry.rendered_supplier_originals)===JSON.stringify(originalBlocks.map(block=>block.text)),
        record_citations_resolve:entry.citations.filter(cite=>cite.type==='record').every(cite=>cite.matching_record_count===1),
        record_citation_open:!entry.record_citation_open||entry.record_citation_open.detail_open&&entry.record_citation_open.parent_sources_open,
        ...(supplierPolicy==='both'?{both_supplier_original_blocks:new Set(originalBlocks.map(block=>block.provider)).size===2}:{}),
        trip_unchanged:hash(entry.trip_before)===hash(entry.trip_after),
        no_proposal:(responseResult?.blocks||[]).every(block=>block.type!=='proposal'),
      };
      entry.screenshots=await screenshots(page,testCase.id);
      entry.status=Object.values(entry.checks).every(Boolean)?'checks_passed_requires_content_review':'observed_gaps';
      await writeJSON(testCase.id+'-request.json',entry.assistant_requests);
      await fs.writeFile(path.join(directory,testCase.id+'-rendered.txt'),entry.rendered_answer.join('\n\n'));
      console.log(JSON.stringify({case:testCase.id,status:entry.status,http_status:entry.http_status,elapsed_ms:entry.elapsed_ms,usage:entry.trace_summary.usage,supplier_blocks:entry.supplier_blocks,stream_errors:entry.stream_errors,trip_unchanged:entry.checks.trip_unchanged}));
    } catch(error) {
      entry.status='browser_or_request_error';entry.error={name:error.name,message:error.message};
      entry.trip_after=await readTrip(page).catch(()=>null);
      await page.screenshot({path:path.join(directory,testCase.id+'-failure.png'),fullPage:true}).catch(()=>{});
      await fs.writeFile(path.join(directory,testCase.id+'-failure.txt'),await page.locator('body').innerText().catch(()=>''));
      console.log(JSON.stringify({case:testCase.id,status:entry.status,error:entry.error}));
    } finally {
      entry.finished_at=new Date().toISOString();
      await writeJSON(testCase.id+'.json',entry);
      await writeJSON('results.json',results);
      await context.close();
    }
  }
} finally {
  results.finished_at=new Date().toISOString();
  await writeJSON('results.json',results);
  await browser.close();
}
console.log(JSON.stringify({output:directory,cases:results.cases.map(item=>({id:item.id,status:item.status}))}));
if(results.cases.some(item=>item.status!=='checks_passed_requires_content_review'))process.exitCode=1;
