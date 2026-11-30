import {activityLabels} from './trip-groups.js';
import {locationRoute} from './location-routes.js';
import {proposalControl,proposalTiming} from './proposal-state.js';
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const e=escapeHTML;
function safeUrl(value) {try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='dpurl.cn')&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export function safeMarkdown(text,sources=[]) {
  const inline=(value,depth=0)=>{
    if(depth>3)return e(value);
    const pattern=/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^\s)]+\)|\[[a-zA-Z][a-zA-Z0-9_-]*\])/g;
    let html='',at=0;
    for(const match of value.matchAll(pattern)){
      html+=e(value.slice(at,match.index));const token=match[0];at=match.index+token.length;
      if(token.startsWith('`'))html+='<code>'+e(token.slice(1,-1))+'</code>';
      else if(token.startsWith('**'))html+='<strong>'+inline(token.slice(2,-2),depth+1)+'</strong>';
      else if(token.startsWith('*'))html+='<em>'+inline(token.slice(1,-1),depth+1)+'</em>';
      else {
        const link=token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
        if(link){const url=safeUrl(link[2]);html+=url?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(link[1])}</a>`:e(link[1]);continue;}
        const id=token.slice(1,-1),index=sources.findIndex(source=>source.id===id),source=sources[index],url=safeUrl(source?.url);
        if(index<0){html+=e(token);continue;}
        const label=`查看依据 ${index+1}：${source.label||'资料来源'}`;
        if(source.record_id)html+=`<button type="button" class="guide-cite source-record-cite" data-source-record="${e(source.record_id)}" aria-label="${e(label)}">[${index+1}]</button>`;
        else if(url)html+=`<a class="guide-cite" href="${e(url)}" target="_blank" rel="noopener noreferrer" aria-label="${e(label)}">[${index+1}]</a>`;
      }
    }
    return html+e(value.slice(at));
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
  const lines=String(text||'').replace(/\r\n?/g,'\n').split('\n'),output=[];
  const marker=line=>/^(\s*)([-*+]\s+|\d+[.、)]\s+)(.*)$/.exec(line);
  const isTable=i=>{const h=cells(lines[i]||''),s=cells(lines[i+1]||'');return h.length>1&&h.length===s.length&&s.every(cell=>/^:?-{3,}:?$/.test(cell));};
  const renderList=start=>{
    let index=start;const first=marker(lines[index]),indent=first[1].length,ordered=/\d/.test(first[2]),tag=ordered?'ol':'ul';
    let html='<'+tag+(ordered&&parseInt(first[2])!==1?' start="'+parseInt(first[2])+'"':'')+'>';
    while(index<lines.length){
      const item=marker(lines[index]);if(!item||item[1].length!==indent||/\d/.test(item[2])!==ordered)break;
      html+='<li>'+inline(item[3]);index++;
      while(index<lines.length){
        const next=marker(lines[index]);
        if(next&&next[1].length>indent){const nested=renderList(index);html+=nested.html;index=nested.index;}
        else if(!next&&/^\s+\S/.test(lines[index])&&lines[index].match(/^\s*/)[0].length>indent){html+='<br>'+inline(lines[index].trim());index++;}
        else break;
      }
      html+='</li>';
      if(lines[index]===''&&marker(lines[index+1]||'')?.[1].length===indent)index++;
    }
    return {html:html+'</'+tag+'>',index};
  };
  for(let index=0;index<lines.length;){
    const line=lines[index];if(!line.trim()){index++;continue;}
    if(/^\s*```/.test(line)){
      const code=[];index++;while(index<lines.length&&!/^\s*```/.test(lines[index]))code.push(lines[index++]);if(index<lines.length)index++;
      output.push('<pre><code>'+e(code.join('\n'))+'</code></pre>');continue;
    }
    const heading=/^\s*(#{1,6})\s+(.+)$/.exec(line);
    if(heading){const level=heading[1].length<=3?3:4;output.push(`<h${level}>${inline(heading[2])}</h${level}>`);index++;continue;}
    if(/^\s*(?:---+|\*\*\*+)\s*$/.test(line)){output.push('<hr>');index++;continue;}
    if(/^\s*>\s?/.test(line)){
      const quote=[];while(index<lines.length&&/^\s*>\s?/.test(lines[index]))quote.push(lines[index++].replace(/^\s*>\s?/,''));
      output.push('<blockquote>'+quote.map(value=>inline(value)).join('<br>')+'</blockquote>');continue;
    }
    if(isTable(index)){
      const header=cells(line),separator=cells(lines[index+1]),alignment=separator.map(cell=>cell.startsWith(':')&&cell.endsWith(':')?'center':cell.endsWith(':')?'right':'left');
      const cellHTML=(row,tag)=>header.map((_,column)=>`<${tag}${tag==='th'?' scope="col"':''} class="markdown-align-${alignment[column]}">${inline(row[column]||'')}</${tag}>`).join('');
      const rows=[];index+=2;
      while(index<lines.length&&lines[index].trim()){
        const row=cells(lines[index]);if(row.length<2||row.length>header.length)break;
        rows.push('<tr>'+cellHTML(row,'td')+'</tr>');index++;
      }
      output.push('<div class="assistant-table-scroll" tabindex="0" role="region" aria-label="资料表格，可横向滚动"><table class="assistant-markdown-table'+(header.length===2?' compact-table':'')+'"><thead><tr>'+cellHTML(header,'th')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>');continue;
    }
    if(marker(line)){const list=renderList(index);output.push(list.html);index=list.index;continue;}
    const paragraph=[line];index++;
    while(index<lines.length&&lines[index].trim()&&!/^\s*(?:#{1,6}\s|>|```|---+$)/.test(lines[index])&&!marker(lines[index])&&!isTable(index))paragraph.push(lines[index++]);
    output.push('<p>'+paragraph.map(value=>inline(value)).join('<br>')+'</p>');
  }
  return output.join('');
}
function placeCard(p,choose=false,preview=null) {
  const metrics=[p.rating!=null?'★ '+p.rating:null,p.average_spend!=null?'参考人均 ¥'+p.average_spend:null,p.relation?.label].filter(Boolean);
  const photos=(p.photos||[]).filter(x=>safeUrl(x.url)).slice(0,2);
  return `<section class="assistant-place" data-card-poi="${e(p.provider_id)}"><div class="assistant-card-title"><h3>${e(p.name)}</h3><span>${e({restaurant:'正餐',tea:'茶馆',cafe:'咖啡',visit:'逛逛'}[p.kind]||'地点')}</span></div>
    ${metrics.length?'<p class="assistant-metrics">'+metrics.map(e).join(' · ')+'</p>':''}
    ${p.reason?'<p>'+e(p.reason)+'</p>':''}${p.address?'<p class="assistant-address">'+e(p.address)+'</p>':''}
    ${p.tags?'<p class="assistant-special"><b>'+(['restaurant','food'].includes(p.kind)?'菜品线索':'地点标签')+'</b> '+e(p.tags.split(/[;,，、]/).slice(0,5).join(' · '))+'</p>':''}
    ${p.opening_today?'<p class="assistant-hours">今日 '+e(p.opening_today)+'</p>':p.opening_hours?'<p class="assistant-hours">营业 '+e(p.opening_hours)+'</p>':''}
    ${photos.length?'<div class="assistant-photos" data-photo-gallery="'+e(JSON.stringify(p.photos||[]))+'">'+photos.map((x,i)=>`<button type="button" data-photo-index="${i}" aria-label="放大查看${e(p.name)}照片"><img src="${e(x.url)}" alt="${e(p.name)}照片" referrerpolicy="no-referrer"></button>`).join('')+'</div>':''}
    <div class="assistant-card-actions"><button data-assistant-map="${e(p.provider_id)}">看地图 ↗</button><button data-assistant-route="${e(p.provider_id)}">查路线</button>${(preview?.place_id===p.provider_id||preview?.place_ids?.includes(p.provider_id))?`<button data-assistant-preview="${e(preview.proposal_id)}">查看调整预览</button>`:`<button ${choose?'data-assistant-choose':'data-assistant-add'}="${e(p.provider_id)}">${choose?'选这个地点':'排入行程'}</button>`}</div></section>`;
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
  return `<details class="assistant-supplier"${block.record_id?` data-source-record-detail="${e(block.record_id)}" tabindex="-1"`:''}><summary>查看${label}提供的建议</summary><p class="assistant-supplier-meta">${label}原文${queried?' · 查询于 '+e(queried):''}</p><div class="assistant-supplier-text">${e(text)}</div>${links.length?'<div class="assistant-supplier-links">'+links.map(source=>`<a href="${e(safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">${e(source.label||source.title||'查看来源')} ↗</a>`).join('')+'</div>':''}</details>`;
}
// Keep references scoped to their own message, including reopened history.
// Supplier record citations are local evidence, never an invented web URL.
export function revealSourceRecord(button) {
  const id=button?.dataset?.sourceRecord;
  if(!id)return false;
  const message=button.closest('.place-chat-message');
  const target=[...(message?.querySelectorAll('[data-source-record-detail]')||[])].find(node=>node.dataset.sourceRecordDetail===id);
  if(!target)return false;
  for(let node=target;node&&node!==message;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
  target.focus({preventScroll:true});
  // scrollIntoView also scrolls overflow:hidden ancestors, which can hide the
  // fixed drawer header/composer after opening a long source. Move only the
  // message viewport, and reveal the source's heading instead of its full text.
  const pane=target.closest('.chat-scroll');
  if(pane){
    const bounds=pane.getBoundingClientRect(),heading=(target.querySelector('summary')||target).getBoundingClientRect();
    if(heading.top<bounds.top+8||heading.bottom>bounds.bottom-8)pane.scrollTop+=heading.top-bounds.top-8;
  }
  return true;
}
function routeCard(block,id) {
  const saved=block;block=locationRoute(block)||block;const expired=!!saved.location_route_ref&&!locationRoute(saved);
  const r=block.route;
  const summary=[r.minutes!=null?'约 '+r.minutes+' 分钟':null,r.walking_m!=null?'步行 '+(r.walking_m>=1000?(r.walking_m/1000).toFixed(1)+' 公里':r.walking_m+' 米'):null,r.transfers!=null&&['transit','subway'].includes(r.mode)?'换乘 '+r.transfers+' 次':null,r.fare?'约 ¥'+r.fare.amount+(r.fare.scope==='per_person'?'/人':''):null].filter(Boolean);
  const stages=[];let walking=[];
  const flush=next=>{
    if(!walking.length)return;
    const distance=walking.reduce((n,s)=>n+(s.distance_m||0),0),roads=[...new Set(walking.map(s=>s.road).filter(Boolean))].slice(0,3);
    stages.push(`<strong>${r.mode==='cycling'?'骑行':r.mode==='driving'?'驾车':'步行'}${distance?'约 '+(distance>=1000?(distance/1000).toFixed(1)+' 公里':Math.round(distance)+' 米'):''}</strong><p>前往${e(next?next.boarding_stop+'站'+(next.entrance?' '+next.entrance:''):block.to.name)}</p>${roads.length?'<small>途经 '+roads.map(e).join('、')+'</small>':''}<details class="route-walk-detail"><summary>展开沿途指引</summary>${walking.map(s=>'<p>'+e(s.instruction)+'</p>').join('')}</details>`);walking=[];
  };
  for(const s of r.steps.filter(s=>s.mode==='transit'||s.instruction)){
    if(s.mode!=='transit'){walking.push(s);continue;}
    flush(s);stages.push(`<strong>${e(s.line)}</strong><p>${e(s.boarding_stop)}${s.entrance?' · '+e(s.entrance)+'进站':''} → ${e(s.alighting_stop)}${s.exit?' · '+e(s.exit)+'出站':''}</p><small>${[s.direction?e(s.direction)+'方向':null,s.stop_count!=null?'乘坐 '+s.stop_count+' 站':null].filter(Boolean).join(' · ')}</small>`);
  }
  flush(null);
  return `<section class="assistant-route"><h3>${e(block.from.name)} → ${e(block.to.name)}</h3><p class="assistant-metrics">${summary.map(e).join(' · ')}</p><ol>${stages.map(s=>'<li>'+s+'</li>').join('')}</ol><div class="assistant-card-actions"><button data-assistant-view-route="${e(id)}">${expired?'更新当前位置路线':'在地图上查看'}</button>${block.navigation_url&&safeUrl(block.navigation_url)?`<a class="assistant-route-link" href="${e(block.navigation_url)}" target="_blank" rel="noopener noreferrer">打开高德导航 ↗</a>`:''}</div></section>`;
}
export function renderBlocks(message) {
  let html='<div class="assistant-prose">'+safeMarkdown(message.content||'',message.sources||[])+'</div>';
  if(message.partial)html+='<p class="assistant-partial-note">'+e(message.partial_note||'回答尚未完成，以上内容已保留。')+'</p>';
  const originals=[];
  for(const block of message.blocks||[]) {
    if(block.type==='location_request'){html+='<section class="assistant-location"><strong>需要本次查询的位置</strong><p>获取当前位置或手动地图选点后，继续刚才的问题。正式行程和待接受方案保持。</p><button type="button" class="primary" data-assistant-location>选择位置并继续</button></section>';continue;}
    if(block.type==='places') {
      html+=block.places.slice(0,3).map(p=>placeCard(p,['awaiting_place','preview'].includes(message.task?.status),message.accepted||message.invalidated?null:message.task?.pending_preview)).join('');
      if(block.places.length>3)html+=`<details class="assistant-more"><summary>再看 ${block.places.length-3} 个选择</summary>${block.places.slice(3).map(p=>placeCard(p,['awaiting_place','preview'].includes(message.task?.status),message.accepted||message.invalidated?null:message.task?.pending_preview)).join('')}</details>`;
    }else if(block.type==='contact'){
      const phone=String(block.phone).split(/[;,，、]/)[0].replace(/[^+\d-]/g,'');
      if(phone.length>=7)html+=`<section class="assistant-contact"><strong>${e(block.name)}</strong><a href="tel:${e(phone)}">拨打门店电话 · ${e(phone)}</a><p class="small">可确认是否需要订位、到店时间和人数。</p></section>`;
    }else if(block.type==='supplier_advice')originals.push(supplierAdvice(block));
    else if(block.type==='route')html+=routeCard(block,message.id+'|'+message.blocks.indexOf(block));
    else if(block.type==='proposal') {
      const p=block.proposal;
      const control=proposalControl(message,p);
      const rows=items=>{const labels=activityLabels(items);return items.map(a=>'<li'+(a.parent_activity_id?' class="proposal-child"':'')+'><span class="proposal-stop-label">'+e(labels.get(a.id))+'</span>'+e(a.name)+' <small>'+e(a.time)+'</small></li>').join('');};
      html+=`<section class="assistant-proposal"><h3>DAY ${p.day} · 调整预览</h3><p>${e(p.summary)}</p><div class="proposal-comparison"><div><small>现在</small><ol class="proposal-stops">${rows(p.before)}</ol></div><div><small>建议</small><ol class="proposal-stops">${rows(p.after)}</ol></div></div><p class="assistant-metrics">${e(p.comparison)}</p>${p.impacts?`<div class="proposal-impacts"><strong>主动修改</strong><ul>${p.impacts.direct.map(x=>`<li>${e(x.name)}：${x.changes.map(e).join("；")}</li>`).join("")||"<li>无</li>"}</ul><strong>后续时刻重算（活动未改）</strong><ul>${p.impacts.derived.map(x=>`<li>${e(x.name)}：${e(x.before)} → ${e(x.after)}；地点、停留与交通方式保留</li>`).join("")||"<li>无</li>"}</ul></div>`:""}<p class="small">${e(p.note||'接受后保存到当前旅行，可撤回。')}</p><p class="small" data-proposal-status="${e(p.id)}">${e(proposalTiming(p))}</p><button class="primary" data-assistant-accept="${e(p.id)}" ${control.disabled?'disabled':''} ${control.refresh?'data-assistant-refresh="'+e(p.id)+'"':''}>${e(control.label)}</button><button class="secondary" data-assistant-recalculate="${e(p.id)}" ${control.disabled?'disabled':''}>重新核算</button></section>`;
    }
  }
  if(!message.blocks?.length&&message.recommendations?.length) html+=message.recommendations.map(p=>placeCard(p,['awaiting_place','preview'].includes(message.task?.status),message.accepted||message.invalidated?null:message.task?.pending_preview)).join('');
  if(message.sources?.length||originals.some(Boolean)) html+=`<details class="chat-sources"><summary>查看资料来源</summary>${(message.sources||[]).map((s,index)=>s.record_id?`<button type="button" class="source-record-link" data-source-record="${e(s.record_id)}">[${index+1}] ${e(s.label||'原始资料')}</button>`:safeUrl(s.url)?`<a href="${e(s.url)}" target="_blank" rel="noopener noreferrer">[${index+1}] ${e(s.label)}</a>`:'').join('')}${originals.join('')}</details>`;
  if(message.steps?.length) html+=`<details class="chat-steps"><summary>查看查询过程</summary>${[...new Set(message.steps.map(x=>typeof x==='string'?x:x.label))].map(x=>'<div>'+e(x)+'</div>').join('')}</details>`;
  return html;
}
