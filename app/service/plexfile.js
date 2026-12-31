// A file on a Plex server, read over HTTP with ranges, for share.js: the same
// shape as a file share's (stream, close), so dts.js can convert its sound.
// The server's token goes in a header, and neither it nor the address is in any
// error: those end up in Velox's log.
// Only loaded (by share.js) when such a file is opened.
'use strict';

var SILENT_MS = 10000; // nothing for this long, while something is waited for: asked again
var TRIES = 3; // in a row without a byte
var BATCH = 262144; // given on at once: Plex's come a few KB at a time, and each costs the TV milliseconds
var AHEAD = 1 << 20; // kept waiting at most, while what came before is taken care of

function Failed(text, final) { var e = new Error(text); e.final = !!final; return e; }

// One request for from..to (to not included), its bytes to put in order. put returns
// a promise when it wants to wait: nothing more is read meanwhile. stopped() breaks it off.
function once(f, from, to, put, stopped) {
  return new Promise(function (resolve, reject) {
    var over = false, busy = false, ended = false, broken = null, since = Date.now(), rq = null, watch = null, res = null;
    var list = [], have = 0, enough = 32768, held = false; // little at first: a player that jumps about breaks off most of its reads
    function finish(e) {
      if (over) return;
      over = true;
      clearInterval(watch);
      try { rq.abort(); } catch (x) {}
      if (e) reject(e); else resolve();
    }
    function next(now) {
      if (over || busy) return;
      if (stopped()) { finish(); return; }
      if (have && (have >= enough || ended || broken || now)) {
        var b = list.length === 1 ? list[0] : Buffer.concat(list, have);
        list = [];
        have = 0;
        enough = Math.min(BATCH, enough * 2);
        busy = true;
        if (held) { held = false; res.resume(); }
        Promise.resolve().then(function () { return put(b); }).then(function () { busy = false; since = Date.now(); next(); }, function (e) { busy = false; e.final = true; finish(e); });
      } else if (ended) finish(); else if (broken) finish(broken);
    }
    // What has come is given on first, or it would have to come twice.
    function broke(e) { if (over) return; broken = broken || e; next(); }
    watch = setInterval(function () {
      if (busy) return;
      if (stopped()) finish(); else if (have) next(true); else if (Date.now() - since > SILENT_MS) finish(Failed('no answer'));
    }, 250);
    try {
      rq = require(f.secure ? 'https' : 'http').request({ hostname: f.host, port: f.port, path: f.path, method: 'GET', agent: false,
        headers: { Range: 'bytes=' + from + '-' + (to - 1), 'X-Plex-Token': f.token, Accept: '*/*', 'Accept-Encoding': 'identity' } });
    } catch (e) { finish(Failed('a strange address', true)); return; }
    rq.on('error', function (e) { broke(Failed(e.code || 'the connection broke')); });
    rq.on('response', function (r) {
      var said = /^bytes (\d+)-\d+\/(\d+)$/.exec(r.headers['content-range'] || '');
      if (r.statusCode !== 206 || !said || Number(said[1]) !== from) { finish(Failed('answered ' + r.statusCode, r.statusCode < 500)); return; }
      if (f.size && f.size !== Number(said[2])) { finish(Failed('the file has changed', true)); return; }
      f.size = Number(said[2]);
      since = Date.now();
      res = r;
      r.on('data', function (b) {
        if (over) return;
        list.push(b);
        have += b.length;
        since = Date.now();
        if (have >= AHEAD && !held) { held = true; r.pause(); }
        next();
      });
      r.on('end', function () { ended = true; next(); });
      r.on('aborted', function () { broke(Failed('the connection broke')); });
      r.on('error', function (e) { broke(Failed(e.code || 'the connection broke')); });
      r.on('close', function () { if (!ended && !r.complete) broke(Failed('the connection broke')); });
    });
    rq.end();
  });
}

// from..to in order, on from where it was when the connection breaks (a server
// lets go of one that's been paused for minutes).
function stream(f, from, to, put, stopped) {
  var at = from, tries = 0;
  function go() {
    if (at >= to || stopped()) return Promise.resolve();
    var was = at;
    return once(f, at, to, function (b) { at += b.length; return put(b); }, stopped).then(function () {
      if (at < to && !stopped()) throw Failed('the file ended early');
    }).catch(function (e) {
      if (e.final) throw e;
      if (stopped()) return null;
      tries = at > was ? 1 : tries + 1;
      if (tries >= TRIES) throw e;
      return new Promise(function (resolve) { setTimeout(resolve, tries * 300); }).then(go);
    });
  }
  return go();
}

// o: { url, token } → the file, its size known. Rejects when the server can't be read from here.
function open(o) {
  var m = /^(https?):\/\/(\[[0-9a-fA-F:.]+\]|[^\/:@?#\s]+)(?::(\d+))?(\/[^\s#]*)$/.exec(String(o.url || ''));
  if (!m) return Promise.reject(Failed('a strange address', true));
  var f = { secure: m[1] === 'https', host: m[2].replace(/^\[|\]$/g, ''), port: Number(m[3]) || (m[1] === 'https' ? 443 : 80), path: m[4], token: String(o.token || ''), size: 0 };
  return stream(f, 0, 1, function () {}, function () { return false; }).then(function () { return f; });
}

// read(from, to) → Promise<Buffer>, for looking into it. What's read again from the
// same place, only further, isn't fetched again (dts.js looks further and further).
function reader(f, stopped) {
  var last = null;
  return function (from, to) {
    var had = last && last.from === from ? last.bytes : Buffer.alloc(0);
    if (had.length >= to - from) return Promise.resolve(had.slice(0, to - from));
    var got = [had];
    return stream(f, from + had.length, to, function (b) { got.push(b); }, stopped).then(function () {
      if (stopped()) throw Failed('it took too long', true);
      last = { from: from, bytes: Buffer.concat(got) };
      return last.bytes;
    });
  };
}

module.exports = { open: open, stream: stream, reader: reader, close: function () {} };
