import {z} from 'zod';
import {containsClock} from './preference-start-time.mjs';
import {createRuntime} from './agent-runtime.mjs';
import {preferenceKeys} from '../public/demo/preference-records.js';

const id=z.string().min(1).max(150);
const suppliedItem=z.object({id,scope:z.enum(['global','trip']),key:z.string().max(64),text:z.string().max(1000),day:z.number().int().positive().optional(),place_id:z.string().optional(),city:z.string().optional()});
const query=z.object({question:z.string().trim().min(1).max(1000),city:z.string().max(60),day:z.number().int().min(1).max(14),
  days:z.number().int().min(1).max(14),place:z.object({id,name:z.string().max(160)}).nullish(),
  pending_proposal:z.enum(['preview','awaiting_place','conflict','stale']).optional(),
  history:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().max(2000)})).max(6),items:z.array(suppliedItem).max(200)});
const operation=z.object({action:z.enum(['save','forget']),scope:z.enum(['global','trip']).optional(),quote:z.string().trim().min(1).max(1000),
  target:z.string().nullish(),text:z.string().trim().min(1).max(240).nullish(),key:z.enum(preferenceKeys).nullish(),
  value:z.union([z.string(),z.number(),z.array(z.string())]).nullish(),day:z.number().int().positive().nullish(),
  amount_scope:z.enum(['group','per_person','per_room_night']).nullish()});
const decision=z.object({mode:z.enum(['answer','manage','list']),lookup:z.enum(['trip','global','both']).nullish(),operations:z.array(operation).max(18)});

export function validatePreferenceIntent(input,raw){
  const result=decision.parse(raw),addressed=new Set();
  const ops=result.operations.map(op=>{
    if(!input.question.includes(op.quote))throw Error('记忆依据与原话不符');
    const target=op.target&&input.items.find(i=>i.id===op.target);
    if(op.target&&(!target||addressed.has(op.target)))throw Error('记忆对象无法核对');
    if(target)addressed.add(op.target);
    if(op.action==='forget'){
      if(!target)throw Error('请选择要忘记的偏好');
      return {action:'forget',target:target.id,quote:op.quote};
    }
    if(!op.text||!op.scope||op.day&&(op.day>input.days||op.scope==='global'))throw Error('记忆适用范围不清楚');
    const key=op.key||'preference';
    let value=op.value??op.text,day=op.day||null;
    if(['hotel_budget','dining_budget','day_start'].includes(key)){
      if(!Number.isFinite(value)||value<0||(key==='day_start'&&(!Number.isInteger(value)||value>=1440)))throw Error('偏好的数值无法核对');
    }
    if(key==='day_start'&&!containsClock(op.quote,value))throw Error('出发时间与原话不符');
    if(['first_stop','morning_anchor'].includes(key)){
      if(op.scope==='global')throw Error('这项安排需要指定行程');
      day=day||input.day;
      if(key==='morning_anchor'&&input.place&&(value===input.place.name||value===input.place.id||op.text.includes(input.place.name)))value=input.place.id;
    }
    return {action:'save',target:target?.scope===op.scope?target.id:undefined,scope:op.scope,quote:op.quote,text:op.text,key,value,day,amount_scope:op.amount_scope};
  });
  // The memory extractor may acknowledge the budget while leaving the itinerary request unanswered.
  const clauses=input.question.split(/[。，、；！？,.!?;\n]/u).map(c=>c.trim()).filter(c=>c.length>=4);
  const uncovered=ops.length&&clauses.some(c=>!ops.some(op=>op.quote.includes(c)||c.includes(op.quote)));
  const mode=result.mode==='manage'&&(uncovered||input.pending_proposal&&!ops.length)?'answer':result.mode;
  return {mode,lookup:result.lookup||'both',operations:ops};
}

export async function preferenceIntent(raw,env,options){
  const input=query.parse(raw);
  const run=createRuntime(env,{...options,deadline:22000});
  try {
    const decision=await run.model('travel_preferences',input,{maxTokens:1600});
    return validatePreferenceIntent(input,decision);
  }finally{run.dispose();}
}
