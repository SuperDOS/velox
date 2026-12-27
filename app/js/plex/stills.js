// Episodes that all show the same picture (Black Doves Season 2: the agent
// gave each of the six the Season 1 poster, under its own address) get the
// episode's still from Plex's Discover. Compared by
// what the pictures show: a small grey 8×8 of each, the same within a few of
// its 64 bits. Checked once a season per run, after the page shows.
import { onUserChange, serverOf } from '../session.js';
import * as store from '../util/store.js';
import { listed } from './discover.js';
import { warn } from '../util/log.js';

const cache = new Map(); // server + season ratingKey → Promise<{ episode ratingKey: still }>
const seasonId = (x, ratingKey) => (serverOf(x) || {}).id + ':' + ratingKey;
onUserChange(() => cache.clear());

// The picture as 64 bits: each pixel of a grey 8×8 lighter than the mean.
// Fetched as a blob first, so the canvas isn't tainted by another origin.
async function hash(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const blobUrl = URL.createObjectURL(await res.blob());
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = blobUrl;
    });
    const c = document.createElement('canvas');
    c.width = 8;
    c.height = 8;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 8, 8);
    const d = ctx.getImageData(0, 0, 8, 8).data;
    const grey = [];
    for (let i = 0; i < 64; i++) grey.push(d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114);
    const mean = grey.reduce((a, b) => a + b, 0) / 64;
    return grey.map(g => (g > mean ? '1' : '0')).join('');
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

const distance = (a, b) => { let n = 0; for (let i = 0; i < 64; i++) if (a[i] !== b[i]) n++; return n; };

async function find(eps, season) {
  const server = serverOf(eps[0] || season); // the episodes' own server
  const hashes = {};
  await Promise.all(eps.filter(e => !e.missing && e.thumb).map(e =>
    hash(server.image(e.thumb, 64, 36)).then(h => { if (h) hashes[e.ratingKey] = h; }, () => {})));
  const keys = Object.keys(hashes);
  const alike = keys.filter(a => keys.some(b => b !== a && distance(hashes[a], hashes[b]) <= 4));
  if (!alike.length) return {};
  const list = await listed(season).catch(() => []);
  const out = {};
  eps.forEach(e => {
    if (alike.indexOf(String(e.ratingKey)) < 0) return;
    const still = list.find(x => x.type === 'episode' && x.index === e.index);
    if (still && still.thumb) out[e.ratingKey] = still.thumb;
  });
  return out;
}

function stillsOf(eps, season) {
  const id = seasonId(season, season.ratingKey);
  if (!cache.has(id)) {
    cache.set(id, find(eps, season).catch(e => { warn('episode stills failed', e.message); return {}; }));
  }
  return cache.get(id);
}

// Gives eps (one season's, from the library) Discover's stills where two or
// more share a picture. season needs ratingKey, guid, parentGuid and index.
// Resolves to the list with those episodes as new objects (tiles only draw
// again for a new item), or null when nothing changed.
export async function fixStills(eps, season) {
  if (!season || !season.ratingKey || eps.filter(e => !e.missing).length < 2) return null;
  const stills = await stillsOf(eps, season);
  let changed = false;
  const out = eps.map(e => {
    const s = stills[e.ratingKey];
    if (!s || e.thumb === s) return e;
    changed = true;
    return Object.assign({}, e, { thumb: s });
  });
  return changed ? out : null;
}

// --- Episodes on their own (Home's wide rows) ---------------------------
// Whether one shares its picture takes its whole season, so each season met
// there is looked at once a run, two at a time, after Home shows. What was
// found is kept on the TV ({ season: { episode: [its picture, the still] } }),
// so the next start draws the right one straight away.

const KEPT = 'episodeStills';
const KEEP = 60; // seasons
const LOOKERS = 2;
const lone = e => e.type === 'episode' && !e.missing && !!e.thumb && !!e.parentRatingKey;

// Puts the stills already known on these episodes, in place.
export function useKnownStills(eps) {
  const kept = store.get(KEPT, {});
  let changed = false;
  eps.filter(lone).forEach(e => {
    const s = (kept[seasonId(e, e.parentRatingKey)] || {})[e.ratingKey];
    if (s && s[0] === e.thumb) { e.thumb = s[1]; changed = true; }
  });
  return changed;
}

const looked = new Set();
onUserChange(() => looked.clear());

// Looks at the seasons of these episodes that haven't been; true when that
// found stills (useKnownStills then has them).
export async function lookForStills(eps) {
  const todo = [];
  eps.filter(lone).forEach(e => {
    const id = seasonId(e, e.parentRatingKey);
    if (looked.has(id)) return;
    looked.add(id);
    todo.push({ id, server: serverOf(e), key: e.parentRatingKey });
  });
  let any = false;
  const look = async () => {
    for (let t = todo.shift(); t; t = todo.shift()) {
      try {
        const [season, all] = await Promise.all([t.server.metadata(t.key), t.server.children(t.key)]);
        const stills = season && all.length > 1 ? await stillsOf(all, season) : {};
        const found = {};
        all.forEach(e => { if (stills[e.ratingKey]) found[e.ratingKey] = [e.thumb, stills[e.ratingKey]]; });
        const kept = store.get(KEPT, {});
        const had = JSON.stringify(kept[t.id]);
        delete kept[t.id]; // the newest last
        if (Object.keys(found).length) kept[t.id] = found;
        if (JSON.stringify(kept[t.id]) === had) continue;
        Object.keys(kept).slice(0, -KEEP).forEach(k => { delete kept[k]; });
        store.set(KEPT, kept);
        any = true;
      } catch (e) {
        looked.delete(t.id); // asked again the next time Home loads
        warn('season not looked at for stills', e.message);
      }
    }
  };
  await Promise.all(Array.from({ length: LOOKERS }, look));
  return any;
}
