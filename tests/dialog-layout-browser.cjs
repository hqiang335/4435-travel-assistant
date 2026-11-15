const {chromium}=require(process.env.PLAYWRIGHT_MODULE_PATH||'playwright');
const fs=require('node:fs');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/mobile-workspace/dialog-feedback';
(async()=>{
 const {checkDialog}=await import('./dialog-layout-scenarios.mjs');
 fs.mkdirSync(dir,{recursive:true});const browser=await chromium.launch({channel:'chrome',headless:true}),results=[];
 try{
  for(const [width,height] of [[390,750],[320,568],[390,440],[844,390]])for(const scenario of ['new','expanded','notice','time','expense','more','create']){
   const ctx=await browser.newContext({viewport:{width,height},locale:'zh-CN',isMobile:width<500,hasTouch:true,serviceWorkers:'block'});
   const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base);const result=await p.evaluate(checkDialog,{scenario});
   if(errors.length)throw Error(errors.join('\n'));
   if(width===390&&height===750||width===320&&scenario==='expanded')await p.screenshot({path:`${dir}/chrome-${width}-${height}-${scenario}.png`});
   results.push({...result,errors});await ctx.close();console.log(`PASS Chromium ${width}x${height} ${scenario}`);
  }
  fs.writeFileSync(dir+'/chromium-results.json',JSON.stringify({base,engine:'Chromium',results},null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
