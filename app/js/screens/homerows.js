// Settings → Home → Rows on Home: every row Home has, with its posters. OK
// picks one up, ▲▼ carry it, OK puts it down (Back: where it was); the eye
// beside it shows or hides it; holding OK lists what can be done with it.
// Under them the hidden rows that aren't up just now, then Add (award winners,
// collections and playlists) and Back to the usual order. Saved per user (util/shelves.js).
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { session, serverOf } from '../session.js';
import { W, H } from '../util/screen.js';
import * as icons from '../ui/icons.js';
import * as router from '../router.js';
import { roundStep } from '../input.js';
import { showMenu } from '../ui/menu.js';
import { useAmbience } from '../ui/backdrop.js';
import { error } from '../util/log.js';
import { shelves, shelfFor, setShelfOnHome, homeRows, setHomeRows, arrangeHubs, withShelfRows, nameThemed, isThemed, isHidden, hideKey, ALL_THEMED } from '../util/shelves.js';
import { AWARD_ROWS, awardRow, forgetAwardRow } from '../plex/awardrows.js';
import { smartRows, EARLY, SMART } from '../plex/smartrows.js';
import { airingRows, AIRING } from '../plex/airing.js';
import { inProgressHub, IN_PROGRESS } from '../plex/inprogress.js';
import { homeRow as seerrRow, onRowChange as onSeerrRow, ROW_ID as SEERR_ROW } from '../plex/seerr.js';
import { sharedHubs, mergeHubs } from '../plex/shared.js';

const GRIP = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M5 7.5h14M5 12h14M5 16.5h14"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 5v14M5 12h14"/></svg>';
const STEP = 144;       // a row and the gap under it
const SMALL = 96;       // ...of the small ones under the rows
const TOP = 212;        // the list's clip (app.css .hr-clip), with PAD over the first row
const PAD = 24;
const CARD = W - 404;   // a row's card (app.css .hr-card)
const POSTER = 78;      // a poster and its gap
const MOST = 14;        // posters kept per row
const isContinue = hb => /continue|ondeck/i.test(hb.hubIdentifier);

// What a hidden row was called, from before its name was kept with it.
const NAMES = {
  [AIRING.aired]: 'Recently aired', [AIRING.soon]: 'Airing soon', [IN_PROGRESS]: 'In progress', [SEERR_ROW]: 'Requests',
  [SMART.top]: 'Top 10 on your server this week', [SMART.because]: 'Because you watched', [SMART.series]: 'Film series',
};
function nameOf(key, names) {
  if (key === ALL_THEMED) return 'All of Plex\'s themed rows';
  if (key.indexOf('themed:') === 0) return key.slice(7);
  if ((names || {})[key] || NAMES[key]) return (names || {})[key] || NAMES[key];
  const mood = key.indexOf(SMART.mood) === 0 ? key.slice(SMART.mood.length).replace(/-/g, ' ') : '';
  return mood ? mood.charAt(0).toUpperCase() + mood.slice(1) : key;
}

export function HomeRowsScreen({ onClose } = {}) {
  const server = session.server;
  const el = h('div', 'screen homerows');
  const ambience = useAmbience();
  h('h1', 'hr-title', el).textContent = 'Rows on Home';
  const hint = h('div', 'hr-hint', el);
  const clip = h('div', 'hr-clip', el);
  const track = h('div', 'hr-track', clip);
  const spinner = h('div', 'spinner on', el);

  let alive = true;
  let loading = true;
  let base = [];       // every row Home could have, in the usual order
  let rows = [];       // [{ id, hub, title, note, posters, shown, shelf, el… }] as ordered
  let gone = [];       // hidden ones that aren't up: [{ key, name, shown, el }]
  let actions = [];
  let extras = null;   // the playlists and collections there are, once they've come
  let index = 0;       // over rows, gone and actions
  let onEye = false;
  let held = -1;       // picked up: where it was
  let fits = 0;        // posters that fit after the names
  let stale = false;   // rows changed in the background while one was held

  const count = () => rows.length + gone.length + actions.length;
  const goneHead = h('div', 'hr-head', track);
  goneHead.textContent = 'Hidden, and not on Home right now';

  // --- Loading ----------------------------------------------------------

  async function shelfHub(sh) {
    if (sh.kind === 'award') {
      const hub = { hubIdentifier: 'shelf:' + sh.ratingKey, title: sh.title, key: sh.ratingKey, Metadata: [] };
      try {
        const got = await awardRow(server, await server.sections(), sh.ratingKey, { now: true });
        return Object.assign(hub, { Metadata: got.items, more: got.total > got.items.length });
      } catch (e) {
        return Object.assign(hub, { failed: true });
      }
    }
    const key = sh.kind === 'playlist' ? '/playlists/' + sh.ratingKey + '/items' : '/library/collections/' + sh.ratingKey + '/children';
    const hub = { hubIdentifier: 'shelf:' + sh.ratingKey, title: sh.title, key, Metadata: [] };
    try {
      const { items, total } = await server.page(key, 0, 24);
      return Object.assign(hub, { Metadata: items, more: total > items.length });
    } catch (e) {
      // Deleted in Plex, or another server's: said here, left out of Home.
      return Object.assign(hub, { missing: e.status === 404, failed: e.status !== 404 });
    }
  }

  // As Home puts them together (screens/home.js load), hidden ones too.
  async function load() {
    try {
      const sections = await server.sections();
      const [hubs, others, shelfHubs, inProgress] = await Promise.all([
        server.hubs(), session.shared.length ? sharedHubs() : [],
        Promise.all(shelves().filter(sh => sh.onHome).map(shelfHub)), inProgressHub(server, sections),
      ]);
      if (!alive) return;
      nameThemed(hubs);
      const smart = smartRows(server, sections, reload);
      const early = (inProgress ? [inProgress] : []).concat(airingRows(server, sections, reload), smart.filter(hb => EARLY.indexOf(hb.hubIdentifier) >= 0));
      const requests = seerrRow();
      base = withShelfRows(mergeHubs(hubs, others), shelfHubs.concat(early, requests ? [requests] : []))
        .concat(smart.filter(hb => EARLY.indexOf(hb.hubIdentifier) < 0));
      loading = false;
      toggleClass(spinner, 'on', false);
      arrange();
      if (!extras) loadExtras(sections);
    } catch (e) {
      error('rows on home failed', e);
      if (!alive || !loading) return;
      toggleClass(spinner, 'on', false);
      setText(hint, 'Couldn\'t load from ' + server.name + '. Back, then try again.');
    }
  }

  // Rows made in the background are ready: in, but never under a moving hand.
  function reload() {
    if (!alive || loading) return;
    if (held >= 0) stale = true; else load();
  }

  async function loadExtras(sections) {
    const [lists, cols] = await Promise.all([
      server.playlists().catch(() => []),
      Promise.all(sections.map(s => server.collections(s.key, 0, 100).then(r => r.items.map(c => ({
        item: Object.assign({ librarySectionID: s.key }, c), note: s.title, icon: icons.collection })), () => []))),
    ]);
    extras = lists.map(p => ({ item: p, note: 'Playlist', icon: icons.list })).concat([].concat.apply([], cols));
  }

  // --- Drawing ----------------------------------------------------------

  const posterOf = m => (m.type === 'episode' ? m.grandparentThumb || m.parentThumb || m.thumb : m.thumb || m.parentThumb || m.composite || m.art);

  function makeRow(hub) {
    const items = hub.Metadata || [];
    const shelf = hub.hubIdentifier.indexOf('shelf:') === 0 ? shelfFor(hub.hubIdentifier.slice(6)) : null;
    const n = hub.missing ? 'Not found on this server' : hub.failed ? 'Couldn\'t load it' : items.length === 1 ? '1 title' : items.length + (hub.more ? '+' : '') + ' titles';
    const r = {
      id: hub.hubIdentifier, hub, title: hub.title, shelf,
      note: (shelf ? (shelf.kind === 'playlist' ? 'Playlist  ·  ' : shelf.kind === 'award' ? 'Awards  ·  ' : 'Collection  ·  ') : '') + n,
      posters: items.map(m => ({ path: posterOf(m), server: serverOf(m) })).filter(p => p.path && p.server).slice(0, MOST),
      shown: !isHidden(hub, homeRows().hidden),
    };
    r.el = h('div', 'hr-row', track);
    r.card = h('div', 'hr-card', r.el);
    h('div', 'hr-grip', r.card).innerHTML = GRIP;
    const names = h('div', 'hr-names', r.card);
    r.nameEl = h('span', 'hr-name', names);
    r.nameEl.textContent = r.title;
    r.noteEl = h('span', 'hr-note', names);
    r.noteEl.textContent = r.note;
    r.strip = h('div', 'hr-posters', r.card);
    r.eye = h('div', 'hr-eye', r.el);
    return r;
  }

  function arrange() {
    const id = focusId();
    const now = homeRows();
    track.innerHTML = '';
    track.appendChild(goneHead);
    rows = arrangeHubs(base, { keepHidden: true }).map(makeRow);
    const known = new Set(base.map(hideKey).concat(base.some(isThemed) ? [ALL_THEMED] : []));
    gone = now.hidden.filter(k => !known.has(k) && !/^[a-z]+\.curated\b/.test(k)).map(key => {
      const g = { key, name: nameOf(key, now.names), shown: false, el: h('div', 'hr-small hr-gone', track) };
      h('span', '', g.el).textContent = g.name;
      g.eye = h('i', '', g.el);
      return g;
    });
    actions = [[PLUS, 'Add award winners, a collection or a playlist', openAdd], [icons.restart, 'Back to the usual order, all shown', reset]].map(([icon, label, run]) => {
      const a = { run, el: h('div', 'hr-small hr-action', track) };
      a.el.innerHTML = icon;
      h('span', '', a.el).textContent = label;
      return a;
    });
    measure();
    const at = rows.findIndex(r => r.id === id);
    index = Math.max(0, Math.min(at >= 0 ? at : index, count() - 1));
    if (index >= rows.length) onEye = false;
    render(true);
  }
  const focusId = () => (rows[index] ? rows[index].id : null);

  // The longest name's width: every name shows whole, and the posters start
  // at the same place in each row, as many as fit after it.
  function measure() {
    const widest = Math.max.apply(null, [300].concat(rows.map(r => Math.max(r.nameEl.offsetWidth, r.noteEl.offsetWidth))));
    const nameW = Math.min(CARD - 320, widest + 6);
    track.style.setProperty('--name', nameW + 'px');
    fits = Math.max(0, Math.min(MOST, Math.floor((CARD - 80 - nameW - 48 + 10) / POSTER)));
  }

  // Posters only for the rows near the screen; kept once there.
  function fillPosters(r) {
    if (r.filled === fits) return;
    r.filled = fits;
    r.strip.innerHTML = '';
    r.posters.slice(0, fits).forEach(p => {
      const img = h('img', '', r.strip);
      img.alt = '';
      img.onload = () => img.classList.add('in');
      img.src = p.server.image(p.path, 136, 204);
    });
  }

  // Where each entry starts: the rows, the hidden ones that aren't there
  // (under their heading), then Add and Reset.
  function yOf(i) {
    if (i < rows.length) return i * STEP;
    const y = rows.length * STEP + (gone.length ? 60 : 0) + (i - rows.length) * SMALL;
    return i >= rows.length + gone.length ? y + 16 : y;
  }

  function hintText() {
    const r = rows[index];
    if (held >= 0) return '▲ ▼ move it, OK puts it there. Back leaves it where it was.';
    if (!r) {
      const g = gone[index - rows.length];
      return g ? (g.shown ? 'It shows again when it next comes. OK hides it.' : 'OK lets this row show again when it next comes.') : 'OK picks a row up to move it. The eye beside it shows or hides it.';
    }
    if (onEye) return 'OK ' + (r.shown ? 'hides' : 'shows') + ' this row.';
    return r.shelf ? 'OK picks it up to move it. Hold OK to take it off Home.' : 'OK picks it up to move it. ▶ the eye shows or hides it.';
  }

  // still: no gliding (a new list).
  function render(still) {
    toggleClass(track, 'still', !!still);
    const view = H - TOP;
    const last = count() - 1;
    const most = Math.max(0, yOf(last) + 80 + PAD + 60 - view);
    const scroll = Math.max(0, Math.min(most, yOf(index) - 2 * STEP));
    rows.forEach((r, i) => {
      const on = i === index;
      setTransform(r.el, 'translateY(' + yOf(i) + 'px)');
      toggleClass(r.el, 'focus', on && !onEye);
      toggleClass(r.el, 'eye-focus', on && onEye);
      toggleClass(r.el, 'held', on && held >= 0);
      toggleClass(r.el, 'off', !r.shown);
      const eye = r.shown ? icons.eye : icons.eyeOff;
      if (r.eyeIcon !== eye) { r.eyeIcon = eye; r.eye.innerHTML = eye; }
      if (yOf(i) > scroll - 2 * STEP && yOf(i) < scroll + view + 2 * STEP) fillPosters(r);
    });
    goneHead.style.display = gone.length ? '' : 'none';
    setTransform(goneHead, 'translateY(' + (rows.length * STEP + 14) + 'px)');
    gone.forEach((g, k) => {
      setTransform(g.el, 'translateY(' + yOf(rows.length + k) + 'px)');
      toggleClass(g.el, 'focus', rows.length + k === index);
      toggleClass(g.el, 'off', !g.shown);
      g.eye.innerHTML = g.shown ? icons.eye : icons.eyeOff;
    });
    actions.forEach((a, k) => {
      setTransform(a.el, 'translateY(' + yOf(rows.length + gone.length + k) + 'px)');
      toggleClass(a.el, 'focus', rows.length + gone.length + k === index);
    });
    toggleClass(track, 'holding', held >= 0);
    setTransform(track, 'translateY(' + -scroll + 'px)');
    setText(hint, hintText());
    if (still) track.getBoundingClientRect(); // placed before gliding is back on
    if (still) toggleClass(track, 'still', false);
  }

  // --- Changing ---------------------------------------------------------

  // Rows that aren't up today keep their place after the one they followed.
  function saveOrder() {
    const now = homeRows();
    const ids = rows.map(r => r.id);
    let before = null;
    now.order.forEach(id => {
      if (ids.indexOf(id) < 0) ids.splice(before === null ? 0 : ids.indexOf(before) + 1, 0, id);
      before = id;
    });
    setHomeRows(Object.assign(now, { order: ids }));
  }

  function hide(list) { // [[key, name]…]
    const now = homeRows();
    now.names = Object.assign({}, now.names);
    list.forEach(([key, name]) => {
      if (now.hidden.indexOf(key) < 0) now.hidden = now.hidden.concat([key]);
      if (name) now.names[key] = name; // for when the row isn't up
    });
    keep(now);
  }

  function unhide(keys) {
    const now = homeRows();
    now.hidden = now.hidden.filter(k => keys.indexOf(k) < 0);
    now.names = Object.assign({}, now.names);
    keys.forEach(k => { delete now.names[k]; });
    keep(now);
  }

  function keep(now) {
    setHomeRows(now);
    rows.forEach(r => { r.shown = !isHidden(r.hub, now.hidden); });
    render();
  }

  function toggleRow(r) {
    if (!r.shown) {
      // One themed row back while all are hidden: the others up now stay hidden.
      const all = isThemed(r.hub) && homeRows().hidden.indexOf(ALL_THEMED) >= 0;
      if (all) hide(rows.filter(x => x !== r && isThemed(x.hub)).map(x => [hideKey(x.hub), x.title]));
      unhide([hideKey(r.hub)].concat(all ? [ALL_THEMED] : []));
      return;
    }
    if (!isThemed(r.hub)) { hide([[hideKey(r.hub), r.title]]); return; }
    showMenu({ title: r.title, subtitle: 'Plex changes this row\'s theme through the year.', items: [
      { icon: icons.eyeOff, label: 'Hide only ' + r.title, run: () => hide([[hideKey(r.hub), r.title]]) },
      { icon: icons.eyeOff, label: 'Hide all of Plex\'s themed rows', run: () => hide([[ALL_THEMED, '']]) },
    ] });
  }

  function toggleGone(g) {
    g.shown = !g.shown;
    if (g.shown) unhide([g.key]); else hide([[g.key, g.key.indexOf('themed:') === 0 ? '' : g.name]]);
  }

  function reset() {
    setHomeRows({ order: [], hidden: [] });
    index = 0;
    rows = []; // focus goes to the top, not along with a row
    arrange();
  }

  function openAdd() {
    const say = text => showMenu({ title: 'Add a row', subtitle: text, items: [{ icon: icons.check, label: 'OK', run: () => {} }] });
    const isOff = item => !rows.some(r => r.id === 'shelf:' + item.ratingKey);
    const awards = AWARD_ROWS.filter(isOff);
    const off = (extras || []).filter(x => isOff(x.item));
    if (!off.length && !awards.length) { say('They\'re all on Home already.'); return; }
    const first = awards.length ? [{ icon: icons.star, label: 'Award winners and nominees…', run: () => showMenu({
      title: 'Awards', subtitle: 'From your libraries, a different few each day.', oneLine: true, items: awards.map(a => ({ label: a.title, run: () => add(a) })),
    }) }] : [];
    showMenu({ title: 'Add a row', subtitle: 'It goes after Continue Watching; pick it up to move it.', oneLine: true,
      items: first.concat(off.map(x => ({ icon: x.icon, label: x.item.title, end: x.note === 'Playlist' ? 'Playlist' : 'Collection', run: () => add(x.item) }))) });
  }

  async function add(item) {
    setShelfOnHome(item, true);
    const sh = shelfFor(item.ratingKey);
    if (!sh) return;
    const hub = await shelfHub(sh);
    if (!alive || rows.some(r => r.id === hub.hubIdentifier)) return;
    base.splice(base.findIndex(isContinue) + 1, 0, hub);
    const at = rows.findIndex(r => isContinue(r.hub)) + 1;
    rows.splice(at, 0, makeRow(hub));
    // Something picked up meanwhile stays under the thumb.
    if (held >= 0) { if (held >= at) held++; if (index >= at) index++; } else { index = at; onEye = false; saveOrder(); }
    measure();
    render();
  }

  function remove(r) {
    unhide([r.id]); // added again later, it shows
    setShelfOnHome(r.shelf, false);
    if (r.shelf.kind === 'award') forgetAwardRow(server, r.shelf.ratingKey);
    base = base.filter(hb => hb.hubIdentifier !== r.id);
    rows = rows.filter(x => x !== r);
    track.removeChild(r.el);
    onEye = false;
    index = Math.min(index, count() - 1);
    measure();
    render();
  }

  // Holding OK on a row: what can be done with it.
  function openMenu(r) {
    const items = [
      { icon: GRIP, label: 'Move', run: () => { onEye = false; held = index; render(); } },
      { icon: r.shown ? icons.eyeOff : icons.eye, label: r.shown ? 'Hide' : 'Show', run: () => toggleRow(r) },
    ];
    if (r.shelf) items.push(null, { icon: icons.close, label: 'Take off Home', run: () => remove(r) });
    showMenu({ title: r.title, subtitle: r.shelf && r.shelf.kind !== 'award' && !r.hub.missing ? 'Taken off Home, it stays on your server.' : null, items });
  }

  function putDown(back) {
    const from = held;
    held = -1;
    if (back) { rows.splice(from, 0, rows.splice(index, 1)[0]); index = from; }
    else if (from !== index) saveOrder();
    render();
    if (stale) { stale = false; load(); }
  }

  const offRow = onSeerrRow(() => { if (!base.some(hb => hb.hubIdentifier === SEERR_ROW)) reload(); });
  load();

  return {
    el,
    name: 'homerows',
    onShow() { ambience.restore(); },
    onKey(action) {
      if (action === 'back') {
        if (held >= 0) putDown(true); else router.back();
        return true;
      }
      if (loading) return true;
      const r = rows[index];
      if (action === 'up' || action === 'down') {
        const to = index + (action === 'up' ? -1 : 1);
        if (held >= 0) {
          if (!rows[to]) return true;
          rows.splice(to, 0, rows.splice(index, 1)[0]);
          index = to;
        } else {
          index = roundStep(index, count(), action === 'up' ? -1 : 1);
          if (index >= rows.length) onEye = false;
        }
        render();
      } else if (action === 'right' || action === 'left') {
        if (held < 0 && r) { onEye = action === 'right'; render(); }
      } else if (action === 'menu') {
        if (held < 0 && r) openMenu(r);
      } else if (action === 'enter') {
        if (!r) {
          const g = gone[index - rows.length];
          if (g) toggleGone(g); else actions[index - rows.length - gone.length].run();
        } else if (held >= 0) putDown(false);
        else if (onEye) toggleRow(r);
        else { held = index; render(); }
      }
      return true;
    },
    destroy() { alive = false; offRow(); if (onClose) onClose(); },
  };
}
