export const planTripQuestion='把已加入的景点放在整段旅行里规划，空白日也可以安排。参考飞猪、美团和游览攻略估算默认停留，保留我设定的时间、休息日和预约。按每天可用时间与地理位置分天，并建议能衔接前后两天的住宿备选。';

export function planningPrompts(trip,scope) {
  const prompt=(label,question,action)=>({label,question,action});
  const whole=prompt('把景点分到各天',planTripQuestion,'multi_day');
  if(scope.type==='place')return [
    prompt('第一次去怎么玩','第一次去'+scope.name+'，有哪些看点、建议留多久？'),
    prompt('附近吃什么',scope.name+'附近有哪些值得去的餐馆？'),
    prompt('怎么到这里','从当天行程出发怎么到'+scope.name+'？')
  ];
  const multi=trip.days.length>1, day=scope.day||1;
  const rows=trip.activities.filter(a=>a.day===day), first=trip.place_refs[rows[0]?.place]?.name;
  if(scope.type==='trip')return [
    multi&&trip.activities.length?whole:prompt('从头安排路线','第一次去'+trip.city+'，按现有日期建议一份游览路线。'),
    prompt('选个方便的住宿区域','结合这趟'+trip.city+'旅行已有的景点和出发站，住在哪个区域方便？'),
    prompt('看看沿途有什么好吃的','根据整段行程的游览区域，推荐有当地特色的餐馆。')
  ];
  if(!rows.length)return [
    ...(multi&&!trip.days[day-1]?.rest_day&&trip.activities.length?[prompt('把已有景点分到这天','已加入的景点可以换天，请统筹这趟旅行，把第'+day+'天也用上，估算默认游览时长并建议住宿。','multi_day')]:[]),
    prompt('找这天想去的地方','第'+day+'天在'+trip.city+'，结合其他天已有地点，推荐还值得去的地方。'),
    prompt('看看当地餐馆','第'+day+'天在'+trip.city+'，推荐几家有当地特色的餐馆。')
  ];
  return [
    ...(rows.length>1?[prompt('整理第 '+day+' 天路线','请优化第'+day+'天已有地点的先后顺序，保留停留时长和固定安排。','reorder')]:[]),
    prompt('先了解'+first,'第'+day+'天的'+first+'有什么看点，建议留多久？'),
    ...(multi?[whole]:[prompt('沿途吃什么','在第'+day+'天的行程沿途推荐餐馆。')])
  ];
}
