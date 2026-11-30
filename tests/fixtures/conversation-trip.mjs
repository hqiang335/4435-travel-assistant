import {createTrip,placeReference} from '../../public/demo/trip.js';

// Synthetic provider responses for dialogue acceptance. No request leaves the process.
export const records=[
  ['B001C7X8QA','人民公园','旅游景点','110000'],
  ['B001C7YCM4','宽窄巷子','旅游景点','110000'],
  ['BCONV00003','成都博物馆','博物馆','140100'],
  ['BCONV00004','成都小院','餐饮服务','050100'],
  ['BCONV00005','蓉城小馆','餐饮服务','050100'],
  ['BCONV00006','测试住宿','住宿服务','100100']
].map(([id,name,type,typecode],i)=>({id,name,type,typecode,cityname:'成都市',citycode:'028',adcode:'510105',
  location:(104.05+i*0.002).toFixed(5)+',30.66',address:'成都市测试街'+(i+1)+'号',business:{rating:'4.5'},photos:[]}));
export function conversationTrip(){
  const trip=createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-02',title:'成都连续对话测试'});
  const refs=records.map(p=>placeReference({provider_id:p.id,name:p.name,typecode:p.typecode,city:'成都'}));
  for(const r of refs.slice(0,3))trip.place_refs[r.id]=r;
  trip.activities=refs.slice(0,3).map((r,i)=>({id:['park','lanes','museum'][i],place:r.id,day:1,duration:60,travel_mode:'walking',route_choice:0}));
  return trip;
}
export function fixtureMap(log=[],places=records,direction){
  return async raw=>{
    const url=new URL(raw),q=url.searchParams;log.push(url.pathname);
    if(url.pathname.includes('/place/')){
      const term=q.get('keywords')||'';
      const pois=q.has('id')?places.filter(p=>p.id===q.get('id')):places.filter(p=>p.name.normalize('NFKC').includes(term.normalize('NFKC')));
      return Response.json({status:'1',count:String(pois.length),pois});
    }
    if(url.pathname.includes('/direction/')){
      if(direction)return direction(url);
      const path={distance:'600',duration:'480',cost:{duration:'480'},steps:[{instruction:'沿测试街前行',distance:'600',polyline:q.get('origin')+';'+q.get('destination')}]};
      return Response.json({status:'1',route:{paths:[path]}});
    }
    throw Error('Unexpected map fixture request '+url.pathname);
  };
}
