// A real film for the WASM player: an MKV read from the server as it plays, taken apart into packets.
// No part of it knows the player: openFilm(read, stream) → { video, audio, duration, delay, from(time, give, full) }.
//   read(from, to) → Uint8Array; stream(from, signal) → a ReadableStream's reader.
(function (out) {
var EBML = 0x1A45DFA3, SEGMENT = 0x18538067, SEEKHEAD = 0x114D9B74, INFO = 0x1549A966, TRACKS = 0x1654AE6B, CUES = 0x1C53BB6B, CLUSTER = 0x1F43B675;
var LOOK = 24; // pictures seen before one is given, to know the order they're shown in

// The element at i: { id, size (-1: not told), at: where its contents begin }, or null when it isn't all there.
function head(b, i) {
  if (i >= b.length) return null;
  var n = 1, m = 0x80, id = 0, size = 0, k;
  while (n <= 4 && !(b[i] & m)) { n++; m >>= 1; }
  if (n > 4) throw new Error('mkv: no element at ' + i);
  if (i + n >= b.length) return null;
  for (k = 0; k < n; k++) id = id * 256 + b[i + k];
  i += n; n = 1; m = 0x80;
  while (n <= 8 && !(b[i] & m)) { n++; m >>= 1; }
  if (n > 8) throw new Error('mkv: no size at ' + i);
  if (i + n > b.length) return null;
  size = b[i] & (m - 1);
  var all = size === m - 1;
  for (k = 1; k < n; k++) { size = size * 256 + b[i + k]; if (b[i + k] !== 255) all = false; }
  return { id: id, size: all ? -1 : size, at: i + n };
}
function each(b, from, to, f) {
  for (var i = from, h; i < to && (h = head(b, i)); i = h.at + h.size) { if (h.size < 0) return; f(h.id, h.at, Math.min(to, h.at + h.size)); }
}
function num(b, from, to) { var v = 0; for (; from < to; from++) v = v * 256 + b[from]; return v; }
function float(b, from, to) { var d = new DataView(b.buffer, b.byteOffset + from, to - from); return to - from === 8 ? d.getFloat64(0) : d.getFloat32(0); }
function text(b, from, to) { var s = ''; for (; from < to && b[from]; from++) s += String.fromCharCode(b[from]); return s; }
var hex = function (n) { return (n < 16 ? '0' : '') + n.toString(16); };

function readTrack(b, from, to) {
  var t = { number: 0, type: 0, codec: '', setup: null, lasts: 0, width: 0, height: 0, channels: 1, hertz: 8000, strip: null, language: 'eng', packed: false };
  each(b, from, to, function (id, a, z) {
    if (id === 0xD7) t.number = num(b, a, z);
    else if (id === 0x83) t.type = num(b, a, z);
    else if (id === 0x86) t.codec = text(b, a, z);
    else if (id === 0x22B59C) t.language = text(b, a, z);
    else if (id === 0x63A2) t.setup = b.slice(a, z);
    else if (id === 0x23E383) t.lasts = num(b, a, z) / 1e9;
    else if (id === 0xE0) each(b, a, z, function (i, c, d) { if (i === 0xB0) t.width = num(b, c, d); else if (i === 0xBA) t.height = num(b, c, d); });
    else if (id === 0xE1) each(b, a, z, function (i, c, d) { if (i === 0x9F) t.channels = num(b, c, d); else if (i === 0xB5) t.hertz = float(b, c, d); });
    else if (id === 0x6D80) each(b, a, z, function (i, c, d) { if (i === 0x6240) each(b, c, d, function (j, e, f) { // the start of every frame, kept once
      if (j === 0x5035) t.packed = true;
      if (j === 0x5034) { var how = 0; each(b, e, f, function (k, g, h) { if (k === 0x4254) how = num(b, g, h); else if (k === 0x4255) t.strip = b.slice(g, h); }); if (how !== 3) t.packed = true; }
    }); });
  });
  return t;
}

// Parameter sets as Annex B, the length of a NAL's size, and the codec's name, from avcC / hvcC.
function setUp(t) {
  var c = t.setup, sets = [], i, k, n;
  var add = function (at, len) { sets.push(0, 0, 0, 1); for (var q = 0; q < len; q++) sets.push(c[at + q]); };
  if (t.codec === 'V_MPEG4/ISO/AVC') {
    t.hevc = false; t.nal = (c[4] & 3) + 1;
    for (i = 6, k = c[5] & 31; k--; i += 2 + n) { n = c[i] * 256 + c[i + 1]; add(i + 2, n); }
    for (k = c[i++]; k--; i += 2 + n) { n = c[i] * 256 + c[i + 1]; add(i + 2, n); }
    // From the parameter set itself: some files have zeros in the header.
    t.mime = 'video/mp4; codecs="avc1.' + hex(sets[5]) + hex(sets[6]) + hex(sets[7]) + '"';
  } else if (t.codec === 'V_MPEGH/ISO/HEVC') {
    t.hevc = true; t.nal = (c[21] & 3) + 1;
    var flags = 0, more = [];
    for (i = 31; i >= 0; i--) flags = flags * 2 + (c[2 + (i >> 3)] >> (7 - (i & 7)) & 1);
    for (i = 6; i < 12; i++) more.push(c[i].toString(16).toUpperCase());
    while (more.length && more[more.length - 1] === '0') more.pop();
    t.mime = 'video/mp4; codecs="hev1.' + ['', 'A', 'B', 'C'][c[1] >> 6] + (c[1] & 31) + '.' + flags.toString(16).toUpperCase() + '.' + (c[1] & 32 ? 'H' : 'L') + c[12] + (more.length ? '.' + more.join('.') : '') + '"';
    for (i = 23, k = c[22]; k--;) { var m = c[i + 1] * 256 + c[i + 2]; for (i += 3; m--; i += 2 + n) { n = c[i] * 256 + c[i + 1]; add(i + 2, n); } }
  } else throw new Error('video ' + t.codec + ' isn\'t for this test');
  t.sets = new Uint8Array(sets);
}
// A picture with start codes in place of the sizes; the parameter sets go before a keyframe's (after its delimiter).
function annexB(t, f, key) {
  var parts = [], size = 0, i = 0, n, k;
  while (i + t.nal <= f.length) {
    for (n = 0, k = 0; k < t.nal; k++) n = n * 256 + f[i + k];
    i += t.nal;
    if (!n || i + n > f.length) break;
    parts.push([i, n]); size += n + 4; i += n;
  }
  var to = new Uint8Array(size + (key ? t.sets.length : 0)), at = 0, type = parts.length ? (t.hevc ? f[parts[0][0]] >> 1 & 63 : f[parts[0][0]] & 31) : -1;
  var first = type === (t.hevc ? 35 : 9) ? 1 : 0;
  parts.forEach(function (p, j) {
    if (key && j === first) { to.set(t.sets, at); at += t.sets.length; }
    to[at + 3] = 1; to.set(f.subarray(p[0], p[0] + p[1]), at + 4); at += p[1] + 4;
  });
  return to;
}

// Bytes in, frames out: block(track, seconds, key, bytes). at: where in the file the first byte is.
function Parser(at, scale, tracks, block) {
  var have = [], size = 0, need = 12, skip = 0, time = 0, p = this;
  p.at = at; // everything before this has been used
  p.left = function () { return size; }; // held, but not used yet
  p.push = function (chunk) {
    if (skip) { var n = Math.min(skip, chunk.length); skip -= n; p.at += n; chunk = chunk.subarray(n); if (!chunk.length) return; }
    have.push(chunk); size += chunk.length;
    if (size < need) return;
    var b = have.length === 1 ? have[0] : new Uint8Array(size), i = 0, o = 0, h;
    if (have.length > 1) have.forEach(function (c) { b.set(c, o); o += c.length; });
    need = 12;
    while ((h = head(b, i))) {
      if (h.id === CLUSTER || h.id === SEGMENT) { i = h.at; continue; }
      if (h.size < 0) throw new Error('mkv: an element without a size');
      var end = h.at + h.size;
      if (h.id === 0xE7 || h.id === 0xA3 || h.id === 0xA0) {
        if (end > b.length) { need = end - i; break; }
        if (h.id === 0xE7) time = num(b, h.at, end);
        else if (h.id === 0xA3) frames(b, h.at, end, null);
        else {
          var at2 = 0, to2 = 0, key = true;
          each(b, h.at, end, function (id, a, z) { if (id === 0xA1) { at2 = a; to2 = z; } else if (id === 0xFB) key = false; });
          if (to2) frames(b, at2, to2, key);
        }
      } else if (end > b.length) { p.at += b.length; skip = end - b.length; have = []; size = 0; return; }
      i = end;
    }
    p.at += i;
    have = i < b.length ? [b.slice(i)] : []; size = b.length - i;
  };
  function frames(b, a, z, key) {
    var n = b[a] & 0x80 ? 1 : b[a] & 0x40 ? 2 : 0, t = tracks[n === 1 ? b[a] & 127 : n === 2 ? (b[a] & 63) * 256 + b[a + 1] : -1];
    if (!t) return;
    a += n;
    var when = (time + ((b[a] << 24 >> 16) | b[a + 1])) * scale, flags = b[a + 2], lace = flags >> 1 & 3, sizes = [], k, c, s;
    a += 3;
    if (key == null) key = !!(flags & 0x80);
    if (!lace) sizes = [z - a];
    else {
      c = b[a++] + 1;
      if (lace === 2) { for (k = 0; k < c; k++) sizes.push((z - a) / c); }
      else {
        var sum = 0;
        for (k = 0; k < c - 1; k++) {
          if (lace === 1) { s = 0; do s += b[a]; while (b[a++] === 255); }
          else { var h = vint(b, a); a += h[1]; s = k ? s + h[0] - (Math.pow(2, 7 * h[1] - 1) - 1) : h[0]; }
          sizes.push(s); sum += s;
        }
        sizes.push(z - a - sum);
      }
    }
    for (k = 0; k < sizes.length; k++) {
      var f = b.subarray(a, a + sizes[k]); a += sizes[k];
      if (t.strip) { var w = new Uint8Array(t.strip.length + f.length); w.set(t.strip); w.set(f, t.strip.length); f = w; }
      block(t, when + k * (t.lasts || 0), key, f);
    }
  }
  function vint(b, i) { var n = 1, m = 0x80, v; while (!(b[i] & m)) { n++; m >>= 1; } v = b[i] & (m - 1); for (var k = 1; k < n; k++) v = v * 256 + b[i + k]; return [v, n]; }
}

// Pictures come in the order they're decoded in, with only the time each is shown. Decoding times are
// those same times in order, and everything is shown `delay` later so that none is late.
function Timer(film, give) {
  var held = [], times = [], last = -1;
  this.push = function (x) {
    held.push(x);
    var i = times.length; while (i && times[i - 1] > x.pts) i--;
    times.splice(i, 0, x.pts);
    if (held.length > LOOK) one();
  };
  this.end = function () { while (held.length) one(); };
  function one() {
    if (film.delay == null) film.delay = held.reduce(function (d, x, i) { return Math.max(d, times[i] - x.pts); }, 2 * held[0].lasts) + held[0].lasts; // and a picture to spare: others may be held back more
    var x = held.shift(), d = times.shift();
    if (d > x.pts + film.delay + 1e-6) film.late++;
    x.dts = Math.max(last + 1e-4, Math.min(d, x.pts + film.delay)); last = x.dts; x.pts += film.delay;
    give(x);
  }
}

async function openFilm(ask, stream, want) {
  var read = async function (from, to) {
    for (var n = 1; ; n++) { try { return await ask(from, to); } catch (e) { if (n > 3) throw e; await new Promise(function (ok) { setTimeout(ok, 300 * n); }); } }
  };
  var b = await read(0, 262144), h = head(b, 0);
  if (!h || h.id !== EBML) throw new Error('not an MKV');
  var s = head(b, h.at + h.size);
  if (!s || s.id !== SEGMENT) throw new Error('mkv: no segment');
  var base = s.at, places = {}, film = { delay: null, late: 0, duration: 0, scale: 0.001, cues: [], tracks: [], broken: 0 };
  for (var i = base, e; (e = head(b, i)) && e.id !== CLUSTER && e.size >= 0; i = e.at + e.size) {
    places[e.id] = i - base;
    if (e.id === SEEKHEAD && e.at + e.size <= b.length) each(b, e.at, e.at + e.size, function (id, a, z) {
      if (id !== 0x4DBB) return;
      var what = 0, where = 0;
      each(b, a, z, function (j, c, d) { if (j === 0x53AB) what = num(b, c, d); else if (j === 0x53AC) where = num(b, c, d); });
      if (!(what in places)) places[what] = where;
    });
  }
  var get = async function (id) {
    if (!(id in places)) throw new Error('mkv: no ' + id.toString(16));
    var at = base + places[id], x = at + 12 <= b.length ? b.subarray(at) : await read(at, at + 65536), q = head(x, 0);
    if (!q || q.id !== id) throw new Error('mkv: ' + id.toString(16) + ' isn\'t where it should be');
    if (q.at + q.size > x.length) x = await read(at, at + q.at + q.size);
    return x.subarray(q.at, q.at + q.size);
  };
  var x = await get(INFO), long = 0;
  each(x, 0, x.length, function (id, a, z) { if (id === 0x2AD7B1) film.scale = num(x, a, z) / 1e9; else if (id === 0x4489) long = float(x, a, z); });
  film.duration = long * film.scale;
  x = await get(TRACKS);
  each(x, 0, x.length, function (id, a, z) { if (id === 0xAE) film.tracks.push(readTrack(x, a, z)); });
  var v = film.video = film.tracks.filter(function (t) { return t.type === 1; })[0];
  var a = film.audio = film.tracks.filter(function (t) { return t.type === 2 && /^A_E?AC3/.test(t.codec); })[want || 0];
  if (!v || !a) throw new Error('no video, or no Dolby sound');
  if (v.packed || a.packed) throw new Error('mkv: packed tracks aren\'t for this test');
  setUp(v);
  a.lasts = 1536 / a.hertz;
  x = await get(CUES);
  each(x, 0, x.length, function (id, c, d) {
    if (id !== 0xBB) return;
    var t = 0, at = -1;
    each(x, c, d, function (j, k, l) { if (j === 0xB3) t = num(x, k, l); else if (j === 0xB7) { var n = 0, w = 0; each(x, k, l, function (q, m, o) { if (q === 0xF7) n = num(x, m, o); else if (q === 0xF1) w = num(x, m, o); }); if (n === v.number) at = w; } });
    if (at >= 0) film.cues.push([t * film.scale, base + at]);
  });
  if (!film.cues.length) throw new Error('mkv: no index');

  // Reads from the keyframe at or before `time` (the film's own) until stopped: give(0 video | 1 audio, { pts, dts, lasts, key, data }),
  // full() → true when there's enough for now. → { stop(), bytes, done }
  film.from = function (time, give, full, ended, failed) {
    var cue = film.cues[0];
    film.cues.forEach(function (c) { if (c[0] <= time + 1e-3) cue = c; });
    var job = { bytes: 0, done: false, stopped: false }, abort = new AbortController(), begun = -1;
    var timer = new Timer(film, function (x) { give(0, x); flush(); }), waiting = [];
    var flush = function () { if (film.delay != null) { waiting.forEach(function (x) { x.pts += film.delay; x.dts = x.pts; give(1, x); }); waiting = []; } };
    var tracks = {}; tracks[v.number] = v; tracks[a.number] = a;
    var parser = new Parser(cue[1], film.scale, tracks, function (t, when, key, f) {
      if (t === a) { waiting.push({ pts: when, lasts: a.lasts, key: true, data: f.slice() }); flush(); return; }
      if (begun < 0) { if (!key) return; begun = when; }
      if (when < begun - 1e-6) return; // shown before the keyframe, made from pictures that weren't read
      timer.push({ pts: when, lasts: v.lasts || 1 / 24, key: key, data: annexB(v, f, key) });
    });
    job.stop = function () { job.stopped = true; abort.abort(); };
    (async function () {
      for (var tries = 0; !job.stopped;) {
        // After a break it goes on from the first byte that wasn't used.
        try {
          var r = await stream(parser.at + parser.left(), abort.signal);
          for (;;) {
            while (!job.stopped && full()) await new Promise(function (ok) { setTimeout(ok, 100); });
            if (job.stopped) { try { r.cancel().catch(function () {}); } catch (e) {} return; }
            var c = await r.read();
            if (job.stopped) return;
            if (c.done) { timer.end(); flush(); job.done = true; ended(); return; }
            job.bytes += c.value.length; tries = 0;
            parser.push(c.value);
          }
        } catch (e) {
          if (job.stopped) return;
          if (/^mkv/.test(e.message) || ++tries > 4) { failed(e); return; }
          film.broken++;
          await new Promise(function (ok) { setTimeout(ok, 300 * tries); });
        }
      }
    })();
    return job;
  };
  return film;
}
out.openFilm = openFilm;
})(typeof window === 'undefined' ? module.exports : window);
