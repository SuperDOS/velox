#!/usr/bin/env node
// An example of a Velox add-on: the videos in a folder on this computer.
// Needs Node.js 18 or later and nothing else:
//
//   node server.js <folder> [port]
//
// Then add http://<this computer's address>:7070 in Velox (Settings → Add-ons).
// There's no password: anyone on your network can read what's in that folder.
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = fs.realpathSync(process.argv[2] || '.');
const PORT = Number(process.argv[3]) || 7070;
const VIDEO = { mp4: 'video/mp4', m4v: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo', mov: 'video/quicktime', ts: 'video/mp2t', mpg: 'video/mpeg' };
const SUBTITLES = ['srt', 'vtt', 'ass', 'ssa'];

const ext = name => path.extname(name).slice(1).toLowerCase();
const stem = name => name.slice(0, name.length - path.extname(name).length);
const address = rel => 'file/' + rel.split('/').map(encodeURIComponent).join('/');

// A path from Velox → where that is on the disk. Never outside the folder.
function onDisk(rel) {
  const full = fs.realpathSync(path.join(ROOT, rel));
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) throw new Error('outside the folder');
  return full;
}

// What's in a folder: its folders and videos, each with the subtitles beside it.
function browse(rel) {
  const names = fs.readdirSync(onDisk(rel)).filter(n => !n.startsWith('.'));
  const items = [];
  for (const name of names) {
    const at = rel ? rel + '/' + name : name;
    let stat;
    try { stat = fs.statSync(onDisk(at)); } catch (e) { continue; } // gone, or not ours to show
    if (stat.isDirectory()) items.push({ type: 'folder', id: at, title: name, path: at, modified: Math.round(stat.mtimeMs) });
    else if (VIDEO[ext(name)]) {
      items.push({
        type: 'video', id: at, title: stem(name), url: address(at), container: ext(name),
        size: stat.size, modified: Math.round(stat.mtimeMs),
        // 'Film.sv.srt' beside 'Film.mkv': lang is 'sv'
        subtitles: names.filter(s => SUBTITLES.includes(ext(s)) && (stem(s) === stem(name) || s.startsWith(stem(name) + '.')))
          .map(s => ({ url: address(rel ? rel + '/' + s : s), lang: stem(s).slice(stem(name).length + 1), format: ext(s) })),
      });
    }
  }
  return { items };
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

// The file, or the part of it that Range asks for: the TV can't skip without it.
function send(req, res, rel) {
  const full = onDisk(rel);
  const { size } = fs.statSync(full);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let from = 0, to = size - 1;
  if (range && range[1]) { from = Number(range[1]); if (range[2]) to = Math.min(to, Number(range[2])); } else if (range && range[2]) from = Math.max(0, size - Number(range[2]));
  if (from > to) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
  const headers = { 'Content-Type': VIDEO[ext(rel)] || 'text/plain', 'Content-Length': to - from + 1, 'Accept-Ranges': 'bytes' };
  if (range) headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + size;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const file = fs.createReadStream(full, { start: from, end: to });
  file.on('error', () => res.destroy());
  res.on('close', () => file.destroy()); // the TV breaks off when you skip
  file.pipe(res);
}

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') json(res, 405, { error: 'only GET' });
    else if (url.pathname === '/manifest.json') json(res, 200, { protocol: 1, id: 'example.folder', name: path.basename(ROOT), version: '1.0.0' });
    else if (url.pathname === '/browse') json(res, 200, browse(url.searchParams.get('path') || ''));
    else if (url.pathname.startsWith('/file/')) {
      const rel = url.pathname.slice(6).split('/').map(decodeURIComponent).join('/');
      if (!VIDEO[ext(rel)] && !SUBTITLES.includes(ext(rel))) throw new Error('not a video');
      send(req, res, rel);
    } else json(res, 404, { error: 'not found' });
  } catch (e) {
    json(res, 404, { error: 'not found' }); // Velox shows this text
  }
}).on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? 'Port ' + PORT + ' is taken. Try another: node server.js <folder> 7071' : e.message);
  process.exit(1);
}).listen(PORT, () => console.log('Sharing ' + ROOT + ' on port ' + PORT));
