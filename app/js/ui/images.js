// Image loading tuned for a slow TV CPU:
//  - a few downloads at a time, newest request first (what's on screen now
//    matters more than what scrolled past),
//  - requests for nodes that were recycled before loading are dropped,
//  - one that fails is tried twice more,
//  - decode() runs off the main thread before the image is attached, so
//    attaching never stalls a frame.
import { openingUp, afterOpening } from '../util/opening.js';

const MAX_ACTIVE = 6;
const LOADED_MAX = 800;
const RETRIES = 2;     // a failed image is tried this many more times
const RETRY_MS = 1500; // ...after this long (twice as long the second time)

const queue = [];
let active = 0;
const loaded = new Map(); // url -> true, in insertion order for LRU trimming

function remember(url) {
  loaded.delete(url);
  loaded.set(url, true);
  if (loaded.size > LOADED_MAX) loaded.delete(loaded.keys().next().value);
}

// The picture's frame gets .pic-in once it's fully in (after its fade): the
// focused tile's frame is filled in the focus colour (app.css, Pop), which
// would flash through a picture still loading or fading in.
function picIn(img, on) {
  const frame = img.parentNode;
  if (frame && frame.classList) frame.classList.toggle('pic-in', on);
}

// The same title's picture at a new address (keep): the new one fades in on
// top while the old stays solid under it, then takes its place. The same
// picture at a new address (Plex changes both a title's addresses when
// either changes) so shows nothing; a new poster fades over the old.
const CROSS_MS = 600;
function crossfade(img, url) {
  const parent = img.parentNode;
  if (!parent) { attach(img, url, true); return; }
  dropCross(img);
  const ov = document.createElement('img');
  ov.alt = '';
  ov.className = img.className.replace(/\b(in|now)\b/g, ' ').trim();
  ov.src = url;
  ov.style.transition = 'opacity ' + CROSS_MS + 'ms ease'; // as Home's background (app.css .hero-img)
  // Over the picture and its placeholder (.tile-img.in + .tile-ph), under badges.
  const ph = img.nextSibling && img.nextSibling.classList && img.nextSibling.classList.contains('tile-ph') ? img.nextSibling : img;
  parent.insertBefore(ov, ph.nextSibling);
  img._cross = ov;
  requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('in'))); // from opacity 0
  setTimeout(() => {
    if (img._cross !== ov) return;
    img.src = url;
    img.classList.add('in', 'now');
    setTimeout(() => { if (img._cross === ov) dropCross(img); }, 100);
  }, CROSS_MS + 40);
}

function dropCross(img) {
  if (img._cross) {
    if (img._cross.parentNode) img._cross.parentNode.removeChild(img._cross);
    img._cross = null;
  }
}

function attach(img, url, instant) {
  if (instant === 'cross') { crossfade(img, url); return; }
  img.src = url;
  if (instant) {
    img.classList.add('in', 'now');
    picIn(img, true);
  } else {
    img.classList.remove('now');
    img.classList.add('in');
    picIn(img, false);
    setTimeout(() => { if (img._want === url) picIn(img, true); }, 240); // app.css .tile-img: 220 ms
  }
}

// While the startup animation is up, only the pictures on the screen are
// fetched: the rest (rows further down, tiles past the edge) come after it.
const held = [];
let looking = false;
function onScreen(img) {
  if (!img.getBoundingClientRect) return false;
  const r = img.getBoundingClientRect();
  return r.width > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
}
function sortOut() {
  looking = false;
  if (openingUp()) queue.splice(0).forEach(job => (onScreen(job.img) ? queue : held).push(job));
  pump(true);
}
afterOpening().then(() => { queue.unshift(...held.splice(0)); pump(); });

function pump(sorted) {
  // A frame on, when the rows just built are in the page.
  if (openingUp() && sorted !== true) {
    if (!looking && queue.length) { looking = true; requestAnimationFrame(sortOut); }
    return;
  }
  while (active < MAX_ACTIVE && queue.length) {
    const job = queue.pop();
    if (job.img._want !== job.url) continue;
    active++;
    const loader = new Image();
    loader.src = job.url;
    const done = ok => {
      active--;
      if (ok) {
        remember(job.url);
        if (job.img._want === job.url) attach(job.img, job.url, job.keep ? 'cross' : false);
      } else if ((job.tries || 0) < RETRIES) {
        // A poster that failed (the server busy making it) is tried again
        // rather than staying blank, as long as it's still wanted.
        setTimeout(() => {
          if (job.img._want !== job.url) return;
          queue.push({ img: job.img, url: job.url, tries: (job.tries || 0) + 1, keep: job.keep });
          pump();
        }, RETRY_MS * ((job.tries || 0) + 1));
      }
      pump();
    };
    if (loader.decode) loader.decode().then(() => done(true), () => done(false));
    else { loader.onload = () => done(true); loader.onerror = () => done(false); }
  }
}

// Point an <img> at a URL. Empty url clears it. keep: the same title's
// picture at a new address: the old one stays up until the new one is
// ready, which then fades in over it (crossfade).
export function load(img, url, keep) {
  if (img._want === url) return;
  img._want = url;
  if (img._cross) dropCross(img);
  keep = !!keep && !!url && img.classList.contains('in');
  if (!keep) picIn(img, false);
  if (!url) {
    img.classList.remove('in');
    img.removeAttribute('src');
    return;
  }
  if (loaded.has(url)) {
    attach(img, url, keep ? 'cross' : true);
    return;
  }
  if (!keep) img.classList.remove('in');
  queue.push({ img, url, keep });
  if (queue.length > 200) queue.splice(0, queue.length - 200);
  pump();
}

// Warm the cache without a target element (e.g. the next page of a grid).
export function prefetch(url) {
  if (!url || loaded.has(url)) return;
  const sink = { _want: url, classList: { add() {}, remove() {} } };
  queue.unshift({ img: sink, url });
  pump();
}
