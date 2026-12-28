// "Who's watching?": the Plex Home users as avatars, the active one focused.
// Shown at startup if enabled, or when the profile in Home's menu is selected.
// A user with a PIN is asked for it: at startup the active one too, so picking
// the admin's picture can't skip their PIN; from the menu they're already in.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { session } from '../session.js';
import { byRecentUse, cachedHomeUsers, loadHomeUsers, switchToUser } from '../homeUsers.js';
import { showMenu, showPrompt } from '../ui/menu.js';
import { userAvatar } from '../ui/avatar.js';
import * as router from '../router.js';
import * as icons from '../ui/icons.js';
import { error } from '../util/log.js';

const PITCH = 308; // one user's width with its margins (app.css .whos-user)
const SCREEN = 1920;
const EDGE = 60; // free space past the first and last user when the row scrolls

export function WhosWatchingScreen({ users, onDone, onCancel }) {
  const el = h('div', 'screen whos');
  h('h1', 'whos-title', el).textContent = 'Who\'s watching?';
  const list = h('div', 'whos-list', el);
  const status = h('div', 'whos-status', el);
  const me = session.user && session.user.uuid;
  let choices = [];
  let tiles = [];
  let index = 0;
  let busy = false;

  function showUsers(homeUsers) {
    const on = choices[index] ? choices[index].uuid : me; // a fresher list: stay on the same one
    choices = byRecentUse(homeUsers);
    list.innerHTML = '';
    tiles = choices.map(u => {
      const tile = h('div', 'whos-user', list);
      const pic = h('div', 'whos-pic', tile);
      userAvatar(pic, u.thumb, u.title);
      if (u.protected) h('div', 'whos-lock', pic).innerHTML = icons.lock;
      setText(h('div', 'whos-name', tile), u.title);
      return tile;
    });
    index = Math.max(0, choices.findIndex(u => u.uuid === on));
    setText(status, choices.length ? '' : 'No Plex Home users found.');
    render();
  }

  function render() {
    tiles.forEach((t, i) => toggleClass(t, 'focus', i === index));
    // More users than fit: the focused one moves to the middle, but the row
    // never goes further than its ends. (It's centred, so it overflows evenly.)
    const width = tiles.length * PITCH;
    const max = width > SCREEN ? (width - SCREEN) / 2 + EDGE : 0;
    const x = ((tiles.length - 1) / 2 - index) * PITCH;
    setTransform(list, 'translateX(' + Math.max(-max, Math.min(max, x)) + 'px)');
  }
  if (users) showUsers(users);
  else {
    // The last list seen at once, then what plex.tv says now if that differs.
    const seen = cachedHomeUsers();
    if (seen.length) showUsers(seen);
    else setText(status, 'Loading Plex Home users…');
    loadHomeUsers().then(() => {
      const now = cachedHomeUsers();
      if (!busy && (!seen.length || JSON.stringify(now) !== JSON.stringify(seen))) showUsers(now);
    }, e => {
      error('Plex Home users failed', e);
      if (!seen.length) setText(status, 'Couldn’t load Plex Home users.');
    });
  }

  async function pick(u) {
    let pin;
    if (onCancel && u.uuid === me) { onCancel(); return; } // already them
    if (u.protected) {
      pin = await showPrompt({ title: 'PIN for ' + u.title, placeholder: 'PIN', secret: true });
      if (pin === null) return;
      if (!router.top() || router.top().el !== el) return;
    } else if (u.uuid === me) {
      onDone(); // the last user, no PIN: nothing to switch
      return;
    }
    busy = true;
    setText(status, 'Switching to ' + u.title + '…');
    try {
      await switchToUser(u, pin);
      onDone();
    } catch (e) {
      if (!router.top() || router.top().el !== el) return;
      busy = false;
      setText(status, '');
      error('switch user failed', e);
      const wrongPin = e.status === 401 || e.status === 403;
      showMenu({ title: wrongPin ? 'Wrong PIN' : 'Couldn\'t switch user', subtitle: wrongPin ? '' : e.message, items: [{ label: 'OK', run: () => {} }] });
    }
  }

  return {
    el,
    name: 'whos',
    onKey(action) {
      if (busy) return true;
      if (action === 'back' && onCancel) { onCancel(); return true; }
      if (!choices.length) return true;
      if (action === 'left') { index = Math.max(0, index - 1); render(); }
      else if (action === 'right') { index = Math.min(tiles.length - 1, index + 1); render(); }
      else if (action === 'enter') pick(choices[index]);
      return true;
    },
  };
}
