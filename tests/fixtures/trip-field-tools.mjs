import {generateKeyPairSync} from 'node:crypto';
import {chengduPlaces} from './chengdu-meals.mjs';

export const origins=[[104.030123,30.661234],[120.153789,30.270987]];
export function fieldPosition(index=0,source='manual'){
  const [longitude,latitude]=origins[index];
  return {longitude,latitude,source,accuracy:12,coordinate_system:'GCJ-02',captured_at:Date.now()};
}
export function mapFixture(log=[],{quota=false}={}){
  const nearby=origins.flatMap(([x,y],region)=>[
    ['公园','110000',null,8],['家常菜馆','050100',67,7],['江边餐厅','050100',104,10],
    ['巷口餐厅','050100',75,23],['茶餐厅','050100',null,6],['咖啡馆','050500',28,9]
  ].map(([label,typecode,cost,minutes],i)=>({id:'BFIELD'+region+String(i).padStart(3,'0'),name:(region?'杭州':'成都')+label,
    location:(x+.001*(i+1)).toFixed(6)+','+y.toFixed(6),typecode,type:label,cityname:region?'杭州市':'成都市',citycode:region?'0571':'028',
    address:(region?'杭州':'成都')+'测试街',business:{rating:'4.6',...(cost?{cost:String(cost)}:{})},minutes,photos:[]})));
  return async raw=>{
    const u=new URL(raw),q=u.searchParams,path=u.pathname;
    const origin=q.get('origin')||q.get('location')||'';
    log.push({path,origin,destination:q.get('destination')});
    if(quota)return Response.json({status:'0',infocode:'10003'});
    if(path.endsWith('/coordinate/convert'))return Response.json({status:'1',locations:origins[0].join(',')});
    if(path.endsWith('/regeo'))return Response.json({status:'1',regeocode:{addressComponent:origin.startsWith('120.')?{city:'杭州市',citycode:'0571'}:{city:'成都市',citycode:'028'}}});
    if(path.includes('/place/')){
      const pois=q.has('id')?[...chengduPlaces,...nearby].filter(p=>p.id===q.get('id')):nearby;
      return Response.json({status:'1',pois,count:String(pois.length)});
    }
    if(path.includes('/direction/')){
      if(path.includes('/transit/'))return Response.json({status:'1',route:{transits:[]}});
      const dest=q.get('destination');
      const p=nearby.find(p=>p.location===dest);
      const duration=String((p?.minutes||9)*60);
      return Response.json({status:'1',route:{paths:[{duration,cost:{duration},distance:'650',steps:[{instruction:'沿测试步道前行',distance:'650',polyline:origin+';'+dest}]}]}});
    }
    throw Error('Unknown fixture path '+path);
  };
}
export const weatherEnv={
  QWEATHER_API_HOST:'field-test.qweatherapi.com',QWEATHER_PROJECT_ID:'project',QWEATHER_DEVELOPER_ID:'developer',QWEATHER_CREDENTIAL_ID:'weather-test',
  QWEATHER_PRIVATE_KEY:generateKeyPairSync('ed25519',{privateKeyEncoding:{format:'pem',type:'pkcs8'}}).privateKey,
};
export function weatherFixture(date){
  return async raw=>{
    const u=new URL(raw);
    if(u.hostname==='restapi.amap.com')return mapFixture()(raw);
    if(u.pathname.includes('lookup'))return Response.json({code:'200',location:[{name:u.searchParams.get('location'),adm2:'成都',lat:'30.66',lon:'104.03'}]});
    if(!u.pathname.startsWith('/weather/v1/hourly/'))throw Error('Unknown weather fixture');
    return Response.json({metadata:{attributions:['https://www.qweather.com/']},hours:Array.from({length:48},(_,i)=>({
      forecastTime:new Date(Date.parse(date+'T00:00:00+08:00')+i*3600000).toISOString(),condition:{text:'多云',code:'101'},
      temperature:{value:18,unit:'°C'},precipitation:i%24===11?{}:{probability:.3,amount:{value:0,unit:'mm'}}
    }))});
  };
}
