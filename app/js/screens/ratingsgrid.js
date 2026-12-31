// A show's episode ratings on one page (Ratings on its page): a column per
// season, a square per episode with its score, and beside them the episode the
// focus is on. The scores are the Plex server's own, IMDb's or TMDB's: one of
// them for the whole show, whichever knows enough of it.
import { h, setText, setTransform, toggleClass, fitText } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { W, H } from '../util/screen.js';
import { serverOf } from '../session.js';
import { episodeLabel } from '../util/format.js';
import { episodeTitle, spoiler, spoilerPicture, spoilerBlur } from '../ui/tile.js';
import { playItem, itemMenu, openItem } from '../nav.js';
import * as router from '../router.js';
import { error } from '../util/log.js';

const CELL_W = 82;  // a square and the gap after it
const CELL_H = 52;
const LEFT = 96 + 56;      // beside the episode numbers
const TOP = 300;           // under the season numbers
const VIEW_W = W - LEFT - 96 - 480 - 64; // beside the episode's panel
const VIEW_H = Math.floor((H - TOP - 48) / CELL_H) * CELL_H;
const BANDS = [[9, 'r9', '9+'], [8, 'r8', '8'], [7, 'r7', '7'], [6, 'r6', '6'], [5, 'r5', '5'], [0, 'r0', 'Under 5']];
const NAMES = { imdb: 'IMDb', themoviedb: 'TMDB' };

const band = v => BANDS.find(b => v >= b[0])[1];
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;

// The scores an episode has: { imdb, themoviedb }.
function scoresOf(ep) {
  const out = {};
  const take = (image, value) => {
    const from = String(image || '').split(':')[0];
    if (NAMES[from] && Number(value) > 0) out[from] = Number(value);
  };
  take(ep.audienceRatingImage, ep.audienceRating);
  (ep.Rating || []).forEach(r => take(r.image, r.value));
  return out;
}

export function RatingsScreen(show) {
  const el = h('div', 'screen rgrid');
  const srv = serverOf(show);
  const ambience = useAmbience(show.UltraBlurColors);
  const title = h('h1', 'rgrid-title', el);
  const line = h('div', 'rgrid-line', el);
  const legend = h('div', 'rgrid-legend', el);
  BANDS.slice().reverse().forEach(([, cls, name]) => { h('i', cls, legend); h('span', '', legend).textContent = name; });
  setText(title, show.title || '');
  fitText(title, 60, 36);
  setText(line, 'Getting the ratings…');

  const box = (cls, left, top, width, height) => {
    const clip = h('div', 'rgrid-clip ' + cls, el);
    Object.assign(clip.style, { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    return h('div', 'rgrid-track', clip);
  };
  // 6 px around the squares, for the ring of the one with the focus.
  const heads = box('rgrid-heads', LEFT - 6, TOP - 76, VIEW_W + 12, 68);
  const sides = box('rgrid-sides', 96 - 6, TOP - 6, 56, VIEW_H + 12);
  const cells = box('rgrid-cells', LEFT - 6, TOP - 6, VIEW_W + 12, VIEW_H + 12);

  const panel = h('div', 'rgrid-panel', el);
  const still = h('img', 'rgrid-still', panel);
  still.alt = '';
  const label = h('div', 'rgrid-label', panel);
  const name = h('div', 'rgrid-name', panel);
  const date = h('div', 'rgrid-date', panel);
  const summary = h('div', 'rgrid-summary', panel);

  let alive = true;
  let seasons = []; // { index, eps: row → { ep, el, score }, rows: the rows that have one, in order }
  let tall = 0;
  let col = 0;
  let row = 0;
  let stillTimer = 0;

  const at = () => seasons[col] && seasons[col].eps[row];

  // Every episode with its scores: the list has one score each, the episodes asked by id have all.
  async function load() {
    const eps = (await srv.allLeaves(show.ratingKey)).filter(e => e.type === 'episode' && e.parentIndex > 0);
    const scores = {};
    eps.forEach(e => { scores[e.ratingKey] = scoresOf(e); });
    const parts = [];
    for (let i = 0; i < eps.length; i += 50) parts.push(eps.slice(i, i + 50).map(e => e.ratingKey));
    const next = async () => {
      for (let ids = parts.shift(); ids && alive; ids = parts.shift()) {
        const mc = await srv.get('/library/metadata/' + ids.join(','), { excludeElements: 'Media,Genre,Director,Writer,Role,Producer,Country,Guid,Collection,Image' }).catch(() => ({}));
        (mc.Metadata || []).forEach(m => Object.assign(scores[m.ratingKey] || {}, scoresOf(m)));
      }
    };
    await Promise.all([next(), next(), next()]);
    if (alive) draw(eps, scores);
  }

  function draw(eps, scores) {
    const count = from => eps.filter(e => scores[e.ratingKey][from]).length;
    const imdb = count('imdb');
    const tmdb = count('themoviedb');
    const from = imdb && imdb >= tmdb * 0.9 ? 'imdb' : 'themoviedb';
    const by = {};
    eps.forEach(e => { (by[e.parentIndex] = by[e.parentIndex] || []).push(e); });
    seasons = Object.keys(by).map(Number).sort((a, b) => a - b).map(index => {
      const list = by[index];
      // By their numbers, unless those go on from the season before (or are dates).
      const own = list.every(e => e.index > 0) && Math.max(...list.map(e => e.index)) <= list.length * 2 + 10;
      const s = { index, eps: {}, rows: [] };
      list.forEach((ep, i) => {
        const r = own ? ep.index - 1 : i;
        if (!s.eps[r]) { s.eps[r] = { ep, score: scores[ep.ratingKey][from] || 0 }; s.rows.push(r); }
      });
      s.rows.sort((a, b) => a - b);
      return s;
    });
    if (!seasons.length) { setText(line, 'No episodes to show.'); return; }
    tall = Math.max(...seasons.map(s => s.rows[s.rows.length - 1])) + 1;
    const rated = [];
    seasons.forEach((s, c) => {
      const got = s.rows.map(r => s.eps[r]).filter(x => x.score);
      const head = h('div', 'rgrid-head', heads);
      head.style.left = c * CELL_W + 'px';
      h('b', '', head).textContent = 'S' + s.index;
      h('span', '', head).textContent = got.length ? mean(got.map(x => x.score)).toFixed(1) : '';
      s.head = head;
      s.rows.forEach(r => {
        const x = s.eps[r];
        x.el = h('div', 'rgrid-cell ' + (x.score ? band(x.score) : 'none'), cells);
        x.el.style.left = c * CELL_W + 'px';
        x.el.style.top = r * CELL_H + 'px';
        x.el.textContent = x.score ? x.score.toFixed(1) : '–';
      });
      rated.push(...got);
    });
    for (let r = 0; r < tall; r++) {
      const n = h('div', 'rgrid-side', sides);
      n.style.top = r * CELL_H + 'px';
      n.textContent = r + 1;
    }
    if (rated.length) {
      const best = rated.reduce((a, b) => (b.score > a.score ? b : a));
      const worst = rated.reduce((a, b) => (b.score < a.score ? b : a));
      const said = x => episodeLabel(x.ep) + ' (' + x.score.toFixed(1) + ')';
      setText(line, [NAMES[from] + ' ratings', 'Average ' + mean(rated.map(x => x.score)).toFixed(1),
        best.score > worst.score ? 'Best ' + said(best) + '  ·  Lowest ' + said(worst) : ''].filter(Boolean).join('  ·  '));
      toggleClass(legend, 'on', true);
    } else setText(line, 'The Plex server has no ratings for these episodes.');
    row = seasons[0].rows[0];
    render();
  }

  // Scrolled no further than keeps the focus in view, with the next one showing.
  const shift = (i, size, view, total) => Math.max(0, Math.min(total * size - view, i * size - Math.floor(view / size / 2) * size));

  let focused = null;
  let head = null;
  function render() {
    const x = at();
    if (!x) return;
    if (focused) toggleClass(focused, 'focus', false);
    if (head) toggleClass(head, 'on', false);
    focused = x.el;
    head = seasons[col].head;
    toggleClass(focused, 'focus', true);
    toggleClass(head, 'on', true);
    const dx = -shift(col, CELL_W, VIEW_W, seasons.length);
    const dy = -shift(row, CELL_H, VIEW_H, tall);
    setTransform(cells, 'translate(' + dx + 'px, ' + dy + 'px)');
    setTransform(heads, 'translateX(' + dx + 'px)');
    setTransform(sides, 'translateY(' + dy + 'px)');
    const ep = x.ep;
    setText(label, episodeLabel(ep));
    setText(name, episodeTitle(ep));
    const t = Date.parse((ep.originallyAvailableAt || '') + 'T12:00:00');
    setText(date, [t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', ep.viewCount ? 'Watched' : ''].filter(Boolean).join('  ·  '));
    setText(summary, spoiler(ep) ? '' : ep.summary || '');
    // Its picture once the focus rests.
    toggleClass(still, 'on', false);
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => {
      if (!ep.thumb) return;
      still.onload = () => toggleClass(still, 'on', true);
      still.src = srv.image(ep.thumb, 480, 270, spoilerPicture(ep) ? spoilerBlur(480) : undefined);
    }, 150);
  }

  function step(d) {
    const { rows } = seasons[col];
    const next = rows[rows.indexOf(row) + d];
    if (next == null) return false;
    row = next;
    render();
    return true;
  }

  // The same episode number in the season beside it, or the nearest it has.
  function turn(d) {
    const s = seasons[col + d];
    if (!s) return;
    col += d;
    row = s.rows.reduce((a, b) => (Math.abs(b - row) < Math.abs(a - row) ? b : a));
    render();
  }

  load().catch(e => { error('ratings failed', e); if (alive) setText(line, 'Couldn’t get the ratings.'); });

  return {
    el,
    name: 'ratings',
    onShow() { ambience.restore(); },
    onKey(action) {
      const x = at();
      if (!x) return action !== 'back';
      switch (action) {
        case 'left': turn(-1); return true;
        case 'right': turn(1); return true;
        case 'down': step(1); return true;
        case 'up': return step(-1); // ▲ at the top: the Home button
        case 'enter': case 'info': openItem(x.ep); return true;
        case 'play': case 'playpause': playItem(x.ep, { offset: x.ep.viewOffset || 0 }); return true;
        case 'menu': itemMenu(x.ep, {}); return true;
      }
      return action !== 'back';
    },
    destroy() { alive = false; clearTimeout(stillTimer); },
  };
}

export const openRatings = show => router.push(RatingsScreen(show));
