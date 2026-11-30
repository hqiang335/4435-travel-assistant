const cityKey = value => String(value || '').trim().replace(/(?:市|特别行政区)$/, '');
const point = location => {
  const lng = Number(location?.getLng?.() ?? location?.lng ?? location?.[0]);
  const lat = Number(location?.getLat?.() ?? location?.lat ?? location?.[1]);
  return Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90 ? [lng, lat] : null;
};

// Cache provider results for this page session; concurrent renders share a query.
export function createCityLocator(AMap, { now = Date.now, cacheMs = 3600000, timeoutMs = 12000 } = {}) {
  const cache = new Map(), pending = new Map();
  async function resolve(city) {
    const key = cityKey(city);
    if (!key || key.length > 30) throw Error('请填写有效的行程城市');
    const hit = cache.get(key);
    if (hit?.until > now()) return hit.value;
    if (pending.has(key)) return pending.get(key);
    const request = new Promise((done, fail) => {
      const timer = setTimeout(() => fail(Error('城市定位超时，请重试')), timeoutMs);
      const finish = (error, value) => { clearTimeout(timer); error ? fail(error) : done(value); };
      try {
        AMap.plugin('AMap.DistrictSearch', () => {
          try {
            const search = new AMap.DistrictSearch({ subdistrict: 0, extensions: 'base' });
            search.search(String(city).trim(), (status, result) => {
              const matches = (Array.isArray(result?.districtList) ? result.districtList : []).filter(item => item && (cityKey(item.name) === key || item.adcode === key));
              const district = matches.length === 1 ? matches[0] : null;
              const center = point(district?.center);
              if (status !== 'complete' || !district || !center) {
                finish(Error('未能确定行程城市的位置，请核对城市名称后重试'));
                return;
              }
              finish(null, { name: district.name, adcode: district.adcode, center,
                zoom: district.level === 'province' && !/市$/.test(district.name) ? 8 : 12 });
            });
          } catch { finish(Error('城市定位暂不可用，请重试')); }
        });
      } catch { finish(Error('城市定位暂不可用，请重试')); }
    }).then(value => {
      if (cache.size >= 100) cache.delete(cache.keys().next().value);
      cache.set(key, { value, until: now() + cacheMs });
      return value;
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  }
  return { resolve, clear: city => cache.delete(cityKey(city)) };
}
