// A movie or show that isn't in the library, as Seerr (TMDB) has it:
// the backdrop, poster, title, tagline, year, runtime, genres,
// ratings and story, where it stands in Seerr (each season of a show), and
// Request. Opened from Search's "Not in your library", Home's Requests row,
// and the Watchlist's and Explore's titles that aren't here.
import { addClock } from '../ui/clock.js';
import { h, setText, setMeta, toggleClass, fitTitle, setTransform, escapeHtml } from '../util/dom.js';
import { Row } from '../ui/row.js';
import { useAmbience, HeroArt } from '../ui/backdrop.js';
import { session } from '../session.js';
import { duration } from '../util/format.js';
import { renderRatings } from '../ui/ratings.js';
import * as icons from '../ui/icons.js';
import { discoverId, discoverTrailer, trailerStream, onWatchlist, setWatchlisted, rateDiscover, watchState, loadDetails, reviewsFor, related, whereToWatch } from '../plex/discover.js';
import { reviewPanel } from './reviews.js';
import { openPerson, openTitle } from '../nav.js';
import { showRating, starIcons } from '../ui/rating.js';
import { logWatched, redate, unwatch } from '../ui/watchlog.js';
import { showMenu } from '../ui/menu.js';
import * as seerr from '../plex/seerr.js';
import { openRequest } from '../ui/request.js';
import { error } from '../util/log.js';
import * as router from '../router.js';
import { PlayerScreen } from './player.js';

export function RequestTitleScreen(initial, { openItem }) {
  const el = h('div', 'screen detail request-page');
  const ambience = useAmbience();
  const art = new HeroArt(el, 'hero-art detail-art');
  const poster = h('div', 'request-poster', el);
  // No poster, or one that won't load: the title on a blank card, as Plex does.
  const posterPh = h('div', 'poster-ph', poster);
  const posterImg = h('img', '', poster);
  posterImg.onload = () => { posterImg.style.visibility = ''; };
  posterImg.onerror = () => { posterImg.style.visibility = 'hidden'; };
  const body = h('div', 'detail-body request-body', el);
  const pageClock = addClock(el, { page: true });
  const title = h('h1', 'detail-title', body);
  const sub = h('div', 'detail-sub', body);
  const metaRow = h('div', 'detail-meta', body);
  const meta = h('span', '', metaRow);
  const ratingsEl = h('span', 'ratings', metaRow);
  const status = h('div', 'request-status', body);
  const providers = h('div', 'request-providers', body);
  const summary = h('p', 'detail-summary', body);
  const seasonsEl = h('div', 'request-seasons', body);
  const buttonsEl = h('div', 'detail-buttons', body);
  // As on a title page: Cast & Crew, Ratings & Reviews, then Plex's
  // neighbours of it. zone: the focused row, -1 the buttons.
  const shelvesEl = h('div', 'detail-shelves request-shelves', body);
  const panel = reviewPanel(el);
  const shelves = [];
  let zone = -1;

  let alive = true;
  let ref = initial.seerr || null;
  let t = null;
  let failed = '';
  let ratings = [];
  let watchlisted = null;
  let trailer = null; // its trailer in Plex's catalogue, once found
  let myRating = null; // your plex.tv rating, 1–10 (0 none); null until known
  let watched = null;  // watched in plex.tv; null until known
  let where = null;    // where it's streaming (whereToWatch)
  let details = null;  // Plex's catalogue record (loadShelves)
  let buttons = [];
  let index = 0;
  const wlId = discoverId(initial);
  // The buttons show together once every lookup behind them is in (or after
  // READY_MS): one by one they pushed each other along the row.
  const READY_MS = 2500;
  const pending = new Set(['title'].concat(wlId ? ['trailer', 'where', 'watchlist', 'state'] : []));
  let ready = false;
  const settled = name => {
    pending.delete(name);
    if (!pending.size) showButtons();
  };
  function showButtons() {
    if (ready || !alive) return;
    ready = true;
    toggleClass(buttonsEl, 'waiting', false);
    renderButtons();
  }
  toggleClass(buttonsEl, 'waiting', true);
  const readyTimer = setTimeout(showButtons, READY_MS);
  const server = () => session.server;
  const img = (path, w, hh) => (path ? server().image(path, w, hh) : '');

  // Its age rating, from Plex's catalogue (Seerr sends none).
  const rated = () => (details && details.contentRating) || initial.contentRating || '';

  function metaText() {
    const parts = [];
    const year = (t && t.year) || initial.year;
    if (year) parts.push(String(year));
    if (rated()) parts.push(rated());
    parts.push(initial.type === 'movie' ? 'Movie' : 'TV show');
    if (t && t.ref.type === 'tv' && t.seasons.length) parts.push(t.seasons.length + (t.seasons.length === 1 ? ' season' : ' seasons'));
    if (t && t.runtime > 0) parts.push(duration(t.runtime * 60000));
    return parts.concat(((t && t.genres) || []).slice(0, 3)).join('  ·  ');
  }

  function statusText() {
    if (!t) return failed || !seerr.enabled() ? '' : 'Checking request status…';
    if (t.ratingKey && t.status.media === 5) return 'In your library';
    return seerr.describe(t.status, 'Not in your library');
  }

  // Where it's streaming, as Plex lists it (not once it's in the library):
  // the services a subscription covers. Where to watch has them all.
  const inLibrary = () => !!(t && t.ratingKey && t.status.media === 5);
  function renderProviders() {
    const list = !where || inLibrary() ? [] : where.streaming;
    const key = list.map(s => s.name).join('|');
    if (providers._key === key) return;
    providers._key = key;
    providers.textContent = '';
    if (!list.length) return;
    h('span', 'request-providers-label', providers).textContent = 'Streaming on';
    list.slice(0, 4).forEach(s => {
      const one = h('span', 'request-provider', providers);
      if (s.icon) h('img', '', one).src = s.icon;
      h('span', '', one).textContent = s.name;
    });
    if (list.length > 4) h('span', 'request-provider', providers).textContent = '+' + (list.length - 4);
  }

  // Every service that has it, with its icon and what it asks. A list to
  // read: Velox can't open the services' own apps on the title.
  function showWhere() {
    const rows = list => list.map(s => ({
      label: s.name, end: escapeHtml(s.offer), stay: true, run: () => {},
      icon: s.icon ? '<img class="where-icon" src="' + escapeHtml(s.icon) + '" alt="">' : '<span class="where-icon"></span>',
    }));
    const both = where.streaming.length && where.paid.length;
    showMenu({
      title: (t && t.name) || initial.title || 'Where to watch', subtitle: 'Where to watch', fit: true, center: true,
      items: [].concat(both ? [{ heading: 'Streaming' }] : [], rows(where.streaming),
        both ? [{ heading: 'Buy / Rent' }] : [], rows(where.paid)),
    });
  }

  // A show's seasons and where each stands.
  function seasonsText() {
    if (!t || t.ref.type !== 'tv') return '';
    return t.seasons.map(s => 'S' + s.number + ' ' + (s.status.media === 5 ? '✓' : (seerr.statusLabel(s.status) || '–').toLowerCase())).join('     ');
  }

  function render() {
    const name = (t && t.name) || initial.title || '';
    setText(title, name);
    fitTitle(title, 70, 42);
    setText(sub, (t && t.tagline) || initial.tagline || '');
    setMeta(meta, metaText(), rated());
    renderRatings(ratingsEl, { type: initial.type, Rating: ratings });
    setText(status, statusText());
    renderProviders();
    setText(summary, failed || (t && t.overview) || initial.summary || '');
    setText(seasonsEl, seasonsText());
    const posterPath = (t && t.poster) || initial.thumb;
    const p = img(posterPath, 450, 675);
    setText(posterPh, name);
    if (!p) { posterImg.removeAttribute('src'); posterImg.style.visibility = 'hidden'; }
    else if (posterImg.getAttribute('src') !== p) { posterImg.style.visibility = 'hidden'; posterImg.src = p; }
    art.set(img((t && t.backdrop) || initial.art, 1920, 1080));
    renderButtons();
  }

  // Plex's trailer for it, played from Plex's video CDN.
  function playTrailer() {
    const x = trailer;
    trailerStream(x).then(url => {
      if (!alive) return;
      router.push(PlayerScreen(Object.assign({}, x, {
        ratingKey: undefined, key: undefined, type: 'clip', subtype: 'trailer', streamUrl: url,
        title: ((t && t.name) || initial.title || '') + (x.title && !/trailer/i.test(x.title) ? ' · ' + x.title : ''),
        thumb: initial.thumb, art: initial.art, Image: undefined,
      }), { offset: 0 }));
    }, e => error('trailer failed', e));
  }

  function renderButtons() {
    // One that comes in late leaves the focus on the button it was on.
    const was = index > 0 && buttons[index] ? buttons[index].id : null;
    buttonsEl.innerHTML = '';
    buttons = [];
    const add = (id, icon, label, run) => {
      const b = h('div', 'btn', buttonsEl);
      b.innerHTML = icon;
      h('span', '', b).textContent = label;
      buttons.push({ id, el: b, run });
    };
    if (t && t.ratingKey) {
      add('open', icons.play, 'Open in your library', () => server().metadata(t.ratingKey).then(local => { if (local) openItem(local); }, e => error('open from Seerr failed', e)));
    }
    if (t) {
      const open = t.ref.type === 'movie' ? seerr.requestable(t.status) : t.seasons.some(s => seerr.requestable(s.status));
      const label = open ? (t.ref.type === 'movie' ? 'Request' : 'Request…') : t.ref.type === 'movie' ? seerr.statusLabel(t.status) || 'Requested' : 'Seasons…';
      add('request', open ? icons.plusCircle : icons.clockIcon, label, () => openRequest(Object.assign({}, initial, { seerr: ref }), load));
    }
    if (trailer) add('trailer', icons.film, 'Trailer', playTrailer);
    if (where && where.streaming.length + where.paid.length && !inLibrary()) add('where', icons.tv, 'Where to watch', showWhere);
    if (wlId && watchlisted != null) {
      add('watchlist', icons.bookmark, watchlisted ? 'On Watchlist' : 'Watchlist', () => {
        const next = !watchlisted;
        setWatchlisted(wlId, next).then(() => { watchlisted = next; if (alive) renderButtons(); }, e => error('watchlist failed', e));
      });
    }
    // Rated in plex.tv (not your server's), like Plex's own apps; in the
    // library it's rated there instead (its own page).
    if (wlId && myRating != null && !(t && t.ratingKey) && (myRating || !farOff())) {
      add('rate', myRating ? starIcons(myRating) : icons.star, myRating ? '' : 'Rate', () => showRating({
        title: (t && t.name) || initial.title || 'Rate', subtitle: initial.year ? String(initial.year) : '', value: myRating,
        onSave: r => rateDiscover(wlId, r).then(() => { myRating = r > 0 ? r : 0; if (alive) renderButtons(); }, e => error('rating failed', e)),
      }));
    }
    // A film you saw elsewhere: logged in plex.tv on the day you pick (the
    // Diary has it), or taken back.
    if (wlId && watched != null && initial.type === 'movie' && !(t && t.ratingKey) && (watched || !farOff())) {
      const film = { id: wlId, title: (t && t.name) || initial.title, year: (t && t.year) || initial.year, rating: myRating || 0 };
      add('watched', watched ? icons.check : icons.uncheck, watched ? 'Watched' : 'Mark watched', () => {
        if (!watched) {
          logWatched(film, st => { watched = st.watched; myRating = st.rating; if (alive) renderButtons(); });
          return;
        }
        showMenu({ title: film.title || '', subtitle: 'Watched', anchor: buttons[index] && buttons[index].el, items: [
          { icon: icons.clockIcon, label: 'Change date\u2026', run: () => redate(film) },
          { icon: icons.uncheck, label: 'Mark unwatched', run: () => unwatch(film, () => { watched = false; if (alive) renderButtons(); }) },
        ] });
      });
    }
    const at = was ? buttons.findIndex(b => b.id === was) : -1;
    index = Math.max(0, at >= 0 ? at : Math.min(index, buttons.length - 1));
    buttons.forEach((b, i) => toggleClass(b.el, 'focus', zone < 0 && i === index));
    // Too many for the row: only the focused one keeps its label.
    buttonsEl.classList.remove('btn-tight');
    if (buttonsEl.scrollWidth > buttonsEl.clientWidth) buttonsEl.classList.add('btn-tight');
  }

  // Out more than a year from now (Avatar 5, 2031): nothing anyone has seen
  // yet. Closer than that it may have been, at a festival or a screening. By
  // its release date, or by its year when there's none.
  function farOff() {
    const date = (t && t.released) || (details && details.released) || initial.originallyAvailableAt || '';
    if (date && !isNaN(Date.parse(date))) return Date.parse(date) > Date.now() + 365 * 86400000;
    const year = (t && t.year) || (details && details.year) || initial.year;
    return !!year && year > new Date().getFullYear() + 1;
  }

  async function load() {
    // Without Seerr: what Plex's catalogue says (the summary), no Request.
    if (!seerr.enabled()) {
      const d = await loadDetails(initial).catch(() => null);
      if (d) {
        ['summary', 'tagline', 'year', 'art', 'thumb'].forEach(k => { if (d[k] && !initial[k]) initial[k] = d[k]; });
      }
      if (alive) render();
      return;
    }
    try {
      if (!ref) ref = await seerr.refFor(initial);
      if (!ref) { failed = 'Seerr can\'t be asked about this one: Plex has no TMDB id for it.'; render(); return; }
      t = await seerr.title(ref);
      failed = '';
    } catch (e) {
      failed = e.message;
    }
    if (!alive) return;
    render();
    settled('title'); // the ratings aren't a button
    if (t && !ratings.length) {
      ratings = await seerr.ratingsOf(t);
      if (alive) render();
    }
  }

  function addShelf(title, kind, items, onSelect) {
    if (!items.length) return;
    const wrap = h('div', 'detail-shelf', shelvesEl);
    const row = new Row({ title, kind, caption: kind !== 'review', items, onSelect });
    wrap.appendChild(row.el);
    wrap.style.height = row.height + 'px';
    shelves.push({ row, wrap });
  }

  // The focused row slides up to where the title was.
  function renderFocus() {
    shelves.forEach((sh, i) => sh.row.setActive(i === zone));
    renderButtons();
    const sh = shelves[zone];
    const y = sh ? shelvesEl.offsetTop + sh.wrap.offsetTop + 20 : 0;
    setTransform(body, 'translateY(' + -y + 'px)');
    setTransform(poster, 'translateY(' + -y + 'px)');
    toggleClass(el, 'shifted', zone >= 0);
  }

  async function loadShelves() {
    const [d, reviews, more] = await Promise.all([
      loadDetails(initial).catch(() => null),
      reviewsFor(initial).catch(() => []),
      related(initial).catch(() => []),
    ]);
    if (!alive) return;
    details = d;
    render();
    addShelf('Cast & Crew', 'person', (d && d.people) || [], openPerson);
    addShelf('Ratings & Reviews', 'review', reviews, panel.open);
    more.forEach(m => addShelf(m.title, 'poster', m.items, openTitle));
    renderFocus();
  }

  if (wlId) discoverTrailer(wlId).then(x => { trailer = x; if (alive && x) renderButtons(); }).then(() => settled('trailer'), () => settled('trailer'));
  if (wlId) onWatchlist(wlId).then(on => { watchlisted = on; if (alive) renderButtons(); }).then(() => settled('watchlist'), () => settled('watchlist'));
  if (wlId) whereToWatch(wlId).then(w => { where = w; if (alive && w) render(); }).then(() => settled('where'), () => settled('where'));
  if (wlId) watchState(wlId).then(st => { myRating = st.rating; watched = st.watched; if (alive) renderButtons(); }).then(() => settled('state'), () => settled('state'));
  render();
  load().then(() => settled('title'), () => settled('title'));
  loadShelves();

  return {
    el,
    name: 'request',
    onShow() { ambience.restore(); fitTitle(title, 70, 42); },
    onKey(action) {
      if (panel.isOpen()) return panel.onKey(action);
      if (zone >= 0) {
        const row = shelves[zone].row;
        if (action === 'left' || action === 'right') { row.move(action === 'right' ? 1 : -1); return true; }
        if (action === 'enter') { row.select(); return true; }
        if (action === 'up') { zone--; renderFocus(); return true; }
        if (action === 'down') { zone = Math.min(shelves.length - 1, zone + 1); renderFocus(); return true; }
        if (action === 'back') { zone = -1; renderFocus(); return true; }
      }
      if (action === 'down' && shelves.length) { zone = 0; renderFocus(); return true; }
      if (!ready && (action === 'left' || action === 'right' || action === 'enter')) return true;
      if (action === 'left') { index = Math.max(0, index - 1); renderButtons(); return true; }
      if (action === 'right') { index = Math.min(buttons.length - 1, index + 1); renderButtons(); return true; }
      if (action === 'enter') { if (buttons[index]) buttons[index].run(); return true; }
      if (action === 'menu') { openRequest(Object.assign({}, initial, { seerr: ref }), load); return true; }
      if (action === 'up') return false; // the Home button
      return action === 'down';
    },
    destroy() { alive = false; clearTimeout(readyTimer); pageClock.stop(); art.destroy(); },
  };
}
