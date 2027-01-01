// Serves out/'s clips, with ranges, for the TV: node serve.mjs <address> <port>
import { createServer } from 'node:http';
import { statSync, createReadStream, readdirSync } from 'node:fs';
const dir = new URL('out/', import.meta.url);
createServer((req, res) => {
  const name = req.url.slice(1);
  if (!/\.(mkv|mp4)$/.test(name) || !readdirSync(dir).includes(name)) { res.writeHead(404).end(); return; }
  const file = new URL(name, dir), size = statSync(file).size;
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), from = m ? +m[1] : 0, to = Math.min(m && m[2] ? +m[2] : Infinity, size - 1);
  if (from > to) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end(); return; }
  const head = { 'Content-Type': name.endsWith('mkv') ? 'video/x-matroska' : 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1 };
  if (m) head['Content-Range'] = `bytes ${from}-${to}/${size}`;
  res.writeHead(m ? 206 : 200, head);
  if (req.method === 'HEAD') res.end(); else createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
}).listen(+process.argv[3], process.argv[2]);
