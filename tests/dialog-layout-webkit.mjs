// Native macOS WebKit regression, not an iOS simulator or a physical-phone test.
// Requires Xcode Command Line Tools and permission to access WindowServer.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkDialog } from './dialog-layout-scenarios.mjs';

if (process.platform !== 'darwin') throw Error('This check requires macOS WKWebView.');
const base=process.env.DEMO_URL||'http://127.0.0.1:4197';
const dir=process.env.EVIDENCE_DIR||'docs/verification/mobile-workspace/dialog-feedback';
const work='work/dialog-webkit';
fs.mkdirSync(work,{recursive:true});fs.mkdirSync(dir,{recursive:true});
execFileSync('swiftc',['-module-cache-path',path.resolve(work,'module-cache'),
  'tests/dialog-layout-webkit.swift','-o',path.resolve(work,'harness')],{stdio:'inherit'});
const cases=[...['new','expanded','notice','time','expense','more','create'].map(s=>[390,750,s]),
  [320,568,'expanded'],[390,440,'new'],[844,390,'time']];
const results=[];
for(const [width,height,scenario] of cases){
  const script=path.resolve(work,`${scenario}.js`),output=path.resolve(dir,`webkit-${width}-${height}-${scenario}`);
  fs.writeFileSync(script,`return JSON.stringify(await (${checkDialog.toString()})({scenario:${JSON.stringify(scenario)}}));`);
  execFileSync(path.resolve(work,'harness'),[base,script,output,String(width),String(height)],{timeout:55000,stdio:['ignore','pipe','inherit']});
  results.push(JSON.parse(fs.readFileSync(output+'.json','utf8')));
  console.log(`PASS native WebKit ${width}x${height} ${scenario}`);
}
fs.writeFileSync(path.join(dir,'webkit-results.json'),JSON.stringify({base,engine:'macOS WKWebView',physicalPhoneVerified:false,results},null,2));
