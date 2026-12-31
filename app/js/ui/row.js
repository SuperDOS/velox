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
import { OpenCard, expands, opensOnMove, canOpen, REST_MS } from './opencard.js';

const GAP = 28;
const LEFT = 96;
const RIGHT = 96;   // the last tile stops this far from the right edge
const HELD_MS = 160; // expand cards on the move: an arrow held down opens only where it stops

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
    this.opened = '';   // the one that has widened
    this.onMove = this.expand && opensOnMove();
    if (this.onMove) { this.el.classList.add('xmove'); this.pictures = new Map(); this.was = { index: 0, extra: 0 }; }
    this.captionH = caption ? 70 : 0;
    clip.style.height = (this.size.h + this.captionH + 24) + 'px';
    // Pop and Magnify grow the focused poster 10%: room under it, or it
    // reaches the next row's title.
    const grows = pref('focusStyle') === 'pop' || pref('focusStyle') === 'magnify';
    this.height = (title ? 64 : 0) + this.size.h + this.captionH + 24 + (grows ? 20 : 0);

    // Enough tiles to cover the screen edge to edge, plus one on each side.
    this.poolSize = Math.ceil(W / this.step) + 3;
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
    if (this.onMove) this.render();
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
    this.resting = key;
    clearTimeout(this.restTimer);
    if (this.onMove) {
      const open = !!key && canOpen(item);
      const held = document.documentElement.classList.contains('fast');
      this.opened = open && !held ? key : '';
      this.turn = true; // render() goes on with it, once the tiles are placed
      if (open && held) this.restTimer = setTimeout(() => { if (this.resting === key) { this.opened = key; this.turn = true; this.render(); } }, HELD_MS);
      return;
    }
    if (this.opened) this.openTo('');
    if (key) this.restTimer = setTimeout(() => this.openCard(item, key), REST_MS);
  }

  // The picture and logo of a title, fetched once and kept for the few around the focus.
  picture(item) {
    const key = (item.$srv || '') + ':' + item.ratingKey;
    let p = this.pictures.get(key);
    if (!p) {
      p = { got: undefined };
      p.done = this.card.fetch(item).catch(() => null).then(got => { p.got = got; return got; });
    }
    this.pictures.delete(key);
    this.pictures.set(key, p); // the last used last
    if (this.pictures.size > 9) this.pictures.delete(this.pictures.keys().next().value);
    return p;
  }

  // Expand cards on the move, from render(): the last card folds where its poster
  // now goes, the other one opens over the focused poster, from where that was.
  turnCard(extra) {
    const was = this.was;
    this.was = { index: this.index, extra };
    this.turn = false;
    if (!this.card) {
      if (!this.opened) return;
      this.card = new OpenCard(this.track, this.size);
      this.other = new OpenCard(this.track, this.size);
    }
    if (was.extra) {
      this.card.place(was.index * this.step + (was.index > this.index ? extra : 0));
      this.card.cover(false);
      [this.card, this.other] = [this.other, this.card];
    }
    toggleClass(this.el, 'xopen', !!this.opened);
    if (!this.opened) return;
    const card = this.card, key = this.opened, item = this.current(), tile = this.pool[this.index % this.poolSize];
    const p = this.picture(item);
    if (p.got === null) { this.shutCard(key); return; }
    card.cover(false);
    card.fill(item, tile, p.got || { art: null, name: null });
    card.place(this.index * this.step + (this.index > was.index ? was.extra : 0), true);
    card.place(this.index * this.step);
    card.cover(true);
    if (!p.got) p.done.then(got => {
      if (this.opened !== key || this.card !== card) return;
      if (got) card.fill(item, tile, got); else this.shutCard(key);
    });
    clearTimeout(this.aheadTimer);
    this.aheadTimer = setTimeout(() => {
      if (this.opened !== key) return;
      [1, -1, 2].forEach(d => { const it = this.items[this.index + d]; if (it && canOpen(it)) this.picture(it); });
    }, 60);
  }

  // It turned out to have no picture: back to the poster.
  shutCard(key) {
    if (this.opened !== key) return;
    this.opened = '';
    this.turn = true;
    this.render();
  }

  async openCard(item, key) {
    if (!this.card) this.card = new OpenCard(this.track, this.size);
    const got = await this.card.fetch(item).catch(() => null);
    if (!got || this.resting !== key || !this.el.isConnected) return;
    const tile = this.pool[this.index % this.poolSize];
    if (tile.index !== this.index) return;
    this.card.fill(this.current(), tile, got);
    setTransform(this.card.el, 'translateX(' + this.index * this.step + 'px)');
    // Drawn covered for a frame first, so it's uncovered from there.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (this.resting === key) this.openTo(key); }));
  }

  openTo(key) {
    this.opened = key;
    this.card.cover(!!key);
    // The tiles move only for this (app.css); otherwise they're just placed.
    toggleClass(this.el, 'xopen', !!key);
    toggleClass(this.el, 'xshut', !key);
    clearTimeout(this.shutTimer);
    if (!key) this.shutTimer = setTimeout(() => this.el.classList.remove('xshut'), 560);
    this.render();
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
    const x = this.index * this.step;
    // Settings → Look → Row focus: 'left' (as Plex's own apps) keeps the
    // focused tile in the first place, the row sliding under it, so moving
    // between rows lands in the same spot; 'middle' keeps it centred, except
    // near either end.
    const maxScroll = Math.max(0, n * this.step - GAP - this.viewW);
    const centre = Math.round((this.viewW - this.size.w) / 2);
    this.scroll = pref('rowFocus') === 'left' ? x : Math.max(0, Math.min(maxScroll, x - centre));
    // An open card: those after it move along, and the row slides only as far as it takes to fit.
    const wide = Math.round(this.size.h * 16 / 9);
    const extra = this.opened ? wide - this.size.w + 12 : 0; // 12: it's a little bigger too (Pop, Magnify)
    if (extra) this.scroll = Math.max(this.scroll, x + wide - this.viewW);
    const moving = this.onMove || this.expand && /\bx(open|shut)\b/.test(this.el.className);
    // Tiles from the screen's left edge to its right edge.
    const first = Math.max(0, Math.floor((this.scroll - this.left) / this.step));
    const last = Math.min(this.items.length, first + this.poolSize);
    for (let i = first; i < last; i++) {
      const tile = this.pool[i % this.poolSize];
      if (tile.index !== i) {
        tile.index = i;
        // Used for another title now: it's put there, not slid across the row.
        if (moving) { tile.el.style.transition = 'none'; setTimeout(() => { tile.el.style.transition = ''; }, 50); }
        tile.el.style.visibility = '';
      }
      setTransform(tile.el, 'translateX(' + (i * this.step + (i > this.index ? extra : 0)) + 'px)');
      if (this.expand) toggleClass(tile.el, 'xon', !!extra && i === this.index);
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
      setTransform(this.moreTile, 'translateX(' + (at * this.step + extra) + 'px)');
      const d = Math.abs(at - this.index);
      magnify(this.moreFx, d <= this.spread ? d : -1);
    }
    if (this.turn) this.turnCard(extra);
    setTransform(this.track, 'translateX(' + (-this.scroll) + 'px)');
    setTransform(this.ring, 'translateX(' + (x - this.scroll) + 'px)');
  }
}
