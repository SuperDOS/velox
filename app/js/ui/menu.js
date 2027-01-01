// A list of actions over the current screen (the item menu: hold OK on a tile).
// ▲▼ go round, as in the other menus.
import { h, toggleClass, setTransform } from '../util/dom.js';
import * as router from '../router.js';
import { roundStep } from '../input.js';
import { loopText } from './focusfx.js';
import { openPhoneText } from './phonetext.js';
import { warn } from '../util/log.js';

// items: [{ label, icon?, end?, run, on?, stay?, adjust?, className?, font? }]; a null entry draws a separator,
// { heading } a line of small print over the rows after it (neither takes focus).
// end: markup at the row's right edge (a shared server's colour dot).
// font: the label in that font-family (a font list).
// sideways(dir): ◀▶ do something else with it (fold a group).
// className: extra classes on the row (menu-nested: indented under the row above).
// stay: run without closing the menu (a tick-box list); the ticks then follow
// each item's on. adjust(dir): ◀▶ change the row's value in place (relabel() it).
// onClose runs however the menu closes, onBack after it when Back did. start: the row focused first when no
// row is on (rows counted without separators). focus: the row focused first
// whatever is on. anchor: an element (a toolbar button) to open just under,
// instead of at the right edge.
// oneLine: long labels end in "…" instead of wrapping (a list of names).
// fit: the box as wide as its longest row needs, on one line (up to most of
// the screen), instead of the usual width.
// center: in the middle of the screen (a list to read), not at the right edge.
let shown = null; // the open menu's element
export function showMenu({ title, subtitle, items, onClose, onBack, start = 0, focus = null, anchor = null, oneLine = false, fit = false, center = false }) {
  // Opened over another (two slow presses): that one would stay on screen without keys.
  if (shown && shown.parentNode) shown.parentNode.removeChild(shown);
  const el = shown = h('div', 'menu-overlay', document.body);
  const box = h('div', 'menu-box' + (oneLine || fit ? ' menu-oneline' : '') + (fit ? ' menu-fit' : '') + (center ? ' menu-center' : ''), el);
  const titleEl = h('div', 'menu-title', box);
  titleEl.textContent = title || '';
  const subEl = subtitle != null ? h('div', 'menu-sub', box) : null;
  if (subEl) subEl.textContent = subtitle;
  // Long lists (filter values) scroll inside a clip.
  const clip = h('div', 'menu-clip', box);
  const track = h('div', 'menu-track', clip);
  const rows = [];
  const addRow = it => {
    if (!it) { h('div', 'menu-sep', track); return; }
    if (it.heading) { h('div', 'menu-head', track).textContent = it.heading; return; }
    const row = h('div', 'menu-row', track);
    if (it.icon) row.innerHTML = it.icon;
    if (it.on) row.classList.add('on');
    if (it.adjust) row.classList.add('menu-adjust');
    if (it.className) row.className += ' ' + it.className;
    it.labelEl = h('span', '', row);
    it.labelEl.textContent = it.label;
    if (it.font) it.labelEl.style.fontFamily = it.font;
    it.rowEl = row;
    if (it.end) (it.endEl = h('i', 'menu-end', row)).innerHTML = it.end;
    rows.push({ el: row, it });
  };
  items.forEach(addRow);
  if (anchor) placeUnder(el, box, anchor);
  loopText(titleEl); // a title too long for the box scrolls round
  const on = items.filter(it => it && !it.heading).findIndex(it => it.on);
  let index = focus != null ? focus : on >= 0 ? on : start;
  const render = () => {
    rows.forEach((r, i) => toggleClass(r.el, 'focus', i === index));
    const focused = rows[index] && rows[index].el;
    const room = clip.clientHeight;
    const y = focused ? Math.max(0, Math.min(focused.offsetTop + focused.offsetHeight / 2 - room / 2, track.offsetHeight - room)) : 0;
    setTransform(track, 'translateY(' + (-Math.round(y)) + 'px)');
  };
  render();

  function close() {
    router.setModal(null);
    if (el.parentNode) el.parentNode.removeChild(el);
    if (onClose) onClose();
  }

  router.setModal({
    onKey(action) {
      if (action === 'up' || action === 'down') index = roundStep(index, rows.length, action === 'up' ? -1 : 1);
      else if (action === 'back' || action === 'menu') { close(); if (onBack) onBack(); return; }
      else if ((action === 'left' || action === 'right') && rows[index] && rows[index].it.adjust) {
        rows[index].it.adjust(action === 'left' ? -1 : 1);
        return;
      }
      else if ((action === 'left' || action === 'right') && rows[index] && rows[index].it.sideways) { rows[index].it.sideways(action === 'left' ? -1 : 1); return; }
      else if (action === 'enter') {
        const r = rows[index];
        if (r && r.it.stay) { r.it.run(); rows.forEach(x => toggleClass(x.el, 'on', !!x.it.on)); return; }
        close();
        if (r) r.it.run();
        return;
      }
      render();
    },
  });
  // For what's only known later: setSubtitle a line (a count), add rows at the end,
  // replace them all (groups that fold out), with that one focused.
  return { close, setSubtitle: text => { if (subEl) subEl.textContent = text; }, add: more => { more.forEach(addRow); render(); },
    focus: at => { index = at; render(); },
    replace: (list, at) => { track.innerHTML = ''; rows.length = 0; list.forEach(addRow); index = at; render(); } };
}

// Top just below the anchor, lined up with its left edge (on the left half
// of the screen) or its right edge (page units: the overlay is scaled with
// the interface size).
function placeUnder(overlay, box, anchor) {
  const o = overlay.getBoundingClientRect();
  const a = anchor.getBoundingClientRect();
  if (!o.width || !a.width) return;
  const k = overlay.offsetWidth / o.width;
  box.style.transform = 'none';
  if (anchor.classList.contains('side-item')) { // in Home's left menu: beside it
    box.style.right = 'auto';
    box.style.left = Math.round((a.right - o.left) * k + 24) + 'px';
    box.style.top = Math.round(Math.max(40, Math.min((a.top - o.top) * k - 20, overlay.offsetHeight - box.offsetHeight - 40))) + 'px';
    return;
  }
  const top = (a.bottom - o.top) * k + 16;
  if ((a.left + a.right) / 2 - o.left < o.width / 2) {
    box.style.right = 'auto';
    box.style.left = Math.max(40, Math.round((a.left - o.left) * k)) + 'px';
  } else {
    box.style.right = Math.max(40, Math.round(overlay.offsetWidth - (a.right - o.left) * k)) + 'px';
  }
  box.style.top = Math.round(Math.min(top, overlay.offsetHeight - box.offsetHeight - 40)) + 'px';
}

// For rows whose wording is only known after a lookup (Add/Remove Watchlist).
export function relabel(item, label, end) {
  item.label = label;
  if (item.labelEl) item.labelEl.textContent = label;
  if (end != null) {
    item.end = end;
    if (!item.endEl && item.rowEl) item.endEl = h('i', 'menu-end', item.rowEl);
    if (item.endEl) item.endEl.innerHTML = end;
  }
}

// One line of text (Samsung's on-screen keyboard comes up on focus).
// Resolves with the text, or null when cancelled with Back.
const IME_DONE = 65376;
const IME_CANCEL = 65385;
// secret: a PIN (hidden digits, the TV's number keypad).
// phone: long things (addresses, API keys) can come from a phone or computer
// instead (ui/phonetext.js): a QR code and an address under the field, and
// what's sent there answers the prompt. The TV's keyboard would cover them,
// so it waits for OK. phone: 'key' keeps what's set now off that page.
export function showPrompt({ title, value = '', placeholder = '', secret = false, phone = false }) {
  return new Promise(resolve => {
    const el = h('div', 'menu-overlay', document.body);
    const box = h('div', 'menu-box prompt-box', el);
    h('div', 'menu-title', box).textContent = title || '';
    const input = h('input', 'prompt-input', box);
    input.value = value;
    input.placeholder = placeholder;
    if (secret) {
      // A number field brings up the TV's number keyboard (it ignores
      // inputmode on a password field); the digits are drawn as dots instead.
      input.type = 'number';
      input.setAttribute('inputmode', 'numeric');
      input.setAttribute('pattern', '[0-9]*');
      input.style.webkitTextSecurity = 'disc';
      input.classList.add('prompt-pin');
    }
    const hint = h('div', 'menu-sub', box);
    hint.textContent = 'OK to apply · Back to cancel';
    let done = false;
    let typing = !phone; // the field has the keys (the TV's keyboard is up)
    let page = null;
    const finish = v => {
      if (done) return;
      done = true;
      if (page) page.close();
      input.blur();
      router.setModal(null);
      if (el.parentNode) el.parentNode.removeChild(el);
      resolve(v);
    };
    input.addEventListener('keydown', e => {
      if (e.keyCode === IME_DONE) finish(input.value.trim());
      else if (e.keyCode === IME_CANCEL) finish(null);
    });
    // Plex PINs are four digits: the fourth one answers.
    if (secret) input.addEventListener('input', () => { if (/^\d{4}$/.test(input.value)) finish(input.value); });
    const type = () => { typing = true; hint.textContent = 'OK to apply · Back to cancel'; input.focus(); };
    if (phone) {
      box.classList.add('prompt-phone');
      hint.textContent = 'OK to type here · Back to cancel';
      const wrap = h('div', 'prompt-qr', box);
      const qrBox = h('div', 'prompt-qr-box', wrap);
      const side = h('div', 'prompt-qr-side', wrap);
      h('div', 'prompt-qr-label', side).textContent = 'Or type it on your phone or computer';
      const where = h('div', 'prompt-qr-url', side);
      where.textContent = 'Getting the page ready…';
      const note = h('div', 'prompt-qr-note', side);
      openPhoneText({ title, placeholder, value: phone === 'key' ? '' : value }).then(p => {
        if (done) { p.close(); return; }
        page = p;
        qrBox.innerHTML = p.svg;
        wrap.classList.add('ready');
        where.textContent = p.url.replace(/^http:\/\//, '');
        note.textContent = 'Scan the code, or open the address in a browser on the same network as the TV.';
        p.sent.then(text => { input.value = text; finish(text.trim()); });
      }, e => {
        // No page (the service didn't start, no network): the TV's keyboard, as ever.
        warn('phone text unavailable:', e && e.message);
        if (wrap.parentNode) wrap.parentNode.removeChild(wrap);
        box.classList.remove('prompt-phone');
        if (!done && !typing) type();
      });
    }
    router.setModal({
      onKey(action) {
        if (action === 'enter') { if (typing) finish(input.value.trim()); else type(); }
        else if (action === 'back') finish(null);
        else if (action === 'down' || action === 'up') { if (typing) input.focus(); }
      },
    });
    if (typing) setTimeout(() => input.focus(), 50);
  });
}
