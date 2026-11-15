// Select explicitly named sections/rows in multi-place guides before composition.
// This is scope selection, not fact verification; publisher/date status is retained.
export function focusedPlaceExcerpt(body,name) {
 if(typeof body!=='string'||!name)return null;
 const raw=body.normalize('NFKC'),target=name.normalize('NFKC').split('(')[0].trim();
 const venue=/(?:博物馆|博物院|科技馆|美术馆|科幻馆|动物园|公园|欢乐谷|熊猫基地|熊猫谷|纪念馆|故居|景区|旅游区|天台山|青城山|都江堰|武侯祠|杜甫草堂|青羊宫)$/;
 const headings=[...raw.matchAll(/(?:^|[\n\s])(?:#{1,6}\s*)?([一二三四五六七八九十]+)[、.]\s*([^\s|。:：]{2,35})/g)].filter(m=>venue.test(m[2]));
 const sections=[];
 if(new Set(headings.map(m=>m[2])).size>1)for(let i=0;i<headings.length;i++)if(headings[i][2]===target)sections.push(raw.slice(headings[i].index,headings[i+1]?.index||raw.length).trim());
 const rows=[];
 // Normal Markdown tables retain their row boundaries.
 for(const line of raw.split('\n')){
  if(!line.includes('|'))continue;const cells=line.split('|').map(x=>x.trim()).filter(Boolean);
  if(cells.length>=2&&cells.length<=6&&cells.some(cell=>cell===target))rows.push(line.trim());
 }
 // Some Search providers flatten tables into one line. A venue followed by a
 // separator starts the next row, so it cannot donate its prices or conditions.
 const rowStarts=[...raw.matchAll(/(?:^|[\s|])([^\s|。:：]{2,35})\s*\|/g)].filter(m=>venue.test(m[1]));
 if(new Set(rowStarts.map(m=>m[1])).size>1)for(let i=0;i<rowStarts.length;i++)if(rowStarts[i][1]===target){
  let end=rowStarts[i+1]?.index||raw.length;
  const section=headings.find(h=>h.index>rowStarts[i].index&&h.index<end);if(section)end=section.index;
  const row=raw.slice(rowStarts[i].index,end).trim();if(row.includes('|'))rows.push(row);
 }
 const selected=[...new Set([...sections,...rows])];
 return selected.length?selected.join('\n[…]\n'):null;
}
