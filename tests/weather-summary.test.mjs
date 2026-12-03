import test from 'node:test';
import assert from 'node:assert/strict';
import { hourSpan,summarizeWeather,weatherButton,weatherPanel,weatherModel,createWeatherClient,relevantHours } from '../public/demo/weather.js';
const date='2026-11-14';
const row=(start,end)=>({start,end});
const hour=(h,code='100',text='晴',probability=0)=>({time:date+'T'+String(h).padStart(2,'0')+':00:00+08:00',code,text,probability,temperature_c:25,precipitation_mm:0});
const model=rows=>({date,city:'广州',day:1,days:[{day:1,date}],target:{rows,title:'南沙区',key:'district:南沙区'},options:[]});
const summary=(rows,hours)=>summarizeWeather(model(rows),{hours});

test('zero-duration hotel endpoints highlight only their arrival or departure hour in the hotel district',()=>{
  const rows=[{id:'visit',place:'attraction',...row(900,996)},
    {id:'hotel',place:'hotel',visit_kind:'stay',hotel_boundary:'arrival',...row(1022,1022)}];
  const m=weatherModel({city:'成都',days:[{day:1,date}],rows},1,'hotel',id=>({district:id==='hotel'?'锦江区':'青羊区'}));
  assert.equal(m.target.title,'锦江区');
  const hours=[hour(16),hour(17),hour(18)], html=weatherPanel(m,{status:'success',data:{hours}});
  assert.match(html,/17:00–18:00 行程时段/);
  assert.equal((html.match(/weather-hour is-planned/g)||[]).length,1);
  assert.deepEqual(relevantHours(hours,m.target.rows),[hours[1]]);
  for (const start of [540,1020,1439]) {
    const endpoint={visit_kind:'stay',hotel_boundary:'departure',...row(start,start)};
    assert.equal(relevantHours([hour(Math.floor(start/60))],[endpoint]).length,1);
  }
  for (const endpoint of [row(1022,1022),{visit_kind:'stay',...row(null,null)},
    {visit_kind:'stay',...row(1440,1440)},{visit_kind:'stay',...row(-1,-1)}]) {
    assert.deepEqual(relevantHours(hours,[endpoint]),[]);
  }
});

test('hour spans include the last activity hour and express midnight as 24:00',()=>{
  assert.equal(hourSpan(hour(10).time),'10:00–11:00');
  assert.equal(hourSpan(hour(16).time),'16:00–17:00');
  assert.equal(hourSpan(hour(23).time),'23:00–24:00');
  assert.equal(hourSpan('bad date'),'时段待提供');
});
test('dominant weather is weighted by actual overlap, not the first hour or a count of records',()=>{
  const r=summary([row(10*60+50,11*60+40)],[hour(10),hour(11,'101','多云')]);
  assert.equal(r.hour.code,'101');assert.equal(r.totalMinutes,50);assert.equal(r.partial,false);assert.match(r.text,/以多云为主/);
});
test('a short overlapping rain forecast is not hidden by a sunny majority',()=>{
  const r=summary([row(600,790)],[hour(10),hour(11),hour(12),hour(13,'305','小雨')]);
  assert.equal(r.hour.code,'305');assert.match(r.text,/以晴为主/);assert.match(r.text,/13:00–14:00有雨预报/);
});
test('rain outside the activity windows never affects the overview',()=>{
  const r=summary([row(600,660),row(900,960)],[hour(10),hour(12,'305','小雨'),hour(15)]);
  assert.equal(r.hour.code,'100');assert.ok(!r.text.includes('有雨'));assert.equal(r.coveredMinutes,120);
});
test('overlapping activities and duplicate forecast records do not inflate weather weights',()=>{
  const r=summary([row(600,660),row(600,660),row(660,750)],[hour(10),hour(10),hour(11,'101','多云'),hour(12,'101','多云')]);
  assert.equal(r.totalMinutes,150);assert.equal(r.coveredMinutes,150);assert.equal(r.hour.code,'101');
});
test('adjacent rainy hours merge for the explanation while separated rain and snow stay explicit',()=>{
  const r=summary([row(600,900)],[hour(10,'305','小雨'),hour(11,'305','小雨'),hour(12),hour(13,'400','小雪'),hour(14)]);
  assert.match(r.text,/10:00–12:00有雨预报/);assert.match(r.text,/13:00–14:00有雨雪预报/);assert.equal(r.hour.code,'305');
});
test('a nonzero or high precipitation probability alone does not invent rainy conditions',()=>{
  const r=summary([row(600,660)],[hour(10,'100','晴',0.99)]);
  assert.equal(r.hour.code,'100');assert.ok(!r.text.includes('有雨'));
});
test('incomplete non-rainy coverage is neutral; a known rainy overlap remains visible with a missing-data note',()=>{
  const a=summary([row(600,720)],[hour(10)]);assert.equal(a.hour,null);assert.equal(a.partial,true);assert.match(a.text,/概览不完整/);
  const b=summary([row(600,720)],[hour(10,'305','小雨')]);assert.equal(b.hour.code,'305');assert.equal(b.partial,true);assert.match(b.text,/概览不完整/);
  const c=summary([row(600,720)],[hour(10),hour(11,'999','未知')]);assert.equal(c.hour,null);
  const d=summary([row(600,660),row(null,null)],[hour(10)]);assert.equal(d.hour,null);assert.equal(d.partial,true);
});
test('missing times, absent forecasts and another day never turn into a sunny overview',()=>{
  for(const rows of [[],[row(null,null)],[row(600,660)]]) {
    const r=summary(rows,[]);assert.equal(r.hour,null);
    assert.ok(weatherButton(model(rows),{status:'success',data:{hours:[]}}).includes('◌'));
  }
  const r=summary([row(600,660)],[{...hour(10),time:'2026-11-15T10:00:00+08:00'}]);assert.equal(r.hour,null);
});
test('visits to the same district share a timeline, including a saved legacy place preference',()=>{
  const rows=[{...row(600,660),id:'a',place:'station'},{...row(1140,1200),id:'b',place:'station'}];
  const m=weatherModel({city:'广州',days:[{day:1,date}],rows},1,'b',()=>({name:'车站',district:'天河区',providerId:'B12345'}),'place:B12345');
  assert.equal(m.options.length,1);assert.equal(m.target.title,'天河区');assert.equal(m.target.rows.length,2);
  assert.equal(summarizeWeather(m,{hours:[hour(10),hour(19,'305','小雨')]}).hour.code,'305');
});
test('activity hours are marked, the map tooltip still flags rain and supplier text is escaped',()=>{
  const m=model([row(860,980)]), current={status:'success',data:{hours:[hour(14),hour(15),hour(16,'305','小雨')],expires_at:'2099-01-01',source:{attributions:[]}}};
  const html=weatherPanel(m,current);
  assert.ok(html.includes('16:00–17:00 行程时段'));assert.match(html,/逐小时预报/);assert.ok(weatherButton(m,current).includes('🌧️'));
  assert.equal((html.match(/class="weather-hour is-planned"/g)||[]).length,3);
  const unsafe={status:'success',data:{hours:[hour(14,'500','<script>bad</script>'),hour(15,'500','雾'),hour(16,'500','雾')]}};
  assert.ok(!weatherPanel(m,unsafe).includes('<script>'));assert.ok(!weatherButton(m,unsafe).includes('<script>'));
});
test('only known districts appear; an empty or wholly unlocated day defaults to its city',()=>{
  const rows=['campus','resort','other','unknown'].map((place,i)=>({id:place,place,start:540+i*60,end:600+i*60}));
  const districts={campus:'南沙区',resort:'番禺区',other:' 南沙区 '};
  const place=id=>({name:id,providerId:id,district:districts[id]});
  const trip={city:'广州',days:[{day:1,date}],rows};
  const m=weatherModel(trip,1,'resort',place);
  assert.deepEqual(m.options.map(o=>o.title),['南沙区','番禺区']);
  assert.equal(m.target.title,'番禺区');
  const manual=weatherModel(trip,1,'resort',place,'district:南沙区');
  assert.deepEqual(manual.target.rows.map(r=>r.id),['campus','other']);
  for(const missing of [[],[rows[3]]]){
    const city=weatherModel({...trip,rows:missing},1,'unknown',place);
    assert.deepEqual(city.input,{city:'广州',date});assert.deepEqual(city.target.rows,missing);
    assert.equal(city.options.length,1);
  }
});
test('unplanned, untimed, partial and elapsed days render all available hours directly without inventing data',()=>{
  const hours=[hour(8),hour(8),{...hour(10),temperature_c:null,probability:null,precipitation_mm:0.5},hour(11),
    {...hour(12),time:'2026-11-15T12:00:00+08:00'}];
  for(const [rows,count] of [[[],0],[[row(null,null)],0],[[row(420,480)],0],[[row(495,645)],2]]){
    const html=weatherPanel(model(rows),{status:'success',data:{status:'partial',hours,source:{attributions:[]}}});
    assert.equal((html.match(/<article /g)||[]).length,3);
    assert.equal((html.match(/weather-hour is-planned/g)||[]).length,count);
    assert.match(html,/降水 0%/);assert.match(html,/雨量 0.5 mm/);assert.match(html,/<strong>—<\/strong>/);
    assert.doesNotMatch(html,/查看可用小时|数据说明|展开|0 mm|NaN/);
    assert.equal(html.includes('可查看当天其他小时'),rows[0]?.start===420);
    assert.equal(html.includes('部分行程时段暂无预报'),rows[0]?.start===495);
  }
});
test('out-of-range, fallback city and stale data give specific context once',()=>{
  const m=model([]),past='该日期已过去，小时预报不提供历史天气';
  const unavailable=weatherPanel(m,{status:'success',data:{status:'out_of_range',hours:[],message:past}});
  assert.ok(unavailable.includes(past));assert.doesNotMatch(unavailable,/<article /);
  const stale=weatherPanel(m,{status:'error',message:'查询失败',data:{location:{fallback:true},hours:[hour(10)],fetched_at:hour(9).time,source:{attributions:['https://www.qweather.com/','javascript:alert(1)']}}});
  assert.match(stale,/当前显示广州天气/);assert.match(stale,/上次获取/);assert.match(stale,/重试/);
  assert.doesNotMatch(stale,/javascript:/);assert.equal((stale.match(/查询失败/g)||[]).length,1);
});
test('cancel then retry succeeds and ignores the late cancelled response, while preserving prior data',async()=>{
  let release,calls=0;const client=createWeatherClient({fetcher:async()=>{
    if(++calls===2)return new Promise(resolve=>{release=resolve;});
    return Response.json({ok:true,hours:[],marker:calls===1?'saved':'retry',expires_at:'2099-01-01'});
  }});
  const input={city:'广州',date};await client.select(input);
  const slow=client.select(input,{force:true});assert.equal(client.current.status,'loading');client.cancel();
  assert.equal(client.current.status,'cancelled');assert.equal(client.current.data.marker,'saved');
  await client.select(input,{force:true});assert.equal(client.current.status,'success');assert.equal(client.current.data.marker,'retry');
  release(Response.json({ok:true,hours:[],marker:'cancelled-late'}));await slow;assert.equal(client.current.data.marker,'retry');
});
