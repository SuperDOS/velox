// Settings → Look → Expand cards: rest on a poster on Home or in a library's
// Recommended and it widens to 16:9 artwork with the title's logo; an episode
// uses its own picture. ui/row.js moves the tiles after it along.
//
// Nothing's width is animated (that would be layout on every frame, too much
// for an old TV): the wide card is laid out whole, once, over the poster, and
// uncovered by two transforms, the clip coming from the left as its content
// goes the other way. The picture and logo are fetched and decoded before.
//
// Two ways (pref expandCards): true waits for the focus to rest; 'move' opens it
// as the focus gets there, and the one it was on stays open until the next one does:
// so the row only ever goes one way. The pictures around it are fetched ahead.
import { h, setTransform, toggleClass } from '../util/dom.js';
import { serverOf } from '../session.js';
import { pref } from '../util/prefs.js';
import { spoilerPicture, spoilerBlur } from './tile.js';
import { useKnownStills, lookForStills } from '../plex/stills.js';

export const REST_MS = 650; // the focus rests this long first
const STILL_MS = 1200;      // at most this long to find out whether an episode's picture is its own
const wait = ms => new Promise(r => setTimeout(r, ms));

// The picture, decoded; null when it can't be had.
function fetchPicture(url) {
  if (!url) return Promise.resolve(null);
  const img = new Image();
  img.alt = '';
  img.src = url;
  if (img.decode) return img.decode().then(() => img, () => null);
  return new Promise(r => { img.onload = () => r(img); img.onerror = () => r(null); });
}

// What the card needs for item; null when it has no artwork of its own shape.
export async function fetchCard(item) {
  const server = serverOf(item);
  if (!server || !canOpen(item)) return null;
  const episode = item.type === 'episode';
  if (episode && !item.missing) {
    // A season whose episodes all share one picture: the right one instead.
    await Promise.race([lookForStills([item]), wait(STILL_MS)]);
    useKnownStills([item]);
  }
  const path = episode ? item.thumb || item.grandparentArt : item.art;
  const logo = (item.Image || []).find(i => i.type === 'clearLogo');
  const blurred = path === item.thumb && spoilerPicture(item);
  const [art, name] = await Promise.all([
    fetchPicture(server.image(path, 640, 360, blurred ? spoilerBlur(640) : undefined)),
    fetchPicture(logo ? server.image(logo.url, 560, 168, { format: 'png' }) : ''),
  ]);
  return art && { art, name };
}

export class OpenCard {
  // size: the poster's; parent: the row's track.
  constructor(parent, size) {
    this.size = size;
    this.w = Math.round(size.h * 16 / 9);
    this.el = h('div', 'xcard', parent);
    this.el.style.width = this.w + 'px';
    this.el.style.height = size.h + 'px';
    // Grows about the same point as the poster under it.
    this.body = h('div', 'xcard-body', this.el);
    this.body.style.transformOrigin = size.w / 2 + 'px ' + size.h / 2 + 'px';
    this.clip = h('div', 'xcard-clip', this.body);
    this.inner = h('div', 'xcard-inner', this.clip);
    this.ring = h('div', 'xcard-ring', this.body);
    this.cover(false);
  }

  cover(open) {
    const away = this.w - this.size.w;
    setTransform(this.clip, 'translateX(' + (open ? 0 : -away) + 'px)');
    setTransform(this.inner, 'translateX(' + (open ? 0 : away) + 'px)');
    toggleClass(this.el, 'in', open);
  }

  // Along the row with the tiles; put: there at once, for another title.
  place(x) { this.el.style.transition = ''; setTransform(this.el, 'translateX(' + x + 'px)'); }
  put(x) { this.place(x); this.el.style.transition = 'none'; }
  // The focus is on it, or it's only still open.
  at(on) { toggleClass(this.el, 'at', on); }

  // tile: the poster's, whose marks (progress, badge, episode…) it keeps.
  fill(item, tile, { art, name }) {
    this.inner.innerHTML = '';
    art.className = 'xcard-art';
    this.inner.appendChild(art);
    h('div', 'xcard-fade', this.inner);
    const shown = n => n && n.style.display !== 'none';
    const title = name || h('div', 'xcard-name', this.inner);
    if (name) { name.className = 'xcard-logo'; this.inner.appendChild(name); }
    else title.textContent = (item.type === 'episode' && item.grandparentTitle) || item.title || '';
    toggleClass(title, 'over-bar', !!shown(tile.bar));
    toggleClass(title, 'by-owner', !!shown(tile.owner));
    [tile.bar, tile.badge, tile.ep, tile.owner, tile.service].forEach(n => { if (shown(n)) this.inner.appendChild(n.cloneNode(true)); });
    toggleClass(this.el, 'tile-missing', !!item.missing && !item.upcoming);
  }
}

export const expands = kind => kind === 'poster' && !!pref('expandCards');
export const opensAtOnce = () => pref('expandCards') === 'move';
// Whether a title has a picture to widen into, as far as can be told at once.
export const canOpen = item => item.type !== 'playlist' && item.type !== 'collection'
  && !!(item.type === 'episode' ? item.thumb || item.grandparentArt : item.art);
