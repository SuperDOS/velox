// Plays old kinds of video the TV refuses (Cinepak, Indeo, Sorenson, DivX 3,
// WMV…): a worker decodes them (oldvideo/worker.js, FFmpeg's), the pictures are
// drawn here and the sound goes through Web Audio, whose clock everything
// follows. The same calls as platform/player.js. For small pictures only.
import { log, warn } from '../util/log.js';

const AHEAD = 1.5;         // seconds decoded ahead of the clock
const SOUND_AHEAD = 0.6;   // of it, given to Web Audio
const ENOUGH = 0.4;        // to start, and to go on after waiting
const TICK_MS = 100;
const SLOW_WAITS = 5;      // stops within SLOW_MS: this TV is too slow for it
const SLOW_MS = 20000;

const VERTEX = 'attribute vec2 p; varying vec2 t; void main() { t = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }';
const FRAGMENT = `precision mediump float; varying vec2 t; uniform sampler2D a, b, c; uniform float rgb, full;
void main() {
  if (rgb > 0.5) { gl_FragColor = vec4(texture2D(a, t).rgb, 1.0); return; }
  float y = texture2D(a, t).r, u = texture2D(b, t).r - 0.502, v = texture2D(c, t).r - 0.502;
  if (full < 0.5) { y = (y - 0.0627) * 1.1644; u *= 1.1384; v *= 1.1384; }
  gl_FragColor = vec4(y + 1.402 * v, y - 0.3441 * u - 0.7141 * v, y + 1.772 * u, 1.0);
}`;

function painter(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('no WebGL');
  const prog = gl.createProgram();
  [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(([type, text]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    gl.attachShader(prog, s);
  });
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  ['a', 'b', 'c'].forEach((name, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
      .forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    gl.uniform1i(gl.getUniformLocation(prog, name), i);
  });
  const rgb = gl.getUniformLocation(prog, 'rgb'), full = gl.getUniformLocation(prog, 'full');
  const plane = (i, kind, w, h, bytes) => { gl.activeTexture(gl.TEXTURE0 + i); gl.texImage2D(gl.TEXTURE_2D, 0, kind, w, h, 0, kind, gl.UNSIGNED_BYTE, bytes); };
  return {
    draw(p) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (p.planes === 3) {
        const y = p.w * p.h, c = p.cw * p.ch;
        plane(0, gl.LUMINANCE, p.w, p.h, p.bytes.subarray(0, y));
        plane(1, gl.LUMINANCE, p.cw, p.ch, p.bytes.subarray(y, y + c));
        plane(2, gl.LUMINANCE, p.cw, p.ch, p.bytes.subarray(y + c, y + 2 * c));
      } else plane(0, gl.RGB, p.w, p.h, p.bytes);
      gl.uniform1f(rgb, p.planes === 3 ? 0 : 1);
      gl.uniform1f(full, p.full ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    free() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
  };
}

export function oldPlayer(container, listener) {
  const canvas = document.createElement('canvas');
  canvas.className = 'av-object old-video';
  canvas.style.background = '#000'; // beside the picture
  container.insertBefore(canvas, container.firstChild); // under the subtitles
  let paint = null, worker = null, audio = null, info = null;
  let gen = 0, pictures = [], sounds = [], over = false;
  let playing = false;      // asked to
  let running = false;      // the clock goes
  let from = 0, since = 0;  // the clock: at `since` it was `from` (seconds)
  let ticker = 0, frame = 0, told = 0, waits = [], suspended = false;
  let ready = null, jumped = null;   // { ok, no } being waited for
  let late = 0, drawn = 0;
  let next = 0;             // where the sound handed over ends, on Web Audio's clock
  let mutedSince = 0;

  // Web Audio's clock moves in steps on the TV (50 ms: several pictures at once,
  // of which one would be seen), so it's followed with the page's: ahead: how
  // far it's before that one, at the end of a step.
  let ahead = null, looked = 0;
  function now() {
    const t = performance.now() / 1000;
    if (!audio) return t;
    const d = audio.currentTime - t;
    if (ahead == null || d > ahead || ahead - d > 0.25) ahead = d; // (0.25: it stood still)
    else ahead -= (t - looked) * 0.001; // the two may drift apart
    looked = t;
    return t + ahead;
  }
  // What's heard lags what was handed over.
  const lag = () => (audio && (audio.outputLatency || audio.baseLatency)) || 0;
  const clock = () => (running ? from + Math.max(0, now() - since) : from);

  function silence() {
    sounds.forEach(s => { if (s.node) { s.node.onended = null; try { s.node.stop(); } catch (e) { /* not started */ } s.node.disconnect(); s.node = null; } });
  }
  function feed() {
    const t = clock();
    while (sounds.length && sounds[0].at + sounds[0].len < t - 0.3) { const s = sounds.shift(); if (s.node) s.node.disconnect(); }
    if (!running || !audio) return;
    sounds.forEach(s => {
      if (s.node || s.at > t + SOUND_AHEAD || s.at + s.len <= t) return;
      if (!s.buffer) {
        s.buffer = audio.createBuffer(s.channels.length, s.channels[0].length, s.rate);
        s.channels.forEach((c, i) => s.buffer.copyToChannel(c, i));
        s.channels = null;
      }
      s.node = audio.createBufferSource();
      s.node.buffer = s.buffer;
      s.node.connect(audio.destination);
      // One straight after the other, though the file's times are rounded.
      let when = since + s.at - from;
      if (Math.abs(when - next) < 0.03) when = next;
      next = when + s.buffer.duration;
      if (when >= now()) s.node.start(when); else s.node.start(0, Math.min(s.len, now() - when));
    });
  }
  function hold() { // the clock stops
    if (!running) return;
    from = clock();
    running = false;
    next = 0;
    silence();
  }
  function run() {
    if (running) return;
    since = now() + (audio ? 0.05 : 0);
    running = true;
    feed();
  }
  const last = list => (list.length ? list[list.length - 1] : null);
  // Seconds ready past the clock.
  function have() {
    const p = last(pictures), s = last(sounds), t = clock();
    if (p && p.at - t > 3) return p.at - t; // the sound is shorter than the video
    return Math.min(p ? p.at - t : 0, audio ? (s ? s.at + s.len - t : 0) : 1e9);
  }
  function tick() {
    if (!worker || !info) return;
    worker.postMessage({ op: 'until', at: clock() + AHEAD });
    if (!playing || suspended) return;
    if (audio && audio.state !== 'running') { // its clock stands still
      if (!mutedSince) mutedSince = Date.now();
      if (Date.now() - mutedSince < 2000) { audio.resume().catch(() => {}); return; }
      warn('old video: no sound to be had, plays without');
      hold();
      audio.close().catch(() => {});
      audio = null;
      ahead = null;
    }
    mutedSince = 0;
    const h = have();
    if (running) {
      if (over && !pictures.length && (!sounds.length || clock() >= last(sounds).at + last(sounds).len)) { hold(); playing = false; listener.onEnd(); return; }
      if (!over && h <= 0) {
        hold();
        listener.onBuffering(true);
        const t = Date.now();
        waits = waits.filter(w => t - w < SLOW_MS).concat(t);
        log('old video: waits for more at', from.toFixed(1), 's');
        if (waits.length >= SLOW_WAITS) { playing = false; listener.onError('too slow for this TV'); return; }
      }
    } else if (over || h >= ENOUGH) { run(); listener.onBuffering(false); }
    if (running) feed();
    if (Date.now() - told >= 250) { told = Date.now(); listener.onTime(api.time()); }
  }
  function show(p) {
    if (canvas.dataset.of !== p.w + 'x' + p.h) {
      canvas.dataset.of = p.w + 'x' + p.h;
      const aspect = info.aspect || p.w / p.h; // drawn at its real shape
      canvas.width = Math.max(p.w, Math.round(p.h * aspect));
      canvas.height = Math.round(canvas.width / aspect);
    }
    paint.draw(p);
    drawn++;
  }
  function draw() {
    frame = requestAnimationFrame(draw);
    if (!running) return;
    const t = clock() - lag();
    let p = null, n = 0;
    while (pictures.length && pictures[0].at <= t) { p = pictures.shift(); n++; }
    if (n > 1) late += n - 1;
    if (p) show(p);
  }

  function take(e) {
    const q = e.data;
    if (q.op === 'ready') {
      info = q.info;
      if (info.channels) {
        const Make = window.AudioContext || window.webkitAudioContext;
        try { audio = new Make({ sampleRate: info.rate, latencyHint: 'playback' }); } catch (x) { audio = new Make(); }
        audio.resume().catch(() => {});
      }
      log('old video:', info.names, info.w + 'x' + info.h, info.length ? Math.round(info.length) + 's' : 'length not known', info.channels ? info.channels + ' ch ' + info.rate + ' Hz' : info.mute ? 'sound can\'t be decoded' : 'no sound');
      if (ready) { ready.ok(); ready = null; }
    } else if (q.op === 'fail') {
      warn('old video:', q.why);
      const w = ready || jumped;
      ready = jumped = null;
      if (w) w.no(new Error(q.why)); else { hold(); playing = false; listener.onError(q.why); }
    } else if (q.gen !== gen) { /* from before a jump */ } else if (q.op === 'picture') {
      pictures.push(q);
      if (jumped) { from = Math.max(from, q.at); show(q); const j = jumped; jumped = null; j.ok(); }
    } else if (q.op === 'sound') sounds.push(q);
    else if (q.op === 'end') { over = true; if (jumped) { const j = jumped; jumped = null; j.ok(); } }
  }

  const api = {
    open(url, { display = 'fit' } = {}) {
      api.close();
      if (!paint) paint = painter(canvas);
      worker = new Worker('oldvideo/worker.js');
      worker.onmessage = take;
      worker.onerror = e => take({ data: { op: 'fail', why: e.message || 'the decoder doesn\'t start' } });
      worker.postMessage({ op: 'open', url });
      api.setDisplay(display);
    },
    setDisplay(display) { canvas.style.objectFit = display === 'stretch' ? 'fill' : 'contain'; },
    prepare() { return new Promise((ok, no) => { ready = { ok, no }; }); },
    play() {
      if (!worker) return;
      playing = true;
      if (!ticker) { ticker = setInterval(tick, TICK_MS); frame = requestAnimationFrame(draw); }
      tick();
    },
    pause() { playing = false; hold(); },
    seek(ms) {
      hold();
      from = Math.max(0, ms / 1000);
      sounds = [];
      pictures = [];
      over = false;
      waits = [];
      if (jumped) jumped.ok(); // the later one counts
      return new Promise((ok, no) => { jumped = { ok, no }; worker.postMessage({ op: 'jump', to: from, gen: ++gen }); });
    },
    time() { return Math.max(0, clock() - (running ? lag() : 0)) * 1000; },
    duration() { return info ? info.length * 1000 : 0; },
    tracks() { return { audio: info && info.channels ? [1] : [], text: [] }; },
    described() {
      if (!info) return [];
      const names = info.names.split('/');
      const list = [{ type: 'VIDEO', index: 0, language: '', codec: names[0], channels: 0, width: info.w }];
      if (info.channels) list.push({ type: 'AUDIO', index: 1, language: '', codec: names[1], channels: info.channels, width: 0 });
      return list;
    },
    selectAudio() { return false; },
    current(type) { return type === 'AUDIO' && info && info.channels ? 1 : null; },
    selectText() { return false; },
    setSubtitleDelay() {},
    suspend() { suspended = true; hold(); },
    restore() { suspended = false; },
    close() {
      if (drawn) log('old video:', drawn, 'pictures drawn,', late, 'skipped');
      clearInterval(ticker);
      cancelAnimationFrame(frame);
      ticker = 0;
      playing = running = over = suspended = false;
      silence();
      if (worker) { worker.onmessage = worker.onerror = null; worker.terminate(); worker = null; }
      if (audio) { audio.close().catch(() => {}); audio = null; }
      ahead = null;
      pictures = [];
      sounds = [];
      info = null;
      ready = jumped = null;
      from = late = drawn = 0;
      waits = [];
      gen = 0;
    },
    destroy() {
      api.close();
      if (paint) { paint.free(); paint = null; }
      canvas.remove();
    },
  };
  return api;
}
