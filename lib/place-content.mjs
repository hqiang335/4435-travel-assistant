// Curated facts verified in E01. This is a bounded source directory, not live web search.
const checkedAt = '2026-11-13';
const profiles = {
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
export function getOfficialPlaceFacts({ provider_id, city }) {
  const p = profiles[provider_id];
  if (!p || p.city !== String(city).replace(/市$/, '')) return { status: 'not_verified', summary: null, facts: [], sources: [], missing: ['此地点尚未建立经核验的官方事实；请查询官方入口或联系场所'] };
  return { status: 'curated_verified', verified_at: checkedAt, freshness: '人工核验摘要，不是实时公告；临时政策须回原站核对',
    summary: p.summary, facts: p.facts, sources: p.sources.map(s => ({ ...s, provider: '场所官方', checked_at: checkedAt })), missing: p.missing };
}
export function getPlaceOpenOptions(place) {
  if (place?.provider !== 'amap' || !/^[A-Z0-9]{5,32}$/i.test(place.provider_id || '')) return [];
  const id = place.provider_id, p = profiles[id], matched = p && p.city === String(place.city).replace(/市$/, '');
  const options = [
    { label: '高德App打开', url: amapPlaceUrl(id, true), kind: 'map_app', hint: '尝试调起；也可按网页引导继续' },
    { label: '高德网页', url: amapPlaceUrl(id), kind: 'map_web', hint: '网页后备，平台可能要求验证' },
  ];
  if (matched) {
    options.push({ label: '官方网站', url: p.sources[0].url, kind: 'official', hint: '已独立核对所属场所' }, ...p.links);
  } else if (safeWebUrl(place.website)) options.push({ label: '高德提供的网站', url: safeWebUrl(place.website), kind: 'unverified_website', hint: '官方属性尚未核验' });
  return options;
}
export function enrichPlace(place) {
  const official = getOfficialPlaceFacts(place);
  return { ...place, content: {
    ...official, external_links: getPlaceOpenOptions(place),
    rating: { provider: '高德地图', value: place.rating, scale_max: 5, count: null, source_url: amapPlaceUrl(place.provider_id), checked_at: place.source.fetched_at },
    reviews: { status: 'unsupported', items: [], message: '真实评论尚未接通；可到平台查看，平台外链不代表本应用已取得评论。' },
    questions: /餐饮|餐厅|火锅|中餐|外国餐厅/.test(place.category || '') ? ['价格范围如何？', '需要订位吗？', '有什么特色？', '营业到几点？'] : ['需要预约吗？', '有讲解或导览吗？', '大概逛多久？', '门票多少钱？', '几点关门？'],
  } };
}
