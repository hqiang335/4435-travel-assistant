const shortLimits = new Set(['10019', '10020', '10021']);
export const dailyMapLimits = new Set(['10003', '10044']);

export function publicMapQuery(url) {
  const query = new URL(url);
  for (const name of ['key', 'sig', 'scode']) query.searchParams.delete(name);
  query.searchParams.sort();
  return {path:query.pathname, params:Object.fromEntries(query.searchParams)};
}

function pause(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, Math.max(0, ms));
    signal?.addEventListener('abort', stop, {once:true});
  });
}

export function createMapTransport({send=fetch, now=Date.now, wait=pause}={}) {
  const starts = new Map(), exhausted = new Map();
  return async function read(url, {onAttempt, onMapEvent, ...options}={}) {
    const u = new URL(url), description = publicMapQuery(u);
    const bucket = JSON.stringify([u.origin, u.pathname, u.searchParams.get('key')]);
    const limited = () => {
      const item = exhausted.get(bucket);
      if (!item) return null;
      if (now() >= item.until) { exhausted.delete(bucket); return null; }
      onMapEvent?.({stage:'map_read', state:'daily_cooldown', ...description, infocode:item.body.infocode});
      return Response.json(item.body);
    };
    for (let attempt=1; attempt<=2; attempt++) {
      options.signal?.throwIfAborted();
      const cachedLimit = limited();
      if (cachedLimit) return cachedLimit;
      const at = now(), start = Math.max(at, starts.get(bucket) || 0);
      starts.set(bucket, start+700);
      await wait(start-at, options.signal);
      const updatedLimit = limited();
      if (updatedLimit) return updatedLimit;
      onAttempt?.({...description, attempt});
      const response = await send(url, options);
      if (!response.ok) return response;
      const body = await response.clone().json().catch(() => null);
      const code = String(body?.infocode ?? body?.errcode ?? '');
      onMapEvent?.({stage:'map_read', state:'upstream_result', ...description, attempt, infocode:code});
      if (dailyMapLimits.has(code)) {
        // Recheck after a quiet interval or at the next local day boundary. A quota
        // increase or another endpoint can still serve the traveler in this process.
        const localDay = 86400000, untilMidnight = localDay - (now()+8*3600000)%localDay;
        exhausted.set(bucket, {body:{status:'0', info:body.info, infocode:code}, until:now()+Math.min(300000,untilMidnight)});
      }
      if (attempt===2 || !shortLimits.has(code)) return response;
      await wait(1100, options.signal);
    }
  };
}

export const amapFetch = createMapTransport();

// These reads are bound to one assistant run. Only successful POI responses
// can carry over briefly to another turn of the same authenticated evidence session.
export function conversationMapReader(send, {session, freshness, onMapEvent}={}) {
  const pending = new Map(), completed = new Map();
  return async function read(url, options={}) {
    options.signal?.throwIfAborted();
    const descriptor = publicMapQuery(url);
    const address = new URL(url);
    for (const param of ['key','scode','sig']) address.searchParams.delete(param);
    address.searchParams.sort();
    const key = address.origin + address.pathname + address.search;
    const isPlace = /^\/v[35]\/place\/(?:text|around|detail)$/.test(descriptor.path);
    const maxAge = Math.min(freshness ?? 60000, 60000);
    const stored = completed.get(key) || (isPlace && maxAge && session?.get('map_read',key,maxAge));
    if (stored) {
      onMapEvent?.({stage:'map_read',state:'reuse',...descriptor});
      return Response.json(stored);
    }
    const current = pending.get(key);
    if (current) {
      onMapEvent?.({stage:'map_read',state:'in_flight',...descriptor});
      const response = await current; options.signal?.throwIfAborted();
      return response.clone();
    }
    const promise = (async () => {
      const response = await send(url,options);
      const data = response.ok && await response.clone().json().catch(() => null);
      if (data?.status==='1' || descriptor.path==='/v4/direction/bicycling' && String(data?.errcode)==='0') {
        completed.set(key,data);
        if (isPlace && maxAge && JSON.stringify(data).length<50000) session?.set('map_read',key,data);
      }
      return response;
    })();
    pending.set(key,promise);
    try { return (await promise).clone(); }
    finally { pending.delete(key); }
  };
}
