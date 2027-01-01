// Runs the steps (B0 to B4 of the plan), measures, and asks what only eyes and ears can tell.
// OK starts B4 and says yes, ▶ starts all of it, ◀ says no, Back quits. Everything goes to tools/devserver.mjs too.
// In a function of its own: the module's script has globals too (its run() once replaced this one's).
(function () {
var LAB = window.LAB_HOST || '';
var $ = function (id) { return document.getElementById(id); };
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var lines = [], results = [], failures = [], onKey = null, video = null, clip = null, clips = {}, sounds = {}, counting = 0;

function note(text) {
  lines.push(text);
  $('say').textContent = lines.slice(-7).join('\n');
  console.log(text);
  if (!LAB) return;
  try { fetch('http://' + LAB + '/log', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify([{ t: Date.now(), level: 'log', msg: '[lab] ' + text }]) }).catch(function () {}); } catch (e) {}
}
window.labSay = function (t) { note('  ' + t); };
window.labFailed = function (t) { failures.push(t); };
window.onerror = function (m, f, l) { note('error: ' + m + ' @' + l); };
window.onunhandledrejection = function (e) { note('rejected: ' + (e.reason && e.reason.message || e.reason)); };

var Module = window.Module = { onRuntimeInitialized: function () { ready(); }, onAbort: function (w) { note('the module gave up: ' + w); }, print: function (t) { note('  ' + t); }, printErr: function (t) { note('  ' + t); } };
// B0, before the module: without SharedArrayBuffer it doesn't even load.
(function () {
  note('B0: Tizen ' + ((/Tizen ([\d.]+)/.exec(navigator.userAgent) || [])[1] || '?') + ', Chromium ' + ((/Chrom\w*\/(\d+)|\/?(\d+)\.\d+\.\d+\.\d+/.exec(navigator.userAgent) || []).slice(1).filter(Boolean)[0] || '?') + ', SharedArrayBuffer ' + typeof SharedArrayBuffer + ', isolated ' + window.crossOriginIsolated + ', tizentvwasm ' + typeof tizentvwasm);
  try { note('model ' + webapis.productinfo.getModel()); } catch (e) { note('model not told'); }
  if (typeof SharedArrayBuffer === 'undefined') note('B0 fails: no SharedArrayBuffer, so no threads and no player');
})();
var call = function (name, types, args) { return Module.ccall(name, null, types || [], args || []); };

document.addEventListener('keydown', function (e) {
  if (e.keyCode === 10009 || e.keyCode === 27) { try { tizen.application.getCurrentApplication().exit(); } catch (x) {} return; }
  if (!onKey) note('key ' + e.keyCode);
  if (onKey) onKey(e.keyCode === 13 ? 'yes' : e.keyCode === 37 ? 'no' : e.keyCode === 39 ? 'all' : e.keyCode === 38 ? 'up' : e.keyCode === 40 ? 'down' : '');
});
function ask(text) {
  $('ask').textContent = text + '\n\nOK  yes      ◀  no';
  $('ask').style.display = 'block';
  return new Promise(function (r) { onKey = function (k) { if (k !== 'yes' && k !== 'no') return; onKey = null; $('ask').style.display = 'none'; r(k); }; });
}

function get(url, type) {
  return new Promise(function (ok, no) { // XHR: fetch can't read an app's own files on every TV
    var x = new XMLHttpRequest();
    x.open('GET', url);
    x.responseType = type;
    x.onload = function () { if (x.response) ok(x.response); else no(new Error('nothing in ' + url)); };
    x.onerror = function () { no(new Error('can\'t read ' + url)); };
    x.send();
  });
}
function hold(buffer) {
  var at = Module._malloc(buffer.byteLength);
  if (!at) throw new Error('no memory for ' + buffer.byteLength);
  Module.HEAPU8.set(new Uint8Array(buffer), at);
  return at;
}

async function load() {
  for (var name of window.LAB_HDR ? ['bars-hdr', 'bars-sdr'] : ['h264-1080p24', 'hdr-4k', 'heavy-4k']) {
    var c = clips[name] = JSON.parse(await get(name + '.json', 'text'));
    c.at = hold(await get(name + '.bin', 'arraybuffer'));
    // Times have to start at 0: with B-frames the first dts comes before the first picture.
    c.shift = Math.max(0, -Math.min.apply(null, c.packets.map(function (p) { return p[1]; })));
  }
  if (window.LAB_HDR) { note('clips loaded'); return; }
  for (var k of ['ac3', 'eac3']) { var d = await get(k + '.bin', 'arraybuffer'); sounds[k] = { at: hold(d), size: d.byteLength }; }
  for (var r of ['1.0', '1.25', '1.5', '2.0']) {
    var b = await get('pcm-' + r + '.bin', 'arraybuffer');
    sounds[Number(r)] = { at: hold(b), size: b.byteLength };
  }
  note('clips loaded');
}

// Opens a clip. speed: how much its times are squeezed (B3); sound: which PCM (1, 1.25…), 'ac3', 'eac3' or none;
// o: { at: where to begin, clip: its name, long: seconds, played round and round }
async function open(speed, sound, o) {
  o = o || {};
  var at = o.at;
  clip = clips[o.clip || 'h264-1080p24'];
  var rounds = Math.ceil((o.long || clip.duration) / clip.duration), long = rounds * clip.duration;
  close();
  failures = [];
  video = document.createElement('video');
  video.id = 'film';
  $('stage').appendChild(video);
  ['playing', 'waiting', 'stalled', 'ended', 'error', 'ratechange'].forEach(function (n) { video.addEventListener(n, function () { if (n !== 'playing') note('  <video> ' + n + ' at ' + video.currentTime.toFixed(2)); if (n === 'waiting') video.waited = (video.waited || 0) + 1; }); });
  call('lab_clear', ['number'], [0]);
  call('lab_clear', ['number'], [1]);
  var six = ['number', 'number', 'number', 'number', 'number', 'number', 'number'];
  var give = Module.cwrap('lab_packet', null, six);
  for (var g = 0; g < rounds; g++) {
    var where = clip.at, on = g * clip.duration + clip.shift;
    clip.packets.forEach(function (p) { give(0, p[0] + on, p[1] + on, p[2], p[3], where, p[4]); where += p[4]; });
  }
  call('lab_video', ['string', 'number', 'number', 'number', 'number', 'number', 'number'], [clip.mime, 0, 0, clip.width, clip.height, Math.round(clip.num * speed * 100), clip.den * 100]);
  if (sound) {
    var s = sounds[sound], dolby = sound === 'ac3' ? 1 : sound === 'eac3' ? 2 : 0;
    var n = dolby ? 1792 : 1920 * 4, each = dolby ? 0.032 : 0.04, count = Math.ceil(s.size / n), end = long / speed;
    for (var i = 0; i * each < end; i++) { var k = i % count; give(1, i * each + clip.shift / speed, i * each + clip.shift / speed, each, 1, s.at + k * n, Math.min(n, s.size - k * n)); }
    call('lab_audio', ['string', 'number', 'number'], [dolby ? 'audio/mp4; codecs="' + (dolby === 1 ? 'ac-3' : 'ec-3') + '"' : 'audio/webm; codecs="pcm"', 48000, dolby]);
  }
  var t = performance.now(), can = new Promise(function (r) { video.addEventListener('canplay', r, { once: true }); });
  call('lab_open', ['string', 'number', 'number'], ['film', speed, long / speed + 1]);
  if (at) { // from where the last one was
    await Promise.race([new Promise(function (r) { video.addEventListener('loadedmetadata', r, { once: true }); }), can, sleep(5000)]);
    video.currentTime = at;
  }
  var came = await Promise.race([can.then(function () { return true; }), sleep(10000)]);
  if (!came) { note('  never ready to play'); return false; }
  try { await Promise.race([video.play(), sleep(5000)]); } catch (e) { note('  play: ' + e.message); return false; }
  for (var k = 0; k < 100 && !(video.currentTime > (at || 0) + 0.05); k++) await sleep(50);
  video.opened = Math.round(performance.now() - t);
  return video.currentTime > (at || 0);
}
function close() {
  clearInterval(counting);
  $('count').style.display = 'none';
  if (!video) return;
  try { video.pause(); } catch (e) {}
  call('lab_close');
  video.remove();
  video = null;
}

// The film's speed over so many seconds, by currentTime against the clock.
// scale: film seconds to one of currentTime. The box shows what the counter in the picture should say.
async function measure(seconds, scale, wanted) {
  await sleep(1500);
  var v = video, t0 = performance.now(), a = v.currentTime, q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : {}, w = v.waited || 0;
  // It goes on after the measuring, so that it's still right when the question comes.
  var from = a * scale - clip.shift, c = clip;
  clearInterval(counting);
  counting = setInterval(function () { $('count').textContent = 'should be ' + Math.floor((from + (performance.now() - t0) / 1000 * wanted) % c.duration); }, 40);
  $('count').style.display = 'block';
  await sleep(seconds * 1000);
  var got = (v.currentTime - a) * scale / ((performance.now() - t0) / 1000), z = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : {};
  return { asked: wanted, got: +got.toFixed(4), within1: Math.abs(got / wanted - 1) < 0.01, dropped: z.droppedVideoFrames - q.droppedVideoFrames, frames: z.totalVideoFrames - q.totalVideoFrames, waits: (v.waited || 0) - w, start: v.opened,
    refused: [Module.ccall('lab_count', 'number', ['number', 'number'], [0, 1]), Module.ccall('lab_count', 'number', ['number', 'number'], [1, 1])] };
}
function result(step, r, seen) { results.push({ step: step, result: r, seen: seen }); note(step + ': ' + JSON.stringify(r) + (seen ? '  seen: ' + seen : '')); }

function ready() {
  try { call('lab_info'); } catch (e) { note('EmssVersionInfo: ' + e.message); }
  try { call('lab_thread'); } catch (e) { note('thread: ' + e.message); }
  if (window.LAB_FILM) { realFilm(); return; }
  load().then(function () {
    if (window.LAB_HDR) {
      note('HDR test, about a minute. OK starts. No sound in this one.');
      onKey = function (k) { if (k === 'yes') { onKey = null; compare(); } };
      return;
    }
    note('OK starts the film tests, about 5 minutes and 10 more if you like. ▶ starts all of it from the beginning. It beeps every second.');
    onKey = function (k) { if (k === 'yes' || k === 'all') { onKey = null; run(k === 'yes' ? ['B4'] : null); } };
  });
}

async function run(only) {
  var want = function (s) { return !only || only.indexOf(s) >= 0; };
  if (want('sample')) {
    note('B1a: Samsung\'s own sample, unchanged');
    var f = document.createElement('iframe');
    f.src = 'sample/index.html';
    $('stage').appendChild(f);
    await sleep(8000);
    var sv = null;
    try { sv = f.contentDocument.getElementById('video-element'); } catch (e) {}
    result('B1a', { currentTime: sv && sv.currentTime }, await ask('Samsung\'s sample: does a video play?'));
    f.remove();
    await sleep(500);
  }
  if (want('B1')) {
    note('B1: H.264 with sound, 1x');
    var ok = await open(1, 1), r1 = ok && await measure(8, 1, 1);
    result('B1', r1 || failures, await ask('Is there a picture, with a beep on every white flash (top left)?'));
    if (!ok) { note('B1 failed: the rest has nothing to stand on.'); finish(); return; }
  }
  for (var withSound of [0, 1]) for (var r of [1.25, 1.5, 2]) {
    if (!want('B2')) break;
    note('B2: playbackRate ' + r + (withSound ? ' with sound' : ' without sound'));
    if (!await open(1, withSound ? 1 : 0)) { result('B2 ' + r, failures); continue; }
    video.playbackRate = r;
    var m = await measure(20, 1, r);
    m.said = video.playbackRate;
    result('B2 ' + r + (withSound ? ' sound' : ' silent'), m, await ask('Does the counter in the picture follow "should be" (top right)?' + (withSound ? '\nAnd the beeps the flashes?' : '')));
  }
  for (var q of [1.25, 1.5, 2]) {
    if (!want('B3')) break;
    note('B3: times squeezed for ' + q + 'x');
    if (!await open(q, q)) { result('B3 ' + q, failures); continue; }
    result('B3 ' + q, await measure(20, q, q), await ask('Does the counter in the picture follow "should be" (top right), with a beep on every flash?'));
  }
  if (want('change')) {
    note('B3: from 1x to 1.5x while playing');
    if (await open(1, 1)) {
      await sleep(6000);
      var film = video.currentTime, t = performance.now(), ok2 = await open(1.5, 1.5, { at: film / 1.5 });
      var gap = Math.round(performance.now() - t);
      result('change', { ok: ok2, gapMs: gap, from: +film.toFixed(2), to: video && +(video.currentTime * 1.5).toFixed(2) }, await ask('Did it go on from the same place, faster, with the beep on the flash?'));
    }
  }
  if (want('B4')) await films();
  finish();
}

async function films() {
  var k, m, ok;
  note('B4: the speed changes while it plays');
  if (await open(1, 1)) {
    var steps = [];
    for (var r of [1, 1.5, 2, 1]) {
      video.playbackRate = r;
      note('  now ' + r + 'x');
      await sleep(400);
      var a = video.currentTime, t = performance.now(), w = video.waited || 0;
      await sleep(4500);
      steps.push({ asked: r, got: +((video.currentTime - a) / (performance.now() - t) * 1000).toFixed(3), waits: (video.waited || 0) - w });
    }
    result('B4 change', steps, await ask('It went 1x, 1.5x, 2x, 1x. Did the beep keep the SAME TONE all the time?\n(No: it was higher when it went faster)'));
    result('B4 change, gaps', null, await ask('Did it change speed without a break in the picture?'));
  } else result('B4 change', failures);

  for (k of ['ac3', 'eac3']) {
    note('B4: ' + (k === 'ac3' ? 'Dolby Digital' : 'Dolby Digital Plus') + ' 5.1 as it is, at 1.5x');
    if (await open(1, k)) {
      video.playbackRate = 1.5;
      m = await measure(8, 1, 1.5);
      result('B4 ' + k, m, await ask('Do you hear the beeps, on the flashes?'));
    } else result('B4 ' + k, failures);
  }

  note('B4: 4K HDR in the TV\'s usual player, to compare with');
  var how = await usual();
  result('B4 HDR usual', how, await ask('This is the usual player (' + how + '). Remember the colours.\nDid the TV show its HDR sign, or say HDR in the picture settings?'));
  usualOff();
  await sleep(700);
  note('B4: the same in the WASM player');
  if (await open(1, 1, { clip: 'hdr-4k', long: 120 })) {
    m = await measure(8, 1, 1);
    result('B4 HDR', m, await ask('Did the TV show HDR now too?'));
    result('B4 HDR colours', null, await ask('Were the colours the same as before?'));
    video.playbackRate = 1.5;
    m = await measure(20, 1, 1.5);
    result('B4 4K 1.5x', m, await ask('4K at 1.5x: does it look smooth, with the counter following "should be"?'));
  } else result('B4 HDR', failures);

  note('B4: 4K at 85 Mbit/s, ten quick seeks');
  if (await open(1, 1, { clip: 'heavy-4k', long: 600 })) {
    var took = [];
    for (var i = 0; i < 10; i++) {
      var to = 20 + (i * 137) % 400, t0 = performance.now();
      video.currentTime = to;
      for (k = 0; k < 160 && !(!video.seeking && video.currentTime > to + 0.02 && video.currentTime < to + 30); k++) await sleep(25);
      took.push(k < 160 ? Math.round(performance.now() - t0) : 'no');
    }
    result('B4 seeks', { ms: took }, await ask('Did it play on after the jumps, with the beep on the flash?'));
    note('B4: a menu over the picture');
    m = await menu();
    result('B4 menu', m);
    note('B4: Home and back');
m = await away('Press Home on the remote, wait 5 seconds, and open Velox lab again.');
    result('B4 Home', m, m === 'skipped' ? '' : await ask('Did it go on where it was?'));
  } else result('B4 heavy', failures);

  if (await ask('Last: 10 minutes of 4K at 85 Mbit/s, to see if it ever stops. You can leave it alone. Start it?') === 'yes' && await open(1, 1, { clip: 'heavy-4k', long: 630 })) {
    var parts = [];
    for (i = 0; i < 10; i++) { m = await measure(58.5, 1, 1); parts.push([m.got, m.dropped, m.waits]); note('  minute ' + (i + 1) + ': speed ' + m.got + ', dropped ' + m.dropped + ', waits ' + m.waits); }
    result('B4 long', { minutes: parts, waits: video.waited || 0, refused: m.refused }, await ask('10 minutes: is the beep still on the flash?'));
  }
}

// --- A real film from the server (film.js), read while it plays ----------

var film = null, job = null, feed = null, moved = [0, 0], seekAt = 0, startRead = 0;
// The player's seek: both tracks say so, then reading begins again there.
window.labSeek = function (n, round, t) {
  moved[n] = round;
  clearTimeout(startRead);
  startRead = setTimeout(function () { if (video) readFrom(Math.max(0, t - (film.delay || 0))); }, 0);
};
function readFrom(t) {
  if (job) job.stop();
  var rounds = moved.slice(), began = performance.now(), first = true;
  film.read = t; film.firstMs = null; // not where the last reading had come to
  job = film.from(t, function (n, p) {
    if (n === 1 && p.pts + p.lasts < t + film.delay) return; // sound from before the place, back to the keyframe: of no use
    if (first) { first = false; film.firstMs = Math.round(performance.now() - began); }
    var at = Module._malloc(p.data.length);
    if (!at) { note('no memory for a packet'); return; }
    Module.HEAPU8.set(p.data, at);
    feed(n, rounds[n], p.pts, p.dts, p.lasts, p.key ? 1 : 0, at, p.data.length);
    film.read = p.pts;
  }, function () { return waitingBytes() > 90e6 || video && film.read - video.currentTime > 40; },
  function () { for (var n = 0; n < 2; n++) call('lab_whole', ['number', 'number'], [n, rounds[n]]); note('  the whole file is read'); },
  function (e) { note('  reading stopped: ' + e.message); });
}
function waitingBytes() { return Module.ccall('lab_count', 'number', ['number', 'number'], [0, 4]) + Module.ccall('lab_count', 'number', ['number', 'number'], [1, 4]); }

async function openReal(conf, one, at) {
  closeReal();
  var t0 = performance.now(), ask = function (range, signal) {
    return fetch(conf.uri + one.key, { headers: { 'X-Plex-Token': conf.token, Range: range }, signal: signal }).then(function (r) { if (r.status !== 206) throw new Error('HTTP ' + r.status); return r; });
  };
  film = await openFilm(function (a, z) { return ask('bytes=' + a + '-' + (z - 1)).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); }); },
    function (from, signal) { return ask('bytes=' + from + '-', signal).then(function (r) { return r.body.getReader(); }); });
  var v = film.video, a = film.audio, t1 = performance.now();
  note('  read its index in ' + Math.round(t1 - t0) + ' ms: ' + v.mime.slice(10) + ' ' + v.width + 'x' + v.height + ', ' + a.codec + ' ' + a.channels + ' ch, ' + film.cues.length + ' places');
  failures = []; moved = [0, 0]; film.read = 0;
  feed = Module.cwrap('lab_feed', null, ['number', 'number', 'number', 'number', 'number', 'number', 'number', 'number']);
  video = document.createElement('video');
  video.id = 'film';
  $('stage').appendChild(video);
  ['waiting', 'stalled', 'ended', 'error'].forEach(function (n) { video.addEventListener(n, function () { if (video && !video.jumping) note('  <video> ' + n + ' at ' + video.currentTime.toFixed(2)); if (n === 'waiting' && video && !video.jumping) video.waited = (video.waited || 0) + 1; }); });
  call('lab_live', ['number'], [0]);
  call('lab_live', ['number'], [1]);
  var fps = Math.round(1000 / (v.lasts || 1 / 24)), set = Module._malloc(1);
  call('lab_video', ['string', 'number', 'number', 'number', 'number', 'number', 'number'], [v.mime, set, 0, v.width, v.height, fps, 1000]);
  call('lab_audio', ['string', 'number', 'number'], ['audio/mp4; codecs="' + (/EAC3/.test(a.codec) ? 'ec-3' : 'ac-3') + '"', a.hertz, /EAC3/.test(a.codec) ? 2 : 1]);
  call('lab_open', ['string', 'number', 'number'], ['film', 1, film.duration + 1]);
  readFrom(0);
  var meta = new Promise(function (r) { video.addEventListener('loadedmetadata', function () { r(true); }, { once: true }); });
  if (!await Promise.race([meta, sleep(8000)])) note('  no loadedmetadata');
  var t2 = performance.now(), ms = await jump(at, true);
  return { indexMs: Math.round(t1 - t0), readyMs: Math.round(t2 - t1), toPlaceMs: ms };
}
function closeReal() {
  if (job) { job.stop(); job = null; }
  clearTimeout(startRead);
  close();
}
// → ms until it moves on from there, or 'no'. When it gets stuck: to the keyframe before it instead.
async function jump(to, play) {
  var key = 0;
  film.cues.forEach(function (c) { if (c[0] <= to) key = c[0]; });
  var ms = await jumpTo(to, play, 200);
  film.jumps = film.jumps || { exact: 0, toKey: 0, stuck: 0 };
  if (ms !== 'no') { film.jumps.exact++; return ms; }
  var n = function (w) { return [0, 1].map(function (k) { return Module.ccall('lab_count', 'number', ['number', 'number'], [k, w]); }).join('/'); };
  note('  stuck at ' + to + ', keyframe ' + (to - key).toFixed(1) + ' s before; given ' + n(0) + ', buffer full ' + n(2) + ', last ' + n(3) + ' ms, held ' + n(4) + ' bytes, readyState ' + video.readyState + ', paused ' + video.paused + ', first packet ' + film.firstMs + ' ms');
  ms = await jumpTo(key + (film.delay || 0), true, 200);
  film.jumps[ms === 'no' ? 'stuck' : 'toKey']++;
  return ms === 'no' ? ms : 'key ' + ms;
}
async function jumpTo(to, play, tries) {
  var t0 = performance.now();
  video.jumping = true;
  video.currentTime = to;
  if (play) video.play().catch(function (e) { note('  play: ' + e.message); });
  for (var i = 0; i < tries && !(!video.seeking && video.currentTime > to + 0.04 && video.currentTime < to + 60); i++) await sleep(25);
  video.jumping = false;
  return i < tries ? Math.round(performance.now() - t0) : 'no';
}
async function watch(seconds, rate) {
  video.playbackRate = rate;
  await sleep(700);
  var v = video, q = v.getVideoPlaybackQuality(), t = performance.now(), a = v.currentTime, w = v.waited || 0, b = job.bytes, low = 1e9, same = job;
  while (performance.now() - t < seconds * 1000) { await sleep(500); low = Math.min(low, film.read - v.currentTime); }
  var z = v.getVideoPlaybackQuality(), s = (performance.now() - t) / 1000;
  return { asked: rate, got: +((v.currentTime - a) / s).toFixed(4), frames: z.totalVideoFrames - q.totalVideoFrames, dropped: z.droppedVideoFrames - q.droppedVideoFrames, waits: (v.waited || 0) - w,
    leastAheadS: +low.toFixed(1), readMbit: same === job ? +((job.bytes - b) * 8 / 1e6 / s).toFixed(1) : null, firstPacketMs: film.firstMs, broken: film.broken, late: film.late,
    refused: [0, 1].map(function (n) { return Module.ccall('lab_count', 'number', ['number', 'number'], [n, 1]); }) };
}

async function realFilm() {
  var conf;
  try { conf = await fetch('http://' + LAB_FILES + '/film', { method: 'POST' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  catch (e) { note('can\'t ask the computer for the films: ' + e.message); return; }
  note('Real films, about 5 minutes and then as long as you like. OK starts. Nothing is told to Plex.');
  onKey = function (k) { if (k === 'yes') { onKey = null; films().catch(function (e) { note('failed: ' + e.message); finish(); }); } };

  async function films() {
    for (var n = 0; n < conf.films.length; n++) {
      var name = 'film ' + (n + 1), m, r;
      $('say').style.display = '';
      note(name + ': opening');
      var start = await openReal(conf, conf.films[n], conf.films[n].at || 1200);
      if (start.toPlaceMs === 'no') { result(name, [start, failures]); continue; }
      result(name + ' opened', start);
      m = await watch(20, 1);
      result(name + ' 1x', m, await ask('Normal speed. Picture good, and do the lips match?'));
      m = await watch(25, 1.5);
      result(name + ' 1.5x', m, await ask('1.5x. Smooth, lips still matching, and voices not higher?'));
      video.playbackRate = 1;
      note(name + ': ten skips');
      for (var i = 0, took = []; i < 10; i++) { took.push(await jump(600 + (i * 1733) % Math.max(600, Math.floor(film.duration) - 1200))); took.push(film.firstMs); }
      result(name + ' skips', { ms: took.filter(function (x, i) { return !(i & 1); }), ofItReading: took.filter(function (x, i) { return i & 1; }) });
      m = await watch(8, 1);
      result(name + ' after skips', m, await ask('After ten skips: picture good, and do the lips match?'));
      note(name + ': jumps ' + JSON.stringify(film.jumps));
      await free(name);
    }
    finish();
  }
}
// As long as you like: ◀ ▶ skip 30 s, ▲ ▼ change the speed, OK goes on.
async function free(name) {
  var rates = [1, 1.25, 1.5, 1.75, 2], at = 2, done = false, busy = false, b = $('ask'), t0 = performance.now(), from = video.waited || 0, changes = 0, skips = [], total = 0, q = video.getVideoPlaybackQuality().droppedVideoFrames;
  $('say').style.display = 'none';
  var show = function () { b.textContent = rates[at] + 'x     ▲ ▼ speed   ◀ ▶ 30 s   OK goes on'; };
  b.style.display = 'block'; show();
  video.playbackRate = rates[at];
  onKey = function (k) {
    if (k === 'yes') done = true;
    else if (k === 'up' || k === 'down') { at = Math.max(0, Math.min(rates.length - 1, at + (k === 'up' ? 1 : -1))); video.playbackRate = rates[at]; changes++; show(); note('  ' + rates[at] + 'x'); }
    else if ((k === 'no' || k === 'all') && !busy) { busy = true; jump(Math.max(1, video.currentTime + (k === 'all' ? 30 : -30))).then(function (ms) { skips.push(ms); busy = false; }); }
  };
  for (var left = 60; !done; left--) {
    await sleep(500);
    if (!left) { left = 60; note('  ' + Math.round((performance.now() - t0) / 1000) + ' s: waits ' + ((video.waited || 0) - from) + ', dropped ' + (video.getVideoPlaybackQuality().droppedVideoFrames - q) + ', ahead ' + (film.read - video.currentTime).toFixed(0) + ' s, broken ' + film.broken); }
  }
  onKey = null;
  b.style.display = 'none';
  $('say').style.display = '';
  var r = { seconds: Math.round((performance.now() - t0) / 1000), speedChanges: changes, skips: skips, waits: (video.waited || 0) - from, dropped: video.getVideoPlaybackQuality().droppedVideoFrames - q };
  result(name + ' free', r, await ask('Would you watch a film like this?'));
}

// The same picture three ways, one at a time, back and forth as long as you like.
async function compare() {
  var names = ['1 of 3: the usual player', '2 of 3: the WASM player', '3 of 3: HDR left out on purpose'], at = 0, opened = [];
  var bar = $('ask'), say = $('say');
  for (var done = false; !done;) {
    bar.style.display = 'block';
    bar.textContent = names[at] + '\nopening…';
    var how;
    document.body.style.background = at ? '#000' : 'transparent'; // AVPlay's picture is behind the page
    if (at === 0) how = await usual('bars-hdr.mp4', 1500);
    else how = await open(1, 0, { clip: at === 1 ? 'bars-hdr' : 'bars-sdr', long: 600 }) ? 'WASM' : 'failed ' + failures.join();
    opened[at] = how;
    note(names[at] + ' → ' + how);
    say.style.display = 'none';
    bar.textContent = names[at] + (/^(AVPlay|WASM)/.test(how) ? '' : '\nDIDN\'T PLAY: ' + how) + '\n◀ ▶  change      OK  done';
    var k = await new Promise(function (ok) { onKey = function (k) { if (!k || k === 'yes' && opened.filter(Boolean).length < 3) return; onKey = null; ok(k); }; });
    if (at === 0) usualOff(); else close();
    await sleep(400);
    if (k === 'yes') done = true; else at = (at + (k === 'all' ? 1 : 2)) % 3;
  }
  say.style.display = '';
  document.body.style.background = '#000';
  result('HDR opened', opened);
  result('HDR 2 as 1', null, await ask('Did 2 look the same as 1?'));
  result('HDR 3 duller', null, await ask('Did 3 look clearly different from 2 (greyer, duller)?'));
  finish();
}

// The HDR clip in AVPlay, or in a plain <video> when that won't have it. → which.
function usual(name, wait) {
  if (name) return usualFrom(name, wait);
  var file = decodeURI(location.href).replace(/[^\/]*$/, '') + 'hdr-4k.mp4', plain = function (why) {
    note('  AVPlay: ' + why);
    usualOff();
    var v = document.createElement('video');
    v.id = 'usual'; v.src = 'hdr-4k.mp4'; v.loop = true;
    $('stage').appendChild(v);
    return Promise.race([Promise.resolve(v.play()).then(function () { return sleep(6000); }).then(function () { return '<video>'; }), sleep(9000).then(function () { return '<video>, slow'; })]).catch(function (e) { return 'neither: ' + e.message; });
  };
  return new Promise(function (ok) {
    var late = setTimeout(function () { ok(plain('no answer')); }, 8000), no = function (w) { clearTimeout(late); ok(plain(w)); };
    try {
      var o = document.createElement('object');
      o.type = 'application/avplayer'; o.id = 'usual';
      o.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px';
      $('stage').appendChild(o);
      webapis.avplay.open(file.replace(/^file:\/\//, ''));
      webapis.avplay.setListener({ onerror: function (e) { note('  AVPlay error ' + e); } });
      webapis.avplay.setDisplayRect(0, 0, 1920, 1080);
      webapis.avplay.prepareAsync(function () { clearTimeout(late); webapis.avplay.play(); setTimeout(function () { ok('AVPlay'); }, 6000); }, function (e) { no(e && (e.message || e.name)); });
    } catch (e) { no(e.message || e.name); }
  });
}
// In AVPlay only, from the computer (as Velox plays from Plex), or else from the app's own files.
async function usualFrom(name, wait) {
  var here = decodeURI(location.href).split(/[?#]/)[0].replace(/[^\/]*$/, '') + name, places = [here.replace(/^file:\/\//, ''), here];
  if (window.LAB_FILES) places.unshift('http://' + LAB_FILES + '/' + name);
  var why = '';
  for (var i = 0; i < places.length; i++) {
    usualOff();
    try {
      var o = document.createElement('object');
      o.type = 'application/avplayer'; o.id = 'usual';
      o.style.cssText = 'position:absolute;left:0;top:0;width:1920px;height:1080px';
      $('stage').appendChild(o);
      await new Promise(function (ok, no) {
        setTimeout(function () { no(new Error('no answer')); }, 8000);
        webapis.avplay.open(places[i]);
        webapis.avplay.setListener({ onerror: function (e) { note('  AVPlay error ' + e); no(new Error(e)); }, onstreamcompleted: function () { try { webapis.avplay.seekTo(0); webapis.avplay.play(); } catch (e) {} } });
        webapis.avplay.setDisplayRect(0, 0, 1920, 1080);
        webapis.avplay.prepareAsync(ok, function (e) { no(new Error(e && (e.message || e.name))); });
      });
      webapis.avplay.play();
      await sleep(wait);
      var t = webapis.avplay.getCurrentTime();
      if (t > 0) return 'AVPlay ' + ['from the computer', 'path', 'file://'][i + (window.LAB_FILES ? 0 : 1)] + ', at ' + t + ' ms';
      why = 'stands still';
    } catch (e) { why = e.message || e.name; }
    note('  AVPlay, place ' + (i + 1) + ': ' + why);
  }
  usualOff();
  return 'failed: ' + why;
}
function usualOff() {
  try { webapis.avplay.stop(); } catch (e) {}
  try { webapis.avplay.close(); } catch (e) {}
  if ($('usual')) $('usual').remove();
}

// A see-through list moving over the picture for 8 s: frames a second, and the longest one.
async function menu() {
  var el = document.createElement('div'), at = [], end = performance.now() + 8000;
  el.style.cssText = 'position:absolute;left:0;top:0;width:700px;height:1080px;background:rgba(20,20,30,.85);will-change:transform;padding:60px;box-sizing:border-box;font-size:40px;line-height:90px';
  el.innerHTML = Array(11).join('<div>A row of a menu</div>');
  document.body.appendChild(el);
  await new Promise(function (ok) { requestAnimationFrame(function f(t) { at.push(t); el.style.transform = 'translateX(' + Math.round(300 + 300 * Math.sin(t / 300)) + 'px)'; if (performance.now() < end) requestAnimationFrame(f); else ok(); }); });
  el.remove();
  var most = 0;
  for (var i = 1; i < at.length; i++) most = Math.max(most, at[i] - at[i - 1]);
  return { fps: +((at.length - 1) * 1000 / (at[at.length - 1] - at[0])).toFixed(1), longestMs: Math.round(most) };
}

// Asks to leave the app, and sees what's left of the video on the way back.
async function away(text) {
  $('ask').textContent = text + '\n\n◀  skip';
  $('ask').style.display = 'block';
  var was = video.currentTime, skipped = false, gone = false;
  onKey = function (k) { if (k === 'no') skipped = true; };
  await new Promise(function (ok) {
    var on = function () { note('  ' + (document.hidden ? 'away' : 'back')); if (document.hidden) { gone = true; was = video.currentTime; } else if (gone) { document.removeEventListener('visibilitychange', on); ok(); } };
    document.addEventListener('visibilitychange', on);
    (function wait() { if (skipped) ok(); else if (!gone) setTimeout(wait, 200); })();
  });
  onKey = null;
  $('ask').style.display = 'none';
  if (skipped) return 'skipped';
  await sleep(4000);
  var a = video.currentTime, stopped = video.paused;
  if (stopped) { try { await Promise.race([video.play(), sleep(4000)]); } catch (e) { note('  play: ' + e.message); } }
  await sleep(3000);
  return { left: +was.toFixed(2), back: +a.toFixed(2), paused: stopped, now: +video.currentTime.toFixed(2) };
}

function finish() {
  close();
  note('RESULTS ' + JSON.stringify(results));
  note('Done. Back leaves.');
}
})();
