// Precise origin and route geometry live only in this page's memory.
const routes=new Map();
export function privateLocationBlocks(blocks=[]){return blocks.map(block=>{
  if(block.type!=='route'||block.from?.origin_type!=='current_location'||!block.from.location)return block;
  const key=[block.from.snapshot_id||block.from.captured_at,block.to.provider_id,block.route.mode].join(':');routes.set(key,structuredClone(block));
  while(routes.size>24)routes.delete(routes.keys().next().value);
  return {type:'route',from:{name:block.from.name,origin_type:'current_location',city:block.from.city,captured_at:block.from.captured_at},to:block.to,
    route:{mode:block.route.mode,minutes:block.route.minutes,distance_m:block.route.distance_m,walking_m:block.route.walking_m,transfers:block.route.transfers,fare:block.route.fare,steps:[],polylines:[]},navigation_url:null,location_route_ref:key};
});}
export function locationRoute(block){return block?.location_route_ref?routes.get(block.location_route_ref)||null:block;}
