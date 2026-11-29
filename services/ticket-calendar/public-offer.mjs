// Interpret a public booking calendar only when the selected package, adult SKU, currency and date agree.
export function publicAdultOffer(body,{activity,sku,date,entity,packageLabel,currency}) {
  const result=body?.success&&body.result;
  if(!result||currency!=='CNY'||!/^¥\s*[\d,.]+$/.test(result.selling_price||''))return [];
  const adult=result.units?.find(unit=>String(unit.activity_id)===activity&&String(unit.sku_id)===sku&&
    unit.package_id===result.package_id&&unit.publish_status===1&&/^(?:成人|成人票|Adult)$/i.test(unit.price_name));
  const day=result.schedules?.find(day=>day.date===date);
  if(!adult||!day||day.is_presale!==false)return [];
  const slots=day.time_slots||[];
  if(!slots.length||slots.some(s=>s.package_id!==adult.package_id||!Number.isInteger(s.stock)||s.stock<0))return [];
  const fare=Number(day.selling_price);
  if(!Number.isFinite(fare)||fare<=0||slots.some(s=>Number(s.selling_price)!==fare)||Number(adult.selling_price)!==fare)return [];
  const available=slots.some(s=>s.stock>0),label=packageLabel+' · 成人票';
  return [{entity_name:entity,selected_date:date,product_name:label,currency:'CNY',sale_status:available?'available':'sold_out',
    text:label+' '+date+' '+fare+'元 '+(available?'可预订':'已售罄')}];
}

export async function readBookingOffer(page,task,signal){
  const url=new URL(page.url());
  const activity=/^\/zh-CN\/activity\/(\d+)-/i.exec(url.pathname)?.[1];
  if(url.hostname!=='www.klook.cn'||!activity||!/成人/.test(task.question))return [];
  const buttons=page.getByRole('button',{name:'选择',exact:true});
  await buttons.first().waitFor({timeout:5500}).catch(()=>{});
  const cards=await buttons.evaluateAll(nodes=>nodes.map((button,index)=>{
    for(let el=button.parentElement;el&&el!==document.body;el=el.parentElement){
      if([...el.querySelectorAll('button')].filter(b=>b.innerText.trim()==='选择').length>1)break;
      const label=(el.innerText||'').split('\n').map(x=>x.trim()).find(x=>/^(常规门票|标准门票|一日门票|1日门票|普通门票)([（(].{1,25}[）)])?$/.test(x));
      if(label)return {index,label};
    }
    return null;
  }).filter(Boolean));
  if(cards.length!==1)return [];
  const observed=page.waitForResponse(resp=>{
    const u=new URL(resp.url());
    return u.hostname===url.hostname&&u.pathname.endsWith('/get_schedules_and_units')&&resp.ok()&&resp.request().method()==='GET';
  },{timeout:4200}).catch(()=>null);
  signal.throwIfAborted();await buttons.nth(cards[0].index).click({timeout:1800});
  const response=await observed;if(!response)return [];
  const params=new URL(response.url()).searchParams;
  const body=await response.json();
  if(String(body?.result?.package_id)!==params.get('package_id'))return [];
  return publicAdultOffer(body,{activity,sku:params.get('best_sku_id'),date:task.date,entity:task.name,packageLabel:cards[0].label,currency:params.get('k_currency')});
}

