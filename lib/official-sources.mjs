import {getOfficialPlaceFacts} from './place-content.mjs';

// Identity and navigation only. Prices, dates and availability MUST come from
// a current read, never this directory. See docs/research/official-place-evidence.md.
export const officialSourceDirectory = [
  {name:'颐和园',city:'北京',aliases:[],verified_at:'2026-11-29',roots:['https://www.summerpalace.net.cn/'],columns:[
    {url:'https://www.summerpalace.net.cn/visit.html',label:'园方导览与园门开放时间',topics:['opening'],html:true},
  ]},
  {name:'苏州博物馆本馆',city:'苏州',aliases:['苏州博物馆（本馆）'],verified_at:'2026-11-28',roots:['https://www.szmuseum.com/','https://wglj.suzhou.gov.cn/szwhgdhlyj/yebo/'],columns:[
    {url:'https://www.szmuseum.com/Other/ReservationTip',label:'本馆开放与预约',topics:['opening','reservation'],html:true},
    {url:'https://wglj.suzhou.gov.cn/szwhgdhlyj/yebo/202609/8dee494a6a564f64bfaef77cc1f84f17.shtml',label:'暑期夜间延时与主题活动公告',publisher:'苏州市文化广电和旅游局',topics:['activities'],html:true},
  ]},
  {name:'上海博物馆东馆',organization:'上海博物馆',branch:'东馆',city:'上海',excluded_paths:['/visit-west'],aliases:['上海博物馆（东馆）'],verified_at:'2026-11-28',roots:['https://www.shanghaimuseum.net/mu/'],columns:[
    {url:'https://www.shanghaimuseum.net/mu/frontend/pg/service/visit-east',label:'东馆参观服务',topics:['opening','reservation'],html:true},
    {url:'https://www.shanghaimuseum.net/mu/frontend/pg/article/id/I00004625',label:'东馆陈列介绍',topics:['activities'],html:true},
  ]},
  {name:'上海博物馆人民广场馆',organization:'上海博物馆',branch:'人民广场馆',city:'上海',excluded_paths:['/visit-east'],aliases:['上海博物馆（人民广场馆）'],verified_at:'2026-11-28',roots:['https://www.shanghaimuseum.net/mu/'],columns:[
    {url:'https://www.shanghaimuseum.net/mu/frontend/pg/service/visit-west',label:'人民广场馆参观服务',topics:['activities','opening','reservation'],html:true},
  ]},
  {name:'上海自然博物馆',city:'上海',aliases:['上海自然博物馆（上海科技馆分馆）'],verified_at:'2026-11-28',roots:['https://www.snhm.org.cn/'],columns:[
    {url:'https://www.snhm.org.cn/cgfw/cgzx.htm',label:'参观咨询',topics:['opening','reservation'],html:true},
  ]},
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
  {name:'故宫博物院',city:'北京',aliases:['故宫','紫禁城'],verified_at:'2026-12-03',
    roots:['https://www.dpm.org.cn/'],columns:[
      {url:'https://www.dpm.org.cn/Visit.html',label:'开放时间与参观须知',topics:['opening','reservation','ticket'],html:true},
    ]},
  {name:'秦始皇帝陵博物院',city:'西安',aliases:['秦始皇兵马俑博物馆','兵马俑','秦始皇兵马俑','秦始皇帝陵'],verified_at:'2026-12-03',
    roots:['https://www.bmy.com.cn/'],columns:[
      {url:'https://www.bmy.com.cn/',label:'开放时间与门票价格',topics:['ticket','opening','reservation'],html:true},
    ]},
  {name:'莫高窟',city:'敦煌',aliases:['敦煌莫高窟'],verified_at:'2026-12-03',
    roots:['https://www.dha.ac.cn/'],columns:[
      {url:'https://www.dha.ac.cn/skxl/mgk.htm',label:'淡季开放时间与票务服务',topics:['ticket','opening','reservation'],html:true},
    ]},
  {name:'龙门石窟',city:'洛阳',aliases:['洛阳龙门石窟'],verified_at:'2026-12-03',
    roots:['https://www.lmsk.cn/'],columns:[
      {url:'https://www.lmsk.cn/',label:'门票价格与开放时间',topics:['ticket','opening'],html:true},
    ]},
  {name:'拙政园',city:'苏州',aliases:['苏州拙政园'],verified_at:'2026-12-03',
    roots:['https://visitsz.wglj.suzhou.gov.cn/'],columns:[
      {url:'https://visitsz.wglj.suzhou.gov.cn/scenic-spot-detail.aspx?id=58',label:'门票与开放时间',topics:['ticket','opening'],html:true},
    ]},
  {name:'武隆天生三桥',city:'重庆',aliases:['重庆武隆天生三桥','天生三桥','武隆喀斯特旅游区','武隆天生三桥风景区'],verified_at:'2026-12-03',
    roots:['https://www.wlkst.com/'],columns:[
      {url:'https://www.wlkst.com/pjdq.jhtml',label:'景区票价大全',topics:['ticket','opening'],html:true},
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
// An organization and a shorthand branch must co-occur in the question.
// A link to another branch in an already-read passage is also a lookup lead.
export function referencedVenueProfiles(city,question,candidateText,directory=officialSourceDirectory,includeOrganization=false) {
  const base=key(question),names=key(candidateText);
  return directory.filter(profile=>key(profile.city).replace(/市$/,'')===key(city).replace(/市$/,'')&&
    ([profile.name,...(profile.aliases||[])].some(alias=>base.includes(key(alias))||names.includes(key(alias)))||
      profile.organization&&(profile.branch&&base.includes(key(profile.organization))&&base.includes(key(profile.branch))||includeOrganization&&names.includes(key(profile.organization)))));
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
