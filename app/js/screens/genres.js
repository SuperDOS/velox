// A library's genres as tiles, each with artwork from one of its titles.
// OK opens the library filtered to that genre.
import { h, setText, toggleClass } from '../util/dom.js';
import { useAmbience } from '../ui/backdrop.js';
import { Grid, fillWidth, placeGrid } from '../ui/grid.js';
import { W, H } from '../util/screen.js';
import { serverOf } from '../session.js';
import { sectionLabel } from '../plex/shared.js';
import { error } from '../util/log.js';
import { LibTabs } from '../ui/libtabs.js';

// tabs: the library's tabs across the top (ui/libtabs.js).
export function GenresScreen(section, { onPick, tabs: withTabs = false }) {
  const el = h('div', 'screen library genres');
  const ambience = useAmbience();
  const head = h('header', 'lib-head', el);
  const libTabs = withTabs ? LibTabs(head, section, 'genres') : null;
  if (!libTabs) h('h1', 'lib-title', head).textContent = sectionLabel(section) + ' · Genres';
  let inTabs = false;
  const setTabs = on => { inTabs = on; libTabs.setActive(on); toggleClass(el, 'in-tools', on); };
  const count = h('div', 'lib-count', head);
  const type = section.type === 'show' ? 2 : 1;
  let genres = [];
  let alive = true;

  const x = libTabs && libTabs.side ? libTabs.x : 0;
  const w = x ? Math.floor((W - 56 - x - 3 * 41) / 4) : 0; // four across beside the left menu
  const top = x ? 160 : 200;
  const grid = new Grid({
    kind: 'wide', top, height: H - top, ...(x ? { cols: 4, size: { w, h: Math.round(w * 9 / 16) } } : fillWidth('wide', 4)),
    getItem: i => genres[i],
    onSelect: g => onPick({ key: 'genre', value: g.key, label: g.title }),
  });
  if (x) placeGrid(grid, x);
  el.appendChild(grid.el);

  async function load() {
    const server = serverOf(section);
    try {
      const mc = await server.get('/library/sections/' + section.key + '/genre', { type });
      if (!alive) return;
      genres = (mc.Directory || []).map(d => ({ type: 'genre', key: d.key, title: d.title, sub: '' }));
      setText(count, genres.length + ' genres');
      grid.setTotal(genres.length);
      // A random title's backdrop for each genre, filled in as they arrive:
      // a few requests at a time, cached for a while, redrawn in batches.
      let next = 0;
      let redraw = 0;
      const fill = async () => {
        while (alive && next < genres.length) {
          const i = next++;
          const g = genres[i];
          try {
            const r = await server.get('/library/sections/' + section.key + '/all', { type, genre: g.key, sort: 'random', 'X-Plex-Container-Size': 1, excludeFields: 'summary' }, { maxAge: 300000 });
            const m = (r.Metadata || [])[0];
            if (!alive || !m) continue;
            // A new object: the grid only redraws tiles whose item changed.
            genres[i] = Object.assign({}, g, { art: m.art || m.thumb });
            if (!redraw) redraw = setTimeout(() => { redraw = 0; if (alive) grid.refresh(); }, 100);
          } catch (e) { /* no artwork for this one */ }
        }
      };
      for (let w = 0; w < 4; w++) fill();
    } catch (e) {
      error('genres failed', e);
      setText(count, 'Couldn\'t load genres.');
    }
  }
  load();

  return {
    el,
    name: 'genres',
    onShow() { ambience.restore(); },
    onKey(action) {
      if (inTabs) {
        if (libTabs.leaves(action)) { setTabs(false); return true; }
        return libTabs.onKey(action);
      }
      switch (action) {
        case 'left': if (!grid.move(-1, 0) && x && libTabs.opens(action)) setTabs(true); return true;
        case 'right': grid.move(1, 0); return true;
        case 'up':
          if (grid.index < grid.cols) { if (libTabs && !x) { setTabs(true); return true; } return false; }
          grid.move(0, -1); return true;
        case 'down': grid.move(0, 1); return true;
        case 'enter': grid.select(); return true;
      }
      return false;
    },
    destroy() { alive = false; },
  };
}
