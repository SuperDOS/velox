// Home's menu down the left side instead of along the top (Settings → Home →
// Menu), and a library's tabs and buttons (ui/libtabs.js): the same
// entries in the same order, an icon each. Names beside them when it's opened, always, or never (then the focused one's as a
// tooltip, as two film libraries may share an icon, or none at all). Home itself moves the focus
// (screens/home.js); this draws it. Its size changes at once and only the
// names, the dark behind it and the scroll are animated: cheap on any TV.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { H } from '../util/screen.js';
import { pref } from '../util/prefs.js';
import { userAvatar } from './avatar.js';

const X = 48, NARROW = 80, WIDE = 316, WIDEST = 760; // as in app.css
const PAD = 8, ITEM = 56, STEP = 60, SEP = 20;
const TOP = 136, FOOT = 40; // kept clear: the logo's line above, some room below
const END_ROOM = 30; // extra room in .side-name for a trailing icon

export const sideMenu = () => pref('homeMenu') === 'side';
// What it's called in Settings and the menus.
export const menuPlace = () => (sideMenu() ? 'left menu' : 'top bar');
// Where it ends while it isn't in use, and where Home's page starts beside it.
// names: the setting for its names (Home's, or 'libraryNames').
export const sideEdge = (names = 'menuNames') => X + (pref(names) === 'always' ? WIDE : NARROW);
export const sideContent = names => sideEdge(names) + 44;

export class SideMenu {
  constructor(parent, names = 'menuNames') {
    this.names = names;
    this.shade = h('div', 'side-shade', parent);
    this.el = h('nav', 'side-menu', parent);
    this.clip = h('div', 'side-clip', this.el);
    this.track = h('div', 'side-track', this.clip);
    this.tag = h('div', 'side-tag', parent);
    this.items = [];
  }

  // items: [{ label, icon, avatar?, end?, el (set here), sepBefore }]
  setItems(items) {
    this.items = items;
    this.longest = 0;
    this.track.innerHTML = '';
    let y = 0;
    items.forEach(n => {
      if (n.sepBefore) { h('i', 'side-sep', this.track).style.top = (y + SEP / 2 - 3) + 'px'; y += SEP; }
      n.y = y;
      y += STEP;
      n.el = h('div', 'side-item' + (n.end ? ' has-end' : ''), this.track);
      n.el.style.top = n.y + 'px';
      const icon = h('i', 'side-icon', n.el);
      if (n.avatar) userAvatar(icon, n.avatar.thumb, n.label);
      else icon.innerHTML = n.icon;
      n.nameEl = h('span', 'side-name', n.el);
      n.nameEl.textContent = n.label;
      if (n.end) h('i', 'side-end', n.el).innerHTML = n.end;
    });
    this.inner = Math.max(0, y - STEP + ITEM);
    this.room = Math.min(H - TOP - FOOT, this.inner + 2 * PAD) - 2 * PAD;
    this.top = Math.round(Math.max(TOP, (H - this.room) / 2 - PAD)); // mid-screen, or lower when it would reach the logo's line
    this.el.style.top = this.top + 'px';
    this.clip.style.height = this.room + 'px';
  }

  // focused: the entry's place, or -1 while the menu isn't in use.
  render(focused) {
    const how = pref(this.names), open = focused >= 0, names = how === 'always' || (how === 'open' && open);
    // As wide as its longest name while it's in use, so none is cut short.
    if (names && open && !this.longest) this.longest = this.items.reduce((w, n) => Math.max(w, n.nameEl.scrollWidth + (n.end ? END_ROOM : 0)), 0);
    const width = !names ? NARROW : open ? Math.min(WIDEST, Math.max(WIDE, this.longest + 64 + 14 + 26 + 2 * PAD)) : WIDE;
    const over = names && open && (how !== 'always' || width > WIDE); // on top of the page: it darkens beside it
    this.el.style.width = width + 'px';
    toggleClass(this.el, 'names', names);
    toggleClass(this.el, 'over', over);
    toggleClass(this.shade, 'on', over);
    const at = this.items[open ? focused : 0];
    // Longer than the screen: the focused one kept mid-way.
    const scroll = at ? Math.round(Math.max(0, Math.min(this.inner - this.room, at.y + ITEM / 2 - this.room / 2))) : 0;
    setTransform(this.track, 'translateY(' + (-scroll) + 'px)');
    this.items.forEach((n, i) => { toggleClass(n.el, 'focus', i === focused); toggleClass(n.el, 'current', !!n.current || n.id === 'home'); });
    const tag = open && how === 'never' && !!at;
    if (tag) {
      setText(this.tag, at.label);
      setTransform(this.tag, 'translateY(' + (this.top + PAD + at.y - scroll) + 'px)');
    }
    toggleClass(this.tag, 'on', tag);
  }
}
