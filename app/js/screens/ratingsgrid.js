// A show's episode ratings on one page (Ratings on its page): a row per
// season, a square per episode with its score, the seasons and episodes the
// library hasn't as grey with a coloured edge (plex.tv knows them; OK offers
// Request). Beside them the episode the focus is on, and under a short show a
// line of its scores. Or as a timeline (the switch above the legend): a dot per
// episode, first to last, and how the show went through them. One source for the whole show, IMDb or TMDB: whichever knows enough.
import { h, setText, setTransform, toggleClass, fitText } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { W, H } from '../util/screen.js';
import { serverOf } from '../session.js';
import { episodeLabel } from '../util/format.js';
import { episodeTitle, spoiler, spoilerPicture, spoilerBlur } from '../ui/tile.js';
import { playItem, itemMenu, openItem } from '../nav.js';
import { missing as missingIn, listed } from '../plex/discover.js';
import { enabled as seerrEnabled } from '../plex/seerr.js';
import { requestLabel } from '../ui/request.js';
import { holdJump } from '../input.js';
import * as router from '../router.js';
import { error, log } from '../util/log.js';
import * as store from '../util/store.js';

const LABELS = 96;                    // the season names' left edge
const LEFT = LABELS + 116;            // the squares'
const TOP = 268;
const PANEL = 440;
const VIEW_W = W - LEFT - 96 - PANEL - 48;
const VIEW_H = H - TOP - 48;
const GAP = 4;
const RING = 4;                       // room around the squares for the focus
const FEW = 8;                        // up to this many seasons: the line of scores under them
const KEPT = 20;                      // shows whose page is kept, about 10 KB for the longest
const TIME_LEFT = LABELS + 40;       // the timeline's left edge
const TIME_TOP = 220;
const LOOK_MS = 8000;                 // plex.tv gets this long for what the library hasn't
const BANDS = [[9, 'r9', '9+'], [8, 'r8', '8'], [7, 'r7', '7'], [6, 'r6', '6'], [5, 'r5', '5'], [0, 'r0', '<5']];
const VIEWS = [['grid', 'Grid'], ['time', 'Timeline']];
const NAMES = { imdb: 'IMDb', themoviedb: 'TMDB' };

const clamp = (min, v, max) => Math.max(min, Math.min(max, v));
const band = v => BANDS.find(b => v >= b[0])[1];
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const text = v => (v >= 9.95 ? '10' : v.toFixed(1));
const day = iso => {
  const t = Date.parse((iso || '') + 'T12:00:00');
  return t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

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
  BANDS.slice().reverse().forEach(([, cls, name]) => { h('i', cls, legend).textContent = name; });
  const legendMissing = h('div', 'rgrid-legend-missing', el);
  h('i', '', legendMissing);
  h('span', '', legendMissing).textContent = 'Not in your library';
  setText(title, show.title || '');
  fitText(title, 60, 36);
  setText(line, 'Getting the ratings…');

  const box = (cls, left, top, width, height) => {
    const clip = h('div', 'rgrid-clip ' + cls, el);
    Object.assign(clip.style, { left: left - RING + 'px', top: top - RING + 'px', width: width + 2 * RING + 'px', height: height + 2 * RING + 'px' });
    return h('div', 'rgrid-track', clip);
  };
  const numbers = box('', LEFT, TOP - 40, VIEW_W, 28);
  const sides = box('', LABELS, TOP, LEFT - LABELS - 12, VIEW_H);
  const cells = box('', LEFT, TOP, VIEW_W, VIEW_H);
  const chart = h('div', 'rgrid-chart', el);
  const time = h('div', 'rgrid-chart rgrid-time', el);
  const views = h('div', 'rgrid-views', el);
  const tabs = VIEWS.map(v => { const t = h('b', '', views); t.textContent = v[1]; return t; });

  const panel = h('div', 'rgrid-panel', el);
  const still = h('img', 'rgrid-still', panel);
  still.alt = '';
  const head = h('div', 'rgrid-head', panel);
  const chip = h('b', '', head);
  const label = h('span', '', head);
  const name = h('div', 'rgrid-name', panel);
  const date = h('div', 'rgrid-date', panel);
  const summary = h('div', 'rgrid-summary', panel);
  const hint = h('div', 'rgrid-hint', panel);

  let alive = true;
  let rows = []; // { index, item, side, cells: column → { ep, score, el, dot }, cols: the columns that have one, in order }
  let row = 0;
  let col = 0;   // -1: the season's name
  let want = 0;  // the column ▲▼ go for
  let onViews = false; // the focus is on the switch
  let view = store.get('ratingsView', 'grid') === 'time' ? 'time' : 'grid';
  let spots = [];      // every episode, first to last: { row, col, x }
  let cellW = 0;
  let cellH = 0;
  let wide = 0;
  let viewH = VIEW_H;
  let drawn = '';      // what the squares show
  let moved = false;   // the focus isn't where the page put it any more
  let stillTimer = 0;
  let focused = null;
  let lit = null;

  // The scores the server has besides the one in its list, asked by id.
  async function ask(list) {
    const by = new Map(list.map(x => [String(x.ep.ratingKey), x]));
    const parts = [];
    for (let i = 0; i < list.length; i += 50) parts.push(list.slice(i, i + 50).map(x => x.ep.ratingKey));
    const next = async () => {
      for (let ids = parts.shift(); ids && alive; ids = parts.shift()) {
        const mc = await srv.get('/library/metadata/' + ids.join(','), { excludeElements: 'Media,Genre,Director,Writer,Role,Producer,Country,Guid,Collection,Image' }).catch(() => ({}));
        (mc.Metadata || []).forEach(m => { const x = by.get(String(m.ratingKey)); if (x) Object.assign(x.scores, scoresOf(m)); });
      }
    };
    await Promise.all([next(), next(), next()]);
  }

  // Every season: { index, item, eps: [{ ep, scores }] }, the library's and what plex.tv has besides.
  async function load() {
    const t0 = Date.now();
    const saved = restore();
    if (saved) draw(saved);
    const [leaves, kids] = await Promise.all([srv.allLeaves(show.ratingKey), srv.children(show.ratingKey)]);
    const eps = leaves.filter(e => e.type === 'episode' && e.parentIndex > 0).map(ep => ({ ep, scores: scoresOf(ep) }));
    const mine = kids.filter(s => s.type === 'season' && s.index > 0);
    const seasons = {};
    const season = (index, item) => (seasons[index] = seasons[index] || { index, item, eps: [] });
    mine.forEach(s => season(s.index, s));
    eps.forEach(x => season(x.ep.parentIndex, null).eps.push(x));
    let late = false;
    const besides = missingIn(show, mine).then(gone => Promise.all(mine.concat(gone).map(async s => {
      const has = seasons[s.index] ? seasons[s.index].eps.slice() : [];
      const [gaps, all] = await Promise.all([missingIn(s, has.map(x => x.ep)), listed(s)]);
      if (late) return;
      const known = {};
      all.forEach(e => { if (e.index != null) known[e.index] = scoresOf(e); });
      has.forEach(x => { x.scores = Object.assign({}, known[x.ep.index], x.scores); });
      if (gaps.length) season(s.index, s).eps.push(...gaps.map(ep => ({ ep, scores: known[ep.index] || {} })));
    }))).catch(e => error('ratings: plex.tv', e));
    await Promise.race([besides, new Promise(r => setTimeout(r, LOOK_MS))]);
    late = true;
    if (!alive) return;
    // plex.tv knows nearly every score; a show it doesn't know: the server, episode by episode.
    const bare = eps.filter(x => !x.scores.imdb);
    if (bare.length > eps.length * 0.2) await ask(bare);
    if (!alive) return;
    const list = Object.keys(seasons).map(Number).sort((a, b) => a - b).map(i => seasons[i]).filter(s => s.eps.length);
    draw(list);
    log('ratings of', show.title + ':', eps.length, 'episodes in', Date.now() - t0, 'ms' + (saved ? ' (shown at once, as saved)' : ''));
  }

  // The last page of this show, kept (store 'ratings:<id>'), so it's there at once the
  // next time: { t, from, s: [[season, [[number, score × 10, 1 watched + 2 missing]…]]…] }.
  const savedAs = 'ratings:' + (/[0-9a-f]{24}$/.exec(show.guid || '') || [srv.id + ':' + show.ratingKey])[0];
  function restore() {
    const kept = store.get(savedAs, null);
    if (!kept || !kept.s || !kept.s.length) return null;
    return kept.s.map(([index, eps]) => ({ index, item: null, eps: eps.map(([n, score, bits]) => ({
      ep: { type: 'episode', index: n, parentIndex: index, viewCount: bits & 1, missing: !!(bits & 2), kept: true },
      scores: { [kept.from]: score / 10 },
    })) }));
  }
  function keep(from) {
    store.set(savedAs, { t: Date.now(), from, s: rows.map(r => [r.index, r.cols.map(c => {
      const { ep, score } = r.cells[c];
      return [ep.index, Math.round(score * 10), (ep.viewCount ? 1 : 0) + (ep.missing ? 2 : 0)];
    })]) });
    // The last ones looked at only.
    store.keys('ratings:').map(k => [k, (store.get(k, null) || {}).t || 0]).sort((a, b) => b[1] - a[1]).slice(KEPT)
      .forEach(([k]) => store.set(k, undefined));
  }

  function draw(seasons) {
    if (!seasons.length) { setText(line, 'No episodes to show.'); return; }
    const all = [].concat(...seasons.map(s => s.eps));
    const count = from => all.filter(x => x.scores[from]).length;
    const from = count('imdb') && count('imdb') >= count('themoviedb') * 0.9 ? 'imdb' : 'themoviedb';
    const fresh = !seasons[0].eps[0].ep.kept;
    const next = seasons.map(s => {
      s.eps.sort((a, b) => (a.ep.index || 0) - (b.ep.index || 0));
      // By their numbers, unless those go on from the season before (or are dates);
      // one numbered far past the others comes right after them.
      const n = s.eps.length;
      const plain = s.eps[0].ep.index > 0 && s.eps[0].ep.index <= n;
      const r = { index: s.index, item: s.item, cells: {}, cols: [] };
      s.eps.forEach((x, i) => {
        const c = !plain ? i : x.ep.index <= n + 5 ? x.ep.index - 1 : r.cols[r.cols.length - 1] + 1;
        if (!r.cells[c]) { r.cells[c] = { ep: x.ep, score: x.scores[from] || 0 }; r.cols.push(c); }
      });
      return r;
    });
    // As it was kept: only what's known of each episode comes in.
    const looks = from + next.map(r => r.index + ':' + r.cols.map(c => c + ',' + text(r.cells[c].score) + (r.cells[c].ep.missing ? 'm' : ''))).join();
    if (looks === drawn) {
      rows.forEach((r, i) => { r.item = next[i].item; r.cols.forEach(c => { r.cells[c].ep = next[i].cells[c].ep; }); });
      if (!moved) begin();
      render();
      keep(from);
      return;
    }
    const was = moved && rows[row] ? { index: rows[row].index, col } : null;
    [cells, sides, numbers, chart, time].forEach(t => { t.innerHTML = ''; });
    focused = lit = null;
    drawn = looks;
    rows = next;
    wide = Math.max(...rows.map(r => r.cols[r.cols.length - 1])) + 1;
    const few = rows.length <= FEW;
    cellW = clamp(45, Math.floor(VIEW_W / wide), 132);
    cellH = Math.floor(few ? Math.min(88, 500 / rows.length) : clamp(48, VIEW_H / rows.length, 72));
    viewH = Math.floor(VIEW_H / cellH) * cellH; // whole rows only
    [cells, sides].forEach(t => { t.parentNode.style.height = viewH - GAP + 2 * RING + 'px'; });
    const size = cellW < 56 ? 20 : cellW < 90 ? 22 : 26;
    [cells, numbers].forEach(t => { t.style.fontSize = size + 'px'; });
    for (let c = 0; c < wide; c++) {
      const n = h('div', 'rgrid-number', numbers);
      Object.assign(n.style, { left: c * cellW + 'px', width: cellW - GAP + 'px' });
      n.textContent = c + 1;
    }
    const rated = [];
    let gone = 0;
    rows.forEach((r, i) => {
      const got = r.cols.map(c => r.cells[c]).filter(x => x.score);
      r.mean = got.length ? mean(got.map(x => x.score)) : 0;
      r.gone = r.cols.every(c => r.cells[c].ep.missing);
      r.side = h('div', 'rgrid-side' + (r.gone ? ' gone' : ''), sides);
      Object.assign(r.side.style, { top: i * cellH + 'px', height: cellH - GAP + 'px', lineHeight: cellH - GAP + 'px' });
      h('b', '', r.side).textContent = 'S' + r.index;
      h('span', '', r.side).textContent = r.mean ? text(r.mean) : '';
      r.cols.forEach(c => {
        const x = r.cells[c];
        const out = x.ep.missing;
        if (out) gone++;
        x.el = h('div', 'rgrid-cell ' + (x.score ? band(x.score) : 'none') + (out ? ' out' : ''), cells);
        Object.assign(x.el.style, { left: c * cellW + 'px', top: i * cellH + 'px', width: cellW - GAP + 'px', height: cellH - GAP + 'px', lineHeight: cellH - GAP - (out ? 8 : 0) + 'px' });
        x.el.textContent = x.score ? text(x.score) : '–';
      });
      rated.push(...got);
    });
    if (rated.length) {
      const best = rated.reduce((a, b) => (b.score > a.score ? b : a));
      const worst = rated.reduce((a, b) => (b.score < a.score ? b : a));
      const said = x => episodeLabel(x.ep) + ' (' + text(x.score) + ')';
      const have = rows.filter(r => !r.gone).length;
      setText(line, [NAMES[from] + ' ratings', 'Average ' + text(mean(rated.map(x => x.score))),
        best.score > worst.score ? 'Best ' + said(best) + '  ·  Lowest ' + said(worst) : '',
        have < rows.length ? have + ' of ' + rows.length + ' seasons in your library' : ''].filter(Boolean).join('  ·  '));
      toggleClass(legend, 'on', true);
    } else setText(line, 'Plex has no ratings for these episodes.');
    toggleClass(legendMissing, 'on', gone > 0);
    if (few && rated.length >= 4) drawChart(TOP + rows.length * cellH + 28);
    spots = [].concat(...rows.map((r, i) => r.cols.map(c => ({ row: i, col: c, x: r.cells[c] }))));
    drawTime(rated.map(x => x.score));
    toggleClass(views, 'on', rated.length > 0);
    if (!rated.length) { view = 'grid'; onViews = false; }

    const same = was ? rows.findIndex(r => r.index === was.index) : -1;
    if (same >= 0) {
      row = same;
      col = was.col < 0 && view === 'grid' ? -1 : nearest(rows[row]);
    } else begin();
    render();
    if (fresh) keep(from);
  }

  // From the one after the last watched.
  function begin() {
    const all = [].concat(...rows.map((r, i) => r.cols.map(c => ({ i, c, ep: r.cells[c].ep }))));
    const have = all.filter(s => !s.ep.missing);
    const seen = have.map(s => !!s.ep.viewCount).lastIndexOf(true);
    const start = have[Math.min(seen + 1, have.length - 1)] || all[0];
    row = start.i;
    col = want = start.c;
  }

  // The scores as one line, season after season, each season's average across it.
  function drawChart(top) {
    const height = Math.min(420, H - 48 - top);
    const all = [].concat(...rows.map(r => r.cols.map(c => ({ r, c, x: r.cells[c] }))));
    const scored = all.filter(p => p.x.score).map(p => p.x.score);
    const low = Math.max(0, Math.floor(Math.min(...scored)));
    const high = Math.min(10, Math.max(low + 2, Math.ceil(Math.max(...scored))));
    const one = rows.length === 1; // under their squares
    const each = one ? cellW : VIEW_W / all.length;
    const width = one ? wide * cellW : VIEW_W;
    const foot = one ? 12 : 40;
    const X = (p, i) => Math.round((one ? p.c * cellW + (cellW - GAP) / 2 : (i + 0.5) * each) * 10) / 10;
    const Y = v => Math.round((12 + (height - foot - 24) * (1 - (v - low) / (high - low))) * 10) / 10;
    const out = [];
    const step = high - low > 5 ? 2 : 1;
    for (let v = low; v <= high; v += step) out.push('<path class="grid" d="M0 ' + Y(v) + 'H' + width + '"/><text x="-16" y="' + (Y(v) + 7) + '" text-anchor="end">' + v + '</text>');
    let d = '';
    let pen = false;
    let at = 0;
    const dots = [];
    rows.forEach((r, k) => {
      const from = at * each;
      if (k) out.push('<path class="season" d="M' + from.toFixed(1) + ' 0V' + (height - foot) + '"/>');
      r.cols.forEach(c => {
        const p = { r, c, x: r.cells[c] };
        p.x.px = X(p, at);
        if (p.x.score) {
          p.x.py = Y(p.x.score);
          d += (pen ? 'L' : 'M') + p.x.px + ' ' + p.x.py;
          dots.push('<circle class="' + band(p.x.score) + '" cx="' + p.x.px + '" cy="' + p.x.py + '" r="' + (each < 14 ? 4 : 6) + '"/>');
        }
        pen = !!p.x.score;
        at++;
      });
      pen = false; // a season on its own
      if (!one) {
        const to = at * each;
        if (r.mean) out.push('<path class="mean" d="M' + (from + 6).toFixed(1) + ' ' + Y(r.mean) + 'H' + (to - 6).toFixed(1) + '"/>');
        out.push('<text x="' + ((from + to) / 2).toFixed(1) + '" y="' + (height - 8) + '" text-anchor="middle">S' + r.index + '</text>');
      }
    });
    Object.assign(chart.style, { left: LEFT + 'px', top: top + 'px', width: width + 'px', height: height + 'px' });
    chart.innerHTML = '<svg width="' + width + '" height="' + height + '">' + out.join('') + '<path class="line" d="' + d + '"/>' + dots.join('') + '</svg><i></i>';
  }

  // Every episode as a dot, season after season, and the show's course through
  // them: each point of it the scores around it, the nearest counting most.
  function drawTime(scored) {
    if (!scored.length) return;
    const width = W - TIME_LEFT - 96 - PANEL - 48;
    const height = H - 48 - TIME_TOP;
    const foot = height - 44;
    const n = spots.length;
    const each = width / n;
    const low = Math.max(0, Math.min(8, Math.floor(Math.min(...scored))));
    const high = Math.min(10, Math.max(low + 2, Math.ceil(Math.max(...scored))));
    const X = i => Math.round((i + 0.5) * each * 10) / 10;
    const Y = v => Math.round((12 + (foot - 24) * (1 - (v - low) / (high - low))) * 10) / 10;
    const out = [];
    let free = 0; // where the next season's name has room
    let at = 0;
    rows.forEach((r, k) => {
      const from = at * each;
      const to = (at += r.cols.length) * each;
      if (k % 2 === 0 && rows.length > 1) out.push('<rect x="' + from.toFixed(1) + '" y="0" width="' + (to - from).toFixed(1) + '" height="' + foot + '"/>');
      const mid = (from + to) / 2;
      if (mid - 22 < free && k) return;
      free = mid + 24;
      out.push('<text x="' + mid.toFixed(1) + '" y="' + (height - 10) + '" text-anchor="middle">S' + r.index + '</text>');
    });
    for (let v = low; v <= high; v++) out.push('<path class="grid" d="M0 ' + Y(v) + 'H' + width + '"/><text x="-16" y="' + (Y(v) + 7) + '" text-anchor="end">' + v + '</text>');
    const size = each > 24 ? 8 : each > 10 ? 6 : each > 4 ? 5 : 4;
    const known = [];
    const dots = [];
    spots.forEach(({ x }, i) => {
      x.tx = X(i);
      if (!x.score) return;
      x.ty = Y(x.score);
      known.push({ i, v: x.score });
      dots.push('<circle class="' + band(x.score) + (x.ep.missing ? ' out' : '') + '" cx="' + x.tx + '" cy="' + x.ty + '" r="' + (x.ep.missing ? size : size + 1) + '"/>');
    });
    if (known.length >= 8) {
      const near = clamp(2, n / 30, 20);
      const first = known[0].i;
      const last = known[known.length - 1].i;
      const points = 120;
      let d = '';
      for (let k = 0; k <= points; k++) {
        const i = first + (last - first) * k / points;
        let sum = 0;
        let weight = 0;
        known.forEach(p => { const w = Math.exp(-((p.i - i) * (p.i - i)) / (2 * near * near)); sum += w * p.v; weight += w; });
        if (weight > 1e-6) d += (d ? 'L' : 'M') + X(i) + ' ' + Y(sum / weight);
      }
      // Over the dots where they're a crowd, else behind them.
      dots[each > 10 ? 'unshift' : 'push']('<path class="under" d="' + d + '"/><path class="trend" d="' + d + '"/>');
    }
    Object.assign(time.style, { left: TIME_LEFT + 'px', top: TIME_TOP + 'px', width: width + 'px', height: height + 'px' });
    time.innerHTML = '<svg width="' + width + '" height="' + height + '">' + out.join('') + dots.join('') + '</svg><s style="height:' + foot + 'px"></s><i></i>';
  }

  // Scrolled no further than keeps the focus in view, with its neighbours showing.
  const shift = (i, size, view, total) => clamp(0, i * size - Math.floor(view / size / 2) * size, Math.max(0, total * size - view));

  function render() {
    const r = rows[row];
    if (!r) return;
    const x = r.cells[col];
    if (focused) toggleClass(focused, 'focus', false);
    if (lit) toggleClass(lit, 'on', false);
    focused = x ? x.el : r.side;
    lit = r.side;
    toggleClass(focused, 'focus', !onViews);
    toggleClass(lit, 'on', true);
    toggleClass(el, 'timeline', view === 'time');
    tabs.forEach((t, i) => {
      toggleClass(t, 'on', VIEWS[i][0] === view);
      toggleClass(t, 'focus', onViews && VIEWS[i][0] === view);
    });
    const dx = -shift(Math.max(0, col), cellW, VIEW_W, wide);
    const dy = -shift(row, cellH, viewH, rows.length);
    setTransform(cells, 'translate(' + dx + 'px, ' + dy + 'px)');
    setTransform(numbers, 'translateX(' + dx + 'px)');
    setTransform(sides, 'translateY(' + dy + 'px)');
    const mark = chart.querySelector('i');
    if (mark) {
      toggleClass(mark, 'on', !!(x && x.score));
      if (x && x.score) setTransform(mark, 'translate(' + (x.px - 11) + 'px, ' + (x.py - 11) + 'px)');
    }
    const [rule, ring] = [time.querySelector('s'), time.querySelector('i')];
    if (rule && x) {
      setTransform(rule, 'translateX(' + (x.tx - 1) + 'px)');
      toggleClass(ring, 'on', !!x.score);
      if (x.score) setTransform(ring, 'translate(' + (x.tx - 14) + 'px, ' + (x.ty - 14) + 'px)');
    }
    if (x) showEpisode(x); else showSeason(r);
  }

  function describe(score, what, heading, sub, about, does, thumb, blurred) {
    chip.className = score ? band(score) : 'none';
    setText(chip, score ? text(score) : '–');
    setText(label, what);
    setText(name, heading);
    setText(date, sub.filter(Boolean).join('  ·  '));
    setText(summary, about || '');
    setText(hint, does);
    // Its picture once the focus rests.
    toggleClass(still, 'on', false);
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => {
      if (!thumb) return;
      still.onload = () => toggleClass(still, 'on', true);
      still.src = srv.image(thumb, PANEL, 248, blurred ? spoilerBlur(PANEL) : undefined);
    }, 150);
  }

  const asks = () => (seerrEnabled() ? 'OK to request or open it' : 'OK to open it');
  function showEpisode({ ep, score }) {
    if (ep.kept) { describe(score, episodeLabel(ep), '', [], '', '', '', false); return; } // the rest is on its way
    describe(score, episodeLabel(ep), episodeTitle(ep), [day(ep.originallyAvailableAt), ep.missing ? 'Not in your library' : ep.viewCount ? 'Watched' : ''],
      spoiler(ep) ? '' : ep.summary, ep.missing ? asks() : 'OK to open it', ep.thumb || show.art, spoilerPicture(ep));
  }

  function showSeason(r) {
    const have = r.cols.filter(c => !r.cells[c].ep.missing).length;
    const n = r.cols.length;
    const sub = [n + (n === 1 ? ' episode' : ' episodes'), r.gone ? 'Not in your library' : have < n ? have + ' in your library' : ''];
    describe(r.mean, 'Average', 'Season ' + r.index, sub, r.item && r.item.summary, r.gone ? asks() : 'OK to open it', show.art);
    // Asked for already ("Downloading 40%"): said here.
    if (r.gone && r.item && seerrEnabled()) {
      const ask = r.asked = r.asked || requestLabel(r.item).catch(() => '');
      ask.then(said => { if (alive && said && rows[row] === r && col < 0) setText(date, sub.concat(said).filter(Boolean).join('  ·  ')); });
    }
  }

  const nearest = r => r.cols.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));

  function turn(d) {
    if (!rows[row + d]) return false;
    moved = true;
    row += d;
    if (col >= 0) col = nearest(rows[row]);
    render();
    return true;
  }

  function step(d) {
    const { cols } = rows[row];
    const i = cols.indexOf(col) + d; // the season's name is before the first
    if (i < -1 || i >= cols.length) return;
    moved = true;
    col = i < 0 ? -1 : cols[i];
    want = Math.max(0, col);
    render();
  }

  // Along the timeline; a held arrow gets through a long show in a few seconds.
  function along(d) {
    const i = spots.findIndex(s => s.row === row && s.col === col);
    const to = clamp(0, i + d * holdJump(Math.ceil(spots.length / 50)), spots.length - 1);
    if (to === i) return;
    moved = true;
    row = spots[to].row;
    col = want = spots[to].col;
    render();
  }

  function look(d) {
    const to = VIEWS[VIEWS.findIndex(v => v[0] === view) + d];
    if (!to) return;
    view = to[0];
    store.set('ratingsView', view);
    if (view === 'time' && col < 0) col = want = rows[row].cols[0]; // no season names there
    render();
  }

  load().catch(e => { error('ratings failed', e); if (alive) setText(line, 'Couldn’t get the ratings.'); });

  return {
    el,
    name: 'ratings',
    onShow() { ambience.restore(); },
    onKey(action) {
      const r = rows[row];
      if (!r) return action !== 'back';
      if (onViews) {
        switch (action) {
          case 'left': look(-1); return true;
          case 'right': look(1); return true;
          case 'enter': look(view === 'grid' ? 1 : -1); return true;
          case 'down': onViews = false; render(); return true;
          case 'up': return false; // the Home button
        }
        return action !== 'back';
      }
      const up = () => {
        if (!views.classList.contains('on')) return false;
        onViews = true;
        render();
        return true;
      };
      const known = r.cells[col] ? r.cells[col].ep : r.item;
      const item = known && !known.kept ? known : null;
      switch (action) {
        case 'left': if (view === 'time') along(-1); else step(-1); return true;
        case 'right': if (view === 'time') along(1); else step(1); return true;
        case 'down': if (view === 'grid') turn(1); return true;
        case 'up': return (view === 'grid' && turn(-1)) || up(); // ▲ at the top: the switch
        case 'enter': case 'info':
          if (!item) return true;
          if (item.missing && seerrEnabled()) itemMenu(item, { onChange: () => { r.asked = null; if (alive) render(); } }); else openItem(item);
          return true;
        case 'play': case 'playpause': if (item && item.type === 'episode' && !item.missing) playItem(item, { offset: item.viewOffset || 0 }); return true;
        case 'menu': if (item) itemMenu(item, {}); return true;
      }
      return action !== 'back';
    },
    destroy() { alive = false; clearTimeout(stillTimer); },
  };
}

export const openRatings = show => router.push(RatingsScreen(show));
