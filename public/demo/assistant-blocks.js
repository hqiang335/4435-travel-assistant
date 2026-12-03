import {proposalTiming} from './conversation-proposal.js';
import {locationRoute} from './location-routes.js';
import {mealBreakLabel} from './meal-breaks.js';
import {time as clockTime} from './core.js';
import {linkDestination} from './markdown-links.js';
import {placeShelf,shelfNames} from './day-shortlists.js';
import {activityLabels} from './trip-groups.js';
import {mobileNavigation,navigationUrl} from './navigation.js';
export const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const e=escapeHTML;
function safeUrl(value) {try{const u=new URL(value);return (u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='dpurl.cn')&&!u.username&&!u.password?u.href:'';}catch{return '';}}
export function safeMarkdown(text,sources=[]) {
  const inline=(value,depth=0)=>{
    if(depth>3)return e(value);
    const pattern=/(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(|\[[a-zA-Z][a-zA-Z0-9_-]*\])/g;
    let html='',at=0;
    let match;
    while((match=pattern.exec(value))){
      html+=e(value.slice(at,match.index));const token=match[0];at=match.index+token.length;
      if(token.startsWith('`'))html+='<code>'+e(token.slice(1,-1))+'</code>';
      else if(token.startsWith('**'))html+='<strong>'+inline(token.slice(2,-2),depth+1)+'</strong>';
      else if(token.startsWith('*'))html+='<em>'+inline(token.slice(1,-1),depth+1)+'</em>';
      else {
        if(token.endsWith('](')){
          const link=linkDestination(value,at);
          if(!link){html+=e(token);continue;}
          at=pattern.lastIndex=link.end;
          const url=safeUrl(link.url),label=inline(token.slice(1,-2),depth+1);
          html+=url?`<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`:label;
          continue;
        }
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
function placeCard(p) {
  const shelf=placeShelf(p);
  const metrics=p.supplier_name?[]:[p.rating!=null?'★ '+p.rating:null,p.average_spend!=null?'参考人均 ¥'+p.average_spend:null,p.relation?.label].filter(Boolean);
  if(p.location_origin){
    if(Number.isFinite(p.straight_distance_m))metrics.push('直线 '+Math.round(p.straight_distance_m)+' 米');
    metrics.push(p.walking_minutes!=null?'步行约 '+p.walking_minutes+' 分钟':'步行时间待核实');
    if(['restaurant','food','cafe','tea'].includes(p.kind)&&p.average_spend==null)metrics.push('人均价格待核实');
  }
  const gallery=(p.photos||[]).filter(x=>safeUrl(x.url)),photos=gallery.slice(0,2);
  const alias=p.venue_alias;
  const distance=alias?.distance_m!=null&&alias.anchor?'距'+alias.anchor+'约 '+(alias.distance_m/1000).toFixed(1)+' 公里（直线）':'';
  const where=alias?.basis==='geocoded_address'?['距平台门牌定位约 '+(Math.round(alias.address_gap_m/10)*10||1)+' 米',distance].filter(Boolean).join('，'):
    alias?.basis==='street_address'?'门牌一致':alias?.basis==='name_variant'?'商号和分店名称相符':alias?.basis==='location_name'?'地标一致':distance||'位置相符';
  const mapName=alias?'<p class="assistant-address">'+(alias.basis==='unique_near_anchor'?'按附近位置匹配，高德标为':'高德标为')+'<strong>'+e(p.name)+'</strong>。'+e(where)+'。</p>':'';
  return `<section class="assistant-place" data-card-poi="${e(p.provider_id)}"><div class="assistant-card-title"><h3>${p.supplier_rank?e(p.supplier_rank)+'. ':''}${e(p.supplier_name||p.name)}</h3><span>${e({restaurant:'正餐',food:'餐饮',tea:'茶馆',cafe:'咖啡',visit:'逛逛',hotel:'住宿',toilet:'卫生间',service:'生活服务'}[p.kind]||'地点')}</span></div>
    ${mapName}
    ${metrics.length?'<p class="assistant-metrics">'+metrics.map(e).join(' · ')+'</p>':''}
    ${p.reason?'<p>'+e(p.reason)+'</p>':''}${p.address?'<p class="assistant-address">'+e(p.address)+'</p>':''}
    ${p.tags&&!p.supplier_name?'<p class="assistant-special"><b>'+(['restaurant','food'].includes(p.kind)?'菜品线索':'地点标签')+'</b> '+e(p.tags.split(/[;,，、]/).slice(0,5).join(' · '))+'</p>':''}
    ${!p.supplier_name&&(p.opening_today||p.opening_hours)?'<p class="assistant-hours">'+(p.opening_today?'今日 ':'营业 ')+e(p.opening_today||p.opening_hours)+'</p>':''}
    ${photos.length?'<div class="assistant-photos">'+photos.map((x,i)=>`<button type="button" class="photo-open" data-photo-gallery="${e(JSON.stringify(gallery))}" data-photo-index="${i}" aria-label="查看${e(p.name)}照片"><img src="${e(x.url)}" alt="${e(p.name)}照片" referrerpolicy="no-referrer"></button>`).join('')+'</div>':''}
    <div class="assistant-card-actions"><button data-assistant-map="${e(p.provider_id)}">看地图 ↗</button><button data-assistant-route="${e(p.provider_id)}">怎么去</button><button data-assistant-add="${e(p.provider_id)}">排入行程</button>${shelf?'<button data-assistant-shelf="'+e(p.provider_id)+'" data-kind="'+shelf+'">存入'+shelfNames[shelf]+'备选</button>':''}</div></section>`;
}
function overnightChoices(block,offered,accepted){
  const {night,evening,morning}=block;
  const leg=(l,from)=>l?from+e(l.label)+'约 '+e(l.minutes)+' 分钟':from+'耗时待核对';
  const cards=(block.choices||[]).map(c=>{
    const url=safeUrl(c.url),hotel=c.place?.provider_id;
    const body=c.evening||c.morning?leg(c.evening,'到店')+'，'+leg(c.morning,'次晨'):c.place?'已定位，接驳时间待查。':'飞猪在'+e(c.near)+'周边推荐，地图分店待核对。';
    return '<li><strong>'+e(c.name)+'</strong><small>'+body+(c.lateBy?' · 按计划预计晚 '+e(c.lateBy)+' 分钟到':'')+'</small>'+
      (url?'<a href="'+e(url)+'" target="_blank" rel="noopener noreferrer">飞猪详情 ↗</a>':'')+
      (hotel?'<button data-assistant-shelf="'+e(hotel)+'" data-kind="stay" data-night="'+e(night)+'" '+(offered&&!accepted?'disabled':'')+'>存入第 '+e(night)+' 晚备选</button>':'')+'</li>';
  }).join('');
  const hint=cards&&offered&&!accepted?'采纳分天方案后，可逐家存入住宿备选。':!cards&&!block.saved?.length?'飞猪本轮未返回可展示的门店。可以从这两个地标附近继续找。':'';
  return '<section class="assistant-proposal planned-stays"><h3>第 '+e(night)+' 晚住哪里</h3><p>晚上从<strong>'+e(evening)+'</strong>结束，次晨先去<strong>'+e(morning)+'</strong>。</p>'+
    (cards?'<ul>'+cards+'</ul>':'')+(block.saved?.length?'<small>已有备选：'+block.saved.map(e).join('、')+'，可在住宿栏比较两段通勤。</small>':'')+(hint?'<small>'+hint+'</small>':'')+'</section>';
}
function supplierAdvice(block) {
  const label={meituan:'美团',flyai:'飞猪'}[block.provider]||'旅行平台';
  const date=new Date(block.queried_at);
  const queried=Number.isNaN(date.getTime())?'':date.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'});
  // Preserve permitted links in the admitted excerpt and in older saved answers.
  const links=(block.sources||[]).filter(source=>safeUrl(source.url));
  const text=String(block.full_text||block.text||'');
  if(!text)return '';
  const excerpt=block.full_text&&block.text&&block.text!==block.full_text?'<details><summary>本次采用的资料摘录</summary>'+safeMarkdown(block.text)+'</details>':'';
  const description=block.full_text?'平台完整返回 · 生成建议':block.reviewed_excerpt?'本次采用的资料摘录':'平台返回';
  return `<details class="assistant-supplier"${block.record_id?` data-source-record-detail="${e(block.record_id)}" tabindex="-1"`:''}><summary>查看${label}提供的建议</summary><p class="assistant-supplier-meta">${label} · ${description}${queried?' · 查询于 '+e(queried):''}</p><div class="assistant-supplier-text">${safeMarkdown(text)}</div>${excerpt}${links.length?'<div class="assistant-supplier-links">'+links.map(source=>`<a href="${e(safeUrl(source.url))}" target="_blank" rel="noopener noreferrer">${e(source.label||source.title||'查看来源')} ↗</a>`).join('')+'</div>':''}</details>`;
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
  const pane=target.closest('.chat-scroll,.dialog-body');
  if(pane){
    const bounds=pane.getBoundingClientRect(),heading=(target.querySelector('summary')||target).getBoundingClientRect();
    if(heading.top<bounds.top+8||heading.bottom>bounds.bottom-8)pane.scrollTop+=heading.top-bounds.top-8;
  }
  return true;
}
function routeCard(block,id,index) {
  const original=locationRoute(block);
  if(!original){
    return '<section class="assistant-route"><h3>'+e(block.from.name)+' → '+e(block.to.name)+'</h3><p>上次查询约 '+e(block.route.minutes)+' 分钟。</p><button type="button" class="secondary" data-position-route="'+e(block.to.provider_id)+'" data-mode="'+e(block.route.mode)+'" data-destination-name="'+e(block.to.name)+'">从现在的位置重新查</button></section>';
  }
  block=original;
  const r=block.route;
  const cycling=r.mode==='cycling';
  const nav=cycling ? (mobileNavigation() ? navigationUrl(block.from,block.to,'cycling',true) : null) : block.navigation_url;
  const distance=cycling ? r.distance_m : r.walking_m;
  const summary=[r.minutes!=null?'约 '+r.minutes+' 分钟':null,distance!=null?(cycling?'骑行 ':'步行 ')+(distance>=1000?(distance/1000).toFixed(1)+' 公里':distance+' 米'):null,r.transfers!=null&&['transit','subway'].includes(r.mode)?'换乘 '+r.transfers+' 次':null,r.fare?'约 ¥'+r.fare.amount+(r.fare.scope==='per_person'?'/人':''):null].filter(Boolean);
  const stages=[];let walking=[];
  const flush=next=>{
    if(!walking.length)return;
    const distance=walking.reduce((n,s)=>n+(s.distance_m||0),0),roads=[...new Set(walking.map(s=>s.road).filter(Boolean))].slice(0,3);
    stages.push(`<strong>${cycling?'骑行':r.mode==='driving'?'驾车':'步行'}${distance?'约 '+(distance>=1000?(distance/1000).toFixed(1)+' 公里':Math.round(distance)+' 米'):''}</strong><p>前往${e(next?next.boarding_stop+'站'+(next.entrance?' '+next.entrance:''):block.to.name)}</p>${roads.length?'<small>途经 '+roads.map(e).join('、')+'</small>':''}<details class="route-walk-detail"><summary>展开沿途指引</summary>${walking.map(s=>'<p>'+e(s.instruction)+'</p>').join('')}</details>`);walking=[];
  };
  for(const s of r.steps.filter(s=>s.mode==='transit'||s.instruction)){
    if(s.mode!=='transit'){walking.push(s);continue;}
    flush(s);stages.push(`<strong>${e(s.line)}</strong><p>${e(s.boarding_stop)}${s.entrance?' · '+e(s.entrance)+'进站':''} → ${e(s.alighting_stop)}${s.exit?' · '+e(s.exit)+'出站':''}</p><small>${[s.direction?e(s.direction)+'方向':null,s.stop_count!=null?'乘坐 '+s.stop_count+' 站':null].filter(Boolean).join(' · ')}</small>`);
  }
  flush(null);
  return `<section class="assistant-route"><h3>${e(block.from.name)} → ${e(block.to.name)}</h3><p class="assistant-metrics">${summary.map(e).join(' · ')}</p><ol>${stages.map(s=>'<li>'+s+'</li>').join('')}</ol><div class="assistant-card-actions"><button data-assistant-view-route="${e(id)}" data-block-index="${index}">在地图上查看</button>${nav&&safeUrl(nav)?`<a class="assistant-route-link" href="${e(nav)}" target="_blank" rel="noopener noreferrer">打开高德导航 ↗</a>`:''}</div></section>`;
}
export function renderBlocks(message) {
  const venues=(message.blocks||[]).filter(b=>b.type==='venue_source'&&b.status!=='unavailable');
  const allPlaces=(message.blocks||[]).filter(b=>b.type==='places').flatMap(b=>b.places);
  const mapped=new Set(allPlaces.map(p=>p.provider_id)).size;
  let html='';
  const draft=message.blocks?.find(b=>b.type==='itinerary_draft');
  if(draft)html+='<div class="assistant-venue-source"><span>DAY '+e(draft.days?.join('、')||draft.day)+' · 行程草案</span><small>供讨论，尚未排入行程</small></div>';
  const guide=message.blocks?.find(b=>b.type==='guide_source');
  if(message.blocks?.some(b=>b.type==='guide_followup_source'))html+='<div class="assistant-venue-source"><span>旅行助手 · 依据上轮攻略</span></div>';
  if(guide){
    const authors=(guide.authors||[]).map(id=>({flyai:'飞猪',meituan:'美团'})[id]).filter(Boolean);
    const minutes=guide.visit?.minutes;
    const visit=Number.isInteger(minutes)&&minutes>0?'<small>第 '+e(guide.visit.day)+' 天已排 '+minutes+' 分钟</small>':'';
    if(authors.length)html+='<div class="assistant-venue-source"><span>'+authors.join('、')+(guide.supporting?' · 游览资料':'攻略')+'</span>'+visit+(guide.verified?'<small>附来源核对</small>':'')+'</div>';
  }
  if(venues.length){
    const providers=[...new Set(venues.map(v=>({flyai:'飞猪',meituan:'美团'})[v.provider]).filter(Boolean))];
    if(providers.length)html+='<div class="assistant-venue-source"><span>'+providers.join('、')+(venues.some(v=>v.supporting)?' · 选店资料':'推荐')+'</span>'+(mapped?'<button type="button" data-venue-map="'+e(message.id)+'">在地图上看 '+mapped+' 家 ↗</button>':'')+'</div>';
  }
  html+='<div class="assistant-prose">'+safeMarkdown(message.content||'',message.sources||[])+'</div>';
  // 一键跟进：把助手追问渲染成可点击按钮（如"需要我生成可保存的预览吗？"）。
  if(Array.isArray(message.suggestions)&&message.suggestions.length)
    html+='<div class="planning-prompts assistant-suggestions">'+message.suggestions.map(s=>'<button type="button" data-chat-prompt="'+e(s)+'">'+e(String(s).replace(/[？?。]$/,''))+'</button>').join('')+'</div>';
  const names=new Set(venues.flatMap(v=>v.venues||[])),ambiguous=venues.flatMap(v=>v.ambiguous||[]);
  if(names.size>mapped)html+='<p class="small">'+(mapped?'部分门店':'这些门店')+'的位置尚未确认，可通过平台原文核对分店。</p>';
  if(ambiguous.length){
    html+='<details class="chat-sources"><summary>查看待区分的分店</summary>'+ambiguous.map(v=>'<strong>'+e(v.name)+'</strong>'+v.options.filter(p=>safeUrl(p.url)).map(p=>'<a href="'+e(safeUrl(p.url))+'" target="_blank" rel="noopener noreferrer">'+e(p.name)+(p.address?' · '+e(p.address):'')+'</a>').join('')).join('')+'</details>';
  }
  if(message.partial)html+='<p class="assistant-partial-note">'+e(message.partial_note||'回答尚未完成，以上内容已保留。')+'</p>';
  const originals=[];
  for(const [index,block] of (message.blocks||[]).entries()) {
    if(block.type==='location_request'){
      html+='<section class="assistant-location"><strong>这次查询需要一个位置</strong><p>使用设备位置或在地图上选择出发点。</p><button type="button" class="primary" data-assistant-location>选择位置并继续</button></section>';continue;
    }
    if(block.type==='places') {
      html+=block.places.slice(0,3).map(placeCard).join('');
      if(block.places.length>3)html+=`<details class="assistant-more"><summary>再看 ${block.places.length-3} 个选择</summary>${block.places.slice(3).map(placeCard).join('')}</details>`;
    }else if(block.type==='overnight_choices'){
      html+=overnightChoices(block,message.blocks.some(b=>b.type==='proposal'),message.accepted);
    }else if(block.type==='contact'){
      const phone=String(block.phone).split(/[;,，、]/)[0].replace(/[^+\d-]/g,'');
      if(phone.length>=7)html+=`<section class="assistant-contact"><strong>${e(block.name)}</strong><a href="tel:${e(phone)}">拨打门店电话 · ${e(phone)}</a><p class="small">可确认是否需要订位、到店时间和人数。</p></section>`;
    }else if(block.type==='supplier_advice')originals.push(supplierAdvice(block));
    else if(block.type==='route')html+=routeCard(block,message.id,index);
    else if(block.type==='proposal') {
      const p=block.proposal;
      const rows=(items,next)=>{
        const labels=activityLabels(items.filter(a=>!a.hotel_boundary));
        return items.map(a=>{
          const earliest=next?.activities?.find(row=>row.id===a.id)?.earliest_start;
          const timing=a.start==null&&earliest>0?a.time+' · 草案最早 '+clockTime(earliest):a.time;
          return '<li'+(a.parent_activity_id?' class="proposal-child"':'')+'><span class="proposal-stop-label">'+(a.hotel_boundary?'宿':e(labels.get(a.id)))+'</span>'+e(a.name)+
          (a.hotel_boundary?' · '+(a.hotel_boundary==='departure'?'出发':'到店'):a.locked?' · 已锁定':a.day_pinned?' · 固定日期':'')+' <small>'+e(timing)+'</small>'+
          (a.leg?'<small>'+e(a.leg.label)+' · '+(a.leg.minutes==null?'耗时待定':e(a.leg.minutes)+' 分钟')+'</small>':'')+
          (a.breaks||[]).filter(b=>b.meal==='rest').map(b=>'<small class="proposal-meal-break">'+e(mealBreakLabel(b,clockTime))+'</small>').join('')+'</li>'+
          (a.breaks||[]).filter(b=>b.meal!=='rest').map(b=>'<li class="proposal-reserved-meal"><span class="proposal-stop-label">餐</span><strong>'+e(mealBreakLabel(b,clockTime))+'</strong><small>餐馆待定</small></li>').join('');
        }).join('');
      };
      const estimates=p.policy?.updates||[];
      const durations=estimates.length?'<details class="guide-durations"><summary>游览时长依据 · '+estimates.length+' 站</summary><ul>'+estimates.map(u=>{
        const row=p.after.find(a=>a.id===u.id),old=p.before.find(a=>a.id===u.id);
        const period=p.policy.timing?.find(t=>t.id===u.id);
        const timing=period?'<br><small>'+e(period.quote)+'</small> '+safeMarkdown('['+period.source+']',message.sources):'';
        return row?'<li><strong>'+e(row.name)+'</strong> · '+e(old?.duration)+' → '+e(u.minutes)+' 分钟<br><small>'+e(u.quote)+'</small> '+safeMarkdown('['+u.source+']',message.sources)+timing+'</li>':'';
      }).join('')+'</ul></details>':'';
      const transport=p.operation==='transport';
      const legs=p.after.filter(a=>a.leg);
      const comparison=(before,after)=>'<div class="proposal-comparison"><div><small>现在</small>'+(before.length?'<ol class="proposal-stops">'+rows(before)+'</ol>':'<p class="small">当天暂无已保存站点</p>')+'</div><div><small>建议</small><ol class="proposal-stops">'+rows(after,p.next)+'</ol></div></div>';
      const multi=p.operation==='multi_day'||p.scope_days?.length>1;
      const impact=p.impacts?.direct.length?'<div class="proposal-impact"><strong>主动修改</strong><ul>'+p.impacts.direct.map(r=>'<li>'+e(r.name)+' · '+e(r.changes.join('，'))+'</li>').join('')+'</ul>'+
        (p.impacts.derived.length?'<details><summary>随之调整的时刻 · '+p.impacts.derived.length+' 站</summary><ul>'+p.impacts.derived.map(r=>'<li>'+e(r.name)+' · '+e(r.before)+' → '+e(r.after)+'</li>').join('')+'</ul></details>':'')+'</div>':'';
      const content=multi?impact+p.scope_days.map(d=>'<h4>第 '+e(d)+' 天 · '+e(p.next.days[d-1].date)+'</h4>'+comparison(p.before.filter(a=>a.day===d),p.after.filter(a=>a.day===d))).join(''):transport?'<ol class="proposal-transport">'+legs.map(({name,leg})=>{
        const alternatives=leg.compared.filter(c=>c.mode!==leg.mode).map(c=>c.minutes!=null?c.label+'约 '+c.minutes+' 分钟':c.status==='departure_unknown'?'出发时间待定，公共交通尚未比较':c.label+'暂无耗时');
        const detail=[leg.note,...alternatives].filter(Boolean).join('，');
        return '<li><strong>'+e(leg.from)+' → '+e(name)+'</strong><span>'+e(leg.label)+'约 '+e(leg.minutes)+' 分钟'+(leg.lines.length?' · '+e(leg.lines.join(' → ')):'')+'</span>'+(detail?'<small>'+e(detail)+'</small>':'')+'</li>';
      }).join('')+'</ol>':impact+comparison(p.before,p.after);
      const driving=legs.some(a=>a.leg.mode==='driving'||a.leg.compared.some(c=>c.mode==='driving'&&c.minutes!=null));
      const travel=p.route_minutes===null||/\bnull\s*分钟/u.test(p.comparison||'')?'部分接驳待核对，暂未计算合计时间。':p.comparison;
      html+=`<section class="assistant-proposal"><h3>${multi?'多日调整预览':'DAY '+e(p.day)+' · '+(transport?'交通安排':'调整预览')}</h3><p>${e(p.summary)}</p>${content}${durations}<p class="assistant-metrics">${e(travel)}</p>${driving?'<small>驾车按查询时路况估算，打车另留接驾时间。</small>':''}<p class="small">${e(p.note||'接受后保存到当前旅行，可撤回。')}</p><p class="small" data-proposal-status="${e(p.id)}">${e(proposalTiming(p))}</p><button class="primary" data-assistant-accept="${e(p.id)}" ${message.accepted?'disabled data-previously-accepted':''}>${message.accepted?'已保存到行程':'接受并更新行程'}</button><button class="secondary" data-assistant-recalculate="${e(p.id)}">重新核算</button></section>`;
    }
  }
  if(!message.blocks?.length&&message.recommendations?.length) html+=message.recommendations.map(placeCard).join('');
  if(message.sources?.length||originals.some(Boolean)) html+=`<details class="chat-sources"><summary>查看资料来源</summary>${(message.sources||[]).map((s,index)=>s.record_id?`<button type="button" class="source-record-link" data-source-record="${e(s.record_id)}">[${index+1}] ${e(s.label||'原始资料')}</button>`:safeUrl(s.url)?`<a href="${e(s.url)}" target="_blank" rel="noopener noreferrer">[${index+1}] ${e(s.label)}</a>`:'').join('')}${originals.join('')}</details>`;
  if(message.steps?.length) html+=`<details class="chat-steps"><summary>查看查询过程</summary>${[...new Set(message.steps.map(x=>typeof x==='string'?x:x.label))].map(x=>'<div>'+e(x)+'</div>').join('')}</details>`;
  return html;
}
