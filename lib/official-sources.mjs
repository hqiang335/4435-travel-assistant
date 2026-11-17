import {getOfficialPlaceFacts} from './place-content.mjs';

// Identity and navigation only. Prices, dates and availability MUST come from
// a current read, never this directory. See docs/research/official-place-evidence.md.
export const officialSourceDirectory = [
  {name:'成都欢乐谷',city:'成都',provider_id:'B001C80821',aliases:['成都欢乐谷'],verified_at:'2026-11-16',
    roots:['https://cd.happyvalley.cn/'],columns:[
      {url:'https://cd.happyvalley.cn/ticket.aspx?t=75',label:'门票价格',topics:['ticket'],html:true},
      {url:'https://cd.happyvalley.cn/notice.aspx?t=30',label:'游园须知',topics:['reservation'],html:true},
      {url:'https://cd.happyvalley.cn/operation.aspx?t=26&type=1',label:'运营及表演时间',topics:['activities','opening'],html:true},
    ]},
  {name:'成都大熊猫繁育研究基地',city:'成都',provider_id:'B001C7WE5S',aliases:['成都大熊猫繁育研究基地','成都熊猫基地'],verified_at:'2026-11-16',
    roots:['https://www.panda.org.cn/cn/'],excluded_paths:['/pandavalley/'],other_entities:['都江堰熊猫谷'],columns:[
      {url:'https://www.panda.org.cn/cn/service/ticket/',label:'票务服务',topics:['ticket','reservation','opening'],html:true},
      {url:'https://www.panda.org.cn/cn/news/notice/',label:'通知公告',topics:['activities','opening'],html:true},
    ]},
  {name:'四川博物院',city:'成都',provider_id:'B001C7Y7I2',aliases:['四川博物院'],verified_at:'2026-11-16',
    roots:['https://www.scmuseum.cn/'],columns:[
      {url:'https://www.scmuseum.cn/Visit/Guide',label:'参观指南',topics:['ticket','reservation','opening']},
      {url:'https://www.scmuseum.cn/Visit/Exhibition',label:'展览',topics:['activities']},
    ]},
];
const key=value=>String(value||'').normalize('NFKC').replace(/\s/g,'');
export const officialTopicPatterns={
  ticket:/门票|票价|票务|优惠票|入场费|ticket|admission/i,
  reservation:/预约|预订|实名|退票|入园|入场|购票|reservation|booking/i,
  opening:/开放|营业|闭馆|闭园|运营|运行时间|几点|opening/i,
  activities:/活动|演出|表演|展览|特展|展期|在展|展讯|节目|演艺|公告|exhibition|event/i,
};
export const officialTopics=text=>Object.entries(officialTopicPatterns).filter(([,rule])=>rule.test(text||'')).map(([topic])=>topic);

// More restrictive than a display link. Direct server reads only use approved
// public roots; unknown search URLs are sent to the existing Fetch service.
export function publicHttpsUrl(value,base) {
  try {
    const u=new URL(value,base),h=u.hostname.toLowerCase();
    if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443'||!h.includes('.')||
      /^[\d.]+$/.test(h)||h.includes(':')||h.startsWith('[')||/\.(?:local|localhost|internal|invalid|test)$/.test(h)||
      h==='localhost'||h.endsWith('.localhost'))return null;
    u.hash='';return u.href;
  }catch{return null;}
}
export function officialProfile(place,directory=officialSourceDirectory) {
  const city=key(place.city).replace(/市$/,''),name=key(place.name);
  const profile=directory.find(p=>key(p.city).replace(/市$/,'')===city&&[p.name,...(p.aliases||[])].some(n=>key(n)===name)&&(!place.provider_id||!p.provider_id||p.provider_id===place.provider_id));
  if(profile)return profile;
  const sources=getOfficialPlaceFacts(place).sources.filter(s=>s.provider==='场所官方');
  // Existing manually bound sources also benefit from generic column discovery.
  if(!sources.length)return null;
  return {name:place.name,city:place.city,aliases:[place.name],roots:[...new Set(sources.map(s=>new URL(s.url).origin+'/'))],
    columns:sources.map(s=>({url:s.url,label:s.label,topics:officialTopics(s.label)}))};
}
export function inOfficialScope(url,profile) {
  const safe=publicHttpsUrl(url);if(!safe||!profile)return false;
  const u=new URL(safe),path=decodeURI(u.pathname).toLowerCase();
  if((profile.excluded_paths||[]).some(p=>path.includes(p.toLowerCase())))return false;
  return profile.roots.some(root=>{const r=new URL(root);return u.origin===r.origin&&u.pathname.startsWith(r.pathname);});
}
export function matchesOfficialDocument({url,title='',content=''},profile) {
  if(!inOfficialScope(url,profile)||!/\p{L}/u.test(content))return false;
  if(/访问验证|环境异常|完成验证|请输入验证码|captcha|access denied|verify you are human/i.test(title+' '+content.slice(0,500)))return false;
  // A related venue's article cannot borrow an identity from the footer.
  if((profile.other_entities||[]).some(name=>key(title+' '+content.slice(0,180)).includes(key(name))))return false;
  return true;
}
