// Official AMap URI: named GCJ-02 endpoints, with native-app handoff on phones.
export function mobileNavigation(device = globalThis.navigator) {
  return /Android|iPhone|iPad|iPod/.test(device?.userAgent || '') ||
    device?.platform === 'MacIntel' && device.maxTouchPoints > 1;
}

export function navigationUrl(from, to, mode, mobile = false) {
  const endpoint = p => {
    if (!p?.location || !Number.isFinite(p.location.longitude) || !Number.isFinite(p.location.latitude)) return null;
    return [p.location.longitude.toFixed(6), p.location.latitude.toFixed(6), String(p.name || '地点').replace(/[,\r\n]/g, ' ')].join(',');
  };
  const origin = endpoint(from), destination = endpoint(to);
  if (!origin || !destination) return null;
  return 'https://uri.amap.com/navigation?' + new URLSearchParams({ from: origin, to: destination,
    mode: mode === 'walking' ? 'walk' : mode === 'cycling' ? 'ride' : mode === 'driving' ? 'car' : 'bus', src: 'manxing', coordinate: 'gaode', callnative: mobile ? '1' : '0' });
}
