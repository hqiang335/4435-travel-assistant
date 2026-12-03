import { esc, icon } from './ui-controls.js';
const minute = t => { const d=new Date(t);return d.getUTCHours()*60+d.getUTCMinutes()+480; };
function itineraryHours(rows) {
  const starts = new Set();
  for (const row of rows) {
    const {start, end} = row;
    // Hotel endpoints are timed arrivals/departures, not overnight intervals.
    if (row.visit_kind === 'stay' && Number.isFinite(start) && end === start && start >= 0 && start < 1440) {
      starts.add(Math.floor(start / 60) * 60);
      continue;
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    for (let h = Math.max(0, Math.floor(start / 60) * 60); h < Math.min(end, 1440); h += 60) starts.add(h);
  }
  return starts;
}
export function relevantHours(hours, rows) {
  const starts = itineraryHours(rows);
  return hours.filter(h => starts.has(minute(h.time) % 1440));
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
export function weatherModel({city, days, rows}, day, selected, place, preference = '') {
  const districts = new Map();
  for (const row of rows) {
    const name = place(row.place)?.district;
    const district = typeof name === 'string' ? name.trim() : '';
    if (!district) continue;
    if (!districts.has(district)) districts.set(district, {key:'district:' + district, title:district, district, rows:[]});
    districts.get(district).rows.push(row);
  }
  const options = districts.size ? [...districts.values()] : [{key:'city', title:city, rows}];
  const target = options.find(t => t.key === preference) || options.find(t => t.rows.some(r => r.id === selected)) || options[0];
  const date = days.find(d => d.day === day).date;
  return {city, date, days, day, options, target, input:{city, date, ...(target.district && {district:target.district})}};
}
export function createWeatherClient({fetcher=fetch,now=Date.now,onChange=()=>{},timeoutMs=18000}={}) {
  const cache=new Map(); let current={key:'',status:'idle',data:null,message:''}, sequence=0, controller;
  const emit=()=>onChange(current);
  function cancel() { ++sequence;controller?.abort();current={...current,status:'cancelled',message:'已取消查询；原行程保留'};emit(); }
  async function select(input,{force=false}={}) {
    const key=JSON.stringify(input);
    if(key===current.key&&!force && !(current.status==='success' && Date.parse(current.data?.expires_at)<=now())) return;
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
export function weatherButton(model,current) {
  const summary=summarizeWeather(model,current.data);
  const old=current.data&&(current.status!=='success'||Date.parse(current.data.expires_at)<Date.now())?' · 上次数据':'';
  return `<button type="button" class="weather-launch" data-action="weather-open" aria-label="查看${esc(model.date+' '+model.target.title)}天气" title="${esc(model.target.title+' · 行程时段概览：'+summary.text+old)}"><span aria-hidden="true">${weatherGlyph(summary.hour)}</span><small>天气</small></button>`;
}

const weekday = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai', weekday:'short'});
const monthDay = date => Number(date.slice(5,7)) + '月' + Number(date.slice(-2)) + '日';
const labelDate = date => monthDay(date) + ' ' + weekday.format(new Date(date + 'T12:00:00+08:00'));

function hourCard(hour, planned) {
  const temperature = Number.isFinite(hour.temperature_c) ? Math.round(hour.temperature_c) + '°' : '—';
  const chance = Number.isFinite(hour.probability) ? '降水 ' + Math.round(hour.probability * 100) + '%' : '';
  const amount = Number.isFinite(hour.precipitation_mm) && hour.precipitation_mm > 0 ? hour.precipitation_mm + ' mm' : '';
  const span = hourSpan(hour.time);
  return `<article class="weather-hour${planned ? ' is-planned' : ''}" aria-label="${esc(span + (planned ? ' 行程时段' : ''))}">
    <time datetime="${esc(hour.time)}" title="${esc(span)}">${esc(fmt(hour.time))}</time>
    <span class="weather-symbol" aria-hidden="true">${weatherGlyph(hour)}</span>
    <strong>${temperature}</strong><span class="weather-condition">${esc(hour.text || '—')}</span>
    ${chance ? `<small>${chance}</small>` : ''}${amount ? `<small>雨量 ${amount}</small>` : ''}</article>`;
}

function weatherStatus(current, hasHours, scheduled, covered) {
  if (current.status === 'loading') return hasHours ? '正在更新预报…' : '正在获取预报…';
  if (current.status === 'error') return current.message || '天气暂不可用，请稍后重试';
  if (current.status === 'cancelled') return '已取消查询';
  if (!hasHours) return current.data?.message || '暂无小时预报';
  if (scheduled && !covered) return '行程时段暂无预报，可查看当天其他小时。';
  if (covered < scheduled) return '部分行程时段暂无预报。';
  return '';
}

export function weatherPanel(model, current) {
  const {city, date, days, options, target} = model;
  const data = current.data;
  const byTime = new Map();
  for (const h of data?.hours || []) {
    const time = Date.parse(h.time);
    if (Number.isFinite(time) && new Date(time + 8 * HOUR).toISOString().slice(0,10) === date && !byTime.has(time)) byTime.set(time,h);
  }
  const hours = [...byTime.values()];
  const scheduled = itineraryHours(target.rows);
  const planned = new Set(hours.filter(h => scheduled.has(minute(h.time) % 1440)));
  const status = weatherStatus(current, hours.length > 0, scheduled.size, planned.size);
  const links = (data?.source?.attributions || []).filter(url => /^https:\/\//.test(url));
  const source = links.length ? links.map((url, i) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${i === 0 ? '和风天气' : '数据来源 ' + (i + 1)}</a>`).join(' · ') : '和风天气';
  const stale = current.status !== 'success' || Date.parse(data?.expires_at) < Date.now();
  const retry = ['error','cancelled'].includes(current.status);
  const loading = current.status === 'loading';
  const context = [days.length === 1 && labelDate(date), options.length === 1 && target.district].filter(Boolean).join(' · ');

  return `<header class="weather-heading"><div><h2 id="weather-title">${esc(city)}天气</h2>
    ${context ? `<p>${esc(context)}</p>` : ''}</div>
    <button type="button" data-action="weather-close" class="icon-btn" aria-label="关闭天气">${icon('close')}</button></header>
  <div class="weather-content">
    ${days.length > 1 ? `<div class="weather-days" role="group" aria-label="天气日期">${days.map(d => `<button type="button" data-action="weather-day" data-id="${d.day}" aria-label="${esc(labelDate(d.date))}" aria-pressed="${d.day === model.day}">${monthDay(d.date)}</button>`).join('')}</div>` : ''}
    ${options.length > 1 ? `<div class="weather-regions" role="group" aria-label="行程区县">${options.map(t => `<button type="button" data-action="weather-region" data-id="${esc(t.key)}" aria-pressed="${t.key === target.key}">${esc(t.title)}</button>`).join('')}</div>` : ''}
    ${data?.location?.fallback ? `<p class="weather-status">区县预报暂缺，当前显示${esc(city)}天气。</p>` : ''}
    ${status ? `<p class="weather-status" role="status">${esc(status)}</p>` : ''}
    ${hours.length ? `<section class="weather-forecast" aria-labelledby="weather-hourly-title">
      <div class="weather-timeline-heading"><h3 id="weather-hourly-title">逐小时预报</h3>
      ${planned.size ? '<span class="weather-legend">行程时段</span>' : ''}
      <div class="weather-navigation" hidden>
        <button type="button" data-action="weather-earlier" aria-label="查看更早的小时">${icon('chevron')}</button>
        <button type="button" data-action="weather-later" aria-label="查看更晚的小时">${icon('chevron')}</button></div></div>
      <div class="weather-hours" tabindex="0" role="region" aria-label="逐小时预报" data-date="${esc(date)}">${hours.map(h => hourCard(h, planned.has(h))).join('')}</div></section>` : ''}
    <footer class="weather-footer"><small>${data?.source ? source : ''}${data?.fetched_at ? ` · ${stale ? '上次获取' : '更新于'} ${esc(fmt(data.fetched_at,true))}` : ''}</small>
      <button type="button" data-action="${loading ? 'weather-cancel' : 'weather-refresh'}">${loading ? '' : icon('refresh')}${loading ? '取消查询' : retry ? '重试' : '刷新'}</button></footer>
  </div>`;
}
