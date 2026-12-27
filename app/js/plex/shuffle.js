// Home's Shuffle button: what it plays is picked in Settings → Home →
// Shuffle, any mix of movies (all, unwatched, or genres), TV shows (episodes
// of all of them, unwatched ones, or of picked shows), playlists and
// collections. Kept in the homeShuffle setting as { from: [[kind, key, title]] }:
//   movies all | movies unwatched | genre <title>
//   shows all | shows unwatched | show <ratingKey>
//   playlist <ratingKey> | collection <ratingKey>
import { session } from '../session.js';
import { pref, setPref } from '../util/prefs.js';
import { topBar } from '../util/topbar.js';
import { warn } from '../util/log.js';

const UNWATCHED = ['movies', 'unwatched', ''];
const EACH = 60;       // at most this many from each pick...
const MOST = 300;      // ...and in all
const SOME_SHOWS = 12; // "every show": episodes of this many, picked at random
const AT_ONCE = 6;     // requests

// The picks; also from before there were more than movies or some shows.
export function shuffleFrom() {
  const s = pref('homeShuffle');
  if (s && s.from) return s.from;
  if (s && s.shows && s.shows.length) return s.shows.map(x => ['show', x.key, x.title]);
  return [s === 'all' ? ['movies', 'all', ''] : UNWATCHED];
}

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
export const isPicked = pick => shuffleFrom().some(p => same(p, pick));

// Picks or drops one thing; some picks rule out others.
export function togglePick(pick) {
  let now = shuffleFrom();
  if (isPicked(pick)) now = now.filter(p => !same(p, pick));
  else {
    const [kind, key] = pick;
    if (kind === 'movies' && key === 'all') now = now.filter(p => p[0] !== 'movies' && p[0] !== 'genre'); // every movie
    else if (kind === 'movies' || kind === 'genre') now = now.filter(p => !same(p, ['movies', 'all']));   // narrowing it
    else if (kind === 'shows') now = now.filter(p => p[0] !== 'shows');                                  // all or unwatched
    now = now.concat([pick]);
  }
  setPref('homeShuffle', { from: now });
}

// The server's own libraries of a kind ('movie' or 'show'), without those
// hidden from the top bar (unless they all are).
export async function shuffleSections(type) {
  const all = (await session.server.sections()).filter(s => s.type === type);
  const hidden = topBar().hidden;
  const shown = all.filter(s => hidden.indexOf('section:' + s.key) < 0);
  return shown.length ? shown : all;
}

export async function genresOf(section) {
  const mc = await session.server.get('/library/sections/' + section.key + '/genre', { type: 1 }, { maxAge: 3600000 });
  return mc.Directory || [];
}

function mixed(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
const flat = lists => [].concat.apply([], lists);

// fn over list, a few at a time; one that fails counts as empty.
async function each(list, fn) {
  const out = [];
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await Promise.resolve(fn(list[i])).catch(e => { warn('shuffle: one part failed', e && e.message); return []; });
    }
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, worker));
  return flat(out);
}

// A show's episodes without Specials, unless it has nothing else.
async function episodesOf(key) {
  const eps = (await session.server.allLeaves(key)).filter(e => e.type === 'episode');
  return eps.some(e => e.parentIndex !== 0) ? eps.filter(e => e.parentIndex !== 0) : eps;
}
const playable = it => it.type === 'movie' || it.type === 'episode';

// What the picks come to: films and episodes in a random order.
export async function shuffleItems(from = shuffleFrom()) {
  const server = session.server;
  const picks = from.length ? from : [UNWATCHED];
  const of = kind => picks.filter(p => p[0] === kind);
  const fresh = of('movies').some(p => p[1] === 'unwatched');
  const genres = of('genre');
  const jobs = [];
  const random = (s, type, size, unwatched, query) =>
    server.items(s.key, 0, size, { sort: 'random', type, unwatched, query }).then(r => r.items);

  // Each pick is one pool, every library's share in it, so movies from three
  // libraries count as much as one show.
  if (genres.length) {
    genres.forEach(g => jobs.push(async () => each(await shuffleSections('movie'), async s => {
      const found = (await genresOf(s)).filter(d => d.title.toLowerCase() === g[1].toLowerCase());
      return each(found, d => random(s, 1, EACH, fresh, { genre: String(d.key).split('=').pop() }));
    })));
  } else if (of('movies').length) {
    jobs.push(async () => each(await shuffleSections('movie'), s => random(s, 1, EACH, fresh)));
  }
  if (of('shows').length) {
    // Some shows, then episodes of theirs: a random pick among every episode
    // takes a big library's server ten seconds.
    const unseen = of('shows')[0][1] === 'unwatched';
    jobs.push(async () => {
      const some = mixed(await each(await shuffleSections('show'), s => random(s, 2, SOME_SHOWS, unseen))).slice(0, SOME_SHOWS);
      const share = Math.max(5, Math.ceil(EACH / Math.max(1, some.length)));
      return each(some, async sh => mixed((await episodesOf(sh.ratingKey)).filter(e => !unseen || !e.viewCount)).slice(0, share));
    });
  }
  of('show').forEach(p => jobs.push(() => episodesOf(p[1])));
  of('playlist').forEach(p => jobs.push(async () => (await server.page('/playlists/' + p[1] + '/items', 0, 500)).items.filter(playable)));
  // A show in a collection: some of its episodes.
  of('collection').forEach(p => jobs.push(async () =>
    each(mixed((await server.collectionItems(p[1], 0, 300)).items).slice(0, EACH), async it =>
      (it.type === 'show' ? mixed(await episodesOf(it.ratingKey)).slice(0, 6) : playable(it) ? [it] : []))));

  const pools = [];
  await each(jobs, async job => { pools.push(mixed(await job())); return []; });
  // In turns, so a short pool (a few comedies) isn't drowned by a long one;
  // one on its own goes on for as long as it has.
  const most = pools.length > 1 ? EACH : MOST;
  const seen = new Set();
  const out = [];
  for (let i = 0; i < most && out.length < MOST; i++) {
    pools.forEach(pool => {
      const it = pool[i];
      if (!it || seen.has(it.ratingKey) || out.length >= MOST) return;
      seen.add(it.ratingKey);
      out.push(it);
    });
  }
  return mixed(out);
}

// What the button asks between: each thing picked on its own. Unwatched
// narrows the genres when there are some.
export function shuffleChoices() {
  const picks = shuffleFrom();
  const genres = picks.some(p => p[0] === 'genre');
  const fresh = picks.filter(p => same(p, UNWATCHED));
  return picks.filter(p => !(genres && p[0] === 'movies')).map(p => {
    const from = p[0] === 'genre' ? [p].concat(fresh) : [p];
    return { kind: p[0], label: shuffleLabel(from), from };
  });
}

// The picks in a few words.
export function shuffleLabel(from = shuffleFrom()) {
  const of = kind => from.filter(p => p[0] === kind);
  const parts = [];
  const genres = of('genre');
  const movies = of('movies')[0];
  const shows = of('shows')[0];
  const fresh = movies && movies[1] === 'unwatched';
  if (genres.length === 1) parts.push(fresh ? 'Unwatched ' + genres[0][1].toLowerCase() + ' movies' : genres[0][1] + ' movies');
  else if (genres.length) parts.push(genres.length + ' genres');
  else if (movies) parts.push(fresh ? 'Unwatched movies' : 'All movies');
  if (shows) parts.push(shows[1] === 'unwatched' ? 'Unwatched episodes' : 'All shows');
  ['show', 'playlist', 'collection'].forEach(kind => {
    const these = of(kind);
    if (these.length === 1) parts.push(these[0][2] || kind);
    else if (these.length) parts.push(these.length + ' ' + kind + 's');
  });
  if (!parts.length) return 'Nothing picked';
  return parts.slice(0, 2).join(', ') + (parts.length > 2 ? ' +' + (parts.length - 2) : '');
}
