// Settings → About → Check this TV: for TVs nobody working on Velox has. Tries
// what the app needs from the TV, plays a few seconds of the library's own
// files (straight from AVPlay, with nothing reported to Plex, so no watched
// state or progress), asks what only eyes and ears can tell, and ends with a
// QR code that opens a filled-in GitHub issue. Nothing is sent by itself, and
// the report never holds titles, names, addresses or tokens.
import { h, setText, toggleClass } from '../util/dom.js';
import { VERSION } from '../config.js';
import qrcode from '../vendor/qrcode.js';
import * as router from '../router.js';
import { session } from '../session.js';
import { inject } from '../input.js';
import { showMenu } from '../ui/menu.js';
import { deviceInfo, supports4K, isTizen } from '../platform/tizen.js';
import { createPlayer } from '../platform/player.js';
import { previewState } from '../platform/preview.js';
import { openPhoneText } from '../ui/phonetext.js';
import { checkYoutubePage } from '../ui/youtube.js';
import { stopTheme } from '../ui/themeMusic.js';
import { nativeSortStable } from '../util/compat.js';
import { log, recentErrors, warn } from '../util/log.js';
import * as store from '../util/store.js';
import { uuid } from '../util/format.js';

const ISSUES = 'https://github.com/SuperDOS/velox/issues/new';
const CLIP_S = 7;
const MARKS = { ok: '✓', bad: '✕', note: '–', run: '…' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const limit = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(what || 'no answer'); })]);
const short = e => String(e && e.message || e).replace(/\S*:\/\/\S*/g, '(address)').slice(0, 60);
const STOPPED = {};

// --- What the browser can do --------------------------------------------------

function webgl() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl');
  if (!gl) return 'no WebGL';
  const size = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const lose = gl.getExtension('WEBGL_lose_context');
  if (lose) lose.loseContext();
  return size >= 4096 ? '' : 'textures ' + size;
}

// The startup animations draw in a worker (opening.js).
function workerCanvas() {
  if (!HTMLCanvasElement.prototype.transferControlToOffscreen) return Promise.resolve(false);
  const src = "onmessage=function(e){try{var c=e.data.getContext('2d');c.fillRect(0,0,1,1);postMessage(!!self.requestAnimationFrame)}catch(x){postMessage(false)}}";
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const w = new Worker(url);
  const done = new Promise((resolve, reject) => { w.onmessage = e => resolve(e.data); w.onerror = () => reject(new Error('worker failed')); });
  const off = document.createElement('canvas').transferControlToOffscreen();
  w.postMessage(off, [off]);
  const end = () => { w.terminate(); URL.revokeObjectURL(url); };
  return limit(done, 4000).then(v => { end(); return v; }, () => { end(); return false; });
}

function storage() {
  try {
    localStorage.setItem('ss.check', 'x');
    const ok = localStorage.getItem('ss.check') === 'x';
    localStorage.removeItem('ss.check');
    return ok;
  } catch (e) { return false; }
}

// Things Velox works without or fills in itself: noted, not failures.
function missing() {
  const out = [];
  const css = (k, v) => window.CSS && CSS.supports(k, v);
  if (!nativeSortStable) out.push('stable sort');
  if (!(window.Intl && Intl.DisplayNames)) out.push('DisplayNames');
  if (!window.createImageBitmap) out.push('createImageBitmap');
  if (!window.ResizeObserver) out.push('ResizeObserver');
  if (!window.AbortController) out.push('AbortController');
  if (!css('-webkit-line-clamp', '2')) out.push('line-clamp');
  if (!css('-webkit-mask-image', 'linear-gradient(#000, transparent)')) out.push('mask');
  return out;
}

// --- Speed ---------------------------------------------------------------------

async function frames(work) {
  const d = [];
  let last = performance.now();
  let on = true;
  const tick = now => { d.push(now - last); last = now; if (on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await work();
  on = false;
  if (d.length < 5) return null;
  const sum = d.reduce((a, b) => a + b, 0);
  d.sort((a, b) => a - b);
  return { fps: Math.round(d.length * 1000 / sum), p95: Math.round(d[Math.floor(d.length * 0.95)]), max: Math.round(d[d.length - 1]) };
}

// --- Clips from the library ------------------------------------------------------

const AUDIO = { aac: 1, ac3: 1, eac3: 1, mp3: 1, flac: 1, opus: 1 };
const NAMES = { h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2', vc1: 'VC-1' };

// One file for each kind of video found among the newest films and episodes,
// then one that Plex converts.
async function findClips(server) {
  const sections = await server.sections();
  const lists = [];
  for (const type of ['movie', 'show']) {
    for (const s of sections.filter(x => x.type === type).slice(0, 2)) {
      const kind = type === 'movie' ? 1 : 4;
      const ask = query => server.items(s.key, 0, 200, { sort: 'addedAt:desc', type: kind, query }).then(r => r.items, () => []);
      if (type === 'movie') lists.push((await ask({ hdr: 1 })).map(m => ({ m, hdr: true })));
      lists.push((await ask(null)).map(m => ({ m, hdr: false })));
    }
  }
  const found = new Map();
  let plain = null;
  [].concat(...lists).forEach(({ m, hdr }) => {
    const media = (m.Media || [])[0];
    const part = media && (media.Part || [])[0];
    if (!part || !part.key || !AUDIO[media.audioCodec] || !NAMES[media.videoCodec] || (m.duration || 0) < 300000) return;
    const uhd = media.videoResolution === '4k';
    const label = NAMES[media.videoCodec] + (uhd ? ' 4K' : '') + (hdr ? ' HDR' : '');
    if (!found.has(label)) {
      found.set(label, { label, detail: media.audioCodec + ' ' + (part.container || media.container || ''), m, part, uhd, aspect: 0 });
    }
    if (!plain && media.videoCodec === 'h264') plain = m;
  });
  // The ones most worth knowing first; six at most.
  const order = ['H.264', 'HEVC', 'HEVC 4K', 'HEVC 4K HDR', 'HEVC HDR', 'AV1'];
  const rank = l => (order.indexOf(l) < 0 ? 99 : order.indexOf(l));
  const clips = [...found.values()].sort((a, b) => rank(a.label) - rank(b.label)).slice(0, 6);
  const conv = plain || (clips[0] && clips[0].m);
  if (conv) clips.push({ label: 'Converted by Plex', detail: 'HLS', m: conv, convert: true });
  return clips;
}

// Plays one clip: { ok, text }. Times moving is what can be measured.
async function playClip(clip, stage, check) {
  const server = session.server;
  const id = uuid();
  let failed = '';
  const player = createPlayer(stage, { onTime() {}, onBuffering() {}, onEnd() {}, onSubtitle() {}, onError: m => { failed = m; } });
  const alive = () => { check(); if (failed) throw new Error(failed); };
  const moved = async (seconds, from) => {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) { alive(); await sleep(200); }
    return player.time() - from;
  };
  const t0 = Date.now();
  try {
    let url;
    const at = clip.convert ? 0 : Math.min(120000, clip.m.duration / 3);
    if (clip.convert) {
      url = server.transcodeUrl(clip.m, { session: id, maxBitrate: 4000, resolution: '1280x720' });
      await server.transcodeDecision(url);
    } else url = server.url(clip.part.key);
    alive();
    player.open(url, { uhd: clip.uhd && supports4K() });
    await limit(player.prepare(), 25000, 'did not start');
    alive();
    if (at) await limit(player.seek(at), 15000, 'seek failed');
    player.play();
    const began = Date.now();
    let start = player.time();
    while (player.time() <= start + 150) { // buffering first
      alive();
      if (Date.now() - began > 20000) throw new Error('time stood still');
      await sleep(100);
    }
    const startMs = Date.now() - t0;
    start = player.time();
    const got = await moved(CLIP_S, start);
    if (got < CLIP_S * 1000 * 0.7) return { ok: false, text: 'played ' + (got / 1000).toFixed(1) + ' of ' + CLIP_S + ' s' };
    if (!clip.convert) {
      const to = player.time() + 60000;
      await limit(player.seek(to), 15000, 'seek failed');
      const on = await moved(3, to);
      if (on < -5000 || on > 15000) return { ok: false, text: 'seek landed ' + Math.round(on / 1000) + ' s off' };
    }
    return { ok: true, text: 'started in ' + (startMs / 1000).toFixed(1) + ' s' };
  } catch (e) {
    if (e === STOPPED) throw e;
    return { ok: false, text: short(e) };
  } finally {
    player.destroy();
    if (clip.convert) server.stopTranscode(id);
  }
}

// --- The page ----------------------------------------------------------------------

export function TvCheckScreen() {
  const el = h('div', 'screen tvcheck');
  const stage = h('div', 'player-stage', el);
  const page = h('div', 'tvc-page', el);
  h('div', 'tvc-title', page).textContent = 'Check this TV';
  const intro = h('div', 'tvc-intro', page);
  const list = h('div', 'tvc-list', page);
  const end = h('div', 'tvc-end', page);
  const hint = h('div', 'tvc-hint', page);
  const caption = h('div', 'tvc-caption', el);
  const results = []; // { name, state, text }
  let state = 'ready'; // ready, running, done
  let gone = false;
  let asked = null; // rejects the open question when leaving

  setText(intro, 'Tries what Velox needs from the TV, then plays a few short clips from your library, with sound, and asks how each one looked. '
    + 'It takes about two minutes, and nothing is marked as watched.\n\n'
    + 'At the end you can send the result with your phone. It says which TV this is and what worked: no titles, names or addresses.');
  setText(hint, 'OK to start  ·  Back to leave');

  const check = () => { if (gone) throw STOPPED; };

  function add(name) {
    const row = h('div', 'tvc-row', list);
    const mark = h('span', 'tvc-mark', row);
    h('span', 'tvc-name', row).textContent = name;
    const text = h('span', 'tvc-text', row);
    const r = { name, state: 'run', text: '' };
    results.push(r);
    const draw = () => { row.className = 'tvc-row ' + r.state; setText(mark, MARKS[r.state]); setText(text, r.text); };
    draw();
    return (st, t, quiet) => {
      r.state = st; r.text = t || ''; draw();
      if (!quiet) log('tv check:', st, name, r.text);
    };
  }

  // fn returns [state, text]; a throw is a failure.
  async function step(name, fn) {
    check();
    const set = add(name);
    try { const [st, t] = await fn(); set(st, t); } catch (e) {
      if (e === STOPPED) throw e;
      warn('tv check:', name, e);
      set('bad', short(e));
    }
    check();
  }

  function ask(title) {
    return new Promise((resolve, reject) => {
      let answer = 'not answered';
      const pick = a => ({ label: a, run: () => { answer = a; } });
      asked = () => reject(STOPPED);
      showMenu({
        title, subtitle: 'How was it?', center: true,
        items: [pick('Picture and sound fine'), pick('No picture'), pick('No sound'), pick('Stuttered'), pick('Wrong colours or shape')],
        // An item's run comes after the menu has closed.
        onClose: () => setTimeout(() => { asked = null; resolve(answer); }, 0),
      });
    });
  }

  function video(on, text) {
    document.documentElement.classList.toggle('playing', on);
    toggleClass(page, 'hidden', on);
    toggleClass(caption, 'on', on);
    setText(caption, text || '');
  }

  async function run() {
    state = 'running';
    intro.style.display = 'none';
    setText(hint, 'Please leave the remote alone until it asks  ·  Back stops it');
    stopTheme(true);

    await step('Screen', async () => {
      const zoom = window.visualViewport ? visualViewport.scale : 1;
      const good = zoom > 0.99 && (!isTizen || screen.width === 1920);
      return [good ? 'ok' : 'bad', screen.width + '×' + screen.height + (zoom > 0.99 ? '' : ', shrunk to ' + zoom.toFixed(2)) + (supports4K() ? ', 4K panel' : '')];
    });
    await step('Browser', async () => {
      const gl = webgl();
      const bad = [gl, storage() ? '' : 'storage'].filter(Boolean);
      const lacks = missing();
      return [bad.length ? 'bad' : 'ok', bad.concat(lacks.length ? 'without ' + lacks.join(', ') : []).join('; ')];
    });
    await step('Startup animations', async () => (await workerCanvas() ? ['ok', ''] : ['bad', 'no canvas in a worker']));
    await step('Moving around', async () => {
      // This page standing still first: the most the TV shows now (50 or 60 a second).
      const still = await frames(() => sleep(1500));
      const r = await movement();
      return r ? [r.fps >= 40 ? 'ok' : 'note', r.fps + ' of ' + Math.max(r.fps, still ? still.fps : 0) + ' fps, slowest 5% ' + r.p95 + ' ms, worst ' + r.max + ' ms'] : ['note', 'not measured'];
    });
    await step('Home bar tiles', async () => { const s = previewState(); return [s === 'ok' ? 'ok' : s === 'not accepted' ? 'bad' : 'note', s]; });
    await step('Typing on a phone', async () => {
      const p = await limit(openPhoneText({ title: 'Velox' }), 12000);
      p.close();
      return ['ok', ''];
    });
    await step('Recap player', async () => { await limit(checkYoutubePage(), 12000); return ['ok', '']; });

    let clips = [];
    await step('Finding clips', async () => {
      clips = await limit(findClips(session.server), 45000);
      return [clips.length ? 'ok' : 'note', clips.length ? clips.length + ' to play' : 'no suitable files'];
    });
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const name = c.label + ' (' + c.detail.trim() + ')';
      await step(name, async () => {
        video(true, 'Clip ' + (i + 1) + ' of ' + clips.length + '  ·  ' + c.label);
        let r;
        try { r = await playClip(c, stage, check); } finally { video(false); }
        if (!r.ok) return ['bad', r.text];
        const a = await ask(c.label);
        const fine = /fine/.test(a);
        return [fine ? 'ok' : a === 'not answered' ? 'note' : 'bad', (fine ? '' : a + ', ') + r.text];
      });
    }
    finish();
  }

  // Home is where speed matters: shown and stepped through while measured,
  // the keys going the remote's own way.
  async function movement() {
    const home = document.querySelector('.home');
    const back = router.top();
    if (!home || !back || back.el !== el) return null;
    const keys = 'down,right,right,right,right,right,right,down,right,right,right,down,down,up,up,up,left,left,left,up'.split(',');
    const drive = router.borrowFirst();
    if (!drive) return null;
    try {
      await sleep(1200);
      return await frames(async () => {
        for (const k of keys) { check(); inject(k); await sleep(220); }
        await sleep(400);
      });
    } finally { drive.giveBack(); }
  }

  function report() {
    const d = deviceInfo();
    // Samsung's has no "Chrome/": "(KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36".
    const chrome = /(?:Chrome\/|Gecko\) )(\d+)\./.exec(navigator.userAgent);
    const tv = d.model + ', Tizen ' + (d.version || '?') + ', Chrome ' + (chrome ? chrome[1] : '?');
    const lines = results.map(r => ({ ok: 'ok', bad: 'BAD', note: 'note', run: 'stopped' })[r.state] + ' ' + r.name + (r.text ? ': ' + r.text : ''));
    const errs = recentErrors();
    if (errs.length) lines.push('Errors:', ...errs);
    return { title: 'TV check: ' + d.model + ', Tizen ' + (d.version || '?'), body: ['Velox ' + VERSION + ' on ' + tv, '```', ...lines, '```', 'Anything else that looked wrong:', ''].join('\n') };
  }

  // Kept, so leaving the page (or Velox) doesn't lose the code: it's there the
  // next time the page opens, until another run or another version.
  function finish() {
    const r = report();
    store.set('tvCheck', { version: VERSION, report: r, results });
    log('tv check: finished');
    showEnd(r);
  }

  function showEnd(r) {
    state = 'done';
    const bad = results.filter(x => x.state === 'bad').length;
    setText(hint, 'OK runs it again  ·  Back to leave');
    // A code can only hold so much: the errors go first, then the end of the list.
    let body = r.body;
    let code = null;
    while (!code) {
      const url = ISSUES + '?title=' + encodeURIComponent(r.title) + '&body=' + encodeURIComponent(body);
      try {
        if (url.length > 1900) throw new Error('long');
        code = qrcode(0, 'L');
        code.addData(url);
        code.make();
      } catch (e) {
        code = null;
        if (body.length < 100) break;
        body = body.slice(0, body.length - 60);
      }
    }
    h('div', 'tvc-sum', end).textContent = bad ? bad + (bad === 1 ? ' thing' : ' things') + ' didn\'t work' : 'Everything worked';
    if (code) h('div', 'tvc-qr', end).innerHTML = code.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    h('div', 'tvc-send', end).textContent = 'Scan it to send this to Velox on GitHub. You can read and change it before you post it (needs a GitHub account), or take a photo of this screen instead.';
  }

  function start() {
    results.length = 0;
    list.innerHTML = '';
    end.innerHTML = '';
    run().catch(e => {
      if (e === STOPPED) return;
      warn('tv check stopped', e);
      finish();
    });
  }

  const last = store.get('tvCheck');
  if (last && last.version === VERSION && last.report) {
    intro.style.display = 'none';
    last.results.forEach(r => add(r.name)(r.state, r.text, true));
    showEnd(last.report);
  }

  // Power, Home, another app: the clip must let go of the TV's video.
  const onVisibility = () => { if (document.hidden && state === 'running' && !gone) { leave(); router.back(); } };
  document.addEventListener('visibilitychange', onVisibility);

  function leave() {
    gone = true;
    if (asked) { const no = asked; asked = null; router.setModal(null); document.querySelectorAll('.menu-overlay').forEach(m => m.parentNode.removeChild(m)); no(); }
    video(false);
  }

  return {
    el,
    name: 'tvcheck',
    onKey(action) {
      if (action === 'back') { leave(); return false; }
      if (action === 'enter' && state !== 'running') start();
      return true;
    },
    destroy() {
      leave();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
