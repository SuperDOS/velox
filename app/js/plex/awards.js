// Oscar, BAFTA and Golden Globe wins and nominations, by IMDb id, from the lists the
// Kometa project publishes (github.com/Kometa-Team/IMDb-Awards, MIT; collected
// from IMDb). The lists are fetched whole, at most once a week, and a small
// copy is kept on this TV: nothing is asked per title, and nothing about you or
// your library is sent. If they can't be had, the last copy goes on being used.
// (A film's Oscar count on its page is plex.tv's; the Oscar list is for filtering.)
import * as store from '../util/store.js';
import { warn } from '../util/log.js';
import { cachedDetails, loadDetails } from './discover.js';

const LISTS = 'https://raw.githubusercontent.com/Kometa-Team/IMDb-Awards/master/events/';
const EVENTS = { oscar: 'ev0000003', bafta: 'ev0000123', globe: 'ev0000292' };
const KEEP_MS = 7 * 86400000, RETRY_MS = 86400000;
const WAIT_MS = 10000; // let the screen that asked fill first
const FEWEST = 1000;   // titles in a list; fewer: it isn't what we know how to read

// Not counted: games, and television's craft prizes (their own ceremony, which
// the list only has for some years).
const OTHER = /game|interactive|esports/;
const CRAFT = /costume|edit|sound|effects|graphic|photograph|camera|lighting|make.?up|hair|design|direct|writer|music|title|casting|craft|breakthrough|new talent/;

// The lists are YAML of one shape: year, award, category, then
// "nominee: [tt1, tt2]" and "winner: [tt1]". → "1234567,wins,nominations;…"
async function condense(text) {
  const lines = text.split('\n'), won = new Map(), named = new Map();
  let year = '', award = '', category = '';
  const add = (map, id, prize) => {
    let s = map.get(id);
    if (!s) map.set(id, s = new Set());
    s.add(prize);
  };
  for (let i = 0; i < lines.length; i++) {
    if (i % 3000 === 2999) await new Promise(r => setTimeout(r, 30)); // a TV's processor: in pieces
    const m = /^( *)([^#].*?):(?: \[(.*)\])?(?:\s+#.*)?\s*$/.exec(lines[i]);
    if (!m) continue;
    if (m[3] == null) {
      if (m[1].length === 0) year = m[2];
      else if (m[1].length === 2) award = m[2];
      else category = m[2];
      continue;
    }
    if (OTHER.test(award) || (/\btv\b/.test(award) && CRAFT.test(category + award))) continue;
    // Some prizes are in twice, spelled differently: one a year.
    const prize = year + category.replace(/[^a-z0-9]/g, '');
    (m[3].match(/tt\d+/g) || []).forEach(id => {
      add(named, id.slice(2), prize);
      if (m[2] === 'winner') add(won, id.slice(2), prize);
    });
  }
  if (named.size < FEWEST) throw new Error('unexpected award list');
  const out = [];
  named.forEach((s, id) => out.push(id + ',' + (won.has(id) ? won.get(id).size : 0) + ',' + s.size));
  return out.join(';');
}

async function fetchList(event) {
  const res = await fetch(LISTS + event + '.yml');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return condense(await res.text());
}

const read = text => new Map((text || '').split(';').filter(Boolean).map(t => {
  const p = t.split(',');
  return [p[0], { wins: +p[1], nominations: +p[2] }];
}));

let lists = null;   // { oscar, bafta, globe }: id → { wins, nominations }; null until read or fetched
let loading = null;

function use(copy) {
  lists = {};
  Object.keys(EVENTS).forEach(k => { lists[k] = read(copy[k]); });
}

let hurry = null;   // ends the wait
let triedAt = 0;
async function refresh() {
  await new Promise(r => { hurry = r; setTimeout(r, WAIT_MS); });
  triedAt = Date.now();
  store.set('awardsTried', triedAt);
  const copy = { at: triedAt };
  for (const k in EVENTS) copy[k] = await fetchList(EVENTS[k]);
  store.set('awards', copy);
  use(copy);
}

// Resolves once there are lists to look in (empty ones if none can be had).
// now: someone is waiting (a filter): no pause first, and another try if the last failed.
function ready(now) {
  if (now && lists && !lists.bafta.size && Date.now() - triedAt > 60000) loading = null;
  if (!loading) {
    const copy = store.get('awards');
    if (copy) use(copy);
    const due = Date.now() - (copy ? copy.at : 0) > KEEP_MS && ((now && !copy) || Date.now() - store.get('awardsTried', 0) > RETRY_MS);
    const fetched = due ? refresh().catch(e => warn('Award lists failed', e.message)) : Promise.resolve();
    loading = (copy ? Promise.resolve() : fetched).then(() => { if (!lists) use({}); });
  }
  if (now && hurry) hurry();
  return loading;
}

// Its IMDb id: from the server's record, or else plex.tv's.
function imdbId(item, details) {
  const g = (item.Guid || []).find(x => /^imdb:\/\/tt\d+/.test(x.id));
  return g ? g.id.slice(9) : details ? details.imdb : null;
}

const rated = item => item.type === 'movie' || item.type === 'show';

// { bafta, globe }, each { wins, nominations } or undefined; null: none;
// undefined: not known yet (loadAwards).
export function cachedAwards(item) {
  if (!rated(item)) return null;
  let id = imdbId(item);
  if (!id) {
    const d = cachedDetails(item);
    if (d === undefined) return undefined;
    id = imdbId(item, d);
  }
  if (!id) return null;
  if (!lists) return undefined;
  const bafta = lists.bafta.get(id), globe = lists.globe.get(id);
  return bafta || globe ? { bafta, globe } : null;
}

export function loadAwards(item) {
  if (!rated(item)) return Promise.resolve(null);
  return Promise.all([ready(), imdbId(item) ? null : loadDetails(item)]).then(() => cachedAwards(item));
}

// --- Filtering ----------------------------------------------------------

// A library's titles that have an IMDb id: [[id, ratingKey]]. Asked for once
// and kept a while, a few hundred at a time (they come with more than this).
const LOOK = 400, LOOK_MS = 30 * 60000;
const libraries = new Map();

function libraryIds(server, sectionKey, type) {
  const key = server.id + ':' + sectionKey;
  const known = libraries.get(key);
  if (known && Date.now() - known.at < LOOK_MS) return known.ids;
  const ids = (async () => {
    const out = [];
    for (let start = 0, total = 1; start < total; start += LOOK) {
      const mc = await server.get('/library/sections/' + sectionKey + '/all', {
        type, sort: 'addedAt', includeGuids: 1, 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': LOOK,
        excludeFields: 'summary,tagline,slug,studio,originalTitle,titleSort,art,thumb,theme,chapterSource,primaryExtraKey,ratingImage,audienceRatingImage',
        excludeElements: 'Media,Genre,Country,Director,Writer,Role,Collection,Image,UltraBlurColors,Rating',
      });
      total = mc.totalSize != null ? mc.totalSize : 0;
      (mc.Metadata || []).forEach(m => { const id = imdbId(m); if (id) out.push([id, String(m.ratingKey)]); });
    }
    return out;
  })();
  libraries.set(key, { at: Date.now(), ids });
  ids.catch(() => libraries.delete(key));
  return ids;
}

// The library changed: ask again next time.
export function forgetLibrary(server, sectionKey) { libraries.delete(server.id + ':' + sectionKey); }

// The ratingKeys (a Set) of a library's titles with every award picked:
// { oscar: 'won' or 'named', … }. null: there are no award lists to go by.
export async function awardedKeys(server, sectionKey, type, picks) {
  const [ids] = await Promise.all([libraryIds(server, sectionKey, type), ready(true)]);
  if (!lists.bafta.size) return null;
  const want = Object.keys(picks);
  return new Set(ids.filter(([id]) => want.every(k => {
    const a = lists[k].get(id);
    return a && (picks[k] === 'named' || a.wins > 0);
  })).map(p => p[1]));
}

// Of a mixed list (a playlist), the titles with every award picked; an episode by its show's.
export async function onlyAwarded(server, items, picks) {
  const kinds = {};
  const kindOf = m => (m.type === 'movie' ? 1 : m.type === 'episode' || m.type === 'season' || m.type === 'show' ? 2 : 0);
  const name = m => kindOf(m) + ':' + m.librarySectionID;
  items.forEach(m => { if (kindOf(m) && m.librarySectionID) kinds[name(m)] = m; });
  const keys = {};
  await Promise.all(Object.keys(kinds).map(async k => {
    keys[k] = await awardedKeys(server, kinds[k].librarySectionID, kindOf(kinds[k]), picks);
    if (!keys[k]) throw new Error('no award lists');
  }));
  return items.filter(m => {
    const has = keys[name(m)];
    return has && has.has(String(m.type === 'episode' ? m.grandparentRatingKey : m.type === 'season' ? m.parentRatingKey : m.ratingKey));
  });
}
