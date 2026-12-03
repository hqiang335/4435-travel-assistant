import {readFile} from 'node:fs/promises';
import {createTrip} from '../public/demo/trip.js';
const out = '/Users/q/Desktop/26秋/AI交互式系统/旅游Agent/output/main59-jchen-comparison-2026-12-02';
const book = JSON.parse(await readFile(out + '/cases.json', 'utf8'));
const PORT = process.env.BENCH_PORT || '48740';
const ids = process.argv.slice(2).filter(Boolean);
const cases = book.travel.filter(c => !ids.length || ids.includes(c.id));
const rows = [];
for (const spec of cases) {
  const party = ['T02','T09'].includes(spec.id) ? 3 : 2;
  const trip = createTrip({city: spec.city, startDate: spec.date, endDate: spec.date, party, dayEnd: 1320});
  trip.id = 'eval-' + spec.id;
  const input = {trip, question: spec.question, day: 1, scope: {type:'day', day:1}, conversation_id:'eval-'+spec.id, conversation_protocol:1, memory:{revision:0, items:[], history:[], summary:[]}};
  const start = Date.now(); let events = [];
  try {
    const resp = await fetch('http://127.0.0.1:'+PORT+'/api/assistant', {method:'POST', headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'}, body:JSON.stringify(input), signal:AbortSignal.timeout(240000)});
    const reader = resp.body.getReader(), dec = new TextDecoder(); let buf='';
    while(true){const {done,value}=await reader.read(); if(done)break; const t=dec.decode(value,{stream:true}); buf+=t; let at; while((at=buf.indexOf('\n'))>=0){const l=buf.slice(0,at); buf=buf.slice(at+1); if(!l.trim())continue; try{events.push(JSON.parse(l));}catch{}}}
    const result = events.findLast(e=>e.type==='result')?.result || (events.length===1?events[0]:null);
    const ls = result?.live_status;
    let base = null; try { base = JSON.parse(await readFile(out + '/raw/travel/' + spec.id + '-r1-main.json', 'utf8')).result?.live_status; } catch {}
    const dated = (ls?.price_observations||[]).filter(o=>(o.price_kinds||[]).includes('date_display')).length;
    const baseDated = (base?.price_observations||[]).filter(o=>(o.price_kinds||[]).includes('date_display')).length;
    rows.push({id:spec.id, city:spec.city, sec:Math.round((Date.now()-start)/1000), live:ls?.status||'none', base_live:base?.status||'none', dated, base_dated:baseDated, missing:(ls?.missing||[]).length, base_missing:(base?.missing||[]).length, answer:!!(result?.answer?.trim())});
  } catch(e) { rows.push({id:spec.id, city:spec.city, sec:Math.round((Date.now()-start)/1000), err:e.name+': '+e.message}); }
  console.log(JSON.stringify(rows.at(-1)));
  await new Promise(r=>setTimeout(r,1500));
}
const d = rows.filter(r=>!r.err);
console.log('===SUMMARY===');
console.log('cases', d.length);
console.log('dated_improved', d.filter(r=>r.dated>r.base_dated).length, '| same', d.filter(r=>r.dated===r.base_dated).length, '| regressed', d.filter(r=>r.dated<r.base_dated).length);
console.log('missing_improved', d.filter(r=>r.missing<r.base_missing).length, '| same', d.filter(r=>r.missing===r.base_missing).length, '| regressed', d.filter(r=>r.missing>r.base_missing).length);
console.log('avg_sec_mine', Math.round(d.reduce((a,r)=>a+r.sec,0)/Math.max(1,d.length)));
console.log('total_dated_mine', d.reduce((a,r)=>a+r.dated,0), 'vs base', d.reduce((a,r)=>a+r.base_dated,0));
console.log('total_missing_mine', d.reduce((a,r)=>a+r.missing,0), 'vs base', d.reduce((a,r)=>a+r.base_missing,0));
