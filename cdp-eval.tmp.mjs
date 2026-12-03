import WebSocket from 'ws';
const url = process.argv[2];
const expr = process.argv[3];
const ws = new WebSocket(url, {maxPayload: 64*1024*1024});
ws.on('open', () => {
  ws.send(JSON.stringify({id:1, method:'Runtime.evaluate', params:{expression:expr, returnByValue:true, awaitPromise:true}}));
});
ws.on('message', d => {
  const m = JSON.parse(d);
  if (m.id === 1) {
    console.log(JSON.stringify(m.result, null, 2).slice(0, 20000));
    ws.close();
  }
});
ws.on('error', e => { console.error('ERR', e.message); process.exit(1); });
