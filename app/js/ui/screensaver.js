// Screensaver: after a while with no key presses, a black screen with the Velox
// logo bouncing around like the classic DVD logo, changing colour at each
// wall. Not while a video is playing (paused is fine). Any key wakes it and is
// otherwise ignored. The logo can also be the DVD one, tinted whole like the
// original: img/saver-dvd.png.
import { h } from '../util/dom.js';
import { pref } from '../util/prefs.js';
import { W as SW, H as SH } from '../util/screen.js';
import { session } from '../session.js';
import { timeOfDay, clockMode } from '../util/format.js';
import { startPipes } from './pipes.js';
import { screensaverRunning } from './trailer.js';
import { startStarfield } from './starfield.js';
import { startMatrix } from './matrix.js';
import { startBeziers } from './beziers.js';
import { startAurora, startNebula, startPlasma, startLava, startWaves, startPool } from './scenes.js';
import { startFireflies } from './fireflies.js';
import { startBlackHole } from './blackhole.js';
import { startIce } from './ice.js';
import { startPosterWall } from './posterwall.js';
import { startPosterSpot } from './posterspot.js';
import { startPan } from './posterone.js';
import { hold, release, canHold, START_BEFORE } from './saverhold.js';

// The full-screen styles; each returns a stop function (the WebGL ones null without WebGL).
const GL_STYLES = { pipes: startPipes, starfield: startStarfield, matrix: el => startMatrix(el, pref('matrixPictures') !== 'off' ? nextBackdrop : null, pref('matrixPictures') === 'full', matrixTitle), beziers: startBeziers, scenes: startScenes };

// Ambient scenes: the one chosen in Settings, or with Random a different one
// each time, changing every few minutes while the screensaver stays up.
const SCENES = { aurora: startAurora, nebula: startNebula, plasma: startPlasma, fireflies: startFireflies, lava: startLava, waves: startWaves, pool: startPool, blackhole: startBlackHole, ice: el => startIce(el) };
const SCENE_MS = 5 * 60000;
const SCENE_FADE = 1200; // ms to black, and back (app.css .saver-fade)
let lastScene = '';

function startScenes(container) {
  const fixed = SCENES[pref('screensaverScene')];
  const pick = () => {
    const names = Object.keys(SCENES).filter(n => n !== lastScene);
    lastScene = names[Math.floor(Math.random() * names.length)];
    return SCENES[lastScene];
  };
  // Black over the scene: the next one is made behind it (its shaders hold the
  // TV up a moment), so a change never cuts or flashes.
  const black = h('div', 'saver-fade', container);
  let step = 0;
  const show = () => { step = setTimeout(() => black.classList.add('off'), 150); }; // its first frames drawn
  let stopScene = (fixed || pick())(container);
  if (!stopScene) { container.removeChild(black); return null; }
  show();
  // Fireflies go round their places the same way.
  const stays = fixed && !(fixed === startFireflies && pref('flyPlace') === 'random');
  const timer = stays ? 0 : setInterval(() => {
    black.classList.remove('off');
    step = setTimeout(() => {
      stopScene();
      stopScene = (fixed || pick())(container) || (() => {});
      show();
    }, SCENE_FADE + 100);
  }, SCENE_MS);
  return () => { clearInterval(timer); clearTimeout(step); stopScene(); container.removeChild(black); };
}

const SIZES = { logo: [460, 213], dvd: [440, 194] }; // on screen; the Velox masks are 561×260, the DVD one 685×302
let W = 460;
let H = 213;
let kind = '';
let dvd = null;
const SPEED = 150; // px per second, each axis
const COLOURS = ['#FFF7E6', '#4FC3F7', '#81C784', '#E57373', '#BA68C8', '#FF8A65', '#4DB6AC'];

let el = null;
let moverX = null;  // slides left/right
let moverY = null;  // inside it, slides up/down
let logo = null;
let keyframes = null;
let letters = null;
let logo_ = null;     // the Velox logo (wordmark + mark)
let ignoreKeysUntil = 0; // a preview ignores the key press that started it
let lastActivity = Date.now();
let running = false;
let colour = 0;
let stopPipes = null;

function build() {
  el = h('div', 'saver hidden', document.body);
  moverX = h('div', 'saver-x', el);
  moverY = h('div', 'saver-y', moverX);
  logo = h('div', 'saver-logo', moverY);
  // Each leg of either slide ends at a wall: change colour.
  moverX.addEventListener('animationiteration', bounce);
  moverY.addEventListener('animationiteration', bounce);
  keyframes = h('style', '', document.head);
  logo_ = h('div', 'saver-velox', logo);
  letters = h('div', 'saver-letters', logo_);
  h('div', 'saver-chevron', logo_);
  dvd = h('div', 'saver-dvd', logo);
}

function setKind(k) {
  kind = k === 'dvd' ? 'dvd' : 'logo';
  [W, H] = SIZES[kind];
  if (kind === 'dvd' && !dvd.firstChild) h('div', 'saver-dvd-img', dvd);
  logo.style.width = W + 'px';
  logo.style.height = H + 'px';
  logo_.style.display = kind === 'logo' ? '' : 'none';
  dvd.style.display = kind === 'dvd' ? '' : 'none';
}

function bounce() {
  let c = Math.floor(Math.random() * (COLOURS.length - 1));
  if (c >= colour) c++; // never the same colour twice
  colour = c;
  if (kind === 'dvd') dvd.firstChild.style.backgroundColor = COLOURS[colour];
  else letters.style.backgroundColor = COLOURS[colour];
}

// The bounce is two CSS animations, left/right and up/down, each running
// back and forth forever. The GPU runs them off the main thread, so the
// movement stays smooth whatever the app is doing. A random negative delay
// starts each at a random point and direction.
function startBounce() {
  const dw = SW - W, dh = SH - H;
  keyframes.textContent =
    '@keyframes saver-x { from { transform: translateX(0); } to { transform: translateX(' + dw + 'px); } }' +
    '@keyframes saver-y { from { transform: translateY(0); } to { transform: translateY(' + dh + 'px); } }';
  const tx = dw / SPEED, ty = dh / SPEED;
  moverX.style.animation = 'saver-x ' + tx + 's linear ' + (-Math.random() * tx * 2) + 's infinite alternate';
  moverY.style.animation = 'saver-y ' + ty + 's linear ' + (-Math.random() * ty * 2) + 's infinite alternate';
}

function stopBounce() {
  if (moverX) { moverX.style.animation = 'none'; moverY.style.animation = 'none'; }
}

function start() {
  if (!el) build();
  running = true;
  screensaverRunning(true);
  hold();
  if (pref('screensaverLogo') === 'backdrops') { startBackdrops(); return; }
  if (pref('screensaverLogo') === 'posters') { startPosters(); return; }
  if (pref('screensaverLogo') === 'wall') { startWall(); return; }
  if (pref('screensaverLogo') === 'spot') { startSpot(); return; }
  const glStyle = GL_STYLES[pref('screensaverLogo')];
  if (glStyle) {
    moverX.style.display = 'none';
    el.classList.remove('hidden');
    stopPipes = glStyle(el);
    if (stopPipes) return;
    moverX.style.display = ''; // no WebGL: fall back to the bouncing logo
  }
  moverX.style.display = '';
  setKind(pref('screensaverLogo'));
  bounce();
  el.classList.remove('hidden');
  startBounce();
}

function stop() {
  running = false;
  release(); // before a trailer wants the decoder
  screensaverRunning(false);
  el.classList.add('hidden');
  stopBounce();
  stopBackdrops();
  stopPosters();
  stopWall();
  stopSpot();
  clearMatrixTitle();
  if (stopPipes) { stopPipes(); stopPipes = null; }
}

// --- Backdrops: the library's artwork as a slow slideshow, with the title
// and the time. Each picture drifts (Ken Burns) and cross-fades to the next.

const SLIDE_MS = 12000;
let bd = null;
let slides = [];      // the titles with a backdrop
let titles = [];      // every title loaded (Posters uses those with a poster)
let slidesFrom = ''; // whose they are: the server and the profile (whereFrom())

// Each profile gets its own server token, so Plex lists only the libraries
// that profile can see (and a kid's rating limits apply): what's loaded for
// one profile is never shown to the next.
function whereFrom() {
  return session.server ? session.server.id + '|' + ((session.user && session.user.uuid) || '') : '';
}
let slideIndex = 0;
let slideTimer = 0;

function buildBackdrops() {
  bd = h('div', 'saver-bd', el);
  bd.layers = [h('img', 'saver-bd-img', bd), h('img', 'saver-bd-img', bd)];
  bd.layers.forEach(i => { i.alt = ''; });
  bd.front = 0;
  const cap = h('div', 'saver-bd-cap', bd);
  bd.titleEl = h('div', 'saver-bd-title', cap);
  bd.sub = h('div', 'saver-bd-sub', cap);
  bd.clock = h('div', 'saver-bd-clock', bd);
}

async function loadSlides() {
  const server = session.server;
  const from = whereFrom(); // before the wait: a profile switch meanwhile loads again
  const sections = (await server.sections()).filter(s => s.type === 'movie' || s.type === 'show');
  const lists = await Promise.all(sections.map(s => server.get('/library/sections/' + s.key + '/all', {
    type: s.type === 'movie' ? 1 : 2, sort: 'random', 'X-Plex-Container-Size': 30, excludeFields: 'summary',
  }).then(mc => mc.Metadata || []).catch(() => [])));
  const list = [].concat.apply([], lists);
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
  titles = list;
  slides = list.filter(m => m.art);
  slidesFrom = from;
}

// Matrix rain's next backdrop to uncover: its address, or null when there's none.
async function nextBackdrop() {
  const server = session.server;
  if (!server) return null;
  if (!slides.length || slidesFrom !== whereFrom()) await loadSlides();
  if (!slides.length || slidesFrom !== whereFrom()) return null;
  uncovered = slides[slideIndex++ % slides.length];
  return server.image(uncovered.art, 1920, 1080);
}

// Its title and year, while the full picture stands: up once it's whole (after
// ms), and gone before the new code, falling from the top, gets down to it.
let uncovered = null, mx = null, mxTimers = [];
function matrixTitle(after, stands) {
  if (!running || !uncovered || !pref('screensaverText')) return;
  if (!mx) {
    mx = h('div', 'saver-mx', el);
    const cap = h('div', 'saver-bd-cap', mx);
    mx.titleEl = h('div', 'saver-bd-title', cap);
    mx.sub = h('div', 'saver-bd-sub', cap);
  }
  const it = uncovered;
  clearMatrixTitle();
  mxTimers = [
    setTimeout(() => { mx.titleEl.textContent = it.title; mx.sub.textContent = aboutSlide(it); mx.classList.add('on'); }, after + 300),
    setTimeout(() => mx.classList.remove('on'), after + stands + 1500),
  ];
}
function clearMatrixTitle() {
  mxTimers.forEach(clearTimeout);
  if (mx) mx.classList.remove('on');
}

// "2019", or "2019 · 3 seasons".
function aboutSlide(it) {
  return [it.year, it.type === 'show' && it.childCount ? it.childCount + (it.childCount === 1 ? ' season' : ' seasons') : ''].filter(Boolean).join('  ·  ');
}

function showSlide() {
  if (!running || !slides.length || !session.server || whereFrom() !== slidesFrom) return;
  const it = slides[slideIndex++ % slides.length];
  const back = bd.layers[1 - bd.front];
  back.onload = () => {
    if (!running) return;
    back.classList.remove('kb');
    void back.offsetWidth; // restart the drift
    back.classList.add('kb', 'on');
    bd.layers[bd.front].classList.remove('on');
    bd.front = 1 - bd.front;
    bd.titleEl.textContent = it.title;
    bd.sub.textContent = aboutSlide(it);
  };
  back.src = session.server.image(it.art, 1920, 1080);
}

function tickClock() {
  bd.clock.textContent = clockMode() === 'off' ? '' : timeOfDay(new Date());
}

async function startBackdrops() {
  if (!bd) buildBackdrops();
  moverX.style.display = 'none';
  bd.style.display = '';
  bd.classList.toggle('bare', !pref('screensaverText'));
  el.classList.remove('hidden');
  tickClock();
  const server = session.server;
  if (server && (!slides.length || slidesFrom !== whereFrom())) { try { await loadSlides(); } catch (e) { /* stays black */ } }
  if (!running) return;
  showSlide();
  clearInterval(slideTimer);
  slideTimer = setInterval(() => { showSlide(); tickClock(); }, SLIDE_MS);
}

function stopBackdrops() {
  clearInterval(slideTimer);
  if (bd) { bd.style.display = 'none'; bd.layers.forEach(i => i.classList.remove('on', 'kb')); }
}

// --- Posters: a wall of the library's posters in three rows, each drifting
// sideways (the middle one the other way), with the time. A row is its
// posters twice over, slid one set's width and round again, so it never
// ends; one CSS animation a row, run by the GPU.

const POSTER_W = 214;
const POSTER_H = 320;
const POSTER_GAP = 28;
const PER_ROW = 12;
const ROW_SPEEDS = [34, 26, 38]; // px per second
let pw = null;

function buildPosters() {
  pw = h('div', 'saver-pw', el);
  pw.rows = h('div', 'saver-pw-rows', pw);
  pw.clock = h('div', 'saver-bd-clock', pw);
}

function fillPosters() {
  const server = session.server;
  const list = titles.filter(m => m.thumb);
  pw.rows.textContent = '';
  if (!list.length) return;
  const span = PER_ROW * (POSTER_W + POSTER_GAP);
  for (let r = 0; r < 3; r++) {
    const row = h('div', 'saver-pw-row', pw.rows);
    const strip = h('div', 'saver-pw-strip', row);
    // Different titles in each row while there are enough of them.
    const own = [];
    for (let i = 0; i < PER_ROW; i++) own.push(list[(r * PER_ROW + i) % list.length]);
    own.concat(own).forEach(m => {
      const img = h('img', 'saver-pw-img', strip);
      img.alt = '';
      img.onload = () => img.classList.add('on');
      img.src = server.image(m.thumb, POSTER_W, POSTER_H);
    });
    const secs = span / ROW_SPEEDS[r];
    strip.style.animation = 'saver-pw ' + secs + 's linear ' + (-Math.random() * secs) + 's infinite' + (r === 1 ? ' reverse' : '');
  }
}

let posterTimer = 0;

async function startPosters() {
  if (!pw) buildPosters();
  moverX.style.display = 'none';
  pw.style.display = '';
  pw.classList.toggle('bare', !pref('screensaverText'));
  el.classList.remove('hidden');
  const tick = () => setClock(pw.clock);
  tick();
  const server = session.server;
  if (server && (!titles.length || slidesFrom !== whereFrom())) { try { await loadSlides(); } catch (e) { /* stays black */ } }
  if (!running || pref('screensaverLogo') !== 'posters') return;
  if (!pw.rows.firstChild || pw.from !== slidesFrom) { fillPosters(); pw.from = slidesFrom; }
  clearInterval(posterTimer);
  posterTimer = setInterval(tick, 10000);
}

function stopPosters() {
  clearInterval(posterTimer);
  if (pw) pw.style.display = 'none';
}

// The time, a few pixels off each time it changes (once a minute), so its
// strokes don't sit on the same pixels for hours (OLED).
function setClock(clock) {
  const t = clockMode() === 'off' ? '' : timeOfDay(new Date());
  if (t === clock.textContent) return;
  clock.textContent = t;
  clock.style.transform = 'translate(' + Math.round(Math.random() * 8 - 4) + 'px, ' + Math.round(Math.random() * 6 - 3) + 'px)';
}

// --- Poster wall (ui/posterwall.js), with the time.

let wall = null;
let stopPosterWall = null;
let wallClock = 0;

async function startWall() {
  if (!wall) {
    wall = h('div', 'saver-wall', el);
    wall.clock = h('div', 'saver-bd-clock', wall);
  }
  moverX.style.display = 'none';
  wall.style.display = '';
  wall.classList.toggle('bare', !pref('screensaverText'));
  el.classList.remove('hidden');
  setClock(wall.clock);
  const server = session.server;
  if (server && (!titles.length || slidesFrom !== whereFrom())) { try { await loadSlides(); } catch (e) { /* a bare wall */ } }
  if (!running || pref('screensaverLogo') !== 'wall' || stopPosterWall) return;
  const list = titles.filter(m => m.thumb);
  if (list.length) {
    stopPosterWall = startPosterWall(wall, list, (thumb, w, ht) => server.image(thumb, w, ht), pref('wallLook'));
    wall.appendChild(wall.clock); // over the posters
  }
  clearInterval(wallClock);
  wallClock = setInterval(() => setClock(wall.clock), 10000);
}

function stopWall() {
  clearInterval(wallClock);
  if (stopPosterWall) { stopPosterWall(); stopPosterWall = null; }
  if (wall) wall.style.display = 'none';
}

// --- Poster spotlight (ui/posterspot.js), with the time.

let spot = null;
let stopPosterSpot = null;
let spotClock = 0;

async function startSpot() {
  if (!spot) {
    spot = h('div', 'saver-spot', el);
    spot.clock = h('div', 'saver-bd-clock', spot);
  }
  moverX.style.display = 'none';
  spot.style.display = '';
  spot.classList.toggle('bare', !pref('screensaverText'));
  el.classList.remove('hidden');
  setClock(spot.clock);
  const server = session.server;
  if (server && (!titles.length || slidesFrom !== whereFrom())) { try { await loadSlides(); } catch (e) { /* stays dark */ } }
  if (!running || pref('screensaverLogo') !== 'spot' || stopPosterSpot) return;
  const list = titles.filter(m => m.thumb && m.art);
  if (list.length) {
    const look = pref('spotLook') === 'pan' ? startPan : startPosterSpot;
    stopPosterSpot = look(spot, list, server);
    spot.appendChild(spot.clock); // over it
  }
  clearInterval(spotClock);
  spotClock = setInterval(() => setClock(spot.clock), 10000);
}

function stopSpot() {
  clearInterval(spotClock);
  if (stopPosterSpot) { stopPosterSpot(); stopPosterSpot = null; }
  if (spot) spot.style.display = 'none';
}

let lastKey = Date.now(); // the remote's own: a playing video doesn't move it

function idle() {
  lastActivity = lastKey = Date.now();
  if (running) stop();
}

// Playing video keeps the screen awake: not a paused one, nor the player with
// nothing playing in it (.resting: a card or a message left up).
function watching() {
  return document.documentElement.classList.contains('playing') && !document.querySelector('.screen.player.paused, .screen.player.resting');
}

export function initScreensaver() {
  // The TV switching away (Power, Home, Art Mode): stop at once. A running
  // animation kept the TV from finishing the switch to standby.
  // Coming back counts as a key press: the time away isn't time idle, or it
  // would start seconds after Velox shows again.
  document.addEventListener('visibilitychange', idle);
  window.addEventListener('blur', idle);
  window.addEventListener('focus', idle);

  setInterval(() => {
    const minutes = pref('screensaver');
    if (running || !minutes || document.hidden) return;
    if (watching()) { lastActivity = Date.now(); return; }
    const wait = canHold() ? Math.min(minutes, START_BEFORE) : minutes;
    if (Date.now() - lastActivity >= wait * 60000) start();
  }, 5000);
}

// Showing now (a key press only wakes it).
export function saverUp() {
  return running;
}

// When the remote was last used (the player's "Still watching?" check).
export function lastKeyAt() {
  return lastKey;
}

// Called for every key: true when it only woke the screensaver.
export function wake() {
  lastActivity = lastKey = Date.now();
  if (!running) return false;
  if (Date.now() < ignoreKeysUntil) return true;
  stop();
  return true;
}

// For testing: show it now.
export function showScreensaver() {
  if (running) return;
  ignoreKeysUntil = Date.now() + 700; // OK may auto-repeat
  start();
}
