// A whole library, one collection, or a library's collections as a virtualized
// poster grid, loaded page by page. ▲ from the top row reaches the toolbar
// (shuffle, unwatched filter, sort, collections); yellow cycles the sort;
// CH▲/CH▼ jump by letter (title sort) or by page.
import { h, setText, toggleClass, fitText } from '../util/dom.js';
import { setFocusLine } from '../ui/focusline.js';
import { Grid, placeGrid } from '../ui/grid.js';
import { KINDS } from '../ui/tile.js';
import { W, H } from '../util/screen.js';
import { useAmbience } from '../ui/backdrop.js';
import { session, serverOf, isShared } from '../session.js';
import * as router from '../router.js';
import { sectionLabel } from '../plex/shared.js';
import { prefetch } from '../ui/images.js';
import { isFast, roundStep } from '../input.js';
import * as icons from '../ui/icons.js';
import { openItem, playItem, openCollection, openCollectionGroup, shuffle, itemMenu } from '../nav.js';
import { LibTabs } from '../ui/libtabs.js';
import { showMenu, showPrompt, relabel } from '../ui/menu.js';
import { editSmartCollection } from '../ui/smartedit.js';
import { isAdmin } from '../homeUsers.js';
import { error } from '../util/log.js';
import { metaLine } from '../util/format.js';
import * as store from '../util/store.js';
import { pref, prefsVersion, SPACING, hidesWatched, isWatched } from '../util/prefs.js';
import { awardedKeys, forgetLibrary } from '../plex/awards.js';
import { awardRows, awardMenu, awardLabel, awardButton } from '../ui/awardfilter.js';
import { onLibraryChange, onTitleChange } from '../plex/events.js';

const PAGE = 140;
const MOST_KEYS = 2000; // titles Plex takes in one address
// Server filters offered under Filter, in this order (unwatched has its own button;
// people/locations/labels have too many values to pick from a list).
const FILTER_KEYS = ['genre', 'decade', 'year', 'contentRating', 'resolution', 'hdr', 'dovi', 'hdr10plus', 'atmos',
  'inProgress', 'audioLanguage', 'subtitleLanguage', 'country', 'studio', 'videoCodec', 'audioCodec', 'editionTitle'];
const FIRST_KEYS = FILTER_KEYS.slice(0, 4); // the awards come after these
const SORTS = [
  { id: 'titleSort', label: 'A–Z' },
  { id: 'addedAt:desc', label: 'Recently added' },
  { id: 'originallyAvailableAt:desc', label: 'Release date' },
  { id: 'audienceRating:desc', label: 'Rating' },
];

// filter: start filtered ({ key, value, label }), e.g. a genre from Genres.
// tabs: the library's tabs across the top (ui/libtabs.js).
// group: { key, title }, the collections with that label (a group in Collections).
export function LibraryScreen(section, { collection = null, collections = false, group = null, filter: startFilter = null, tabs: withTabs = false } = {}) {
  const el = h('div', 'screen library');
  const ambience = useAmbience();
  // The library's own server, and its settings kept apart from a library with
  // the same number on another server.
  const srv = serverOf(section);
  const sk = isShared(section) ? srv.id + ':' + section.key : section.key;
  // In someone else's library every title is theirs: no owner on each tile.
  if (isShared(section)) el.classList.add('shared-lib');
  const head = h('header', 'lib-head', el);
  // The tabs and the toolbar are one row: ◀▶ along both, and round.
  const libTabs = withTabs && !collection ? LibTabs(head, section, collections ? 'collections' : 'library', {
    onRight: () => toTools(0),
    onLeft: () => toTools(tools.length - 1),
  }) : null;
  const side = !!libTabs && libTabs.side; // the tabs and tools down the left (Settings → Library → Library menu)
  const titleEl = libTabs ? null : h('h1', 'lib-title', head);
  if (libTabs) {
    // The library's icon and its tabs.
  } else if (collection || collections || group) {
    titleEl.textContent = collection ? collection.title : sectionLabel(section) + ' · ' + (group ? group.title : 'Collections');
  } else {
    // A whole library: its kind's icon (film strip / TV), as in Plex. The
    // toolbar leaves no room for a long library name.
    titleEl.classList.add('lib-icon');
    head.classList.add('lib-head-icon');
    titleEl.innerHTML = section.type === 'show' ? icons.tv : icons.film;
  }
  const count = h('div', 'lib-count', head);
  const toolsEl = h('div', 'lib-tools', head);
  // Nothing to show (no collections yet, or a filter that matches nothing):
  // a line in place of the grid, and the focus on the toolbar.
  const emptyEl = h('div', 'lib-empty-msg', el);
  const focusInfo = h('div', 'lib-focus', el);
  const hint = h('div', 'lib-hint', el);
  // A–Z on the right for a long list sorted by title: ▶ from the last column
  // reaches it, ▲▼ jump to the first title under each letter.
  const rail = h('div', 'lib-rail', el);
  let railSpans = [];
  let letterIndex = 0;

  const whole = !collection && !collections && !group;
  const collectionList = collections || !!group;
  const movies = section.type !== 'show';
  const noun = collectionList ? 'collections' : movies ? 'movies' : 'shows';
  // The sort as Plex takes it ("titleSort", "audienceRating:desc", "random")
  // and its name; a whole library remembers it.
  const savedSort = whole && !startFilter ? store.get('sort:' + sk, null) : null;
  let sort = savedSort ? savedSort.key : 'titleSort';
  let sortLabel = savedSort ? savedSort.label : 'A–Z';
  let serverSorts = null;
  // Settings → Hide watched → Everywhere: a library opens on Unwatched (it can still be turned off).
  let unwatched = whole && (hidesWatched() || !!store.get('unwatched:' + sk, false));
  // Active filters, by Plex filter key: { value, label, neg }. A screen opened
  // on a filter (a genre from Genres) starts with just that one and doesn't
  // remember changes; a whole library remembers its filters.
  const remember = whole && !startFilter;
  let filters = startFilter ? { [startFilter.key]: { value: startFilter.value, label: startFilter.label } }
    : remember ? store.get('filters:' + sk, {}) || {} : {};
  let view = (whole && store.get('view:' + sk)) || pref('libraryView');
  const listView = () => view === 'list' && !collections;
  let pages = new Map();     // page -> 'loading' | true
  let items = [];
  let letters = [];          // [{ title: 'A', start: 0 }]
  let generation = 0;
  let zone = 'grid';
  let tabsFromTools = ''; // ◀ from the first tool lands on the 'last' tab, ▶ from the last tool on the 'first'
  let tools = [];
  let toolIndex = 0;
  const newLabel = side ? 'New collection' : 'New smart collection'; // the left menu is narrower

  const type = movies ? 1 : 2;

  hint.innerHTML = whole ? '<i class="key-yellow"></i> Sort &nbsp;&nbsp; CH ▲▼ Jump' : 'CH ▲▼ Jump';
  // With the tabs there's no room in the header: the count goes on the line
  // under the tools.
  if (side) { emptyEl.style.left = libTabs.x + 'px'; focusInfo.style.left = libTabs.x + 'px'; }
  else if (libTabs) hint.insertBefore(count, hint.firstChild);

  // Still too wide (a long count, Filters (3)…): the tabs and tools tighten.
  function fitHead() {
    if (!libTabs || side) return;
    head.classList.remove('lib-tight');
    if (head.scrollWidth > head.clientWidth + 1) head.classList.add('lib-tight');
  }

  // Columns and gaps from Settings → Library; list view is one wide column,
  // its rows 40 apart: room for the focused row's card (it reaches 14 past).
  function gridShape() {
    if (listView()) return { cols: 1, kind: 'list', size: side ? { w: W - 104 - libTabs.x, h: KINDS.list.h } : KINDS.list, gapX: 0, gapY: 40, captionH: 0 };
    let cols = pref('libraryDensity') || 7;
    const gapX = SPACING[pref('gridSpacing')] || SPACING.normal;
    const across = side ? W - 56 - libTabs.x : W - 64 - 80;
    if (side && libTabs.x > 300) cols = Math.max(3, cols - 1); // its names always showing: a column fewer rather than small posters
    const w = Math.floor((across - gapX * (cols - 1)) / cols); // grid.css width less the ring's PAD both sides
    return { cols, kind: 'grid', size: { w, h: Math.round(w * 1.5) }, gapX, gapY: Math.round(gapX * 0.7), captionH: 70 };
  }

  let ready = false;
  let grid = makeGrid(gridShape());
  let builtWith = prefsVersion();
  function makeGrid(shape) {
    ready = false;
    const g = new Grid(Object.assign({}, shape, {
      top: side ? 160 : 200, height: H - (side ? 160 : 200), total: 0,
    getItem: i => items[i],
    onFocus: (item, index) => {
      // Warm posters for the row just past the recycled pool.
      if (!isFast()) {
        const start = (Math.floor(index / grid.cols) + grid.poolRows - 1) * grid.cols;
        for (let i = start; i < start + grid.cols; i++) {
          if (items[i]) prefetch(srv.image(items[i].thumb, grid.size.w, grid.size.h));
        }
      }
      lightRail();
      if (!item) { setFocusLine(focusInfo, ''); return; }
      setFocusLine(focusInfo, item.title, item.type === 'collectionGroup' ? item.childCount + ' collections' : item.type === 'collection' ? (item.childCount || 0) + ' ' + (item.subtype === 'show' ? 'shows' : 'movies') : metaLine(item));
      ambience.set(item.UltraBlurColors);
    },
    onSelect: item => (item.type === 'collectionGroup' ? openCollectionGroup(section, { key: item.key, title: item.title })
      : item.type === 'collection' ? openCollection(item, section) : openItem(item)),
    onNeed: (start, end) => {
      // The grid asks once while it's being built; reload() below loads page 0.
      if (!ready) return;
      for (let p = Math.floor(start / PAGE); p <= Math.floor(end / PAGE); p++) loadPage(p);
    },
    }));
    if (side) placeGrid(g, libTabs.x);
    ready = true;
    return g;
  }
  el.appendChild(grid.el);

  // A new shape (Settings changed, or the List/Grid button): swap in a new grid
  // over the same items, keeping the focused title.
  function rebuildGrid(refetch) {
    const index = grid.index;
    const total = grid.total;
    el.removeChild(grid.el);
    grid = makeGrid(gridShape());
    builtWith = prefsVersion();
    el.insertBefore(grid.el, focusInfo);
    if (refetch) { reload(); return; }
    grid.setTotal(total);
    grid.focusIndex(index);
  }

  // Filters as Plex query parameters ("key!" negates).
  function filterQuery() {
    const q = {};
    for (const k in filters) {
      if (k.indexOf('award.') === 0) continue; // ours: awarded()
      const v = String(filters[k].value);
      // A comparison in the value ("<<5400000"): Plex has it in the key (duration<<=5400000).
      if (/^(<<|>>)/.test(v)) q[k + v.slice(0, 2)] = v.slice(2);
      else q[k + (filters[k].neg ? '!' : '')] = filters[k].value;
    }
    return q;
  }
  // The award filters ('award.oscar': 'won'…): the titles that have them (a Set of
  // ratingKeys); undefined: none are on; null: there are no award lists to go by.
  const awardPicks = () => {
    const p = {};
    Object.keys(filters).forEach(k => { if (k.indexOf('award.') === 0) p[k.slice(6)] = filters[k].value; });
    return p;
  };
  const setAward = (k, how) => {
    if (how) filters['award.' + k] = { value: how, label: awardLabel(k, how) }; else delete filters['award.' + k];
  };
  let noLists = false;
  async function awarded() {
    const picks = awardPicks();
    noLists = false;
    if (!Object.keys(picks).length) return undefined;
    const keys = await awardedKeys(srv, section.key, type, picks);
    noLists = !keys;
    return keys || new Set();
  }
  // Every filter as a query, for a list Plex makes itself.
  const wholeQuery = keys => (keys ? Object.assign(filterQuery(), { id: Array.from(keys).join(',') || '0' }) : filterQuery());
  const filterLabels = () => Object.keys(filters).map(k => filters[k].label).join(', ');
  function countText(total) {
    const labels = filterLabels();
    return total + ' ' + (unwatched ? 'unwatched ' : '') + (total === 1 ? noun.replace(/s$/, '') : noun) + (labels ? '  ·  ' + labels : '');
  }

  // Each label on two or more of the library's collections, as a tile: the
  // first four posters 2×2 (ui/tile.js). Plex has no collections in
  // collections; this is Velox's (labels set with Group… or in Plex Web).
  async function collectionGroups() {
    const server = srv;
    const labels = await server.collectionLabels(section.key).catch(() => []);
    const out = [];
    for (const l of labels) {
      const cols = await server.labelledCollections(section.key, l.key).catch(() => []);
      if (cols.length < 2) continue;
      out.push({
        members: cols.map(c => c.ratingKey),
        tile: { ratingKey: 'group:' + l.key, type: 'collectionGroup', key: l.key, title: l.title, thumb: cols[0].thumb, art: cols[0].art,
          groupThumbs: cols.slice(0, 4).map(c => c.thumb).filter(Boolean), childCount: cols.length, summary: cols.map(c => c.title).join(', ') },
      });
    }
    return out.sort((a, b) => a.tile.title.localeCompare(b.tile.title));
  }

  async function fetchPage(start, size) {
    const server = srv;
    const has = collectionList ? undefined : await awarded();
    // Hiding watched ones in a collection, or by award: all of it at once, without the rest (no pages).
    if (collection && (hidesWatched() || has)) {
      if (start > 0) return Promise.resolve({ total: items.length, items: [] });
      return server.collectionItems(collection.ratingKey, 0, 2000).then(r => {
        const left = r.items.filter(m => !(hidesWatched() && isWatched(m)) && (!has || has.has(String(m.ratingKey))));
        return { total: left.length, items: left };
      });
    }
    if (collection) return server.collectionItems(collection.ratingKey, start, size);
    // Collections don't say which library they're in; shelves need it.
    const inSection = c => Object.assign({ librarySectionID: section.key }, c);
    if (group) {
      if (start > 0) return Promise.resolve({ total: items.length, items: [] });
      return server.labelledCollections(section.key, group.key).then(list => ({ total: list.length, items: list.map(inSection) }));
    }
    // Collections that share a label go into one tile for it, first (once
    // two do): all of them at once, to group them.
    if (collections) {
      if (start > 0) return Promise.resolve({ total: items.length, items: [] });
      return Promise.all([server.collections(section.key, 0, 2000), collectionGroups()]).then(([r, groups]) => {
        const grouped = {};
        groups.forEach(g => g.members.forEach(k => { grouped[k] = true; }));
        const list = groups.map(g => g.tile).concat(r.items.filter(c => !grouped[c.ratingKey]).map(inSection));
        return { total: list.length, items: list };
      });
    }
    if (collections) return server.collections(section.key, start, size).then(r => Object.assign(r, { items: r.items.map(c => Object.assign({ librarySectionID: section.key }, c)) }));
    // More than Plex takes in an address: the list without them, and the rest left out here.
    if (has && has.size > MOST_KEYS) {
      if (start > 0) return { total: items.length, items: [] };
      const left = [];
      for (let at = 0, total = 1; at < total; at += 1000) {
        const r = await server.items(section.key, at, 1000, { sort, type, unwatched, query: filterQuery(), summary: listView() });
        total = r.total;
        r.items.forEach(m => { if (has.has(String(m.ratingKey))) left.push(m); });
      }
      return { total: left.length, items: left };
    }
    return server.items(section.key, start, size, { sort, type, unwatched, query: wholeQuery(has), summary: listView() });
  }

  async function loadPage(p) {
    await 0; // asked for while the grid is being made (its first range): let it exist first
    if (pages.has(p)) return;
    if (grid.total && p * PAGE >= grid.total) return;
    pages.set(p, 'loading');
    const gen = generation;
    try {
      const res = await fetchPage(p * PAGE, PAGE);
      if (gen !== generation) return;
      res.items.forEach((it, i) => { items[p * PAGE + i] = it; });
      pages.set(p, true);
      if (grid.total !== res.total) {
        grid.setTotal(res.total);
        setText(count, countText(res.total));
        if (letters.length) buildRail(); // the rail waits for a long enough list
      } else {
        grid.refresh();
      }
      if (p === 0 && res.items[0]) grid.onFocus(grid.current());
      if (p === 0) showEmpty(!res.total);
    } catch (e) {
      pages.delete(p);
      error('library page failed', section.title, p, e);
    }
  }

  let guessedEmpty = false;
  function showEmpty(on) {
    toggleClass(el, 'lib-empty', on);
    if (!on) {
      setText(emptyEl, '');
      // Guessed empty, but it isn't: back to the grid.
      if (guessedEmpty && (zone === 'tools' || (side && zone === 'tabs'))) { zone = 'grid'; renderZone(); }
      guessedEmpty = false;
      return;
    }
    setText(count, countText(0));
    const make = tools.findIndex(t => t.make);
    setText(emptyEl, collections ? 'No collections in ' + section.title + ' yet.' + (make >= 0 ? ' Make one with ' + newLabel + '.' : '')
      : group ? 'No collections here.' : noLists ? 'The award lists couldn\'t be fetched. Try again in a while.' : 'No ' + noun + (filterLabels() || unwatched ? ' match.' : ' here yet.'));
    if (tools.length && zone === 'grid') {
      toolIndex = make >= 0 ? make : 0;
      zone = side ? 'tabs' : 'tools';
      renderZone();
    }
  }

  async function loadLetters() {
    letters = [];
    if (!whole || sort !== 'titleSort') return;
    const gen = generation;
    try {
      const has = await awarded();
      if (gen !== generation || (has && has.size > MOST_KEYS)) return;
      const mc = await srv.get('/library/sections/' + section.key + '/firstCharacter', Object.assign({ type, unwatched: unwatched ? 1 : undefined }, wholeQuery(has)));
      if (gen !== generation) return;
      let start = 0;
      letters = (mc.Directory || []).map(d => {
        const l = { title: d.title, start };
        start += d.size;
        return l;
      });
    } catch (e) { /* letter jump just won't work */ }
    buildRail();
  }

  // Only worth it for a long list (Plex's firstCharacter: '#', 'A'…).
  const railOn = () => letters.length > 1 && grid.total > grid.cols * 4;

  function buildRail() {
    rail.innerHTML = '';
    railSpans = [];
    if (zone === 'letters' && !railOn()) zone = 'grid';
    toggleClass(rail, 'on', railOn());
    if (!railOn()) { renderZone(); return; }
    const step = Math.min(32, Math.floor(820 / letters.length));
    rail.style.height = (step * letters.length + 20) + 'px';
    railSpans = letters.map(l => {
      const s = h('div', 'lib-letter', rail);
      s.style.height = s.style.lineHeight = step + 'px';
      s.textContent = l.title;
      return s;
    });
    lightRail();
  }

  // The letter the focused title is under.
  function currentLetter() {
    let li = 0;
    letters.forEach((l, k) => { if (grid.index >= l.start) li = k; });
    return li;
  }

  let litSpan = null;
  function lightRail() {
    if (!railSpans.length) return;
    const s = railSpans[zone === 'letters' ? letterIndex : currentLetter()];
    if (s === litSpan) return;
    if (litSpan) litSpan.classList.remove('lit');
    if (s) s.classList.add('lit');
    litSpan = s;
  }

  function toRail() {
    if (!railOn()) return false;
    zone = 'letters';
    letterIndex = currentLetter();
    renderZone();
    return true;
  }

  function reload() {
    generation++;
    pages = new Map();
    items = [];
    letters = [];
    buildRail();
    grid.total = 0;
    grid.index = 0;
    grid.refresh();
    renderTools();
    loadPage(0);
    loadLetters();
  }

  // Quiet refresh: refetch the pages already loaded and swap them in, keeping
  // the selection on the same title even if new media shifted it. Used when
  // coming back to the grid and on a timer (Settings → Home → Auto-refresh).
  let visible = true;
  let refreshing = false;
  let refreshedAt = Date.now();
  async function softRefresh() {
    if (refreshing || !visible || document.hidden) return;
    if (/^random/.test(sort)) { refreshedAt = Date.now(); refreshOne(); return; } // asked again, it would be another order
    refreshing = true;
    refreshedAt = Date.now();
    const gen = generation;
    try {
      const loaded = [...pages].filter(([, v]) => v === true).map(([p]) => p).sort((a, b) => a - b);
      if (!loaded.length) return;
      const results = await Promise.all(loaded.map(p => fetchPage(p * PAGE, PAGE).then(res => ({ p, res }))));
      if (gen !== generation) return; // sorted or filtered meanwhile
      const total = results[0].res.total;
      const focusedKey = grid.current() && grid.current().ratingKey;
      const next = [];
      results.forEach(({ p, res }) => res.items.forEach((it, i) => { next[p * PAGE + i] = it; }));
      // A new poster or background counts as a change too, so its tile draws again.
      const changed = total !== grid.total || next.some((it, i) => !items[i] || items[i].ratingKey !== it.ratingKey || items[i].viewCount !== it.viewCount
        || items[i].viewOffset !== it.viewOffset || items[i].thumb !== it.thumb || items[i].art !== it.art || items[i].title !== it.title);
      if (!changed) return;
      generation++; // loads still in flight were for the old list
      items = next;
      pages = new Map(loaded.map(p => [p, true]));
      if (total !== grid.total) {
        grid.setTotal(total);
        setText(count, countText(total));
        loadLetters(); // and the rail
      } else {
        grid.refresh();
      }
      const at = focusedKey ? next.findIndex(it => it && it.ratingKey === focusedKey) : -1;
      if (at >= 0 && at !== grid.index) grid.focusIndex(at);
      else grid.onFocus(grid.current(), grid.index);
    } catch (e) {
      error('library refresh failed', section.title, e);
    } finally {
      refreshing = false;
    }
  }
  // Just the focused title: its watched badge, place or poster.
  async function refreshOne() {
    const at = grid.index, was = items[at], gen = generation;
    if (!was || was.type === 'collectionGroup') return;
    const now = await srv.metadata(was.ratingKey).catch(() => null);
    if (!now || gen !== generation || items[at] !== was) return;
    items[at] = now;
    grid.refresh();
  }
  const refreshTimer = setInterval(() => {
    const mins = pref('homeRefresh');
    if (mins && Date.now() - refreshedAt >= mins * 60000) softRefresh();
  }, 15000);
  const onWake = () => { if (!document.hidden && Date.now() - refreshedAt > 20000) softRefresh(); };
  document.addEventListener('visibilitychange', onWake);
  // The server says a scan finished (for this library, or unknown): refresh.
  // A title in the grid changed on the server (new artwork, edited details).
  const unwatchTitles = onTitleChange(ids => {
    if (!items.some(it => it && ids.has(String(it.ratingKey)))) return;
    if (visible) softRefresh(); else refreshedAt = 0;
  });
  const unwatch = onLibraryChange(ids => {
    if (ids.size && !ids.has(String(section.key))) return;
    forgetLibrary(srv, section.key);
    if (visible) softRefresh(); else refreshedAt = 0;
  });

  // --- Toolbar ------------------------------------------------------------

  function renderTools() {
    toolsEl.innerHTML = '';
    tools = [];
    const add = (icon, label, run) => {
      if (side) { tools.push({ icon, label, run }); return; }
      const b = h('div', 'btn btn-sm', toolsEl);
      b.innerHTML = icon;
      h('span', '', b).textContent = label;
      tools.push({ el: b, run });
    };
    if (movies && !collections) add(icons.shuffle, 'Shuffle', doShuffle);
    if (collection && section.key) {
      add(icons.filter, awardButton(Object.keys(filters).length), () => {
        const picks = awardPicks();
        awardMenu(picks, () => {
          filters = {};
          Object.keys(picks).forEach(k => setAward(k, picks[k]));
          reload();
        }, { films: movies });
      });
    }
    // A library's collections: admins can make a smart one (rules, like Plex Web's).
    if (collections && isAdmin()) {
      add(icons.filter, newLabel, () => editSmartCollection({ section, onDone: reload }));
      tools[tools.length - 1].make = true;
    }
    if (whole) {
      add(unwatched ? icons.check : icons.uncheck, 'Unwatched', () => {
        unwatched = !unwatched;
        store.set('unwatched:' + sk, unwatched);
        reload();
      });
      add(icons.sort, side ? 'Sort' : sortLabel, openSorts);
      const n = Object.keys(filters).length;
      add(icons.filter, n ? 'Filters (' + n + ')' : 'Filter', openFilters);
      add(listView() ? icons.gridView : icons.list, listView() ? 'Grid' : 'List', () => {
        view = listView() ? 'grid' : 'list';
        store.set('view:' + sk, view);
        renderTools();
        rebuildGrid(true); // list view needs summaries
      });
    }
    toolIndex = Math.min(toolIndex, tools.length - 1);
    if (side) libTabs.setTools(tools);
    renderZone();
    fitHead();
  }

  function renderZone() {
    toggleClass(el, 'in-tools', zone === 'tools' || zone === 'tabs');
    if (libTabs && libTabs.active !== (zone === 'tabs')) libTabs.setActive(zone === 'tabs', side ? (grid.total ? -1 : toolIndex) : tabsFromTools);
    tabsFromTools = '';
    toggleClass(el, 'in-letters', zone === 'letters');
    lightRail();
    if (!side) tools.forEach((t, i) => toggleClass(t.el, 'focus', zone === 'tools' && i === toolIndex));
  }

  // Filters: Title (typed), yes/no ones cycled with ◀▶ or OK (Any, Yes, No),
  // and ones with a list of values (genre, studio…). Applied when the menu closes.
  let asking = false; // a menu's choices are on their way: another press waits for them
  const stillHere = () => router.top().el === el && !router.hasModal();
  let filterKinds = null;
  async function openFilters() {
    if (asking) return;
    if (!filterKinds) {
      asking = true;
      try {
        const mc = await srv.get('/library/sections/' + section.key + '/filters', { type }, { maxAge: 600000 });
        const byKey = {};
        (mc.Directory || []).forEach(d => { byKey[d.filter] = d; });
        filterKinds = FILTER_KEYS.map(k => byKey[k]).filter(Boolean);
      } catch (e) {
        error('filters failed', e);
        filterKinds = [];
      }
      asking = false;
      if (!stillHere()) return;
    }
    let dirty = false;
    const awards = awardRows(k => (filters['award.' + k] || {}).value, (k, how) => { setAward(k, how); dirty = true; }, { films: movies });
    const set = (key, f) => {
      if (f) filters[key] = f; else delete filters[key];
      dirty = true;
    };
    const STATES = ['Any', 'Yes', 'No'];
    const stateOf = key => (!filters[key] ? 0 : filters[key].neg ? 2 : 1);
    const items = [{
      icon: icons.search,
      label: filters.title ? 'Title contains “' + filters.title.value + '”' : 'Title contains…',
      run: async () => {
        const text = await showPrompt({ title: 'Title contains', value: filters.title ? filters.title.value : '' });
        if (text !== null) set('title', text ? { value: text, label: '“' + text + '”' } : null);
        if (dirty) applyFilters();
        openFilters();
      },
    }];
    filterKinds.forEach(d => {
      if (d.filterType === 'boolean') {
        const it = { label: '', stay: true };
        const show = () => relabel(it, d.title + '  ·  ' + STATES[stateOf(d.filter)]);
        it.adjust = dir => {
          const st = (stateOf(d.filter) + dir + 3) % 3;
          set(d.filter, st === 0 ? null : { value: 1, neg: st === 2, label: (st === 2 ? 'Not ' : '') + d.title });
          show();
        };
        it.run = () => it.adjust(1);
        show();
        items.push(it);
      } else {
        const cur = filters[d.filter];
        items.push({
          label: d.title + (cur ? '  ·  ' + cur.label.replace(d.title + ': ', '') : ''), on: !!cur,
          run: () => pickValue(d),
        });
      }
    });
    // Ratings, runtime and (TV) episode resolution, which the server's own
    // list leaves out: Plex's >>= and <<= comparisons.
    extraFilters().forEach(x => {
      const cur = filters[x.key];
      items.push({ label: x.title + (cur ? '  ·  ' + cur.label.replace(x.title + ': ', '') : ''), on: !!cur, run: () => pickExtra(x) });
    });
    items.splice(1 + filterKinds.filter(d => FIRST_KEYS.indexOf(d.filter) >= 0).length, 0, ...awards);
    // Clear all at the top, where it's quick to reach; the menu still opens on
    // Title (or the first filter in use), so OK on opening can't clear them.
    const clearable = Object.keys(filters).length > 0;
    if (clearable) {
      items.unshift({ icon: icons.close, label: 'Clear all filters', run: () => { filters = {}; applyFilters(); } }, null); // runs after the menu closed
    }
    showMenu({ title: 'Filter ' + sectionLabel(section), subtitle: 'Applied when you close this', items, start: clearable ? 1 : 0,
      onClose: () => { if (dirty) { dirty = false; applyFilters(); } } });
  }

  function extraFilters() {
    const out = [
      { key: 'rating>>', title: 'Critic rating', values: [['6', '60% and up'], ['7', '70% and up'], ['8', '80% and up'], ['9', '90% and up']] },
      { key: 'audienceRating>>', title: 'Audience rating', values: [['6', '6 and up'], ['7', '7 and up'], ['8', '8 and up'], ['9', '9 and up']] },
    ];
    if (movies) out.push({ key: 'duration', title: 'Runtime', values: [['<<5400000', 'Under 1½ hours'], ['<<7200000', 'Under 2 hours'], ['>>7200000', 'Over 2 hours'], ['>>9000000', 'Over 2½ hours']] });
    else out.push({ key: 'episode.resolution', title: 'Episode resolution', values: [['4k', '4K'], ['1080', '1080p'], ['720', '720p'], ['sd', 'SD']] });
    return out;
  }

  function pickExtra(x) {
    const cur = filters[x.key];
    const values = x.values.map(v => ({ label: v[1], on: !!cur && cur.value === v[0], run: () => {
      filters[x.key] = { value: v[0], label: x.title + ': ' + v[1] };
      applyFilters();
      openFilters();
    } }));
    if (cur) values.unshift({ icon: icons.close, label: 'Any ' + x.title.toLowerCase(), run: () => { delete filters[x.key]; applyFilters(); openFilters(); } }, null);
    showMenu({ title: x.title, items: values });
  }

  function applyFilters() {
    if (remember) store.set('filters:' + sk, filters);
    reload();
  }

  // A value list for one filter (genres, studios…); picking one goes back to Filters.
  async function pickValue(kind) {
    try {
      const mc = await srv.get('/library/sections/' + section.key + '/' + kind.filter, { type }, { maxAge: 600000 });
      const cur = filters[kind.filter];
      const values = (mc.Directory || []).map(d => ({
        label: d.title, on: !!cur && String(cur.value) === String(d.key),
        run: () => {
          filters[kind.filter] = { value: d.key, label: kind.title === 'Genre' ? d.title : kind.title + ': ' + d.title };
          applyFilters();
          openFilters();
        },
      }));
      if (cur) values.unshift({ icon: icons.close, label: 'Any ' + kind.title.toLowerCase(), run: () => { delete filters[kind.filter]; applyFilters(); openFilters(); } }, null);
      showMenu({ title: kind.title, items: values.length ? values : [{ label: 'Nothing to filter by', run: () => {} }] });
    } catch (e) {
      error('filter values failed', e);
    }
  }

  // Sort: the server's sorts for this library, a few more Plex has but
  // doesn't list (offered when its first title differs each way round), and
  // Random last; the one in use again turns it around.
  async function openSorts() {
    const server = srv;
    if (asking) return;
    if (!serverSorts) {
      asking = true;
      let list = [];
      try {
        const mc = await server.get('/library/sections/' + section.key + '/sorts', { type }, { maxAge: 600000 });
        list = (mc.Directory || []).filter(d => d.key && d.title)
          .map(d => ({ key: d.key, descKey: d.descKey || d.key + ':desc', title: d.title, desc: d.defaultDirection === 'desc' }));
      } catch (e) { error('sorts failed', e); }
      if (!list.length) list = SORTS.map(o => ({ key: o.id.replace(':desc', ''), descKey: o.id.replace(':desc', '') + ':desc', title: o.label, desc: /:desc$/.test(o.id) }));
      const extra = [['viewCount', 'Plays'], ['mediaSize', 'File size'], ['mediaBitrate', 'Bitrate'], ['updatedAt', 'Last updated'], ['year', 'Year'], ['userRating', 'Your rating']]
        .filter(e => !list.some(c => c.key === e[0]));
      const first = o => server.get('/library/sections/' + section.key + '/all', { type, sort: o, 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 1, excludeFields: 'summary,tagline' })
        .then(mc => ((mc.Metadata || [])[0] || {}).ratingKey, () => null);
      const works = await Promise.all(extra.map(e => Promise.all([first(e[0]), first(e[0] + ':desc')]).then(([a, b]) => !!a && !!b && a !== b)));
      list = list.concat(extra.filter((e, i) => works[i]).map(e => ({ key: e[0], descKey: e[0] + ':desc', title: e[1], desc: true })));
      const r = list.findIndex(c => c.key === 'random');
      const random = r >= 0 ? list.splice(r, 1)[0] : { key: 'random', descKey: 'random', title: 'Random', desc: false };
      serverSorts = list.concat([random]);
      asking = false;
      if (!stillHere()) return;
    }
    const items = serverSorts.map(c => {
      const inUse = c.key === sort || c.descKey === sort;
      const isDesc = sort === c.descKey && c.key !== c.descKey;
      const arrow = c.key === 'random' || !inUse ? '' : isDesc ? '  ↓' : '  ↑';
      return { label: c.title + arrow, on: inUse, run: () => {
        const desc = inUse ? !isDesc : c.desc; // the one in use: the other way; another: its own way first
        sort = desc ? c.descKey : c.key;
        sortLabel = c.key === 'random' ? 'Random' : c.title + (desc ? ' ↓' : ' ↑');
        if (whole && !startFilter) store.set('sort:' + sk, { key: sort, label: sortLabel });
        renderTools();
        reload();
      } };
    });
    showMenu({ title: 'Sort ' + sectionLabel(section), subtitle: 'The one in use again turns it around', items });
  }

  function doShuffle() {
    if (collection) { shuffle({ collection, total: grid.total, list: Object.keys(filters).length ? items : null }); return; }
    awarded().then(has => (has && has.size > MOST_KEYS ? shuffle({ list: items }) : shuffle({ sections: [section], unwatched, query: wholeQuery(has) })))
      .catch(e => error('shuffle failed', e));
  }

  reload();
  // A Collections tab Home already knows is empty: the message and the
  // toolbar from the first frame, not after the server answers.
  const me = (session.user && session.user.uuid) || '';
  if (collections && !(store.get('collectionSections:' + me, []) || []).some(x => String(x.key) === String(section.key))) { guessedEmpty = true; showEmpty(true); }

  function toTools(at) {
    if (!tools.length) return;
    zone = 'tools'; toolIndex = at; renderZone();
  }

  function jump(dir) {
    if (letters.length) {
      const i = grid.index;
      let li = letters.findIndex((l, k) => i >= l.start && (k === letters.length - 1 || i < letters[k + 1].start));
      li = roundStep(li, letters.length, dir);
      grid.focusIndex(letters[li].start);
      setFocusLine(focusInfo, letters[li].title);
    } else {
      grid.focusIndex(grid.index + dir * grid.cols * 3);
    }
  }

  return {
    el,
    name: 'library',
    destroy() { clearInterval(refreshTimer); document.removeEventListener('visibilitychange', onWake); unwatch(); unwatchTitles(); },
    onHide() { visible = false; },
    onShow() {
      visible = true;
      ambience.restore();
      if (builtWith !== prefsVersion()) {
        // Settings → Library changed the grid; a new default view applies unless
        // this library has its own.
        const listBefore = listView();
        view = (whole && store.get('view:' + sk)) || pref('libraryView');
        rebuildGrid(listBefore !== listView());
      }
      if (titleEl && !whole) fitText(titleEl, 58, 36);
      fitHead();
      // Back from a title page or the player: watched state and new media.
      if (Date.now() - refreshedAt > 5000) softRefresh();
    },
    onKey(action) {
      if (zone === 'tabs' && side) {
        if (!libTabs.leaves(action)) return libTabs.onKey(action);
        if (!grid.total) return action !== 'back'; // nothing beside it: Back leaves
        zone = 'grid'; renderZone(); return true;
      }
      if (zone === 'tabs') {
        if ((action === 'down' || action === 'back') && !grid.total) {
          if (action === 'back') return false;
          if (tools.length) { zone = 'tools'; toolIndex = Math.max(0, tools.findIndex(t => t.make)); renderZone(); }
          return true;
        }
        if (action === 'down' || action === 'back') { zone = 'grid'; renderZone(); return true; }
        return libTabs.onKey(action);
      }
      if (zone === 'tools') {
        switch (action) {
          case 'left':
            if (toolIndex === 0 && libTabs) { zone = 'tabs'; tabsFromTools = 'last'; renderZone(); return true; }
            toolIndex = roundStep(toolIndex, tools.length, -1); renderZone(); return true;
          case 'right':
            if (toolIndex === tools.length - 1 && libTabs) { if (!isFast()) { zone = 'tabs'; tabsFromTools = 'first'; renderZone(); } return true; }
            toolIndex = roundStep(toolIndex, tools.length, 1); renderZone(); return true;
          case 'down': case 'back':
            if (!grid.total) return action === 'back' ? false : true; // nothing below: Back leaves
            zone = 'grid'; renderZone(); return true;
          case 'enter': if (tools[toolIndex]) tools[toolIndex].run(); return true;
          case 'up': return false; // the Home button
        }
        return true;
      }
      if (zone === 'letters') {
        switch (action) {
          case 'up': case 'down':
            letterIndex = roundStep(letterIndex, letters.length, action === 'up' ? -1 : 1);
            grid.focusIndex(letters[letterIndex].start); // its page loads as the grid gets there
            lightRail();
            return true;
          case 'left': case 'enter': case 'back': zone = 'grid'; renderZone(); return true;
        }
        return true;
      }
      switch (action) {
        case 'left': if (!grid.move(-1, 0) && side && libTabs.opens(action)) { zone = 'tabs'; renderZone(); } return true;
        case 'right': if (!grid.move(1, 0)) toRail(); return true;
        case 'up':
          // Onto the row of tabs and tools, at the tab this page is.
          if (grid.index < grid.cols && !side && (tools.length || libTabs)) { zone = libTabs ? 'tabs' : 'tools'; renderZone(); return true; }
          if (grid.index < grid.cols) return false;
          grid.move(0, -1); return true;
        case 'down': grid.move(0, 1); return true;
        case 'pageup': jump(-1); return true;
        case 'pagedown': jump(1); return true;
        case 'enter': grid.select(); return true;
        case 'play': case 'playpause': if (grid.current() && grid.current().type !== 'collection') playItem(grid.current()); return true;
        case 'yellow': if (whole) openSorts(); return true;
        case 'menu': {
          // Refetch just the focused page afterwards: watched badges change.
          const page = Math.floor(grid.index / PAGE);
          // In a collection, a removal changes the count: reload it all.
          if (grid.current() && grid.current().type === 'collectionGroup') return true; // Velox's, not the server's: no menu
          itemMenu(grid.current(), { collection, onChange: collection || collectionList ? reload : /^random/.test(sort) ? refreshOne : () => { pages.delete(page); loadPage(page); } });
          return true;
        }
        case 'back':
          if (grid.index > grid.cols * 2) { grid.focusIndex(0); return true; }
          return false;
      }
      return false;
    },
  };
}
