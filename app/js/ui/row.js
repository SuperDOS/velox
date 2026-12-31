// Horizontal, virtualized row. The focused tile stays in the first place and
// the track slides under it (Settings → Look → Row focus: or focus moves right
// until the middle, the track slides under it there, and near the end the
// track stops and the ring moves on to the last tile). Every move is compositor-only transforms; the ring never repaints.
// left: where the first tile goes; width: of what the row lies in (Home beside
// its left menu).
// expand: its posters may widen into their artwork (ui/opencard.js).
// more: { onSelect } adds a "View all" tile after the last item.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { arrowRight } from './icons.js';
import { createTile, fillTile, KINDS } from './tile.js';
import { W } from '../util/screen.js';
import { magnify, magnifySpread } from './focusfx.js';
import { pref } from '../util/prefs.js';
import { holdJump } from '../input.js';
import { OpenCard, fetchCard, expands, opensAtOnce, canOpen, REST_MS } from './opencard.js';

const GAP = 28;
const LEFT = 96;
const RIGHT = 96;   // the last tile stops this far from the right edge

export class Row {
  constructor({ title, kind = 'poster', size = KINDS[kind], items = [], caption = false, onFocus, onSelect, more = null, left = LEFT, width = W, expand = false }) {
    this.kind = kind;
    this.size = size; // the kind's tile size unless given (Fix match uses bigger posters)
    this.step = this.size.w + GAP;
    this.items = items;
    this.index = 0;
    this.scroll = 0;
    this.more = more;
    this.spread = magnifySpread(kind);
    this.active = false;
    this.onFocus = onFocus;
    this.onSelect = onSelect;

    this.el = h('section', 'row row-' + kind);
    this.titleEl = h('h2', 'row-title', this.el);
    setText(this.titleEl, title || '');
    this.left = left;
    if (left !== LEFT) this.titleEl.style.marginLeft = left + 'px';
    const clip = h('div', 'row-clip', this.el);
    this.track = h('div', 'row-track', clip);
    this.track.style.left = left + 'px';
    this.ring = h('div', 'ring', clip);
    this.ring.style.left = (left - 8) + 'px';
    this.viewW = width - left - RIGHT;
    this.ring.style.width = (this.size.w + 16) + 'px';
    this.ring.style.height = (this.size.h + 16) + 'px';

    this.expand = expand && expands(kind);
    this.resting = '';  // the title the focus is on, while the row is in use
    this.opens = [];    // the ones that have widened: { key, index, card }; the last one the focus was on too, with At once
    this.cards = [];    // the wide cards, used by turns
    this.last = '';     // the title the focus was on before
    this.atOnce = this.expand && opensAtOnce();
    if (this.atOnce) this.el.classList.add('xquick');
    this.pictures = new Map();
    this.captionH = caption ? 70 : 0;
    clip.style.height = (this.size.h + this.captionH + 24) + 'px';
    // Pop and Magnify grow the focused poster 10%: room under it, or it
    // reaches the next row's title.
    const grows = pref('focusStyle') === 'pop' || pref('focusStyle') === 'magnify';
    this.height = (title ? 64 : 0) + this.size.h + this.captionH + 24 + (grows ? 20 : 0);

    // Enough tiles to cover the screen edge to edge, plus one on each side.
    this.poolSize = Math.ceil(W / this.step) + 3 + (this.atOnce ? 4 : 0); // At once goes further a step
    this.pool = [];
    for (let i = 0; i < this.poolSize; i++) {
      const tile = createTile(kind, { caption, size });
      tile.index = -1;
      this.track.appendChild(tile.el);
      this.pool.push(tile);
    }
    if (more) {
      this.moreTile = h('div', 'tile tile-' + kind + ' tile-more', this.track);
      const frame = h('div', 'tile-frame', this.moreTile);
      frame.style.width = this.size.w + 'px';
      frame.style.height = this.size.h + 'px';
      const inner = h('div', 'more-inner', frame);
      inner.innerHTML = arrowRight;
      h('div', 'more-label', inner).textContent = 'View all';
      this.moreFx = { el: this.moreTile };
    }
    this.render();
  }

  setItems(items, keepKey) {
    this.items = items;
    if (keepKey) {
      const i = items.findIndex(it => it.ratingKey === keepKey);
      this.index = i >= 0 ? i : Math.min(this.index, this.count() - 1);
    } else {
      this.index = Math.min(this.index, Math.max(0, this.count() - 1));
    }
    // Refilled (gen), keeping what each tile showed: the same title at a new
    // picture address swaps its picture in place (ui/tile.js fillTile).
    for (const t of this.pool) { t.index = -1; t.gen = -1; }
    this.render();
  }

  setTitle(title) {
    setText(this.titleEl, title);
  }

  // Items plus the View all tile.
  count() {
    return this.items.length + (this.more && this.items.length ? 1 : 0);
  }

  // The focused item; null on View all.
  current() {
    return this.items[this.index] || null;
  }

  // What the page should show for the focus: on View all, the last title.
  shown() {
    return this.items[Math.min(this.index, this.items.length - 1)] || null;
  }

  onMore() {
    return !!this.more && this.index === this.items.length;
  }

  setActive(on) {
    this.active = on;
    toggleClass(this.el, 'active', on);
    if (this.expand) this.rest();
  }

  focusIndex(i) {
    if (!this.items.length) return;
    this.index = Math.max(0, Math.min(this.count() - 1, i));
    this.render();
    if (this.onFocus) this.onFocus(this.shown(), this);
  }

  // Expand cards: the focus is somewhere else, or here now. An open card shuts
  // in the same movement; this one opens once the focus has rested on it.
  rest() {
    const item = this.active ? this.current() : null;
    const key = item ? (item.$srv || '') + ':' + item.ratingKey : '';
    if (key === this.resting) return;
    if (this.resting) this.last = this.resting;
    this.resting = key;
    clearTimeout(this.restTimer);
    if (!key || !this.atOnce) this.shut([]); // At once: the last one stays open until the next one is
    if (!key) { this.last = ''; return; }
    if (this.isOpen(key)) return;
    this.restTimer = setTimeout(() => this.openCard(item, key), this.atOnce ? 0 : REST_MS);
    // At once: its picture is on its way before the focus has landed (not for each one a held arrow passes).
    if (this.atOnce && !document.documentElement.classList.contains('fast')) this.picture(item);
  }

  isOpen(key) { return this.opens.some(o => o.key === key); }

  // What item's card needs, the last few kept: At once has the ones around it fetched ahead.
  picture(item) {
    const key = (item.$srv || '') + ':' + item.ratingKey;
    const p = this.pictures.get(key) || fetchCard(item).catch(() => null);
    this.pictures.delete(key);
    this.pictures.set(key, p); // the last used last
    if (this.pictures.size > 9) this.pictures.delete(this.pictures.keys().next().value);
    return p;
  }

  async openCard(item, key) {
    const got = await this.picture(item);
    if (this.atOnce && this.resting === key) [1, -1, 2].forEach(d => { const it = this.items[this.index + d]; if (it && canOpen(it)) this.picture(it); });
    if (this.resting !== key || !this.el.isConnected) return;
    const tile = this.pool[this.index % this.poolSize];
    if (!got || tile.index !== this.index) { this.shut([this.last]); return; }
    // One that's shut, the longest ago first.
    let card = this.cards.find(c => !this.opens.some(o => o.card === c));
    if (!card || this.cards.length < (this.atOnce ? 3 : 1)) card = new OpenCard(this.track, this.size);
    else this.cards.splice(this.cards.indexOf(card), 1);
    this.cards.push(card);
    card.fill(this.current(), tile, got);
    const index = this.index;
    card.put(this.xOf(index));
    // Drawn covered for a frame first, so it's uncovered from there.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (this.resting !== key || this.index !== index) return;
      this.opens = this.opens.filter(o => this.stays(o, [this.last]));
      this.opens.push({ key, index, card });
      card.cover(true);
      this.sized();
    }));
  }

  stays(o, keys) {
    if (keys.indexOf(o.key) !== -1) return true;
    o.card.cover(false);
    o.card.at(false);
    return false;
  }

  // Every open card shut but these.
  shut(keys) {
    const n = this.opens.length;
    if (!n) return;
    this.opens = this.opens.filter(o => this.stays(o, keys));
    if (this.opens.length !== n) this.sized();
  }

  // Something opened or shut: the tiles move for this (app.css), otherwise they're just placed.
  sized() {
    toggleClass(this.el, 'xshut', !this.opens.length);
    clearTimeout(this.shutTimer);
    if (!this.opens.length) this.shutTimer = setTimeout(() => this.el.classList.remove('xshut'), 560);
    this.render();
  }

  // Where item i is on the track: past the open cards before it. 12: they're a little bigger too (Pop, Magnify).
  xOf(i) {
    return i * this.step + this.opens.filter(o => o.index < i).length * (this.opens.length ? this.opens[0].card.w - this.size.w + 12 : 0);
  }

  // Returns false at the edges so the parent can decide what to do.
  move(dx) {
    // Held a while: five at a time, stopping at either end.
    const k = holdJump(5);
    let next = this.index + dx * k;
    if (k > 1) next = Math.max(0, Math.min(this.count() - 1, next));
    if (next < 0 || next >= this.count() || next === this.index) return false;
    this.index = next;
    this.render();
    if (this.onFocus) this.onFocus(this.shown(), this);
    return true;
  }

  select() {
    if (this.onMore()) this.more.onSelect();
    else if (this.onSelect && this.current()) this.onSelect(this.current(), this);
  }

  render() {
    if (this.expand) this.rest();
    const n = this.count();
    // The same titles somewhere else in the list now (refilled): their cards are put away.
    if (this.opens.some(o => { const it = this.items[o.index]; return !it || (it.$srv || '') + ':' + it.ratingKey !== o.key; })) {
      this.opens.forEach(o => this.stays(o, []));
      this.opens = [];
    }
    const x = this.xOf(this.index);
    const open = this.opens.find(o => o.index === this.index);
    toggleClass(this.el, 'xopen', !!open);
    this.opens.forEach(o => { o.card.at(o === open); o.card.place(this.xOf(o.index)); });
    const before = this.scroll;
    // Settings → Look → Row focus: 'left' (as Plex's own apps) keeps the
    // focused tile in the first place, the row sliding under it, so moving
    // between rows lands in the same spot; 'middle' keeps it centred, except
    // near either end.
    const maxScroll = Math.max(0, this.xOf(n) - GAP - this.viewW);
    const centre = Math.round((this.viewW - this.size.w) / 2);
    this.scroll = pref('rowFocus') === 'left' ? x : Math.max(0, Math.min(maxScroll, x - centre));
    // An open card: the row slides only as far as it takes to fit.
    if (open) this.scroll = Math.max(this.scroll, x + open.card.w - this.viewW);
    const moving = this.expand && (this.atOnce || /\bx(open|shut)\b/.test(this.el.className));
    // Tiles from the screen's left edge to its right edge.
    // (At once: from the leftmost of where it was and where it goes, so none goes missing on the way.)
    const from = (this.atOnce ? Math.min(before, this.scroll) : this.scroll) - this.left;
    let first = Math.max(0, Math.floor(from / this.step));
    while (first > 0 && this.xOf(first) > from) first--;
    const last = Math.min(this.items.length, first + this.poolSize);
    for (let i = first; i < last; i++) {
      const tile = this.pool[i % this.poolSize];
      if (tile.index !== i) {
        tile.index = i;
        // Used for another title now: it's put there, not slid across the row.
        if (moving) { tile.el.style.transition = 'none'; setTimeout(() => { tile.el.style.transition = ''; }, 50); }
        tile.el.style.visibility = '';
      }
      setTransform(tile.el, 'translateX(' + this.xOf(i) + 'px)');
      if (this.expand) toggleClass(tile.el, 'xon', this.opens.some(o => o.index === i));
      fillTile(tile, this.items[i]);
      const d = Math.abs(i - this.index);
      magnify(tile, d <= this.spread ? d : -1);
    }
    // Slots not covering any item this frame.
    for (const tile of this.pool) {
      if (tile.index < first || tile.index >= last) {
        tile.index = -1;
        tile.el.style.visibility = 'hidden';
      }
    }
    if (this.moreTile) {
      const at = this.items.length;
      this.moreTile.style.visibility = at ? '' : 'hidden';
      setTransform(this.moreTile, 'translateX(' + this.xOf(at) + 'px)');
      const d = Math.abs(at - this.index);
      magnify(this.moreFx, d <= this.spread ? d : -1);
    }
    setTransform(this.track, 'translateX(' + (-this.scroll) + 'px)');
    setTransform(this.ring, 'translateX(' + (x - this.scroll) + 'px)');
  }
}
