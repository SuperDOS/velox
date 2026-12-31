// Serves only bars-hdr.mp4, with ranges, for AVPlay: node serve.mjs <address> <port>
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const film = readFileSync(new URL('out/bars-hdr.mp4', import.meta.url));
createServer((req, res) => {
  if (req.url !== '/bars-hdr.mp4') { res.writeHead(404).end(); return; }
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), from = m ? +m[1] : 0, to = Math.min(m && m[2] ? +m[2] : Infinity, film.length - 1);
  if (from > to) { res.writeHead(416, { 'Content-Range': 'bytes */' + film.length }).end(); return; }
  const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1 };
  if (m) head['Content-Range'] = `bytes ${from}-${to}/${film.length}`;
  res.writeHead(m ? 206 : 200, head).end(req.method === 'HEAD' ? undefined : film.subarray(from, to + 1));
}).listen(+process.argv[3], process.argv[2]);
