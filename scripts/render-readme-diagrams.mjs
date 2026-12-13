// Developer-only renderer. No package is added to the application or shipped to browsers.
import {readFile,writeFile,mkdir,rm,copyFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {parseArgs} from 'node:util';
import {resolve,join} from 'node:path';

const {values} = parseArgs({options:{bundle:{type:'string'},url:{type:'string',default:'http://127.0.0.1:48624'},session:{type:'string',default:'readme-diagrams'},out:{type:'string',default:'evidence/assistant-recovery/workspace-polish-2026-12-02'}}});
if(!values.bundle)throw Error('Pass --bundle /path/to/mermaid.min.js from Mermaid 11.4.1.');
const origin = new URL(values.url);
if(!['127.0.0.1','localhost','[::1]'].includes(origin.hostname))throw Error('Render only on a local preview.');
const exec = promisify(execFile), browser = async(...args)=>(await exec('agent-browser',['--session',values.session,...args],{maxBuffer:16*1024*1024,timeout:30000})).stdout;
const evaluate = async code=>JSON.parse(await browser('eval','-b',Buffer.from(code).toString('base64')));
const stem='manxing-diagram-qa-'+process.pid, publicDir=resolve('public'), diagramDir=resolve('docs/architecture/current');
const js=join(publicDir,stem+'.js'), html=join(publicDir,stem+'.html');
const names=['system-report','system','conversation-report','conversation','acceptance-report','acceptance'];
const escape = s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
await mkdir(values.out,{recursive:true});
try {
  await copyFile(values.bundle,js);
  const source=await Promise.all(names.map(name=>readFile(join(diagramDir,name+'.mmd'),'utf8')));
  await writeFile(html,`<!doctype html><meta charset="utf-8"><title>慢行当前架构图</title><style>body{margin:24px;background:white;font-family:"PingFang SC",sans-serif}.mermaid{margin:0 auto;text-align:center;max-width:1400px}svg{max-height:950px}</style>${source.map((s,i)=>'<pre class="mermaid" id="diagram-'+i+'">'+escape(s)+'</pre>').join('')}<script src="/${stem}.js"></script><script>mermaid.initialize({startOnLoad:false,htmlLabels:false,securityLevel:'strict',theme:'base',deterministicIds:true,deterministicIDSeed:'manxing-current',fontFamily:'PingFang SC, sans-serif',flowchart:{htmlLabels:false},themeVariables:{fontSize:'16px',primaryColor:'#f1f5ed',primaryTextColor:'#244b3c',primaryBorderColor:'#809680',lineColor:'#536f5b',secondaryColor:'#faf8f0',tertiaryColor:'#ffffff'}});document.fonts.ready.then(()=>mermaid.run()).then(()=>window.__diagramReady=true).catch(e=>window.__diagramError=e.message);</script>`);
  await browser('set','viewport','1440','1000');
  await browser('open',new URL('/'+stem+'.html',origin).href);
  let ready=false;
  for(let i=0;i<40;i++){
    const state=await evaluate('({ready:window.__diagramReady,error:window.__diagramError})');
    if(state.error)throw Error(state.error);
    if(state.ready){ready=true;break;}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(!ready)throw Error('Diagram render did not complete.');
  const svgs=await evaluate('Array.from(document.querySelectorAll(".mermaid svg")).map(svg=>svg.outerHTML)');
  if(svgs.length!==names.length)throw Error(`Expected ${names.length} diagrams; received ${svgs.length}`);
  if(svgs.some(s=>s.includes('<foreignObject'))){await writeFile(resolve(values.out,'diagram-debug.svg'),svgs.find(s=>s.includes('<foreignObject')));throw Error('Expected SVG text labels; inspect diagram-debug.svg');}
  for(const [i,name] of names.entries()){
    await writeFile(join(diagramDir,name+'.svg'),svgs[i]+'\n');
    await evaluate(`(()=>{document.querySelectorAll('.mermaid').forEach((el,i)=>{el.style.display=i===${i}?'block':'none'});return true})()`);
    await browser('screenshot',resolve(values.out,'diagram-'+name+'.png'));
  }
  console.log(JSON.stringify({rendered:names,format:'Mermaid 11.4.1, SVG text labels, local Chrome',output:diagramDir}));
} finally {
  await Promise.all([rm(js,{force:true}),rm(html,{force:true})]);
  await browser('close').catch(()=>{});
}
