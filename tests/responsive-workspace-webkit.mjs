import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {checkDialog} from './dialog-layout-scenarios.mjs';
const base=process.env.DEMO_URL||'http://127.0.0.1:4197',dir='docs/verification/mobile-workspace/responsive',work='work/dialog-webkit';
const records=JSON.parse(fs.readFileSync(dir+'/places.json'));
fs.mkdirSync(work,{recursive:true});fs.mkdirSync(dir,{recursive:true});
execFileSync('swiftc',['-module-cache-path',path.resolve(work,'module-cache'),'tests/dialog-layout-webkit.swift','-o',path.resolve(work,'harness')]);
const results=[];
for(const [width,height,scenario] of [[390,750,'new'],[320,568,'expanded'],[390,440,'new'],[844,390,'expanded'],[390,750,'keyboard'],[320,568,'keyboard']]){
 const script=path.resolve(work,`responsive-${scenario}.js`),output=path.resolve(dir,`webkit-${width}-${height}-${scenario}`);
 const code=scenario==='keyboard'?`
 const wait=async fn=>{for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,80));}throw Error('waiting for UI');};
 const realFetch=window.fetch;
 window.fetch=(url,options)=>{const u=new URL(String(url),location.href);if(u.pathname==='/api/places/detail')return Promise.resolve(new Response(JSON.stringify({ok:true,place:records[u.searchParams.get('id')]}),{headers:{'Content-Type':'application/json'}}));return realFetch(url,options);};
 await wait(()=>document.querySelector('[data-action="new"]'));document.querySelector('[data-action="new"]').click();document.querySelector('#new-trip-form [name=city]').value='成都';document.querySelector('[form="new-trip-form"]').click();
 await wait(()=>document.querySelector('.app-shell'));await wait(()=>!document.querySelector('.assistant-bubble').hidden);
 document.querySelector('.assistant-bubble').click();await wait(()=>document.querySelector('.chat-compose input'));
 const input=document.querySelector('.chat-compose input');input.value='鹤鸣茶社之后怎么走';input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();
 const vp=new EventTarget();Object.assign(vp,{height:300,offsetTop:60,width:innerWidth,offsetLeft:0,scale:1});Object.defineProperty(window,'visualViewport',{configurable:true,value:vp});window.dispatchEvent(new Event('resize'));
 await new Promise(r=>setTimeout(r,280));
 const chat=document.querySelector('.travel-chat'),r=chat.getBoundingClientRect(),c=document.querySelector('.chat-compose').getBoundingClientRect(),messages=document.querySelector('.chat-scroll');
 if(Math.abs(r.top-60)>1||Math.abs(r.height-300)>1||c.bottom>r.bottom+1||messages.clientHeight<40||!document.querySelector('#app').inert||getComputedStyle(document.querySelector('#app')).visibility!=='hidden')throw Error('Keyboard viewport contract failed');
 return JSON.stringify({scenario:'keyboard',viewport:{width:innerWidth,height:innerHeight},chat:{top:r.top,height:r.height,bottom:r.bottom},composer:{top:c.top,bottom:c.bottom},messagesHeight:messages.clientHeight,backgroundHidden:true,physicalKeyboardVerified:false,passed:true});
 `:`return JSON.stringify(await (${checkDialog.toString()})({scenario:${JSON.stringify(scenario)}}));`;
 fs.writeFileSync(script,`const records=${JSON.stringify(records)};\n${code}`);
 execFileSync(path.resolve(work,'harness'),[base,script,output,String(width),String(height)],{timeout:55000,stdio:['ignore','pipe','inherit']});
 results.push(JSON.parse(fs.readFileSync(output+'.json','utf8')));console.log(`PASS WKWebView ${width}x${height} ${scenario}`);
}
fs.writeFileSync(dir+'/webkit-results.json',JSON.stringify({base,engine:'macOS WKWebView',physicalKeyboardVerified:false,results},null,2));
