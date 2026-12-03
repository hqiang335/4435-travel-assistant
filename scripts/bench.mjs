import {readFile} from 'node:fs/promises';
import {createTrip} from '../public/demo/trip.js';
const book = JSON.parse(await readFile('/Users/q/Desktop/26秋/AI交互式系统/旅游Agent/output/main59-jchen-comparison-2026-12-02/cases.json', 'utf8'));
const PORT = process.env.BENCH_PORT || '48740';
const ids = process.argv.slice(2).filter(Boolean).length ? process.argv.slice(2).filter(Boolean) : ['T03','T05','T07','T08','T15','T23','T26'];
const rows = [];
for (const id of ids) {
  const spec = book.travel.find(c => c.id === id);
  if (!spec) { rows.push({id, err:'NOT_FOUND'}); continue; }
  const party = ['T02','T09'].includes(id) ? 3 : 2;
  const trip = createTrip({city: spec.city, startDate: spec.date, endDate: spec.date, party, dayEnd: 1320});
  trip.id = 'bench-' + id.toLowerCase();
  const input = {trip, question: spec.question, day: 1, scope: {type:'day', day:1}, conversation_id: 'bench-' + id.toLowerCase(), conversation_protocol: 1, memory: {revision:0, items:[], history:[], summary:[]}};
  const start = performance.now(); let events = [];
  try {
    const resp = await fetch('http://127.0.0.1:' + PORT + '/api/assistant', {method:'POST', headers:{'Content-Type':'application/json', Accept:'application/x-ndjson'}, body:JSON.stringify(input), signal:AbortSignal.timeout(240000)});
    const reader = resp.body.getReader(), dec = new TextDecoder(); let buf = '';
    while (true) { const {done, value} = await reader.read(); if (done) break; const t = dec.decode(value, {stream:true}); buf += t; let at; while ((at = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, at); buf = buf.slice(at+1); if (!l.trim()) continue; try { events.push(JSON.parse(l)); } catch {} } }
    const result = events.findLast(e => e.type === 'result')?.result || (events.length === 1 ? events[0] : null);
    const ls = result?.live_status;
    const dated = (ls?.price_observations || []).filter(o => (o.price_kinds || []).includes('date_display'));
    const amts = [...new Set(dated.flatMap(o => (o.prices || []).map(p => p.amount)))];
    const hasGuide = /##|路线|动线|先后|顺序|上午|下午|时间/.test(result?.answer || '');
    rows.push({
      id, city: spec.city, elapsed_ms: Math.round(performance.now() - start), ok: !!result?.ok,
      live: ls?.status || 'none', dated_count: dated.length, amounts: amts.slice(0,10), missing: (ls?.missing || []).length,
      answer_chars: (result?.answer || '').length, guide: hasGuide,
    });
  } catch (e) { rows.push({id, city: spec.city, err: e.name + ': ' + e.message}); }
  console.log(JSON.stringify(rows[rows.length - 1]));
  await new Promise(r => setTimeout(r, 800));
}
const n = rows.length, ok = rows.filter(r => r.ok).length, dated = rows.filter(r => r.dated_count > 0).length, complete = rows.filter(r => r.live === 'observed').length;
console.log('SUMMARY ' + JSON.stringify({cases: n, ok, with_date_price: dated, observed: complete, avg_elapsed_ms: Math.round(rows.reduce((a,r)=>a+(r.elapsed_ms||0),0)/Math.max(1,rows.filter(r=>r.elapsed_ms).length)), missing_total: rows.reduce((a,r)=>a+(r.missing||0),0)}));
