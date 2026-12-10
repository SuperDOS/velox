// Image loading tuned for a slow TV CPU:
//  - a few downloads at a time, newest request first (what's on screen now
//    matters more than what scrolled past),
//  - requests for nodes that were recycled before loading are dropped,
//  - one that fails is tried twice more,
//  - decode() runs off the main thread before the image is attached, so
//    attaching never stalls a frame.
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

function attach(img, url, instant) {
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

function pump() {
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
        if (job.img._want === job.url) attach(job.img, job.url, !!job.keep);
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
// picture at a new address (Plex changes a title's poster and background
// addresses together when either changes): the old one stays up until the
// new one is ready, then it swaps in without a fade.
export function load(img, url, keep) {
  if (img._want === url) return;
  img._want = url;
  keep = !!keep && !!url && img.classList.contains('in');
  if (!keep) picIn(img, false);
  if (!url) {
    img.classList.remove('in');
    img.removeAttribute('src');
    return;
  }
  if (loaded.has(url)) {
    attach(img, url, true);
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
