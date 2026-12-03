import {z} from 'zod';
const id=z.string().regex(/^[a-z0-9]{5,32}$/i).describe('真实地点 provider_id（find_place 返回），不是地点名称或带 amap- 前缀的活动 ID');
export const discussionPlanSchema=z.object({
  day:z.number().int().min(1).max(14),
  anchor_id:id.optional(),
  schedule:z.array(z.object({start:z.number().int().nonnegative().max(1439),end:z.number().int().max(1440),
    name:z.string().max(120).optional(),place_id:id.optional(),meal:z.enum(['lunch','dinner']).optional(),
    options:z.array(z.object({place_id:id,name:z.string().max(120)})).max(3).optional()})).max(14).optional(),
  unmapped:z.array(z.string().max(120)).max(14).optional(),
  visits:z.array(z.object({place_id:id,name:z.string().min(1).max(120),minutes:z.number().int().min(15).max(720)})).min(1).max(12),
  meals:z.array(z.object({meal:z.enum(['lunch','dinner']),minutes:z.number().int().min(15).max(180),after_place_id:id})).max(2),
});

export function validateDiscussionPlan(plan,known) {
  for(const visit of plan.visits)if(!known(visit.place_id))throw Error('讨论草案中的地点还没有核对，请先 find_place，或明确说明只提供未定位的资料建议。');
  const ids=plan.visits.map(v=>v.place_id);
  if(new Set(ids).size!==ids.length)throw Error('讨论草案重复安排了同一地点，请选定一条主路线。');
  for(const meal of plan.meals)if(!ids.includes(meal.after_place_id))throw Error('餐段需要连接草案中的实际站点。');
  if(new Set(plan.meals.map(m=>m.meal)).size!==plan.meals.length)throw Error('同一餐只能预留一次。');
  return plan;
}

// Meal coverage is checked against the computed preview, not just a promise in prose.
export function missingPreviewMeals(proposal) {
  const days=new Map();
  for(const row of proposal.after||[]){
    if(row.hotel_boundary||!Number.isFinite(row.start)||!Number.isFinite(row.end))continue;
    const day=days.get(row.day)||{start:row.start,end:row.end,meals:new Set()};
    day.start=Math.min(day.start,row.start);day.end=Math.max(day.end,row.departure??row.end);
    if(row.meal)day.meals.add(row.meal);
    if(row.meal_period)day.meals.add(row.meal_period);
    for(const slot of row.breaks||[])day.meals.add(slot.meal);
    days.set(row.day,day);
  }
  return [...days].flatMap(([day,span])=>[
    ...(span.start<=12*60&&span.end>=14*60&&!span.meals.has('lunch')?[{day,meal:'lunch'}]:[]),
    ...(span.start<=18*60&&span.end>=19*60&&!span.meals.has('dinner')?[{day,meal:'dinner'}]:[]),
  ]);
}

export function previewTimetable(proposal) {
  const time=n=>Number.isFinite(n)?String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'):'待核验';
  const safe=s=>String(s||'').replace(/\|/g,'\\|').replace(/\n/g,' ');
  const multi=new Set((proposal.after||[]).map(r=>r.day)).size>1;
  return ['| 时间 | 安排 | 停留／衔接 |','| --- | --- | --- |',...(proposal.after||[]).flatMap(row=>[
    '| '+(multi?'DAY '+row.day+' ':'')+(row.time||time(row.start)+'–'+time(row.end))+' | '+safe(row.name)+' | '+(row.duration??row.end-row.start)+' 分钟'+(row.leg?Number.isFinite(row.leg.minutes)?'；从上一站'+safe(row.leg.label)+'约 '+row.leg.minutes+' 分钟':'；接驳待选店后核验':'')+' |',
    ...(row.breaks||[]).map(slot=>'| '+(multi?'DAY '+row.day+' ':'')+time(slot.start)+'–'+time(slot.end)+' | '+({lunch:'午餐空档',dinner:'晚餐空档',rest:'休息'}[slot.meal]||'空档')+' | '+slot.minutes+' 分钟 |'),
  ])].join('\n');
}
