// Poster spotlight's Pan look (Settings → Screensaver → Poster spotlight →
// Look; Spotlight itself is ui/posterspot.js): a poster so close it fills
// the screen, panning slowly across it like a documentary, then pulling back
// to the whole poster beside its title, before the next. Takes the titles
// (with a poster and a backdrop) and their server; returns stop().
import { h } from '../util/dom.js';
import { W, H, SCALE } from '../util/screen.js';
import { pictureReady, within } from './posterspot.js';

const WAIT_MS = 6000;
const rnd = (a, b) => a + Math.random() * (b - a);

// Titles one after another, each with its pictures ready (or skipped).
function feeder(list, server, pictures) {
  let next = Math.floor(Math.random() * list.length);
  return async function take(meta) {
    for (let tries = 0; tries < 8; tries++) {
      let item = list[next++ % list.length];
      if (meta) item = (await within(server.metadata(item.ratingKey).catch(() => null), WAIT_MS)) || item;
      const srcs = pictures(item);
      const ok = await within(Promise.all(srcs.map(pictureReady)).then(r => r.every(Boolean)), WAIT_MS);
      if (ok) return { item, srcs };
    }
    return null;
  };
}

// --- Pan ---

const PAN_W = 1440, PAN_H = 2160; // the poster's picture, large enough to fill the screen close up
const PAN_MS = 13000;
const PULL_MS = 2600;
const HOLD_MS = 7000;
const FIT = 960 / SCALE / PAN_H; // pulled back: 960 px high, whatever the interface size
const FIT_X = 200 / SCALE, FIT_Y = 60 / SCALE;

export function startPan(root, list, server) {
  const el = h('div', 'pone pone-pan', root);
  const bg = h('img', 'pan-bg', el);
  bg.alt = '';
  h('div', 'pspot-shade', el);
  const img = h('img', 'pan-img', el);
  img.alt = '';
  const text = h('div', 'pan-text', el);
  const title = h('div', 'pspot-title', text);
  const meta = h('div', 'pspot-meta', text);
  const tagline = h('div', 'pspot-tagline', text);
  const take = feeder(list, server, item => [server.image(item.thumb, PAN_W, PAN_H), server.image(item.art, 1280, 720, { blur: 24 })]);
  let stopped = false;
  const timers = [];
  const later = (fn, ms) => timers.push(setTimeout(() => { if (!stopped) fn(); }, ms));
  const place = (x, y, s, ms, ease) => {
    img.style.transition = ms ? 'transform ' + ms + 'ms ' + (ease || 'ease-in-out') + ', opacity 900ms ease' : 'opacity 900ms ease';
    img.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px) scale(' + s.toFixed(4) + ')';
  };
  // A random close view: scale s, the picture covering the whole screen.
  const close = (s, yFrom, yTo) => [rnd(W - PAN_W * s, 0), (H - PAN_H * s) * rnd(yFrom, yTo), s];

  async function next() {
    if (stopped) return;
    const got = await take(true);
    if (stopped) return;
    if (!got) { later(next, 3000); return; }
    const { item, srcs } = got;
    el.classList.remove('wide');
    img.style.opacity = '0';
    later(() => {
      img.src = srcs[0];
      bg.src = srcs[1];
      title.textContent = item.title || '';
      meta.textContent = [item.year, (item.Genre || []).slice(0, 2).map(g => g.tag).join(', ')].filter(Boolean).join('  ·  ');
      tagline.textContent = item.tagline || '';
      // From high up to low down, or the other way, across the picture.
      const s = rnd(1.45, 1.9) / SCALE;
      const down = Math.random() < 0.6;
      const a = close(s, down ? 0 : 0.6, down ? 0.4 : 1), b = close(s * rnd(0.92, 1.08), down ? 0.6 : 0, down ? 1 : 0.4);
      place(a[0], a[1], a[2], 0);
      void img.offsetWidth;
      img.style.opacity = '1';
      el.classList.add('on');
      place(b[0], b[1], b[2], PAN_MS);
      later(() => {
        place(FIT_X + rnd(-20, 20), FIT_Y + rnd(-10, 10), FIT, PULL_MS, 'cubic-bezier(0.4, 0, 0.2, 1)');
        el.classList.add('wide');
      }, PAN_MS);
      later(next, PAN_MS + PULL_MS + HOLD_MS);
    }, 900);
  }

  next();
  return () => {
    stopped = true;
    timers.forEach(clearTimeout);
    if (el.parentNode) el.parentNode.removeChild(el);
  };
}
