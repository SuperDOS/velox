// The award filters (a library's Filter menu, the Awards button on collections
// and playlists): Oscars, BAFTAs and Golden Globes, each any, won, or won or
// nominated. picks: { oscar: 'won', … }, an award not in it being any.
import { relabel, showMenu } from './menu.js';

const AWARDS = [
  { key: 'oscar', title: 'Oscars', won: 'Won an Oscar', named: 'Oscar nominated', films: true },
  { key: 'bafta', title: 'BAFTAs', won: 'Won a BAFTA', named: 'BAFTA nominated' },
  { key: 'globe', title: 'Golden Globes', won: 'Won a Golden Globe', named: 'Golden Globe nominated' },
];
const STATES = [null, 'won', 'named'];
const NAMES = ['Any', 'Won', 'Won or nominated'];

export const awardLabel = (key, how) => AWARDS.find(a => a.key === key)[how];

// Menu rows, cycled with ◀▶ or OK. get(key) → 'won', 'named' or nothing; set(key, how or null).
export function awardRows(get, set, { films = true } = {}) {
  return AWARDS.filter(a => films || !a.films).map(a => {
    const it = { label: '', stay: true };
    const at = () => Math.max(0, STATES.indexOf(get(a.key) || null));
    const show = () => relabel(it, a.title + '  ·  ' + NAMES[at()]);
    it.adjust = dir => { set(a.key, STATES[(at() + dir + 3) % 3]); show(); };
    it.run = () => it.adjust(1);
    show();
    return it;
  });
}

// The Awards button's menu; done() once it closes, if anything changed.
export function awardMenu(picks, done, opts) {
  let dirty = false;
  showMenu({
    title: 'Awards', subtitle: 'Applied when you close this',
    items: awardRows(k => picks[k], (k, how) => { if (how) picks[k] = how; else delete picks[k]; dirty = true; }, opts),
    onClose: () => { if (dirty) { dirty = false; done(); } },
  });
}

export const awardButton = n => (n ? 'Awards (' + n + ')' : 'Awards');
