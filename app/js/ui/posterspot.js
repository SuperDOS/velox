// Poster spotlight screensaver (Settings → Screensaver → Poster spotlight):
// one title at a time, its poster large on the left, its backdrop blurred and
// drifting behind, and beside it the title, year, genres, tagline, a little of
// the story and who made it. Every
// SHOW_MS the poster flips over to the next title. The whole layout shifts a
// little each time, so nothing sits on the same pixels for long (OLED).
import { h } from '../util/dom.js';
import { duration } from '../util/format.js';

const SHOW_MS = 25000;
const FLIP_MS = 380;
const WAIT_MS = 6000; // the longest a title's pictures may take before it's skipped
const POSTER_W = 520;
const POSTER_H = 780;

// list: titles (movies and shows) with a poster and backdrop; server: theirs.
// Returns stop().
export function startPosterSpot(root, list, server) {
  const el = h('div', 'pspot', root);
  const bgs = [h('img', 'pspot-bg', el), h('img', 'pspot-bg', el)];
  bgs.forEach(b => { b.alt = ''; });
  let front = 0;
  h('div', 'pspot-shade', el);
  const stage = h('div', 'pspot-stage', el);
  const card = h('div', 'pspot-card', stage);
  const poster = h('img', 'pspot-poster', card);
  poster.alt = '';
  const text = h('div', 'pspot-text', stage);
  const title = h('div', 'pspot-title', text);
  const meta = h('div', 'pspot-meta', text);
  const tagline = h('div', 'pspot-tagline', text);
  const summary = h('div', 'pspot-summary', text);
  const credit = h('div', 'pspot-credit', text);

  let next = Math.floor(Math.random() * list.length);
  let timer = 0;
  let stopped = false;
  let first = true;

  const load = pictureReady;

  async function step() {
    if (stopped) return;
    const brief = list[next++ % list.length];
    // The full title (tagline, story, director, genres); the list's if that fails.
    const item = (await within(server.metadata(brief.ratingKey).catch(() => null), WAIT_MS)) || brief;
    if (stopped) return;
    const posterSrc = server.image(item.thumb || brief.thumb, POSTER_W, POSTER_H);
    const bgSrc = server.image(item.art || brief.art, 1280, 720, { blur: 24 });
    const ok = await within(Promise.all([load(posterSrc), load(bgSrc)]).then(r => r[0]), WAIT_MS);
    if (stopped) return;
    if (!ok) { timer = setTimeout(step, 200); return; }
    show(item, posterSrc, bgSrc);
    timer = setTimeout(step, SHOW_MS);
  }

  function show(item, posterSrc, bgSrc) {
    // The backdrop cross-fades and drifts.
    const back = bgs[1 - front];
    back.src = bgSrc;
    back.classList.remove('kb');
    void back.offsetWidth; // restart the drift
    back.classList.add('kb', 'on');
    bgs[front].classList.remove('on');
    front = 1 - front;
    const fill = () => {
      poster.src = posterSrc;
      fillText(item);
      const dx = Math.round(Math.random() * 60 - 30), dy = Math.round(Math.random() * 40 - 20);
      stage.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    };
    if (first) {
      first = false;
      fill();
      el.classList.add('on');
      return;
    }
    // The poster turns edge-on, changes, and turns back; the words fade over.
    card.classList.add('flip-out');
    text.classList.add('out');
    setTimeout(() => {
      if (stopped) return;
      fill();
      card.classList.remove('flip-out');
      card.classList.add('flip-in');
      void card.offsetWidth;
      card.classList.remove('flip-in');
      text.classList.remove('out');
    }, FLIP_MS);
  }

  function fillText(item) {
    title.textContent = item.title || '';
    const genres = (item.Genre || []).slice(0, 2).map(g => g.tag);
    const length = item.type === 'show'
      ? (item.childCount ? item.childCount + (item.childCount === 1 ? ' season' : ' seasons') : '')
      : duration(item.duration);
    meta.textContent = [item.year, genres.join(', '), length].filter(Boolean).join('  ·  ');
    tagline.textContent = item.tagline || '';
    summary.textContent = item.summary || '';
    const dir = (item.Director || []).slice(0, 2).map(d => d.tag);
    const cast = (item.Role || []).slice(0, 3).map(r => r.tag);
    credit.textContent = dir.length ? 'Directed by ' + dir.join(' and ') : cast.length ? 'With ' + cast.join(', ') : '';
  }

  step();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (el.parentNode) el.parentNode.removeChild(el);
  };
}

// A picture loaded and decoded, so showing it doesn't stall a frame: true,
// or false when it didn't load.
export function pictureReady(src) {
  return new Promise(resolve => {
    const i = new Image();
    i.onload = () => (i.decode ? i.decode() : Promise.resolve()).then(() => resolve(true), () => resolve(true));
    i.onerror = () => resolve(false);
    i.src = src;
  });
}

// p, or false if it takes longer than ms.
export function within(p, ms) {
  return Promise.race([p, new Promise(r => setTimeout(() => r(false), ms))]);
}
