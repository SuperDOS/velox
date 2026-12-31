// File shares (SMB): folders on the network, opened by the TV itself, for videos
// that aren't in Plex (Settings → File shares). Velox's own service on the TV
// (service/share.js) reads the share and answers on 127.0.0.1: /browse?path=P
// lists a folder, and the files are played from there. Kept on this TV only,
// the password with them (it has to log in again each time Velox starts).
import { session } from './session.js';
import { cachedHomeUsers } from './homeUsers.js';
import { isTizen } from './platform/tizen.js';
import { log } from './util/log.js';
import * as store from './util/store.js';
import { touchTopBar } from './util/topbar.js';
import { uuid } from './util/format.js';

const KEY = 'shares';
const SERVICE = 'VeloxApp01.share';
const LOCAL = 'http://127.0.0.1:41819';
// Without it the service opens nothing: any page in the TV's browser could ask it.
const SECRET = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => ('0' + b.toString(16)).slice(-2)).join('');

// [{ id, users, name, host, share, user, password }]
// users: the Plex Home users (uuids) who see it, at first only the one who added it: Plex's age limits know nothing of these files.
export const shares = () => store.get(KEY, []);
export function saveShare(share) {
  const list = shares();
  const i = list.findIndex(a => a.id === share.id);
  if (i < 0) list.push(share); else list[i] = share;
  store.set(KEY, list);
  opening.delete(share.id);
  opened.delete(share.id); // it may be somewhere else now
  touchTopBar(); // Home's menu has them
}
export function removeShare(id) {
  store.set(KEY, shares().filter(a => a.id !== id));
  ['shareSeen:', 'shareLeft:', 'shareTracks:', 'shareLouder:', 'sharePins:'].forEach(k => store.keys(k + id + ':').forEach(x => store.set(x, undefined)));
  touchTopBar();
  opening.delete(id);
  opened.delete(id);
}
export const newId = () => uuid();
export const me = () => (session.user && session.user.uuid) || '';
export const seenBy = (a, id) => (a.users || []).indexOf(id) >= 0;
export function showTo(id, user, on) {
  const a = shares().find(x => x.id === id);
  if (!a) return;
  a.users = (a.users || []).filter(u => u !== user).concat(on ? user : []);
  saveShare(a);
}
// The signed-in user's. One with nobody on its list is seen where there's no Plex Home of more than one.
export const myShares = () => shares().filter(a => seenBy(a, me()) || (!(a.users || []).length && cachedHomeUsers().length < 2));
// Left by an account that has signed out: nobody of this one's is on its list.
export const isForeign = a => {
  const home = cachedHomeUsers(), ours = home.some(u => u.uuid === me()) ? home.map(u => u.uuid) : [me()];
  return !!(a.users || []).length && !a.users.some(id => ours.indexOf(id) >= 0);
};
export const whereIs = a => a.share + ' on ' + a.host;

const limit = (p, ms, what) => {
  let t;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what)), ms); })]).then(v => { clearTimeout(t); return v; }, e => { clearTimeout(t); throw e; });
};

function startService() {
  if (!isTizen) return Promise.resolve(); // by hand: node app/service/share.js
  return limit(new Promise((resolve, reject) => {
    const ctl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick', null, null, null, [new tizen.ApplicationControlData('secret', [SECRET])]);
    tizen.application.launchAppControl(ctl, SERVICE, () => {}, reject, {
      onsuccess: data => {
        const status = (data.find(d => d.key === 'status') || { value: [''] }).value[0];
        if (/^ready/.test(status)) resolve(); else reject(new Error('The TV couldn\'t start file shares: ' + (status || 'no status')));
      },
      onfailure: () => reject(new Error('The TV couldn\'t start file shares')),
    });
  }), 8000, 'The TV couldn\'t start file shares');
}

// The share service's errors, in words for the screen ('logging in: wrong user name or password').
const PLAIN = [[/ECONNREFUSED/, 'Nothing there shares files (SMB)'], [/EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|^no answer/i, 'No answer from that address'], [/ENOTFOUND|EAI_AGAIN/, 'No computer by that name on the network']];
function plain(text) {
  if (!text || text === 'not found') return text || '';
  const known = PLAIN.find(x => x[0].test(text));
  const t = known ? known[1] : text.replace(/^(logging in|opening the share|listing the shares|connecting|connection): /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

async function ask(url, options, ms = 20000) {
  let res;
  try { res = await limit(fetch(url, options), ms, 'No answer'); } catch (e) {
    const err = new Error(e.message === 'No answer' ? 'No answer from there' : 'Couldn\'t reach it');
    err.unreachable = true;
    throw err;
  }
  let json = null;
  try { json = await res.json(); } catch (e) { /* not JSON: said below */ }
  if (!res.ok) throw new Error(plain(json && json.error) || 'It answered with error ' + res.status);
  if (!json || typeof json !== 'object') throw new Error('The TV\'s file share service gave a strange answer');
  return json;
}

// \\nas\video, smb://nas/video or just nas: { host, share }, the share if it was in there.
export function tidyHost(text) {
  const parts = String(text || '').trim().replace(/^smb:/i, '').replace(/^[\\/]+/, '').split(/[\\/]+/);
  return { host: parts[0].replace(/^.*@/, ''), share: parts[1] || '' };
}

const opened = new Map(); // id -> a share's address while the service has it open
const opening = new Map(); // id -> the promise of it, shared by all who ask meanwhile

async function address(a) {
  if (opened.has(a.id)) return opened.get(a.id);
  if (!opening.has(a.id)) {
    const p = open(a);
    opening.set(a.id, p);
    // Changed or removed meanwhile: that address isn't this share's any more.
    p.then(to => { if (opening.get(a.id) === p) { opening.delete(a.id); opened.set(a.id, to); } }, () => { if (opening.get(a.id) === p) opening.delete(a.id); });
  }
  return opening.get(a.id);
}
async function open(a) {
  await startService();
  const r = await ask(LOCAL + '/connect?secret=' + SECRET, { method: 'POST', body: JSON.stringify({ host: a.host, share: a.share, user: a.user, password: a.password }) }, 30000);
  log('share: share open,', r.dialect, r.guest ? 'guest' : '', r.signed ? 'signed' : '');
  return r.address;
}

// A share's service quits when nothing has used it for a while: opened once more then.
async function get(a, path) {
  const base = await address(a);
  try { return await ask(base + path); } catch (e) {
    if (!e.unreachable && e.message !== 'not found') throw e;
    if (opened.get(a.id) === base) opened.delete(a.id); // else somebody has already
    return ask(await address(a) + path);
  }
}

export const browse = (a, path = '') => get(a, '/browse' + (path ? '?path=' + encodeURIComponent(path) : ''));
export const navIdOf = a => 'share:' + a.id; // in Home's menu
// A url from its answers may be relative to its address.
async function linkOf(a, url) {
  return new URL(url, await address(a) + '/').href;
}

// How far each user has watched what: nobody else keeps it for these files.
// { video id: [ms, its length, when] }, ms -1 when watched to the end. The oldest go first.
const SEEN_MAX = 1000;
const seenKey = a => 'shareSeen:' + a.id + ':' + me();
export const seenOf = a => store.get(seenKey(a), {});
export function setSeen(a, id, ms, length = 0) {
  const all = seenOf(a);
  if (ms) all[id] = [Math.round(ms), Math.round(length), Date.now()]; else delete all[id];
  const ids = Object.keys(all);
  if (ids.length > SEEN_MAX) ids.sort((x, y) => all[x][2] - all[y][2]).slice(0, ids.length - SEEN_MAX).forEach(x => { delete all[x]; });
  store.set(seenKey(a), all);
}

// The folders each user keeps at the top of a file share: [{ path, title, inside, disc,
// home: in Home's menu too }], in the order they were pinned.
const pinsKey = a => 'sharePins:' + a.id + ':' + me();
export const pinsOf = a => store.get(pinsKey(a), []);
export function setPin(a, folder, on) {
  const all = pinsOf(a), at = all.findIndex(p => p.path === folder.path);
  const pin = { path: folder.path, title: folder.title, inside: folder.inside || '', disc: !!folder.disc, home: !!folder.home };
  if (!on) { if (at >= 0) all.splice(at, 1); } else if (at >= 0) all[at] = pin; else all.push(pin);
  store.set(pinsKey(a), all);
  touchTopBar();
}
// This user's file shares and the folders of theirs in Home's menu: [{ navId, title, share, folder }].
export const inHomeMenu = () => [].concat(...myShares().map(a => [{ navId: navIdOf(a), title: a.name, share: a }]
  .concat(pinsOf(a).filter(p => p.home).map(p => ({ navId: 'shareFolder:' + a.id + ':' + p.path, title: p.title, share: a, folder: p })))));

// The videos that go on from this one, by their names: the same up to a number
// that's the next one or a little further ('Show S01E09' → 'S01E10', 'S02E01').
// list: the folder's videos in name order.
export function following(it, list) {
  const goesOn = (a, b) => {
    let i = 0;
    while (i < a.length && i < b.length && a[i].toLowerCase() === b[i].toLowerCase()) i++;
    while (i > 0 && /\d/.test(a[i - 1])) i--; // to where the number starts
    const x = /^\d+/.exec(a.slice(i)), y = /^\d+/.exec(b.slice(i));
    const by = x && y ? Number(y[0]) - Number(x[0]) : 0;
    return by >= 1 && by <= 3 && !/^(19|20)\d\d$/.test(x[0]); // years are other films
  };
  const out = [];
  let last = it;
  if (it.container === 'dvd') return out; // a disc's titles: the film and what comes with it
  for (const v of list.slice(list.findIndex(x => x.id === it.id) + 1)) {
    if (goesOn(last.title, v.title)) { out.push(v); last = v; } else if (out.length) break;
  }
  return out.slice(0, 100);
}

// --- Continue watching, where a share opens ------------------------------------
// What's been started, the last one first, and after an episode watched to its
// end the next one, when that's the last thing seen in its folder.
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const KEEP_NEXT_MS = 60 * 86400000; // a next episode is offered this long
const leftKey = a => 'shareLeft:' + a.id + ':' + me(); // taken out of it: { video id: when }
// A video's folder; a DVD's titles are 'where it is#n'.
const folderOf = id => { const m = /^(.*)#\d+$/.exec(id); return m ? m[1] : id.split('/').slice(0, -1).join('/'); };

export function leaveOut(a, source) {
  const seen = seenOf(a), all = store.get(leftKey(a), {});
  Object.keys(all).forEach(id => { if (!seen[id]) delete all[id]; });
  all[source] = Date.now();
  store.set(leftKey(a), all);
}

// The videos, as browse() gives them, and with each: source (whose watching put
// it here), next (it's the next episode), folder (its path), beside (the videos
// there, by name). under: only from that folder and those in it.
export async function toContinue(a, under = '', most = 12) {
  const seen = seenOf(a), left = store.get(leftKey(a), {}), touched = new Set(), wanted = [];
  Object.keys(seen).sort((x, y) => (seen[y][2] || 0) - (seen[x][2] || 0)).forEach(id => {
    const [ms, , when] = seen[id], folder = folderOf(id), first = !touched.has(folder);
    if (under && id.indexOf(under + '/') !== 0) return;
    touched.add(folder);
    if (wanted.length >= most || left[id] >= when) return;
    if (ms > 0 || (first && !/#\d+$/.test(id) && Date.now() - when < KEEP_NEXT_MS)) wanted.push({ id, folder, next: ms < 0 });
  });
  const folders = [...new Set(wanted.map(w => w.folder))], videos = {};
  while (folders.length) {
    await Promise.all(folders.splice(0, 4).map(async f => {
      try {
        videos[f] = (await browse(a, f)).items.filter(i => i && i.type === 'video' && i.url && i.title)
          .sort((x, y) => (x.order || 0) - (y.order || 0) || byName.compare(x.title, y.title));
      } catch (e) { videos[f] = []; } // gone, or not to be reached: left out
    }));
  }
  const out = [];
  wanted.forEach(w => {
    const beside = videos[w.folder], was = beside.find(v => v.id === w.id);
    const it = was && w.next ? following(was, beside)[0] : was;
    if (it && !(w.next && seen[it.id])) out.push(Object.assign({}, it, { source: w.id, next: w.next, folder: w.folder, inside: w.folder.replace(/\/VIDEO_TS$/i, '').split('/').join(' › '), beside }));
  });
  return out;
}

// --- Adding one: what's on the network ------------------------------------------
export const askService = async (what, body, ms) => { await startService(); return ask(LOCAL + what + '?secret=' + SECRET, { method: 'POST', body: JSON.stringify(body) }, ms); };
// [{ host, name }]
export async function findServers() {
  const from = Date.now();
  try {
    const list = (await askService('/find', {}, 25000)).servers || [];
    log('share: looked on the network,', list.length, 'found,', list.filter(s => s.name).length, 'with a name,', Date.now() - from + 'ms');
    return list;
  } catch (e) { log('share: looking on the network failed,', e.message); throw e; }
}
// The names of what a server shares, for this user.
export async function sharesOn(v) {
  try {
    const list = (await askService('/shares', { host: v.host, user: v.user, password: v.password }, 30000)).shares || [];
    log('share: the server lists', list.length, 'shares');
    return list;
  } catch (e) { log('share: the server\'s list failed,', e.message); throw e; }
}

// What the player needs of a video of a file share's (screens/player.js,
// initial.fromShare). Its subtitles' links whole, where you are kept as Plex
// does: from a minute in, watched at 90%. The languages picked are kept per share.
export async function playable(a, it) {
  // A share's service may have quit since the folder was read: asked first, which opens it again.
  await get(a, '/manifest.json');
  let streamUrl = await linkOf(a, it.url), base = await address(a);
  const subtitles = [];
  for (const s of it.subtitles || []) if (s && s.url) subtitles.push({ url: await linkOf(a, s.url), lang: String(s.lang || ''), whole: !!s.whole, format: String(s.format || '').toLowerCase() });
  // A share's service can raise the sound of an AVI with MP3 as it plays; kept
  // per folder, as a series is usually as quiet all through.
  let louder = null;
  if (/^avi$/i.test(it.container || '')) {
    const can = await get(a, '/sound?path=' + encodeURIComponent(it.path)).catch(() => ({}));
    const key = 'shareLouder:' + a.id + ':' + me(), folder = it.path.split('/').slice(0, -1).join('/');
    const now = () => store.get(key, {})[folder] || 0;
    if (can.louder) louder = {
      now, // in steps of 1.5 dB
      set(steps) { const all = store.get(key, {}); if (steps) all[folder] = steps; else delete all[folder]; store.set(key, all); },
      url: () => streamUrl + (now() ? '&louder=' + now() : ''),
    };
  }
  // And turn an MKV's or M2TS's DTS sound, which the TV can't play, into AC-3 as it plays:
  // its address with that track converted, or null. index: the track's place in the file.
  const isTs = /^(m2ts|mts|ts)$/i.test(it.container || '');
  const converted = !isTs && !/^mkv$/i.test(it.container || '') ? null : async index => {
    const can = await get(a, '/dts?path=' + encodeURIComponent(it.path) + '&track=' + index).catch(e => ({ why: e.message }));
    log('share: DTS', can.ok ? 'as AC-3 ' + can.kbps + ' kbps, ' + can.channels + ' channels, ' + can.speed + ' times playback' : 'stays: ' + can.why);
    return can.ok ? streamUrl + '&dts=' + index : null;
  };
  const pickKey = 'shareTracks:' + a.id + ':' + me();
  return {
    type: 'clip', title: it.title, duration: Number(it.duration) || 0, streamUrl: louder ? louder.url() : streamUrl, container: String(it.container || '').toLowerCase(),
    fromShare: {
      id: 'share:' + a.id + ':' + it.id, show: 'share:' + a.id, subtitles, louder, converted, file: streamUrl,
      chapters: (it.chapters || []).map(ms => ({ startTimeOffset: ms })), // a DVD's
      // After a while away the service may have quit, and has new addresses:
      // what turns an old one into a new one, or null when they still hold.
      async renew() {
        const was = base;
        await get(a, '/manifest.json');
        base = await address(a);
        if (base === was) return null;
        const to = u => (String(u).indexOf(was + '/') === 0 ? base + u.slice(was.length) : u);
        streamUrl = to(streamUrl);
        return to;
      },
      // A DVD's subtitles: which there are, and the ones that have gone by since `after`.
      dvd: it.dvd && it.dvd.list ? Object.assign({ since: (stream, after) => ask(streamUrl.replace('/dvd?', '/subs?') + '&stream=' + stream + '&after=' + after) }, it.dvd) : null,
      sounds: isTs ? () => get(a, '/sounds?path=' + encodeURIComponent(it.path)).then(r => r.sounds || []).catch(() => []) : null, // [{ codec, lang }]
      audio: Array.isArray(it.audio) ? it.audio : [],
      choice: () => store.get(pickKey, {}),
      choose: c => store.set(pickKey, Object.assign(store.get(pickKey, {}), c)),
      progress(ms, length, ended) {
        if (ended || (length && ms >= length * 0.9)) setSeen(a, it.id, -1, length);
        else if (ms >= 60000) setSeen(a, it.id, ms, length);
      },
    },
  };
}

// Opens it and reads its top folder; rejects with what's wrong.
// Under a name of its own: what's tried may never be saved.
export async function checkShare(a) {
  const trial = Object.assign({}, a, { id: 'trial:' + newId() });
  try { await browse(trial); } finally { opened.delete(trial.id); }
}
