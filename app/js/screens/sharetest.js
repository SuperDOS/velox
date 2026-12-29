// Settings → About → File share test. A TEST for add-ons, not the feature: can
// the TV open a file share (SMB) by itself, fast enough, and play from it?
//
// Everything after connecting goes through the add-on questions any add-on
// would answer (manifest.json, browse, a url to play; see service/share.js),
// so what works here works for add-ons other people write. Nothing here goes
// to or from Plex.
import { h, setText, toggleClass } from '../util/dom.js';
import * as router from '../router.js';
import { showMenu, showPrompt } from '../ui/menu.js';
import { isTizen, supports4K } from '../platform/tizen.js';
import { createPlayer } from '../platform/player.js';
import { parseSubtitles } from '../player/subtitles.js';
import { stopTheme } from '../ui/themeMusic.js';
import { log, warn } from '../util/log.js';
import * as store from '../util/store.js';

const SERVICE = 'VeloxApp01.share';
const LOCAL = 'http://127.0.0.1:41819';
const MARKS = { ok: '✓', bad: '✕', note: '–', run: '…' };
const LINES = 13;
const STOPPED = {};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const limit = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(what || 'no answer'); })]);
const secs = ms => (ms / 1000).toFixed(1) + ' s';
const gb = n => (n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.round(n / 1e6) + ' MB');

function startService() {
  if (!isTizen) return Promise.resolve('by hand');
  return new Promise((resolve, reject) => {
    const guard = setTimeout(() => reject(new Error('no reply')), 8000);
    const fail = e => { clearTimeout(guard); reject(e); };
    try {
      const ctl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick', null, null, null, []);
      tizen.application.launchAppControl(ctl, SERVICE, () => {}, fail, {
        onsuccess: data => {
          clearTimeout(guard);
          const status = (data.find(d => d.key === 'status') || { value: [''] }).value[0];
          if (/^ready/.test(status)) resolve(status); else reject(new Error(status || 'no status'));
        },
        onfailure: () => fail(new Error('replied with failure')),
      });
    } catch (e) { fail(e); }
  });
}

async function ask(url, options) {
  const res = await limit(fetch(url, options), 60000);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error || 'HTTP ' + res.status);
  return json;
}

// An add-on, known only by its address.
const Addon = address => ({
  manifest: () => ask(address + '/manifest.json'),
  browse: path => ask(address + '/browse' + (path ? '?path=' + encodeURIComponent(path) : '')),
  link: url => new URL(url, address + '/').href,
});

export function ShareTestScreen() {
  const el = h('div', 'screen tvcheck');
  const stage = h('div', 'player-stage', el);
  const page = h('div', 'tvc-page', el);
  h('div', 'tvc-title', page).textContent = 'File share test';
  const list = h('div', 'tvc-list', page);
  list.style.width = '1680px'; // no code beside it here
  const hint = h('div', 'tvc-hint', page);
  const caption = h('div', 'tvc-caption', el);
  let gone = false;
  let busy = false;
  let address = '';
  let addon = null;
  let lastPath = ''; // where the last file was picked
  let lastId = '';

  const check = () => { if (gone) throw STOPPED; };

  function add(name) {
    while (list.children.length >= LINES) list.removeChild(list.firstChild);
    const row = h('div', 'tvc-row run', list);
    const mark = h('span', 'tvc-mark', row);
    h('span', 'tvc-name', row).textContent = name;
    const text = h('span', 'tvc-text', row);
    setText(mark, MARKS.run);
    return (state, t) => {
      row.className = 'tvc-row ' + state;
      setText(mark, MARKS[state]);
      setText(text, t || '');
      log('share test:', state, name, t || '');
    };
  }

  // fn returns [state, text, value]; resolves to value, or undefined when it failed.
  async function step(name, fn) {
    check();
    const set = add(name);
    try {
      const [state, text, value = true] = await fn();
      check();
      set(state, text);
      return value;
    } catch (e) {
      if (e === STOPPED || gone) throw STOPPED;
      warn('share test:', name, e);
      set('bad', String(e && e.message || e).slice(0, 90));
      return undefined;
    }
  }

  function video(on, text) {
    document.documentElement.classList.toggle('playing', on);
    toggleClass(page, 'hidden', on);
    toggleClass(caption, 'on', on);
    setText(caption, text || '');
  }

  // One task at a time; the hint says what OK does after it.
  async function task(fn) {
    if (busy) return;
    busy = true;
    setText(hint, 'Back to leave');
    try { await fn(); } catch (e) { if (e !== STOPPED) warn('share test stopped', e); }
    busy = false;
    if (!gone) setText(hint, addon ? 'OK to choose a file  ·  Back to leave' : 'OK to connect  ·  Back to leave');
  }

  async function connect() {
    // Everything but the password is kept for the next time.
    const o = store.get('shareTest', {});
    const questions = [
      ['host', 'The NAS\'s address', '192.168.1.10', true],
      ['share', 'The share\'s name', 'video', true],
      ['user', 'User name (empty: guest)', 'guest', true],
      ['password', 'Password (kept only while the test runs)', '', 'key'],
    ];
    let known = false;
    if (o.host && o.share) {
      const again = await new Promise(resolve => {
        let v = null;
        showMenu({
          title: 'Connect to', center: true, fit: true,
          items: [{ label: o.share + ' on ' + o.host + (o.user ? ' as ' + o.user : ' as guest'), run: () => { v = 'same'; } }, { label: 'Another share or user', run: () => { v = 'other'; } }],
          onClose: () => setTimeout(() => resolve(v), 0),
        });
      });
      check();
      if (!again) return;
      known = again === 'same';
    }
    for (const [name, title, placeholder, phone] of questions) {
      if (known && name !== 'password') continue;
      if (name === 'password' && !o.user) { o.password = ''; continue; }
      const v = await showPrompt({ title, value: name === 'password' ? '' : o[name] || '', placeholder, phone });
      check();
      if (v == null) return;
      o[name] = v;
    }
    o.host = o.host.replace(/^(smb:)?[\\/]+/i, '').replace(/[\\/].*$/, '');
    o.share = o.share.replace(/^[\\/]+|[\\/]+$/g, '');
    store.set('shareTest', { host: o.host, share: o.share, user: o.user });

    if (!await step('Service on the TV', async () => ['ok', await startService()])) return;
    const got = await step('Connect and log in', async () => {
      const t0 = Date.now();
      const r = await ask(LOCAL + '/connect', { method: 'POST', body: JSON.stringify(o) });
      return ['ok', [r.dialect, r.guest ? 'as guest' : '', r.signed ? 'signed' : '', 'reads of ' + Math.round(r.maxRead / 1024) + ' KB', secs(Date.now() - t0), 'Node ' + r.node].filter(Boolean).join(', '), r];
    });
    if (!got) return;
    address = got.address;
    const next = Addon(address);
    if (!await step('Answers as an add-on', async () => { const m = await next.manifest(); return [m.protocol === 1 ? 'ok' : 'bad', m.name]; })) return;
    addon = next;
    await choose('');
  }

  // Folders until a video is picked, then what that one does.
  async function choose(path) {
    for (;;) {
      const items = await step(path ? path.split('/').pop() : 'Top folder', async () => {
        const t0 = Date.now();
        const r = await addon.browse(path);
        if (r.skipped && r.skipped.length) log('share test: left out', r.skipped.slice(0, 30).join(' | '));
        const folders = r.items.filter(i => i.type === 'folder').length;
        return ['ok', folders + ' folders, ' + (r.items.length - folders) + ' videos, ' + secs(Date.now() - t0), r.items];
      });
      if (!items) return;
      const picked = await new Promise(resolve => {
        let v = null;
        showMenu({
          title: path ? path.split('/').pop() : 'Files', subtitle: items.length ? '' : 'Nothing to play here', center: true, fit: true,
          focus: Math.max(0, items.slice(0, 300).findIndex(i => i.id === lastId)),
          // The type first: a long name's end can be cut off.
          items: items.slice(0, 300).map(i => ({ label: i.type === 'folder' ? i.title + ' /' : (i.container || '?').toUpperCase() + '  ·  ' + gb(i.size || 0) + '  ·  ' + i.title, run: () => { v = i; } })),
          onClose: () => setTimeout(() => resolve(v), 0), // an item's run comes after closing
        });
      });
      check();
      if (!picked) {
        if (!path) return;
        lastId = path; // back on the folder it came out of
        path = path.split('/').slice(0, -1).join('/');
      } else if (picked.type === 'folder') path = picked.path;
      else { lastPath = path; lastId = picked.id; await tryFile(picked); return; }
    }
  }

  async function tryFile(item) {
    log('share test: file', item.container, gb(item.size));
    await step('Read speed', async () => {
      const { ways } = await ask(address + '/speed?path=' + encodeURIComponent(item.path));
      const best = Math.max(...ways.map(w => w.mbit));
      return [best >= 80 ? 'ok' : 'note', best + ' Mbit/s  (' + ways.map(w => w.way + ': ' + w.mbit + ', cpu ' + w.cpu + '%').join('; ') + ')'];
    });
    await step('What it holds', async () => ['ok', await codecs(item)]);
    for (const s of (item.subtitles || []).slice(0, 2)) {
      await step('Subtitles' + (s.lang ? ' ' + s.lang : ''), async () => {
        const text = await (await limit(fetch(addon.link(s.url)), 10000)).text();
        const n = parseSubtitles(text, s.format).length;
        return [n ? 'ok' : 'bad', n + ' lines, ' + s.format];
      });
    }
    await step('Plays (' + item.container + ')', () => play(item));
  }

  // The codecs named near the start of the file (for the log, when the TV won't play it).
  async function codecs(item) {
    const res = await limit(fetch(addon.link(item.url), { headers: { Range: 'bytes=0-262143' } }), 10000);
    const t = new TextDecoder('latin1').decode(await res.arrayBuffer());
    const avi = /strh[\s\S]{4}vids([\s\S]{4})/.exec(t);
    const names = t.match(/\b[VA]_[A-Z0-9]{2,}[A-Z0-9_/.]*|avc1|hvc1|hev1|av01|vp09|mp4a|ac-3|ec-3/g) || [];
    return [avi ? 'AVI ' + avi[1] : ''].concat([...new Set(names)]).filter(Boolean).join(', ') || 'nothing named';
  }

  // From the start, then a jump to the middle and one back; the times say if it moved.
  async function play(item) {
    let failed = '';
    stopTheme(true);
    video(true, item.title);
    const player = createPlayer(stage, { onTime() {}, onBuffering() {}, onEnd() {}, onSubtitle() {}, onError: m => { failed = m; } });
    const alive = () => { check(); if (failed) throw new Error(failed); };
    const moving = async what => {
      const from = player.time();
      const t0 = Date.now();
      while (player.time() <= from + 150) {
        alive();
        if (Date.now() - t0 > 20000) throw new Error(what + ': time stood still');
        await sleep(50);
      }
    };
    const out = [];
    try {
      let t0 = Date.now();
      // 4K mode is asked for before the TV has seen the file, and makes it refuse
      // MPEG-2 and DivX: refused, it's tried once more without.
      const load = async uhd => { player.open(addon.link(item.url), { uhd }); await limit(player.prepare(), 30000, 'did not start'); };
      try { await load(supports4K()); } catch (e) {
        check();
        if (!supports4K()) throw e;
        failed = '';
        await load(false);
        out.push('without 4K mode');
      }
      player.play();
      await moving('start');
      out.push('started in ' + secs(Date.now() - t0));
      const tracks = player.tracks();
      const length = duration();
      out.push(length ? Math.round(length / 60000) + ' min' : 'no length', tracks.audio.length + ' audio, ' + tracks.text.length + ' text');
      const until = Date.now() + 8000;
      while (Date.now() < until) { alive(); await sleep(200); }
      if (length > 60000) {
        for (const to of [length / 2, length / 4]) {
          t0 = Date.now();
          await limit(player.seek(to), 20000, out.join(', ') + ', seek failed');
          const off = Math.round((player.time() - to) / 1000);
          await moving('after a seek');
          out.push('seek ' + secs(Date.now() - t0) + (Math.abs(off) > 10 ? ', ' + off + ' s off' : ''));
          await sleep(4000);
          alive();
        }
      }
    } finally {
      player.destroy();
      video(false);
    }
    const answer = await new Promise(resolve => {
      let a = 'not answered';
      showMenu({
        title: item.title, subtitle: 'How was it?', center: true,
        items: ['Picture and sound fine', 'No picture', 'No sound', 'Stuttered', 'Wrong colours or shape'].map(label => ({ label, run: () => { a = label; } })),
        onClose: () => setTimeout(() => resolve(a), 0),
      });
    });
    const fine = /fine/.test(answer);
    return [fine ? 'ok' : answer === 'not answered' ? 'note' : 'bad', (fine ? [] : [answer]).concat(out).join(', ')];
  }

  function duration() {
    try {
      if (isTizen) return webapis.avplay.getDuration();
      const v = stage.querySelector('video');
      return v && isFinite(v.duration) ? v.duration * 1000 : 0;
    } catch (e) { return 0; }
  }

  setText(hint, 'OK to connect  ·  Back to leave');

  // Power, Home, another app: let go of the TV's video.
  const onVisibility = () => { if (document.hidden && !gone && document.documentElement.classList.contains('playing')) { leave(); router.back(); } };
  document.addEventListener('visibilitychange', onVisibility);

  function leave() {
    if (gone) return;
    gone = true;
    video(false);
  }

  return {
    el,
    name: 'sharetest',
    onKey(action) {
      if (action === 'back') { leave(); return false; }
      if (action === 'enter') task(() => (addon ? choose(lastPath) : connect()));
      return true;
    },
    destroy() {
      leave();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
