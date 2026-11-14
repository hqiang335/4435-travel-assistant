import {activityLabels} from './trip-groups.js';
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const e=escapeHTML;
function safeUrl(value) {try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='dpurl.cn')&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export function safeMarkdown(text,sources=[]) {
  const inline=value=>e(value).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\[([a-zA-Z][a-zA-Z0-9_-]*)\]/g,(token,id)=>{
    const index=sources.findIndex(s=>s.id===id), url=safeUrl(sources[index]?.url);
    return index<0?token:url?`<a class="guide-cite" href="${e(url)}" target="_blank" rel="noopener noreferrer">[${index+1}]</a>`:'';
  });
  const paragraph=part=>{
    const lines=part.split('\n');
    if(lines.every(s=>/^\s*[-*]\s|^\s*\d+[.、]\s/.test(s)))return '<ul>'+lines.map(s=>'<li>'+inline(s.replace(/^\s*(?:[-*]|\d+[.、])\s*/,''))+'</li>').join('')+'</ul>';
    return '<p>'+inline(part.replace(/^#{1,4}\s/gm,'')).replace(/\n/g,'<br>')+'</p>';
  };
  const cells=line=>{
    const result=[''];let escaped=false;
    for(const char of line.trim()){
      if(escaped){result[result.length-1]+=(char==='|'?'':'\\')+char;escaped=false;}
      else if(char==='\\')escaped=true;
      else if(char==='|')result.push('');
      else result[result.length-1]+=char;
    }
    if(escaped)result[result.length-1]+='\\';
    if(result.length>1&&!result[0].trim())result.shift();
    if(result.length>1&&!result.at(-1).trim())result.pop();
    return result.map(cell=>cell.trim());
  };
  const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n'),output=[],pending=[];
  const flush=()=>{if(pending.length){output.push(paragraph(pending.join('\n')));pending.length=0;}};
  for(let index=0;index<lines.length;index++){
    const header=cells(lines[index]),separator=index+1<lines.length?cells(lines[index+1]):[];
    if(header.length>1&&header.length===separator.length&&separator.every(cell=>/^:?-{3,}:?$/.test(cell))){
      flush();
      const alignment=separator.map(cell=>cell.startsWith(':')&&cell.endsWith(':')?'center':cell.endsWith(':')?'right':'left');
      const cellHTML=(row,tag)=>header.map((_,column)=>`<${tag}${tag==='th'?' scope="col"':''} class="markdown-align-${alignment[column]}">${inline(row[column]||'')}</${tag}>`).join('');
      const rows=[];index+=2;
      while(index<lines.length&&lines[index].trim()){
        const row=cells(lines[index]);
        if(row.length<2||row.length>header.length)break;
        rows.push('<tr>'+cellHTML(row,'td')+'</tr>');index++;
      }
      index--;
      output.push('<div class="assistant-table-scroll" tabindex="0" role="region" aria-label="资料表格，可横向滚动"><table class="assistant-markdown-table"><thead><tr>'+cellHTML(header,'th')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>');
    }else if(!lines[index].trim())flush();
    else pending.push(lines[index]);
  }
  flush();return output.join('');
}
function placeCard(p) {
  const metrics=[p.rating!=null?'★ '+p.rating:null,p.average_spend!=null?'参考人均 ¥'+p.average_spend:null,p.relation?.label].filter(Boolean);
  const photos=(p.photos||[]).filter(x=>safeUrl(x.url)).slice(0,2);
  return `<section class="assistant-place" data-card-poi="${e(p.provider_id)}"><div class="assistant-card-title"><h3>${e(p.name)}</h3><span>${e({restaurant:'正餐',tea:'茶馆',cafe:'咖啡',visit:'逛逛'}[p.kind]||'地点')}</span></div>
    ${metrics.length?'<p class="assistant-metrics">'+metrics.map(e).join(' · ')+'</p>':''}
    ${p.reason?'<p>'+e(p.reason)+'</p>':''}${p.address?'<p class="assistant-address">'+e(p.address)+'</p>':''}
    ${p.tags?'<p class="assistant-special"><b>特色</b> '+e(p.tags.split(/[;,，、]/).slice(0,5).join(' · '))+'</p>':''}
    ${p.opening_today?'<p class="assistant-hours">今日 '+e(p.opening_today)+'</p>':p.opening_hours?'<p class="assistant-hours">营业 '+e(p.opening_hours)+'</p>':''}
    ${photos.length?'<div class="assistant-photos">'+photos.map(x=>`<img src="${e(x.url)}" alt="${e(p.name)}照片" referrerpolicy="no-referrer">`).join('')+'</div>':''}
    <div class="assistant-card-actions"><button data-assistant-map="${e(p.provider_id)}">看地图 ↗</button><button data-assistant-route="${e(p.provider_id)}">怎么去</button><button data-assistant-add="${e(p.provider_id)}">排入行程</button></div></section>`;
}
function supplierAdvice(block) {
  const label={meituan:'美团',flyai:'飞猪'}[block.provider]||'旅行平台';
  const date=new Date(block.queried_at);
  const queried=Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
  // Supplier text remains complete and separate from our synthesis. Only
  // HTTPS and Meituan's original dpurl.cn shortlinks become anchors;
  // upstream HTML is never executed and shortlinks are not silently rewritten.
  const links=(block.sources||[]).filter(source=>safeUrl(source.url));
  const text=String(block.text||'');
  if(!text)return '';
  return `<details class="assistant-supplier"><summary>查看${label}提供的建议</summary><p class="assistant-supplier-meta">${label}原文${queried?' · 查询于 '+e(queried):''}</p><div class="assistant-supplier-text">${e(text)}</div>${links.length?'<div class="assistant-supplier-links">'+links.map(source=>`<a href="${e(safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">${e(source.label||source.title||'查看来源')} ↗</a>`).join('')+'</div>':''}</details>`;
}
function routeCard(block,id) {
  const r=block.route;
  const summary=[r.minutes!=null?'约 '+r.minutes+' 分钟':null,r.walking_m!=null?'步行 '+(r.walking_m>=1000?(r.walking_m/1000).toFixed(1)+' 公里':r.walking_m+' 米'):null,r.transfers!=null&&r.mode!=='walking'?'换乘 '+r.transfers+' 次':null,r.fare?'约 ¥'+r.fare.amount+(r.fare.scope==='per_person'?'/人':''):null].filter(Boolean);
  const stages=[];let walking=[];
  const flush=next=>{
    if(!walking.length)return;
    const distance=walking.reduce((n,s)=>n+(s.distance_m||0),0),roads=[...new Set(walking.map(s=>s.road).filter(Boolean))].slice(0,3);
    stages.push(`<strong>${r.mode==='driving'?'驾车':'步行'}${distance?'约 '+(distance>=1000?(distance/1000).toFixed(1)+' 公里':Math.round(distance)+' 米'):''}</strong><p>前往${e(next?next.boarding_stop+'站'+(next.entrance?' '+next.entrance:''):block.to.name)}</p>${roads.length?'<small>途经 '+roads.map(e).join('、')+'</small>':''}<details class="route-walk-detail"><summary>展开沿途指引</summary>${walking.map(s=>'<p>'+e(s.instruction)+'</p>').join('')}</details>`);walking=[];
  };
  for(const s of r.steps.filter(s=>s.mode==='transit'||s.instruction)){
    if(s.mode!=='transit'){walking.push(s);continue;}
    flush(s);stages.push(`<strong>${e(s.line)}</strong><p>${e(s.boarding_stop)}${s.entrance?' · '+e(s.entrance)+'进站':''} → ${e(s.alighting_stop)}${s.exit?' · '+e(s.exit)+'出站':''}</p><small>${[s.direction?e(s.direction)+'方向':null,s.stop_count!=null?'乘坐 '+s.stop_count+' 站':null].filter(Boolean).join(' · ')}</small>`);
  }
  flush(null);
  return `<section class="assistant-route"><h3>${e(block.from.name)} → ${e(block.to.name)}</h3><p class="assistant-metrics">${summary.map(e).join(' · ')}</p><ol>${stages.map(s=>'<li>'+s+'</li>').join('')}</ol><div class="assistant-card-actions"><button data-assistant-view-route="${e(id)}">在地图上查看</button>${block.navigation_url&&safeUrl(block.navigation_url)?`<a class="assistant-route-link" href="${e(block.navigation_url)}" target="_blank" rel="noopener noreferrer">打开高德导航 ↗</a>`:''}</div></section>`;
}
export function renderBlocks(message) {
  let html=safeMarkdown(message.content||'',message.sources||[]);
  for(const block of message.blocks||[]) {
    if(block.type==='places') {
      html+=block.places.slice(0,3).map(placeCard).join('');
      if(block.places.length>3)html+=`<details class="assistant-more"><summary>再看 ${block.places.length-3} 个选择</summary>${block.places.slice(3).map(placeCard).join('')}</details>`;
    }else if(block.type==='contact'){
      const phone=String(block.phone).split(/[;,，、]/)[0].replace(/[^+\d-]/g,'');
      if(phone.length>=7)html+=`<section class="assistant-contact"><strong>${e(block.name)}</strong><a href="tel:${e(phone)}">拨打门店电话 · ${e(phone)}</a><p class="small">可确认是否需要订位、到店时间和人数。</p></section>`;
    }else if(block.type==='supplier_advice')html+=supplierAdvice(block);
    else if(block.type==='route')html+=routeCard(block,message.id);
    else if(block.type==='proposal') {
      const p=block.proposal;
      const rows=items=>{const labels=activityLabels(items);return items.map(a=>'<li'+(a.parent_activity_id?' class="proposal-child"':'')+'><span class="proposal-stop-label">'+e(labels.get(a.id))+'</span>'+e(a.name)+' <small>'+e(a.time)+'</small></li>').join('');};
      html+=`<section class="assistant-proposal"><h3>DAY ${p.day} · 调整预览</h3><p>${e(p.summary)}</p><div class="proposal-comparison"><div><small>现在</small><ol class="proposal-stops">${rows(p.before)}</ol></div><div><small>建议</small><ol class="proposal-stops">${rows(p.after)}</ol></div></div><p class="assistant-metrics">${e(p.comparison)}</p><p class="small">${e(p.note||'接受后保存到当前旅行，可撤回。')}</p><button class="primary" data-assistant-accept="${e(p.id)}" ${message.accepted?'disabled':''}>${message.accepted?'已保存到行程':'接受并更新行程'}</button></section>`;
    }
  }
  if(!message.blocks?.length&&message.recommendations?.length) html+=message.recommendations.map(placeCard).join('');
  if(message.sources?.length) html+=`<details class="chat-sources"><summary>查看资料来源</summary>${message.sources.map(s=>safeUrl(s.url)?`<a href="${e(s.url)}" target="_blank" rel="noopener noreferrer">${e(s.label)}</a>`:'').join('')}</details>`;
  if(message.steps?.length) html+=`<details class="chat-steps"><summary>查看查询过程</summary>${message.steps.map(x=>'<div>'+e(typeof x==='string'?x:x.label)+'</div>').join('')}</details>`;
  return html;
}
