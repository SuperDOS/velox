// Home rows of award winners and nominees (Rows on Home → Add), from your own
// libraries: "Oscar winners", "BAFTA-nominated shows"… A different few each
// day. Which titles is worked out in the background and kept a few hours, so
// Home never waits for it; the titles themselves are asked for each time.
import * as store from '../util/store.js';
import { session } from '../session.js';
import { pref } from '../util/prefs.js';
import { error } from '../util/log.js';
import { awardedKeys } from './awards.js';

const KEEP_MS = 4 * 3600000;
const WAIT_MS = 4000;  // Home first
const PICKS = 60;      // kept a row: more than it shows, as watched ones may be hidden
const SHOWN = 24;

const NAMES = { oscar: 'Oscar', bafta: 'BAFTA', globe: 'Golden Globe' };
const row = (award, how, type) => ({
  type: 'award', ratingKey: 'award:' + award + ':' + how + ':' + type,
  title: NAMES[award] + (type === 'show' ? (how === 'won' ? '-winning shows' : '-nominated shows') : how === 'won' ? ' winners' : ' nominees'),
});
// Every one there can be, as items for util/shelves.js. (No Oscars for shows.)
export const AWARD_ROWS = [].concat.apply([], ['oscar', 'bafta', 'globe'].map(a => [row(a, 'won', 'movie'), row(a, 'named', 'movie')]))
  .concat([].concat.apply([], ['bafta', 'globe'].map(a => [row(a, 'won', 'show'), row(a, 'named', 'show')])));

export const isAwardRow = id => String(id).indexOf('award:') === 0;
export function readAwardRow(id) {
  const p = String(id).split(':');
  return { award: p[1], how: p[2], type: p[3] };
}

// The user's, on this server: a kid's account sees less of the libraries.
const slot = server => 'awardRows:' + ((session.user && session.user.uuid) || '') + ':' + server.id;
const today = () => new Date().toDateString();

// The same order all day, another one tomorrow, and each row its own.
function mix(text) {
  let n = 2166136261;
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619);
  n = Math.imul(n ^ (n >>> 15), 2246822507);
  return (n ^ (n >>> 13)) >>> 0;
}

async function pickFor(server, sections, id) {
  const { award, how, type } = readAwardRow(id);
  let all = [];
  for (const s of sections.filter(x => x.type === type)) {
    const keys = await awardedKeys(server, s.key, type === 'show' ? 2 : 1, { [award]: how });
    if (!keys) throw new Error('no award lists');
    keys.forEach(k => all.push([String(s.key), k]));
  }
  const day = today();
  const at = new Map(all.map(p => [p, mix(day + id + p[1])]));
  all = all.sort((a, b) => at.get(a) - at.get(b));
  return { at: Date.now(), day, total: all.length, picks: all.slice(0, PICKS) };
}

let queue = Promise.resolve();
const asked = new Set();
// Works a row out, one at a time; onReady once a new one is kept.
function make(server, sections, id, onReady, wait) {
  const name = slot(server);
  if (asked.has(name + id)) return;
  asked.add(name + id);
  queue = queue.then(() => new Promise(r => setTimeout(r, wait))).then(() => pickFor(server, sections, id)).then(made => {
    const before = store.get(name, {});
    store.set(name, Object.assign({}, before, { [id]: made }));
    asked.delete(name + id);
    if (JSON.stringify((before[id] || {}).picks) !== JSON.stringify(made.picks) && onReady) onReady();
  }).catch(e => {
    error('award row failed', id, e);
    setTimeout(() => asked.delete(name + id), 10 * 60000); // not again at once
  });
}

// { items, total } for a row; null while it's being worked out for the first
// time (onReady then runs). now: work it out here and wait for it.
export async function awardRow(server, sections, id, { onReady = null, now = false } = {}) {
  const name = slot(server);
  let kept = store.get(name, {})[id];
  if (!kept && now) {
    kept = await pickFor(server, sections, id);
    store.set(name, Object.assign(store.get(name, {}), { [id]: kept }));
  } else if (!kept || kept.day !== today() || Date.now() - kept.at > KEEP_MS) {
    make(server, sections, id, onReady, WAIT_MS);
  }
  if (!kept) return null;
  const libraries = {};
  kept.picks.forEach(([s, k]) => { (libraries[s] = libraries[s] || []).push(k); });
  const found = new Map();
  await Promise.all(Object.keys(libraries).map(async s => {
    const r = await server.items(s, 0, PICKS, {
      type: readAwardRow(id).type === 'show' ? 2 : 1, unwatched: pref('hideWatched') !== 'off', query: { id: libraries[s].join(',') }, summary: true,
    });
    r.items.forEach(m => found.set(String(m.ratingKey), m));
  }));
  return { items: kept.picks.map(p => found.get(p[1])).filter(Boolean).slice(0, SHOWN), total: kept.total };
}

export function forgetAwardRow(server, id) {
  const all = store.get(slot(server), {});
  delete all[id];
  store.set(slot(server), Object.keys(all).length ? all : undefined);
}
