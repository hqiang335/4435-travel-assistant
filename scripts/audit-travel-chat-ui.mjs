// Exercise the shipped chat UI in isolated browser contexts, including follow-ups.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
const {values: args}=parseArgs({options:{url:{type:'string'},out:{type:'string'},cases:{type:'string'},suite:{type:'string'},jobs:{type:'string'},playwright:{type:'string'},viewport:{type:'string',default:'desktop'},'browser-executable':{type:'string'}}});
if(!args.url||!args.out||!args.cases)throw Error('Use --url, --out and --cases (comma-separated IDs).');
const {chromium}=await import(args.playwright?pathToFileURL(path.resolve(args.playwright)).href:'playwright');
const cases=JSON.parse(await fs.readFile(args.suite||new URL('./web-qa-cases.json',import.meta.url),'utf8'));
const jobs=Number(args.jobs||2);if(![1,2].includes(jobs))throw Error('Use one or two browser jobs.');
const chosen=(args.cases==='all'?cases.map(c=>c.id):args.cases.split(',')).map(id=>{const c=cases.find(c=>c.id===id);if(!c)throw Error('Unknown case '+id);return c;});
await fs.mkdir(args.out,{recursive:true});
const sizes={desktop:{width:900,height:900},mobile:{width:390,height:844}};
if(!Object.hasOwn(sizes,args.viewport))throw Error('Use --viewport desktop or mobile.');
const launchOptions=args['browser-executable']?{executablePath:args['browser-executable']}:{channel:'chrome'};
const browser=await chromium.launch({...launchOptions,headless:true});
async function exercise(c){
  const ctx=await browser.newContext({viewport:sizes[args.viewport],locale:'zh-CN',timezoneId:'Asia/Shanghai'});
  const page=await ctx.newPage();page.setDefaultTimeout(18000);
  const browserMap=[];
  page.on('response',async response=>{
    const url=new URL(response.url());
    if(!['/api/places/search','/api/places/detail','/api/places/ask','/api/routes'].includes(url.pathname))return;
    const body=url.pathname==='/api/places/ask'?null:await response.json().catch(()=>null);
    browserMap.push({at:new Date().toISOString(),path:url.pathname,params:Object.fromEntries(url.searchParams),
      status:response.status(),code:body?.code,ids:body?.candidates?.map(p=>p.provider_id)||[body?.place?.provider_id].filter(Boolean)});
  });
  // Observe the application's streamed response without changing the request or delaying UI rendering.
  await page.addInitScript(()=>{
    const fetchPage=window.fetch.bind(window);window.ticketAudit=[];
    window.fetch=async(...args)=>{
      const response=await fetchPage(...args);
      if(new URL(response.url).pathname==='/api/assistant'){
        const run={steps:[],time:new Date().toISOString()};window.ticketAudit.push(run);
        response.clone().text().then(body=>{
          for(const line of body.split('\n').filter(Boolean)){
            const event=JSON.parse(line);
            if(event.type==='progress')run.steps.push(event.label);
            if(event.type==='result'){const v=event.result;run.task=v.task;run.sources=(v.sources||[]).map(({id,label,url,kind})=>({id,label,url,kind}));run.evidence=v.evidence_summary;run.research=v.research_status?Object.fromEntries(Object.entries(v.research_status).filter(([k])=>k!=='articles')):null;run.writer=v.writer_trace;run.phases=v.phase_timings;run.observability=v.observability;run.routing=event.result?.routing;run.suppliers=event.result?.supplier_results?.map(({provider,tool,item_count,status,error,metrics})=>({provider,tool,item_count,status,code:error?.code,requests:metrics?.requests}));run.gaps=event.result?.evidence_summary?.gaps?.map(({topic,kind,reason})=>({topic,kind,reason}));run.blocks=event.result?.blocks?.map(b=>({type:b.type,provider:b.provider,places:b.places?.map(p=>p.name)}));}
            if(event.type==='error'){run.error=event.code||event.message;run.diagnostics=event.diagnostics;run.observability=event.observability;}
          }
          run.done=true;
        }).catch(()=>{});
      }
      return response;
    };
  });
  const rows=[];
  try{
    await page.goto(args.url,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'开始一份旅行'}).click();
    const form=page.locator('#new-trip-form');
    await form.locator('[name=city]').fill(c.city);
    await form.locator('[name=startDate]').fill(c.date);
    await form.locator('[name=endDate]').fill(c.endDate||c.date);
    await page.getByRole('button',{name:'创建行程'}).click();
    if(c.entry==='trip'){
      await page.getByRole('button',{name:'打开旅行助手',exact:true}).click();
      await page.locator('[data-chat-scope]').selectOption('trip');
    }else{
      if(!await page.locator('#search').isVisible())await page.getByRole('button',{name:/添加第一站|添加地点/}).first().click();
      await page.locator('#search').fill(c.name);
      await page.locator('#search-form button[type=submit]').click();
      const literal=page.getByRole('button',{name:c.name+'详情',exact:true}),prefixed=page.getByRole('button',{name:c.city+c.name+'详情',exact:true});
      const chosen=literal.or(prefixed);await chosen.first().waitFor();
      let match=await literal.count()?literal:prefixed;
      if(c.addressHint)match=match.filter({hasText:c.addressHint});
      await match.click();
      await page.locator('[data-open-chat]').first().click();
    }
    for(const [i,q] of c.questions.entries()){
      const input=page.locator('.chat-compose [name=question]');
      await input.fill(q);
      const sent=new Date().toISOString();const priorCount=await page.locator('.assistant-prose').count();
      await page.locator('.chat-compose button[type=submit]').click();
      console.log(c.id,'sent',i+1);
      await page.waitForFunction(count=>
        (document.querySelectorAll('.place-chat-message.assistant').length>count||document.querySelector('[data-chat-retry]'))&&
        !!document.querySelector('.chat-compose button[type=submit]')&&!document.querySelector('[data-chat-stop]'),
        priorCount,{timeout:190000});
      console.log(c.id,'UI settled',i+1);
      await page.waitForFunction(n=>window.ticketAudit[n]?.done,i,{timeout:3500}).catch(()=>{});
      const result=await page.evaluate(n=>window.ticketAudit[n]||{},i);
      const article=page.locator('.assistant-prose').last();
      const hasAnswer=await page.locator('.assistant-prose').count()>priorCount&&await article.isVisible();
      const links=hasAnswer?await article.locator('a[href]').evaluateAll(a=>a.map(e=>({title:e.getAttribute('aria-label')||e.textContent,href:e.href}))):[];
      const name=c.id+'-'+(i+1);
      await page.screenshot({path:path.join(args.out,name+'.png'),timeout:12000});
      if(hasAnswer)await article.screenshot({path:path.join(args.out,name+'-answer.png'),timeout:8000}).catch(()=>{});
      const row={case:c.id,sent,settled:new Date().toISOString(),timing:result.observability?.timing,elapsed_ms:result.observability?.elapsed_ms,task:result.task,evidence:result.evidence,research:result.research,writer:result.writer,phases:result.phases,sources:result.sources,question:q,date:c.date,trip_end:c.endDate||c.date,viewport:sizes[args.viewport],scope:await page.locator('.chat-head h2').innerText(),text:hasAnswer?await article.innerText():'',links,steps:result.steps||[],suppliers:result.suppliers,routing:result.routing,gaps:result.gaps,blocks:result.blocks,diagnostics:result.diagnostics,usage:result.observability?.usage,route:result.observability?.route,trace:result.observability?.trace?.filter(e=>e.phase==='web_evidence'||e.stage||e.provider||e.tool||e.role),error:result.error||result.code||(!hasAnswer?(await page.locator('.place-chat-status').innerText()).trim()||'no_answer':null)};
      row.ui_map=browserMap.splice(0);row.destinations=[];
      const unique=new Map(links.map((link,index)=>[link.href,index]));
      for(const [href,index] of unique){
        let site;
        try{
          const [opened]=await Promise.all([page.waitForEvent('popup',{timeout:6000}),article.locator('a[href]').nth(index).click({timeout:4000})]);
          site=opened;
          await site.waitForURL(u=>u.protocol==='https:',{waitUntil:'commit',timeout:6000});
          const title=await site.locator('title').textContent({timeout:4000});
          row.destinations.push({href,destination:site.url(),title});
        }catch(error){row.destinations.push({href,error:error.message.split('\n')[0]});}
        finally{await site?.close().catch(()=>{});}
      }
      row.clicked=row.destinations[0];
      rows.push(row);await fs.writeFile(path.join(args.out,c.id+'.json'),JSON.stringify(rows,null,2));
      console.log(c.id,i+1,row.text.length,'chars',links.length,'links',row.error||'ok');
    }
  }catch(e){await page.screenshot({path:path.join(args.out,c.id+'-error.png')}).catch(()=>{});rows.push({case:c.id,ui_map:browserMap,stage:'browser_interaction',completed_turns:rows.length,error:e.message,visible:(await page.locator('body').innerText().catch(()=>'')).slice(-1000)});await fs.writeFile(path.join(args.out,c.id+'.json'),JSON.stringify(rows,null,2));console.log(c.id,'UI ERROR',e.message.slice(0,215));}
  finally{await ctx.close();}
}
try{for(let i=0;i<chosen.length;i+=jobs)await Promise.all(chosen.slice(i,i+jobs).map(exercise));}finally{await browser.close();}
