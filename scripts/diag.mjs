import {readFile} from 'node:fs/promises';
import {createTrip} from '../public/demo/trip.js';
const book = JSON.parse(await readFile('/Users/q/Desktop/26秋/AI交互式系统/旅游Agent/output/main59-jchen-comparison-2026-12-02/cases.json', 'utf8'));
const id = process.argv[2] || 'T23';
const spec = book.travel.find(c => c.id === id);
const trip = createTrip({city: spec.city, startDate: spec.date, endDate: spec.date, party: ['T02','T09'].includes(id)?3:2, dayEnd: 1320});
trip.id = 'diag-' + id.toLowerCase();
const input = {trip, question: spec.question, day:1, scope:{type:'day',day:1}, conversation_id:'diag-'+id.toLowerCase(), conversation_protocol:1, memory:{revision:0,items:[],history:[],summary:[]}};
const start = performance.now(); let events = [];
const resp = await fetch('http://127.0.0.1:48740/api/assistant', {method:'POST', headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'}, body:JSON.stringify(input), signal:AbortSignal.timeout(240000)});
const reader = resp.body.getReader(), dec = new TextDecoder(); let buf='';
while(true){const {done,value}=await reader.read(); if(done)break; const t=dec.decode(value,{stream:true}); buf+=t; let at; while((at=buf.indexOf('\n'))>=0){const l=buf.slice(0,at); buf=buf.slice(at+1); if(!l.trim())continue; try{events.push(JSON.parse(l));}catch{}}}
const result = events.findLast(e=>e.type==='result')?.result || (events.length===1?events[0]:null);
console.log('=== ' + id + ' ' + spec.city + ' | elapsed ' + Math.round(performance.now()-start) + 'ms | live ' + result?.live_status?.status + ' ===');
console.log('QUESTION:', spec.question);
console.log('missing:', JSON.stringify(result?.live_status?.missing));
const obs = result?.live_status?.price_observations || [];
console.log('price_observations (' + obs.length + '):');
for (const o of obs.slice(0, 20)) console.log('  - [' + (o.price_kinds||[]).join(',') + '] ' + o.product + ' = ' + (o.prices||[]).map(p=>p.amount).join('/') + (o.conditions? ' | '+o.conditions : ''));
const trace = result?.observability?.trace || result?.trace || events.findLast(e=>e.observability)?.observability?.trace || [];
console.log('--- entity/product trace ---');
for (const t of trace) {
  if (t.phase === 'candidate_decision') console.log('  candidate_decision ' + t.reason + ' | ' + (t.title||'').slice(0,60) + ' | ' + (t.url||''));
  else if (t.phase === 'product_calendar') console.log('  product_calendar ' + t.status + ' ' + (t.reason||'') + ' rows=' + t.rows);
  else if (t.phase === 'expert_links') console.log('  expert_links count=' + t.count);
}
console.log('--- ANSWER (first 1800) ---');
console.log((result?.answer || '(no answer)').slice(0, 1800));
