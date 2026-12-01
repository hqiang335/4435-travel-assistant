// Curated facts verified in E01. This is a bounded source directory, not live web search.
const checkedAt = '2026-11-13';
const profiles = {
  B0FFH4YYGC: {
    city: '成都', name: '鹤鸣茶社', kind: 'teahouse', verified_at: '2026-11-14',
    sources: [
      { id: 'teahouse-report', label: '游青春成都，巴适！', provider: '人民日报海外版', published_at: '2023-08-02', url: 'https://paper.people.com.cn/rmrbhwb/html/2023-08/02/content_26009015.htm' },
      { id: 'teahouse-archive', label: '成都老茶馆档案里的鹤鸣茶社', provider: '国家档案局', url: 'https://www.saac.gov.cn/daj/c100254/202507/0ee9aaebb1bd43b689356beb31f1a56a.shtml' },
    ],
    summary: { text: '人民公园里的老茶馆。点一碗盖碗茶，坐竹椅听人摆龙门阵，适合把公园散步的最后一站留给这里。', source_ids: ['teahouse-report'] },
    facts: [
      { topic: '茶座', text: '现场采访记录了竹椅、白瓷盖碗和茶客闲聊的露天茶座体验。', source_ids: ['teahouse-report'] },
      { topic: '老成都的茶馆', text: '成都老茶馆档案保留着鹤鸣茶社 1941 年的商业登记呈请书。', source_ids: ['teahouse-archive'] },
    ], missing: [], links: [],
  },
  B001C8O6WT: {
    city:'成都', name:'钟水饺(人民公园店)', kind:'restaurant', official_site:false, verified_at:'2026-11-14',
    sources:[{id:'dumpling-heritage',label:'钟水饺的成都风味',provider:'商务部老字号数字博物馆',url:'https://lzhbwg.mofcom.gov.cn/edi_ecms_web_front/thb/detail/8cf137a439d24c3a8ed22112e6243665'}],
    summary:{text:'逛人民公园时，可以在这里歇脚吃碗钟水饺。招牌有红油和清汤两种做法，红油口味带一点甜和辣。',source_ids:['dumpling-heritage']},
    facts:[], missing:[], links:[],
  },
  B001C7Y7I2: {
    city: '成都', name: '四川博物院', kind: 'attraction',
    sources: [
      { id: 'museum-overview', label: '四川博物院 · 官方概况', url: 'https://www.scmuseum.cn/About/Survey' },
      { id: 'museum-guide', label: '四川博物院 · 参观指南', url: 'https://www.scmuseum.cn/Visit/Guide' },
      { id: 'museum-tour', label: '四川博物院 · 导览服务', url: 'https://www.scmuseum.cn/Service/JJDL' },
    ],
    summary: { text: '始建于1941年的国家一级博物馆，展示巴蜀青铜器、汉代画像砖石、张大千书画等。', source_ids: ['museum-overview'] },
    facts: [
      { topic: '开放', text: '常规周二至周日09:00–17:00开放，周一闭馆，法定节假日例外；访问日及临时变更需核对官网。', source_ids: ['museum-guide'] },
      { topic: '预约', text: '通过官方微信公众号预约，携带有效证件，按预约时段到馆；特殊人群与现场登记例外请查看官方指南。', source_ids: ['museum-guide'] },
      { topic: '入场', text: '不能到场应取消预约；展厅不带入食品饮料、宠物，大件物品可寄存。', source_ids: ['museum-guide'] },
      { topic: '导览', text: '官方人工讲解至少提前3天在公众号预约；有免费定时志愿讲解及公众号语音导览，现场安排以当天公告为准。', source_ids: ['museum-tour'] },
    ],
    missing: ['本轮尚无官方基础门票价格的直接证据', '官方建议停留时长未取得', '访问日临时公告需另行核实'],
    links: [{ label: '携程景点页', url: 'https://you.ctrip.com/sight/chengdu104/85913.html', kind: 'platform', hint: '具体景点页；平台可能要求登录或引导打开App' }],
  },
  B0FFH60U82: {
    city: '成都', name: '蜀大侠火锅（总府路全国总店）', kind: 'restaurant',
    sources: [{ id: 'sdx-directory', label: '蜀大侠 · 官方门店目录', url: 'https://www.cd-sdx.com/store/map' }],
    summary: { text: '蜀大侠品牌官网列出的成都总府路火锅门店，位于商业场街1号。具体入口以门店确认为准。', source_ids: ['sdx-directory'] },
    facts: [{ topic: '门店核对', text: '官网目录写商业场街1号附115，高德与携程写1号2层；请核对入口，品牌加盟热线不能当作本店订位电话。', source_ids: ['sdx-directory'] }],
    missing: ['本店官方订位与实时排队规则未取得', '官方菜单价格未取得，高德人均仅供参考', '推荐菜品与官方建议用餐时长未核验'],
    links: [
      { label: '大众点评门店页', url: 'https://m.dianping.com/shopshare/67408602', kind: 'platform', hint: '总府路全国总店；可按网页引导打开App，可能遇验证' },
      { label: '携程餐厅页', url: 'https://you.ctrip.com/food/chengdu104/15286781.html', kind: 'platform', hint: '同一门店的网页后备' },
    ],
  },
};

export function safeWebUrl(value) {
  try { const u = new URL(value); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; }
}
export function amapPlaceUrl(id, native = false) {
  return 'https://uri.amap.com/poidetail?' + new URLSearchParams({ poiid: id, src: 'manxing', callnative: native ? '1' : '0' });
}
export function getOfficialPlaceFacts({ provider_id, city, name }) {
  const p = profiles[provider_id];
  const identity=value=>String(value).normalize('NFKC').replace(/\s/g,'');
  if (!p || p.city !== String(city).replace(/市$/, '') || name&&identity(name)!==identity(p.name)) return { status: 'not_verified', summary: null, facts: [], sources: [], missing: ['此地点尚未建立经核验的官方事实；请查询官方入口或联系场所'] };
  return { status: 'curated_verified', verified_at: p.verified_at || checkedAt, freshness: '人工核验摘要，不是实时公告；临时政策须回原站核对',
    summary: p.summary, facts: p.facts, sources: p.sources.map(s => ({ ...s, provider: s.provider || '场所官方', checked_at: p.verified_at || checkedAt })), missing: p.missing };
}
export function getPlaceOpenOptions(place) {
  if (place?.provider !== 'amap' || !/^[A-Z0-9]{5,32}$/i.test(place.provider_id || '')) return [];
  const id = place.provider_id, p = profiles[id], matched = p && p.city === String(place.city).replace(/市$/, '');
  const options = [
    { label: '高德App打开', url: amapPlaceUrl(id, true), kind: 'map_app', hint: '尝试调起；也可按网页引导继续' },
    { label: '高德网页', url: amapPlaceUrl(id), kind: 'map_web', hint: '网页后备，平台可能要求验证' },
  ];
  if (matched) {
    if (p.kind !== 'teahouse' && p.official_site !== false) options.push({ label: '官方网站', url: p.sources[0].url, kind: 'official', hint: '已独立核对所属场所' });
    options.push(...p.links);
  } else if (safeWebUrl(place.website)) options.push({ label: '高德提供的网站', url: safeWebUrl(place.website), kind: 'unverified_website', hint: '官方属性尚未核验' });
  return options;
}
export function enrichPlace(place) {
  const official = getOfficialPlaceFacts(place);
  return { ...place, content: {
    ...official, external_links: getPlaceOpenOptions(place),
    rating: { provider: '高德地图', value: place.rating, scale_max: 5, count: null, source_url: amapPlaceUrl(place.provider_id), checked_at: place.source.fetched_at },
    reviews: { status: 'unsupported', items: [], message: '真实评论尚未接通；可到平台查看，平台外链不代表本应用已取得评论。' },
    questions: /茶艺馆|茶馆/.test(place.category || '') ? ['有什么特色？', '附近有什么值得逛的？', '需要订位吗？', '价格范围如何？', '营业到几点？'] : /餐饮|餐厅|火锅|中餐|外国餐厅/.test(place.category || '') ? ['价格范围如何？', '需要订位吗？', '有什么特色？', '营业到几点？', '附近有什么值得逛的？'] : /博物|展览|纪念馆/.test(place.category+' '+place.name) ? ['需要预约吗？', '有讲解或导览吗？', '大概逛多久？', '门票多少钱？', '几点关门？', '附近有什么值得逛的？'] : ['有什么特色？','附近有什么值得逛的？','大概逛多久？','怎么过去？'],
  } };
}
