import WebSocket from 'ws';
const [url, expr] = process.argv.slice(2);
const ws = new WebSocket(url, {maxPayload: 256*1024*1024});
ws.on('open', () => ws.send(JSON.stringify({id:1, method:'Runtime.evaluate', params:{expression:expr, returnByValue:true, awaitPromise:true}})));
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.id === 1) {
    if (m.result?.exceptionDetails) { console.error(JSON.stringify(m.result.exceptionDetails)); process.exit(2); }
    process.stdout.write(m.result?.result?.value ?? JSON.stringify(m.result));
    ws.close();
  }
});
ws.on('error', e => { console.error('ERR', e.message); process.exit(1); });
