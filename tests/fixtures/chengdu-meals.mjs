import {createTrip,placeReference} from '../../public/demo/trip.js';
import {fixtureMap} from './conversation-trip.mjs';

const poi=(id,name,location,typecode,cost)=>({id,name,location,typecode,cityname:'成都市',citycode:'028',adcode:'510105',
  type:typecode.startsWith('05')?'餐饮服务;中餐厅;四川菜':'旅游景点',address:'成都测试地址',business:{cost,rating:'4.6'},photos:[]});
export const chengduPlaces=[
  poi('B001C06EMZ','成都杜甫草堂博物馆','104.028514,30.660153','140100'),
  poi('B001C7WE5S','成都大熊猫繁育研究基地','104.145,30.737','110000'),
  poi('B001C7YCM4','宽窄巷子景区','104.055,30.663','110000'),
  poi('BTESTYE01','野屋呱煮·野趣川菜(杜甫草堂店)','104.027,30.661','050100','97'),
  poi('BTESTYU02','院8里少城记忆老川菜(宽窄巷子店)','104.054,30.664','050100','80')
];
export const mixedArticle=['成都经典一日游：人民公园、武侯祠、锦里。','天气 11–18℃，阵风 5–7 级。','野屋呱煮·野趣川菜(杜甫草堂店)在草堂附近，参考人均97元，可选传统川菜。','院8里少城记忆老川菜(宽窄巷子店)在宽窄巷子附近，参考人均80元。','领取全城专属优惠券包。'].join('\n');
export function chengduDay(){
  const trip=createTrip({city:'成都',startDate:'2026-12-01',endDate:'2026-12-01'});
  trip.activities=chengduPlaces.slice(0,3).map((p,i)=>{
    const ref=placeReference({provider_id:p.id,name:p.name,city:'成都',typecode:p.typecode});
    trip.place_refs[ref.id]=ref;return {id:['cottage','panda','lanes'][i],place:ref.id,day:1,duration:60,duration_source:'default'};
  });
  return trip;
}
// Distinct long and short legs exercise the production multimodal selector. All durations are synthetic.
export function chengduMap(log,trafficDelay=()=>0){
  return fixtureMap(log,chengduPlaces,url=>{
    const q=url.searchParams,origin=q.get('origin'),destination=q.get('destination');
    const index=v=>chengduPlaces.findIndex(p=>p.location.split(',').every((n,i)=>Math.abs(+n-Number(v.split(',')[i]))<0.00002));
    const a=index(origin),b=index(destination);
    const near=(a===0&&b===3||a===3&&b===0||a===2&&b===4||a===4&&b===2);
    const km=near?.45:a===1||b===1?18:4;
    const driving=near?6:a===1||b===1?39:16,walking=near?6:km===18?198:48;
    if(url.pathname.includes('/transit/'))return Response.json({status:'1',route:{transits:[]}});
    const minutes=(url.pathname.includes('/walking')?walking:driving)+trafficDelay();
    const path={distance:String(km*1000),duration:String(minutes*60),cost:{duration:String(minutes*60)},steps:[{instruction:'按已核算路段前行',distance:String(km*1000),polyline:origin+';'+destination}]};
    return Response.json({status:'1',route:{paths:[path]}});
  });
}
