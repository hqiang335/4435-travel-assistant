// Frozen from public/demo/core.js at 13ce0ae; only ID creation is adapted for
// phone previews over plain LAN HTTP (where crypto.randomUUID may be absent).
export const demoId = () => {const b=new Uint8Array(16);crypto.getRandomValues(b);return Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');};
export const clone = x => JSON.parse(JSON.stringify(x));
export const places = [
 {id:'tea',name:'鹤鸣茶社',kind:'茶馆',area:'人民公园 · 青羊区',x:210,y:260,emoji:'茶',duration:45,cost:30},
 {id:'park',name:'人民公园',kind:'公园',area:'祠堂街 · 青羊区',x:245,y:340,emoji:'园',duration:75,cost:0},
 {id:'coffee',name:'街角休息',kind:'休息',area:'人民公园附近 · 模拟活动位置',x:355,y:300,emoji:'歇',duration:60,cost:null},
 {id:'lunch',name:'午餐时间',kind:'餐饮',area:'天府广场附近 · 模拟活动位置',x:445,y:385,emoji:'食',duration:60,cost:45},
 {id:'museum',name:'成都博物馆',kind:'景点',area:'天府广场 · 青羊区',x:510,y:285,emoji:'博',duration:90,cost:0},
 {id:'hotel',name:'返回住处',kind:'酒店',area:'春熙路附近 · 模拟住宿位置',x:760,y:310,emoji:'宿',duration:30,cost:120},
 {id:'kuan',name:'宽窄巷子',kind:'街区',area:'长顺上街 · 青羊区',x:240,y:140,emoji:'巷',duration:90,cost:0},
 {id:'daci',name:'大慈寺',kind:'景点',area:'太古里 · 锦江区',x:790,y:440,emoji:'寺',duration:60,cost:0},
 {id:'book',name:'方所书店',kind:'室内',area:'太古里 · 锦江区',x:610,y:170,emoji:'书',duration:45,cost:0},
 {id:'station',name:'成都东站',kind:'车站',area:'成华区 · 返程锚点',x:890,y:580,emoji:'站',duration:30,cost:null}
];
export const place = id => places.find(p => p.id===id);
export const time = n => n===null || n===undefined ? '待核验' : `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export function initial(empty=false){return {schema:1,version:1,title:'在成都，慢一点',party:2,budget:600,day:1,favorites:['kuan','daci','book'],activities:empty?[]:[
 {id:'a1',place:'tea',day:1,duration:45,start:540,done:true},
 {id:'a2',place:'park',day:1,duration:75},
 {id:'a3',place:'coffee',day:1,duration:60},
 {id:'a4',place:'lunch',day:1,duration:60},
 {id:'a5',place:'museum',day:1,duration:90,locked:true,fixed:870,reason:'14:30 预约入场（模拟）'},
 {id:'a6',place:'hotel',day:1,duration:30,locked:true,fixed:1080,reason:'18:00 返回已订住处（模拟）'},
 {id:'b1',place:'kuan',day:2,duration:90},
 {id:'b2',place:'daci',day:2,duration:60},
 {id:'b3',place:'station',day:2,duration:30,locked:true,fixed:960,reason:'16:00 到站，预留返程缓冲（模拟）'}],paid:[{id:'hotel-paid',name:'已订住处 · 1 晚',amount:240,scope:'group',status:'paid'}]};}

const providerIds={tea:'B0FFH4YYGC',park:'B001C7X8QA',museum:'B001C8SBG2',kuan:'B001C7YCM4',daci:'B001C00869',book:'B0FFGHAK5B',station:'B001C80DL2'};
for(const p of places) {p.providerId=providerIds[p.id]||null;p.coordinateSystem='GCJ-02';}
// Durations below are authored synthetic test inputs, never real routing results.
const matrix={'tea:park':20,'park:coffee':10,'coffee:lunch':15,'lunch:museum':15,'museum:hotel':25,'park:lunch':20,'park:book':25,'book:lunch':20,'kuan:daci':35,'daci:station':45};
export function route(a,b){const minutes=matrix[`${a.place}:${b.place}`]??null;return {minutes,mode:minutes===null?'未知':minutes>20?'公共交通':'步行',fare:null,steps:null,source:'自建合成 fixture · 2026-10-30'};}
export function schedule(state,day){let end=540,unknown=false;return state.activities.filter(a=>a.day===day).map((a,i,arr)=>{
 const leg=i?route(arr[i-1],a):null;if(leg?.minutes===null)unknown=true;
 const arrival=unknown||end===null?null:end+(leg?.minutes??0);
 const start=a.done?a.start:a.locked?a.fixed:arrival;
 const conflict=!!((a.locked||a.done)&&arrival!==null&&arrival>start);
 if(a.done)unknown=false;
 end=start===null?null:start+a.duration;
 return {...a,start,end,arrival,conflict,leg,uncertain:unknown};
 });}
export function isTrip(s){return !!(s&&s.schema===1&&Number.isInteger(s.version)&&s.version>0&&typeof s.title==='string'&&s.title.length<=100&&Number.isInteger(s.party)&&s.party>0&&s.party<=20&&Number.isFinite(s.budget)&&s.budget>=0&&Array.isArray(s.activities)&&s.activities.length<=80&&Array.isArray(s.favorites)&&s.favorites.every(x=>!!place(x))&&Array.isArray(s.paid)&&s.paid.every(c=>Number.isFinite(c.amount)&&c.amount>=0&&['group','person'].includes(c.scope)));}
export function validate(next,base,protect=true){const errors=[];if(!isTrip(next))return ['行程字段无效'];const ids=new Set();for(const a of next.activities){if(!a||typeof a.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(a.id)||ids.has(a.id)||!place(a.place)||![1,2].includes(a.day)||!Number.isInteger(a.duration)||a.duration<15||a.duration>240||(a.locked&&(!Number.isInteger(a.fixed)||a.fixed<0||a.fixed>1439))||(a.done&&(!Number.isInteger(a.start)||a.start<0||a.start>1439)))errors.push('行程字段无效');if(a)ids.add(a.id);}if(errors.length)return ['行程字段无效'];
 if(protect)for(const a of base.activities.filter(a=>a.locked||a.done)){const b=next.activities.find(b=>b.id===a.id);if(!b||JSON.stringify(a)!==JSON.stringify(b))errors.push('已完成事项和锁定预约不可修改');}
 for(const d of [1,2]){let pastRemaining=false;for(const a of next.activities.filter(a=>a.day===d)){if(!a.done)pastRemaining=true;else if(pastRemaining)errors.push('不能将待办活动排到已完成事项之前');}
 for(const a of schedule(next,d)){if(a.conflict)errors.push(`${place(a.place).name} 到达 ${time(a.arrival)}，晚于固定时间 ${time(a.start)}`);if(a.end!==null&&a.end>1440)errors.push('当日行程超出 24:00');}}
 return [...new Set(errors)];}
export function costs(state){const paid=state.paid.reduce((s,c)=>s+c.amount/(c.scope==='group'?state.party:1),0);let estimated=0,unknown=0;for(const a of state.activities){const p=place(a.place);if(p.kind==='酒店')continue;if(p.cost===null)unknown++;else estimated+=p.cost;}for(const d of [1,2])unknown+=schedule(state,d).filter(a=>a.leg).length;return {paid,estimated,known:paid+estimated,unknown};}
export function proposal(state,id,minutes=45,strategy='shorten'){const target=state.activities.find(a=>a.id===id);if(!target||target.done||target.locked)return {error:'请选择尚未完成且未锁定的活动。'};if(!Number.isInteger(minutes)||minutes<5||minutes>180)return {error:'额外停留请输入 5–180 分钟。'};const next=clone(state);next.activities.find(a=>a.id===id).duration+=minutes;const idx=next.activities.findIndex(a=>a.id===id);const rest=next.activities.slice(idx+1).find(a=>a.day===target.day&&!a.locked&&!a.done&&place(a.place).kind==='休息');if(rest){if(strategy==='remove')next.activities=next.activities.filter(a=>a.id!==rest.id);else rest.duration=Math.max(15,rest.duration-minutes);}const errors=validate(next,state);if(costs(next).known>state.budget)errors.push('已知费用超过预算，请先调整预算或费用条件');return {id:demoId(),base_version:state.version,next,errors,target:id,minutes,strategy,created:Date.now()};}
export function applyProposal(state,p){if(p.base_version!==state.version)throw new Error('方案已过期：行程已在另一处更新，请重新生成。');const errors=validate(p.next,state);if(errors.length)throw new Error(errors.join('；'));if(p.errors?.length)throw new Error(p.errors.join('；'));return {...clone(p.next),version:state.version+1};}
export function differences(before,after,day){const old=schedule(before,day),now=schedule(after,day);return old.map(a=>{const b=now.find(b=>b.id===a.id);return {a,b,kind:!b?'删去':a.duration!==b.duration?'改时长':a.start!==b.start?'改时间':'保留'};}).concat(now.filter(b=>!old.some(a=>a.id===b.id)).map(b=>({a:null,b,kind:'新增'})));}
