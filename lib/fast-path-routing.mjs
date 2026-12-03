// 快路路由表（单入口、单份实现）：
// 简单事实题——联系方式 / 单店营业时间 / 多地点营业时间——直接读已取得的
// 地图事实确定性作答，不进入研究管线。normalizeTravelPlan 与
// runTravelConversation 共用，避免双轨各写一份。
import {resolve_places} from './place-service.mjs';
import {amapPlaceUrl} from './place-content.mjs';
import {fieldReply} from './assistant-fast-path.mjs';

// 单店：联系方式 / 营业时间（需要 selected 已解析）。
export function selectedFieldFastReply(input,selected){
  if(!selected)return null;
  const reply=(text,extra={})=>({text,sources:[{id:'amap-place',label:selected.name+' · 高德地图',url:amapPlaceUrl(selected.provider_id),checked_at:selected.source?.fetched_at}],...extra});
  const contact=fieldReply(input.question,selected);
  if(contact)return reply(contact);
  const opening=/开放时间|营业时间|营业到几点|几点(?:开门|关门|闭馆|开放|打烊)|什么时候(?:开放|开门|关门|打烊)/.test(input.question);
  if(opening){
    const raw=selected.opening_today||selected.opening_week;
    const segments=raw?[...new Set(String(raw).match(/\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/g)||[])]:[];
    if(segments.length){
      const hours=segments.join('、');
      return reply(`**${selected.name}** 在高德地图标注的营业时间为 **${hours}**（${selected.opening_today?'今天':'常规'}·平台信息，非门店当天公告）${selected.phone?`；电话 ${selected.phone}`:''}。出发前如有临时调整，以门店当天公告为准。[amap-place]`);
    }
  }
  return null;
}

// 多地点营业时间（"核实 A、B 和 C 的营业时间"）：逐个直读高德详情一次答完。
// 返回完整 answer 或 null（不匹配/没取到就照常走研究）。
export async function multiVenueOpeningAnswer(input,env,options,run,detail){
  // 票价/价格/预约类问题不是营业时间快路，避免把"学生票、成人票"拆成地点名。
  if(/票|多少钱|价格|票价|钱|预约|购票/.test(input.question))return null;
  const head=(input.question.split(/的?(?:营业时间|开放时间)/)[0]||'').replace(/^(?:帮我|请|麻烦|劳驾)?(?:核实|查|看看|确认)/,'');
  const clean=n=>n.replace(/这?(?:两|三|四|五)?处(?:的)?(?:今天|当日)?$/,'').replace(/今天|当日|分别是多少|分别是多少$/,'').trim();
  const names=[...new Set(head.split(/[、，,和及与]/).map(clean).filter(s=>s.length>=2&&s.length<=40&&!/票|钱|价|月\d+日|^\d/.test(s)))];
  if(!(names.length>1&&names.length<=4))return null;
  const rows=[];
  for(const name of names){
    try{
      const found=await resolve_places({city:input.trip.city,text:name},env,options.providerFetch);
      const bare=name.replace(/[（(].*$/,'');
      const exact=(found.candidates||[]).find(p=>[p.name,name].some(n=>n.replace(/[（(].*$/,'').normalize('NFKC')===bare.normalize('NFKC')));
      const place=exact?await detail(exact.provider_id):null;
      const rawHours=place?.opening_today||place?.opening_week;
      const segments=/全天|24小时/.test(String(rawHours||''))?['全天开放']:
        rawHours?[...new Set(String(rawHours).match(/\d{1,2}:\d{2}\s*[-–~至]\s*\d{1,2}:\d{2}/g)||[])]:[];
      rows.push({name,segments,phone:place?.phone,provider_id:place?.provider_id});
    }catch{run.signal.throwIfAborted();rows.push({name,segments:[]});}
  }
  if(!rows.some(r=>r.segments.length))return null;
  const lines=rows.map(r=>'- **'+r.name+'**：'+(r.segments.length?r.segments.join('、')+(r.phone?'；电话 '+r.phone:'')+'。':'本轮资料未收录，建议直接联系门店确认。'));
  const text=lines.join('\n')+'\n\n以上为高德平台信息（非门店当天公告），出发前如有临时调整以门店当天公示为准。';
  const sources=rows.filter(r=>r.provider_id).map(r=>({id:'amap-'+r.provider_id,label:r.name+' · 高德地图',url:amapPlaceUrl(r.provider_id)}));
  run.setRoute('fast:place_fields');
  return {text,sources};
}
