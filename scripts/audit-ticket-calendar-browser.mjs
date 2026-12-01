import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [moduleName,executablePath]=process.argv.slice(2);
if(!moduleName||!executablePath)throw Error('Pass a Playwright module path and Chromium executable path');
const {chromium}=await import(pathToFileURL(resolve(moduleName)));
import {selectPublicDate} from '../services/ticket-calendar/reader.mjs';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath,headless:true});
try{
const page=await browser.newPage();let purchases=0;
await page.route('**/*',r=>r.fulfill({contentType:'text/html; charset=utf-8',body:'<title>演示艺术园</title><h1>演示艺术园</h1><button data-date="2026-12-03" onclick="this.setAttribute(\'aria-selected\',\'true\');document.querySelector(\'article\').hidden=false">2026-12-03</button><article hidden><h2>成人票</h2>游玩日期 2026-12-03　30元</article><button onclick="fetch(\'/purchase\')">立即支付</button>'}));
page.on('request',r=>{if(r.url().includes('/purchase'))purchases++;});
const task={url:'https://tickets.example.org/demo',name:'演示艺术园',date:'2026-12-03'};
const yes=await selectPublicDate(page,task,{signal:AbortSignal.timeout(8000)});assert.equal(yes.evidence[0].selected_date,task.date);
const no=await selectPublicDate(page,{...task,date:'2026-12-05'},{signal:AbortSignal.timeout(8000)});assert.equal(no.status,'public_date_control_missing');assert.equal(purchases,0);
console.log(JSON.stringify({fixture:'local intercepted HTML',date_selection:yes.status,missing_day:no.status,purchase_requests:purchases}));
}finally{await browser.close()}
