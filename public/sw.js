const CACHE='manxing-shell-20261206-brand-assets';
const privateRoute = path => /^\/(?:api|_AMapService|signin-with-chatgpt|signout-with-chatgpt|callback)(?:\/|$)/.test(path);
const ownAsset=url=>url.origin===self.location.origin&&!privateRoute(url.pathname)&&(/\.(js|css|png|svg|webmanifest|woff2?)$/.test(url.pathname)||url.pathname==='/'||url.pathname.startsWith('/assets/'));
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(c=>c.addAll(['/','/demo/app.js','/demo/pending-meals.js','/demo/duration-input.js','/demo/photo-viewer.js','/demo/place-details.js','/demo/mobile-ui.js','/demo/overnight.js','/demo/day-shortlists.js','/demo/day-shelves-ui.js','/demo/day-shelves-controller.js','/demo/itinerary-map-pin.js','/demo/shelf-drag.js','/demo/shortlist-route-hints.js','/demo/ui-controls.js','/demo/id.js','/demo/today-theme.css','/demo/core.js','/demo/meal-breaks.js','/demo/accepted-timetable.js','/demo/trip.js','/demo/budget.js','/demo/trip-groups.js','/demo/itinerary-drag.js','/demo/place-containment.js','/demo/fixtures.js','/demo/routes.js','/demo/route-cache.js','/demo/leg-transport.js','/demo/routing.js','/demo/navigation.js','/demo/trip-store.js','/demo/account-ui.js','/demo/app-install.js','/demo/workspace-help.js','/demo/workspace-sync.js','/demo/workspace-context.js','/demo/workspace-documents.js','/demo/trip-entry.js','/demo/trip-library.js','/demo/travel-chat.js','/demo/chat-history.js','/favicon.svg','/demo/assistant-scope.js','/demo/conversation-proposal.js','/demo/planning-prompts.js','/demo/ui-interactions.js','/demo/assistant-memory.js','/demo/preference-records.js','/demo/preference-form.js','/demo/preference-editor.js','/demo/assistant-blocks.js','/demo/assistant-stream.js','/demo/places-client.js','/demo/map.js','/demo/weather.js','/demo/current-location.js','/demo/location-panel.js','/demo/location-request.js','/demo/location-routes.js','/demo/diagram-map.js','/demo/expenses.js','/demo/style.css','/demo/assets/manxing-logo.png','/demo/assets/welcome-landscape.png','/demo/assets/book.svg','/demo/assets/food.svg','/demo/assets/museum.svg','/demo/assets/park.svg','/demo/assets/stay.svg','/demo/assets/street.svg','/demo/assets/tea.svg','/manifest.webmanifest','/icons/icon-192.png','/icons/icon-512.png'])).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{if(event.data?.type!=='CACHE_APP')return;event.waitUntil(caches.open(CACHE).then(c=>Promise.allSettled(event.data.urls.filter(s=>ownAsset(new URL(s,self.location.origin))).map(s=>c.add(s)))));});
function networkFirst(event, key) {
 return fetch(event.request).then(response => {
  if (response.ok) {
   // Clone before returning the original response to the browser. Opening a cache
   // is asynchronous; by that time the browser may have consumed the original.
   const copy = response.clone();
   event.waitUntil(caches.open(CACHE).then(cache => cache.put(key, copy)).catch(() => {
    // Best-effort offline storage must not reject a successful online response.
   }));
  }
  return response;
 }).catch(async () => (await caches.match(key)) || Response.error());
}
self.addEventListener('fetch', event => {
 const req=event.request, url=new URL(req.url);
 if(req.method!=='GET'||url.origin!==self.location.origin||privateRoute(url.pathname))return;
 if(req.mode==='navigate'){event.respondWith(networkFirst(event, '/'));return;}
 if(ownAsset(url))event.respondWith(networkFirst(event, req));
});
