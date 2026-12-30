// Decodes old kinds of video beside the page (js/platform/oldplayer.js): reads the
// file by ranges, and hands over pictures and sound a little ahead of the clock.
//   in:  { op: 'open', url } · { op: 'until', at: seconds } · { op: 'jump', to, gen }
//   out: { op: 'ready', info } · { op: 'picture', … } · { op: 'sound', … } · { op: 'end', gen } · { op: 'fail', why }
/* global OldVideo, importScripts */
importScripts('ffmpeg.js');

var CHUNK = 524288;
var KEEP = 12;       // chunks: an AVI's sound and picture can lie apart
var SLICE_MS = 40;   // then look for messages
var SOUND = 0.2;     // seconds of sound handed over at once
var LEAD = 4;        // seconds the pictures may be past what's asked, waiting for sound that may have ended
var SMALL = 1024 * 576;
var m = null, url = '', size = 0, chunks = {}, order = [], broken = '';
var gen = 0, until = 0, video = -1, audio = -1, over = false, going = false, hasSound = false;
var held = null;     // sound being gathered: { at, len, rate, parts: [[Float32Array per channel]] }

function fetchRange(from, to) {
  for (var tries = 0; ; tries++) {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', url, false);
      x.responseType = 'arraybuffer';
      x.setRequestHeader('Range', 'bytes=' + from + '-' + (to - 1));
      x.send();
      if (x.status !== 206) throw new Error('range request answered ' + x.status);
      var said = /\/(\d+)$/.exec(x.getResponseHeader('Content-Range') || '');
      if (said) size = Number(said[1]);
      return new Uint8Array(x.response);
    } catch (e) { if (tries >= 2) throw e; }
  }
}
function chunk(n) {
  if (chunks[n]) return chunks[n];
  chunks[n] = fetchRange(n * CHUNK, Math.min((n + 1) * CHUNK, size || (n + 1) * CHUNK));
  order.push(n);
  if (order.length > KEEP) delete chunks[order.shift()];
  return chunks[n];
}
// FFmpeg asks for bytes; it waits for them.
function readAt(at, to, n) {
  try {
    var c = chunk(Math.floor(at / CHUNK)), from = at % CHUNK, part = c.subarray(from, from + n);
    m.HEAPU8.set(part, to);
    return part.length;
  } catch (e) { broken = e.message || 'the file can\'t be read'; return -1; }
}

function giveSound() {
  if (!held) return;
  var h = held, all = [];
  held = null;
  for (var c = 0; c < h.parts[0].length; c++) {
    var one = new Float32Array(h.n), at = 0;
    h.parts.forEach(function (p) { one.set(p[c], at); at += p[c].length; });
    all.push(one);
  }
  postMessage({ op: 'sound', gen: gen, at: h.at, len: h.n / h.rate, rate: h.rate, channels: all }, all.map(function (a) { return a.buffer; }));
}
function takeSound() {
  var at = m._got(0), n = m._got(8), channels = m._got(9), rate = m._got(10), from = m._samples() / 4, part = [];
  for (var c = 0; c < channels; c++) part.push(m.HEAPF32.slice(from + c * n, from + (c + 1) * n));
  if (held && (Math.abs(held.at + held.n / held.rate - at) > 0.05 || held.rate !== rate || held.parts[0].length !== channels)) giveSound();
  if (!held) held = { at: at, n: 0, rate: rate, parts: [] };
  held.parts.push(part);
  held.n += n;
  audio = at + n / rate;
  if (held.n >= rate * SOUND) giveSound();
}
function takePicture() {
  var w = m._got(2), h = m._got(3), cw = m._got(4), ch = m._got(5), planes = m._got(6), from = m._pixels();
  var bytes = m.HEAPU8.slice(from, from + (planes === 3 ? w * h + 2 * cw * ch : w * h * 3));
  video = m._got(0);
  postMessage({ op: 'picture', gen: gen, at: video, w: w, h: h, cw: cw, ch: ch, planes: planes, full: !!m._got(7), bytes: bytes }, [bytes.buffer]);
}

function run() {
  going = false;
  if (!m || over) return;
  var stop = Date.now() + SLICE_MS;
  try {
    while (video < until + LEAD && (video < until || (hasSound && audio < until))) {
      var r = m._step();
      if (broken) throw new Error(broken);
      if (r === 1) takePicture();
      else if (r === 2) takeSound();
      else if (r < 0) { giveSound(); over = true; postMessage({ op: 'end', gen: gen }); return; }
      if (Date.now() > stop) { going = true; setTimeout(run, 0); return; }
    }
  } catch (e) { over = true; postMessage({ op: 'fail', why: e.message || String(e) }); }
}
function go() { if (!going) { going = true; setTimeout(run, 0); } }

var WHY = { '-1': 'not a file it knows', '-2': 'no decoder for this video', '-3': 'no video in it' };
onmessage = function (e) {
  var q = e.data;
  if (q.op === 'open') {
    url = q.url;
    var opts = { readAt: readAt };
    OldVideo(opts).then(function (made) {
      m = made;
      chunk(0);
      var r = m._openfile(size);
      if (r) throw new Error(broken || WHY[r] || 'error ' + r);
      var i = [0, 1, 2, 3, 4, 5, 6].map(function (k) { return m._info(k); });
      if (i[1] * i[2] > SMALL) throw new Error('too big a picture (' + i[1] + 'x' + i[2] + ')');
      hasSound = i[4] > 0;
      postMessage({ op: 'ready', info: { length: i[0], w: i[1], h: i[2], aspect: i[3], channels: i[4], rate: i[5], mute: !!i[6], names: m.UTF8ToString(m._names()) } });
    }).catch(function (x) { over = true; postMessage({ op: 'fail', why: x.message || String(x) }); });
  } else if (q.op === 'until') {
    if (q.at > until) { until = q.at; go(); }
  } else if (q.op === 'jump' && m) {
    gen = q.gen; held = null; over = false; video = audio = -1; until = q.to + 0.5;
    try { m._jump(q.to); } catch (x) { postMessage({ op: 'fail', why: x.message || String(x) }); return; }
    go();
  }
};
