// File shares (SMB) opened by the TV itself, their videos served on 127.0.0.1
// with ranges so AVPlay can play them (js/shares.js):
//   GET <address>/manifest.json   {protocol: 1, id, name, version}
//   GET <address>/browse?path=P   {items: [{type: 'folder'|'video', id, title, path | url, size, modified,
//                                  subtitles: [{url, lang, format}]}]}   (no path: the top)
//                                 may have: container, duration (ms), audio: [{lang}] in the file's order,
//                                  order (a number: their own order, not by name), disc (a folder that is one)
//   GET <url>                     the file; Range works. A url may be relative to <address>/.
// A share's AVI files with MP3 sound can be had louder: <url>&louder=N (1.5 dB each); sound?path=P says if so.
// The DTS track N (its place among an MKV's tracks, or a TS's sounds: sounds?path=P) as AC-3: <url>&dts=N; dts?path=P&track=N says if it can be.
// A DVD title's subtitles are pictures inside its video. They're picked out as the
// video goes by to the TV, and had with subs?path=P&title=N&stream=S&after=SEQ ->
//   {seq, list: [{seq, ms, spu (base64)}]}; browse says which there are (item.dvd).
// And to open one:
//   POST /connect  {host, port?, share, user, password} -> {address, dialect, signed, guest, maxRead, node}
// A Plex server's file with DTS sound, had as AC-3 the same way (js/plexsound.js):
//   POST /plex  {url, token, ts, track} -> {ok, address, kbps, channels, speed, node} or {ok: false, why}
// Each share's address holds a random key of its own, so other apps on the TV
// can't open it. The service only has the password in memory.
var PORT = 41819;
var IDLE_MS = 600000;
var SILENT_MS = 18000; // a server that owes an answer this long is gone (less than the app waits: js/shares.js ask)
var READ_AHEAD = 4; // reads on their way at once
var net, http, crypto;

// --- NTLMv2 (Node no longer always has MD4 and RC4) ---------------------------

function md4(buf) {
  var n = buf.length;
  var len = ((n + 8 >> 6) + 1) * 64;
  var b = Buffer.alloc(len);
  buf.copy(b);
  b[n] = 0x80;
  b.writeUInt32LE((n * 8) >>> 0, len - 8);
  var s = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  var rol = function (x, c) { return (x << c) | (x >>> (32 - c)); };
  var rounds = [
    { f: function (x, y, z) { return (x & y) | (~x & z); }, k: 0, o: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], r: [3, 7, 11, 19] },
    { f: function (x, y, z) { return (x & y) | (x & z) | (y & z); }, k: 0x5a827999, o: [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15], r: [3, 5, 9, 13] },
    { f: function (x, y, z) { return x ^ y ^ z; }, k: 0x6ed9eba1, o: [0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15], r: [3, 9, 11, 15] },
  ];
  for (var at = 0; at < len; at += 64) {
    var v = s.slice();
    rounds.forEach(function (q) {
      for (var i = 0; i < 16; i++) {
        var t = rol((v[0] + q.f(v[1], v[2], v[3]) + b.readInt32LE(at + q.o[i] * 4) + q.k) | 0, q.r[i % 4]);
        v = [v[3], t, v[1], v[2]];
      }
    });
    for (var j = 0; j < 4; j++) s[j] = (s[j] + v[j]) | 0;
  }
  var out = Buffer.alloc(16);
  for (var w = 0; w < 4; w++) out.writeInt32LE(s[w], w * 4);
  return out;
}

function rc4(key, data) {
  var s = [], i, j = 0, t;
  for (i = 0; i < 256; i++) s[i] = i;
  for (i = 0; i < 256; i++) { j = (j + s[i] + key[i % key.length]) & 255; t = s[i]; s[i] = s[j]; s[j] = t; }
  var out = Buffer.alloc(data.length);
  var a = 0;
  j = 0;
  for (i = 0; i < data.length; i++) {
    a = (a + 1) & 255; j = (j + s[a]) & 255; t = s[a]; s[a] = s[j]; s[j] = t;
    out[i] = data[i] ^ s[(s[a] + s[j]) & 255];
  }
  return out;
}

function hmacMd5(key, data) { return crypto.createHmac('md5', key).update(data).digest(); }
function utf16(s) { return Buffer.from(s, 'utf16le'); }

var NTLM_FLAGS = 0xe0888215; // Unicode, target, sign, NTLM, always sign, session security, target info, 128, key exchange, 56

function ntlmHello() {
  var b = Buffer.alloc(32);
  b.write('NTLMSSP\0', 0, 'latin1');
  b.writeUInt32LE(1, 8);
  b.writeUInt32LE(NTLM_FLAGS, 12);
  return b;
}

// The answer to the server's challenge: { token, key } (key signs the session).
function ntlmAnswer(blob, user, password) {
  var at = blob.indexOf('NTLMSSP\0', 0, 'latin1');
  if (at < 0) throw new Error('no NTLM challenge');
  var c = blob.slice(at);
  var flags = c.readUInt32LE(20);
  var challenge = c.slice(24, 32);
  var infoLen = c.readUInt16LE(40);
  var infoAt = c.readUInt32LE(44);
  var info = c.slice(infoAt, infoAt + infoLen);
  var domain = '';
  var m = /^([^\\]+)\\(.*)$/.exec(user);
  if (m) { domain = m[1]; user = m[2]; }

  // The server's own time when it sent one (the TV's clock can be off).
  var time = null;
  for (var p = 0; p + 4 <= info.length;) {
    var id = info.readUInt16LE(p), l = info.readUInt16LE(p + 2);
    if (id === 0) break;
    if (id === 7 && l === 8) time = info.slice(p + 4, p + 12);
    p += 4 + l;
  }
  if (!time) {
    time = Buffer.alloc(8);
    var ticks = (Date.now() + 11644473600000) * 10000;
    time.writeUInt32LE(ticks % 4294967296 >>> 0, 0);
    time.writeUInt32LE(Math.floor(ticks / 4294967296), 4);
  }
  var key2 = hmacMd5(md4(utf16(password)), utf16(user.toUpperCase() + domain));
  var temp = Buffer.concat([Buffer.from([1, 1, 0, 0, 0, 0, 0, 0]), time, crypto.randomBytes(8), Buffer.alloc(4), info, Buffer.alloc(4)]);
  var proof = hmacMd5(key2, Buffer.concat([challenge, temp]));
  var key = hmacMd5(key2, proof);
  var sealed = Buffer.alloc(0);
  if (flags & 0x40000000) {
    var own = crypto.randomBytes(16);
    sealed = rc4(key, own);
    key = own;
  }
  var parts = [Buffer.alloc(24), Buffer.concat([proof, temp]), utf16(domain), utf16(user), utf16('VELOX'), sealed];
  var head = Buffer.alloc(64);
  head.write('NTLMSSP\0', 0, 'latin1');
  head.writeUInt32LE(3, 8);
  var pos = 64;
  parts.forEach(function (b, i) {
    head.writeUInt16LE(b.length, 12 + i * 8);
    head.writeUInt16LE(b.length, 14 + i * 8);
    head.writeUInt32LE(pos, 16 + i * 8);
    pos += b.length;
  });
  head.writeUInt32LE((flags & NTLM_FLAGS) >>> 0, 60);
  return { token: Buffer.concat([head].concat(parts)), key: key };
}

function der(tag, content) {
  var n = content.length;
  var len = n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
  return Buffer.concat([Buffer.from([tag].concat(len)), content]);
}
function spnegoFirst(token) {
  var ntlm = Buffer.from('060a2b06010401823702020a', 'hex');
  return der(0x60, Buffer.concat([Buffer.from('06062b0601050502', 'hex'),
    der(0xa0, der(0x30, Buffer.concat([der(0xa0, der(0x30, ntlm)), der(0xa2, der(4, token))])))]));
}
function spnegoNext(token) { return der(0xa1, der(0x30, der(0xa2, der(4, token)))); }

// --- SMB 2.0.2 / 2.1, reading only -------------------------------------------

var STATUS = {
  0xc000006d: 'wrong user name or password', 0xc000006e: 'this account may not log in', 0xc0000022: 'access denied',
  0xc000000f: 'not found', 0xc00000cc: 'no share with that name', 0xc0000034: 'not found', 0xc000003a: 'folder not found', 0xc00000bb: 'the server refuses SMB 2 (SMB 3 only?)',
  0xc0000203: 'the session ended', 0xc000035c: 'the session ended', 0xc00000c9: 'the share was closed', 0xc000000d: 'the server refused the request', 0xc0000071: 'the password has expired', 0xc0000234: 'the account is locked',
};
var MORE = 0xc0000016, PENDING = 0x103, NO_MORE_FILES = 0x80000006, EOF = 0xc0000011;

// The session or the share is gone, though the connection may live on: a new one is needed.
var LAPSED = { 0xc0000203: 1, 0xc000035c: 1, 0xc00000c9: 1 };

function smbError(what, status) {
  var e = new Error(what + ': ' + (STATUS[status] || 'error 0x' + status.toString(16)));
  e.status = status;
  return e;
}
// A NAS's or computer's own. Not every name that begins so: '#Alive (2020)', '$9.99', '.45 (2006)'.
var OWN_FOLDERS = /^(@(eaDir|tmp|Recycle|Recently-Snapshot|Transcode|sharebin|__thumb|SynoResource|SynoEAStream|appstore|database)|#(recycle|snapshot)|\$(RECYCLE\.BIN|WinREAgent|Extend)|System Volume Information|lost\+found|\.(?!\d)\S*)$/i;
function u64(b, at) { return b.readUInt32LE(at + 4) * 4294967296 + b.readUInt32LE(at); }
function putU64(b, n, at) { b.writeUInt32LE(n % 4294967296 >>> 0, at); b.writeUInt32LE(Math.floor(n / 4294967296), at + 4); }

function Smb(opts) {
  this.o = opts;
  this.messageId = 0;
  this.credits = 1;
  this.session = Buffer.alloc(8);
  this.tree = 0;
  this.key = null;   // set: requests are signed
  this.waiting = {}; // message id -> { resolve, reject }
  this.queue = [];   // for credits
  this.chunks = [];
  this.have = 0;
  this.dead = null;
}

Smb.prototype.dial = function () {
  var me = this;
  return new Promise(function (resolve, reject) {
    var s = me.socket = net.connect({ host: me.o.host, port: me.o.port || 445 });
    var timer = setTimeout(function () { me.end(new Error('no answer from ' + me.o.host)); }, 8000);
    s.setNoDelay(true);
    s.on('connect', function () { clearTimeout(timer); resolve(); });
    s.on('data', function (d) { try { me.take(d); } catch (e) { me.end(e); } });
    s.on('error', function (e) { me.end(new Error('connection: ' + (e.code || e.message))); });
    s.on('close', function () { me.end(new Error('the server closed the connection')); });
    me.failed = function (e) { clearTimeout(timer); reject(e); };
  }).then(function () { return me.negotiate(); });
};
Smb.prototype.open = function () {
  var me = this;
  return me.dial().then(function () { return me.login(); }).then(function () { return me.mount(); });
};

// Started afresh by every message, and stopped when nothing is waited for.
Smb.prototype.watch = function () {
  var me = this;
  clearTimeout(me.silent);
  if (me.dead || !Object.keys(me.waiting).length) return;
  me.silent = setTimeout(function () { me.end(new Error('no answer from ' + me.o.host)); }, SILENT_MS);
};

Smb.prototype.end = function (e) {
  if (this.dead) return;
  this.dead = e;
  clearTimeout(this.silent);
  var w = this.waiting;
  this.waiting = {};
  Object.keys(w).forEach(function (k) { w[k].reject(e); });
  this.queue.splice(0).forEach(function (q) { q.reject(e); });
  if (this.failed) this.failed(e);
  try { this.socket.destroy(); } catch (x) {}
};

// Whole messages out of the stream; joined once, when all of one is here.
Smb.prototype.take = function (d) {
  this.chunks.push(d);
  this.have += d.length;
  while (this.have >= 4) {
    if (this.chunks[0].length < 4) this.chunks = [Buffer.concat(this.chunks)];
    var need = 4 + this.chunks[0].readUIntBE(1, 3);
    if (this.have < need) return;
    var all = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    this.chunks = all.length > need ? [all.slice(need)] : [];
    this.have = all.length - need;
    this.message(all.slice(4, need));
  }
};

Smb.prototype.message = function (m) {
  if (m.length < 64 || m.readUInt32LE(0) !== 0x424d53fe) throw new Error('not an SMB 2 answer');
  var status = m.readUInt32LE(8);
  this.credits += m.readUInt16LE(14);
  var id = u64(m, 24);
  var w = this.waiting[id];
  if (w && status !== PENDING) {
    delete this.waiting[id];
    w.resolve({ status: status, head: m, body: m.slice(64) });
  }
  if (LAPSED[status]) {
    this.lapsed = true;
    this.end(smbError('reading', status));
    return;
  }
  this.watch();
  this.pump();
};

Smb.prototype.send = function (command, body, size) {
  var me = this;
  if (me.dead) return Promise.reject(me.dead);
  return new Promise(function (resolve, reject) {
    me.queue.push({ command: command, body: body, charge: Math.max(1, Math.ceil((size || 0) / 65536)), resolve: resolve, reject: reject });
    me.pump();
  });
};

Smb.prototype.pump = function () {
  // More than the server lets us ask for, and nothing on its way that would raise that.
  if (this.queue.length && this.queue[0].charge > this.credits && !Object.keys(this.waiting).length) {
    this.queue.shift().reject(new Error('the server allows no reads this large'));
  }
  while (this.queue.length && !this.dead && this.queue[0].charge <= this.credits) {
    var q = this.queue.shift();
    var h = Buffer.alloc(68);
    h.writeUInt32LE(0x424d53fe, 4);
    h.writeUInt16LE(64, 8);
    h.writeUInt16LE(this.dialect === 0x210 ? q.charge : 0, 10);
    h.writeUInt16LE(q.command, 16);
    h.writeUInt16LE(128, 18); // credits asked for
    putU64(h, this.messageId, 28);
    h.writeUInt32LE(this.tree, 40);
    this.session.copy(h, 44);
    this.waiting[this.messageId] = q;
    this.messageId += q.charge;
    this.credits -= q.charge;
    var msg = Buffer.concat([h, q.body]);
    msg.writeUIntBE(msg.length - 4, 1, 3);
    if (this.key) {
      msg.writeUInt32LE(8, 20); // signed
      crypto.createHmac('sha256', this.key).update(msg.slice(4)).digest().copy(msg, 52, 0, 16);
    }
    this.socket.write(msg);
    if (Object.keys(this.waiting).length === 1) this.watch();
  }
};

Smb.prototype.negotiate = function () {
  var me = this;
  var b = Buffer.alloc(40);
  b.writeUInt16LE(36, 0);
  b.writeUInt16LE(2, 2);
  b.writeUInt16LE(1, 4);
  crypto.randomBytes(16).copy(b, 12);
  b.writeUInt16LE(0x202, 36);
  b.writeUInt16LE(0x210, 38);
  return me.send(0, b).then(function (r) {
    if (r.status) throw smbError('connecting', r.status);
    me.mustSign = !!(r.body.readUInt16LE(2) & 2);
    me.dialect = r.body.readUInt16LE(4);
    me.maxRead = r.body.readUInt32LE(32);
    // Reads over 64 KB need SMB 2.1 with large transfers.
    if (me.dialect !== 0x210 || !(r.body.readUInt32LE(24) & 4)) me.maxRead = Math.min(me.maxRead, 65536);
    me.readSize = Math.min(me.maxRead, 1048576);
  });
};

Smb.prototype.setup = function (blob) {
  var b = Buffer.alloc(24);
  b.writeUInt16LE(25, 0);
  b[3] = 1;
  b.writeUInt16LE(88, 12);
  b.writeUInt16LE(blob.length, 14);
  return this.send(1, Buffer.concat([b, blob]));
};
// Asks to log in: what the server answers first, before it knows who.
Smb.prototype.greet = function () {
  var me = this;
  return me.setup(spnegoFirst(ntlmHello())).then(function (r) {
    if (r.status !== MORE) throw smbError('logging in', r.status);
    r.head.copy(me.session, 0, 40, 48);
    var at = r.body.readUInt16LE(4) - 64;
    return r.body.slice(at, at + r.body.readUInt16LE(6));
  });
};

Smb.prototype.login = function () {
  var me = this;
  return me.greet().then(function (blob) {
    var answer = ntlmAnswer(blob, me.o.user || 'guest', me.o.password || '');
    return me.setup(spnegoNext(answer.token)).then(function (r2) {
      if (r2.status) throw smbError('logging in', r2.status);
      var flags = r2.body.readUInt16LE(2);
      me.guest = !!(flags & 3);
      if (flags & 4) throw new Error('the server wants encryption (SMB 3), not in this test');
      if (me.mustSign && !me.guest) me.key = answer.key;
    });
  });
};

Smb.prototype.mount = function () {
  var me = this;
  var path = utf16('\\\\' + me.o.host + '\\' + me.o.share);
  var b = Buffer.alloc(8);
  b.writeUInt16LE(9, 0);
  b.writeUInt16LE(72, 4);
  b.writeUInt16LE(path.length, 6);
  return me.send(3, Buffer.concat([b, path])).then(function (r) {
    if (r.status) throw smbError('opening the share', r.status);
    me.tree = r.head.readUInt32LE(36);
    if (r.body.readUInt32LE(4) & 0x8000) throw new Error('the share wants encryption (SMB 3), not in this test');
  });
};

// path: with "/", no slash first. Resolves to { id, size }.
Smb.prototype.create = function (path, folder, pipe) {
  var name = utf16(path.replace(/\//g, '\\'));
  var b = Buffer.alloc(56);
  b.writeUInt16LE(57, 0);
  b.writeUInt32LE(2, 4);
  b.writeUInt32LE(pipe ? 0x12019f : 0x120089, 24); // read (a pipe is asked by writing to it)
  b.writeUInt32LE(7, 32);        // others may do anything meanwhile
  b.writeUInt32LE(1, 36);        // only what's there already
  b.writeUInt32LE(folder ? 1 : 0x40, 40);
  b.writeUInt16LE(120, 44);
  b.writeUInt16LE(name.length, 46);
  return this.send(5, Buffer.concat([b, name.length ? name : Buffer.alloc(1)])).then(function (r) {
    if (r.status) throw smbError('opening', r.status);
    return { id: Buffer.from(r.body.slice(64, 80)), size: u64(r.body, 48) };
  });
};

Smb.prototype.close = function (file) {
  var b = Buffer.alloc(24);
  b.writeUInt16LE(24, 0);
  file.id.copy(b, 8);
  return this.send(6, b).catch(function () {});
};

// alright: a status that isn't a fault here (a pipe with more to come).
Smb.prototype.read = function (file, at, length, alright) {
  var b = Buffer.alloc(49);
  b.writeUInt16LE(49, 0);
  b[2] = 0x50;
  b.writeUInt32LE(length, 4);
  putU64(b, at, 8);
  file.id.copy(b, 16);
  return this.send(8, b, length).then(function (r) {
    if (r.status === EOF) return Buffer.alloc(0);
    if (r.status && r.status !== alright) throw smbError('reading', r.status);
    var from = r.body[2] - 64;
    return r.body.slice(from, from + r.body.readUInt32LE(4));
  });
};

Smb.prototype.list = function (path) {
  var me = this;
  return me.create(path, true).then(function (dir) {
    var out = [];
    var skipped = out.skipped = []; // for the test's log
    var star = utf16('*');
    var more = function () {
      var b = Buffer.alloc(32);
      b.writeUInt16LE(33, 0);
      b[2] = 1;
      dir.id.copy(b, 8);
      b.writeUInt16LE(96, 24);
      b.writeUInt16LE(star.length, 26);
      b.writeUInt32LE(65536, 28);
      return me.send(14, Buffer.concat([b, star]), 65536).then(function (r) {
        if (r.status === NO_MORE_FILES) return out;
        if (r.status) throw smbError('listing', r.status);
        var at = r.body.readUInt16LE(2) - 64;
        for (;;) {
          var attr = r.body.readUInt32LE(at + 56);
          var name = r.body.toString('utf16le', at + 64, at + 64 + r.body.readUInt32LE(at + 60));
          // Not a NAS's own folders (@eaDir, #recycle), nor hidden files; a folder marked
          // hidden or system is still shown. 0x400: a link, taken for a folder unless it's a video.
          var folder = !!(attr & 16) || (!!(attr & 0x400) && !VIDEO[ext(name)] && !SUBS[ext(name)]);
          if (name === '.' || name === '..') { /* itself and the one above */ } else if ((folder ? OWN_FOLDERS : /^\./).test(name) || (!folder && attr & 6)) {
            skipped.push(name + ' 0x' + attr.toString(16));
          } else {
            out.push({ name: name, folder: folder, size: u64(r.body, at + 40), modified: Math.round(u64(r.body, at + 24) / 10000 - 11644473600000) });
          }
          var next = r.body.readUInt32LE(at);
          if (!next) break;
          at += next;
        }
        return more();
      });
    };
    return more().then(function (v) { me.close(dir); return v; }, function (e) { me.close(dir); throw e; });
  });
};

// Hands from..to (to not included) to sink in order, READ_AHEAD reads under way.
// sink returns a promise when it wants to wait; stopped() ends it early.
Smb.prototype.stream = function (file, from, to, sink, stopped) {
  var me = this;
  var ahead = [];
  var next = from;
  // Little at first, more as it goes on: a player that jumps about breaks off
  // most of its reads, and what's on its way then holds up the next one.
  var size = 65536, most = 2;
  var fill = function () {
    while (ahead.length < most && next < to) {
      var n = Math.min(size, to - next);
      size = Math.min(me.readSize, size * 2);
      var p = me.read(file, next, n);
      p.catch(function () {}); // seen when its turn comes
      ahead.push({ p: p, at: next, n: n });
      next += n;
    }
  };
  var step = function () {
    if (stopped()) return Promise.resolve();
    fill();
    var a = ahead.shift();
    if (!a) return Promise.resolve();
    most = Math.min(READ_AHEAD, most + 1);
    var whole = function (buf, at, n) { // a server may give less than asked for
      if (!buf.length) throw new Error('the file ended early');
      return Promise.resolve(stopped() ? null : sink(buf)).then(function () {
        if (buf.length < n && !stopped()) return me.read(file, at + buf.length, n - buf.length).then(function (b) { return whole(b, at + buf.length, n - buf.length); });
      });
    };
    return a.p.then(function (buf) { return whole(buf, a.at, a.n); }).then(step);
  };
  return step();
};

// --- What Velox asks ------------------------------------------------------------------

var shares = {}; // key -> Smb
var streams = 0;

var VIDEO = { mkv: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', avi: 'video/x-msvideo',
  ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', vob: 'video/mpeg', wmv: 'video/x-ms-wmv', flv: 'video/x-flv' };
var SUBS = { srt: 1, vtt: 1, ass: 1, ssa: 1 };
function ext(name) { var m = /\.([^.]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; }
function stem(name) { return name.replace(/\.[^.]+$/, ''); }

// The session again when the server dropped it (a NAS that slept).
function connected(key) {
  var smb = shares[key];
  if (!smb.dead) return Promise.resolve(smb);
  if (!smb.again) {
    var next = new Smb(smb.o);
    smb.again = next.open().then(function () { shares[key] = next; return next; }, function (e) { smb.again = null; next.end(e); throw e; });
  }
  return smb.again;
}

// fn(smb), once more in a new session if the server had ended the old one.
function within(key, fn) {
  return connected(key).then(function (s) {
    return Promise.resolve(fn(s)).catch(function (e) {
      if (!s.lapsed) throw e;
      return connected(key).then(fn);
    });
  });
}

// --- Finding a server, and what it shares (Settings → File shares → Add) ------------

var LOOK_MS = 900; // for a server to answer at all
var LOOK_AT_ONCE = 48;

// The addresses beside the TV's own: its home network's 254.
function neighbours() {
  var out = [], nets = require('os').networkInterfaces();
  Object.keys(nets).forEach(function (k) {
    (nets[k] || []).forEach(function (a) {
      if (a.internal || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) return;
      var net3 = a.address.replace(/\d+$/, '');
      for (var i = 1; i < 255; i++) if (net3 + i !== a.address && out.indexOf(net3 + i) < 0) out.push(net3 + i);
    });
  });
  return out.slice(0, 762);
}
function answers(host, port) {
  return new Promise(function (resolve) {
    var s = net.connect({ host: host, port: port });
    var over = function (yes) { clearTimeout(t); s.destroy(); resolve(yes); };
    var t = setTimeout(function () { over(false); }, LOOK_MS);
    s.on('connect', function () { over(true); });
    s.on('error', function () { over(false); });
  });
}
// The name a server gives itself, in its answer to somebody who wants to log in.
function nameOf(host, port) {
  var s = new Smb({ host: host, port: port });
  return s.dial().then(function () { return s.greet(); }).then(function (blob) {
    var c = blob.slice(blob.indexOf('NTLMSSP\0', 0, 'latin1')), info = c.slice(c.readUInt32LE(44), c.readUInt32LE(44) + c.readUInt16LE(40)), names = {};
    for (var p = 0; p + 4 <= info.length;) {
      var id = info.readUInt16LE(p), l = info.readUInt16LE(p + 2);
      if (!id) break;
      names[id] = info.toString('utf16le', p + 4, p + 4 + l);
      p += 4 + l;
    }
    return names[1] || names[3] || '';
  }).catch(function () { return ''; }).then(function (name) { s.end(new Error('done')); return name; });
}
// [{ host, name }] of what shares files on the network.
function find() {
  var left = neighbours(), found = [], port = 445;
  var one = function () {
    var host = left.shift();
    if (!host) return Promise.resolve();
    return answers(host, port).then(function (yes) {
      return yes ? nameOf(host, port).then(function (name) { found.push({ host: host, name: name }); }) : null;
    }).then(one);
  };
  var all = [];
  for (var i = 0; i < LOOK_AT_ONCE; i++) all.push(one());
  return Promise.all(all).then(function () {
    return { servers: found.sort(function (a, b) { return Number(a.host.split('.')[3]) - Number(b.host.split('.')[3]); }) };
  });
}

// The names of a server's shares: asked over its "srvsvc" pipe (NetrShareEnum), as Windows does.
function sharesOf(o) {
  var s = new Smb({ host: String(o.host || ''), port: Number(o.port) || 445, share: 'IPC$', user: String(o.user || ''), password: String(o.password || '') });
  var rpc = function (type, call, body) {
    var h = Buffer.alloc(16);
    h[0] = 5; h[2] = type; h[3] = 3; h[4] = 0x10;
    h.writeUInt16LE(16 + body.length, 8);
    h.writeUInt32LE(call, 12);
    return Buffer.concat([h, body]);
  };
  var bind = Buffer.concat([Buffer.from([0xb8, 0x10, 0xb8, 0x10, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]),
    Buffer.from('c84f324b7016d30112785a47bf6ee188', 'hex'), Buffer.from([3, 0, 0, 0]),
    Buffer.from('045d888aeb1cc9119fe808002b104860', 'hex'), Buffer.from([2, 0, 0, 0])]);
  var wide = utf16('\\\\' + s.o.host + '\0'), n = wide.length / 2, sizes = Buffer.alloc(16);
  sizes.writeUInt32LE(0x20000, 0);
  sizes.writeUInt32LE(n, 4);
  sizes.writeUInt32LE(n, 12);
  // Level 1 (names and kinds), an empty list to fill, as much as there is, from the start.
  var rest = Buffer.alloc(28);
  [1, 1, 0x20004, 0, 0, 0xffffffff, 0].forEach(function (v, i) { rest.writeUInt32LE(v, i * 4); });
  var want = Buffer.concat([sizes, wide, Buffer.alloc(wide.length % 4 ? 2 : 0), rest]);
  var ask = Buffer.alloc(8);
  ask.writeUInt32LE(want.length, 0);
  ask.writeUInt16LE(15, 6);
  var pipe = null;
  var write = function (data) {
    var b = Buffer.alloc(48);
    b.writeUInt16LE(49, 0);
    b.writeUInt16LE(112, 2);
    b.writeUInt32LE(data.length, 4);
    pipe.id.copy(b, 16);
    return s.send(9, Buffer.concat([b, data])).then(function (r) { if (r.status) throw smbError('listing the shares', r.status); });
  };
  // One answer: its parts, each with a head of 24 bytes, until the last.
  var answer = function () {
    var have = Buffer.alloc(0), out = [];
    var more = function () {
      while (have.length >= 16 && have.length >= have.readUInt16LE(8)) {
        var len = have.readUInt16LE(8), type = have[2], end = have[3] & 2;
        if (len < 16) throw new Error('listing the shares: a strange answer');
        if (type === 3 || type === 13) throw new Error('listing the shares: the server refused');
        out.push(have.slice(24, len));
        have = have.slice(len);
        if (end) return Buffer.concat(out);
      }
      return s.read(pipe, 0, 8192, 0x80000005).then(function (b) {
        if (!b.length) throw new Error('listing the shares: no answer');
        have = Buffer.concat([have, b]);
        return more();
      });
    };
    return more();
  };
  return s.open().then(function () { return s.create('srvsvc', false, true); }).then(function (p) {
    pipe = p;
    return write(rpc(11, 1, bind)).then(answer).then(function () { return write(rpc(0, 2, Buffer.concat([ask, want]))); }).then(answer);
  }).then(function (b) {
    var count = b.readUInt32LE(12), kinds = [], out = [], p = 24;
    if (!b.readUInt32LE(16)) return out;
    for (var i = 0; i < count; i++, p += 12) kinds.push({ name: b.readUInt32LE(p), kind: b.readUInt32LE(p + 4), note: b.readUInt32LE(p + 8) });
    var text = function () {
      var len = b.readUInt32LE(p + 8), t = b.toString('utf16le', p + 12, p + 12 + len * 2).replace(/\0.*$/, '');
      p += 12 + len * 2;
      p += p % 4 ? 4 - p % 4 : 0;
      return t;
    };
    kinds.forEach(function (k) {
      var name = k.name ? text() : '';
      if (k.note) text();
      if (name && k.kind === 0 && !/\$$/.test(name)) out.push(name); // folders, not printers nor the server's own (C$)
    });
    return out;
  }).then(function (names) { s.end(new Error('done')); return { shares: names }; }, function (e) { s.end(e); throw e; });
}

// --- DVDs: a VIDEO_TS folder, or a disc image (.iso) of one ------------------------
// The TV plays a DVD's video as it is. A title (the film, an extra) is made of
// cells, stretches of the disc's VOB files, listed in its IFO files: sent as
// one file. Each stretch may start its clock afresh, which would confuse the
// TV's seeking, so the clock is made to run on (retime).

var SECTOR = 2048;
var discs = {}; // key|path -> a promise of its titles

// Reads parts of files, { path, at, size } (a file in an image is a part of the image), opened once.
function Parts(s) {
  var open = {};
  this.file = function (path) { return open[path] || (open[path] = s.create(path)); };
  this.read = function (part, at, n) {
    n = Math.min(n, part.size - at);
    var got = [];
    var more = function (f, from, left) {
      if (left <= 0) return Buffer.concat(got);
      return s.read(f, from, Math.min(left, s.readSize)).then(function (b) {
        if (!b.length) throw new Error('the file ended early');
        got.push(b);
        return more(f, from + b.length, left - b.length);
      });
    };
    return this.file(part.path).then(function (f) { return more(f, part.at + at, n); });
  };
  this.close = function () { Object.keys(open).forEach(function (p) { open[p].then(function (f) { s.close(f); }, function () {}); }); };
}

// The files in an image's VIDEO_TS: { NAME: part }.
function imageFiles(parts, path) {
  return parts.file(path).then(function (f) {
    var whole = { path: path, at: 0, size: f.size };
    var folder = function (at, size) {
      return parts.read(whole, at * SECTOR, Math.min(size, 1 << 20)).then(function (b) {
        var out = {}, i = 0;
        while (i < b.length) {
          var n = b[i];
          if (!n) { i = (Math.floor(i / SECTOR) + 1) * SECTOR; continue; } // entries don't cross sectors
          var name = b.toString('latin1', i + 33, i + 33 + b[i + 32]).replace(/;\d+$/, '').replace(/\.$/, '').toUpperCase();
          out[name] = { path: path, at: b.readUInt32LE(i + 2) * SECTOR, size: b.readUInt32LE(i + 10), folder: !!(b[i + 25] & 2) };
          i += n;
        }
        return out;
      });
    };
    return parts.read(whole, 16 * SECTOR, SECTOR).then(function (b) {
      if (b.length < SECTOR || b.toString('latin1', 1, 6) !== 'CD001' || b[0] !== 1) throw new Error('that disc image isn\'t a DVD Velox can read');
      return folder(b.readUInt32LE(158), b.readUInt32LE(166));
    }).then(function (root) {
      if (!root.VIDEO_TS) throw new Error('there\'s no DVD video in that disc image');
      return folder(root.VIDEO_TS.at / SECTOR, root.VIDEO_TS.size);
    });
  });
}

function folderFiles(s, path) {
  return s.list(path).then(function (all) {
    var out = {};
    all.forEach(function (f) { if (!f.folder) out[f.name.toUpperCase()] = { path: path + '/' + f.name, at: 0, size: f.size }; });
    return out;
  });
}

function bcd(b) { return (b >> 4) * 10 + (b & 15); }
function lasts(b, at) { return ((bcd(b[at]) * 60 + bcd(b[at + 1])) * 60 + bcd(b[at + 2])) * 1000; }
var SOUNDS = { 0: 'ac3', 2: 'mp2', 3: 'mp2', 4: 'pcm', 6: 'dca' };
// The same to the frame: a chapter's place is the sum of many.
function lastsExactly(b, at) { return lasts(b, at) + bcd(b[at + 3] & 0x3f) * 1000 / ((b[at + 3] >> 6) === 1 ? 25 : 29.97); }
function two(n) { return (n < 10 ? '0' : '') + n; }

// A film's 16 subtitle colours (Y, Cr, Cb), as 'rrggbb'.
function colours(b, at) {
  var out = [];
  for (var i = 0; i < 16; i++) {
    var y = 1.164 * (b[at + i * 4 + 1] - 16), r = b[at + i * 4 + 2] - 128, u = b[at + i * 4 + 3] - 128;
    out.push([y + 1.596 * r, y - 0.813 * r - 0.391 * u, y + 2.018 * u].map(function (v) { return two16(Math.max(0, Math.min(255, Math.round(v)))); }).join(''));
  }
  return out;
}
function two16(n) { return (n < 16 ? '0' : '') + n.toString(16); }

// The titles of one set (VTS_nn): { ttn: { ms, cells: [{ from, to, last }], audio, chapters: [ms] } }, in the set's own sectors.
function readSet(b) {
  if (b.toString('latin1', 0, 12) !== 'DVDVIDEO-VTS') throw new Error('not an IFO');
  var chapters = b.readUInt32BE(0xC8) * SECTOR, programs = b.readUInt32BE(0xCC) * SECTOR, titles = {}, sounds = [];
  for (var a = 0; a < Math.min(8, b.readUInt16BE(0x202)); a++) {
    var at = 0x204 + a * 8;
    sounds.push({ codec: SOUNDS[b[at] >> 5] || '', lang: /^[a-z]{2}$/.test(b.toString('latin1', at + 2, at + 4)) ? b.toString('latin1', at + 2, at + 4) : '', channels: (b[at + 1] & 7) + 1 });
  }
  var wide = ((b[0x200] >> 2) & 3) === 3, words = [];
  for (var w = 0; w < Math.min(32, b.readUInt16BE(0x254)); w++) {
    var q = 0x256 + w * 6, code = b.toString('latin1', q + 2, q + 4);
    words.push({ lang: /^[a-z]{2}$/.test(code) ? code : '', kind: b[q + 5] });
  }
  var count = b.readUInt16BE(chapters), end = b.readUInt32BE(chapters + 4) + 1;
  for (var t = 0; t < count; t++) {
    var first = b.readUInt32BE(chapters + 8 + t * 4), stop = t + 1 < count ? b.readUInt32BE(chapters + 12 + t * 4) : end;
    var seen = {}, title = { ms: 0, cells: [], audio: [], chapters: [] }, run = 0, marks = [];
    // A chapter is a program (a run of cells): it starts where its first cell does.
    var mark = function (p, program) { var at = p.starts[b[p.map + program - 1] - 1]; if (program && program <= p.many && at != null) marks.push(Math.round(at)); };
    for (var c = first; c + 4 <= stop; c += 4) {
      var n = b.readUInt16BE(chapters + c);
      if (!n || n > b.readUInt16BE(programs)) continue;
      if (seen[n]) { mark(seen[n], b.readUInt16BE(chapters + c + 2)); continue; }
      var pgc = programs + b.readUInt32BE(programs + 8 + (n - 1) * 8 + 4);
      if (!title.cells.length) sounds.forEach(function (x, i) { if (b[pgc + 12 + i * 2] & 0x80) title.audio.push(x); });
      if (!title.cells.length) title.pictures = { wide: wide, height: ((b[0x200] >> 4) & 3) === 1 ? 576 : 480, palette: colours(b, pgc + 0xA4), list: words.map(function (x, i) {
        var at = pgc + 0x1C + i * 4; // which stream it is, for a wide film and for a 4:3 one
        return b[at] & 0x80 ? { stream: b[at + (wide ? 1 : 0)] & 31, lang: x.lang, kind: x.kind } : null;
      }).filter(function (x, i, all) { return x && !all.slice(0, i).some(function (y) { return y && y.stream === x.stream; }); }) };
      title.ms += lasts(b, pgc + 4);
      var list = pgc + b.readUInt16BE(pgc + 0xE8), starts = [];
      seen[n] = { map: pgc + b.readUInt16BE(pgc + 0xE6), many: b[pgc + 2], starts: starts };
      for (var i = 0; i < b[pgc + 3]; i++) {
        var e = list + i * 24, block = b[e];
        starts.push(run);
        if (((block >> 4) & 3) === 1 && (block >> 6) > 1) continue; // another camera angle of the same
        title.cells.push({ from: b.readUInt32BE(e + 8), last: b.readUInt32BE(e + 16), to: b.readUInt32BE(e + 20) + 1, ms: lasts(b, e + 4) });
        run += lastsExactly(b, e + 4);
      }
      mark(seen[n], b.readUInt16BE(chapters + c + 2));
    }
    title.chapters = marks.filter(function (x, i) { return !i || x > marks[i - 1]; });
    titles[t + 1] = title;
  }
  return titles;
}

// [{ n, ms, size, cells, vobs: [parts], audio }], in the disc's order.
function readDisc(s, path) {
  var parts = new Parts(s), files;
  var ifo = function (name) {
    var get = function (e) { var f = files[name + e]; return f ? parts.read(f, 0, 8 << 20) : Promise.reject(new Error('no ' + name + e)); };
    return get('.IFO').catch(function () { return get('.BUP'); });
  };
  var vobs = function (set) {
    var out = [];
    for (var i = 1; i < 10; i++) { var f = files['VTS_' + two(set) + '_' + i + '.VOB']; if (f) out.push(f); }
    return out;
  };
  var sectors = function (list) { return list.reduce(function (n, f) { return n + Math.floor(f.size / SECTOR); }, 0); };
  // Without IFO files that make sense: each set of VOB files whole.
  var plain = function () {
    var out = [];
    for (var set = 1; set < 100; set++) {
      var v = vobs(set);
      if (v.length) out.push({ n: out.length + 1, ms: 0, vobs: v, audio: [], cells: [{ from: 0, to: sectors(v), last: 0, ms: 0 }] });
    }
    return out;
  };
  return (/\.iso$/i.test(path) ? imageFiles(parts, path) : folderFiles(s, path)).then(function (f) {
    files = f;
    return ifo('VIDEO_TS').then(function (b) {
      if (b.toString('latin1', 0, 12) !== 'DVDVIDEO-VMG') throw new Error('not an IFO');
      var table = b.readUInt32BE(0xC4) * SECTOR, sets = {}, out = [], have = {};
      var next = function (i) {
        if (i >= b.readUInt16BE(table)) return out;
        var at = table + 8 + i * 12, set = b[at + 6], ttn = b[at + 7];
        if (!sets[set]) sets[set] = ifo('VTS_' + two(set) + '_0').then(readSet).catch(function () { return {}; });
        return sets[set].then(function (titles) {
          var t = titles[ttn], v = vobs(set), max = sectors(v);
          if (t) {
            var cells = t.cells.filter(function (c) { return c.to > c.from && c.to <= max; });
            var same = set + ':' + cells.map(function (c) { return c.from; }).join();
            if (cells.length && !have[same]) { have[same] = true; out.push({ n: i + 1, ms: t.ms, vobs: v, audio: t.audio, pictures: t.pictures, cells: cells, chapters: cells.length === t.cells.length ? t.chapters : [] }); }
          }
          return next(i + 1);
        });
      };
      return next(0);
    }).then(function (out) { return out.length ? out : plain(); }, plain);
  }).then(function (titles) {
    if (!titles.length) throw new Error('no video on that DVD');
    titles.forEach(function (t) { t.size = t.cells.reduce(function (n, c) { return n + (c.to - c.from) * SECTOR; }, 0); });
    // A copy of a protected disc still locked: the TV would show garbage.
    var main = titles.reduce(function (a, t) { return t.size > a.size ? t : a; });
    return readAt(parts, main, Math.floor(main.size / SECTOR / 2) * SECTOR, Math.min(128 * SECTOR, main.size)).then(function (b) {
      for (var i = 0; i + SECTOR <= b.length; i += SECTOR) {
        var p = i + 14 + (b[i + 13] & 7), id = b[p + 3];
        if (b.readUInt32BE(i) === 0x1BA && (id === 0xBD || (id >= 0xC0 && id < 0xF0)) && b[p + 6] & 0x30) throw new Error('that DVD is copy-protected, which Velox can\'t play');
      }
      return titles;
    });
  }).then(function (t) { parts.close(); return t; }, function (e) { parts.close(); throw e; });
}

// Where a stretch of a title is: [{ part, at, size, cell }], in order.
function stretches(title, from, to) {
  var out = [], start = 0;
  title.cells.forEach(function (c) {
    var size = (c.to - c.from) * SECTOR, a = Math.max(from, start), b = Math.min(to, start + size), base = 0;
    if (a < b) {
      var x = c.from * SECTOR + a - start, y = x + b - a; // in the set
      title.vobs.forEach(function (v) {
        var len = Math.floor(v.size / SECTOR) * SECTOR, p = Math.max(x, base), q = Math.min(y, base + len);
        if (p < q) out.push({ part: v, at: p - base, size: q - p, cell: c });
        base += len;
      });
    }
    start += size;
  });
  return out;
}
function readAt(parts, title, at, n) {
  return Promise.all(stretches(title, at, at + n).map(function (x) { return parts.read(x.part, x.at, x.size); })).then(function (l) { return Buffer.concat(l); });
}

// How much each cell's clock must be moved (cell.shift, 90 000 a second), from
// the times in the disc's own navigation packs at its start and end.
function clocks(parts, title) {
  if (title.clocked) return title.clocked;
  var pack = function (sector) {
    var c = { cells: [{ from: sector, to: sector + 1 }], vobs: title.vobs };
    return readAt(parts, c, 0, SECTOR).then(function (b) {
      return b.length === SECTOR && b.readUInt32BE(0x26) === 0x1BF && b[0x2C] === 0 ? { start: b.readUInt32BE(0x39), end: b.readUInt32BE(0x3D) } : null;
    });
  };
  title.clocked = Promise.all(title.cells.map(function (c) { return Promise.all([pack(c.from), c.last >= c.from && c.last < c.to ? pack(c.last) : null]); })).then(function (l) {
    var t = -1;
    l.forEach(function (x, i) {
      var c = title.cells[i];
      c.shift = 0;
      if (!x[0]) return;
      if (t < 0) { t = x[0].start < 900000 ? x[0].start : 45000; title.began = t; }
      c.shift = t - x[0].start;
      t += x[1] && x[1].end > x[0].start ? x[1].end - x[0].start : c.ms * 90;
    });
  });
  title.clocked.catch(function () { title.clocked = null; });
  return title.clocked;
}

function bits(v, by, mask) { return Math.floor(v / by) & mask; }
// A sector's clock (the pack's, and its video or sound's times), moved.
function retime(b, i, shift) {
  if (b.readUInt32BE(i) !== 0x1BA) return;
  var v = ((b[i + 4] >> 3) & 7) * 0x40000000 + (b[i + 4] & 3) * 0x10000000 + b[i + 5] * 0x100000 + (b[i + 6] >> 3) * 0x8000 + (b[i + 6] & 3) * 0x2000 + b[i + 7] * 32 + (b[i + 8] >> 3);
  v = Math.max(0, v + shift);
  b[i + 4] = 0x44 | bits(v, 0x40000000, 7) << 3 | bits(v, 0x10000000, 3);
  b[i + 5] = bits(v, 0x100000, 255);
  b[i + 6] = bits(v, 0x8000, 31) << 3 | 4 | bits(v, 0x2000, 3);
  b[i + 7] = bits(v, 32, 255);
  b[i + 8] = bits(v, 1, 31) << 3 | 4 | (b[i + 8] & 3);
  var time = function (p) {
    var t = Math.max(0, ((b[p] >> 1) & 7) * 0x40000000 + b[p + 1] * 0x400000 + (b[p + 2] >> 1) * 0x8000 + b[p + 3] * 128 + (b[p + 4] >> 1) + shift);
    b[p] = (b[p] & 0xF1) | bits(t, 0x40000000, 7) << 1;
    b[p + 1] = bits(t, 0x400000, 255);
    b[p + 2] = bits(t, 0x8000, 127) << 1 | 1;
    b[p + 3] = bits(t, 128, 255);
    b[p + 4] = bits(t, 1, 127) << 1 | 1;
  };
  for (var p = i + 14 + (b[i + 13] & 7), end = i + SECTOR; p + 19 <= end && b[p] === 0 && b[p + 1] === 0 && b[p + 2] === 1; p += 6 + b.readUInt16BE(p + 4)) {
    var id = b[p + 3];
    if (id !== 0xBD && !(id >= 0xC0 && id < 0xF0)) continue;
    if (b[p + 7] & 0x80) time(p + 9);
    if ((b[p + 7] & 0xC0) === 0xC0) time(p + 14);
  }
}

// Subtitles going by in a title's sectors (their clock already moved) are kept with
// it: the last KEPT bytes of them, for the page to ask for. One is often in pieces.
var KEPT = 8 << 20;
function Pictures(title) {
  var open = {}, wanted = title.pictures && title.pictures.list.length && title.began != null;
  if (wanted && !title.kept) title.kept = { seq: 0, bytes: 0, list: [], have: {} };
  var keep = function (stream, p) {
    var k = title.kept, name = stream + ':' + p.ms;
    if (k.have[name]) return;
    k.have[name] = true;
    k.list.push({ seq: ++k.seq, stream: stream, ms: p.ms, spu: Buffer.concat(p.got).slice(0, p.size) });
    k.bytes += p.size;
    while (k.bytes > KEPT) { var old = k.list.shift(); k.bytes -= old.spu.length; delete k.have[old.stream + ':' + old.ms]; }
  };
  return function (b, i) {
    if (!wanted || b.readUInt32BE(i) !== 0x1BA) return;
    for (var p = i + 14 + (b[i + 13] & 7), end = i + SECTOR; p + 9 <= end && b[p] === 0 && b[p + 1] === 0 && b[p + 2] === 1; p += 6 + b.readUInt16BE(p + 4)) {
      if (b[p + 3] !== 0xBD) continue;
      var at = p + 9 + b[p + 8], stop = Math.min(end, p + 6 + b.readUInt16BE(p + 4)), id = b[at];
      if (at >= stop || id < 0x20 || id > 0x3F) continue;
      var data = Buffer.from(b.slice(at + 1, stop)), stream = id - 0x20;
      if (b[p + 7] & 0x80 && data.length > 3) {
        var t = p + 9, pts = ((b[t] >> 1) & 7) * 0x40000000 + b[t + 1] * 0x400000 + (b[t + 2] >> 1) * 0x8000 + b[t + 3] * 128 + (b[t + 4] >> 1);
        open[stream] = { ms: Math.max(0, Math.round((pts - title.began) / 90)), size: data.readUInt16BE(0), have: 0, got: [] };
      }
      var o = open[stream];
      if (!o) continue; // the end of one whose start didn't go by
      o.got.push(data);
      o.have += data.length;
      if (o.have >= o.size) { delete open[stream]; if (o.size > 4) keep(stream, o); }
    }
  };
}
function picturesOf(key, path, n, stream, after) {
  return within(key, function (s) { return disc(key, s, path); }).then(function (titles) {
    var t = titles.filter(function (x) { return x.n === n; })[0], k = t && t.kept;
    if (!k) return { seq: 0, list: [] };
    // More than k.seq: from before the service was opened again.
    var list = k.list.filter(function (x) { return x.stream === stream && (x.seq > after || after > k.seq); }).slice(0, 200);
    return { seq: list.length === 200 ? list[199].seq : k.seq, list: list.map(function (x) { return { seq: x.seq, ms: x.ms, spu: x.spu.toString('base64') }; }) };
  });
}

function streamTitle(s, parts, title, from, to, sink, stopped) {
  var look = Pictures(title);
  var list = stretches(title, Math.floor(from / SECTOR) * SECTOR, Math.ceil(to / SECTOR) * SECTOR), at = Math.floor(from / SECTOR) * SECTOR;
  var next = function (i) {
    if (i === list.length || stopped()) return Promise.resolve();
    var x = list[i], rest = null;
    return parts.file(x.part.path).then(function (f) {
      return s.stream(f, x.part.at + x.at, x.part.at + x.at + x.size, function (b) {
        if (rest) b = Buffer.concat([rest, b]);
        var whole = b.length - b.length % SECTOR;
        rest = whole < b.length ? Buffer.from(b.slice(whole)) : null;
        for (var k = 0; k < whole; k += SECTOR) { if (x.cell.shift) retime(b, k, x.cell.shift); look(b, k); }
        var a = Math.max(0, from - at), z = Math.min(whole, to - at);
        at += whole;
        return a < z ? sink(b.slice(a, z)) : null;
      }, stopped);
    }).then(function () { return next(i + 1); });
  };
  return next(0);
}

function disc(key, s, path) {
  var k = key + '|' + path;
  if (!discs[k]) {
    if (Object.keys(discs).length > 30) discs = {};
    discs[k] = readDisc(s, path);
    discs[k].catch(function () { delete discs[k]; });
  }
  return discs[k];
}

// A disc's titles as videos: the film under the disc's name when one title is
// much the longest, else numbered (episodes).
function discItems(key, s, path, name, modified) {
  return disc(key, s, path).then(function (titles) {
    var by = function (t) { return t.ms || t.size / 600; }; // 600: about a DVD's bytes a ms
    var long = titles.filter(function (t) { return !t.ms || t.ms >= 60000; });
    var list = (long.length ? long : titles).slice(), sorted = list.slice().sort(function (a, b) { return by(b) - by(a); });
    var film = sorted.length === 1 || by(sorted[0]) > 2 * by(sorted[1]) ? sorted[0] : null;
    if (film) list = [film].concat(list.filter(function (t) { return t !== film; }));
    return list.map(function (t, i) {
      return { type: 'video', id: path + '#' + t.n, title: t === film ? name : 'Title ' + t.n, order: i, url: 'dvd?path=' + encodeURIComponent(path) + '&title=' + t.n + '&as=.vob',
        size: t.size, modified: modified, container: 'dvd', duration: t.ms || undefined, audio: t.audio, subtitles: [], dvd: t.pictures && t.pictures.list.length ? t.pictures : undefined, chapters: t.chapters && t.chapters.length > 1 ? t.chapters : undefined };
    });
  });
}

function last(path) { return path.split('/').pop(); }

function browse(key, path) {
  return within(key, function (s) {
    if (/\.iso$/i.test(path)) return discItems(key, s, path, stem(last(path))).then(function (items) { return { items: items, skipped: [] }; });
    return s.list(path).then(function (all) {
      var has = function (name, folder) { return all.filter(function (f) { return f.folder === folder && f.name.toUpperCase() === name; })[0]; };
      var inside = has('VIDEO_TS.IFO', false) || has('VTS_01_1.VOB', false), below = has('VIDEO_TS', true);
      if (!inside && !below) return listed(path, all);
      // A DVD: its titles instead of its files.
      var at = inside ? path : (path ? path + '/' : '') + below.name;
      var name = last(inside && last(path).toUpperCase() === 'VIDEO_TS' ? path.split('/').slice(0, -1).join('/') : path) || 'DVD';
      return discItems(key, s, at, name, (inside || below).modified).then(function (items) {
        var rest = all.filter(function (f) { return f.folder ? !/^(VIDEO|AUDIO)_TS$/i.test(f.name) : !(inside && /\.vob$/i.test(f.name)); });
        rest.skipped = all.skipped;
        var out = listed(path, rest);
        out.items = out.items.concat(items);
        return out;
      });
    });
  });
}

function listed(path, all) {
    var full = function (n) { return path ? path + '/' + n : n; };
    var link = function (n) { return 'file?path=' + encodeURIComponent(full(n)); };
    var subs = all.filter(function (f) { return !f.folder && SUBS[ext(f.name)]; });
    var alone = all.filter(function (f) { return !f.folder && VIDEO[ext(f.name)]; }).length === 1; // then every subtitle there is its
    var items = [];
    all.forEach(function (f) {
      if (f.folder) items.push({ type: 'folder', id: full(f.name), title: f.name, path: full(f.name), modified: f.modified });
      else if (ext(f.name) === 'iso') items.push({ type: 'folder', id: full(f.name), title: stem(f.name), path: full(f.name), modified: f.modified, disc: true });
      else if (VIDEO[ext(f.name)]) {
        var own = stem(f.name).toLowerCase();
        items.push({
          type: 'video', id: full(f.name), title: stem(f.name), path: full(f.name), url: link(f.name), size: f.size, modified: f.modified, container: ext(f.name),
          subtitles: subs.filter(function (x) { var n = stem(x.name).toLowerCase(); return alone || n === own || n.indexOf(own + '.') === 0; })
            .map(function (x) { return { url: link(x.name), lang: stem(x.name).toLowerCase().indexOf(own) === 0 ? stem(x.name).slice(own.length + 1) : stem(x.name), whole: stem(x.name).toLowerCase().indexOf(own) !== 0, format: ext(x.name) }; }),
        });
      }
    });
    items.sort(function (a, b) {
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      var x = a.title.toLowerCase(), y = b.title.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    });
    return { items: items, skipped: all.skipped };
}

// Answers with a stretch of something: open(smb) → { size, type, stream(from, to, sink, stopped), close() }.
function send(rq, rs, key, open) { serve(rq, rs, function () { return within(key, open); }); }
function serve(rq, rs, open) {
  var gone = false;
  rs.on('close', function () { gone = true; });
  streams++;
  var done = function () { streams--; quitLater(); };
  open().then(function (f) {
    var m = /^bytes=(\d*)-(\d*)$/.exec(rq.headers.range || '');
    var from = 0, to = f.size;
    if (m && (m[1] || m[2])) {
      if (m[1]) { from = Number(m[1]); if (m[2]) to = Math.min(f.size, Number(m[2]) + 1); } else from = Math.max(0, f.size - Number(m[2]));
      if (from >= to) {
        f.close();
        rs.writeHead(416, { 'Content-Range': 'bytes */' + f.size });
        rs.end();
        return;
      }
    } else m = null;
    var head = { 'Content-Type': f.type, 'Content-Length': to - from, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' };
    if (m) head['Content-Range'] = 'bytes ' + from + '-' + (to - 1) + '/' + f.size;
    rs.writeHead(m ? 206 : 200, head);
    if (rq.method === 'HEAD') { f.close(); rs.end(); return; }
    return f.stream(from, to, function (b) {
      if (rs.write(b)) return null;
      return new Promise(function (resolve) {
        var on = function () { rs.removeListener('drain', on); rs.removeListener('close', on); resolve(); };
        rs.on('drain', on);
        rs.on('close', on);
      });
    }, function () { return gone; }).then(function () { f.close(); rs.end(); }, function (e) { f.close(); throw e; });
  }).then(done, function (e) {
    done();
    if (rs.headersSent) rs.destroy ? rs.destroy() : rs.end(); else json(rs, 502, { error: e.message });
  });
}

// --- Louder MP3 sound in an AVI (old files are often quiet, and AVPlay has no
// volume of its own). Every MP3 frame says how loud it's to be played
// (global_gain, 1.5 dB a step): raised as it goes by, so nothing is converted
// and no byte moves. steps: how many.

var LEAD = 262144; // read before what was asked for, to be in step with the frames by then
var MOST = 4 << 20; // the most kept waiting

// What an AVI's first sound track is: { tag, stream } from its start, or null.
function aviSound(b) {
  if (b.length < 64 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 11) !== 'AVI') return null;
  var stream = -1;
  for (var i = 12; i + 12 < b.length;) {
    var id = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4);
    if (id === 'LIST') { if (b.toString('latin1', i + 8, i + 12) === 'movi') return null; i += 12; continue; }
    if (id === 'strh') {
      stream++;
      var next = i + 8 + size + (size & 1);
      if (b.toString('latin1', i + 8, i + 12) === 'auds' && next + 10 < b.length && b.toString('latin1', next, next + 4) === 'strf') return { tag: b.readUInt16LE(next + 8), stream: stream };
    }
    i += 8 + size + (size & 1);
  }
  return null;
}

// The TV goes by the name an AVI gives its video, and doesn't know every name for
// MPEG-4: 'DIVX' (DivX 4) is refused, 'XVID' plays. The same video, so it's given
// that name as it goes by. Not DivX 3 (DIV3, MP43): that's another kind of video.
var SAME = /^(DIVX|FMP4|MP4V|MP4S|3IV2|3IVX|RMP4|SEDG|WV1F|UMP4|BLZ0|M4S2)$/i;
// Where the names are, or [].
function aviNames(b) {
  if (b.length < 64 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 11) !== 'AVI') return [];
  for (var i = 12; i + 12 < b.length;) {
    var id = b.toString('latin1', i, i + 4), size = b.readUInt32LE(i + 4), next = i + 8 + size + (size & 1);
    if (id === 'LIST') { if (b.toString('latin1', i + 8, i + 12) === 'movi') return []; i += 12; continue; }
    if (id === 'strh' && b.toString('latin1', i + 8, i + 12) === 'vids') {
      if (next + 28 > b.length || b.toString('latin1', next, next + 4) !== 'strf' || !SAME.test(b.toString('latin1', next + 24, next + 28))) return [];
      return [i + 12, next + 24];
    }
    i = next;
  }
  return [];
}
// An open AVI's bytes, under the name the TV knows.
function aviStream(s, f, names) {
  if (!names.length) return function (from, to, sink, stopped) { return s.stream(f, from, to, sink, stopped); };
  return function (from, to, sink, stopped) {
    var at = from;
    return s.stream(f, from, to, function (b) {
      names.forEach(function (n) { for (var k = 0; k < 4; k++) if (n + k >= at && n + k < at + b.length) b[n + k - at] = 'XVID'.charCodeAt(k); });
      at += b.length;
      return sink(b);
    }, stopped);
  };
}

var RATES = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
var HERTZ = [44100, 48000, 32000];
// An MP3 frame's header: { size, crc, one (MPEG-1), mono, side } or null.
function mp3Frame(a, b, c, d) {
  if (a !== 0xFF || (b & 0xE6) !== 0xE2) return null; // layer III
  var v = (b >> 3) & 3, kbps = RATES[v === 3 ? 0 : 1][c >> 4], hz = HERTZ[(c >> 2) & 3];
  if (v === 1 || !kbps || !hz) return null;
  var one = v === 3, mono = d >> 6 === 3;
  hz = one ? hz : v === 2 ? hz / 2 : hz / 4;
  return { size: Math.floor((one ? 144000 : 72000) * kbps / hz) + ((c >> 1) & 1), crc: !(b & 1), one: one, mono: mono, side: one ? (mono ? 17 : 32) : (mono ? 9 : 17), key: (b & 0xFE) * 65536 + (c & 0x0C) };
}
// h: the frame's first bytes (header, checksum, side info), changed in place.
function louder(h, f, steps) {
  var at = (4 + (f.crc ? 2 : 0)) * 8, n = f.mono ? 1 : 2;
  var get = function (p, k) { var v = 0; while (k--) { v = v * 2 + ((h[p >> 3] >> (7 - (p & 7))) & 1); p++; } return v; };
  var put = function (p, k, v) { while (k--) { var m = 1 << (7 - (p & 7)); if ((v >> k) & 1) h[p >> 3] |= m; else h[p >> 3] &= ~m; p++; } };
  var p = at + (f.one ? 9 + (f.mono ? 5 : 3) + 4 * n : 8 + (f.mono ? 1 : 2));
  for (var g = 0; g < (f.one ? 2 : 1); g++) for (var c = 0; c < n; c++) {
    var gain = get(p + 21, 8);
    if (gain && get(p, 12)) put(p + 21, 8, Math.min(255, gain + steps)); // not where there's silence
    p += f.one ? 59 : 63;
  }
  if (!f.crc) return;
  var crc = 0xFFFF;
  for (var i = 2; i < 6 + f.side; i++) {
    if (i === 4) i = 6; // not over itself
    crc ^= h[i] << 8;
    for (var k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x8005) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  h[4] = crc >> 8;
  h[5] = crc & 255;
}

// take(buffer) → what's ready to go on, in order; end() → the rest. The AVI's
// chunks are walked to find the sound's, whose frames may run from one into the next.
function Louder(stream, steps) {
  var buf = Buffer.alloc(0);
  var at = 0;        // the next chunk's place in buf; before that all is looked through
  var found = false; // in step with the chunks
  var skip = 0;      // of the frame under way, bytes of sound still to pass
  var spots = [];    // where in buf the bytes of a frame's start are, till they're all here
  var key = 0;       // what this track's frame headers have in common, once two in a row agreed
  var like = 0;      // the last header's, till then
  var mine = two(stream) + 'wb';
  var isId = function (i) { return /^(\d\d(wb|dc|db|pc|tx)|LIST|RIFF|JUNK|idx1|ix\d\d)$/.test(buf.toString('latin1', i, i + 4)); };

  function sound(i, end) {
    while (i < end) {
      if (skip) { var n = Math.min(skip, end - i); skip -= n; i += n; continue; }
      spots.push(i++);
      if (spots.length < 4) continue;
      var f = mp3Frame(buf[spots[0]], buf[spots[1]], buf[spots[2]], buf[spots[3]]);
      if (!f || (key && f.key !== key)) { spots.shift(); like = 0; continue; } // one byte on
      if (like === f.key) key = f.key; // two alike, one right after the other
      like = f.key;
      var need = 4 + (f.crc ? 2 : 0) + f.side;
      if (spots.length < need) continue;
      if (key) {
        var h = spots.map(function (x) { return buf[x]; });
        louder(h, f, steps);
        for (var k = 0; k < need; k++) buf[spots[k]] = h[k];
      }
      skip = f.size - need;
      spots = [];
    }
  }

  return {
    take: function (b) {
      buf = buf.length ? Buffer.concat([buf, b]) : Buffer.from(b);
      while (at + 12 <= buf.length) {
        if (!isId(at)) { found = false; spots = []; skip = 0; key = 0; at++; continue; }
        var id = buf.toString('latin1', at, at + 4), size = buf.readUInt32LE(at + 4), next = at + 8 + size + (size & 1);
        if (id === 'LIST' || id === 'RIFF') { at += 12; continue; }
        if (!found) { // believed when another follows it
          if (size > MOST) { at++; continue; }
          if (next + 4 > buf.length) break;
          if (!isId(next)) { at++; continue; }
          found = true;
        }
        if (id === mine) {
          if (size > MOST) { at++; found = false; continue; }
          if (at + 8 + size > buf.length) break;
          sound(at + 8, at + 8 + size);
        } else if (next > buf.length) {
          break; // a picture not all here yet
        }
        at = next;
      }
      var ready = Math.min(at, buf.length, spots.length ? spots[0] : buf.length);
      if (buf.length > MOST * 2) { ready = buf.length; found = false; spots = []; skip = 0; key = 0; }
      var out = buf.slice(0, ready);
      buf = buf.slice(ready);
      at = Math.max(0, at - ready);
      spots = spots.map(function (x) { return x - ready; });
      return out;
    },
    end: function () { var b = buf; buf = Buffer.alloc(0); return b; },
  };
}

// What can be done for a file's sound: { louder: true } when it can be raised.
function soundOf(key, path) {
  return within(key, function (s) {
    if (ext(path) !== 'avi') return { louder: false };
    return s.create(path).then(function (f) {
      return s.read(f, 0, Math.min(65536, f.size)).then(function (b) {
        s.close(f);
        var a = aviSound(b);
        return { louder: !!a && a.tag === 0x55 };
      }, function (e) { s.close(f); throw e; });
    });
  });
}

function sendLouder(rq, rs, key, path, steps) {
  send(rq, rs, key, function (s) {
    return s.create(path).then(function (f) {
      return s.read(f, 0, Math.min(65536, f.size)).then(function (b) {
        var a = aviSound(b), plainly = !a || a.tag !== 0x55, stream = aviStream(s, f, aviNames(b));
        return { size: f.size, type: VIDEO[ext(path)] || 'text/plain', close: function () { s.close(f); },
          stream: function (from, to, sink, stopped) {
            if (plainly) return stream(from, to, sink, stopped);
            // From a little before, to a little after (a frame's start may need what follows).
            var start = Math.max(0, from - LEAD), l = Louder(a.stream, steps), at = start;
            var pass = function (b) {
              var x = Math.max(0, from - at), y = Math.min(b.length, to - at);
              at += b.length;
              return x < y ? sink(b.slice(x, y)) : null;
            };
            return stream(start, Math.min(f.size, to + LEAD), function (b) { return at >= to ? null : pass(l.take(b)); }, function () { return stopped() || at >= to; })
              .then(function () { return stopped() || at >= to ? null : pass(l.end()); });
          } };
      });
    });
  });
}

// --- DTS sound in an MKV, as AC-3 (dts.js, loaded when it's first needed)

function isTs(path) { return /^(m2ts|mts|ts)$/.test(ext(path)); }
var dtsFile = null; // the last one: { name, ready: a promise of what dts.js knows of it }
function rangeOf(s, f, from, to) {
  var got = [];
  return s.stream(f, from, to, function (b) { got.push(b); }, function () { return false; }).then(function () { return Buffer.concat(got); });
}
// f: the open file. Rejects when it can't be converted, or not fast enough here.
function dtsOf(s, f, key, path, track) {
  var name = [key, path, f.size, track].join('|');
  if (dtsFile && dtsFile.name === name) return dtsFile.ready;
  var mine = { name: name };
  dtsFile = mine;
  mine.ready = Promise.resolve().then(function () {
    if (typeof WebAssembly === 'undefined') throw new Error('no WebAssembly here');
    var dts = require('./dts.js'), read = function (a, b) { return rangeOf(s, f, a, b); };
    return dts.open(read, f.size, track, isTs(path)).then(function (o) { return dts.tryOut(o, read, f.size); });
  });
  mine.ready.catch(function () { if (dtsFile === mine) dtsFile = null; });
  return mine.ready;
}
function dtsTold(key, path, track) {
  return within(key, function (s) {
    return s.create(path).then(function (f) {
      return dtsOf(s, f, key, path, track).then(function (o) {
        s.close(f);
        return { ok: true, kbps: o.kbps, channels: o.channels, speed: Math.round(o.speed * 10) / 10 };
      }, function (e) { s.close(f); return { ok: false, why: e.message }; });
    });
  });
}
// A TS's sound tracks, as the TV says nothing of those it can't play: [{ codec, lang }].
function tsSounds(key, path) {
  return within(key, function (s) {
    return s.create(path).then(function (f) {
      return Promise.resolve().then(function () { return require('./dts.js').tsTracks(function (a, b) { return rangeOf(s, f, a, b); }, f.size); }).then(function (t) {
        s.close(f);
        return { sounds: t.sounds.map(function (x) { return { codec: x.codec, lang: x.lang }; }) };
      }, function (e) { s.close(f); return { sounds: [], why: e.message }; });
    });
  });
}
function sendDts(rq, rs, key, path, track) {
  send(rq, rs, key, function (s) {
    return s.create(path).then(function (f) {
      return dtsOf(s, f, key, path, track).then(function (o) {
        return { size: f.size, type: VIDEO[ext(path)] || VIDEO.mkv, close: function () { s.close(f); },
          stream: function (from, to, sink, stopped) {
            return require('./dts.js').stream(o, function (a, b, put, over) { return s.stream(f, a, b, put, over); }, f.size, from, to, sink, stopped);
          } };
      }, function (e) { s.close(f); throw e; });
    });
  });
}

// --- The same for a file on a Plex server (plexfile.js). Only what's been asked for
// with POST /plex can be had, each under a key of its own.

var plexFiles = []; // the last two: { key, name, file, dts }
var plexOpening = {}; // name -> the promise of one being looked at
var LOOK_FOR = 12000; // longer than this to find out, and Plex converts it instead

// o: { url, token, ts (an M2TS or TS), track (its place in an MKV; in a TS, which of its DTS tracks) }
function plexDts(o) {
  var name = JSON.stringify([o.url, o.token, !!o.ts, o.track]);
  var told = function (x) {
    return { ok: true, address: 'http://127.0.0.1:' + PORT + '/' + x.key + '/plex', kbps: x.dts.kbps, channels: x.dts.channels, speed: Math.round(x.dts.speed * 10) / 10, node: process.version };
  };
  var had = plexFiles.filter(function (x) { return x.name === name; })[0];
  if (had) return Promise.resolve(told(had));
  if (!plexOpening[name]) {
    var over = function () { delete plexOpening[name]; };
    plexOpening[name] = plexLook(o, name);
    plexOpening[name].then(over, over);
  }
  return plexOpening[name].then(told).catch(function (e) { return { ok: false, why: e.message, node: process.version }; });
}
function plexLook(o, name) {
  var until = Date.now() + LOOK_FOR, late = function () { return Date.now() > until; };
  return Promise.resolve().then(function () {
    if (typeof WebAssembly === 'undefined') throw new Error('no WebAssembly here');
    return require('./plexfile.js').open(o);
  }).then(function (f) {
    var dts = require('./dts.js'), read = require('./plexfile.js').reader(f, late), track = Number(o.track);
    var which = !o.ts ? Promise.resolve(track) : dts.tsTracks(read, f.size).then(function (t) {
      return t.sounds.map(function (x, i) { return x.codec === 'dca' ? i : -1; }).filter(function (i) { return i >= 0; })[track];
    });
    return which.then(function (i) { return dts.open(read, f.size, i, !!o.ts); })
      .then(function (d) { return dts.tryOut(d, read, f.size); })
      .then(function (d) {
        var x = { key: crypto.randomBytes(12).toString('hex'), name: name, file: f, dts: d };
        plexFiles.forEach(function (old) { old.dts.done = {}; old.dts.order = []; }); // what's kept of the one before is a lot
        plexFiles = plexFiles.slice(-1).concat(x);
        return x;
      });
  });
}
function sendPlex(rq, rs, x) {
  serve(rq, rs, function () {
    return Promise.resolve({ size: x.file.size, type: x.dts.ts ? VIDEO.ts : VIDEO.mkv, close: function () {},
      stream: function (from, to, sink, stopped) {
        return require('./dts.js').stream(x.dts, function (a, b, put, over) { return require('./plexfile.js').stream(x.file, a, b, put, over); }, x.file.size, from, to, sink, stopped);
      } });
  });
}

function sendFile(rq, rs, key, path) {
  send(rq, rs, key, function (s) {
    return s.create(path).then(function (f) {
      return (ext(path) === 'avi' ? s.read(f, 0, Math.min(65536, f.size)) : Promise.resolve(Buffer.alloc(0))).then(function (b) {
        return { size: f.size, type: VIDEO[ext(path)] || 'text/plain', close: function () { s.close(f); }, stream: aviStream(s, f, aviNames(b)) };
      });
    });
  });
}

function sendTitle(rq, rs, key, path, n) {
  send(rq, rs, key, function (s) {
    var parts = new Parts(s);
    return disc(key, s, path).then(function (titles) {
      var t = titles.filter(function (x) { return x.n === n; })[0];
      if (!t) throw new Error('no such title on that DVD');
      return clocks(parts, t).then(function () {
        return { size: t.size, type: 'video/mpeg', close: function () { parts.close(); },
          stream: function (from, to, sink, stopped) { return streamTitle(s, parts, t, from, to, sink, stopped); } };
      });
    }).catch(function (e) { parts.close(); throw e; });
  });
}

function json(rs, status, obj) {
  rs.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  rs.end(JSON.stringify(obj));
}

function query(url, name) {
  var m = new RegExp('[?&]' + name + '=([^&]*)').exec(url);
  try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
}

function told(s, key) {
  return { address: 'http://127.0.0.1:' + PORT + '/' + key, dialect: s.dialect === 0x210 ? 'SMB 2.1' : 'SMB 2.0', signed: !!s.key, guest: s.guest, maxRead: s.maxRead, node: process.version };
}
var opening = {}; // as who and where -> the promise of one being opened
// The same share, as the same user, is opened once and shared by all who ask.
function connect(o) {
  var want = { host: String(o.host || ''), port: Number(o.port) || 445, share: String(o.share || ''), user: String(o.user || ''), password: String(o.password || '') };
  var name = JSON.stringify(want);
  var key = Object.keys(shares).filter(function (k) { return !shares[k].dead && JSON.stringify(shares[k].o) === name; })[0];
  if (key) return Promise.resolve(told(shares[key], key));
  if (!opening[name]) {
    var over = function () { delete opening[name]; };
    opening[name] = connectNew(want);
    opening[name].then(over, over);
  }
  return opening[name];
}
function connectNew(o) {
  var s = new Smb(o);
  return s.open().then(function () {
    // The same share as somebody else, or one that broke: let go.
    Object.keys(shares).forEach(function (k) {
      var x = shares[k];
      if (x.o.host === s.o.host && x.o.port === s.o.port && x.o.share === s.o.share) { delete shares[k]; if (!x.dead) x.end(new Error('opened again')); }
    });
    var key = crypto.randomBytes(12).toString('hex');
    shares[key] = s;
    return told(s, key);
  }, function (e) { s.end(e); throw e; });
}

function handle(rq, rs) {
  quitLater();
  var path = rq.url.split('?')[0];
  var answer = function (p) { p.then(function (v) { json(rs, 200, v); }, function (e) { json(rs, 502, { error: e.message }); }); };
  if (rq.method === 'POST' && /^\/(connect|find|shares|plex)$/.test(path)) {
    // Any page in the TV's browser can ask here; only Velox knows the word (js/shares.js).
    if (onTv && (!secret || query(rq.url, 'secret') !== secret)) { rq.resume(); json(rs, 403, { error: 'not allowed' }); return; }
    var text = '';
    rq.on('data', function (c) { if (text.length < 10000) text += c; });
    rq.on('end', function () {
      var o = null;
      try { o = JSON.parse(text); } catch (e) {}
      if (o) answer(path === '/find' ? find() : path === '/shares' ? sharesOf(o) : path === '/plex' ? plexDts(o) : connect(o)); else json(rs, 400, { error: 'bad request' });
    });
    return;
  }
  var parts = path.split('/'); // /<key>/<what>
  var key = parts[1];
  var plex = parts.length === 3 && parts[2] === 'plex' && plexFiles.filter(function (x) { return x.key === key; })[0];
  if (plex && (rq.method === 'GET' || rq.method === 'HEAD')) { sendPlex(rq, rs, plex); return; }
  var what = parts.length === 3 && Object.prototype.hasOwnProperty.call(shares, key) ? parts[2] : '';
  if (rq.method !== 'GET' && rq.method !== 'HEAD') what = '';
  var file = query(rq.url, 'path');
  if (what === 'manifest.json') json(rs, 200, { protocol: 1, id: 'velox.share', name: shares[key].o.share, version: '0.1.0' });
  else if (what === 'browse') answer(browse(key, file));
  else if (what === 'file' && Number(query(rq.url, 'louder')) > 0) sendLouder(rq, rs, key, file, Math.min(20, Math.round(Number(query(rq.url, 'louder')))));
  else if (what === 'file' && query(rq.url, 'dts')) sendDts(rq, rs, key, file, Number(query(rq.url, 'dts')));
  else if (what === 'file') sendFile(rq, rs, key, file);
  else if (what === 'sounds') answer(tsSounds(key, file));
  else if (what === 'dts') answer(dtsTold(key, file, Number(query(rq.url, 'track'))));
  else if (what === 'sound') answer(soundOf(key, file));
  else if (what === 'dvd') sendTitle(rq, rs, key, file, Number(query(rq.url, 'title')));
  else if (what === 'subs') answer(picturesOf(key, file, Number(query(rq.url, 'title')), Number(query(rq.url, 'stream')), Number(query(rq.url, 'after')) || 0));
  else json(rs, 404, { error: 'not found' });
}

// --- The service -------------------------------------------------------------------

var onTv = typeof tizen !== 'undefined';
var secret = ''; // Velox's, new each time it starts
var server = null;
var listening = false;
var idleTimer = null;

function letGo() {
  Object.keys(shares).forEach(function (k) { if (!shares[k].dead) shares[k].end(new Error('closed')); });
  shares = {};
  plexFiles = [];
}

function quitLater() {
  clearTimeout(idleTimer);
  if (!IDLE_MS || streams > 0) return; // paused in a film counts as in use
  idleTimer = setTimeout(function () {
    letGo();
    try { if (server) server.close(); } catch (e) {}
    try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
  }, IDLE_MS);
}

function start(done) {
  if (listening) { done('ready ' + PORT); return; }
  try { net = require('net'); http = require('http'); crypto = require('crypto'); } catch (e) { done('failed ' + e.message); return; }
  server = http.createServer(handle);
  server.on('error', function (e) {
    if (e.code === 'EADDRINUSE') { listening = true; done('ready ' + PORT); return; }
    done('failed ' + e.code + ' ' + e.message);
  });
  server.listen(PORT, '127.0.0.1', function () { listening = true; done('ready ' + PORT); });
}

function reply(req, status) {
  try { if (req) req.replyResult([new tizen.ApplicationControlData('status', [status])]); } catch (e) {}
}

module.exports.onStart = function () {};

module.exports.onRequest = function () {
  var req = null;
  try {
    req = tizen.application.getCurrentApplication().getRequestedAppControl();
    (req && req.appControl.data || []).forEach(function (d) { if (d.key === 'secret' && d.value[0]) secret = d.value[0]; });
  } catch (e) {}
  quitLater();
  start(function (status) { reply(req, status); });
};

module.exports.onExit = function () {
  try { letGo(); if (server) server.close(); } catch (e) {}
};

// On a computer: node app/service/share.js
if (typeof tizen === 'undefined' && require.main === module) {
  IDLE_MS = 0;
  start(function (status) { console.log(status); });
}
