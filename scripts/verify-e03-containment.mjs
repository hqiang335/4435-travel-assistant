import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {get_place_details} from '../lib/place-service.mjs';
import {amapFetch} from '../lib/amap-fetch.mjs';
import {containmentEvidence} from '../public/demo/place-containment.js';
try{process.loadEnvFile('.env.local');}catch{}
const dir='docs/verification/e03/feedback2',places={},samples=[];
const ids=[['成都','B0FFF6X49V'],['成都','B0FFFVUIQJ'],['成都','B0FFGHAK5B'],['成都','B0FFGCX7RS'],['成都','B001C7X8QA'],['成都','B0FFH4YYGC'],['成都','B001C8O6WT'],['成都','B001C7YCM4'],['成都','B0FFIRBEZX'],['成都','B001C00869'],['杭州','B023B09LTB'],['杭州','B023B188H6'],['杭州','B023B0ADUR'],['北京','B000A7O1CU'],['北京','B000A7J3H1']];
for(const [city,id] of ids){
 const response=await get_place_details({city,provider_id:id},process.env,async(url,options)=>{
  const r=await amapFetch(url,options);samples.push({path:new URL(url).pathname,city,id,body:await r.clone().json()});return r;
 });assert.equal(response.ok,true,id+': '+response.message);places[id]=response.place;
}
const pairs=[['太古里／方所','B0FFF6X49V','B0FFGHAK5B',true],['太古里／Apple','B0FFF6X49V','B0FFGCX7RS',true],['人民公园／鹤鸣','B001C7X8QA','B0FFH4YYGC',true],['人民公园／钟水饺','B001C7X8QA','B001C8O6WT',true],['宽窄巷子／三联书店','B001C7YCM4','B0FFIRBEZX',true],['杭州植物园／山外山','B023B09LTB','B023B188H6',true],['颐和园／博物馆','B000A7O1CU','B000A7J3H1',true],['太古里附近的大慈寺保持独立','B0FFF6X49V','B001C00869',false],['植物园牌匾旁的另一餐厅保持独立','B023B09LTB','B023B0ADUR',false],['跨城不归组','B001C7X8QA','B023B188H6',false]];
const results=pairs.map(([name,parent,child,expected])=>{const evidence=containmentEvidence(places[child],places[parent],places);return {name,parent,child,expected,actual:!!evidence,evidence};});
await mkdir(dir,{recursive:true});await writeFile(dir+'/places.json',JSON.stringify(places,null,2));await writeFile(dir+'/samples.json',JSON.stringify(samples,null,2));await writeFile(dir+'/containment-results.json',JSON.stringify({at:new Date().toISOString(),real_amap:true,results},null,2));
for(const r of results)assert.equal(r.actual,r.expected,r.name);
console.log('Live containment samples passed: '+results.length);
