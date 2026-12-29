// An MKV or M2TS with DTS sound, which the TV can't play: read with that sound
// as AC-3, converted as it goes by (dtsconv.js, FFmpeg's). The file keeps its
// size and everything in it its place, so ranges, the index and resuming work as
// ever: AC-3 is smaller, and what's left over is marked as empty.
// Only loaded (by share.js) when such a file is opened.
'use strict';

var STRIP = 3; // a ContentCompAlgo: the frames' first bytes are left out and said once
var KEEP = 1500; // converted blocks remembered, so what's asked for again comes out the same
var FAST = 2.5; // times playback it has to manage

var free = []; // converters not in use
function converter() {
  if (free.length) return Promise.resolve(free.pop());
  return require('./dtsconv.js')();
}

// --- MKV numbers
function idAt(b, i) { var f = b[i], n = f >= 128 ? 1 : f >= 64 ? 2 : f >= 32 ? 3 : f >= 16 ? 4 : 0, v = 0; if (!n || i + n > b.length) return null; for (var k = 0; k < n; k++) v = v * 256 + b[i + k]; return { v: v, n: n }; }
function sizeAt(b, i) {
  var f = b[i], n = 1;
  if (!f || i >= b.length) return null;
  while (!(f & (256 >> n))) n++;
  if (i + n > b.length) return null;
  var top = (256 >> n) - 1, v = f & top, all = v === top;
  for (var k = 1; k < n; k++) { v = v * 256 + b[i + k]; if (b[i + k] !== 255) all = false; }
  return { v: all ? -1 : v, n: n };
}
function putSize(b, i, n, v) { for (var k = n - 1; k >= 0; k--) { b[i + k] = v % 256; v = Math.floor(v / 256); } b[i] |= 256 >> n; }
function uint(b, at, n) { var v = 0; for (var k = 0; k < n; k++) v = v * 256 + b[at + k]; return v; }
function inside(b, i, end) {
  var list = [];
  while (i < end) {
    var id = idAt(b, i), s = id && sizeAt(b, i + id.n);
    if (!s) break;
    var at = i + id.n + s.n, size = s.v < 0 ? end - at : s.v;
    list.push({ id: id.v, start: i, at: at, size: size, end: at + size, unknown: s.v < 0 });
    i = at + size;
  }
  return list;
}
function one(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
// Marks n bytes from i as empty (n is never 1).
function empty(b, i, n) {
  if (!n) return;
  var k = 1;
  while (n - 1 - k > Math.pow(2, 7 * k) - 2) k++;
  b[i] = 0xEC;
  b.fill(0, i + 1, i + n);
  putSize(b, i + 1, k, n - 1 - k);
}

// The file's start and index. read(from, to) → Promise<Buffer>.
// → { track, strip, scale, patches: [{ at, bytes }], first (cluster), clusters: [where], after (what follows them, or its size) }
function open(read, size, index) {
  return read(0, Math.min(size, 1 << 20)).then(function (b) {
    var top = inside(b, 0, b.length), seg = one(top, 0x18538067);
    if (!seg) throw new Error('not an MKV');
    var parts = inside(b, seg.at, b.length), where = {}, first = 0;
    parts.some(function (p) {
      if (p.id === 0x1F43B675) { first = p.start; return true; }
      if (p.id === 0x114D9B74) inside(b, p.at, p.end).forEach(function (s) {
        var l = inside(b, s.at, s.end), i = one(l, 0x53AB), w = one(l, 0x53AC);
        if (i && w) where[uint(b, i.at, i.size)] = seg.at + uint(b, w.at, w.size);
      });
      return false;
    });
    var tracks = one(parts, 0x1654AE6B), info = one(parts, 0x1549A966), cues = one(parts, 0x1C53BB6B);
    if (!first || !tracks || tracks.end > first) throw new Error('an MKV laid out another way');
    var o = { patches: [], first: first, clusters: [first], after: size, strip: Buffer.alloc(0), scale: 1000000, index: index };
    if (info) { var ts = one(inside(b, info.at, info.end), 0x2AD7B1); if (ts) o.scale = uint(b, ts.at, ts.size); }
    var list = inside(b, tracks.at, tracks.end), crc = one(list, 0xBF), entry = list.filter(function (t) { return t.id === 0xAE; })[index];
    if (crc) o.patches.push({ at: crc.start, bytes: Buffer.from([0xEC]) });
    if (!entry) throw new Error('no such track');
    var kids = inside(b, entry.at, entry.end), codec = one(kids, 0x86), n = one(kids, 0xD7);
    if (!codec || !/^A_DTS/.test(b.toString('latin1', codec.at, codec.end))) throw new Error('not DTS');
    o.track = uint(b, n.at, n.size);
    var enc = one(kids, 0x6D80);
    if (enc) {
      var encs = inside(b, enc.at, enc.end), c = encs.length === 1 && one(inside(b, encs[0].at, encs[0].end), 0x5034), l = c ? inside(b, c.at, c.end) : [];
      var algo = one(l, 0x4254), set = one(l, 0x4255);
      if (!algo || uint(b, algo.at, algo.size) !== STRIP) throw new Error('packed another way');
      if (set) o.strip = Buffer.from(b.slice(set.at, set.end));
    }
    // The track's entry, told as AC-3. Left out: how it was packed, DTS's own
    // setup, and what only says the usual.
    var drop = { 0x6D80: 1, 0x63A2: 1, 0x23E383: 1, 0x258688: 1, 0xEC: 1, 0xBF: 1, 0x9C: 1, 0x6DE7: 1, 0x6DF8: 1, 0x23314F: 1, 0x55EE: 1, 0xAA: 1 };
    var out = [];
    kids.forEach(function (k) {
      if (drop[k.id]) return;
      if (k.id === 0x86) { out.push(Buffer.from([0x86, 0x85]), Buffer.from('A_AC3')); return; }
      var x = Buffer.from(b.slice(k.start, k.end));
      if (k.id === 0xE1) inside(x, k.at - k.start, x.length).forEach(function (a) {
        if (a.id === 0x9F && a.size === 1 && x[a.at] > 6) x[a.at] = 6;
        if (a.id === 0x6264 && a.size > 0) empty(x, a.start, a.end - a.start);
      });
      out.push(x);
    });
    var room = entry.end - entry.at, made = Buffer.concat(out), lasts = Buffer.from([0x23, 0xE3, 0x83, 0x84, 0x01, 0xE8, 0x48, 0x00]); // 32 ms a frame
    if (made.length + 8 === room || made.length + 10 <= room) made = Buffer.concat([made, lasts]);
    if (made.length > room || room - made.length === 1) throw new Error('no room to say it is AC-3');
    var bytes = Buffer.alloc(room);
    made.copy(bytes);
    empty(bytes, made.length, room - made.length);
    o.patches.push({ at: entry.at, bytes: bytes });

    var at = cues ? cues.start : where[0x1C53BB6B];
    if (at == null) throw new Error('no index');
    if (at > first) o.after = at;
    return read(at, Math.min(size, at + 12)).then(function (h) {
      var id = idAt(h, 0), s = id && sizeAt(h, id.n);
      if (!s || id.v !== 0x1C53BB6B || s.v < 0 || s.v > 1 << 25) throw new Error('no index');
      return read(at + id.n + s.n, Math.min(size, at + id.n + s.n + s.v));
    }).then(function (c) {
      var seen = {};
      seen[first] = 1;
      inside(c, 0, c.length).forEach(function (p) {
        if (p.id !== 0xBB) return;
        inside(c, p.at, p.end).forEach(function (t) {
          var w = t.id === 0xB7 && one(inside(c, t.at, t.end), 0xF1);
          if (!w) return;
          var v = seg.at + uint(c, w.at, w.size);
          if (!seen[v] && v < o.after) { seen[v] = 1; o.clusters.push(v); }
        });
      });
      o.clusters.sort(function (x, y) { return x - y; });
      o.done = {}; // where a block is → { bytes, left, last }
      o.order = [];
      return o;
    });
  });
}

// A block's frames: { time (signed, after the cluster's), at (of the frames), frames: [[from, to]] }, or null when it's another track's.
function block(b, at, end, track) {
  var t = sizeAt(b, at);
  if (!t || t.v !== track) return null;
  var i = at + t.n, time = b.readInt16BE(i), flags = b[i + 2], lace = (flags >> 1) & 3, frames = [];
  i += 3;
  if (!lace) frames.push([i, end]);
  else {
    var n = b[i++] + 1, sizes = [], sum = 0, k;
    if (lace === 1) for (k = 0; k < n - 1; k++) { var x = 0, y; do { y = b[i++]; x += y; } while (y === 255); sizes.push(x); }
    else if (lace === 3) for (k = 0; k < n - 1; k++) {
      var s = sizeAt(b, i), v = s.v < 0 ? Math.pow(2, 7 * s.n) - 1 : s.v;
      sizes.push(k ? sizes[k - 1] + v - (Math.pow(2, 7 * s.n - 1) - 1) : v);
      i += s.n;
    } else for (k = 0; k < n - 1; k++) sizes.push((end - i) / n);
    sizes.forEach(function (z) { sum += z; });
    sizes.push(end - i - sum);
    sizes.forEach(function (z) { frames.push([i, i + z]); i += z; });
  }
  return { time: time, head: t.n, flags: flags, frames: frames };
}

// The best AC-3 that has room in blocks like these: kbps, or 0.
function rateFor(blocks, channels) {
  var most = 0, small = Infinity;
  blocks.forEach(function (x) { most = Math.max(most, x.n); });
  blocks.forEach(function (x) { if (x.n === most) small = Math.min(small, x.size); });
  return [640, 448, 384, 320, 256, 224, 192].filter(function (r) {
    var fit = Math.floor((small - 6) / (r * 4));
    return (channels > 2 || r <= 256) && fit >= 1 && fit * 3 >= most;
  })[0] || 0;
}

function decodeInto(m, file, b, slot) {
  var p = m._room(file.strip.length + b.length);
  m.HEAPU8.set(file.strip, p);
  m.HEAPU8.set(b, p + file.strip.length);
  return m._put(file.strip.length + b.length, slot);
}

// Looks at the first sound and times itself on it: sets file.kbps, file.channels,
// file.speed (times playback) and file.zero (the first frame's time), or throws.
function tryOut(file, read, size) {
  var blocks = [], frames = [], from = file.first;
  // Enough of the file for about two seconds of sound.
  var more = function (n) {
    return read(from, Math.min(size, from + n)).then(function (b) {
      blocks = []; frames = [];
      walk(b, 0, function (e, time) {
        var x = blockOf(b, e, file.track);
        if (!x) return;
        if (file.zero == null) file.zero = time + x.k.time;
        blocks.push({ n: x.k.frames.length, size: x.end - x.at });
        x.k.frames.forEach(function (f) { frames.push(b.slice(f[0], f[1])); });
      });
      if (frames.length < 125 && n < 24 << 20 && from + n < size) return more(n * 3);
    });
  };
  return more(3 << 20).then(function () { return timed(file, frames, function (channels) { return rateFor(blocks, channels); }); });
}
// rate(channels) → the AC-3's kbps, or 0 when there's no room.
function timed(file, frames, rate) {
  return converter().then(function (m) {
    if (frames.length < 12) throw new Error('no sound found');
    m._start(192);
    if (decodeInto(m, file, frames[0], 0) < 0 && decodeInto(m, file, frames[1], 0) < 0) throw new Error('a kind of DTS it does not know');
    file.channels = m._channels();
    file.kbps = rate(file.channels);
    if (!file.kbps) throw new Error('no room for AC-3');
    m._start(file.kbps);
    var t = 0, n = 0;
    frames.slice(0, 240).forEach(function (f, i) {
      if (i === 60) t = Date.now(); // by then the engine has warmed up
      decodeInto(m, file, f, i % 3);
      if (i % 3 === 2) m._take();
      if (i >= 60) n++;
    });
    file.speed = n > 60 ? n * 512 / 48 / Math.max(1, Date.now() - t) : 0;
    free.push(m);
    if (file.speed < FAST) throw new Error('too slow here (' + file.speed.toFixed(1) + ' times playback)');
    return file;
  });
}

// The elements of a piece that starts on one, into clusters: each(element, cluster's time).
function walk(b, i, each) {
  var time = 0;
  while (i < b.length) {
    var id = idAt(b, i), s = id && sizeAt(b, i + id.n);
    if (!s) return;
    var at = i + id.n + s.n;
    if (id.v === 0x1F43B675) { i = at; continue; }
    if (s.v < 0 || at + s.v > b.length) return;
    if (id.v === 0xE7) time = uint(b, at, s.v);
    each({ id: id.v, start: i, at: at, end: at + s.v }, time);
    i = at + s.v;
  }
}
// The block of a SimpleBlock or BlockGroup when it's of that track: { start, at, end, k } or null.
function blockOf(b, e, track) {
  var x = e;
  if (e.id === 0xA0) { x = one(inside(b, e.at, e.end), 0xA1); if (!x) return null; } else if (e.id !== 0xA3) return null;
  var k = block(b, x.at, x.end, track);
  return k && { start: x.start, at: x.at, end: x.end, k: k };
}

// Streams from..to of the file with its sound as AC-3.
// pull(from, to, sink, stopped) → Promise: reads the file itself, in order.
function stream(file, pull, size, from, to, sink, stopped) {
  if (from >= file.after) return pull(from, to, sink, stopped); // the index and what follows
  var at = from; // where the reading starts: a cluster, when it's among them
  if (from > file.first) {
    var lo = 0, hi = file.clusters.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (file.clusters[mid] <= from) lo = mid; else hi = mid - 1; }
    at = file.clusters[lo];
  }
  return converter().then(function (m) {
    var buf = Buffer.alloc(0), pos = at; // buf[0]'s place in the file
    var next = Math.max(at, file.first) - at; // the next element, from buf[0]
    var clock = 0;       // the cluster's time
    var recent = [];     // the last raw frames: [number, bytes]
    var expect = null;   // the number the next frame should have
    var running = false; // whether the converter is up to date with recent
    var left = [];       // AC-3 frames that had no room yet: [number of its first DTS frame, bytes]
    var last = -1;       // the last AC-3 frame made (its number)

    // Raw frames into the converter; keeps the AC-3 frames after `last`.
    function feed(n, bytes) {
      decodeInto(m, file, bytes, n % 3);
      if (n % 3 !== 2) return;
      var size = m._take(), k = (n - 2) / 3;
      if (size > 0 && k > last) { left.push([n - 2, Buffer.from(m.HEAPU8.slice(m._data(), m._data() + size))]); last = k; }
    }

    function sound(e, x) {
      var place = pos + e.start, t = clock + x.k.time, ms = file.scale / 1e6;
      var number = Math.max(0, Math.round((t - file.zero) * ms * 48 / 512));
      if (expect != null && Math.abs(number - expect) <= 1) number = expect;
      var raw = x.k.frames.map(function (f, i) { return [number + i, Buffer.from(buf.slice(f[0], f[1]))]; });
      expect = number + raw.length;
      var known = file.done[place];
      var before = pos + e.end <= from; // only passed on the way
      if (known || before) {
        if (known) { known.bytes.copy(buf, e.start); left = known.left; last = known.last; } else { left = []; last = Math.floor(expect / 3) - 1; }
        running = false;
        recent = recent.concat(raw).slice(-9);
        return;
      }
      left = left.slice();
      if (!running) {
        m._start(file.kbps);
        recent.forEach(function (r) { feed(r[0], r[1]); });
        running = true;
      }
      raw.forEach(function (r) { feed(r[0], r[1]); });
      recent = recent.concat(raw).slice(-9);

      // As many as there's room for, one after the other in time.
      var room = x.end - x.at - x.k.head - 3, count = 0, used = 0;
      while (count < left.length && count < 200) {
        if (count && left[count][0] !== left[count - 1][0] + 3) break;
        var z = (count + 1) * left[0][1].length + (count ? 1 : 0);
        if (z > room || (z === room - 1 && count)) break;
        count++;
        used = z;
      }
      if (!count) buf[e.start] = 0xEC; // nothing here: all of it empty (A3 and A0 are as long)
      else {
        var i = x.at + x.k.head, when = Math.round(file.zero + left[0][0] * 512 / 48 / ms) - clock;
        if (room - used === 1) used++; // can't be marked: a zero after the frame
        buf.writeInt16BE(Math.max(-32768, Math.min(32767, when)), i);
        buf[i + 2] = (x.k.flags & 0xF9) | (count > 1 ? 4 : 0);
        i += 3;
        if (count > 1) buf[i++] = count - 1;
        for (var c = 0; c < count; c++) { left[c][1].copy(buf, i); i += left[c][1].length; }
        if (room - used === 0 && i < x.end) buf[i++] = 0;
        empty(buf, i, x.end - i);
        var id = idAt(buf, x.start);
        putSize(buf, x.start + id.n, x.at - x.start - id.n, i - x.at);
        if (e.id === 0xA0) { var d = one(inside(buf, x.end, e.end), 0x9B); if (d) buf[d.start] = 0xEC; } // how long it lasted
        left = left.slice(count);
      }
      file.done[place] = { bytes: Buffer.from(buf.slice(e.start, e.end)), left: left, last: last };
      file.order.push(place);
      if (file.order.length > KEEP) delete file.done[file.order.shift()];
    }

    // Goes through what there is; → how much of buf is ready.
    function through() {
      while (next < buf.length) {
        var id = idAt(buf, next), s = id && sizeAt(buf, next + id.n);
        if (!s) { if (buf.length - next >= 12) throw new Error('lost in the MKV at ' + (pos + next)); break; }
        var start = next, at = start + id.n + s.n;
        if (id.v === 0x1F43B675) {
          var w = pos + start;
          if (w > file.clusters[file.clusters.length - 1]) file.clusters.push(w);
          next = at;
          continue;
        }
        if (s.v < 0) throw new Error('an MKV of unknown length');
        var end = at + s.v;
        if (id.v === 0xBF) buf[start] = 0xEC; // a checksum, which no longer holds
        else if (id.v === 0xE7) { if (end > buf.length) break; clock = uint(buf, at, s.v); }
        else if (id.v === 0xA3 || id.v === 0xA0) {
          // Whose it is shows at once; ours is waited for.
          var in1 = at;
          if (id.v === 0xA0) {
            if (at + 12 > buf.length && end > buf.length) break;
            in1 = buf[at] === 0xA1 ? at + 1 + sizeAt(buf, at + 1).n : 0;
          } else if (at + 8 > buf.length && end > buf.length) break;
          var whose = in1 ? sizeAt(buf, in1) : null;
          if (!whose || whose.v === file.track) {
            if (end > buf.length) break;
            var e = { id: id.v, start: start, at: at, end: end }, x = blockOf(buf, e, file.track);
            if (x) sound(e, x);
          }
        }
        next = end;
      }
      return Math.min(next, buf.length);
    }

    function give(n) {
      var piece = buf.slice(0, n), start = pos;
      buf = buf.slice(n);
      pos += n;
      next -= n;
      file.patches.forEach(function (p) {
        var a = Math.max(p.at, start), z = Math.min(p.at + p.bytes.length, start + n);
        if (a < z) p.bytes.copy(piece, a - start, a - p.at, z - p.at);
      });
      var x = Math.max(0, from - start), y = Math.min(n, to - start);
      return x < y ? sink(piece.slice(x, y)) : null;
    }

    var over = function () { return stopped() || pos >= to; };
    // A little further than asked, for a block that's cut in two there.
    return pull(at, size, function (b) {
      if (over()) return null;
      buf = Buffer.concat([buf, b]);
      return give(through());
    }, over).then(function () {
      free.push(m);
      return over() ? null : give(buf.length);
    }, function (e) { free.push(m); throw e; });
  });
}

// --- M2TS and TS: everything is in packets of 188 bytes, each with whose it is
// (PID) and a count. The DTS's packets are used again for the AC-3, and those
// left over become empty ones.

var LEAD = 700000; // read before what was asked for, to have the sound under way by then
var WRAP = 8589934592; // the clock's 33 bits

function pidOf(b, i) { return (b[i + 1] & 31) << 8 | b[i + 2]; }
// Where a packet's contents start.
function insideOf(b, i) { var f = b[i + 3] >> 4 & 3; return !(f & 1) ? i + 188 : f & 2 ? Math.min(i + 188, i + 5 + b[i + 4]) : i + 4; }
function crc32(b, i, end) {
  var c = 0xFFFFFFFF;
  for (; i < end; i++) { c ^= b[i] << 24; for (var k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04C11DB7 : c << 1; }
  return c >>> 0;
}
function gridOf(b) {
  for (var n = 0; n < 2; n++) {
    var step = n ? 188 : 192, at = n ? 0 : 4, ok = b.length > step * 10;
    for (var k = 0; ok && k < 10; k++) ok = b[at + k * step] === 0x47;
    if (ok) return { step: step, at: at };
  }
  return null;
}
// What a program's table (at i, in one packet) lists: { end, clock, list: [{ at, pid, kind, info: [from, to] }] } or null.
function table(b, i, packetEnd) {
  var end = i + 3 + ((b[i + 1] & 15) << 8 | b[i + 2]);
  if (b[i] !== 2 || end > packetEnd) return null;
  var q = i + 12 + ((b[i + 10] & 15) << 8 | b[i + 11]), list = [];
  while (q + 5 <= end - 4) { var n = (b[q + 3] & 15) << 8 | b[q + 4]; list.push({ at: q, kind: b[q], pid: (b[q + 1] & 31) << 8 | b[q + 2], info: [q + 5, q + 5 + n] }); q += 5 + n; }
  return { end: end, clock: (b[i + 8] & 31) << 8 | b[i + 9], list: list };
}
function codecIn(b, e, blu) {
  var tags = {}, named = '';
  for (var i = e.info[0]; i + 2 <= e.info[1]; i += 2 + b[i + 1]) { tags[b[i]] = 1; if (b[i] === 5) named = b.toString('latin1', i + 2, i + 6); }
  if (e.kind === 0x82 || e.kind === 0x85 || e.kind === 0x86 || e.kind === 0x8A) return 'dca';
  if (e.kind === 6) return tags[0x7B] || /^DTS/.test(named) ? 'dca' : tags[0x6A] || named === 'AC-3' ? 'ac3' : tags[0x7A] ? 'eac3' : tags[0x7C] ? 'aac' : '';
  return { 3: 'mp3', 4: 'mp3', 15: 'aac', 17: 'aac', 0x80: blu ? 'pcm' : '', 0x81: 'ac3', 0x83: 'truehd', 0x84: 'eac3', 0x87: 'eac3' }[e.kind] || '';
}
// The sound tracks: read → { grid, map (the table's PID), sounds: [{ pid, codec, lang }] }.
function tsTracks(read, size) {
  return read(0, Math.min(size, 1 << 20)).then(function (b) {
    var grid = gridOf(b), map = -1;
    if (!grid) throw new Error('not a TS');
    for (var i = grid.at; i + 188 <= b.length; i += grid.step) {
      if (!(b[i + 1] & 64)) continue;
      var pid = pidOf(b, i), q = insideOf(b, i);
      q += 1 + b[q];
      if (pid === 0 && map < 0) {
        for (var k = q + 8, end = Math.min(i + 188, q + 3 + ((b[q + 1] & 15) << 8 | b[q + 2]) - 4); k + 4 <= end; k += 4) if (b[k] << 8 | b[k + 1]) { map = (b[k + 2] & 31) << 8 | b[k + 3]; break; }
      } else if (pid === map) {
        var t = table(b, q, i + 188);
        if (!t) throw new Error('a table laid out another way');
        return { grid: grid, map: map, clock: t.clock, sounds: t.list.map(function (e) {
          var lang = '';
          for (var d = e.info[0]; d + 2 <= e.info[1]; d += 2 + b[d + 1]) if (b[d] === 10) lang = b.toString('latin1', d + 2, d + 5);
          return { pid: e.pid, codec: codecIn(b, e, grid.step === 192), lang: lang };
        }).filter(function (x) { return x.codec; }) };
      }
    }
    throw new Error('no table of what is in it');
  });
}

// Puts one track's packets together: take(b, i) → { pts, frames } when a unit is whole, else null.
function Units() {
  var parts = null, have = 0, need = 0;
  function whole() {
    var p = parts && Buffer.concat(parts);
    parts = null;
    if (!p || p.length < 14 || p[0] || p[1] || p[2] !== 1 || !(p[7] & 128)) return null;
    var pts = (p[9] >> 1 & 7) * 1073741824 + ((p[10] << 22 | p[11] >> 1 << 15 | p[12] << 7 | p[13] >> 1) >>> 0), i = 9 + p[8], starts = [];
    while (i + 10 < p.length) {
      if (p[i] === 0x7F && p[i + 1] === 0xFE && p[i + 2] === 0x80 && p[i + 3] === 1) { starts.push(i); i += Math.max(95, ((p[i + 5] & 3) << 12 | p[i + 6] << 4 | p[i + 7] >> 4) + 1); } else i++;
    }
    return { pts: pts, frames: starts.map(function (s, k) { return p.slice(s, k + 1 < starts.length ? starts[k + 1] : p.length); }) };
  }
  return function (b, i) {
    var q = insideOf(b, i), done = null;
    if (b[i + 1] & 64) {
      if (parts) done = whole(); // one that didn't say how long it was
      parts = [];
      have = 0;
      need = q + 6 <= i + 188 && (b[q + 4] << 8 | b[q + 5]) ? 6 + (b[q + 4] << 8 | b[q + 5]) : 0;
    }
    if (!parts) return done;
    parts.push(Buffer.from(b.slice(q, i + 188)));
    have += i + 188 - q;
    if (need && have >= need) { var more = whole(); if (!done) done = more; else if (more) done.frames = done.frames.concat(more.frames); }
    return done;
  };
}

function openTs(read, size, track) {
  return tsTracks(read, size).then(function (t) {
    var x = t.sounds[track];
    if (!x || x.codec !== 'dca') throw new Error('not DTS');
    if (x.pid === t.clock) throw new Error('the clock is with the sound');
    return { ts: true, grid: t.grid, map: t.map, pid: x.pid, strip: Buffer.alloc(0), done: {}, order: [], index: track };
  });
}
function tryOutTs(file, read, size) {
  var frames = [], packets = 0;
  var more = function (n) {
    return read(0, Math.min(size, n)).then(function (b) {
      var take = Units();
      frames = []; packets = 0; file.zero = null;
      for (var i = file.grid.at; i + 188 <= b.length && frames.length < 260; i += file.grid.step) {
        if (b[i] !== 0x47 || pidOf(b, i) !== file.pid) continue;
        packets++;
        var u = take(b, i);
        if (!u) continue;
        if (file.zero == null) file.zero = u.pts;
        frames = frames.concat(u.frames);
      }
      if (frames.length < 125 && n < 48 << 20 && n < size) return more(n * 3);
    });
  };
  return more(4 << 20).then(function () {
    return timed(file, frames, function (channels) {
      return [640, 448, 384, 320, 256, 224, 192].filter(function (r) { return (channels > 2 || r <= 256) && Math.ceil((r * 4 + 14) / 184) < packets / frames.length * 3; })[0] || 0;
    });
  });
}

function streamTs(file, pull, size, from, to, sink, stopped) {
  var step = file.grid.step, at = Math.max(0, Math.floor((from - LEAD) / step)) * step;
  return converter().then(function (m) {
    var buf = Buffer.alloc(0), pos = at, next = file.grid.at, take = Units();
    var expect = null, left = [], count = 0;
    var each = Math.ceil((file.kbps * 4 + 14) / 184); // packets to an AC-3 frame
    m._start(file.kbps);

    // An AC-3 frame's packets, counted by its number so that they're the same wherever the reading began.
    function packets(k, ac3) {
      var p = Buffer.alloc(14 + ac3.length), pts = (file.zero + k * 2880) % WRAP, n = ac3.length + 8;
      p[2] = 1; p[3] = 0xBD; p[4] = n >> 8; p[5] = n & 255; p[6] = 0x84; p[7] = 0x80; p[8] = 5;
      p[9] = 0x21 | Math.floor(pts / 1073741824) << 1;
      p[10] = Math.floor(pts / 4194304) & 255; p[11] = (Math.floor(pts / 32768) & 127) << 1 | 1; p[12] = Math.floor(pts / 128) & 255; p[13] = (pts % 128) << 1 | 1;
      ac3.copy(p, 14);
      for (var i = 0, c = 0; i < p.length; c++) {
        var t = Buffer.alloc(188, 0xFF), n2 = Math.min(184, p.length - i), pad = 184 - n2;
        t[0] = 0x47; t[1] = (c ? 0 : 64) | file.pid >> 8; t[2] = file.pid & 255; t[3] = (pad ? 0x30 : 0x10) | (k * each + c) % 16;
        if (pad) { t[4] = pad - 1; if (pad > 1) t[5] = 0; }
        p.copy(t, 4 + pad, i, i + n2);
        i += n2;
        left.push(t);
      }
    }
    function unit(u, place) {
      var number = Math.round(((u.pts - file.zero + WRAP) % WRAP) / 960);
      if (number > WRAP / 960 - 100000) return; // from before the first
      if (expect != null && Math.abs(number - expect) <= 1) number = expect;
      expect = number + u.frames.length;
      u.frames.forEach(function (f, i) {
        var n = number + i;
        decodeInto(m, file, f, n % 3);
        if (n % 3 !== 2) return;
        var k = (n - 2) / 3, name = place + ':' + k, z = m._take(), ac3 = file.done[name];
        if (!ac3) {
          if (z <= 0) return;
          ac3 = Buffer.from(m.HEAPU8.slice(m._data(), m._data() + z));
          if (++count > 4) { file.done[name] = ac3; file.order.push(name); if (file.order.length > KEEP * 2) delete file.done[file.order.shift()]; } // the first few still lean on what wasn't read
        }
        packets(k, ac3);
      });
    }
    function told(i) { // the table: this track is AC-3
      if (!(buf[i + 1] & 64)) return;
      var q = insideOf(buf, i);
      q += 1 + buf[q];
      var t = table(buf, q, i + 188);
      if (!t) return;
      t.list.forEach(function (e) {
        if (e.pid !== file.pid) return;
        buf[e.at] = 0x81;
        for (var d = e.info[0]; d + 2 <= e.info[1]; d += 2 + buf[d + 1]) {
          if (buf[d] === 5 && buf[d + 1] >= 4) buf.write('AC-3', d + 2, 'latin1');
          else if (buf[d] === 0x7B) buf[d] = 0x6A;
        }
      });
      buf.writeUInt32BE(crc32(buf, q, t.end - 4), t.end - 4);
    }
    function through() {
      while (next + 188 <= buf.length) {
        if (buf[next] === 0x47) {
          var pid = pidOf(buf, next);
          if (pid === file.map) told(next);
          else if (pid === file.pid) {
            var u = take(buf, next), p = left.shift();
            if (p) p.copy(buf, next);
            else { buf.fill(0xFF, next, next + 188); buf[next] = 0x47; buf[next + 1] = 0x1F; buf[next + 3] = 0x10; }
            if (u) unit(u, pos + next);
          }
        }
        next += step;
      }
      return Math.min(buf.length, next - file.grid.at);
    }
    function give(n) {
      var piece = buf.slice(0, n), start = pos;
      buf = buf.slice(n);
      pos += n;
      next -= n;
      var x = Math.max(0, from - start), y = Math.min(n, to - start);
      return x < y ? sink(piece.slice(x, y)) : null;
    }
    var over = function () { return stopped() || pos >= to; };
    return pull(at, Math.min(size, to + 400), function (b) {
      if (over()) return null;
      buf = Buffer.concat([buf, b]);
      return give(through());
    }, over).then(function () {
      free.push(m);
      return over() ? null : give(buf.length);
    }, function (e) { free.push(m); throw e; });
  });
}

module.exports = {
  open: function (read, size, track, ts) { return ts ? openTs(read, size, track) : open(read, size, track); },
  tryOut: function (file, read, size) { return file.ts ? tryOutTs(file, read, size) : tryOut(file, read, size); },
  stream: function (file, pull, size, from, to, sink, stopped) { return (file.ts ? streamTs : stream)(file, pull, size, from, to, sink, stopped); },
  tsTracks: tsTracks,
};
