// Prepare only traveler-facing inputs for the existing browser harness.
import {readFile, writeFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';

const {values: args}=parseArgs({options:{
  'as-of':{type:'string'}, visit:{type:'string'}, set:{type:'string',default:'basic'}, out:{type:'string'}
}});
const groupNames={
  basic:['基础'],quick:['基础'],next:['校准','回归'],calibration:['校准'],
  regression:['基础','校准','回归'],travel:['基础','校准','回归'],
  holdout:['留出'],all:['基础','校准','回归','留出']
};
if(!args.out||!Object.hasOwn(groupNames,args.set))throw Error('Supply --out and --set '+Object.keys(groupNames).join('|')+'.');
const shanghaiDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function day(value){
  if(!/^\d{4}-\d\d-\d\d$/.test(value))throw Error('Expected YYYY-MM-DD.');
  const d=new Date(value+'T00:00:00Z');
  if(Number.isNaN(+d)||d.toISOString().slice(0,10)!==value)throw Error('Invalid date: '+value);
  return d;
}
function offset(d,n){return new Date(+d+n*86400000);}
function short(d){return (d.getUTCMonth()+1)+'月'+d.getUTCDate()+'日';}
const asOf=day(args['as-of']||shanghaiDay);
const visit=args.visit?day(args.visit):offset(asOf,3);
if(+visit<=+asOf)throw Error('Choose a future trip day; the historical question uses its own past date.');
const fmt=d=>d.getUTCFullYear()===asOf.getUTCFullYear()?short(d):d.getUTCFullYear()+'年'+short(d);
const dates={D:fmt(visit),D1:fmt(offset(visit,1)),D2:fmt(offset(visit,2)),PAST:fmt(offset(asOf,-2))};
const cases=JSON.parse(await readFile(new URL('./cases.json',import.meta.url),'utf8'));
const suite=cases.filter(c=>groupNames[args.set].includes(c.set) && (args.set!=='travel' || c.entry==='trip') && (args.set!=='next' || c.level===2)).map(c=>({
  id:c.id,entry:c.entry,city:c.city,name:c.name,...(c.addressHint?{addressHint:c.addressHint}:{}),date:visit.toISOString().slice(0,10),
  endDate:offset(visit,(c.trip_days||1)-1).toISOString().slice(0,10),
  questions:c.turns.map(t=>t.question.replace(/\{(\w+)\}/g,(m,k)=>{if(!(k in dates))throw Error('Unknown placeholder '+m);return dates[k];}))
}));
await writeFile(args.out,JSON.stringify(suite,null,2)+'\n');
console.log(suite.length+' conversations, '+suite.reduce((n,c)=>n+c.questions.length,0)+' turns, trip '+visit.toISOString().slice(0,10));
