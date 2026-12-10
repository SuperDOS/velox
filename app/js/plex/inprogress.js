// Home's In progress row (Settings → Home → In progress row): every film and
// episode you're partway through, one entry each, the latest first. Plex's
// Continue Watching keeps one entry per show (the episode you're on or the
// next one), so a second episode started of the same show isn't there.
// Asked for each time Home loads: it changes as you watch.
import { pref } from '../util/prefs.js';
import { error } from '../util/log.js';

export const IN_PROGRESS = 'velox.inprogress';
const MAX = 24;

// The row, or null (off, nothing partway, or the server didn't answer).
export async function inProgressHub(server, sections) {
  if (!pref('inProgressRow')) return null;
  const asks = [];
  sections.forEach(s => {
    const type = s.type === 'movie' ? 1 : s.type === 'show' ? 4 : 0;
    if (!type) return;
    asks.push(server.get('/library/sections/' + s.key + '/all', {
      type, inProgress: 1, sort: 'lastViewedAt:desc', 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': MAX,
    }).then(r => (r && r.Metadata) || [], e => { error('in progress row failed', s.title, e); return []; }));
  });
  const all = [].concat.apply([], await Promise.all(asks))
    .filter(m => m.viewOffset > 0)
    .sort((a, b) => (b.lastViewedAt || 0) - (a.lastViewedAt || 0))
    .slice(0, MAX);
  if (!all.length) return null;
  return { hubIdentifier: IN_PROGRESS, title: 'In progress', type: 'mixed', size: all.length, more: false, Metadata: all };
}

// For Settings → Home → Rows.
export function inProgressRowList() {
  return pref('inProgressRow') ? [{ hubIdentifier: IN_PROGRESS, title: 'In progress' }] : [];
}
