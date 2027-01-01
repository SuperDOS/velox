// Tells the test app which films to play and where: node films.mjs <address> <port> <the TV's address> <ratingKey[:start]>...
// The server's address and token come from the Velox tab of the debug Chrome (tools/browser), stay in memory, and only
// go to that TV, in the answer to a POST. Nothing of them is printed.
import { createServer } from 'node:http';
const [address, port, tv, ...keys] = process.argv.slice(2);
const tab = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(t => t.type === 'page' && /localhost:8080/.test(t.url));
if (!tab) throw new Error('no Velox tab');
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise(r => { ws.onopen = r; });
const said = await new Promise(r => {
  ws.onmessage = m => r(JSON.parse(m.data).result);
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { awaitPromise: true, returnByValue: true, expression: `(async () => { const s = __ss.session.server, films = [];
    for (const k of ${JSON.stringify(keys)}) { const [id, at] = k.split(':'), p = (await s.get('/library/metadata/' + id)).Metadata[0].Media[0].Part[0]; films.push({ key: p.key, at: +at || 1200 }); }
    return JSON.stringify({ uri: s.uri, token: s.token, films }); })()` } }));
});
ws.close();
if (!said.result || !said.result.value) throw new Error('the Velox tab didn\'t answer');
createServer((q, r) => {
  const from = (q.socket.remoteAddress || '').replace('::ffff:', '');
  if (q.method !== 'POST' || q.url !== '/film' || (from !== tv && from !== address && from !== '127.0.0.1')) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }).end(said.result.value);
  console.log('told');
}).listen(+port, address, () => console.log(keys.length + ' films ready'));
