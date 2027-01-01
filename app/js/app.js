// Boot: restore the session and go straight to Home when we can; otherwise sign in.
import { openingOver } from './util/opening.js';
import { askService } from './shares.js';
import { trackSettings } from './plex/tracklangs.js';
import { cachedHomeUsers, loadHomeUsers } from './homeUsers.js';
import { WhosWatchingScreen } from './screens/whoswatching.js';
import { DEV, DEV_HOST, DEV_PLEX_URL, VERSION } from './config.js';
import * as router from './router.js';
import * as seerr from './plex/seerr.js';
import { isTizen, registerKeys } from './platform/tizen.js';
import { session, reconnect, signOut } from './session.js';
import { HomeScreen } from './screens/home.js';
import { PlayerScreen } from './screens/player.js';
import { LoginScreen } from './screens/login.js';
import { initHud } from './ui/hud.js';
import { showHomeButton } from './ui/homeButton.js';
import { log, warn } from './util/log.js';
import * as nav from './nav.js';
import * as store from './util/store.js';
import { applyTheme } from './ui/theme.js';
import { warm as warmDiscover } from './plex/discover.js';
import { readDeepLink } from './platform/preview.js';
import { applyBadgeStyle, applyTextSize, applyOwnSaver, pref, setPref } from './util/prefs.js';
import { initScreensaver, wake, showScreensaver, saverUp } from './ui/screensaver.js';
import { setQuiet } from './ui/sounds.js';
import { W, H, SCALE, applyScreenSize } from './util/screen.js';
import { themeState } from './ui/themeMusic.js';
import { shelfFor } from './util/shelves.js';
import { notifyUpdate } from './ui/update.js';
import { connectShared, anySharedOn, setSharedOn, FAKE_ID } from './plex/shared.js';

function goHome() {
  router.reset(HomeScreen());
}

function goLogin() {
  router.reset(LoginScreen({ onDone: goHome }));
}

let choosing = false; // Who's watching? is coming or up

async function verify() {
  const { token, server } = session;
  const current = () => session.token === token && session.server === server;
  // Home already painted from cache; make sure the saved connection still works.
  try {
    await server.get('/identity');
  } catch (e) {
    if (!current()) return;
    if (e.status === 401) { signOut(); goLogin(); return; }
    warn('saved server unreachable, re-resolving', e.message);
    try {
      const connected = await reconnect();
      if (connected && session.server === connected && router.top().name !== 'whos') goHome();
    } catch (err) {
      if (current() && err.status === 401) { signOut(); goLogin(); }
    }
  }
}

// The UI is laid out for a W×H screen (1920×1080, or bigger for a smaller
// interface size). Zoom it to fit the window (or the TV's 1920×1080) and
// center it. zoom (not a transform) re-renders text and images at the
// window's real resolution. The TV's screen is always 1920×1080, and its
// innerWidth can't be trusted: while the layout is wider than the viewport
// the browser shrinks the page itself and reports the wider size, which
// read here would undo the zoom (or apply it twice).
function fitWindow() {
  const root = document.documentElement;
  const vw = isTizen ? 1920 : innerWidth;
  const vh = isTizen ? 1080 : innerHeight;
  const s = Math.min(vw / W, vh / H);
  root.style.position = 'relative'; // so the margins below move #app too
  root.style.zoom = s;
  root.style.marginLeft = Math.max(0, (vw - W * s) / 2 / s) + 'px';
  root.style.marginTop = Math.max(0, (vh - H * s) / 2 / s) + 'px';
}

let pickedUser = false; // Who's watching? was shown (or skipped) this launch
let updateLooked = false; // a newer Velox looked for this launch

function start() {
  // A release build installed over a dev build must not inherit its LAN shortcut.
  if (!DEV && session.token === 'lan-dev') {
    signOut();
    store.set('hud', undefined);
  }
  if (DEV && DEV_PLEX_URL && !session.token) {
    // Dev shortcut for servers that allow unauthenticated LAN access.
    store.set('token', 'lan-dev');
    store.set('user', { title: 'LAN (dev)' });
    store.set('server', { uri: DEV_PLEX_URL, token: '', name: 'Plex (LAN dev)', id: 'lan-dev' });
    location.reload();
    return;
  }
  if (session.token && session.server) {
    // Settings → Account → Choose user at start: once per launch, before Home.
    if (pref('pickUserAtStart') && !pickedUser) {
      pickedUser = true;
      choosing = true;
      const show = users => {
        if (users.length > 1) router.reset(WhosWatchingScreen({ fresh, onDone: start }));
        else start();
      };
      const cached = cachedHomeUsers();
      const fresh = loadHomeUsers();
      if (cached.length) { show(cached); fresh.catch(() => {}); } // the screen takes the fresher list when it comes
      else {
        // Nothing saved yet: ask plex.tv, but don't hold up the start for long.
        const timeout = new Promise(resolve => setTimeout(() => resolve(null), 4000));
        Promise.race([fresh.then(() => cachedHomeUsers(), () => []), timeout]).then(users => show(users || []));
      }
      return;
    }
    pickedUser = true;
    choosing = false;
    goHome();
    verify();
    // Servers shared with you, turned on in Settings → Server: their rows join Home when reached.
    if (anySharedOn() || session.shared.length) connectShared();
    // Your Plex account's audio and subtitle language, for Velox's own subtitle and caption picks.
    trackSettings().catch(() => {});
    openDeepLink();
    if (!updateLooked) { updateLooked = true; notifyUpdate(); }
  } else {
    goLogin();
  }
}

// Opened from a tile in the TV's home bar: go to that item (or play it) over Home.
async function openDeepLink() {
  const link = readDeepLink();
  if (!link || !session.server) {
    // Settings → Home → Start on: a library over Home, so Back reaches Home.
    const start = pref('startupSection');
    if (!session.server) return;
    if (start === 'explore') nav.openExplore();
    else if (start && start.srv && start.srv !== session.server.id) return; // another server's
    else if (session.server && start && start.key) nav.openLibrary(start);
    else if (session.server && start && start.shelf) {
      // A shelf is per user: another user starts on Home.
      const sh = shelfFor(start.shelf);
      if (sh) nav.openShelf(sh);
    }
    return;
  }
  try {
    const item = await session.server.metadata(link.ratingKey);
    if (link.play) nav.playItem(item); else nav.openItem(item);
  } catch (e) {
    warn('deep link failed', link.ratingKey, e.message);
  }
}

export function boot() {
  applyScreenSize();
  applyTheme();
  applyBadgeStyle();
  applyOwnSaver();
  applyTextSize();
  warmDiscover(); // plex.tv TLS takes seconds on the TV; open it early
  // Dev builds, and a desktop browser (only ever used to develop Velox).
  if (DEV || !isTizen) window.__ss = { router, session, nav, showScreensaver, themeState, PlayerScreen, seerr, setPref, askService,
    // tools/fakeserver.py as a server shared with you ('' takes it away).
    fakeShared: uri => {
      store.set('devFakeServer', uri || undefined);
      setSharedOn(FAKE_ID, !!uri);
      return connectShared().then(list => list.map(s => s.name + ' ' + s.uri));
    },
    // tools/fakeserver.py --mine as your own server ('' goes back to the real address).
    fakeMine: uri => {
      const saved = store.get('server');
      if (!saved) return 'not signed in';
      saved.realUri = saved.realUri || saved.uri;
      saved.uri = uri || saved.realUri;
      if (!uri) delete saved.realUri;
      store.set('server', saved);
      store.set('homeCache', undefined);
      location.reload();
    } };
  // muteTimeline (no progress or watched state sent) stays set across reloads,
  // so a test can't play a few seconds unmuted before it's set again.
  if (window.__ss) Object.defineProperty(window.__ss, 'muteTimeline', {
    get: () => !!store.get('devMuteTimeline'),
    set: on => store.set('devMuteTimeline', on ? true : undefined),
  });
  log('boot', VERSION, navigator.userAgent);
  registerKeys();
  // On the TV only needed for a smaller interface size.
  if (!isTizen || SCALE !== 1) {
    fitWindow();
    if (!isTizen) window.addEventListener('resize', fitWindow);
  }
  // ▲ that a page didn't use (it's already at its top) offers the way Home
  // from any page but Home itself: not every remote has a Back key.
  router.init(document.getElementById('app'), action => {
    if (action !== 'up' || router.depth() < 2) return false;
    showHomeButton();
    return true;
  });
  router.setKeyGuard(wake);
  initScreensaver();
  // No navigation sounds for the key that wakes the screensaver, nor in the
  // player (its arrows seek) unless a menu is open over it.
  setQuiet(() => saverUp() || (router.top() && router.top().name === 'player' && !router.hasModal()));
  initHud(() => (router.top() && router.top().name) || '');
  window.addEventListener('velox:restart', start);
  // A home-bar tile chosen while the app is already running.
  window.addEventListener('appcontrol', () => {
    if (!session.token || !session.server) return;
    // "Who's watching?" first, with its PIN: start() opens the tile after it.
    if (choosing || (router.top() && router.top().name === 'whos')) return;
    goHome();
    openDeepLink();
  });
  // Dev builds only; release builds don't ship js/dev/.
  if (DEV && DEV_HOST) import('./dev/remote.js').then(m => m.startDevRemote());
  start();
  const splash = document.getElementById('splash');
  const remove = () => {
    if (splash.parentNode) splash.parentNode.removeChild(splash);
    openingOver();
    const went = window.veloxOpening && window.veloxOpening.went;
    if (window.veloxOpening && window.veloxOpening.cut) log('startup animation: cut off, it took too long (' + window.veloxOpening.cut + ')');
    if (went) log('startup animation: ' + went[1] + ' of ' + went[0] + ' frames late, the longest ' + went[2] + ' ms' + (went[3].length ? ', at ' + went[3].join(' ') : ''));
  };
  // The background now, for the next start's first moments (opening.js).
  store.set('splashBg', getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
  // Most startup animations open onto Home by themselves: once its picture is
  // coming up, or there's only the dark to see through them. Not for long
  // though (no picture, a slow server), and other screens have none to wait for.
  if (window.veloxOpening) {
    const from = performance.now();
    const look = () => {
      const waited = performance.now() - from;
      const top = router.top();
      const there = !top || top.name !== 'home' || !!top.el.querySelector('.home-art .hero-img.on');
      if (waited < 500 || (!there && waited < 2000)) { setTimeout(look, 50); return; }
      log('startup animation opens at ' + Math.round(performance.now()) + 'ms, Home ' + (there ? 'there' : 'not drawn yet'));
      // Two frames on, it's on the screen.
      requestAnimationFrame(() => requestAnimationFrame(() => window.veloxOpening.open(remove)));
    };
    look();
  }
  // Long enough for the classic one to finish (it plays while Home loads).
  else setTimeout(() => {
    splash.classList.add('gone');
    setTimeout(remove, 400);
  }, pref('startupAnimation') ? 2000 : 500);
}
