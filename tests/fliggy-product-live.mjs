// Opt-in live public page data. Product links were observed in the baseline,
// not invented by the runtime. No login, purchases or fixed expected fares.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {readFliggyProductPage} from '../lib/fliggy-product-page.mjs';
if(!process.argv.includes('--live')){console.log('Pass --live to read public product calendars.');process.exit(0);}
const cases=[
  {city:'广州',name:'长隆野生动物世界',id:'544180981211'},
  {city:'苏州',name:'拙政园',id:'952370561933'},
  {city:'乐山',name:'乐山大佛',id:'550996044004'},
  {city:'深圳',name:'深圳世界之窗',id:'39380616775'},
  {city:'北京',name:'故宫博物院',id:'611001558982'},
  {city:'西安',name:'华清宫',id:'588766040381',question:'华清宫和长恨歌门票价格'},
];
const root=resolve('evidence/assistant-recovery/generalization-2026-12-02/product-calendars');await mkdir(root,{recursive:true});
const records=[];
for(const place of cases)for(const date of ['2026-12-03','2026-12-05']){
  const url='https://traveldetail.fliggy.com/item.htm?id='+place.id,events=[],started=Date.now();
  const row={place,date,url,mode:'live_anonymous_public_product_data',checked_at:new Date().toISOString()};
  try{row.document=await readFliggyProductPage(url,place,date,{question:place.question,signal:AbortSignal.timeout(15000),onEvent:e=>events.push(e)});row.status=row.document?.fliggy_evidence.length?'observed':row.document?.product_reading||'not_readable';}
  catch(error){row.status='unavailable';row.error=error.message;}
  Object.assign(row,{events,elapsed_ms:Date.now()-started});records.push(row);
  await writeFile(resolve(root,'results.json'),JSON.stringify(records,null,2)+'\n');
  console.log(JSON.stringify({name:place.name,date,status:row.status,rows:row.document?.fliggy_evidence.length,ms:row.elapsed_ms,error:row.error}));
}
