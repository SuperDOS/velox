// Films Plex may have taken for another (Settings → Manage server → Check matches):
// the file's name is held against the title, and where they differ Plex is
// asked what it finds by the file's name. Only looks; Fix match changes.
import * as store from '../util/store.js';
import { warn } from '../util/log.js';
import { pref } from '../util/prefs.js';
import { toTag } from '../player/tracks.js';

const PAGE = 500;
const PARALLEL = 3;
const TAGS = /[\s([-]+(2160p|1080[pi]|720p|480p|576p|4k|uhd|blu-?ray|bd-?rip|br-?rip|web-?dl|web-?rip|hdtv|dvd-?rip|dvd|remux|x26[45]|h26[45]|hevc|xvid|divx)\b.*$/i;

// What to search for, from a file or folder's path: its name without the year,
// quality and dots. { title, year }; title '' when nothing is left.
export function nameOf(path) {
  let name = String(path || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]/g, ' ');
  // The last year in the name, so "1917.2019" searches for 1917 from 2019.
  const years = name.match(/\b(19|20)\d\d\b/g) || [];
  const year = years[years.length - 1];
  if (year && name.lastIndexOf(year) > 0) name = name.slice(0, name.lastIndexOf(year));
  name = name.replace(TAGS, '').replace(/[([\s-]+$/, '').replace(/\s+/g, ' ').trim();
  return { title: name, year };
}

const words = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/²/g, ' 2').replace(/³/g, ' 3').replace(/×/g, 'x')
  .split(/[^a-z0-9]+/).filter(w => w && !/^(the|a|an|and|of)$/.test(w));
const share = (some, all) => (some.length ? some.filter(w => all.indexOf(w) >= 0).length / some.length : 1);
// Most of each one's words are in the other.
const alike = (a, b) => share(a, b) > 0.5 && share(b, a) > 0.5;

const okKey = server => 'matchOk:' + server.id;
// "This is right": not asked about again, unless Plex takes it for yet another.
export function keepMatch(server, item) {
  store.set(okKey(server), Object.assign({}, store.get(okKey(server), {}), { [item.ratingKey]: item.guid }));
}

// A file named in another language (Herkules for Hercules): Plex is asked for
// its title in the languages the file has sound or subtitles in, and yours.
async function namedAbroad(server, o) {
  const full = await server.metadata(o.item.ratingKey);
  const streams = ((((full && full.Media || [])[0] || {}).Part || [])[0] || {}).Stream || [];
  const sound = streams.filter(s => s.streamType === 2), subs = streams.filter(s => s.streamType === 3);
  const tags = sound.map(s => s.languageCode).concat(pref('preferredLanguage'), subs.map(s => s.languageCode)).map(c => (c ? toTag(c) : ''));
  const langs = tags.filter((t, i) => t && t !== 'en' && tags.indexOf(t) === i).slice(0, 4);
  for (const lang of langs) {
    const r = (await server.matches(o.item.ratingKey, o.query.title, o.query.year, lang)).find(x => x.guid === o.item.guid);
    if (r && (alike(words(r.name), o.words) || share(o.words, words(r.name)) === 1)) return true;
  }
  return false;
}

// → [{ item, file, year, doubt }], year: what the file or folder says when Plex's is another. The most doubtful first. doubt: 2 Plex doesn't
// find this title by the file's name (or finds one that's called that), 1 it finds another first, or the year differs.
// progress(text) as it goes; stopped() → true ends it early.
export async function checkMatches(server, progress, stopped) {
  const ok = store.get(okKey(server), {});
  const odd = [];
  const libs = (await server.sections()).filter(s => s.type === 'movie');
  for (const lib of libs) {
    for (let at = 0; !stopped(); at += PAGE) {
      const page = await server.items(lib.key, at, PAGE, { type: 1 });
      page.items.forEach(item => {
        const path = (((item.Media || [])[0] || {}).Part || [{}])[0].file;
        const name = nameOf(path);
        if (!path || !name.title || ok[item.ratingKey] === item.guid) return;
        const file = path.split(/[\\/]/).pop(), titles = [item.title, item.originalTitle].filter(Boolean);
        const w = words(name.title), all = words(file.replace(/\.[a-z0-9]{2,4}$/i, ''));
        const named = !w.length || titles.some(t => alike(words(t), w) || alike(words(t), all));
        // A year in the title itself (1941, Blade Runner 2049) isn't when it's from.
        const own = y => !y || y === name.title || titles.some(t => t.indexOf(y) >= 0);
        const year = [name.year, nameOf(path.split(/[\\/]/).slice(-2)[0] + '.dir').year].find(y => !own(y));
        const late = !!year && !!item.year && Math.abs(year - item.year) > 1;
        if (named && !late) return;
        odd.push({ item, file, year: late ? year : '', words: w, query: { title: name.title, year }, doubt: 2 });
      });
      progress(Math.min(at + PAGE, page.total) + ' of ' + page.total);
      if (at + PAGE >= page.total) break;
    }
  }
  let next = 0, done = 0, failed = 0;
  const ask = async () => {
    while (next < odd.length && !stopped()) {
      const o = odd[next++];
      try {
        const found = await server.matches(o.item.ratingKey, o.query.title, o.query.year);
        const place = found.findIndex(r => r.guid === o.item.guid);
        const fits = r => alike(words(r.name), o.words), now = [o.item.title, o.item.originalTitle].some(t => t && alike(words(t), o.words));
        const better = !now && found.some(r => r.guid !== o.item.guid && fits(r)); // another has the file's own name
        o.doubt = place < 0 || (better && !o.item.title.split(' ').some(t => words(t).some(x => o.words.indexOf(x) >= 0))) ? 2 : place > 0 || better || o.year ? 1 : 0;
        if (o.doubt && !o.year && o.words.length && await namedAbroad(server, o)) o.doubt = 0;
      } catch (e) { failed++; warn('match check: one not looked up', e.message); }
      progress('looking up ' + (++done) + ' of ' + odd.length);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, ask));
  if (odd.length && failed === odd.length) throw new Error('Plex couldn\'t look them up');
  return odd.filter(o => o.doubt).sort((a, b) => b.doubt - a.doubt || (a.file < b.file ? -1 : 1));
}
