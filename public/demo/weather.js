const esc = x => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const minute = t => { const d=new Date(t);return d.getUTCHours()*60+d.getUTCMinutes()+480; };
export function relevantHours(hours,rows) {
  return hours.filter(h=>rows.some(r=>r.start!=null && r.end!=null && ((minute(h.time)%1440)>=Math.floor(r.start/60)*60 && (minute(h.time)%1440)<Math.ceil(r.end/60)*60)));
}
export function weatherGlyph(hour) {
  const code=Number(hour?.code);
  if(!hour || !hour.code || !Number.isFinite(code) || code===999) return '◌';
  if(code>=300&&code<400) return '🌧️';
  if(code>=400&&code<500) return '🌨️';
  if(code>=500&&code<600) return '🌫️';
  if(code===100||code===150) return code===150?'🌙':'☀️';
  if(code===900||code===901)return '🌡️';
  return [101,102,103,104,151,152,153,154].includes(code)?'☁️':'◌';
}
export function weatherModel(state,day,selected,place,preference='') {
  const rows=state.rows, groups=new Map();
  for(const row of rows) {
    const p=place(row.place), district=p?.district||'', key=district?'district:'+district:'city';
    if(!groups.has(key)) groups.set(key,{key,title:district||'城市参考',district,rows:[]});
    groups.get(key).rows.push(row);
  }
  if(!groups.size) groups.set('city',{key:'city',title:'城市参考',district:'',rows:[]});
  const options=[...groups.values()];
  const pointGroups=new Map();
  for(const row of rows) {
    const p=place(row.place);
    if(p?.providerId) {
      if(!pointGroups.has(p.providerId))pointGroups.set(p.providerId,{key:'place:'+p.providerId,title:p.name+' · 地点天气',place_id:p.providerId,rows:[]});
      pointGroups.get(p.providerId).rows.push(row);
    }
  }
  options.push(...pointGroups.values());
  const picked=rows.find(r=>r.id===selected), district=picked&&place(picked.place)?.district;
  const target=options.find(t=>t.key===preference)||options.find(t=>t.key===(district?'district:'+district:'city'))||options[0];
  return {city:state.city,date:state.days.find(d=>d.day===day).date,days:state.days,day,options,target,focusRow:target.rows.find(r=>r.id===selected)||target.rows[0],
    input:{city:state.city,date:state.days.find(d=>d.day===day).date,...(target.place_id?{place_id:target.place_id}:target.district?{district:target.district}:{})}};
}
export function createWeatherClient({fetcher=fetch,now=Date.now,onChange=()=>{},timeoutMs=18000}={}) {
  const cache=new Map(); let current={key:'',status:'idle',data:null,message:''}, sequence=0, controller;
  const emit=()=>onChange(current);
  function cancel() { ++sequence;controller?.abort();current={...current,status:'cancelled',message:'已取消查询；原行程保留'};emit(); }
  async function select(input,{force=false}={}) {
    const key=JSON.stringify(input);
    if(key===current.key&&!force) return;
    controller?.abort();const id=++sequence;controller=new AbortController();const own=controller;
    const old=cache.get(key), fresh=old&&Date.parse(old.expires_at)>now();
    current={key,status:fresh&&!force?'success':'loading',data:old||null,message:''};emit();
    if(fresh&&!force)return;
    const timer=setTimeout(()=>own.abort(),timeoutMs);
    try {
      const params=new URLSearchParams({...input,...(force?{refresh:'1'}:{})});
      const response=await fetcher('/api/weather?'+params,{signal:own.signal,cache:'no-store'});
      const data=await response.json();
      if(!response.ok||!data.ok)throw Error(data.message||'天气暂不可用，请重试');
      if(id!==sequence)return;
      if(cache.size>=100)cache.delete(cache.keys().next().value);
      cache.set(key,data);current={key,status:'success',data,message:''};emit();
    } catch(error) {
      if(id!==sequence)return;
      current={...current,status:'error',message:own.signal.aborted?'天气查询超时，请重试':error.message};emit();
    } finally { clearTimeout(timer); }
  }
  return {select,cancel,get current(){return current;}};
}
const fmt = (t,date=false) => t?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',...(date?{month:'2-digit',day:'2-digit'}:{}),hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t)):'未提供';
const HOUR = 3600000;
const clock = n => `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export function hourSpan(time) {
  const start=Date.parse(time);
  if(!Number.isFinite(start))return '时段待提供';
  const m=minute(time)%1440;
  return clock(m)+'–'+clock(m+60);
}
function union(intervals) {
  const merged=[];
  for(const [a,b] of intervals.filter(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&b>a).sort((x,y)=>x[0]-y[0])) {
    if(merged.length&&a<=merged.at(-1)[1])merged.at(-1)[1]=Math.max(b,merged.at(-1)[1]);
    else merged.push([a,b]);
  }
  return merged;
}
// Categories follow the supplier's weather phenomena, never a probability threshold.
function weatherKind(h) {
  const c=Number(h.code);
  if(!h.code||!Number.isInteger(c)||c===999)return null;
  if(c===100||c===150)return {family:'clear',label:'晴'};
  if([101,102,103,151,152,153].includes(c))return {family:'cloud',label:'多云'};
  if(c===104||c===154)return {family:'overcast',label:'阴'};
  if(c>=300&&c<=318||[350,351,399].includes(c))return {family:'rain',label:'雨'};
  if(c>=400&&c<=410||[456,457,499].includes(c))return {family:'snow',label:'雨雪'};
  if(c>=500&&c<=515||c===900||c===901)return {family:'weather:'+c,label:h.text||'其他天气'};
  return null;
}
function wetRanges(entries) {
  const ranges=union(entries.map(e=>[minute(e.hour.time)%1440,minute(e.hour.time)%1440+60]));
  return ranges.slice(0,2).map(([a,b])=>clock(a)+'–'+clock(b)).join('、')+(ranges.length>2?'等时段':'');
}
export function summarizeWeather(model,data) {
  const rows=model.target.rows, timed=rows.filter(r=>Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end>r.start);
  const intervals=union(timed.map(r=>[Math.max(0,r.start),Math.min(1440,r.end)]));
  const total=intervals.reduce((n,[a,b])=>n+b-a,0);
  const empty={hour:null,partial:true,coveredMinutes:0,totalMinutes:total};
  if(!total)return {...empty,text:rows.length?'活动时间待定，暂不生成行程时段概览':'当天尚无活动时段，暂不生成概览'};
  const unique=new Map();
  for(const h of data?.hours||[]) {
    const ms=Date.parse(h.time);
    if(!Number.isFinite(ms)||new Date(ms+8*HOUR).toISOString().slice(0,10)!==model.date)continue;
    const a=minute(h.time)%1440, weight=intervals.reduce((n,[s,e])=>n+Math.max(0,Math.min(e,a+60)-Math.max(s,a)),0);
    if(weight>0&&!unique.has(ms))unique.set(ms,{hour:h,weight,kind:weatherKind(h)});
  }
  const entries=[...unique.values()].sort((a,b)=>Date.parse(a.hour.time)-Date.parse(b.hour.time));
  const known=entries.filter(e=>e.kind), covered=known.reduce((n,e)=>n+e.weight,0);
  const partial=covered<total-0.001||timed.length<rows.length;
  if(!known.length)return {...empty,text:'相关活动时段的天气数据不足，暂无法概括'};
  const groups=new Map();
  for(const entry of known) {
    const g=groups.get(entry.kind.family)||{...entry.kind,weight:0,hour:entry.hour,bestWeight:0};
    g.weight+=entry.weight;
    if(entry.weight>g.bestWeight){g.hour=entry.hour;g.bestWeight=entry.weight;}
    groups.set(entry.kind.family,g);
  }
  const ranked=[...groups.values()].sort((a,b)=>b.weight-a.weight), main=ranked[0];
  const wet=ranked.filter(g=>['rain','snow'].includes(g.family));
  // Even a short rainy overlap deserves a visible hint; it is not voted away.
  const representative=wet[0]||(!partial?main:null);
  const text=[];
  if(main.weight>covered/2)text.push((partial?'已覆盖的活动时段':'活动时段')+'以'+main.label+'为主');
  else text.push((partial?'已覆盖时段':'活动时段')+'天气多变，'+main.label+'时段较多');
  for(const g of wet)text.push(wetRanges(known.filter(e=>e.kind.family===g.family))+'有'+g.label+'预报');
  if(partial)text.push('部分时段或天气现象缺失，概览不完整');
  return {hour:representative?.hour||null,text:text.join('；'),partial,coveredMinutes:covered,totalMinutes:total};
}
export function displayedHours(model,data,browse=false) {
  return browse&& !model.target.rows.some(r=>r.start!=null)?data?.hours||[]:relevantHours(data?.hours||[],model.target.rows);
}
export function weatherButton(model,current) {
  const summary=summarizeWeather(model,current.data);
  const old=current.data&&(current.status!=='success'||Date.parse(current.data.expires_at)<Date.now())?' · 上次数据':'';
  return `<button type="button" class="weather-launch" data-action="weather-open" aria-label="查看${esc(model.date+' '+model.target.title)}天气" title="${esc(model.target.title+' · 行程时段概览：'+summary.text+old)}"><span aria-hidden="true">${weatherGlyph(summary.hour)}</span><small>天气</small></button>`;
}
export function weatherPanel(model,current,browse=false,{canAdjust=true}={}) {
  const d=current.data, hours=displayedHours(model,d,browse), stale=d&&(current.status!=='success'||Date.parse(d.expires_at)<Date.now());
  const summary=summarizeWeather(model,d);
  const hasTimes=model.target.rows.some(r=>r.start!=null&&r.end!=null);
  const status=current.status==='loading'?'正在查询天气…':current.status==='cancelled'?current.message:current.status==='error'?current.message:d?.message||'';
  const actions=current.status==='loading'?'<button data-action="weather-cancel" class="text-btn">取消查询</button>':`<button data-action="weather-refresh" class="text-btn">${['error','cancelled'].includes(current.status)?'重试':'↻ 刷新'}</button>`;
  const sourceLinks=(d?.source?.attributions||[]).filter(x=>/^https:\/\//.test(x));
  return `<div class="weather-heading"><div><small>${esc(model.city)} · 小时预报</small><h2 id="weather-title">行程天气</h2></div><button type="button" data-action="weather-close" class="icon-btn" aria-label="收起天气">✕</button></div>
    <div class="weather-content"><div class="weather-days" role="group" aria-label="天气日期">${model.days.map(x=>`<button data-action="weather-day" data-id="${x.day}" aria-pressed="${x.day===model.day}" class="${x.day===model.day?'active':''}">${esc(x.date.slice(5).replace('-','.'))}</button>`).join('')}</div>
    <label class="field">区域或地点<select id="weather-location" aria-label="天气区域或地点">${model.options.map(t=>`<option value="${esc(t.key)}" ${t.key===model.target.key?'selected':''}>${esc(t.title)}</option>`).join('')}</select></label>
    <div class="weather-meta"><span>${esc(d?.location?d.location.name+(d.location.scope==='place'?' · 地点附近预报':' · '+(d.location.scope==='district'?'区域':'城市')+'参考天气'):model.target.title)}</span>${actions}</div>
    ${d?.location?.fallback?'<p class="weather-notice">该区域未能定位，当前为城市参考天气。</p>':''}
    ${status?`<p class="weather-notice" role="status">${esc(status)}</p>`:''}
    ${stale?'<p class="weather-notice">以下为上次取得的数据，尚未更新。</p>':''}
    ${canAdjust?'<div class="weather-adjust"><button type="button" class="text-btn" data-action="rain-weather">下雨想转室内 · 体验调整</button><small>先选择范围，再看样例；不会自动改行程。</small></div>':''}
    ${d?.hours?.length&&hasTimes?`<section class="weather-overview" aria-label="行程时段概览"><strong>行程时段概览</strong><p>${esc(summary.text)}</p></section>`:''}
    ${d?.hours?.length&&!hasTimes?`<p class="small">${model.target.rows.length?'地点时间待定，设置时间后显示相关小时。':'当天尚无安排，添加安排后显示相关小时。'}</p>${!browse?'<button class="text-btn" data-action="weather-browse">查看可用小时</button>':''}`:''}
    ${hours.length?`<p class="weather-range">${esc(model.date)} · ${hasTimes?'仅显示安排涉及的小时':'可用小时预报'}</p><div class="weather-hours" aria-label="相关小时天气">${hours.map(h=>`<article><time datetime="${esc(h.time)}">${hourSpan(h.time)}</time><span class="weather-symbol" aria-hidden="true">${weatherGlyph(h)}</span><strong>${h.temperature_c===null?'—':Math.round(h.temperature_c)+'°'}</strong><span>${esc(h.text||'天气未提供')}</span><small>降水 ${h.probability===null?'待提供':Math.round(h.probability*100)+'%'}</small><small>${h.precipitation_mm===null?'雨量待提供':h.precipitation_mm+' mm'}</small></article>`).join('')}</div>`:d?.hours?.length&&hasTimes?'<p class="weather-notice">预报未覆盖这些活动时段，当前没有相关小时数据。</p>':''}
    ${d?.date_coverage?`<p class="weather-footnote">当天可用 ${fmt(d.date_coverage.start)}–${fmt(d.date_coverage.end)}${fmt(d.date_coverage.end)==='00:00'?'（次日）':''}</p>`:''}
    ${d?.source?`<p class="weather-footnote">${sourceLinks.length?sourceLinks.map((u,i)=>`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${i===0?'和风天气':'数据声明 '+(i+1)}</a>`).join(' · '):'和风天气'} · ${fmt(d.fetched_at,true)} 获取${d.cached?' · 缓存':''}</p><details class="weather-source"><summary>数据说明</summary><p>预报发布时间：${fmt(d.issued_at,true)}。卡片时间跨度是关联行程的小时分段，原始数据为该整点的逐小时预报，并不保证整段天气不变。概览按活动重叠时长汇总，雨雪提示依据天气现象，不按降水概率大于零判定；缺失时段不补值。这不是官方全天预报，也不代表场所关闭。${d.location?.scope==='place'?'地点坐标已转换并按接口精度取整，预报不代表精确到门口。':'区域或城市参考位置不代表区内每个地点。'}</p>${d.coverage?`<p>预报覆盖 ${fmt(d.coverage.start,true)} 至 ${fmt(d.coverage.end,true)}</p>`:''}<p>缺项：${esc((d.missing_fields||[]).map(k=>({issued_at:'发布时间',probability:'降水概率',precipitation_mm:'降水量',temperature_c:'温度',text:'天气现象'}[k]||k)).join('、')||'无')}</p></details>`:''}
    </div>`;
}
