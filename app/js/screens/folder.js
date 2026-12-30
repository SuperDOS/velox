// A file share's folders and videos (js/shares.js), as a plain list: there's no
// more to know about them than their names, so no posters. Folders open in
// place, Back goes up again to where you were. Only the rows on the screen
// exist, whatever the folder holds. The focused one's whole name, size, date
// and subtitles are along the bottom. ▲ from the first row reaches the toolbar,
// as in a library: Search (this folder and those in it), Unwatched, Sort, Filter.
// Where the share opens, what you've started comes first (OK goes on with it),
// then the folders pinned from ⋯ (hold OK). A long list by name has its letters
// down the right side, as a library: ▶ reaches them, CH▲▼ jump from one to the next.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { addClock } from '../ui/clock.js';
import { showMenu, showPrompt, relabel } from '../ui/menu.js';
import * as icons from '../ui/icons.js';
import * as router from '../router.js';
import { H } from '../util/screen.js';
import { roundStep, holdJump, fresh } from '../input.js';
import { browse, playable, seenOf, setSeen, pinsOf, setPin, following, toContinue, leaveOut } from '../shares.js';
import { clock } from '../util/format.js';
import { besideStreams } from '../player/linktracks.js';
import { log, warn } from '../util/log.js';
import * as store from '../util/store.js';
import { PlayerScreen } from './player.js';

const TOP = 236;
const STEP = 82;
const FOOT = 170;
// key: [how it reads, how it reads turned round, from low to high]. The first way round is what you'd want first.
const SORTS = {
  name: ['A–Z', 'Z–A', (a, b) => (a.order || 0) - (b.order || 0) || names.compare(a.title, b.title)],
  date: ['Newest first', 'Oldest first', (a, b) => (b.modified || 0) - (a.modified || 0)],
  size: ['Largest first', 'Smallest first', (a, b) => (b.size || 0) - (a.size || 0)],
};
const SORT_NAMES = { name: 'Name', date: 'Date', size: 'Size' };
const sortNow = () => { const s = store.get('folderSort'); return s && SORTS[s.key] ? s : { key: 'name', turned: false }; };
const sortText = s => SORTS[s.key][s.turned ? 1 : 0];
const WATCHED = { any: 'Any', new: 'Unwatched', started: 'Started', done: 'Watched' };
// Search goes down the folders too, but not for ever.
const SEARCH_FOLDERS = 3000;
const SEARCH_MS = 90000;
const SEARCH_AT_ONCE = 4;
const CONTINUE = 3; // shown where the share opens; the others behind a row of their own
const SHUFFLE_FOLDERS = 300;
const SHUFFLE_MS = 15000;
// A row's own id: a video to go on with is in its folder too.
const idOf = it => it.row || it.id;
// 'Såpan.S01E02' is found by 'sapan s01'.
const plainText = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[._\-\s]+/g, ' ');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const sizeOf = n => (!n ? '' : n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB');
function dateOf(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
}
// What a name is under: Å stays Å where it's sorted as a letter of its own, or it's an A.
function letterOf(title) {
  const c = String(title).trim().charAt(0).toUpperCase(), plain = c.normalize('NFD').charAt(0);
  if (c.toLowerCase() === c) return '#'; // a figure or a sign
  return names.compare(c, plain) === 0 ? plain : c;
}
const count = (n, one, many) => (n ? n + ' ' + (n === 1 ? one : many) : '');

function sorted(items) {
  const how = sortNow(), by = SORTS[how.key][2], way = how.turned ? -1 : 1;
  return items.slice().sort((a, b) => (a.type === b.type ? 0 : a.type === 'folder' ? -1 : 1) || way * by(a, b) || names.compare(a.title, b.title));
}

// start: a pinned folder to open at (from Home's menu); Back leaves from there.
export function FolderScreen(share, start) {
  const el = h('div', 'screen folder');
  addClock(el, { page: true });
  const where = h('div', 'folder-where', el);
  const title = h('h1', 'folder-title', el);
  const sum = h('div', 'folder-sum', el);
  const toolsEl = h('div', 'folder-tools', el);
  const clip = h('div', 'folder-clip', el);
  const room = Math.floor((H - TOP - FOOT) / STEP) * STEP; // whole rows
  clip.style.top = TOP + 'px';
  clip.style.height = room + 'px';
  const track = h('div', 'folder-track', clip);
  const note = h('div', 'folder-note', el);
  const foot = h('div', 'folder-foot', el);
  const footName = h('div', 'folder-name', foot);
  const footLine = h('div', 'folder-line', foot);

  // Rows come round again as the list scrolls: row i is drawn by pool[i % pool.length].
  const pool = [];
  for (let i = 0; i < Math.ceil(room / STEP) + 3; i++) {
    const row = h('div', 'folder-row', track);
    const p = { row, icon: h('i', 'folder-icon', row), name: h('span', 'folder-label', row), kind: h('span', 'folder-kind', row), size: h('span', 'folder-size', row), date: h('span', 'folder-date', row), bar: h('b', 'folder-bar', row), at: -1 };
    pool.push(p);
  }

  // The way here: [{ path, title, items, index }]; the last one is on the screen.
  const trail = [{ path: start ? start.path : '', title: start ? start.title : share.name, items: null, index: 0 }];
  const here = () => trail[trail.length - 1];
  let gone = false;
  let asking = 0;
  let problem = false;
  let starting = false;
  let played = ''; // the last one that did: where you are when you come back

  let seen = seenOf(share); // how far you've watched: { id: [ms, length] }, ms -1 to the end
  const part = it => { const s = seen[it.id]; return !s ? 0 : s[0] < 0 ? 1 : s[1] ? Math.min(1, s[0] / s[1]) : 0.02; };

  // What to go on with, on top where the share opens.
  let going = [];
  let goingAsked = 0;
  let moved = false; // a key was pressed: the focus stays where it is
  async function findGoing() {
    const mine = ++goingAsked;
    let list = [];
    try { list = await toContinue(share, start ? start.path : ''); } catch (e) { warn('share: continue watching', e.message); }
    if (gone || mine !== goingAsked) return;
    going = list.map(v => Object.assign(v, { row: 'go:' + v.id }));
    const f = here();
    trail.forEach(x => { if (x.going) x.all = going; });
    if (!f.all || f.busy || (f !== trail[0] && !f.going)) return;
    arrange(f);
    if (!moved) f.index = 0;
    tellEmpty();
    show();
  }
  const leftOf = it => { const s = seen[it.id]; return it.next ? 'Next' : s && s[0] > 0 && s[1] ? Math.max(1, Math.round((s[1] - s[0]) / 60000)) + ' min left' : ''; };

  const maxTop = () => Math.max(0, here().items.length * STEP - room);

  function render() {
    const f = here();
    const items = f.items || [];
    const top = items.length ? Math.max(0, Math.min(maxTop(), f.index * STEP - Math.floor(room / STEP / 2) * STEP)) : 0;
    setTransform(track, 'translateY(' + (-top) + 'px)');
    const first = Math.max(0, Math.floor(top / STEP) - 1);
    for (let i = first; i < first + pool.length; i++) {
      const p = pool[i % pool.length];
      const it = items[i];
      toggleClass(p.row, 'none', !it);
      if (!it) { p.at = -1; continue; }
      if (p.at !== i) {
        p.at = i;
        p.row.style.top = i * STEP + 'px';
        const folder = it.type === 'folder';
        const far = folder ? 0 : part(it);
        p.icon.innerHTML = it.row ? icons.play : it.pinned ? icons.pin : folder ? icons.folder : far === 1 ? icons.check : icons.film;
        toggleClass(p.row, 'seen', far === 1);
        toggleClass(p.bar, 'none', !far || far === 1);
        setTransform(p.bar, 'scaleX(' + far.toFixed(3) + ')');
        toggleClass(p.row, 'is-folder', folder);
        setText(p.name, it.title);
        toggleClass(p.row, 'top-end', !!(it.row || it.pinned) && !!items[i + 1] && !items[i + 1].row && !items[i + 1].pinned);
        setText(p.kind, folder ? (it.disc ? 'DVD' : '') : String(it.container || '').toUpperCase());
        setText(p.size, folder || it.row ? '' : sizeOf(it.size));
        setText(p.date, it.row ? it.count || leftOf(it) : dateOf(it.modified));
      }
      toggleClass(p.row, 'focus', i === f.index);
    }
    lightRail();
    const it = items[f.index];
    toggleClass(foot, 'none', !it);
    if (!it) return;
    setText(footName, it.title);
    const subs = besideStreams('', (it.subtitles || []).map(s => ({ lang: String(s.lang || '') }))).map(s => s.displayTitle).filter(t => t !== 'Subtitles');
    setText(footLine, it.count ? 'All the videos you\'ve started' : it.type === 'folder' ? [it.pinned ? 'Pinned' : it.disc ? 'Disc image' : 'Folder', dateOf(it.modified), it.inside ? 'In ' + it.inside : ''].filter(Boolean).join('  ·  ')
      : [it.next ? 'The next one' : !seen[it.id] ? '' : seen[it.id][0] < 0 ? 'Watched' : 'At ' + clock(seen[it.id][0]) + (seen[it.id][1] ? ' of ' + clock(seen[it.id][1]) : ''), it.duration ? clock(it.duration) + ' long' : '', String(it.container || '').toUpperCase(), sizeOf(it.size), dateOf(it.modified), (it.subtitles || []).length ? 'Subtitles beside it' + (subs.length ? ': ' + subs.join(', ') : '') : '', it.inside ? 'In ' + it.inside : ''].filter(Boolean).join('  ·  '));
  }

  // --- The letters --------------------------------------------------------------
  // Folders come before videos, each from A to Z: the rail shows the letters of
  // the ones you're among, and goes on from the folders' last to the videos' first.
  const rail = h('div', 'lib-rail', el);
  let letters = []; // [{ title, start, type }]; none when the list is short, or not by name
  let railType = '';
  let lit = null;
  function findLetters() {
    const f = here(), items = f.items || [];
    letters = [];
    if (sortNow().key === 'name' && !f.going && items.length > Math.floor(room / STEP) && !items.some(it => it.order)) {
      items.forEach((it, i) => {
        if (it.row || it.pinned) return;
        const title = letterOf(it.title), last = letters[letters.length - 1];
        if (!last || last.title !== title || last.type !== it.type) letters.push({ title, start: i, type: it.type });
      });
      if (letters.length < 2) letters = [];
    }
    railType = '';
    lit = null;
    rail.innerHTML = '';
    toggleClass(rail, 'on', letters.length > 0);
    if (!letters.length && zone === 'letters') zone = 'list';
  }
  // The one the focused row is under; -1 on what's on top of the list.
  const letterNow = () => { let n = -1; letters.forEach((l, i) => { if (here().index >= l.start) n = i; }); return n; };
  function lightRail() {
    if (!letters.length) return;
    const now = letters[Math.max(0, letterNow())];
    if (now.type !== railType) {
      railType = now.type;
      const mine = letters.filter(l => l.type === railType), step = Math.min(32, Math.floor(820 / mine.length));
      rail.innerHTML = '';
      rail.style.height = (step * mine.length + 20) + 'px';
      mine.forEach(l => {
        l.el = h('div', 'lib-letter', rail);
        l.el.style.height = l.el.style.lineHeight = step + 'px';
        l.el.textContent = l.title;
      });
    }
    if (lit === now.el) return;
    if (lit) lit.classList.remove('lit');
    lit = now.el;
    lit.classList.add('lit');
  }
  function toLetter(dir) {
    const now = letterNow();
    here().index = letters[now < 0 ? (dir > 0 ? 0 : letters.length - 1) : roundStep(now, letters.length, dir)].start;
    render();
  }

  // The whole folder drawn afresh (another one, or another order).
  function show() {
    const f = here();
    pool.forEach(p => { p.at = -1; });
    setText(where, (start ? [{ title: share.name }] : []).concat(trail.slice(0, -1)).map(x => x.title).join('  ›  '));
    setText(title, f.title);
    const shown = (f.items || []).filter(i => !i.pinned && (!i.row || f.going)); // these are counted where they are
    const folders = shown.filter(i => i.type === 'folder').length;
    const all = f.all ? f.all.length : 0;
    setText(sum, (f.items ? [count(folders, 'folder', 'folders'), count(shown.length - folders, 'video', 'videos'), shown.length < all ? 'of ' + all : ''].filter(Boolean).join('  ·  ') : '')
      + (f.busy ? (f.items && f.items.length ? '  ·  ' : '') + 'Searching…' : ''));
    track.classList.add('jump'); // to its place at once, not scrolling there
    findLetters();
    renderTools();
    render();
    track.offsetHeight; // eslint-disable-line no-unused-expressions
    track.classList.remove('jump');
  }

  // --- The toolbar ------------------------------------------------------------
  let zone = 'list'; // or 'tools', 'letters'
  let toolIndex = 0;
  let tools = [];
  // Kept while this share is open, whichever folder.
  let filter = { watched: 'any', kind: '', subs: '' };
  const filtersOn = () => (filter.watched !== 'any' && filter.watched !== 'new' ? 1 : 0) + (filter.kind ? 1 : 0) + (filter.subs ? 1 : 0);

  function passes(it) {
    if (it.type === 'folder') return true; // the way on
    const s = seen[it.id];
    if (filter.watched === 'new' && s && s[0] < 0) return false;
    if (filter.watched === 'started' && !(s && s[0] > 0)) return false;
    if (filter.watched === 'done' && !(s && s[0] < 0)) return false;
    if (filter.kind && String(it.container || '').toLowerCase() !== filter.kind) return false;
    return !filter.subs || (filter.subs === 'yes') === !!(it.subtitles || []).length;
  }

  // What's shown of a folder's items, in order; id: the one to stay on.
  function arrange(f, id) {
    if (!f.all) return;
    const at = id || (f.items && f.items[f.index] && idOf(f.items[f.index]));
    f.items = f.going ? f.all.slice() : sorted(f.all.filter(passes));
    if (f === trail[0] && !start) f.items = pinsOf(share).map(p => Object.assign({ type: 'folder', id: 'pin:' + p.path, pinned: true }, p)).concat(f.items);
    if (f === trail[0] && going.length) {
      const all = going.length > CONTINUE ? [{ type: 'folder', id: 'going', row: 'going', title: 'All to continue', count: going.length + ' videos' }] : [];
      f.items = going.slice(0, CONTINUE).concat(all, f.items);
    }
    const i = at ? f.items.findIndex(x => idOf(x) === at) : -1;
    f.index = Math.max(0, i >= 0 ? i : Math.min(f.index, f.items.length - 1));
  }
  function tellEmpty() {
    const f = here();
    say(f.busy || !f.items || f.items.length ? '' : f.all.length ? 'Nothing here matches the filter' : f.search ? 'Nothing found' : f.going ? 'Nothing to continue' : 'No videos here');
  }
  function arrangeAll() {
    trail.forEach(f => arrange(f));
    tellEmpty();
    show();
  }

  function renderTools() {
    toolsEl.innerHTML = '';
    tools = [];
    const add = (icon, label, run) => {
      const b = h('div', 'btn btn-sm', toolsEl);
      b.innerHTML = icon;
      h('span', '', b).textContent = label;
      tools.push({ el: b, run });
    };
    add(icons.search, 'Search', search);
    add(filter.watched === 'new' ? icons.check : icons.uncheck, 'Unwatched', () => { filter.watched = filter.watched === 'new' ? 'any' : 'new'; arrangeAll(); });
    add(icons.sort, sortText(sortNow()), openSorts);
    add(icons.shuffle, 'Shuffle', () => shuffle(here()));
    add(icons.filter, filtersOn() ? 'Filters (' + filtersOn() + ')' : 'Filter', openFilters);
    renderZone();
  }
  function renderZone() {
    toggleClass(el, 'in-tools', zone === 'tools');
    toggleClass(el, 'in-letters', zone === 'letters');
    tools.forEach((t, i) => toggleClass(t.el, 'focus', zone === 'tools' && i === toolIndex));
  }

  // The one in use again turns it round, as in a library.
  function openSorts() {
    const now = sortNow();
    showMenu({ title: 'Sort', subtitle: 'The one in use again turns it around', items: Object.keys(SORTS).map(key => {
      const mine = key === now.key;
      return { label: SORT_NAMES[key] + (mine ? '  ·  ' + sortText(now) : ''), on: mine, run: () => {
        store.set('folderSort', { key, turned: mine ? !now.turned : false });
        trail.forEach(f => { arrange(f); });
        here().index = 0; // the first, newest or largest
        show();
      } };
    }) });
  }

  function openFilters() {
    let dirty = false;
    const kinds = {};
    (here().all || []).forEach(i => { if (i.type === 'video' && i.container) kinds[String(i.container).toLowerCase()] = true; });
    if (filter.kind) kinds[filter.kind] = true;
    // ◀▶ or OK step through a row's values.
    const row = (name, key, values, labels, none) => {
      const it = { stay: true };
      const text = () => name + '  ·  ' + labels[values.indexOf(filter[key])];
      const set = () => { it.on = filter[key] !== none; relabel(it, text()); };
      it.adjust = dir => {
        filter[key] = values[(values.indexOf(filter[key]) + dir + values.length) % values.length];
        dirty = true;
        set();
      };
      it.run = () => it.adjust(1);
      set();
      return it;
    };
    const list = Object.keys(kinds).sort();
    const items = [
      row('Watched', 'watched', Object.keys(WATCHED), Object.keys(WATCHED).map(k => WATCHED[k]), 'any'),
      row('File type', 'kind', [''].concat(list), ['Any'].concat(list.map(k => k.toUpperCase())), ''),
      row('Subtitles beside it', 'subs', ['', 'yes', 'no'], ['Any', 'Yes', 'No'], ''),
    ];
    const clearable = filtersOn() > 0 || filter.watched !== 'any';
    if (clearable) items.unshift({ icon: icons.close, label: 'Clear all filters', run: () => { filter = { watched: 'any', kind: '', subs: '' }; arrangeAll(); } }, null);
    showMenu({ title: 'Filter', subtitle: 'Applied when you close this', items, focus: clearable ? 1 : 0, onClose: () => { if (dirty) arrangeAll(); } });
  }

  // What's found is a page of its own on the way: Back leaves it.
  async function search() {
    const f = here();
    const text = await showPrompt({ title: 'Search in ' + (f.search ? f.under : f.title), value: f.search || '' });
    if (!text || gone) return;
    const from = f.search ? trail[trail.length - 2] : f;
    if (f.search) trail.pop();
    trail.push({ search: text, under: from.title, path: from.path, title: '“' + text + '”', items: null, index: 0 });
    zone = 'list';
    load();
  }

  // The videos of a folder and those in it, in any order. f: a page of the way
  // here, or a folder in it. Not discs, whose extras would come too.
  async function shuffle(f) {
    if (starting || f.busy) return;
    const mine = ++asking;
    const found = [], until = Date.now() + SHUFFLE_MS;
    const keep = it => { if (it.type === 'video' && it.container !== 'dvd' && passes(it)) found.push(it); };
    setText(sum, 'Shuffling…');
    if (f.search || f.going) (f.items || []).forEach(keep);
    else {
      const queue = [f.path];
      let read = 0;
      while (queue.length && read < SHUFFLE_FOLDERS && Date.now() < until) {
        const some = queue.splice(0, SEARCH_AT_ONCE);
        read += some.length;
        const lists = await Promise.all(some.map(p => browse(share, p).then(usable, () => [])));
        if (gone || mine !== asking) return;
        lists.forEach(l => l.forEach(it => { if (it.type === 'folder') { if (!it.disc) queue.push(it.path); } else keep(it); }));
      }
      log('share: shuffle,', read, 'folders,', found.length, 'videos');
    }
    for (let i = found.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [found[i], found[j]] = [found[j], found[i]]; }
    if (!found.length) { showMenu({ title: f.title, subtitle: 'No videos to shuffle here' + (filtersOn() || filter.watched !== 'any' ? ' with that filter' : ''), center: true, items: [{ label: 'OK', run: () => {} }] }); show(); return; }
    await open(found[0], 0, found.slice(1, 101));
    if (!gone) show();
  }

  async function searchFolders(f, mine) {
    const words = plainText(f.search).split(' ').filter(Boolean);
    const until = Date.now() + SEARCH_MS;
    const queue = [{ path: f.path, inside: [] }];
    let read = 0, failed = 0, drawn = 0, cut = false;
    f.all = [];
    f.items = [];
    f.busy = true;
    show();
    const look = async at => {
      let items = [];
      read++;
      try { items = usable(await browse(share, at.path)); } catch (e) { failed++; if (at.path === f.path) throw e; }
      if (gone || mine !== asking) return;
      const before = f.all.length;
      items.forEach(it => {
        if (it.type === 'folder' && !it.disc) queue.push({ path: it.path, inside: at.inside.concat(it.title) });
        const t = plainText(it.title);
        if (words.every(w => t.indexOf(w) >= 0)) f.all.push(Object.assign({}, it, { inside: at.inside.join(' › ') }));
      });
      // Drawn as they come, a few times a second at most.
      if (f.all.length > before && Date.now() - drawn > 300) { drawn = Date.now(); arrange(f); show(); }
    };
    while (queue.length && !gone && mine === asking) {
      if (read >= SEARCH_FOLDERS || Date.now() > until) { cut = true; break; }
      await Promise.all(queue.splice(0, SEARCH_AT_ONCE).map(look));
    }
    if (gone || mine !== asking) return;
    f.busy = false;
    log('share search:', read + ' folders,', f.all.length + ' found', failed ? failed + ' unreadable' : '', cut ? 'stopped early' : '');
    arrange(f);
    tellEmpty();
    if (cut && !f.items.length) say('Nothing found in the first ' + read + ' folders');
    show();
  }

  function say(text, bad) {
    problem = !!bad;
    setText(note, text || '');
    toggleClass(note, 'bad', problem);
  }

  const usable = r => (Array.isArray(r.items) ? r.items : []).filter(i => i && i.title && (i.type === 'folder' ? i.path : i.type === 'video' && i.url));

  // Reads the folder; focusId: the item to land on (else the place it had).
  async function load(focusId) {
    const f = here();
    const mine = ++asking;
    say('');
    show();
    // Most folders answer before this shows.
    const slow = setTimeout(() => { if (mine === asking && !gone && !f.search) say('Opening…'); }, 400);
    try {
      if (f.search) { await searchFolders(f, mine); return; }
      if (f.going) { f.all = going; arrange(f, focusId); tellEmpty(); show(); return; }
      const r = await browse(share, f.path);
      if (gone || mine !== asking) return;
      f.all = usable(r);
      arrange(f, focusId);
      tellEmpty();
      show();
      if (f === trail[0]) findGoing();
    } catch (e) {
      if (gone || mine !== asking) return;
      warn('share folder', e);
      f.items = f.all = null;
      f.busy = false;
      say(e.message + '.  OK tries again', true);
      show();
    } finally { clearTimeout(slow); }
  }

  function up() {
    if (trail.length === 1) return false;
    trail.pop();
    asking++;
    if (here().items && !here().busy) { tellEmpty(); show(); } else load(); // a search left half way: again
    return true;
  }

  // at: where from, in ms; asks when you were part way.
  // list: what plays after it; else the ones that go on from it by name.
  async function open(it, at, list) {
    if (it.id === 'going') { trail.push({ going: true, path: start ? start.path : '', title: 'Continue watching', items: null, index: 0 }); load(); return; }
    if (at == null && it.row) at = it.next ? 0 : (seen[it.id] || [0])[0]; // that's what it's there for
    if (it.type === 'folder') {
      trail.push({ path: it.path, title: it.title, items: null, index: 0 });
      load();
      return;
    }
    const s = seen[it.id];
    if (at == null && s && s[0] > 0) {
      showMenu({ title: it.title, fit: true, items: [
        { icon: icons.play, label: 'Resume from ' + clock(s[0]), run: () => open(it, s[0], list) },
        { icon: icons.restart, label: 'Play from the start', run: () => open(it, 0, list) },
      ] });
      return;
    }
    if (starting) return;
    starting = true;
    try {
      const video = await playable(share, it);
      if (gone) return;
      log('share: play', it.container || '', sizeOf(it.size));
      played = idOf(it);
      const beside = () => it.beside || here().all.filter(x => x.type === 'video' && (x.inside || '') === (it.inside || '')).sort(SORTS.name[2]);
      const next = (list || following(it, beside())).map(x => ({ type: 'clip', title: x.title, ready: async () => { const v = await playable(share, x); played = x.id; return v; } }));
      if (next.length) log('share:', next.length, 'to play after it');
      router.push(PlayerScreen(video, { offset: at || 0, queue: next }));
    } catch (e) {
      if (!gone) showMenu({ title: it.title, subtitle: e.message, center: true, items: [{ label: 'OK', run: () => {} }] });
    } finally { starting = false; }
  }

  // ⋯ on the focused one.
  function options() {
    const f = here();
    if (!f.items || f.busy) return;
    const it = f.items[f.index];
    if (it && it.id === 'going') return;
    const video = it && it.type === 'video' ? it : null;
    const mark = ms => { setSeen(share, video.id, ms); seen = seenOf(share); arrangeAll(); findGoing(); };
    const done = video && seen[video.id] && seen[video.id][0] < 0;
    const folder = it && it.type === 'folder' ? it : null;
    const pinned = folder && pinsOf(share).find(p => p.path === folder.path);
    const go = video && video.row ? [
      { icon: icons.restart, label: 'Play from the start', run: () => open(video, 0) },
      { icon: icons.folder, label: 'Go to its folder', run: () => { trail.push({ path: video.folder, title: video.folder.split('/').pop() || share.name, items: null, index: 0 }); load(video.id); } },
      { icon: icons.close, label: 'Remove from what to continue', run: () => { leaveOut(share, video.source); findGoing(); } },
    ] : [];
    const after = video && !video.row ? f.items.slice(f.index + 1).filter(x => x.type === 'video' && !x.row) : [];
    const pin = (on, home) => {
      const way = (start ? [start.inside, start.title] : []).filter(Boolean).concat(trail.slice(1).filter(x => !x.search && !x.going).map(x => x.title), folder.inside || []);
      setPin(share, Object.assign({}, folder, { inside: folder.pinned ? folder.inside : way.join(' › '), home }), on);
      arrange(trail[0]);
      tellEmpty();
      show();
    };
    showMenu({ title: it ? it.title : f.title, fit: true, items: (video ? go.concat([
      done ? { icon: icons.uncheck, label: 'Mark as unwatched', run: () => mark(0) } : { icon: icons.check, label: 'Mark as watched', run: () => mark(-1) },
    ]).concat(after.length ? [{ icon: icons.play, label: 'Play from here', run: () => open(video, seen[video.id] && seen[video.id][0] > 0 ? seen[video.id][0] : 0, after) }] : []) : folder ? [{ icon: icons.pin, label: pinned ? 'Unpin' : 'Pin to the top of ' + share.name, run: () => pin(!pinned, false) },
      pinned && pinned.home ? { icon: icons.home, label: 'Remove from Home\'s menu', run: () => pin(true, false) } : { icon: icons.home, label: 'Show in Home\'s menu', run: () => pin(true, true) }].concat(folder.disc ? [] : [{ icon: icons.shuffle, label: 'Shuffle what\'s in it', run: () => shuffle({ path: folder.path, title: folder.title }) }]) : []).concat([{ icon: icons.restart, label: f.search ? 'Search again' : 'Read the folder again', run: () => load(it && idOf(it)) }]) });
  }

  function move(dir, by = 1) {
    const f = here();
    if (!f.items || !f.items.length) return;
    f.index = by === 1 ? roundStep(f.index, f.items.length, dir) : Math.max(0, Math.min(f.items.length - 1, f.index + dir * by));
    render();
  }

  load();

  return {
    el,
    name: 'folder',
    onKey(action) {
      moved = true;
      if (zone === 'tools') {
        switch (action) {
          case 'left': toolIndex = roundStep(toolIndex, tools.length, -1); renderZone(); return true;
          case 'right': toolIndex = roundStep(toolIndex, tools.length, 1); renderZone(); return true;
          case 'enter': tools[toolIndex].run(); return true;
          case 'back': if (!here().items || !here().items.length) { zone = 'list'; renderZone(); return up(); } // falls through
          case 'down': zone = 'list'; renderZone(); return true;
          case 'up': return false; // the Home button
          case 'yellow': openSorts(); return true;
        }
        return true;
      }
      if (zone === 'letters') {
        switch (action) {
          case 'up': case 'pageup': toLetter(-1); return true;
          case 'down': case 'pagedown': toLetter(1); return true;
          case 'left': case 'enter': case 'back': zone = 'list'; renderZone(); return true;
        }
        return true;
      }
      const page = Math.floor(room / STEP) - 1;
      switch (action) {
        case 'up':
          if (!here().items || here().index === 0) { if (fresh()) { zone = 'tools'; renderZone(); } return true; }
          move(-1, holdJump(4)); return true;
        case 'down': move(1, holdJump(4)); return true;
        case 'pageup': if (letters.length) toLetter(-1); else move(-1, page); return true;
        case 'pagedown': if (letters.length) toLetter(1); else move(1, page); return true;
        case 'left': if (!letters.length) move(-1, page); return true; // back from the letters: not a page up with one press too many
        case 'right':
          if (!letters.length) { move(1, page); return true; }
          if (letterNow() < 0) here().index = letters[0].start;
          zone = 'letters'; renderZone(); render(); return true;
        case 'enter': {
          const f = here();
          if (problem) load(); else if (f.items && f.items[f.index]) open(f.items[f.index]);
          return true;
        }
        case 'play': case 'playpause': {
          const it = here().items && here().items[here().index];
          if (it && it.type === 'video') open(it);
          return true;
        }
        case 'yellow': openSorts(); return true;
        case 'menu': options(); return true;
        case 'back': return up();
        default: return false;
      }
    },
    // Back from the player: how far you got.
    onShow() {
      seen = seenOf(share);
      if (!here().items || here().busy) return;
      const was = played;
      if (played) arrange(here(), played);
      played = '';
      arrangeAll();
      moved = false;
      if (!/^go:/.test(was)) moved = true;
      findGoing();
    },
    destroy() { gone = true; },
  };
}
