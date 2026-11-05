const CACHE='manxing-shell-v3';
const ownAsset=url=>url.origin===self.location.origin&&!/^\/(api|_AMapService|signin|signout|callback)(\/|$)/.test(url.pathname)&&(/\.(js|css|png|svg|webmanifest|woff2?)$/.test(url.pathname)||url.pathname==='/'||url.pathname.startsWith('/assets/'));
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/','/demo/app.js','/demo/core.js','/demo/trip.js','/demo/fixtures.js','/demo/routes.js','/demo/trip-store.js','/demo/places-client.js','/demo/map.js','/demo/style.css','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'])).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{if(event.data?.type!=='CACHE_APP')return;event.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(event.data.urls.filter(s=>ownAsset(new URL(s,self.location.origin))).map(s=>c.add(s)))));});
self.addEventListener('fetch',event=>{const req=event.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==self.location.origin||/^\/(api|_AMapService)(\/|$)/.test(url.pathname))return;
 if(req.mode==='navigate'){event.respondWith(fetch(req).then(r=>{if(r.ok)caches.open(CACHE).then(c=>c.put('/',r.clone()));return r;}).catch(()=>caches.match('/')));return;}
 if(ownAsset(url))event.respondWith(fetch(req).then(r=>{if(r.ok)caches.open(CACHE).then(c=>c.put(req,r.clone()));return r;}).catch(()=>caches.match(req)));
});
