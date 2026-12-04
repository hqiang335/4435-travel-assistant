import {skills} from '../../lib/agent-skills.mjs';

export function plannerFixture({city, firstQuestion, fullDraft, turns={}, records, quota=false}) {
  const calls=[];
  const placeRows=records.map(([id,name,type='110000',hours,parent],i)=>({
    id,name,typecode:type,type:type.startsWith('05')?'中餐厅':'风景名胜',address:city+'测试地点',
    cityname:city+'市',location:(city==='成都'?104.03+i/1000:120.15+i/1000).toFixed(6)+','+(city==='成都'?'30.66':'30.25'),parent,
    business:{rating:'4.6',cost:'85',...(hours&&{opentime_today:hours,opentime_week:hours})},photos:[],
  }));
  const format=({name,args})=>({role:'assistant',tool_calls:[{id:crypto.randomUUID(),type:'function',
    function:{name,arguments:JSON.stringify(args)}}]});
  const env={DEEPSEEK_API_KEY:'long-dialogue-fixture',AMAP_WEB_SERVICE_KEY:'long-dialogue-fixture',PROPOSAL_SIGNING_KEY:'long-dialogue-fixture'};
  const modelFetch=async (_url,{body})=>{
    const {messages}=JSON.parse(body);
    const role=Object.keys(skills).find(k=>skills[k]===messages[0].content);
    const context=JSON.parse(messages[1].content);
    calls.push(role);
    let message;
    if(role==='jchen_conversation'){
      const turn=messages.filter(m=>m.role==='tool').at(-1);
      const sequence=context.question===firstQuestion?[{name:'finish',args:{message:fullDraft}}]:turns[context.question];
      if(sequence){
        const step=messages.filter(m=>m.role==='tool').length;
        message=format(sequence[Math.min(step,sequence.length-1)]);
      }else{
        message={role:'assistant',content:turn?'这轮的资料已核对。':'已核对当前讨论。这是单独的资料问题。'};
      }
    }else{
      const content={
        reviewer:{pass:true,issues:[]},
        discussion_delivery_review:{day_plan:true},
        discussion_identity_review:{issues:[]},
        itinerary_choice_review:{issues:[]},
        conversation_summary_review:{edits:[]},
        meal_edit_scope:{reserve:[],select:context.question.includes('龙户人家')?['dinner']:[]},
        meal_coverage_exception:{exceptions:context.history?.some(m=>m.content.includes('中午的用餐空档先撤掉'))?
          [{day:3,meal:'lunch',quote:'中午的用餐空档先撤掉'}]:[]},
        preference_intent:{mode:'answer',entries:[]},
      }[role]||{};
      message={role:'assistant',content:JSON.stringify(content)};
    }
    return Response.json({choices:[{finish_reason:message.tool_calls?'tool_calls':'stop',message}]});
  };
  const providerFetch=async url=>{
    const {pathname,searchParams:q}=new URL(url);
    if(quota)return Response.json({status:'0',infocode:'10003'});
    if(pathname.includes('/place/')){
      const matches=q.has('id')?placeRows.filter(p=>q.get('id').split('|').includes(p.id)):
        placeRows.filter(p=>p.name.includes(q.get('keywords')||'')||(q.get('keywords')||'').includes(p.name));
      return Response.json({status:'1',infocode:'10000',pois:matches,count:String(matches.length)});
    }
    if(pathname.includes('/transit/'))return Response.json({status:'1',route:{transits:[]}});
    if(pathname.includes('/direction/')){
      const polyline=q.get('origin')+';'+q.get('destination');
      return Response.json({status:'1',route:{paths:[{duration:'540',cost:{duration:'540'},distance:'1800',steps:[{polyline,distance:'1800',instruction:'测试路段'}]}]}});
    }
    throw Error('Unhandled fixture URL '+pathname);
  };
  return {env,options:{modelFetch,providerFetch},calls};
}

export const routeTable=rows=>['| 时间 | 安排 |','| --- | --- |',...rows.map(([at,name])=>`| ${at} | ${name} |`)].join('\n');

const oldPark='最后一天想去成都欢乐谷，不想去青城山，午餐留一个小时';
const revisedPark='乐园想玩满 5 小时，晚上回市区吃夜宵，中午的用餐空档先撤掉';
const chooseSupper='夜宵去吃龙户人家串串香';
const opts=(name,args)=>({name,args});
export const chengdu={
  city:'成都',firstQuestion:'第一次去成都，按现有日期建议一份游览路线。',
  fullDraft:[
    '## Day 1 · 12/5\n'+routeTable([['09:00–12:00','成都熊猫基地'],['12:00–13:15','午餐：餐馆待定'],['14:00–16:00','成都杜甫草堂']]),
    '## Day 2 · 12/6\n'+routeTable([['09:30–11:45','成都武侯祠'],['11:45–13:00','午餐：餐馆待定'],['15:00–18:00','成都锦里']]),
    '## Day 3 · 12/7\n'+routeTable([['10:00–13:00','青城山'],['13:00–14:00','午餐：餐馆待定']]),
  ].join('\n\n'),
  records:[['BPANDA01','成都熊猫基地'],['BDUFU01','成都杜甫草堂'],['BSHRINE1','成都武侯祠'],['BJINLI01','成都锦里'],['BMTN001','青城山'],
    ['BPARK01','成都欢乐谷','110000','10:00-18:00'],['BSUPPER1','龙户人家串串香','050100','11:00-23:30']],
  oldPark,revisedPark,chooseSupper,
  turns:{
    [oldPark]:[opts('find_place',{name:'成都欢乐谷'}),opts('preview_changes',{day:3,deliver:true,changes:[
      {action:'add',key:'earlier-park',new_place_id:'BPARK01',minutes:300},
      {action:'reserve',meal:'lunch',key:'lunch',after_activity_id:'earlier-park',minutes:60},
    ]}),opts('finish',{})],
    [revisedPark]:[opts('finish',{message:'## 12/7（周一） · 成都欢乐谷\n'+routeTable([['约 12:00–17:00','成都欢乐谷，园内玩满 5 小时'],['17:00–18:00','离园返回市区']])})],
    [chooseSupper]:[opts('find_place',{name:'龙户人家串串香'}),opts('preview_changes',{day:3,deliver:true,changes:[{action:'add',meal:'dinner',key:'supper',new_place_id:'BSUPPER1',not_before:'21:00',minutes:75}]}),opts('finish',{})],
  },
};
