import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderTicketCatalog} from '../../../../lib/ticket-presentation.mjs';
import {spendingAnswer,budgetNumbers,selectedBudgetNumbers} from '../../../../lib/travel-amounts.mjs';
import {walkingAdvice} from '../../../../lib/walking-advice.mjs';
import {accommodationConnections} from '../../../../lib/accommodation-connections.mjs';
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url)));
const f=read('replay-input.json'),map=read('map-replay.json');
const expected=read('fixed-evidence.json');
const quote=renderTicketCatalog({...f.ticket,plain_adult:true},{question:f.question,admission_count:f.adults});
assert.equal(quote,expected.ticket.candidate);
assert.match(spendingAnswer(f.budget,[f.budget_question]),/50 元/);
assert.equal(spendingAnswer(f.bad_budget,[f.budget_question]),null);
const numbers=budgetNumbers([f.budget_question]);
const find=value=>numbers.find(n=>n.value===value)?.id;
const ids={total:find(1200),deductions:[200,480,320].map(find),people:numbers.find(n=>n.quote==='两')?.id,days:numbers.at(-1).id,per_day:true,per_person:true};
assert.match(spendingAnswer(selectedBudgetNumbers(ids,numbers),[f.budget_question]),/50 元/);
for(const id of ['N01','G01']){
  const candidates=Object.values(map.search).flatMap(x=>x.candidates);
  const origin=candidates.find(p=>p.location && [p.location.longitude,p.location.latitude].map(n=>n.toFixed(6)).join(",")===f.entrance_origin);
  const answer=await walkingAdvice({request:f.walk[id],park:map.place.B000A7O1CU,origin,city:'北京',departure:'2026-12-01T09:00:00+08:00',run:{trace:[]},
    search:async term=>map.search[term]||{candidates:[]},route:async q=>map.routes[q.origin+'>'+q.destination]||{alternatives:[]}});
  assert.equal(answer?.answer,expected[id].B_replayed);
}
const fixed=read('district-fixed.json');
const historical=async(question,departure)=>accommodationConnections({question,history:[],city:'杭州',date:'2026-12-01',
  run:{model:async()=>({...f.area_decision,transport:'rail',departure})},
  search:async term=>({candidates:f.station_queries[term]||[]}),route:async q=>f.station_routes.routes[q.mode]});
assert.match(fixed.data.answer,/杭州东站/);
const unknown=await historical(fixed.question,null);
assert.match(unknown.answer,/约 9 分钟/);
assert.match(unknown.answer,/哪个车站出发/);
assert.doesNotMatch(unknown.answer,/杭州东站|17 分钟/);
const specified=await historical(fixed.question+' 我从杭州东站出发。',{source:'question',name:'杭州东站',quote:'我从杭州东站出发'});
assert.match(specified.answer,/杭州东站/);assert.match(specified.answer,/17 分钟/);
console.log('Verified tickets, budget, gate and walking legs, plus both unspecified and explicitly named departure stations with historical map data.');
