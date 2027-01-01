// An actor's (or director's) page: photo, what they do, bio, what of theirs
// is in the library, and from Plex's Discover service what they're known
// for, clips they feature in, what you've seen them in and their full
// filmography.
import { h, setText, setTransform, toggleClass, fitText } from '../util/dom.js';
import * as icons from '../ui/icons.js';
import { useAmbience } from '../ui/backdrop.js';
import { Row } from '../ui/row.js';
import { session, serverOf, isShared } from '../session.js';
import { person as fetchPerson, credits as fetchCredits, personKnownFor, personVideos, discoverWatched, trailerStream } from '../plex/discover.js';
import * as router from '../router.js';
import { PlayerScreen } from './player.js';
import { openItem, itemMenu, openRequestTitle } from '../nav.js';
import { error } from '../util/log.js';

const ROWS_TOP = 560;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function longDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return d + ' ' + MONTHS[m - 1] + ' ' + y;
}

function age(from, to) {
  const a = new Date(from.slice(0, 10));
  const b = to ? new Date(to.slice(0, 10)) : new Date();
  let years = b.getFullYear() - a.getFullYear();
  if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) years--;
  return years;
}

// person: { title, thumb, tagKey, filter ('actor=123'), sub (role) }
export function PersonScreen(person) {
  const el = h('div', 'screen person');
  const ambience = useAmbience();
  const body = h('div', 'person-body', el);
  const photoWrap = h('div', 'person-photo', body);
  const photo = h('img', '', photoWrap);
  photo.alt = '';
  const text = h('div', 'person-text', body);
  const nameEl = h('h1', 'person-name', text);
  nameEl.textContent = person.title;
  const roles = h('div', 'person-roles', text); // Actor, Producer, Director
  const meta = h('div', 'person-meta', text);
  const summary = h('p', 'person-summary', text);
  const moreBtn = h('div', 'btn btn-sm person-more hidden', text);
  moreBtn.innerHTML = icons.info;
  h('span', '', moreBtn).textContent = 'More';
  // Full bio when the one on the page is clipped (same overlay as detail pages).
  const more = h('div', 'detail-more hidden', el);
  const moreBox = h('div', 'detail-more-box', more);
  h('h2', 'detail-more-title', moreBox).textContent = person.title;
  const moreText = h('div', 'detail-more-text', moreBox);
  h('div', 'detail-more-hint', moreBox).textContent = '▲▼ Scroll · OK or Back to close';
  const rowsEl = h('div', 'person-rows', body);
  rowsEl.style.top = ROWS_TOP + 'px';

  let rows = [];
  let rowIndex = 0;
  let onMore = false;
  let alive = true;

  function setPhoto(url) {
    if (!url) return;
    photo.src = serverOf(person).image(url, 300, 300);
  }
  setPhoto(person.thumb);

  // What's in the library comes from this server's own tag filter (actor=,
  // director=, writer=), across every movie and show library.
  async function libraryItems() {
    const server = session.server;
    let filter = person.filter;
    // From a server shared with you: its number for them is another's on yours, so look them up there.
    if (isShared(person)) {
      const found = [].concat.apply([], (await server.search(person.title).catch(() => []))
        .filter(hb => hb.type === 'actor' || hb.type === 'director').map(hb => hb.Directory || hb.Metadata || []));
      const own = found.find(p => p.tagKey && p.tagKey === person.tagKey) || found.find(p => p.tag === person.title);
      filter = own && own.filter;
    }
    if (!filter) return [];
    const [key, value] = filter.split('=');
    const sections = (await server.sections()).filter(s => s.type === 'movie' || s.type === 'show');
    const lists = await Promise.all(sections.map(s =>
      server.get('/library/sections/' + s.key + '/all', { [key]: value }).then(mc => mc.Metadata || []).catch(() => [])));
    return [].concat.apply([], lists).sort((a, b) => (b.year || 0) - (a.year || 0));
  }

  // Discover credits as tiles. Ones we have locally become the library item
  // itself, so they open and play like anywhere else.
  function filmography(groups, local) {
    const byGuid = {};
    local.forEach(it => { if (it.guid) byGuid[it.guid.split('/').pop()] = it; });
    const seen = {};
    const out = [];
    groups.filter(g => g.type !== 'appeared').forEach(g => (g.Credit || []).forEach(c => {
      const m = c.Metadata;
      if (!m || seen[m.ratingKey] || (m.type !== 'movie' && m.type !== 'show')) return;
      seen[m.ratingKey] = true;
      const role = g.type === 'actor' ? c.role : g.title;
      const sub = [role, m.year].filter(Boolean).join(' · ');
      const mine = byGuid[m.ratingKey];
      out.push(mine ? Object.assign({}, mine, { sub, mine: true })
        : { type: m.type, title: m.title, year: m.year, thumb: m.thumb, art: m.art, summary: m.summary, guid: m.guid || 'plex://' + m.type + '/' + m.ratingKey,
          ratingKey: 'discover:' + m.ratingKey, sub, remote: true });
    }));
    return out.sort((a, b) => (b.year || 0) - (a.year || 0));
  }

  // A Discover title as a tile: the library's own item when we have it, so
  // it opens and plays like anywhere else.
  function titleTile(m, byGuid, sub) {
    const mine = byGuid[m.ratingKey];
    return mine ? Object.assign({}, mine, { sub, mine: true })
      : { type: m.type, title: m.title, year: m.year, thumb: m.thumb, art: m.art, summary: m.summary, guid: m.guid || 'plex://' + m.type + '/' + m.ratingKey,
        ratingKey: 'discover:' + m.ratingKey, sub, remote: true };
  }

  // A clip they feature in, played from Plex's video CDN (as a trailer is).
  function playVideo(v) {
    trailerStream(v).then(url => {
      if (!alive) return;
      router.push(PlayerScreen(Object.assign({}, v, { ratingKey: undefined, key: undefined, type: 'clip', streamUrl: url }), { offset: 0 }));
    }, e => error('person video failed', e));
  }

  function addRow(title, items, kind = 'poster') {
    if (!items.length) return;
    const row = new Row({
      title, kind, caption: true, items,
      // Not in the library: its Seerr page, to request it.
      onSelect: it => { if (it.partPath) playVideo(it); else if (!it.remote) openItem(it); else openRequestTitle(it); },
    });
    // Rows are absolutely positioned: stack them by hand.
    row.top = rows.reduce((y, r) => y + r.height + 20, 0);
    row.el.style.top = row.top + 'px';
    rowsEl.appendChild(row.el);
    rows.push(row);
    render();
  }

  function render() {
    toggleClass(moreBtn, 'focus', onMore);
    rows.forEach((r, i) => r.setActive(!onMore && i === rowIndex));
    const row = rows[rowIndex];
    // Slide so the focused row sits where the first one starts.
    setTransform(body, 'translateY(' + (row ? -row.top : 0) + 'px)');
  }

  async function load() {
    try {
      const [info, groups, local, known, videos] = await Promise.all([
        person.tagKey ? fetchPerson(person.tagKey).catch(e => { error('person info failed', e); return null; }) : null,
        person.tagKey ? fetchCredits(person.tagKey).catch(e => { error('person credits failed', e); return []; }) : [],
        libraryItems(),
        person.tagKey ? personKnownFor(person.tagKey) : [],
        person.tagKey ? personVideos(person.tagKey) : [],
      ]);
      if (!alive) return;
      if (info) {
        if (info.thumb && info.thumb !== person.thumb) setPhoto(info.thumb);
        setText(roles, (info.CreditType || []).map(c => c.title).filter(Boolean).slice(0, 4).join(', '));
        const bits = [];
        if (info.bornAt) bits.push('Born ' + longDate(info.bornAt) + (info.diedAt ? '' : ' (age ' + age(info.bornAt) + ')'));
        if (info.diedAt) bits.push('Died ' + longDate(info.diedAt) + ' (age ' + age(info.bornAt || info.diedAt, info.diedAt) + ')');
        if (info.birthPlace) bits.push(info.birthPlace);
        setText(meta, bits.join('  ·  '));
        setText(summary, info.summary || '');
        setText(moreText, info.summary || '');
        toggleClass(moreBtn, 'hidden', summary.scrollHeight <= summary.clientHeight + 2);
      }
      const byGuid = {};
      local.forEach(it => { if (it.guid) byGuid[it.guid.split('/').pop()] = it; });
      const films = filmography(groups, local);
      addRow('In your library', local);
      addRow('Known for', known.filter(m => m.type === 'movie' || m.type === 'show').map(m => titleTile(m, byGuid, m.year ? String(m.year) : '')));
      addRow('Featured videos', videos.map(v => {
        const part = v.Media && v.Media[0] && v.Media[0].Part && v.Media[0].Part[0];
        return part && part.key ? { type: 'clip', subtype: v.subtype, title: [v.parentTitle, v.title].filter(Boolean).join(' • '), thumb: v.thumb, art: v.thumb,
          duration: v.duration, ratingKey: 'clip:' + v.ratingKey, partPath: part.key,
          sub: v.originallyAvailableAt ? 'Released ' + longDate(v.originallyAvailableAt) : '' } : null;
      }).filter(Boolean), 'wide');
      // What you've watched of theirs: in plex.tv's record, or on this server.
      const ids = films.map(f => (f.guid || '').split('/').pop()).filter(id => /^[0-9a-f]{24}$/.test(id));
      const watched = await discoverWatched(ids).catch(() => ({}));
      if (!alive) return;
      addRow('You\'ve seen them in', films.filter(f => watched[(f.guid || '').split('/').pop()] || (f.mine && f.viewCount > 0)));
      addRow('Filmography', films);
      if (!rows.length) setText(summary, summary.textContent || 'Nothing found for ' + person.title + '.');
    } catch (e) {
      error('person load failed', e);
      setText(summary, 'Couldn\'t load ' + person.title + '.');
    }
  }
  load();

  return {
    el,
    name: 'person',
    onShow() { ambience.restore(); fitText(nameEl, 64, 40); },
    onKey(action) {
      if (!more.classList.contains('hidden')) {
        if (action === 'up' || action === 'down') moreText.scrollTop += action === 'down' ? 156 : -156;
        if (action === 'back' || action === 'enter') more.classList.add('hidden');
        return true;
      }
      const hasMore = !moreBtn.classList.contains('hidden');
      if (onMore) {
        if (action === 'enter') { moreText.scrollTop = 0; more.classList.remove('hidden'); return true; }
        if ((action === 'down' || action === 'back') && rows.length) { onMore = false; render(); return true; }
        return action !== 'back' && action !== 'up'; // ▲ at the top: the Home button
      }
      const row = rows[rowIndex];
      switch (action) {
        case 'up':
          if (rowIndex > 0) { rowIndex--; render(); } else if (hasMore) { onMore = true; render(); } else return false;
          return true;
        case 'down': if (rowIndex < rows.length - 1) { rowIndex++; render(); } return true;
        case 'left': if (row) row.move(-1); return true;
        case 'right': if (row) row.move(1); return true;
        case 'enter': if (row) row.select(); return true;
        case 'menu': if (row && row.current() && row.current().partPath) return true; if (row && row.current() && row.current().remote) openRequestTitle(row.current()); else if (row) itemMenu(row.current()); return true;
        case 'back':
          if (row && (rowIndex > 0 || row.index > 0)) { rowIndex = 0; rows.forEach(r => r.focusIndex(0)); render(); return true; }
          return false;
      }
      return false;
    },
    destroy() { alive = false; },
  };
}
