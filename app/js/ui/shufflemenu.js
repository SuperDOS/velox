// Settings → Home → Shuffle: what the Shuffle button plays. Movies, TV shows,
// playlists and collections, each a list to tick things in; Back goes up.
import { session } from '../session.js';
import { pref } from '../util/prefs.js';
import { showMenu } from './menu.js';
import * as icons from './icons.js';
import { error } from '../util/log.js';
import { shuffleFrom, isPicked, togglePick, shuffleLabel, shuffleSections, genresOf } from '../plex/shuffle.js';

export const SHUFFLE_ICONS = { movies: icons.film, genre: icons.film, shows: icons.tv, show: icons.tv, playlist: icons.list, collection: icons.collection };
const flat = lists => [].concat.apply([], lists);

// changed: after each pick, and when the menu closes.
export function pickShuffle(changed, focus = 0) {
  const groups = [
    ['Movies', ['movies', 'genre'], movies],
    ['TV shows', ['shows', 'show'], shows],
    ['Playlists', ['playlist'], playlists],
    ['Collections', ['collection'], collections],
  ];
  let opening = false;
  let open = true;
  const menu = showMenu({
    title: 'Shuffle button plays', focus, oneLine: true, onClose: () => { open = false; changed(); },
    subtitle: pref('shuffleAsks') ? 'Shuffle asks which of these to play' : 'All you pick is mixed',
    items: groups.map(([label, kinds, load], i) => {
      const from = shuffleFrom().filter(p => kinds.indexOf(p[0]) >= 0);
      return {
        icon: SHUFFLE_ICONS[kinds[0]], label: label + (from.length ? '  ·  ' + shuffleLabel(from) : ''), on: from.length > 0, stay: true,
        run() {
          if (opening) return;
          opening = true;
          load().catch(e => { error('shuffle: ' + label + ' failed', e); return null; }).then(level => {
            opening = false;
            // Backed out while it was loading.
            if (!open) return;
            menu.close();
            showLevel(level || { rows: [], subtitle: 'Plex didn’t answer' }, label, i);
          });
        },
      };
    }),
  });

  function showLevel({ subtitle, rows }, title, i) {
    showMenu({ title, subtitle, focus: 0, oneLine: true, onClose: changed, onBack: () => pickShuffle(changed, i), items: rows });
  }

  const row = (pick, label) => ({ label, stay: true, get on() { return isPicked(pick); }, run: () => { togglePick(pick); changed(); } });
  // The picked ones first (easy to drop), then in the order given.
  const pickedFirst = (list, kind, key) => list.filter(x => isPicked([kind, key(x)])).concat(list.filter(x => !isPicked([kind, key(x)])));
  const byTitle = (a, b) => (a.title || '').localeCompare(b.title || '');

  async function movies() {
    const lists = await Promise.all((await shuffleSections('movie')).map(genresOf));
    const names = Array.from(new Set(flat(lists).map(g => g.title))).sort((a, b) => a.localeCompare(b));
    return {
      subtitle: 'Pick genres to keep to them; with Unwatched, only unwatched ones',
      rows: [row(['movies', 'all', ''], 'All movies'), row(['movies', 'unwatched', ''], 'Unwatched movies')]
        .concat(names.length ? [null] : [], pickedFirst(names, 'genre', n => n).map(n => row(['genre', n, n], n))),
    };
  }

  async function shows() {
    const lists = await Promise.all((await shuffleSections('show')).map(s => session.server.items(s.key, 0, 5000, { type: 2 })));
    const all = flat(lists.map(l => l.items)).sort((a, b) => (b.leafCount || 0) - (a.leafCount || 0));
    return {
      subtitle: 'Or pick shows to mix their episodes',
      rows: [row(['shows', 'all', ''], 'Episodes of every show'), row(['shows', 'unwatched', ''], 'Unwatched episodes')]
        .concat(all.length ? [null] : [], pickedFirst(all, 'show', s => s.ratingKey)
          .map(s => row(['show', s.ratingKey, s.title], s.title + '  ·  ' + (s.leafCount || 0) + ' episodes'))),
    };
  }

  const listed = (kind, list) => ({
    subtitle: list.length ? 'What’s in them, mixed' : 'None on this server',
    rows: pickedFirst(list.sort(byTitle), kind, x => x.ratingKey).map(x => {
      const n = x.leafCount || x.childCount;
      return row([kind, x.ratingKey, x.title], x.title + (n ? '  ·  ' + n : ''));
    }),
  });
  async function playlists() { return listed('playlist', await session.server.playlists()); }
  async function collections() {
    const secs = (await shuffleSections('movie')).concat(await shuffleSections('show'));
    return listed('collection', flat((await Promise.all(secs.map(s => session.server.collections(s.key, 0, 300)))).map(p => p.items)));
  }
}
