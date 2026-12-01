// An injected Playwright Chromium instance lets a local server or private service use the same read-only action.
import {readBookingOffer} from './public-offer.mjs';
import {promisify} from 'node:util';
import {gunzip,inflate,brotliDecompress} from 'node:zlib';
import {lookup} from 'node:dns/promises';
import {isIP,BlockList} from 'node:net';
import {request as httpsRequest} from 'node:https';

const network=new BlockList();
for(const [address,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]])network.addSubnet(address,bits);
function publicURL(value){const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&u.hostname.includes('.')&&!isIP(u.hostname)&&!/(^|\.)(localhost|local|internal|test)$/.test(u.hostname);}
const byteLimit=4*1024*1024;
const decode={gzip:promisify(gunzip),deflate:promisify(inflate),br:promisify(brotliDecompress)};
export async function decodedResponse(response){
  const encoding=(response.headers['content-encoding']||'identity').toLowerCase();
  if(response.body.length>byteLimit)throw Error('response_limit');
  if(encoding==='identity')return response;
  if(!Object.hasOwn(decode,encoding))throw Error('unsupported_encoding');
  // Chromium's intercepted response expects decoded bytes. Some CDNs compress even when asked for identity.
  const body=await decode[encoding](response.body,{maxOutputLength:byteLimit});
  const headers={...response.headers};delete headers['content-encoding'];
  return {...response,headers,body};
}
async function proxyRead(route,signal){
  const req=route.request(),url=req.url();
  if(req.method()!=='GET'||!publicURL(url)||signal.aborted)return route.abort();
  // Pin the validated IPv4 address for this connection. The browser has no cookie jar from the user's browser.
  const u=new URL(url),addresses=await lookup(u.hostname,{family:4,all:true});
  if(!addresses.length||addresses.some(r=>network.check(r.address,'ipv4')))return route.abort();
  const ip=addresses[0].address;
  const data=await new Promise((ok,fail)=>{
    const request=httpsRequest(u,{agent:false,signal,lookup:(_h,opts,cb)=>opts?.all?cb(null,[{address:ip,family:4}]):cb(null,ip,4),
      headers:{'user-agent':req.headers()['user-agent']||'Mozilla/5.0','accept':req.headers().accept||'*/*','accept-language':'zh-CN,zh;q=0.9','accept-encoding':'identity'}},response=>{
      const chunks=[];let length=0;
      response.on('data',chunk=>{length+=chunk.length;if(length>byteLimit){response.destroy(Error('response_limit'));return;}chunks.push(chunk);});
      response.on('error',fail);response.on('end',()=>{
        const headers={};for(const key of ['content-type','content-encoding','location','access-control-allow-origin','content-security-policy'])if(typeof response.headers[key]==='string')headers[key]=response.headers[key];
        ok({status:response.statusCode,headers,body:Buffer.concat(chunks)});
      });
    });request.on('error',fail);request.end();
  });
  return route.fulfill(await decodedResponse(data));
}
export async function selectPublicDate(page,task,{signal}) {
  const empty=status=>({status,evidence:[]});
  await page.goto(task.url,{waitUntil:'commit',timeout:7000});
  await page.locator('body').waitFor({timeout:3500});
  const identity=await page.locator('body').innerText({timeout:1500});
  if(!(await page.title()+' '+identity.slice(0,1600)).normalize('NFKC').includes(task.name.normalize('NFKC')))return empty('calendar_entity_unverified');
  if(new URL(page.url()).hostname==='www.klook.cn'){
    const rows=await readBookingOffer(page,task,signal);
    if(rows.length)return {status:'date_quote_observed',evidence:rows};
  }
  const dayForms=[task.date,task.date.replaceAll('-','/'),task.date.replace(/^(\d+)-(\d+)-(\d+)$/,(_m,y,m,d)=>y+'年'+Number(m)+'月'+Number(d)+'日')];
  // Match a full unambiguous date on a date control, independently of any ticket button.
  const control=page.locator('[data-date], [data-day], [role=gridcell], [role=option], button, [aria-label], input[type=radio]');
  const index=await control.evaluateAll((nodes,forms)=>nodes.findIndex(node=>{
    const values=['data-date','data-day','aria-label','title','value'].map(k=>node.getAttribute(k)||'');
    values.push((node.innerText||'').trim());
    return node.getClientRects().length>0&&!node.disabled&&node.getAttribute('aria-disabled')!=='true'&&
      !/预订|购买|支付|提交|加入购物车|立即购|确认订单/.test(values.join(' '))&&values.some(s=>forms.some(date=>s===date||s.startsWith(date+' ')));
  }),dayForms);
  if(index<0)return empty('public_date_control_missing');
  signal.throwIfAborted();await control.nth(index).click({timeout:2200});
  const args={forms:dayForms,entity:task.name};
  const extract=({forms,entity})=>{
    const visible=node=>node.getClientRects().length>0;
    const selection=[...document.querySelectorAll('[aria-selected=true], [aria-pressed=true], [aria-checked=true], input:checked, option:checked, input[type=date]')].some(n=>
      ['data-date','data-day','aria-label','title','value'].map(k=>n.getAttribute(k)||'').concat(n.value||'',n.innerText||'').some(s=>forms.some(f=>s===f||s.startsWith(f+' '))));
    if(!selection)return [];
    const result=[];
    for(const n of document.querySelectorAll('tr,li,article,[data-product-id],[itemtype*="Product"],[role=row]')){
      if(!visible(n))continue;
      const text=(n.innerText||'').trim();if(!text||text.length>500||!forms.some(f=>text.includes(f)))continue;
      const amount=text.match(/(?:¥|￥|HK\$|HKD)\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:元|港元)/g)||[];
      if(amount.length!==1||!/门票|入园|入场|成人票|标准票|儿童票|家庭票|普通座/.test(text))continue;
      const title=n.querySelector('th,[itemprop=name],h2,h3,h4,[data-product-name]')?.textContent?.trim()||text.split(/\n/).find(s=>/票|入场|入园|普通座/.test(s));
      if(title&&title.length<=100){
        // Status belongs to the same selected offer, never an adjacent product or page-wide button.
        const status=text.match(/已售罄|已售完|尚未开售|未开售|可预订|可预定|有余票/g)||[];
        const kinds=new Set(status.map(s=>/售罄|售完/.test(s)?'sold_out':/未开售/.test(s)?'not_on_sale':'available'));
        result.push({text,product_name:title,entity_name:entity,sale_status:kinds.size===1?[...kinds][0]:'not_checked'});
      }
    }
    return result;
  };
  const end=Date.now()+2400;
  let rows=await page.evaluate(extract,args);
  while(!rows.length&&Date.now()<end&&!signal.aborted){
    await page.waitForTimeout(150);
    rows=await page.evaluate(extract,args);
  }
  return {status:rows.length?'date_quote_observed':'selected_date_without_bound_price',evidence:rows.map(row=>({...row,selected_date:task.date}))};
}
export function publicCalendarReader(browser){
  return async(task,{signal})=>{
    if(!publicURL(task.url))return {status:'invalid_target',evidence:[]};
    const ctx=await browser.newContext({locale:'zh-CN',acceptDownloads:false,serviceWorkers:'block'});
    const stop=()=>{void ctx.close().catch(()=>{});};signal.addEventListener('abort',stop,{once:true});
    try{
      await ctx.route('**/*',route=>proxyRead(route,signal).catch(()=>route.abort().catch(()=>{})));
      if(ctx.routeWebSocket)await ctx.routeWebSocket('**/*',socket=>socket.close());
      return await selectPublicDate(await ctx.newPage(),task,{signal});
    }finally{signal.removeEventListener('abort',stop);await ctx.close().catch(()=>{});}
  };
}
// Private service-binding entry. An operator supplies the isolated browser instance.
export async function handleCalendarRequest(request,browser){
  if(request.method!=='POST'||new URL(request.url).pathname!=='/select-date')return new Response(null,{status:404});
  let task;try{task=await request.json();}catch{return new Response(null,{status:400});}
  if(!task||typeof task.url!=='string'||task.url.length>2000||typeof task.name!=='string'||!task.name||task.name.length>150||!/^20\d\d-\d\d-\d\d$/.test(task.date))return new Response(null,{status:400});
  try{
    return Response.json(await publicCalendarReader(browser)(task,{signal:AbortSignal.any([request.signal,AbortSignal.timeout(12000)])}));
  }catch{return Response.json({status:'browser_unavailable',evidence:[]});}
}
