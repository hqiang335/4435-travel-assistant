import { schedule } from './core.js';
import { livePlace, fetchPlace } from './places-client.js';
import { fetchRoute, routeKey } from './route-cache.js';
import {dayRouteStops} from './overnight.js';

// Resolve each leg at the preceding activity's actual computed finish time.
// A fixed/completed activity is a new time anchor; an unknown leg is never zero.
export async function ensureRoutes(state, { signal, onProgress = () => {}, loadPlace = fetchPlace, loadRoute = fetchRoute, days, through } = {}) {
  if (state.route_source === 'fixture') return;
  const check = () => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
  const dates=state.days.filter(d=>!days||days.includes(d.day));
  const visits=dates.map(d=>{const list=dayRouteStops(state,d.day), index=through?list.findIndex(a=>a.id===through):-1;return index<0?list:list.slice(0,index+1);});
  const ids=[...new Set(visits.flat().map(a=>a.place))];
  for (const id of ids) {
    check();
    const p = state.place_refs[id];
    if (p?.providerId && !livePlace(id)?.location) {
      try { await loadPlace(state.city, p.providerId, signal); }
      catch (e) { if (signal?.aborted) throw e; }
    }
  }
  for (const [index,d] of dates.entries()) {
    const activities = visits[index];
    for (let i = 1; i < activities.length; i++) {
      check();
      if (activities[i].done) continue;
      const destination=activities[i].id;
      const row = schedule(state, d.day).find(a => a.id === destination);
      const queries=new Map();
      if(row.leg?.query)queries.set(routeKey(row.leg.query),row.leg.query);
      if(row.leg?.planned){
        const live=schedule(state,d.day,{useAcceptedTimes:false}).find(a=>a.id===destination)?.leg?.query;
        if(live)queries.set(routeKey(live),live);
      }
      if (queries.size) {
        onProgress(`正在核对第 ${d.day} 天第 ${i} 段交通…`);
        await Promise.all([...queries.values()].map(q=>loadRoute(q)));
        check();
      }
    }
  }
}
