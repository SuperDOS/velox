// Trakt (Settings → Account): what you watch, told to your own Trakt account as
// it starts, pauses and ends. Each Velox user connects their own, with a code
// typed on a phone; kept on this TV only. Trailers, extras and files from a
// share aren't told. Trakt counts a video as watched from 80% on.
import { session } from './session.js';
import * as store from './util/store.js';
import * as events from './events.js';
import { log, warn } from './util/log.js';

// Velox's id with Trakt: public, and there's no secret.
const CLIENT_ID = 'sqBlKVmHZz7cKVN8y1aDg1_CnYye7UjvjYLqxlB-DSg';
const AUTH = 'https://auth.trakt.tv';
const API = 'https://api.trakt.tv';
const TIMEOUT_MS = 10000;
const GAP_MS = 1100;         // Trakt takes one a second from each account
const RENEW_MS = 3600000;     // a sign-in (good for a day) is renewed this long before it runs out
const LEAST = 1;             // Trakt refuses a pause or an end before this (%)
const SEEN = 90;             // what's told of a video left in its end credits, at least (%)

const me = () => (session.user && session.user.uuid) || '';
const keyOf = who => 'trakt:' + who;
// { access, refresh, until, name, off } of this user, or null.
export const account = (who = me()) => store.get(keyOf(who), null);
const save = (who, a) => store.set(keyOf(who), a || undefined);
// Muted, nothing is told until it's turned on again, in Settings or the player's
// Options. In the middle of a video Trakt hears of a pause, or of it playing on.
export const connected = () => { const a = account(); return !!a && !a.lost; };
export const muted = () => { const a = account(); return !!a && !!a.off; };
export function setMuted(on) {
  const a = account();
  if (!a || !!a.off === on) return;
  const live = playing && playing.kind === 'play' ? playing.about : null;
  if (on && live) tell('pause', live);
  save(me(), Object.assign(account(), { off: on }));
  if (!on && live) tell('play', live);
  if (live) playing = { kind: 'play', about: live };
}

async function call(url, { body, token } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const headers = { 'Content-Type': 'application/json' };
  if (url.indexOf(API) === 0) { headers['trakt-api-key'] = CLIENT_ID; headers['trakt-api-version'] = '2'; }
  if (token) headers.Authorization = 'Bearer ' + token;
  try {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: ctl.signal });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* most errors have no body */ }
    return { status: r.status, json, wait: Number(r.headers.get('Retry-After')) || 0 };
  } catch (e) {
    return { status: 0, json: null, wait: 0 };
  } finally { clearTimeout(timer); }
}

const tokens = j => ({ access: j.access_token, refresh: j.refresh_token, until: Date.now() + (j.expires_in || 86400) * 1000 });

// --- Connecting -------------------------------------------------------------

// Resolves to { code, url, done, cancel }: done resolves to the account once the
// code has been typed, or rejects with what to say.
export async function connect() {
  const who = me();
  const r = await call(AUTH + '/oauth/device/code', { body: { client_id: CLIENT_ID } });
  if (r.status !== 200 || !r.json) throw new Error(r.status ? 'Trakt answered ' + r.status : 'Trakt can\'t be reached');
  const { device_code: code, user_code: shown, verification_url: url, expires_in: secs, interval } = r.json;
  let timer = 0, over = false;
  const done = new Promise((resolve, reject) => {
    const end = Date.now() + secs * 1000;
    let every = (interval || 5) * 1000;
    const ask = async () => {
      if (Date.now() > end) { reject(new Error('The code ran out')); return; }
      const t = await call(AUTH + '/oauth/device/token', { body: { code, client_id: CLIENT_ID } });
      if (over) return;
      if (t.status === 200 && t.json && t.json.access_token) {
        const a = tokens(t.json), before = account(who);
        if (before && before.off) a.off = true; // muted stays muted
        save(who, a); // before anything else can fail
        const s = await call(API + '/users/settings', { token: a.access });
        a.name = (s.json && s.json.user && (s.json.user.username || s.json.user.name)) || 'Trakt';
        save(who, a);
        log('trakt: connected');
        resolve(a);
        return;
      }
      if (t.status === 418) { reject(new Error('It was turned down on Trakt')); return; }
      if (t.status === 404 || t.status === 409 || t.status === 410) { reject(new Error('The code ran out')); return; }
      if (t.status === 429) every += 2000;
      timer = setTimeout(ask, every); // 400: not typed yet
    };
    timer = setTimeout(ask, every);
  });
  return { code: shown, url, done, cancel() { over = true; clearTimeout(timer); } };
}

export function disconnect() {
  const a = account();
  save(me(), null);
  if (a) call(AUTH + '/oauth/revoke', { body: { token: a.access, client_id: CLIENT_ID } });
}

// A refresh token works once: everyone who needs it waits for the same renewal.
const renewing = new Map();
function renew(who) {
  if (!renewing.has(who)) {
    renewing.set(who, (async () => {
      const a = account(who);
      const r = await call(AUTH + '/oauth/token', { body: { refresh_token: a.refresh, client_id: CLIENT_ID, grant_type: 'refresh_token' } });
      if (!account(who)) return null; // disconnected meanwhile
      if (r.status === 200 && r.json && r.json.access_token) {
        const next = Object.assign(account(who), tokens(r.json));
        save(who, next);
        log('trakt: sign-in renewed');
        return next;
      }
      warn('trakt: sign-in not renewed', r.status);
      if (r.status === 400 || r.status === 401) save(who, Object.assign(account(who), { lost: true }));
      return null;
    })().finally(() => renewing.delete(who)));
  }
  return renewing.get(who);
}

async function signedCall(who, url, opts) {
  let a = account(who);
  if (!a || a.lost) return { status: 401 };
  if (a.until - Date.now() < RENEW_MS) a = await renew(who) || a;
  let r = await call(url, Object.assign({ token: a.access }, opts));
  if (r.status === 401 && (a = await renew(who))) r = await call(url, Object.assign({ token: a.access }, opts));
  return r;
}

// --- Telling ----------------------------------------------------------------

function idsOf(list) {
  const ids = {};
  (list || []).forEach(g => {
    const m = /^(imdb|tmdb|tvdb):\/\/(\w+)/.exec(g);
    if (m) ids[m[1]] = m[1] === 'imdb' ? m[2] : Number(m[2]);
  });
  return Object.keys(ids).length ? ids : null;
}

// As Trakt wants it, or null for what it can't know.
export function described(v) {
  const ids = idsOf(v.ids);
  if (v.type === 'movie') return { movie: ids ? { title: v.title, year: v.year, ids } : { title: v.title, year: v.year } };
  if (v.type !== 'episode') return null;
  if (ids) return { episode: { ids } };
  return v.show && v.season != null && v.episode != null ? { show: { title: v.show }, episode: { season: v.season, number: v.episode } } : null;
}

const ACTIONS = { play: 'start', pause: 'pause', end: 'stop' };
let queue = [];
let busy = false;
let playing = null; // { kind, about } of the video that's open, told or not

function tell(kind, about, seen) {
  playing = kind === 'end' ? null : { kind, about };
  if (window.__ss && window.__ss.muteTimeline) return; // as with Plex: dev builds and desktop browsers only
  const who = me(), a = account(who);
  if (!a || a.off || a.lost) return;
  const v = about(), what = described(v);
  if (!what || !v.duration) return;
  const at = Math.max(kind === 'play' ? 0 : LEAST, Math.min(100, v.position / v.duration * 100));
  // Only the last of what's still waiting matters, except how a video ended.
  queue = queue.filter(x => x.kind === 'end');
  queue.push({ who, kind, tries: 0, body: Object.assign({ progress: Math.round((seen ? Math.max(SEEN, at) : at) * 100) / 100 }, what) });
  next();
}

async function next() {
  if (busy || !queue.length) return;
  busy = true;
  const x = queue.shift();
  let wait = GAP_MS;
  const r = await signedCall(x.who, API + '/scrobble/' + ACTIONS[x.kind], { body: x.body });
  // 409: the same video was told of just now, so it's there.
  if (r.status === 201 || r.status === 200 || r.status === 409) log('trakt:', ACTIONS[x.kind], x.body.progress + '%', r.status === 409 ? 'already there' : (r.json && r.json.action) || '');
  else {
    warn('trakt: not told', ACTIONS[x.kind], r.status);
    if (x.kind === 'end' && x.tries < 3 && (r.status === 0 || r.status === 429 || r.status >= 500)) {
      x.tries++;
      queue.unshift(x);
      wait = Math.max(5000 * x.tries, (r.wait || 0) * 1000);
    } else if (r.status === 429) wait = Math.max(wait, (r.wait || 0) * 1000);
  }
  setTimeout(() => { busy = false; next(); }, wait);
}

events.watch(tell);
