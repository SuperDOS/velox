// A library's tabs, as Plex's own apps: Recommended · Library · Collections ·
// Genres across the top, after the library's icon. ▲ from a page's first
// row (or the grid's toolbar) reaches them, ◀▶ move along, OK switches in
// place (router.replace), so Back still goes to where the library was
// opened from. Settings → Library → Opens on picks the first one.
import { h, toggleClass } from '../util/dom.js';
import * as icons from './icons.js';
import * as router from '../router.js';
import { SideMenu, sideContent } from './sidemenu.js';
import { MENU_ICONS } from './menuicons.js';
import { sectionLabel } from '../plex/shared.js';
import { isFast, roundStep } from '../input.js';
import { pref } from '../util/prefs.js';
import { libraryTab } from '../nav.js';

export const TABS = { recommended: 'Recommended', library: 'Library', collections: 'Collections', genres: 'Genres' };
const ORDER = Object.keys(TABS);

// head: where they go (a .lib-head); current: the tab this page is;
// onRight: ▶ past Genres (the library's toolbar, on the same row); onLeft: ◀
// past the first, round to the row's other end. Without them the tabs go round.
export function LibTabs(head, section, current, { onRight = null, onLeft = null } = {}) {
  if (pref('libraryMenu') === 'side') return SideTabs(head, section, current);
  const icon = h('div', 'lib-title lib-icon', head);
  icon.innerHTML = section.type === 'show' ? icons.tv : icons.film;
  head.classList.add('lib-head-icon');
  const el = h('div', 'lib-tabs', head);
  const tabs = ORDER.map(id => {
    const t = h('div', 'lib-tab', el);
    t.textContent = TABS[id];
    toggleClass(t, 'current', id === current);
    return t;
  });
  let index = ORDER.indexOf(current);
  let active = false;

  function render() {
    tabs.forEach((t, i) => toggleClass(t, 'focus', active && i === index));
  }

  return {
    el,
    side: false,
    // These keys go back to the page.
    leaves: action => action === 'down' || action === 'back',
    get active() { return active; },
    // from: coming from the toolbar, 'last' onto Genres or 'first' round to the first.
    setActive(on, from) {
      active = on;
      index = on && from === 'last' ? ORDER.length - 1 : on && from === 'first' ? 0 : ORDER.indexOf(current);
      render();
    },
    // The keys while they have the focus; false lets ▲ reach the Home button.
    onKey(action) {
      switch (action) {
        case 'left':
          if (index === 0 && onLeft) { if (!isFast()) onLeft(); return true; }
          index = roundStep(index, ORDER.length, -1); render(); return true;
        case 'right':
          if (index === ORDER.length - 1 && onRight) { onRight(); return true; }
          index = roundStep(index, ORDER.length, 1); render(); return true;
        case 'enter':
          if (ORDER[index] !== current) router.replace(libraryTab(section, ORDER[index]));
          return true;
        case 'up': return false;
      }
      return true;
    },
  };
}

// The same down the left side (Settings → Library → Library menu), with the
// page's buttons (Shuffle, Sort, Filter…) under the tabs: ◀ from the first
// column opens it, ▲▼ move (and go round), ▶ or Back returns. x: where the page starts.
function SideTabs(head, section, current) {
  const page = head.parentNode, x = sideContent('libraryNames');
  page.classList.add('lib-side');
  head.style.left = x + 'px';
  h('h1', 'lib-title', head).textContent = sectionLabel(section);
  const menu = new SideMenu(page, 'libraryNames');
  const TAB_ICONS = { recommended: icons.sparkles, library: section.type === 'show' ? icons.tv : icons.film,
    collections: icons.collection, genres: MENU_ICONS.find(i => i[0] === 'theatre')[2] };
  const tabs = ORDER.map(id => ({ id, label: TABS[id], icon: TAB_ICONS[id], current: id === current }));
  let items = tabs;
  let index = ORDER.indexOf(current);
  let active = false;
  const render = () => menu.render(active ? index : -1);
  const set = () => { index = Math.min(index, items.length - 1); menu.setItems(items); render(); };
  set();

  return {
    el: menu.el,
    side: true,
    x,
    get active() { return active; },
    leaves: action => action === 'right' || action === 'back' || (action === 'enter' && !!items[index].current),
    // Whether ◀ at the page's edge opens it: a held arrow stops there first.
    opens: action => action === 'left' && !isFast(),
    // tools: [{ icon, label, run }]
    setTools(tools) {
      items = tabs.concat(tools.map((t, i) => ({ icon: t.icon, label: t.label, run: t.run, sepBefore: i === 0 })));
      set();
    },
    // tool: the button to be on; else the tab this page is.
    setActive(on, tool = -1) {
      if (on && !active) index = tool >= 0 ? ORDER.length + tool : ORDER.indexOf(current);
      active = on;
      render();
    },
    onKey(action) {
      if (action === 'up' || action === 'down') { index = roundStep(index, items.length, action === 'up' ? -1 : 1); render(); }
      else if (action === 'enter' && items[index].run) items[index].run();
      else if (action === 'enter' && !items[index].current) router.replace(libraryTab(section, items[index].id));
      return true;
    },
  };
}
