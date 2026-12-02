import {parse} from 'parse5';
import {officialTopicPatterns,officialTopics,publicHttpsUrl} from './official-sources.mjs';
import {chinaDate,dateRanges,dateApplicability,ticketFacts} from './place-fact-validation.mjs';

const clean=s=>String(s||'').normalize('NFKC').replace(/[\t \u00a0]+/g,' ').trim();
const attrs=node=>Object.fromEntries((node.attrs||[]).map(a=>[a.name,a.value]));
const children=node=>node.childNodes||[];
// ASP.NET sites commonly wrap the whole page in a form. It is not a search
// widget by itself, so dropping forms also drops their price tables.
const ignored=new Set(['script','style','noscript','header','footer','nav','svg','input','button']);
const ignoreNode=node=>ignored.has(node.tagName)||/display\s*:\s*none/i.test(attrs(node).style||'')||attrs(node)['aria-hidden']==='true'||/(?:^|[\s_-])(?:header|footer|nav|navbar|menu[a-z]*|breadcrumb|language|banner|share|copyright)(?:$|[\s_-])/.test([attrs(node).class,attrs(node).id].filter(Boolean).join(' '));
const blockTags=new Set(['p','div','section','article','main','li','h1','h2','h3','h4','h5','h6','tr','br']);
function plain(node) {
  if(ignoreNode(node))return '';
  if(node.nodeName==='#text')return node.value;
  const text=children(node).map(plain).join('');
  return blockTags.has(node.tagName)?'\n'+text+'\n':text;
}
function descendants(node,test,output=[]) {if(test(node))output.push(node);for(const child of children(node))descendants(child,test,output);return output;}

export function tableGrid(table) {
  const rows=descendants(table,n=>n.tagName==='tr'),grid=[];
  for(const [r,row] of rows.entries()) {
    grid[r]||=[];let c=0;
    for(const cell of children(row).filter(n=>['td','th'].includes(n.tagName))) {
      while(grid[r][c]!==undefined)c++;
      const a=attrs(cell),rs=Math.min(100,Math.max(1,Number(a.rowspan)||1)),cs=Math.min(30,Math.max(1,Number(a.colspan)||1));
      const value=clean(plain(cell)).replace(/\n+/g,' / ');
      for(let dr=0;dr<rs;dr++){grid[r+dr]||=[];for(let dc=0;dc<cs;dc++)grid[r+dr][c+dc]=value;}
      c+=cs;
    }
  }
  return grid.filter(row=>row.some(Boolean));
}

export function tableBlocks(grid,topics,visitDate,{reference=chinaDate()}={}) {
  const result=[];let title='',headers=[],start=0;
  for(const [i,row] of grid.entries()){
    const unique=[...new Set(row.filter(Boolean))];
    if(unique.length===1&&row.length>1){title=unique[0];start=i+1;continue;}
    if(row.some(c=>/票种|票型|门票类型|价格|票价|项目名称|表演节目|演出名称|展览名称/.test(c))){headers=row;start=i+1;break;}
    if(i>=2)break;
  }
  if(!headers.length){headers=(grid[start]||[]).map((_,i)=>'列'+(i+1));}
  const tableTopics=officialTopics(title+' '+headers.join(' '));
  if(tableTopics.length&&!topics.some(t=>tableTopics.includes(t)||t==='reservation'&&tableTopics.includes('ticket')))return [];
  const inherited=dateRanges(title,reference),dateHeaders=headers.map(h=>dateRanges(h,reference));
  for(const row of grid.slice(start)){
    if(new Set(row.filter(Boolean)).size===1){
      if(/温馨提示|临时.*(?:更改|停演)/.test(row[0]))result.push({text:row[0],topics:tableTopics,format:'notice',date_check:{status:'unknown',ranges:[]},ticket_facts:[]});
      continue;
    }
    const cells=[];let activeTimes=false,hasTimedColumns=false;
    for(const [i,value] of row.entries()){
      if(!value)continue;
      if(dateHeaders[i]?.length){
        hasTimedColumns=true;
        if(visitDate&&dateApplicability(headers[i],visitDate,{reference,inherited}).status==='outside')continue;
        if(!/^[/／\s-]+$/.test(value))activeTimes=true;
      }
      cells.push(`${headers[i]||'说明'}：${value}`);
    }
    if(hasTimedColumns&&!activeTimes)continue;
    const text=[title,...cells].filter(Boolean).join('；');
    if(!text)continue;
    result.push({text,topics:tableTopics.length?tableTopics:topics,format:'table_row',date_check:dateApplicability(text,visitDate,{reference,inherited}),ticket_facts:ticketFacts(text)});
  }
  return result;
}

export function parseOfficialHtml(html,url,topics,visitDate,options={}) {
  const document=parse(html),titleNode=descendants(document,n=>n.tagName==='title')[0];
  const title=clean(plain(titleNode||{})),links=[],images=[],tables=[];
  // Extract navigation for bounded column discovery, but don't present it as
  // paragraph evidence or read decorative images in it.
  for(const anchor of descendants(document,n=>n.tagName==='a')){
    const a=attrs(anchor),href=publicHttpsUrl(a.href,url),label=clean(plain(anchor));
    if(href&&label)links.push({url:href,label,topics:officialTopics(label)});
  }
  function visit(node) {
    if(ignoreNode(node))return '';
    if(node.tagName==='table') {tables.push(...tableBlocks(tableGrid(node),topics,visitDate,options));return '\n\n';}
    if(node.tagName==='img') {
      const a=attrs(node),rawSrc=a['data-src']||a.src,src=rawSrc?publicHttpsUrl(rawSrc,url):null,label=clean(a.alt||a.title);
      const context=clean(plain(node.parentNode||{})).slice(0,240);
      const score=topics.some(t=>officialTopicPatterns[t]?.test(label))?4:topics.some(t=>officialTopicPatterns[t]?.test(context))?2:topics.some(t=>officialTopicPatterns[t]?.test(title))?1:0;
      if(src&&score&&!/logo|icon|banner|menu\d|weix|sina|二维码|公众号|微信|抖音|微博/i.test(label+' '+src)&&!(score<4&&/\/(?:img|images)\//.test(src)))images.push({url:src,label,context,score});
      return '';
    }
    if(node.nodeName==='#text')return node.value;
    const text=children(node).map(visit).join('');
    return blockTags.has(node.tagName)?'\n\n'+text+'\n\n':text;
  }
  const main=descendants(document,n=>n.tagName==='main'||n.tagName==='article'||attrs(n).id==='content'||attrs(n).class?.split(/\s+/).includes('content')).filter(n=>plain(n).replace(/\s/g,'').length>200).sort((a,b)=>plain(b).length-plain(a).length)[0]||document;
  const text=visit(main).replace(/[ \t]+/g,' ').replace(/\n\s*\n(?:\s*\n)+/g,'\n\n').trim();
  return {title,content:text,blocks:tables,links:[...new Map(links.map(l=>[l.url,l])).values()],images:[...new Map(images.map(i=>[i.url,i])).values()].sort((a,b)=>b.score-a.score)};
}

// Keep complete semantic units and their headings. In particular, multiline
// Markdown rows must not be split at blank lines in a cell or at punctuation.
export function officialTextBlocks(content,topics,visitDate,options={}) {
  const text=String(content||'').normalize('NFKC').replace(/\r\n?/g,'\n'),blocks=[],used=new Set();
  const lines=text.split('\n');
  // Compute scope before event-card extraction removes metadata lines from
  // ordinary prose. Otherwise a later price loses its 活动时间 field.
  let sourceRanges=[];const lineRanges=lines.map(line=>{
    const part=clean(line);
    if(part&&part.length<60&&!/[：:]|\d\s*元|[¥￥]/.test(part)&&
      (/^#{1,6}\s/.test(part)||part.length<13&&!/[0-9]|[，,]/.test(part)))sourceRanges=[];
    if(/^(?:活动时间|举办时间|展期|适用日期|优惠时间|执行日期)[：:]/.test(part)){
      const ranges=dateRanges(part,options.reference);if(ranges.length)sourceRanges=ranges;
    }
    return sourceRanges;
  });
  // A season, an entrance name and its time range often occupy three separate
  // DOM blocks. Keep that original order before ordinary paragraph selection.
  if(topics.includes('opening')){
    let period='',previous='';
    for(const line of lines.map(clean).filter(Boolean)){
      const range=/^\d{1,2}:\d{2}\s*(?:[-—–~～]|至|到)\s*\d{1,2}:\d{2}$/.test(line);
      if(range && previous && previous.length<180 && /园|馆|厅|门|入口|院|楼|台|廊|展|检票|游客/.test(previous)){
        blocks.push({text:[period,previous,line].filter(Boolean).join('\n'),topics:['opening'],format:'opening_window',access_label:previous});
      }else if(line.length<100 && !/\d:\d/.test(line) && dateRanges(line,options.reference).length){
        period=line;
      }else if(/^#{1,4}\s/.test(line) && !/开放|时间|旺季|淡季|夏季|冬季/.test(line))period='';
      previous=line;
    }
  }
  // Standard Markdown tables (including a single scoped row from a city guide).
  let tableHeader='';
  const multilineTable=/^[^|\n]*(?:门票种类|门票类型|票种|票价)[^|\n]*\|/m.test(text);
  for(let i=0;i<lines.length;i++){
    if(multilineTable)break;
    if(!/^\s*\|/.test(lines[i]))continue;
    const cells=lines[i].split('|').map(clean).filter(Boolean);
    if(cells.length<2)continue;
    used.add(i);
    if(cells.every(c=>/^[-: ]+$/.test(c)))continue;
    if(cells.some(c=>/^(?:展览名称|展览时间|展览地点|票种|票价|门票类型)$/.test(c))){tableHeader=lines[i];continue;}
    blocks.push({text:[tableHeader,lines[i]].filter(Boolean).join('\n'),topics,format:'table_row'});
  }
  // An event detail page may put its name, date and venue in adjacent list
  // items. Keep that record together instead of clipping around the POI name.
  const eventCard=/^(#{1,6}[^\n]+)\s*\n+(- 时间\s*\n- [^\n]+\s*\n- 地点\s*\n- [^\n]+)/m.exec(text);
  if(eventCard&&topics.includes('activities'))blocks.push({text:eventCard[1]+'\n'+eventCard[2],topics:['activities'],format:'event'});
  for(let i=0;i<lines.length;i++){
    if(used.has(i))continue;
    if(/展览时间|(?:展期|时间)[：:]/.test(lines[i])&&(/20\d{2}年/.test(lines[i])||dateRanges(lines[i],options.reference).length)){
      let from=Math.max(0,i-1);while(from>0&&!lines[from].trim())from--;
      let next=i+1;while(next<lines.length&&!lines[next].trim())next++;
      const to=/展览地点|展厅|场地/.test(lines[next]||'')?next+1:i+1;
      blocks.push({text:lines.slice(from,to).join('\n'),topics:['activities'],format:'event'});
      for(let k=from;k<to;k++)used.add(k);
    }
  }
  const remaining=lines.map((line,i)=>used.has(i)?'':line).join('\n');
  const starts=[...remaining.matchAll(/^(?![ \t]*\|)([^|\n]{1,100})[ \t]*\|/gm)].filter(m=>!/^[-\s:]+$/.test(m[1]));
  let prose=remaining;
  if(starts.length>=2&&starts.some(m=>remaining.slice(m.index,remaining.indexOf('\n',m.index)===-1?remaining.length:remaining.indexOf('\n',m.index)).split('|').filter(Boolean).length>=2)){
    const header=starts[0][1].includes('种类')||/类型|票种|票价|价格|地点/.test(starts[0][0])?remaining.slice(starts[0].index,starts[1].index).trim():'';
    for(let i=header?1:0;i<starts.length;i++)blocks.push({text:[header,remaining.slice(starts[i].index,starts[i+1]?.index||remaining.length).trim()].filter(Boolean).join('\n'),topics,format:'table_row'});
    prose=remaining.slice(0,starts[0].index);
  }
  let heading='';
  for(const part of prose.split(/\n\s*\n/).map(clean).filter(Boolean)) {
    if(/^\d+[、.、]?\s*$/.test(part))continue;
    if(part.length<60&&!/[。；]/.test(part)&&!/[0-9][.:：][0-9]|\d\s*元/.test(part)){
      if(officialTopics(part).length||part.length<13&&!/[0-9]|[，,]/.test(part)||/^[#\d一二三四五六七八九十]+[、.：:\s]/.test(part))heading=part;
    }
    const selected=officialTopics(heading+' '+part);
    if(!selected.some(t=>topics.includes(t)))continue;
    if(part===heading||/^\d+[、.、]?\s*$/.test(part))continue;
    const sourceLine=lines.findIndex(line=>clean(line)===part.split('\n').at(-1).trim());
    blocks.push({text:[heading&&heading!==part?heading:'',part].filter(Boolean).join('\n'),topics:selected,format:'paragraph',inherited_ranges:lineRanges[sourceLine]});
  }
  return blocks.map(({inherited_ranges,...block})=>({...block,date_check:dateApplicability(block.text,visitDate,{...options,...(inherited_ranges?.length&&{inherited:inherited_ranges})}),ticket_facts:ticketFacts(block.text)}));
}

export function selectOfficialBlocks(blocks,{maxChars=18000}={}) {
  const selected=[],seen=new Set();let length=0;
  for(const block of blocks){
    const text=block.text?.trim();const key=JSON.stringify([text,block.product_entity,block.product_name,block.conditions,block.selected_date]);if(!text||seen.has(key)||block.date_check?.status==='outside')continue;
    // Exclude a whole excess block, never cut a price or a condition in half.
    if(length+text.length>maxChars)continue;
    seen.add(key);length+=text.length;selected.push({...block,text});
  }
  return selected;
}
