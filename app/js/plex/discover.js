// Plex's Discover service (plex.tv account token): people's bios and credits
// beyond what's in the library.
import { request } from './client.js';
import { session, onUserChange } from '../session.js';
import { pref } from '../util/prefs.js';

const DISCOVER = 'https://discover.provider.plex.tv';
let warmed = false;

// The TV takes seconds to open its first TLS connection; open it while the
// user is still looking at the cast row, not after they pick someone.
export function warm() {
  if (warmed) return;
  warmed = true;
  fetch(DISCOVER + '/identity').catch(() => {});
}

export async function person(id) {
  const json = await request(DISCOVER + '/library/people/' + id, { token: session.token });
  return ((json.MediaContainer || {}).Metadata || [])[0] || null;
}

// [{ type: 'actor' | 'director' | 'appeared' | ..., title, Credit: [{ role, Metadata }] }]
export async function credits(id) {
  const json = await request(DISCOVER + '/library/people/' + id + '/credits', { token: session.token });
  return (json.MediaContainer || {}).CreditGroup || [];
}

// What Plex is known to have of a person beyond the credits: the titles
// they're known for, and clips they feature in (interviews, behind the
// scenes), as Plex's own person page lists them. Each resolves to Plex's
// records ([] when there are none or it fails).
const personList = (id, what) => request(DISCOVER + '/library/people/' + id + '/' + what, { token: session.token })
  .then(json => (json.MediaContainer || {}).Metadata || [], () => []);
export const personKnownFor = id => personList(id, 'person_known_for');
export const personVideos = id => personList(id, 'featured-videos');

// Which of these discover ids you've watched (plex.tv's record), fifty a
// request: { id: true }.
export async function discoverWatched(ids) {
  const out = {};
  const parts = [];
  for (let i = 0; i < ids.length; i += 50) parts.push(ids.slice(i, i + 50));
  await Promise.all(parts.map(part => request(DISCOVER + '/library/metadata/' + part.join(',') + '/userState', { token: session.token }).then(json => {
    const st = (json.MediaContainer || {}).UserState;
    (Array.isArray(st) ? st : st ? [st] : []).forEach(u => { if (u.viewCount > 0) out[u.ratingKey] = true; });
  }, () => {})));
  return out;
}

// --- Watchlist (plex.tv, per account) -----------------------------------
// Discover ids are the 24-hex tail of a plex:// guid.

export function discoverId(item) {
  const guid = item.type === 'episode' || item.type === 'season' ? (item.grandparentGuid || item.parentGuid) : item.guid;
  const m = /^plex:\/\/(movie|show|episode|season)\/([0-9a-f]{24})$/.exec(guid || '');
  return m ? m[2] : null;
}

export async function watchlist(start, size) {
  const json = await request(DISCOVER + '/library/sections/watchlist/all', {
    token: session.token,
    params: { sort: 'watchlistedAt:desc', includeCollections: 1, includeExternalMedia: 1, 'X-Plex-Container-Start': start, 'X-Plex-Container-Size': size },
  });
  const mc = json.MediaContainer || {};
  return { total: mc.totalSize != null ? mc.totalSize : mc.size, items: mc.Metadata || [] };
}

export async function onWatchlist(id) {
  const json = await request(DISCOVER + '/library/metadata/' + id + '/userState', { token: session.token });
  const st = (json.MediaContainer || {}).UserState;
  const state = Array.isArray(st) ? st[0] : st;
  return !!(state && state.watchlistedAt);
}

export function setWatchlisted(id, on) {
  return request(DISCOVER + '/actions/' + (on ? 'addToWatchlist' : 'removeFromWatchlist'), {
    method: 'PUT', token: session.token, params: { ratingKey: id },
  });
}

// --- Ratings of what isn't in the library (plex.tv keeps them per account,
// as Plex's own apps rate a film from an actor's filmography). 1–10, -1 clears.

export function rateDiscover(id, rating) {
  return request(DISCOVER + '/actions/rate', {
    method: 'PUT', token: session.token, params: { identifier: 'tv.plex.provider.discover', key: id, rating },
  });
}

// Watched in plex.tv (a title not on your server), as Plex's own apps mark it:
// it goes in your watch history dated now (community.js setActivityDate moves it).
export function markWatched(id) {
  return request(DISCOVER + '/actions/scrobble', {
    method: 'PUT', token: session.token, params: { identifier: 'tv.plex.provider.discover', key: id },
  });
}
export function markUnwatched(id) {
  return request(DISCOVER + '/actions/unscrobble', {
    method: 'PUT', token: session.token, params: { identifier: 'tv.plex.provider.discover', key: id },
  });
}

// Your plex.tv state of one title: { watched, rating (1–10, 0 none) }.
export async function watchState(id) {
  const json = await request(DISCOVER + '/library/metadata/' + id + '/userState', { token: session.token });
  const st = (json.MediaContainer || {}).UserState;
  const u = (Array.isArray(st) ? st[0] : st) || {};
  return { watched: (u.viewCount || 0) > 0, rating: u.userRating > 0 ? u.userRating : 0 };
}

// Your ratings of these discover ids, fifty a request: id → 1–10 (unrated left out).
export async function discoverRatings(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 50) {
    const json = await request(DISCOVER + '/library/metadata/' + ids.slice(i, i + 50).join(',') + '/userState', { token: session.token }).catch(() => ({}));
    const st = (json.MediaContainer || {}).UserState;
    (Array.isArray(st) ? st : st ? [st] : []).forEach(u => { if (u.userRating > 0) out[u.ratingKey] = u.userRating; });
  }
  return out;
}

// --- Explore: Plex's own suggestion rows (Trending on Your Services, Most
// Watchlisted This Week, Coming Soon…), as Plex promotes them, with their
// first movies and shows. Trailer and browse-by rows are left out.

export async function exploreHubs(count = 20) {
  const json = await request(DISCOVER + '/hubs/promoted', { token: session.token, params: { includeMeta: 1 } });
  const hubs = ((json.MediaContainer || {}).Hub || [])
    .filter(hb => hb.key && !/trailer|genres|decades|award|preferred-services/i.test(hb.key));
  return Promise.all(hubs.map(hb => request(DISCOVER + hb.key, { token: session.token, params: { count, includeMeta: 1 } })
    .then(j => ({ title: hb.title, items: ((j.MediaContainer || {}).Metadata || []).filter(m => m.type === 'movie' || m.type === 'show') }),
      () => ({ title: hb.title, items: [] }))));
}

// --- A title's Discover record (plex.tv) ----------------------------------
// Fetched once per title per run, for what the library doesn't have:
// oscars: { wins, nominations } or null (films only)
// imdb: its IMDb number (without the tt) or null
// advisory: Common Sense Media's { age, line } or null
// reviews: Rotten Tomatoes critics' [{ critic, source, text, fresh }]
const RETRY_MS = 60000; // a failed request is asked again after this, not kept
const detailCache = new Map();

// Cast first, then directors and writers, as person tiles (tagKey: their
// Discover id, for the person page).
const people = (list, role) => (list || []).map(p => ({
  type: 'person', title: p.tag, sub: role || p.role || '', thumb: p.thumb, tagKey: p.id,
  ratingKey: 'person:' + p.id + ':' + (role || 'actor'),
}));

const pic = (m, type) => ((m.Image || []).find(i => i.type === type) || {}).url || '';

function readDetails(json, type) {
  const m = ((json.MediaContainer || {}).Metadata || [])[0] || {};
  const oscarList = (m.AwardNominee || []).filter(a => a.award === 'Oscar');
  const csm = (m.CommonSenseMedia || [])[0];
  const imdb = (m.Guid || []).find(g => /^imdb:\/\/tt\d+/.test(g.id));
  const age = csm && (csm.AgeRating || []).find(a => a.age);
  return {
    summary: m.summary || '', tagline: m.tagline || '', year: m.year || null, contentRating: m.contentRating || '', released: m.originallyAvailableAt || '',
    art: m.art || pic(m, 'background'), thumb: m.thumb || pic(m, 'coverPoster'),
    people: people(m.Role).concat(people(m.Director, 'Director'), people(m.Writer, 'Writer')),
    oscars: type === 'movie' && oscarList.length ? { wins: oscarList.filter(a => a.isWinner).length, nominations: oscarList.length } : null,
    imdb: imdb ? imdb.id.slice(9) : null,
    advisory: csm && (age || csm.oneLiner) ? { age: age ? age.age : null, line: csm.oneLiner || '' } : null,
    reviews: (m.Review || []).filter(r => r.text).map(r => ({
      critic: r.tag || '', source: r.source || '', text: r.text,
      fresh: /fresh|upright/.test(r.image || '') ? true : /rotten|spilled/.test(r.image || '') ? false : null,
    })),
  };
}

const detailId = item => (item.type === 'movie' || item.type === 'show' ? discoverId(item) : null);

// Known now: the record, null (none), or undefined (not asked yet / on its way).
export function cachedDetails(item) {
  const id = detailId(item);
  if (!id) return null;
  const v = detailCache.get(id);
  return v && typeof v.then === 'function' ? undefined : v;
}

export function loadDetails(item) {
  const id = detailId(item);
  if (!id) return Promise.resolve(null);
  if (!detailCache.has(id)) {
    detailCache.set(id, request(DISCOVER + '/library/metadata/' + id, { token: session.token, params: { includeReviews: 1 } }).then(json => {
      const d = readDetails(json, item.type);
      detailCache.set(id, d);
      return d;
    }, () => { detailCache.set(id, null); setTimeout(() => { if (detailCache.get(id) === null) detailCache.delete(id); }, RETRY_MS); return null; }));
  }
  return Promise.resolve(detailCache.get(id));
}

// A film's Oscars, from the same record.
export function cachedOscars(item) {
  if (item.type !== 'movie') return null;
  const d = cachedDetails(item);
  return d === undefined ? undefined : d && d.oscars;
}

export function loadOscars(item) {
  if (item.type !== 'movie') return Promise.resolve(null);
  return loadDetails(item).then(d => d && d.oscars);
}

// --- Plex users' reviews (community.plex.tv) ---------------------------------
// Public reviews of a title in Plex's order (TOP: the most commented and
// liked first), as Plex's apps show them: [{ author, avatar, date, rating
// (0–10 or null), text, spoilers, id, comments, reactions }].
const COMMUNITY = 'https://community.plex.tv/api';
const REVIEWS_QUERY = 'query($id: ID!, $n: PaginationInt!) { metadataReviews(metadataID: $id, type: TOP, first: $n) { nodes { ' +
  '... on ActivityReview { id date message rating hasSpoilers commentCount reactionsCount userV2 { username displayName avatar } } ' +
  '... on ActivityWatchReview { id date message rating hasSpoilers commentCount reactionsCount userV2 { username displayName avatar } } } } }';
const userReviewCache = new Map();
const activityCache = new Map();

function community(query, variables) {
  return fetch(COMMUNITY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Plex-Token': session.token },
    body: JSON.stringify({ query, variables }),
  }).then(r => r.json()).then(json => json.data || {});
}
const userName = u => (u && (u.displayName || u.username)) || 'Plex user';
const count = v => parseInt(v, 10) || 0; // reactionsCount comes as a string

export function userReviews(item, n = 20) {
  const id = item.type === 'movie' || item.type === 'show' ? discoverId(item) : null;
  if (!id) return Promise.resolve([]);
  if (!userReviewCache.has(id)) {
    userReviewCache.set(id, community(REVIEWS_QUERY, { id, n }).then(d => ((d.metadataReviews || {}).nodes || [])
      .filter(r => r && r.message)
      .map(r => ({
        author: userName(r.userV2), avatar: r.userV2 && r.userV2.avatar, date: r.date, rating: r.rating, text: r.message,
        spoilers: !!r.hasSpoilers, id: r.id, comments: count(r.commentCount), reactions: count(r.reactionsCount),
      })), () => { userReviewCache.delete(id); return []; }));
  }
  return userReviewCache.get(id);
}

// A title's reviews as its page shows them (Settings → Appearance → Reviews):
// Plex users' (newest first) and Rotten Tomatoes critics' quotes, both, one
// of them, or none. Each { type: 'review', author, text, rating?, critic?… }.
export async function reviewsFor(item) {
  const which = pref('reviews');
  if (which === 'off' || (item.type !== 'movie' && item.type !== 'show')) return [];
  const [users, details] = await Promise.all([
    which === 'critics' ? [] : userReviews(item).catch(() => []),
    which === 'users' ? null : loadDetails(item).catch(() => null),
  ]);
  const critics = ((details && details.reviews) || []).map(r => ({ type: 'review', critic: true, author: r.critic || r.source, source: r.critic ? r.source : 'Rotten Tomatoes', text: r.text, fresh: r.fresh }));
  return users.map(r => Object.assign({ type: 'review' }, r)).concat(critics);
}

// The comments under a review, oldest first: [{ author, avatar, date, text, reactions }].
export function reviewComments(review) {
  if (!review.id || !review.comments) return Promise.resolve([]);
  return community('query($id: ID!) { activityComments(id: $id, first: 50) { nodes { id date message reactionsCount user { username displayName avatar } } } }', { id: review.id })
    .then(d => ((d.activityComments || {}).nodes || []).filter(c => c && c.message)
      .map(c => ({ author: userName(c.user), avatar: c.user && c.user.avatar, date: c.date, text: c.message, reactions: count(c.reactionsCount) })), () => []);
}

// You and your friends with a title: who watched it or put it on their
// Watchlist, newest first (Settings → Title pages → Activity from you and
// friends): [{ name, avatar, date, watched }].
export function activity(item) {
  const id = item.type === 'movie' || item.type === 'show' ? discoverId(item) : null;
  if (!id) return Promise.resolve([]);
  if (!activityCache.has(id)) {
    activityCache.set(id, community('query($id: ID!) { activityFeed(first: 20, metadataID: $id) { nodes { __typename date userV2 { username displayName avatar } } } }', { id })
      .then(d => ((d.activityFeed || {}).nodes || [])
        .filter(a => a && (a.__typename === 'ActivityWatchHistory' || a.__typename === 'ActivityWatchlist'))
        .map(a => ({ name: userName(a.userV2), avatar: a.userV2 && a.userV2.avatar, date: a.date, watched: a.__typename === 'ActivityWatchHistory' })),
      () => { activityCache.delete(id); return []; }));
  }
  return activityCache.get(id);
}

// --- Missing seasons and episodes (Settings → Appearance → Missing seasons
// and episodes). Discover lists a show's seasons and a season's episodes by
// the library item's plex:// guid; what's aired there and not in the
// library is shown greyed in its place.
const childCache = new Map();
onUserChange(() => [detailCache, userReviewCache, activityCache, childCache, whereCache, serviceCache].forEach(m => m.clear()));

function plexId(guid) {
  const m = /^plex:\/\/[a-z]+\/([0-9a-f]{24})$/.exec(guid || '');
  return m ? m[1] : null;
}

// Discover pages 20 at a time unless asked for more. null: no answer.
function childrenOf(guid) {
  const id = plexId(guid);
  if (!id) return Promise.resolve(null);
  if (!childCache.has(id)) {
    childCache.set(id, request(DISCOVER + '/library/metadata/' + id + '/children', {
      token: session.token, params: { 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 300,
        excludeElements: 'Role,Producer,Director,Writer,Image,Guid,Summary' }, // a quarter of the size
    }).then(json => (json.MediaContainer || {}).Metadata || [], () => { childCache.delete(id); return null; }));
  }
  return childCache.get(id);
}

// A season Discover lists nothing for under its own guid (another agent's
// guid, or local:// after Plex lost its match) is found by its number in
// the show's list.
export async function listed(parent) {
  let all = (await childrenOf(parent.guid)) || [];
  if (!all.length && parent.type === 'season' && parent.index != null) {
    const other = ((await childrenOf(parent.parentGuid)) || []).find(s => s.index === parent.index && s.guid !== parent.guid);
    if (other) all = (await childrenOf(other.guid)) || [];
  }
  return all;
}

function today() {
  const d = new Date();
  const two = n => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate());
}

// Aired seasons (of a show) or episodes (of a season) Discover has that
// `have` doesn't, marked missing: true. Had when the guid or the number
// matches (a library matched by an older agent has other guids for the same
// seasons). A missing season gives all its aired episodes.
export async function missing(parent, have) {
  if (!parent || (!pref('showMissing') && !parent.missing)) return [];
  const all = await listed(parent);
  const owned = {};
  const numbers = {};
  have.forEach(it => { if (it.guid) owned[it.guid] = true; if (it.index != null) numbers[it.index] = true; });
  const day = today();
  const year = new Date().getFullYear();
  return all.filter(it => {
    if (!it.guid || owned[it.guid] || numbers[it.index]) return false;
    if (it.type === 'episode') return (it.originallyAvailableAt || '9999') <= day;
    // Seasons have no date, only a year. A missing Specials season isn't a gap.
    return it.type === 'season' && it.index > 0 && (it.year || 9999) <= year && it.leafCount !== 0;
  }).map(it => {
    const m = {
      missing: true, $srv: parent.$srv, ratingKey: 'missing:' + it.ratingKey, guid: it.guid, type: it.type, title: it.title,
      summary: it.summary, index: it.index, year: it.year, duration: it.duration, leafCount: it.leafCount,
      originallyAvailableAt: it.originallyAvailableAt, thumb: it.thumb, UltraBlurColors: parent.UltraBlurColors,
    };
    if (it.type === 'season') {
      // What the season page needs from the library's show.
      Object.assign(m, {
        parentTitle: parent.title, parentGuid: parent.guid, parentRatingKey: parent.ratingKey,
        art: parent.art, parentThumb: parent.thumb, parentTheme: parent.theme, thumb: it.thumb || parent.thumb,
      });
    } else {
      Object.assign(m, {
        parentIndex: it.parentIndex != null ? it.parentIndex : parent.index,
        parentRatingKey: parent.missing ? null : parent.ratingKey,
        grandparentTitle: it.grandparentTitle || parent.parentTitle,
        grandparentRatingKey: parent.parentRatingKey,
        grandparentArt: parent.parentArt || parent.art, grandparentThumb: parent.parentThumb,
        grandparentTheme: parent.parentTheme, missingSeason: parent,
      });
    }
    return m;
  });
}

// The library's items with the missing ones in their places, by number;
// Specials (0) and unnumbered ones last.
export function merged(have, gaps) {
  if (!gaps.length) return have;
  const rank = i => (i == null ? 1e9 : i === 0 ? 1e9 - 1 : i);
  return have.map((it, i) => [rank(it.index), 0, i, it]).concat(gaps.map((it, i) => [rank(it.index), 1, i, it]))
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).map(x => x[3]);
}

// A title's neighbours in Plex's catalogue: [{ title, items }] (titles not
// necessarily in the library, as tiles: remote).
const RELATED = [['more-from-credits', 'More from this cast & crew'], ['similarTitles', 'You might also like']];
export async function related(item) {
  const id = detailId(item);
  if (!id) return [];
  const lists = await Promise.all(RELATED.map(([key, title]) =>
    request(DISCOVER + '/library/metadata/' + id + '/' + key, { token: session.token })
      .then(json => ({ title, items: ((json.MediaContainer || {}).Metadata || [])
        .filter(m => m.type === 'movie' || m.type === 'show')
        .map(m => ({ type: m.type, title: m.title, year: m.year, thumb: m.thumb, art: m.art, summary: m.summary,
          guid: m.guid || 'plex://' + m.type + '/' + m.ratingKey, ratingKey: 'discover:' + m.ratingKey,
          sub: m.year ? String(m.year) : '', remote: true })) }), () => null)));
  return lists.filter(l => l && l.items.length);
}

// Common Sense Media's whole review of a title: { age, stars, line, parents,
// good, talk: [text], concerns and positives: [{ label, rating 0–5, text }],
// parentsSay and kidsSay: { age, stars, count } or null }. null: none.
const senseCache = new Map();
export function commonSense(item) {
  const id = detailId(item);
  if (!id) return Promise.resolve(null);
  if (!senseCache.has(id)) {
    senseCache.set(id, request(DISCOVER + '/library/metadata/' + id + '/commonsensemedia', { token: session.token }).then(json => {
      const c = ((json.MediaContainer || {}).CommonSenseMedia || [])[0];
      if (!c) return null;
      const ages = c.AgeRating || [];
      const official = ages.find(a => a.type === 'official') || {};
      const say = type => {
        const a = ages.find(x => x.type === type);
        return a && a.age && a.ratingCount ? { age: Math.round(a.age), stars: Math.round(a.rating || 0), count: a.ratingCount } : null;
      };
      const topics = positive => (c.ParentalAdvisoryTopic || []).filter(t => !!t.positive === positive && t.tag)
        .map(t => ({ label: t.label || '', rating: t.rating, text: t.tag }));
      return {
        age: official.age ? Math.round(official.age) : null, stars: official.rating || 0, line: c.oneLiner || '',
        parents: c.parentsNeedToKnow || '', good: c.anyGood || '', talk: (c.TalkingPoint || []).map(t => t.tag).filter(Boolean),
        concerns: topics(false), positives: topics(true), parentsSay: say('adult'), kidsSay: say('child'),
      };
    }).catch(() => { senseCache.delete(id); return null; }));
  }
  return senseCache.get(id);
}

// Where a title can be watched, as Plex's own apps list it, for the country
// Plex places the account in: { streaming, paid }, each a list of services in
// Plex's order: { name, icon, offer }. streaming: with a subscription or
// free; paid: to rent or buy, offer its lowest prices ("Rent SEK 49.00 · Buy
// SEK 99.00"). null: Plex couldn't say.
// Plex's own free streams are left out: Velox can't play them (they come
// with ads only Plex's apps show), so listing Plex would point nowhere.
const whereCache = new Map();
const PAID = ['rent', 'buy'];
const OWN = 'plex';
export function whereToWatch(id) {
  if (!id) return Promise.resolve(null);
  if (!whereCache.has(id)) {
    whereCache.set(id, request(DISCOVER + '/library/metadata/' + id + '/availabilities', { token: session.token }).then(json => {
      const list = (((json && json.MediaContainer) || {}).Availability || []).filter(a => a && a.title && a.platform !== OWN)
        .sort((a, b) => (a.platformPriority || 0) - (b.platformPriority || 0));
      const out = { streaming: [], paid: [] };
      list.forEach(a => {
        const paid = PAID.indexOf(a.offerType) >= 0;
        const to = paid ? out.paid : out.streaming;
        let s = to.find(x => x.name === a.title);
        if (!s) to.push(s = { name: a.title, icon: a.platformColorThumb || '', offer: paid ? '' : a.offerTitle || '', prices: {} });
        // One service sells it in SD, HD and UHD: the lowest of each kind.
        const had = s.prices[a.offerType];
        if (paid && (!had || (Number(a.price) || 0) < had.price)) s.prices[a.offerType] = { price: Number(a.price) || 0, text: a.offerTitle || '' };
      });
      out.paid.forEach(s => { s.offer = PAID.map(k => s.prices[k] && s.prices[k].text).filter(Boolean).join('  ·  '); });
      return out;
    }).catch(() => { whereCache.delete(id); return null; }));
  }
  return whereCache.get(id);
}

// The service a title streams on (a subscription or free; not the shops that
// rent or sell it), for the corner of its poster: { name, icon }, the first
// in Plex's order, or null. Asked for twenty titles at a time, as the
// posters come on screen.
const serviceCache = new Map(); // id → the service, null (none), or a promise (on its way)
let serviceQueue = [];
let serviceTimer = 0;

export function cachedService(id) {
  const v = serviceCache.get(id);
  return v && typeof v.then === 'function' ? undefined : v;
}

function fetchServices(ids) {
  return request(DISCOVER + '/library/metadata/' + ids.join(','), { token: session.token }).then(json => {
    const found = {};
    ((json.MediaContainer || {}).Metadata || []).forEach(m => {
      const p = (m.AvailabilityPlatform || []).filter(x => x.type === 1 && x.platformColorThumb && x.platform !== OWN)
        .sort((a, b) => (a.priority || 0) - (b.priority || 0))[0];
      found[m.ratingKey] = p ? { name: p.title || '', icon: p.platformColorThumb } : null;
    });
    return found;
  });
}

export function loadService(id) {
  if (!id) return Promise.resolve(null);
  if (serviceCache.has(id)) return Promise.resolve(serviceCache.get(id));
  let done;
  const promise = new Promise(resolve => { done = resolve; });
  serviceCache.set(id, promise);
  serviceQueue.push({ id, done });
  clearTimeout(serviceTimer);
  serviceTimer = setTimeout(() => {
    const queue = serviceQueue;
    serviceQueue = [];
    for (let i = 0; i < queue.length; i += 20) {
      const part = queue.slice(i, i + 20);
      fetchServices(part.map(q => q.id)).then(found => {
        part.forEach(q => { const v = found[q.id] || null; serviceCache.set(q.id, v); q.done(v); });
      }, () => {
        // Not kept: asked again the next time its poster shows.
        part.forEach(q => { serviceCache.delete(q.id); q.done(null); });
      });
    }
  }, 80);
  return promise;
}

// A title's trailer in Plex's catalogue (for titles not in the library), as
// an item the player plays from its link (streamUrl). Discover's link
// redirects to Plex's video CDN, which AVPlay can't follow: it's opened here
// and the address it lands on is played. null: none.
const trailerCache = new Map();
export function discoverTrailer(id) {
  if (!id) return Promise.resolve(null);
  if (!trailerCache.has(id)) {
    trailerCache.set(id, request(DISCOVER + '/library/metadata/' + id + '/extras', { token: session.token }).then(json => {
      const list = ((json && json.MediaContainer) || {}).Metadata || [];
      const t = list.find(m => m.subtype === 'trailer');
      const part = t && t.Media && t.Media[0] && t.Media[0].Part && t.Media[0].Part[0];
      return part && part.key ? Object.assign({}, t, { partPath: part.key }) : null;
    }).catch(() => { setTimeout(() => trailerCache.delete(id), RETRY_MS); return null; }));
  }
  return trailerCache.get(id);
}

// Where a catalogue trailer actually plays from (its CDN playlist).
export async function trailerStream(t) {
  const res = await fetch(DISCOVER + t.partPath + (t.partPath.indexOf('?') < 0 ? '?' : '&') + 'X-Plex-Token=' + encodeURIComponent(session.token));
  if (!res.ok) throw new Error('trailer: ' + res.status);
  return res.url;
}
