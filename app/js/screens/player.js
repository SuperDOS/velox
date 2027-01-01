// Playback. Direct play whenever the TV can decode the file (hardware, zero
// server load); otherwise ask Plex for HLS with the video passed through and
// only the audio/container converted. Seeking previews locally and only
// commits once the user stops pressing, because AVPlay seeks are slow.
import * as events from '../events.js';
import * as trakt from '../trakt.js';
import { DEV } from '../config.js';
import { h, setText, setTransform, toggleClass, fitText } from '../util/dom.js';
import { createPlayer } from '../platform/player.js';
import { oldPlayer } from '../platform/oldplayer.js';
import { roundStep } from '../input.js';
import { setScreenSaver, supports4K } from '../platform/tizen.js';
import { session, serverOf } from '../session.js';
import { copiesOf } from '../plex/shared.js';
import { clock, episodeLabel, timeOfDay, uuid } from '../util/format.js';
import { CONVERT, streamLimit, connectionKind, rungsFor, originalLabel, convertCap } from '../util/quality.js';
import * as icons from '../ui/icons.js';
import { showLogo } from '../ui/logo.js';
import { clearLogo } from './home.js';
import * as router from '../router.js';
import { log, warn, error } from '../util/log.js';
import { parseSubtitles, decodeText, AssReader, assTags, CueTrack, cleanSubtitle } from '../player/subtitles.js';
import { loadLook, applyLook, inkOf, secondInk, lookSummary, fitted, SECOND_COLOURS, SECOND_SIZES } from '../player/substyle.js';
import { SubEditorPanel } from './subeditor.js';
import * as store from '../util/store.js';
import { pref, setPref, overChannelLimit, AUDIO_CHANNELS } from '../util/prefs.js';
import { showFileInfo } from '../ui/fileinfo.js';
import { spoiler, spoilerPicture, spoilerBlur, episodeTitle } from '../ui/tile.js';
import { W } from '../util/screen.js';
import { stopTheme } from '../ui/themeMusic.js';
import { lastKeyAt } from '../ui/screensaver.js';
import { PersonScreen } from './person.js';
import { showMenu } from '../ui/menu.js';
import { introDbMarkers } from '../plex/introdb.js';
import { useKnownStills, lookForStills } from '../plex/stills.js';
import { applyTrackChoice, recordChoice, sameLang, isForced, isSDH, who } from '../player/tracks.js';
import { openLines } from '../player/filelines.js';
import { videoKind } from '../player/videokind.js';
import { besideStreams, mkvStreams, tvStreams, firstSubtitle, codecName, soundStreams, dvdStreams } from '../player/linktracks.js';
import { fileChapters } from '../player/filechapters.js';
import { PictureSubs, embeddedSource, sidecarSource, dvdSource } from '../player/picturesubs.js';
import { canConvert, dtsOnTv } from '../plexsound.js';
import { skipMode } from '../player/showskip.js';

// What Samsung TVs (Tizen 6.0+) decode natively. No DTS on 2018+ models.
const DIRECT = {
  container: { mp4: 1, m4v: 1, mov: 1, mkv: 1, webm: 1, ts: 1, mpegts: 1, avi: 1 },
  video: { h264: 1, hevc: 1, vp9: 1, av1: 1, mpeg4: 1, mpeg2video: 1, vc1: 1 },
  audio: { aac: 1, ac3: 1, eac3: 1, mp3: 1, mp2: 1, flac: 1, opus: 1, vorbis: 1, pcm: 1 },
};
// The cap for burning subtitles into 4K (see openStream).
const BURN_4K = { kbps: 20000, resolution: '1920x1080' };

// What Plex's transcode decision does with the video: 'copy' or 'transcode'.
function videoDecision(decision) {
  const md = ((decision.MediaContainer || {}).Metadata || [])[0];
  const p = md && md.Media && md.Media[0] && md.Media[0].Part && md.Media[0].Part[0];
  const v = p && (p.Stream || []).find(s => s.streamType === 1);
  return v ? v.decision : '';
}

const TEXT_SUBS = { srt: 1, subrip: 1, ass: 1, ssa: 1, mov_text: 1, vtt: 1, webvtt: 1, smi: 1 };

// Names for subtitle search languages that may not appear among the file's own streams.
const LANGUAGES = {
  en: 'English', sv: 'Swedish', no: 'Norwegian', nb: 'Norwegian', da: 'Danish', fi: 'Finnish',
  de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', pt: 'Portuguese', pl: 'Polish',
};
const PANEL_ROWS = 11;

const SYNC_STEP = 250;

const OSD_HIDE_MS = 4000;
const SEEK_COMMIT_MS = 900;
const TIMELINE_MS = 10000;

// Sleep timer (Options): minutes, or 'end' for the end of this video. It
// outlives one player screen (autoplay replaces the screen each episode),
// so it lives here. Counts while playing; then a 30 s card, then stop.
const SLEEP_STEPS = [0, 15, 30, 45, 60, 90, 'end'];
const SLEEP_WARN_S = 30;
let sleep = { step: 0, at: 0 };
const sleepEnd = () => SLEEP_STEPS[sleep.step] === 'end';
// Passout protection by episodes: how many autoplayed in a row since the
// last key press. Lives here because autoplay replaces the player screen.
let autoRun = { count: 0, keyAt: -1 };

// Marker types the player offers to skip, with the setting for each.
// The file's gone from the server though Plex still lists it.
const MISSING_FILE = 'The file is missing on the server. Plex still lists it, but it may have been replaced or deleted; a library scan or emptying the trash will tidy it up.';
const MARKER_PREFS = { intro: 'introSkip', credits: 'credits', recap: 'recapSkip', commercial: 'adSkip' };
// No credits mark: the up-next card this long before the end.
const UPNEXT_LEAD = 30000;
const END_LATE_S = 5; // how long after its stated length a video may still go on
const SKIP_LABELS = { intro: 'Skip Intro', credits: 'Skip Credits', recap: 'Skip Recap', commercial: 'Skip Ad' };

function setSleep(step) {
  const v = SLEEP_STEPS[step];
  sleep = { step, at: typeof v === 'number' && v ? Date.now() + v * 60000 : 0 };
}
function sleepLabel() {
  if (sleepEnd()) return 'At the end of this video';
  if (!sleep.at) return 'Off';
  return Math.max(1, Math.ceil((sleep.at - Date.now()) / 60000)) + ' min left';
}

function streamsOf(part, type) {
  return (part && part.Stream || []).filter(s => s.streamType === type);
}

function isEmbeddedText(sub) {
  return !!sub && sub.index != null && !sub.key && !!TEXT_SUBS[sub.codec];
}

// External .srt/.ass/.vtt files: we fetch and draw these ourselves.
function isSidecarText(sub) {
  return !!sub && !!sub.key && !!TEXT_SUBS[sub.codec];
}

// Picture subtitles: PGS or VobSub inside an MKV, or a DVD's .idx/.sub pair
// beside the video. Velox reads them from the files and draws them itself
// (player/picturesubs.js), so Plex never re-encodes the picture for them.
// Ones that turn out unreadable (an MKV track not in the file's index) are
// burned in by Plex as before; `unreadable` remembers them for this session.
const unreadable = new Set();
// DTS tracks the TV couldn't convert itself (plexsound.js): Plex does, for this session.
const NOT_LISTED = 'the TV doesn\'t list the subtitle';
const notOnTv = new Set();
function isPicture(sub, media) {
  if (!sub || !media || unreadable.has(sub.id)) return false;
  if (sub.key) return sub.codec === 'idx';
  if (sub.dvd) return true;
  return (sub.codec === 'pgs' || sub.codec === 'vobsub') && media.container === 'mkv';
}

// A file share's files come with their whole address.
const fileUrl = (server, key, params) => (/^https?:/.test(key) ? key : server.url(key, params));
// A text subtitle's file, as text.
const readText = (server, s) => fetch(fileUrl(server, s.key, { encoding: 'utf-8' })).then(r => {
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return /^https?:/.test(s.key) ? r.arrayBuffer().then(b => decodeText(new Uint8Array(b), s.languageTag)) : r.text();
});

// Byte ranges of a file on the server (for picture subtitles). Refuses a
// whole-file answer rather than downloading a film.
function rangeReader(server, key) {
  const url = fileUrl(server, key);
  return async (start, end) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const res = await fetch(url, { headers: { Range: 'bytes=' + start + '-' + (end - 1) }, signal: ctrl ? ctrl.signal : undefined });
    if (res.status !== 206) {
      if (ctrl) ctrl.abort();
      throw new Error('range request answered ' + res.status);
    }
    return new Uint8Array(await res.arrayBuffer());
  };
}

// A whole file fetched once, readable as ranges while it arrives: for a DVD
// .sub, as Plex's answers to range requests there carry two Content-Length
// headers, which the TV's browser refuses. Too big a file fails instead.
const SUB_FILE_MAX = 64 * 1024 * 1024;
function wholeFileReader(server, key) {
  let data = null;
  let have = 0;
  let done = false;
  let failure = null;
  let waiting = [];
  const settle = () => {
    waiting = waiting.filter(w => {
      if (failure) { w.reject(failure); return false; }
      if (data && (have >= w.end || done)) { w.resolve(data.slice(w.start, Math.min(w.end, have))); return false; }
      return true;
    });
  };
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  fetch(server.url(key), { signal: ctrl ? ctrl.signal : undefined }).then(async res => {
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
    // Plex gzips these for a browser, so Content-Length is the packed size: grow as it comes.
    data = new Uint8Array(Math.max(1 << 20, Number(res.headers.get('Content-Length')) || 0));
    const reader = res.body.getReader();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (have + chunk.value.length > data.length) {
        if (have + chunk.value.length > SUB_FILE_MAX) throw new Error('file too big');
        const bigger = new Uint8Array(Math.min(SUB_FILE_MAX, Math.max(data.length * 2, have + chunk.value.length)));
        bigger.set(data.subarray(0, have));
        data = bigger;
      }
      data.set(chunk.value, have);
      have += chunk.value.length;
      settle();
    }
    data = data.subarray(0, have);
    done = true;
    settle();
  }).catch(e => { failure = e; settle(); });
  const read = (start, end) => new Promise((resolve, reject) => { waiting.push({ start, end, resolve, reject }); settle(); });
  read.abort = () => { if (ctrl) ctrl.abort(); };
  return read;
}

function subtitleLabel(s) {
  const title = s.displayTitle && s.displayTitle !== 'Unknown' ? s.displayTitle : (s.language || '');
  const kind = (s.codec || '').toUpperCase() + (s.key ? ' · external' : '');
  return title ? title + (s.key ? ' · external' : '') : kind || 'Subtitle';
}

// queue: what plays after this (shuffle), instead of the next episode.
// mediaIndex: which version of the first item to play (Play version…).
// preroll: { list, index, feature, mediaIndex }: a trailer (or the server's
// pre-roll video) before the movie (Settings → Playback → Cinema trailers).
// afterTrailers: the movie after its trailers (they're not fetched again).
// repeat: the Repeat button, handed from one video to the next: { mode: 'off',
// 'all' (over and over: this video, or the whole list it was started with) or
// 'once' (this video one more time, then off); listed: started with a queue;
// played: what has played of it; wrapped: the queue is already the next round }.
export function PlayerScreen(initial, { offset = null, queue = [], mediaIndex = 0, preroll = null, afterTrailers = false, repeat = null } = {}) {
  const rep = repeat || { mode: 'off', listed: queue.length > 0, played: [], wrapped: false };
  // Dev builds: tests set the sleep timer as the options panel does (a step of SLEEP_STEPS).
  if (DEV && window.__ss) window.__ss.setSleep = setSleep;
  const el = h('div', 'screen player');
  const stage = h('div', 'player-stage', el);
  const subs = h('div', 'subs', el);
  const subsText = h('span', 'subs-text', subs);
  const secondText = h('span', 'subs-text', h('div', 'subs-second', subs)); // the second subtitle: under the first,
  const apart = h('div', 'subs', el);                                       // or across the picture from it
  const apartText = h('span', 'subs-text', apart);
  // Lines the file places itself (ASS \an / \pos, an SRT {\an8}, WebVTT line/position).
  const subsPlaced = h('div', 'subs-placed', el);
  const pictureSubs = PictureSubs(el, reason => pictureFailed(reason));
  let pictureTimer = 0;
  const spinner = h('div', 'spinner', el);
  if (preroll) {
    const n = preroll.list.length > 1 ? ' ' + (preroll.index + 1) + ' of ' + preroll.list.length : '';
    h('div', 'preroll-badge', el).textContent = (initial.subtype === 'trailer' || initial.extraType === 1 ? 'Trailer' : 'Before the movie') + n + '   ·   Back skips to the movie';
  }
  const pauseBig = h('div', 'pause-big', el);
  pauseBig.innerHTML = icons.pause;

  const osd = h('div', 'osd', el);
  const osdTop = h('div', 'osd-top', osd);
  // Settings → Playback → When paused: the poster next to the title, or the
  // title's logo in its place, and the summary under it.
  const osdPoster = h('img', 'osd-poster', osdTop);
  osdPoster.alt = '';
  const osdText = h('div', 'osd-text', osdTop);
  const osdLogo = h('img', 'osd-logo', osdText);
  osdLogo.alt = '';
  osdLogo.style.display = 'none';
  const osdTitle = h('div', 'osd-title', osdText);
  const osdSub = h('div', 'osd-sub', osdText);
  const osdTags = h('div', 'osd-tags hidden', osdText); // Settings → Stream tags
  const osdSummary = h('div', 'osd-summary', osdText);
  // Settings → Playback → Cast when paused: who's starring, under the title
  // while paused; ▲ from the seek bar focuses a face, OK
  // opens their page.
  const osdCast = h('div', 'osd-cast', osdText);
  const osdBottom = h('div', 'osd-bottom', osd);
  const bar = h('div', 'osd-bar', osdBottom);
  const barFill = h('div', 'osd-fill', h('div', 'osd-track', bar));
  const knob = h('div', 'osd-knob', bar);
  const seekLabel = h('div', 'osd-seek', knob);
  const seekThumb = h('img', 'osd-thumb', knob);
  seekThumb.alt = '';
  seekThumb.onload = () => toggleClass(seekThumb, 'on', true);
  const times = h('div', 'osd-times', osdBottom);
  const tNow = h('span', 'osd-now', times);
  const tInfo = h('span', 'osd-info', times);
  const tLeft = h('span', 'osd-left', times);
  // The control row under the seek bar; ▼ reaches it. Stop sits at the left
  // edge, the jumps and play/pause in the middle, the overlays at the right
  // (Chapters only when the file has them).
  const back = pref('skipBack');
  const forward = pref('skipForward');
  // Skip intro / credits / recaps: the show's own choice (its menu → Skipping…),
  // else Settings → Playback's; commercials always Settings'.
  const markerMode = type => (type === 'commercial' ? pref(MARKER_PREFS[type]) : skipMode(item, type));
  const CONTROLS = [
    { group: 'left', icon: icons.stop, run: () => exit() },
    { group: 'mid', icon: icons.skip(-1, back), run: () => jumpBy(-back * 1000) },
    { group: 'mid', pause: true, run: () => togglePause() },
    { group: 'mid', icon: icons.skip(1, forward), run: () => jumpBy(forward * 1000) },
    { group: 'right', icon: icons.subtitles, name: 'Audio & Subtitles', run: () => openPanel(1) },
    { group: 'right', icon: icons.list, name: 'Play queue', run: () => openQueue(), hidden: true },
    { group: 'right', icon: icons.chapters, name: 'Chapters', run: () => openChapters(), hidden: true },
    { group: 'right', icon: icons.repeat, name: 'Repeat', run: () => stepRepeat(), hidden: !!preroll },
    { group: 'right', icon: icons.gear, name: 'Options', run: () => openOptions() },
  ];
  const PLAY_CTL = 2;
  const controls = h('div', 'osd-controls', osdBottom);
  const groups = {};
  ['left', 'mid', 'right'].forEach(g => { groups[g] = h('div', 'osd-ctl-' + g, controls); });
  const ctlEls = CONTROLS.map(c => {
    const b = h('div', 'osd-ctl', groups[c.group]);
    if (c.icon) b.innerHTML = c.icon;
    toggleClass(b, 'hidden', !!c.hidden);
    return b;
  });
  const ctlName = h('div', 'osd-ctl-name', groups.right); // Settings → Playback → Button names
  const REPEAT_CTL = CONTROLS.findIndex(c => c.name === 'Repeat');
  const CHAPTERS_CTL = CONTROLS.findIndex(c => c.name === 'Chapters');
  const QUEUE_CTL = CONTROLS.findIndex(c => c.name === 'Play queue');
  const SUBS_CTL = CONTROLS.findIndex(c => c.name === 'Audio & Subtitles');
  const OPTIONS_CTL = CONTROLS.findIndex(c => c.name === 'Options');
  // Chapter marks on the seek bar, and the chapter strip.
  const ticks = h('div', 'osd-ticks', bar);
  // Intro, recap, credits and ads as shaded stretches of the bar (under the knob).
  const marks = h('div', 'osd-marks');
  bar.insertBefore(marks, knob);
  const chapterStrip = h('div', 'chapters hidden', el);
  const chapterTrack = h('div', 'chapters-track', chapterStrip);
  h('div', 'strip-title', chapterStrip).textContent = 'Chapters';
  // Play queue: what plays after this, in the same kind of strip.
  const queueStrip = h('div', 'chapters hidden', el);
  const queueTrack = h('div', 'chapters-track', queueStrip);
  h('div', 'strip-title', queueStrip).textContent = 'Play queue';

  const panel = h('div', 'tracks hidden', el);
  const upnext = h('div', 'upnext hidden', el);
  const sleepCard = h('div', 'upnext sleep-card hidden', el);
  let sleepTimer = 0;
  const noteEl = h('div', 'player-note hidden', el);
  const syncCard = h('div', 'sync-card hidden', el); // Options → Sync to a line you hear
  const syncTitle = h('div', 'sync-title', syncCard);
  const syncHelp = h('div', 'sync-help', syncCard);
  let noteTimer = 0;
  const skipBtn = h('div', 'skip hidden', el);
  const errorEl = h('div', 'player-error hidden', el);
  // Stopped from the server (Plex dashboard → Stop): its own card, with the
  // owner's message. Only OK, Back and Stop work then, and all three leave.
  const stoppedEl = h('div', 'player-error player-stopped hidden', el);
  let stoppedByServer = false;
  const infoEl = h('div', 'playback-info hidden', el);
  let infoTimer = 0;

  let item = initial;
  // What's playing comes from its own server: progress, conversions and
  // pictures all go there.
  const srv = () => serverOf(item);
  let media = null;
  let part = null;
  const fromShare = initial.fromShare || null; // a video of a file share's (js/shares.js playable)
  let partStart = 0;        // stacked movies: where this part starts in the whole title
  let mode = 'direct';
  let triedFallback = false;
  let onTv = null;          // the open file's DTS track, had as AC-3 from the TV's own service (plexsound.js): { stream, url, channels, again }
  let retriedHls = false;   // one retry for a converted stream that didn't load
  let openGen = 0;          // bumped per open(); a superseded one stops quietly
  let burned;               // while Plex transcodes: the subtitle burned in, or null; undefined otherwise
  let base = 0;             // HLS restarts at an offset; AVPlay time is relative to it
  let position = offset || 0;
  let duration = initial.duration || 0;
  let paused = false;
  let started = false;
  let alive = true;
  let audioStream = null;
  let subStream = null;
  let seekTarget = null;
  let seekCount = 0;
  let lastSeekAt = 0;
  let seekTimer = 0;
  let osdTimer = 0;
  let timelineTimer = 0;
  let subTimer = 0;
  let lastText = 0;
  let upnextTimer = 0;
  let nextItem = null;
  let cueTrack = null;
  let cueTimer = 0;
  let cueFor = null;
  let markers = [];
  let chapters = [];
  let chapterIndex = 0;
  let chapterTiles = [];
  let skipFor = null;
  let ctlIndex = -1;        // focused OSD control, -1 = the seek bar
  let ctlAuto = false;      // on play/pause because the controls came up there, not moved to
  let quality = pref('quality'); // this video's; Options changes it without touching the setting
  let convertKbps;          // what Convert automatically settled on: a cap, or 0 for the original
  let subDelay = 0;         // ms, positive = subtitles later
  let look = loadLook();    // how subtitles look
  let editor = null;        // Options → Subtitle look, while it's open: { panel, resume }
  const playSession = uuid();

  const listener = {
    onTime(ms) {
      if (!started) return;
      position = base + ms;
      if (fromShare && !duration && (duration = player.duration())) { // some files' is known only once they play
        setChapters(chapters);
        renderMarks();
      }
      if (rewind && position >= rewind.until) endRewindSubs();
      if (sleep.at && Date.now() >= sleep.at && !sleepTimer) sleepCountdown();
      if (seekTarget == null) {
        renderProgress(position);
        updateSkip(position);
      }
    },
    onBuffering(on) { toggleClass(spinner, 'on', on && !paused); }, // paused, nobody waits for it
    onEnd() { partEnded(); },
    onError(msg) { failed(msg); },
    onSubtitle(text, ms) {
      clearTimeout(subTimer);
      // The TV's own text may still carry ASS tags ({\an8}…): those place the line.
      const tags = assTags(text);
      const line = cleanSubtitle(text).trim();
      showCues(line ? [{ text: line, place: tags.place, colour: tags.colour }] : []);
      if (ms > 0) subTimer = setTimeout(clearSubs, ms);
    },
  };
  // A player that has been replaced isn't listened to: the TV's can fail twice.
  const heardBy = () => {
    const l = {};
    Object.keys(listener).forEach(k => { l[k] = (...a) => { if (l === heard) listener[k](...a); }; });
    heard = l;
    return l;
  };
  let heard = null;
  let player = createPlayer(stage, heardBy());
  // An old kind of video in a file share's file, which the TV's player doesn't
  // have: Velox's own takes over (platform/oldplayer.js).
  let ownPlayer = false;
  function useOwnPlayer(why) {
    warn('share: the TV refused it (' + why + '), trying Velox\'s own player');
    ownPlayer = true;
    player.destroy();
    player = oldPlayer(stage, heardBy());
    open(position).catch(e => failed(e.message));
  }

  // --- OSD --------------------------------------------------------------

  const long = () => duration >= 3600000;

  function renderProgress(ms) {
    const p = duration ? Math.max(0, Math.min(1, ms / duration)) : 0;
    setTransform(barFill, 'translateX(' + ((p - 1) * 100).toFixed(2) + '%)'); // slid, not stretched: its end stays round
    setTransform(knob, 'translateX(' + Math.round(p * (W - 192)) + 'px)');
    // The seek label slides from left-aligned at the start to right-aligned at
    // the end, so a long one (time · chapter) never runs off the screen.
    if (seekTarget != null) setTransform(seekLabel, 'translateX(' + (-p * 100).toFixed(1) + '%)');
    const now = Date.now();
    if (now - lastText > 900 || seekTarget != null) {
      lastText = now;
      setText(tNow, clock(ms, long()));
      setText(tLeft, duration ? '−' + clock(duration - ms, long()) : '');
      if (countsToEnd) drawCountdown();
      setText(tInfo, duration ? 'Ends at ' + timeOfDay(new Date(now + (duration - ms))) : '');
    }
  }

  function showOsd(sticky) {
    // They come up on play/pause; scrubbing brings them up on the seek bar.
    if (!el.classList.contains('osd-on') && ctlIndex < 0 && castIndex < 0 && seekTarget == null) { ctlIndex = PLAY_CTL; ctlAuto = true; }
    toggleClass(el, 'osd-on', true);
    renderControls();
    renderTags();
    clearTimeout(osdTimer);
    if (!sticky && !paused) osdTimer = setTimeout(hideOsd, OSD_HIDE_MS);
  }

  function hideOsd() {
    clearTimeout(osdTimer);
    toggleClass(el, 'osd-on', false);
    ctlIndex = -1;
    renderControls();
  }

  // The seek bar is where ◀ ▶ go unless a button or a face has the focus:
  // its dot shows then (app.css).
  function markBar() {
    if (el.classList.contains('osd-on')) toggleClass(el, 'off-bar', ctlIndex >= 0 || castIndex >= 0); // not while they fade away
  }
  // Skip Intro or the up-next card is there: OK is theirs until you move to a button
  // yourself. The card's not while paused: OK plays on.
  const okElsewhere = () => ctlAuto && (!!skipFor || upnextState === 'credits' && !paused);
  // Back from a panel or strip: the controls, on the button that opens it.
  function backToButton(i) {
    ctlIndex = i;
    ctlAuto = false;
    showOsd(paused);
  }

  function renderControls() {
    markBar();
    ctlEls.forEach((c, i) => toggleClass(c, 'focus', i === ctlIndex && !okElsewhere()));
    const on = CONTROLS[ctlIndex];
    setText(ctlName, on && on.name && pref('playerLabels') ? on.name : '');
    toggleClass(upnext, 'has-ok', upnextState === 'end' || !paused && (ctlIndex < 0 || ctlAuto));
    const icon = paused ? icons.play : icons.pause;
    const pe = ctlEls[PLAY_CTL];
    if (pe._icon !== icon) { pe._icon = icon; pe.innerHTML = icon; }
    const again = rep.mode === 'once' ? icons.repeatOne : icons.repeat;
    const re = ctlEls[REPEAT_CTL];
    if (re._icon !== again) { re._icon = again; re.innerHTML = again; }
    toggleClass(re, 'on', rep.mode !== 'off');
  }

  // --- Subtitle look and sync --------------------------------------------

  let shownCues = [];
  let shownKey = '';
  function applySubStyle() {
    look = loadLook();
    const v = streamsOf(part, 1)[0];
    const aspect = pref('displayMode') === 'stretch' ? 0 : displayAspect() || (v && v.width && v.height ? v.width / v.height : 0);
    applyLook(look, subs, subsPlaced, fitted(aspect));
    pictureSubs.setBrightness(look.brightness / 100);
    // The second one, smaller and with its own colour if you like; apart, on the other side.
    const part2 = (+pref('secondSize') || 75) / 100;
    secondText.parentNode.style.fontSize = part2 + 'em';
    ['textShadow', 'letterSpacing'].forEach(k => { secondText.style[k] = subs.style[k]; });
    applyLook(Object.assign({}, look, { size: look.size * part2, x: 0, y: look.y < 50 ? 94 : 6 }), apart, null, fitted(aspect));
    [secondText, apartText].forEach(e => { e.style.color = secondInk(look, pref('secondColour')); });
    if (firstLines.leaving) return; // drawn afresh with the next one
    shownKey = null;
    drawCues(shownCues);
  }

  // Lines come and go as the look says; one straight after another just
  // changes. els: what fades; draw(value): an empty one clears.
  function Fading(els, draw) {
    let on = false;
    let timer = 0;
    const fade = (opacity, tenths) => els.forEach(e => {
      e.style.transition = tenths ? 'opacity ' + tenths / 10 + 's linear' : 'none';
      e.style.opacity = opacity;
    });
    return {
      get leaving() { return !!timer; },
      show(value, atOnce) {
        const came = value.length && !on;
        if (!value.length) {
          if (!on && !(timer && atOnce)) return;
          on = false;
          clearTimeout(timer);
          timer = 0;
          if (look.fadeOut && !atOnce) {
            fade(0, look.fadeOut);
            timer = setTimeout(() => { timer = 0; draw(value); fade(1, 0); }, look.fadeOut * 100);
            return;
          }
        }
        on = value.length > 0;
        if (came) { clearTimeout(timer); timer = 0; }
        const slow = came && look.fadeIn && !atOnce;
        if (slow || !on || came) fade(slow ? 0 : 1, 0);
        draw(value);
        if (!slow) return;
        els[0].getBoundingClientRect(); // so it starts from nothing
        fade(1, look.fadeIn);
      },
    };
  }
  let lastColour = null; // the last line's own, from the file
  const firstLines = Fading([subsText, subsPlaced], drawCues);
  function showCues(list) {
    if (editor && !list.length && !pictureSubs.visible) list = [{ text: SAMPLE, colour: lastColour }]; // as this file's lines are
    if (!list.length) shownCues = list;
    firstLines.show(list, !!editor);
  }

  // What's showing: unplaced lines in the usual block (in the file's colour
  // when it gives one), placed ones each where the file puts them.
  function drawCues(list) {
    const own = c => c.place && !look.placement;
    const plain = list.filter(c => !own(c));
    const placed = list.filter(own);
    const key = list.map(c => c.text + (c.place ? '@' + c.place.x + ',' + c.place.y : '')).join('|');
    shownCues = list;
    if (key === shownKey) return;
    shownKey = key;
    setText(subsText, plain.map(c => c.text).join('\n'));
    const colour = plain.length && plain[0].colour;
    if (plain.length) lastColour = colour;
    subs.style.color = inkOf(look, colour);
    subsPlaced.innerHTML = '';
    // Lines sharing a spot stack: each moves past the lines of the ones before
    // it, downwards from the top, upwards from the bottom.
    const used = {};
    placed.forEach(c => {
      const p = c.place;
      let lift = 0;
      if (c.stacks) {
        const spot = p.h + ',' + p.v + ',' + Math.round(p.x * 100) + ',' + Math.round(p.y * 100);
        lift = used[spot] || 0;
        used[spot] = lift + c.text.split('\n').length;
      }
      // The outer box sits on the point; the inner one shifts by its own size to the anchor.
      const box = h('div', 'subs-cue' + (p.v === 1 && p.y > 0.7 ? ' low' : ''), subsPlaced);
      box.style.left = (p.x * 100).toFixed(2) + '%';
      box.style.top = (p.y * 100).toFixed(2) + '%';
      if (lift) box.style.marginTop = (lift * 1.25 * (p.v === 1 ? -1 : 1)) + 'em';
      const t = h('span', 'subs-text', box);
      t.textContent = c.text;
      t.style.color = inkOf(look, c.colour);
      t.style.textAlign = p.h === -1 ? 'left' : p.h === 1 ? 'right' : 'center';
      setTransform(t, 'translate(' + [-0, -50, -100][p.h + 1] + '%,' + [-0, -50, -100][p.v + 1] + '%)');
    });
  }

  function clearSubs() { showCues([]); }
  applySubStyle();

  function applySync() {
    player.setSubtitleDelay(subDelay);
  }

  function syncLabel(ms = subDelay) {
    return (ms > 0 ? '+' : ms < 0 ? '−' : '') + (Math.abs(ms) / 1000).toFixed(2) + ' s';
  }

  // Kept for this file and subtitle, or for the whole show: then for subtitles
  // in the same language and of the same kind (inside the video or beside it).
  // The file's own wins. Before, one was kept per file whatever the subtitle.
  const delayKeys = (s = subStream) => (!part || !s ? null : {
    own: 'subDelay:' + part.id + ':' + s.id,
    file: 'subDelay:' + part.id,
    show: item.type === 'episode' && item.grandparentRatingKey
      ? 'subDelay:show:' + srv().id + ':' + item.grandparentRatingKey + ':' + (s.languageCode || '') + ':' + (s.key ? 'beside' : 'in') : null,
  });
  const ownDelay = k => store.get(k.own, store.get(k.file));
  const showDelay = k => (k.show ? store.get(k.show) : undefined);

  function loadDelay(s) {
    const k = delayKeys(s);
    if (!k) return 0;
    const own = ownDelay(k);
    return own !== undefined ? own : showDelay(k) || 0;
  }

  // Whether this episode goes by its show's.
  function delayByShow(s) {
    const k = delayKeys(s);
    return !!k && ownDelay(k) === undefined && showDelay(k) !== undefined;
  }

  function saveDelay(ms, wholeShow, s) {
    const k = delayKeys(s);
    if (k) {
      if (wholeShow) {
        store.set(k.show, ms);
        store.set(k.own, undefined);
        store.set(k.file, undefined);
      } else {
        if (delayByShow(s)) store.set(k.show, undefined); // turned off for the show
        // 0 is kept too when there's something it has to win over.
        store.set(k.own, ms || (store.get(k.file) !== undefined || showDelay(k) !== undefined ? 0 : undefined));
      }
    }
  }

  function setDelay(ms, wholeShow = delayByShow()) {
    saveDelay(ms, wholeShow);
    subDelay = ms;
    applySync();
  }

  // Another subtitle: its own timing.
  function restoreDelay() {
    subDelay = loadDelay();
    applySync();
    syncSecond();
  }

  let cast = [];
  let castIndex = -1;
  function renderCast() {
    cast = pref('castOnPause') ? (item.Role || []).slice(0, 10) : [];
    osdCast.innerHTML = '';
    if (!cast.length) return;
    h('div', 'osd-cast-head', osdCast).textContent = 'Starring';
    const list = h('div', 'osd-cast-list', osdCast);
    cast.forEach((r, i) => {
      const p = h('div', 'osd-person', list);
      const face = h('div', 'osd-face', p);
      if (r.thumb) h('img', '', face).src = srv().image(r.thumb, 220, 220);
      else face.textContent = (r.tag || '?').charAt(0);
      h('div', 'osd-person-name', p).textContent = r.tag || '';
      h('div', 'osd-person-role', p).textContent = r.role || '';
      r._el = p;
      r._i = i;
    });
    focusCast(castIndex);
  }
  function focusCast(i) {
    castIndex = cast.length ? Math.max(-1, Math.min(cast.length - 1, i)) : -1;
    cast.forEach((r, j) => toggleClass(r._el, 'focus', j === castIndex));
    toggleClass(osdCast, 'picking', castIndex >= 0);
    markBar();
  }
  function pickCast() {
    const r = cast[castIndex];
    if (!r) return;
    const person = { type: 'person', title: r.tag, sub: r.role || '', thumb: r.thumb, tagKey: r.tagKey, filter: r.filter, $srv: item.$srv, ratingKey: 'person:' + r.id + ':actor' };
    exit();
    setTimeout(() => router.push(PersonScreen(person)), 0);
  }

  function renderTitles() {
    renderCast();
    const art = pref('osdArt');
    const name = item.type === 'episode' ? item.grandparentTitle : item.title;
    const logoPath = art === 'logo' ? clearLogo(item) : '';
    showLogo(osdLogo, osdTitle, logoPath ? srv().image(logoPath, 640, 200, { format: 'png' }) : '', name, () => fitText(osdTitle, 50, 32));
    setText(osdSub, item.type === 'episode' ? episodeLabel(item) + '   ' + episodeTitle(item) : item.year || '');
    const summaryWhen = pref('osdSummary');
    // Settings → Hide spoilers (ui/tile.js spoiler): an episode on its
    // first watch keeps its summary to itself, even partway in.
    const hideIt = spoiler(item);
    setText(osdSummary, summaryWhen !== 'off' && !hideIt ? item.summary || '' : '');
    toggleClass(el, 'osd-sum-paused', summaryWhen === 'paused');
    const poster = art === 'poster' ? (item.type === 'episode' ? item.grandparentThumb || item.parentThumb || item.thumb : item.thumb) : '';
    toggleClass(osdTop, 'with-poster', !!poster);
    if (poster) osdPoster.src = srv().image(poster, 150, 225); else osdPoster.removeAttribute('src');
  }

  // --- Timeline ---------------------------------------------------------

  // Playback events (js/events.js): in the end credits only by a mark, never a guess.
  const playing = {};
  function tellEvent() {
    if (!started || !alive) return;
    const end = markers.find(x => x.type === 'credits' && x.endTimeOffset >= duration - 60000);
    events.playback(playing, paused ? 'paused' : end && position >= end.startTimeOffset ? 'credits' : 'playing', aboutThis);
  }
  // Matched by Plex to a film or show, not a home video: those have 'local' or 'none' for a guid.
  const isKnown = x => (x.Guid || []).length > 0 || /^plex:\/\/|^[\w.]+\.agents\.(?!none\b)/.test(x.guid || '');
  function aboutThis() {
    const ep = item.type === 'episode';
    return {
      type: preroll ? 'trailer' : fromShare ? 'file' : isKnown(item) ? item.type : 'video', title: item.title, year: item.year,
      show: ep ? item.grandparentTitle : undefined, season: ep ? item.parentIndex : undefined, episode: ep ? item.index : undefined,
      ids: (item.Guid || []).map(g => g.id), position: Math.round(position / 1000), duration: Math.round(duration / 1000),
    };
  }

  let markedFor = null;
  let reported = false; // told it plays, and not yet that it stopped
  function report(state) {
    if (state === 'playing' || state === 'paused') tellEvent();
    if (!fromShare && (!item.ratingKey || preroll)) return; // trailers before a movie aren't reported
    reported = state === 'playing' || state === 'paused';
    if (fromShare) { fromShare.progress(position, duration, state === 'ended'); return; }
    if (window.__ss && window.__ss.muteTimeline) return; // dev builds and desktop browsers only
    // Watched to the end here: its copies on your other servers are watched too.
    if (state === 'stopped' && duration && position >= duration * 0.9 && markedFor !== item.ratingKey) {
      markedFor = item.ratingKey;
      const done = item;
      copiesOf(done).then(list => list.forEach(c => c.server.scrobble(c.ratingKey).then(() => c.server.invalidate(),
        e => warn('copy not marked watched', c.server.name, e.message))), () => {});
    }
    srv().timeline({
      ratingKey: item.ratingKey,
      key: '/library/metadata/' + item.ratingKey,
      state,
      time: Math.floor(position),
      duration: Math.floor(duration),
      'X-Plex-Session-Identifier': playSession,
    }).then(res => {
      // The server owner stopped this stream (Plex dashboard → Stop): the
      // reply says so, with the message they typed.
      const mc = res && res.MediaContainer;
      if (mc && mc.terminationCode != null && state !== 'stopped') terminated(mc.terminationText);
    });
  }

  function terminated(text) {
    if (!alive) return;
    warn('stream stopped by the server', text);
    clearInterval(timelineTimer);
    clearInterval(cueTimer);
    clearInterval(pictureTimer);
    pictureSubs.stop();
    stopSubStream();
    clearInterval(upnextTimer);
    started = false;
    player.close();
    hideOsd();
    clearSubs();
    stopSecond();
    toggleClass(spinner, 'on', false);
    errorEl.classList.add('hidden');
    if (editor) editor.resume = false;
    closeLook();
    closePanel();
    closeChapters();
    closeQueue();
    hideUpnext();
    if (sleepTimer) cancelSleep();
    toggleClass(skipBtn, 'hidden', true);
    stoppedByServer = true;
    reported = false; // it knows
    rest(true);
    stoppedEl.innerHTML = '';
    h('div', 'ps-title', stoppedEl).textContent = 'Playback stopped';
    // Plex wraps the message: '"Name" asked to stop your playback from this server: …'.
    let msg = String(text || '').trim();
    let who = '';
    const m = /^"?([^"]+?)"? asked to stop your playback from this server[:.]?\s*([\s\S]*)$/.exec(msg);
    if (m) { who = m[1]; msg = m[2].trim(); }
    h('div', 'ps-text', stoppedEl).textContent = (who || 'The server\'s owner') + ' stopped this video.';
    if (msg) h('div', 'ps-msg', stoppedEl).textContent = '\u201c' + msg + '\u201d';
    h('div', 'ps-hint', stoppedEl).textContent = 'OK or Back to go back';
    stoppedEl.classList.remove('hidden');
  }

  // Nothing plays, and a card or a message stays up: the screensaver may come.
  function rest(on) {
    if (on === el.classList.contains('resting')) return;
    toggleClass(el, 'resting', on);
    setScreenSaver(on);
  }

  function startTimeline() {
    clearInterval(timelineTimer);
    timelineTimer = setInterval(() => report(paused ? 'paused' : 'playing'), TIMELINE_MS);
  }

  // --- Opening ----------------------------------------------------------

  const limitNow = () => streamLimit(quality, srv().uri, convertKbps);

  // Stacked movies: one title over several files (Part), played in turn.
  // Times run over the whole title; each part starts where the last ended.
  function partStartOf(p) {
    let t = 0;
    for (const q of (media && media.Part) || []) {
      if (q === p) return t;
      t += q.duration || 0;
    }
    return 0;
  }

  function partAt(ms) {
    const parts = (media && media.Part) || [];
    let t = 0;
    for (let i = 0; i < parts.length; i++) {
      t += parts[i].duration || 0;
      if (ms < t || i === parts.length - 1) return parts[i];
    }
    return part;
  }

  // The next part has its own streams: keep the same language (and codec when it can).
  function switchPart(p) {
    const match = (list, s) => (s && (list.find(x => x.languageCode === s.languageCode && x.codec === s.codec) ||
      list.find(x => x.languageCode === s.languageCode))) || null;
    const audios = streamsOf(p, 2);
    audioStream = match(audios, audioStream) || audios.find(s => s.selected) || audios[0] || null;
    subStream = match(streamsOf(p, 3), subStream);
    part = p;
    partStart = partStartOf(p);
    log('part', (media.Part || []).indexOf(p) + 1, 'of', (media.Part || []).length, 'from', clock(partStart));
  }

  function partEnded() {
    const parts = (media && media.Part) || [];
    const i = parts.indexOf(part);
    if (i >= 0 && i < parts.length - 1) {
      position = partStartOf(parts[i + 1]);
      open(position).catch(e => failed(e.message));
      return;
    }
    finished();
  }

  // soundOk: as if the sound were no reason to convert.
  function decideMode(soundOk = false) {
    if (initial.streamUrl) return 'link'; // nobody to convert it
    // Trailers and other extras live on Plex's CDN behind a redirect AVPlay
    // can't play; let the server stream them.
    if (part.key.indexOf('/services/') === 0) return 'hls';
    const directOk = DIRECT.container[media.container] && DIRECT.video[media.videoCodec] &&
      (soundOk || !audioStream || (!!playedAudio() && !overChannelLimit(channelsOf(playedAudio()), pref('audioChannels'))));
    const subsOk = !subStream || (isEmbeddedText(subStream) && !cantDraw.has(subStream.id)) || isSidecarText(subStream) || isPicture(subStream, media);
    // Over the quality cap: Plex converts it down.
    const limit = limitNow();
    const fits = !limit.kbps || !media.bitrate || media.bitrate <= limit.kbps;
    return directOk && subsOk && fits ? 'direct' : 'hls';
  }

  // The audio track direct play uses: the chosen one, or when the TV can't
  // decode that (TrueHD, DTS) another track of the same language it can, as
  // remuxes usually carry an AC3/EAC3 one. Converting the file instead means
  // Plex remuxing the whole video, which a 4K file at 30+ Mbps can't keep up with.
  const isOnTv = s => !!onTv && onTv.stream === s;
  const channelsOf = s => (isOnTv(s) ? onTv.channels : s.channels);
  function playedAudio() {
    if (!audioStream || DIRECT.audio[audioStream.codec] || isOnTv(audioStream)) return audioStream;
    return streamsOf(part, 2).find(s => DIRECT.audio[s.codec] && s.languageCode === audioStream.languageCode &&
      !/commentary/i.test((s.title || '') + ' ' + (s.displayTitle || ''))) || null;
  }

  // Plex would convert this file for its DTS and nothing else, and the TV may do that itself.
  const dtsKey = s => srv().id + ':' + s.id;
  function onlyDts() {
    return pref('dtsOnTv') && !initial.streamUrl && !!audioStream && audioStream.codec === 'dca' && !playedAudio() && canConvert(media.container) &&
      !notOnTv.has(dtsKey(audioStream)) && !overChannelLimit(Math.min(6, audioStream.channels || 0), pref('audioChannels')) && decideMode(true) === 'direct';
  }

  // A seek, track or quality change can start a new open while one is still
  // waiting on the server or AVPlay; only the latest may touch the player.
  // How long each step before the picture takes, logged once it plays:
  // { at: when the last step ended, list: ['metadata 840ms', …] }.
  let steps = null;
  function step(name) {
    if (!steps) return;
    const now = Date.now();
    steps.list.push(name + ' ' + (now - steps.at) + 'ms');
    steps.at = now;
  }

  let opening = 0; // where the one being opened starts: position is the old place until it plays
  const placeNow = () => (started ? position : opening);
  async function open(atMs) {
    if (!alive) return;
    opening = atMs;
    tagAt = 0; // stream tags: ask the server again
    applySubStyle(); // by this video's shape
    const gen = ++openGen;
    try {
      await openStream(atMs, gen);
      if (gen === openGen) syncSecond();
    } catch (e) {
      steps = null;
      if (gen === openGen) throw e;
    }
  }

  async function openStream(atMs, gen) {
    const server = srv();
    const t0 = Date.now();
    if (!steps) steps = { at: t0, list: [] }; // a seek or a new track: from here
    started = false;
    toggleClass(spinner, 'on', true);
    const p = partAt(atMs);
    if (p !== part) switchPart(p);
    const local = atMs - partStart; // within this part's file
    if (onTv && (mode !== 'direct' || !isOnTv(audioStream))) {
      onTv = null;
      if (mode === 'direct') mode = decideMode(); // the next part's has to be asked for
    }
    if (mode === 'hls' && onlyDts()) {
      const stream = audioStream, can = await dtsOnTv(server, part, stream, media.container);
      if (!alive || gen !== openGen) return;
      step('sound on the TV');
      if (can) { onTv = Object.assign(can, { stream }); mode = 'direct'; triedFallback = false; } else notOnTv.add(dtsKey(stream));
    }
    let url;
    let textSub = false;    // the transcode sends the subtitle as text beside the video (streamSubs)
    let seekTo = local;     // where AVPlay seeks once prepared (0: already there)
    let uhd = media.videoResolution === '4k' && supports4K();
    if (mode === 'link') {
      base = 0;
      url = part.key;
    } else if (mode === 'direct') {
      base = partStart;
      url = onTv ? onTv.url : server.url(part.key);
      if (burned !== undefined) server.stopTranscode(playSession);
      burned = undefined;
    } else {
      // The old subtitle response belongs to the transcode we're replacing:
      // close it first, so it can't hold on to (or restart) the session.
      stopSubStream();
      // Burn in only what we can't draw ourselves (image subs). Embedded text
      // comes from the server as text (streamSubs). Burning re-encodes the
      // picture, which the server can't do for 4K in real time (the stream
      // never starts), so 4K comes down to 1080p for it.
      let limit = limitNow();
      textSub = isEmbeddedText(subStream);
      const burn = subStream && !isSidecarText(subStream) && !textSub && !isPicture(subStream, media);
      if (burn && !limit.kbps && media.videoResolution === '4k') limit = Object.assign({}, limit, BURN_4K);
      const hlsUrl = offsetMs => server.transcodeUrl(item, {
        session: playSession, offsetMs,
        mediaIndex: Math.max(0, (item.Media || []).indexOf(media)), // the version being played
        partIndex: Math.max(0, (media.Part || []).indexOf(part)),
        audioChannels: pref('audioChannels') === 'original' ? 0 : Number(pref('audioChannels')),
        maxBitrate: limit.kbps || undefined, resolution: limit.kbps ? limit.resolution : undefined, remote: limit.remote,
        audioStreamID: audioStream && audioStream.id,
        subtitleStreamID: burn ? subStream.id : undefined,
        textSubtitles: textSub,
      });
      // A new start under the same session replaces the running transcode.
      burned = burn ? subStream : null;
      url = hlsUrl(local);
      let decision = await server.transcodeDecision(url);
      if (!alive || gen !== openGen) return;
      step('decision');
      // Plex's playlist always spans the whole file, the part before the
      // offset as empty segments, and AVPlay fetches those one by one before
      // it plays (blocking the page meanwhile). Copied video comes in 10 s
      // segments, few enough; converted video in 1 s ones, thousands deep into
      // a film, so that starts from 0 and seeks, which Plex follows.
      if (videoDecision(decision) === 'copy') {
        base = atMs;
        seekTo = 0;
      } else {
        base = partStart;
        uhd = false;
        if (local > 0) {
          url = hlsUrl(0);
          decision = await server.transcodeDecision(url);
          if (!alive || gen !== openGen) return;
          step('decision from 0');
        }
      }
      const mc = decision.MediaContainer || {};
      if (mc.generalDecisionCode && mc.generalDecisionCode >= 2000) throw new Error(mc.generalDecisionText || 'Server refused to convert this file');
    }
    const audioCodec = mode === 'direct' && playedAudio() !== audioStream ? audioStream.codec + '→' + playedAudio().codec : audioStream && audioStream.codec;
    log('play', mode, item.title, media.container + '/' + media.videoCodec + '/' + audioCodec, (media.bitrate || '?') + 'kbps',
      'quality', limitNow().label, 'at', clock(atMs));
    player.open(url, { uhd, aspect: mode === 'direct' ? displayAspect() : 0, display: pref('displayMode') });
    // Its lines are Velox's to read: meanwhile, not after.
    if (mode === 'direct' && inMp4(subStream)) linesOf(subStream).catch(() => {});
    await player.prepare();
    if (!alive || gen !== openGen) return;
    step('prepare');
    if (mode === 'link' && !duration) duration = player.duration(); // a file share's: nobody said before
    if (fromShare) {
      // 4K is a mode of its own, which MPEG-2 and DivX won't open in: only for what turns out to be 4K.
      if (!uhd && supports4K() && player.described().some(t => t.width > 1920)) {
        media.videoResolution = '4k';
        log('share: 4K, opened again');
        await openStream(atMs, gen);
        return;
      }
      takeTvTracks();
      if (audioStream && !playedAudio()) note('The TV can\'t play this file\'s sound (' + codecName(audioStream.codec) + ')');
    }
    if (mode === 'direct' && !applyTracks()) {
      const pick = subStream, own = await drawHere();
      if (!alive || gen !== openGen) return;
      // (Another one picked meanwhile is choose()'s.)
      if (!own && subStream === pick) { cantDraw.add(pick.id); throw new Error(NOT_LISTED); }
      step('subtitle read by Velox');
    }
    if (seekTo > 0) {
      await player.seek(seekTo);
      if (!alive || gen !== openGen) return;
      step('seek');
    }
    applySync();
    if (textSub) streamSubs(url); else syncSidecar();
    syncPicture();
    player.play();
    paused = false;
    started = true;
    position = atMs;
    rest(false);
    if (mode === 'direct') applyTracks(); else if (fromShare) applyShareTracks();
    toggleClass(el, 'paused', false);
    toggleClass(spinner, 'on', false);
    errorEl.classList.add('hidden');
    log('playing after ' + (Date.now() - t0) + 'ms (' + mode + ')');
    if (steps) { step('rest'); log('start steps: ' + steps.list.join(' · ')); steps = null; }
    retriedHls = false; // playing again: a later failure gets its own retry
    if (!comingBack) report('playing');
    startTimeline();
  }

  // Anamorphic video (non-square pixels, e.g. 1280x720 at 9:8) shown at its
  // real shape. Plex's HLS output already has square pixels.
  function displayAspect() {
    const v = streamsOf(part, 1)[0];
    const par = v && v.pixelAspectRatio && String(v.pixelAspectRatio).split(':').map(Number);
    if (!v || !v.width || !v.height || !par || !par[0] || !par[1] || par[0] === par[1]) return 0;
    return v.width * par[0] / par[1] / v.height;
  }

  // Map Plex's chosen streams onto AVPlay's track list (same file order;
  // AVPlay leaves out audio it can't decode, like TrueHD). False when the
  // chosen subtitle isn't there: AVPlay lists at most 32 tracks, so files
  // with dozens of subtitles lose the later ones.
  // A track asked for before play() is ignored (seen on Tizen 10: the file's
  // default audio and first subtitle play) though AVPlay keeps it, so asking
  // again for the same one later did nothing. So tracks are picked only while
  // playing (openStream calls this again after play()), and only when AVPlay
  // is on another one.
  function applyTracks() {
    const t = player.tracks();
    const audio = playedAudio();
    if (started && audio && t.audio.length > 1) {
      const pos = streamsOf(part, 2).filter(s => DIRECT.audio[s.codec] || isOnTv(s)).indexOf(audio);
      const idx = t.audio[pos];
      if (pos >= 0 && idx != null && player.current('AUDIO') !== idx) {
        player.selectAudio(idx);
        log('audio track', idx, audio.displayTitle);
      }
    }
    if (isEmbeddedText(subStream)) {
      const pos = streamsOf(part, 3).filter(isEmbeddedText).indexOf(subStream);
      const idx = t.text[pos];
      if (drawnHere === subStream) { // not the TV's first one instead
        player.selectText(null);
        if (started) drawOwn(subStream);
        return true;
      }
      if (pos < 0 || idx == null || inMp4(subStream)) return false;
      if (started && player.current('TEXT') !== idx) {
        const ok = player.selectText(idx);
        log('subtitle track', idx, subStream.displayTitle, ok ? '' : '(refused)');
      }
    } else {
      player.selectText(null);
      clearSubs();
    }
    return true;
  }

  // A subtitle inside an MKV that AVPlay doesn't list (past its 32 tracks, or
  // of a kind it leaves out), or any inside an MP4: Velox reads the lines itself, and the file still
  // plays as it is. False when the file has no index of them (old mkvmerge
  // made none): then Plex sends them.
  let drawnHere = null;
  const cantDraw = new Set(); // ids of those neither the TV nor Velox can show: Plex's from then on
  async function drawHere() {
    const s = subStream;
    if (!inFile(s)) return false;
    const lines = await Promise.race([linesOf(s), new Promise(r => setTimeout(r, 6000))])
      .catch(e => { warn('subtitle not read by Velox:', e.message); return null; });
    if (!lines || !alive || subStream !== s) return false;
    drawnHere = s;
    return applyTracks();
  }

  // An embedded text subtitle while Plex transcodes: the server sends it as
  // ASS Dialogue lines over one long response, a little ahead of the video.
  // Times are the file's own, like a sidecar's.
  let subsCtrl = null;
  function stopSubStream() {
    if (subsCtrl) subsCtrl.abort();
    subsCtrl = null;
  }

  function streamSubs(startUrl) {
    stopSubStream();
    clearInterval(cueTimer);
    clearSubs();
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    subsCtrl = ctrl;
    const track = new CueTrack([]);
    // Plex sends the track's [Script Info] and styles first, then its Dialogue lines.
    const reader = new AssReader();
    cueTrack = track;
    cueFor = subStream;
    fetch(srv().subtitlesUrl(startUrl), { signal: ctrl ? ctrl.signal : undefined })
      .then(async res => {
        if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
        log('subtitles streaming as text', subStream && subStream.displayTitle);
        const body = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let rest = '';
        for (;;) {
          const chunk = await body.read();
          if (chunk.done || cueTrack !== track) break;
          rest += decoder.decode(chunk.value, { stream: true });
          const lines = rest.split(/\r?\n/);
          rest = lines.pop();
          lines.forEach(line => {
            const cue = reader.line(line);
            if (cue) track.add(cue);
          });
        }
      })
      .catch(e => { if (cueTrack === track && alive && e.name !== 'AbortError') warn('subtitle stream failed', e.message); });
    cueTimer = setInterval(() => {
      if (cueTrack && started) showCues(cueTrack.showing(base + player.time() - partStart - subDelay));
    }, 120);
  }

  // Start/stop drawing an external subtitle file for the current selection.
  function syncSidecar() {
    stopSubStream();
    if (!isSidecarText(subStream)) {
      // A line Velox drew goes too, when the TV draws the next ones.
      if (!isEmbeddedText(subStream) || cueFor) clearSubs();
      cueTrack = null;
      cueFor = null;
      clearInterval(cueTimer);
      return;
    }
    if (cueFor === subStream) return;
    cueFor = subStream;
    const stream = subStream;
    cueTrack = null;
    readText(srv(), stream)
      .then(text => {
        if (cueFor !== stream || !alive) return;
        cueTrack = new CueTrack(parseSubtitles(text, stream.codec));
        log('subtitles loaded', stream.displayTitle, cueTrack.cues.length + ' cues');
      })
      .catch(e => warn('subtitle fetch failed', e.message));
    clearInterval(cueTimer);
    cueTimer = setInterval(() => {
      if (cueTrack && started) showCues(cueTrack.showing(base + player.time() - partStart - subDelay));
    }, 120);
  }

  // --- Lines from inside the file, and a second subtitle ------------------

  const isMkv = () => /mkv|matroska/.test((part && part.container) || (media && media.container) || '');
  // An MP4's text tracks: the TV lists them and shows none (Tizen 10), so
  // they're Velox's from the start. (A file share's are numbered by the TV.)
  const isMp4 = () => !fromShare && /mp4|m4v|mov/.test((part && part.container) || (media && media.container) || '');
  const inMp4 = s => isEmbeddedText(s) && s.codec === 'mov_text' && isMp4();
  const inFile = s => isEmbeddedText(s) && (isMkv() || inMp4(s));
  // A file share's as it is, not with its sound converted on the way: that
  // would have to read far more for each line.
  // (A Plex file's `file` is its path on the server, which can't be fetched.)
  const plainFile = () => fromShare && part.file || part.key;
  const lineReaders = new Map(); // part:stream → Promise of its lines (filelines.js)
  function linesOf(s) {
    const key = part.id + ':' + s.id;
    if (!lineReaders.has(key)) {
      const texts = streamsOf(part, 3).filter(x => isEmbeddedText(x) && x.codec === 'mov_text');
      const p = openLines(rangeReader(srv(), plainFile()), s.index, inMp4(s) ? { nth: texts.indexOf(s), of: texts.length } : null);
      // No index stays so; a failed request may work next time.
      p.catch(e => { if (!/^(mkv|mp4|codec)/.test(e.message)) lineReaders.delete(key); });
      lineReaders.set(key, p);
    }
    return lineReaders.get(key);
  }

  // Another language with the first: under it, or across the picture. Velox
  // reads it itself, a text file beside the video or text inside the file, so
  // Plex converts nothing for it. Remembered for the film or show, by
  // language and name.
  let second = null;       // { stream, showing(ms), failed }
  let secondDelay = 0;
  let secondTimer = 0;
  const fileTime = () => base + player.time() - partStart;
  const secondKey = () => 'secondSub:' + who(srv()) + (fromShare ? fromShare.show : item.grandparentRatingKey || item.ratingKey);
  const secondChoices = () => (subStream && part && !preroll ? streamsOf(part, 3).filter(s => s !== subStream && (isSidecarText(s) || inFile(s))) : []);
  const nameOf = s => s.title || s.displayTitle || '';
  // Where the first one's lines aren't Velox's to stack on, it can only be apart.
  const mustPart = () => !!burned || !!pictureSubs.stream;

  function pickSecond() {
    const want = store.get(secondKey());
    if (!want) return null;
    const same = secondChoices().filter(s => (s.languageCode || '') === want.language);
    return same.find(s => nameOf(s) === want.name)
      || (want.language ? same.find(s => !isForced(s) && !isSDH(s)) || same.find(s => !isForced(s)) : null) || null;
  }

  let secondShown = '';
  const secondLines = Fading([secondText, apartText], text => {
    secondShown = text;
    const away = pref('secondApart') || mustPart();
    setText(secondText, away ? '' : text);
    setText(apartText, away ? text : '');
  });

  function stopSecond() {
    second = null;
    clearInterval(secondTimer);
    secondLines.show('', true);
  }

  // When a video or subtitle opens or the choice changes. Subtitles off
  // (or only shown after a rewind): no second one either.
  function syncSecond() {
    const s = rewind ? null : pickSecond();
    if (!s) { stopSecond(); return; }
    if (second && second.stream === s) return;
    stopSecond();
    const mine = second = { stream: s, showing: null, failed: false };
    secondDelay = loadDelay(s);
    const reading = s.key
      ? readText(srv(), s).then(text => {
        const track = new CueTrack(parseSubtitles(text, s.codec));
        if (!track.cues.length) throw new Error('no lines');
        return track;
      })
      : linesOf(s);
    reading.then(lines => {
      if (second !== mine) return;
      mine.showing = ms => lines.showing(ms);
      log('second subtitle', s.displayTitle, (lines.count || lines.cues.length) + ' lines');
    }).catch(e => { mine.failed = true; warn('second subtitle can\'t be read', e.message); });
    secondTimer = setInterval(() => {
      if (!mine.showing || !started) return;
      // Signs placed at an exact spot belong to the picture: not repeated here.
      const text = mine.showing(fileTime() - secondDelay).filter(c => !c.place || c.stacks).map(c => c.text).join('\n');
      secondLines.show(text);
    }, 120);
  }

  function chooseSecond() {
    const now = second && second.stream;
    const pick = s => {
      store.set(secondKey(), s ? { language: s.languageCode || '', name: nameOf(s) } : undefined);
      syncSecond();
      refreshOptions();
    };
    showMenu({ title: 'Second subtitle', subtitle: 'Shown together with the first', fit: true,
      items: [{ label: 'Off', on: !now, run: () => pick(null) }]
        .concat(secondChoices().map(s => ({ label: subtitleLabel(s), on: s === now, run: () => pick(s) }))) });
  }

  // --- Sync to a line you hear: OK the moment someone starts to speak, then
  // which line it was.

  const THUMB_MS = 150;     // the thumb comes a little after the ear
  const NEAR_MS = 90000;
  let listening = false;
  const canHear = () => !!subStream && !isPicture(subStream, media) && !burned && ((cueTrack && cueTrack.cues.length > 0) || inFile(subStream));

  function listen(on) {
    listening = on;
    toggleClass(syncCard, 'hidden', !on);
    if (!on) return;
    setText(syncTitle, 'Press OK the moment someone starts to speak');
    setText(syncHelp, 'Then choose which line it was. ◀ goes back a little to hear one again.');
    toggleClass(syncCard, 'low', look.y < 50); // clear of the lines
  }
  function startListening() {
    closePanel();
    listen(true);
    if (paused) playFrom(position);
  }

  // Plays from here (paused or not), without the controls.
  function playFrom(ms) {
    pausedAt.when = Date.now(); // no rewind after this pause
    seekTarget = inside(ms);
    if (paused && !((mode === 'direct' || mode === 'link') && partAt(seekTarget) === part)) {
      paused = false; // it opens again, playing
      toggleClass(el, 'paused', false);
    }
    commitSeek(true).then(() => { if (alive) hideOsd(); });
  }

  async function heardLine() {
    const heard = fileTime() - THUMB_MS;
    const stream = subStream;
    if (!paused) togglePause();
    hideOsd();
    setText(syncTitle, 'Finding the lines…');
    setText(syncHelp, '');
    const expected = heard - subDelay;
    let lines = [];
    try {
      lines = inFile(stream) ? await (await linesOf(stream)).between(expected - NEAR_MS, expected + NEAR_MS) : cueTrack ? cueTrack.cues : [];
    } catch (e) {
      warn('lines not read from the file', e.message);
      if (cueTrack) lines = cueTrack.cues;
    }
    if (!alive || !listening || subStream !== stream) return;
    toggleClass(syncCard, 'hidden', true); // the menu comes up over it
    const near = lines.filter(c => c.text && Math.abs(c.start - expected) < NEAR_MS);
    const plain = near.filter(c => !c.place);
    // A line drawn in several goes (ASS) counts once.
    const picks = (plain.length ? plain : near).filter((c, i, a) => !i || a[i - 1].text !== c.text);
    let chosen = false;
    const again = () => { if (!chosen && alive) { listen(true); playFrom(partStart + heard - 2500); } };
    if (!picks.length) {
      showMenu({ title: 'No lines near here', subtitle: 'The subtitle has nothing within a minute and a half of this, or its lines can\'t be read.',
        items: [{ icon: icons.play, label: 'Play on', run: () => { chosen = true; listen(false); playFrom(partStart + heard); } }], onClose: () => setTimeout(again) });
      return;
    }
    const off = c => Math.abs(c.start - expected);
    showMenu({ title: 'Which line did you hear?', subtitle: 'At the end of each: how the subtitles move', fit: true,
      focus: picks.reduce((best, c, i) => (off(c) < off(picks[best]) ? i : best), 0),
      items: picks.map(c => ({ label: c.text.replace(/\n/g, ' '), end: syncLabel(heard - c.start), run: () => {
        chosen = true;
        listen(false);
        setDelay(Math.round(heard - c.start));
        log('subtitles synced to a line', subDelay);
        // Again from just before it, to see that it fits.
        playFrom(partStart + heard - 2500);
        note(subDelay ? 'Subtitles ' + (Math.abs(subDelay) / 1000).toFixed(1) + ' s ' + (subDelay > 0 ? 'later' : 'earlier') : 'Subtitles as they came');
      } })),
      onClose: () => setTimeout(again) }); // Back: listen again
  }

  function listenKey(action) {
    if (action === 'left' || action === 'rw') jumpBy(-5000);
    else if (action === 'right' || action === 'ff') jumpBy(5000);
    else if (action === 'enter') { if (seekTarget != null) commitSeek(true); else if (started) heardLine(); }
    else if (action === 'playpause' || action === 'play' || action === 'pause') togglePause();
    else if (action === 'stop') exit();
    else if (action === 'back') {
      if (seekTarget != null) { clearTimeout(seekTimer); seekTarget = null; toggleClass(el, 'seeking', false); showOsd(); return true; }
      listen(false);
      openOptions();
      focusOption(startListening);
    }
    return true;
  }

  // Start/stop drawing a picture subtitle (PGS). Read from the file either
  // way: playing directly, or while Plex converts the sound (DTS, TrueHD),
  // where the times are the file's own as for a sidecar.
  function syncPicture() {
    if (!isPicture(subStream, media) || burned) {
      clearInterval(pictureTimer);
      pictureTimer = 0;
      pictureSubs.stop();
      return;
    }
    const server = srv();
    const sub = subStream;
    const open = sub.dvd ? async () => dvdSource(fromShare.dvd, sub.index) : sub.key
      ? () => fetch(server.url(sub.key)).then(r => {
        if (!r.ok) throw new Error('idx HTTP ' + r.status);
        return r.text();
      }).then(text => sidecarSource(text, wholeFileReader(server, sub.key + '.sub'), sub.languageTag || (sub.languageCode || '').slice(0, 2)))
      : () => embeddedSource(rangeReader(server, plainFile()), sub.index);
    const v = streamsOf(part, 1)[0];
    pictureSubs.load(sub, open, sub.dvd ? (fromShare.dvd.wide ? 16 / 9 : 4 / 3) : displayAspect() || (v && v.width && v.height ? v.width / v.height : 0));
    if (!pictureTimer) {
      pictureTimer = setInterval(() => {
        if (started) pictureSubs.show(base + player.time() - partStart - subDelay);
      }, 120);
    }
  }

  // The file has no index of the subtitle's packets: Plex burns it in.
  function pictureFailed(reason) {
    const stream = pictureSubs.stream || subStream;
    if (!alive || !stream) return;
    unreadable.add(stream.id);
    if (subStream !== stream) return;
    if (fromShare) {
      warn('share: picture subtitle can\'t be read', reason);
      subStream = null;
      syncPicture();
      note('That subtitle can\'t be read');
      return;
    }
    warn('picture subtitle needs burning in (' + reason + ')');
    clearInterval(pictureTimer);
    pictureTimer = 0;
    mode = decideMode();
    triedFallback = false;
    open(position).catch(e => failed(e.message));
  }

  // The next trailer, or the movie after the last (or now: all).
  function nextPreroll(all) {
    const i = all ? preroll.list.length : preroll.index + 1;
    const next = preroll.list[i];
    router.replace(next ? PlayerScreen(next, { offset: 0, preroll: Object.assign({}, preroll, { index: i }) })
      : PlayerScreen(preroll.feature, { offset: 0, mediaIndex: preroll.mediaIndex, afterTrailers: true }));
  }

  // A file share's video: its tracks, as Plex would have told of them.
  async function readShareTracks() {
    part.Stream = besideStreams(part.id, fromShare.subtitles).concat(fromShare.dvd ? dvdStreams(part.id, fromShare.dvd.list) : []);
    if (/^(mkv|webm)$/.test(media.container)) {
      try {
        const slow = new Promise((_, no) => setTimeout(() => no(new Error('slow')), 5000));
        part.Stream = part.Stream.concat(await Promise.race([mkvStreams(part.id, rangeReader(srv(), part.key)), slow]));
        part.known = true;
      } catch (e) { warn('share: the file\'s tracks can\'t be read', e.message); }
      const v = streamsOf(part, 1)[0];
      if (v) { media.videoCodec = v.codec; if (v.width > 1920) media.videoResolution = '4k'; }
    }
    // A TS with nothing but DTS: the TV won't list it, the share does.
    const sounds = fromShare.sounds ? await fromShare.sounds() : [];
    if (sounds.length && !sounds.some(s => DIRECT.audio[s.codec])) {
      part.Stream = part.Stream.concat(soundStreams(part.id, sounds));
      part.known = true;
    }
    pickShareTracks();
    if (convertible(audioStream)) await convertSound(audioStream);
    log('share tracks:', part.Stream.map(s => 'vas'[s.streamType - 1] + ':' + s.codec + (s.languageCode ? '/' + s.languageCode : '') + (s.key ? ' beside' : '')).join(' ') || 'none known');
  }
  // Its chapters: a DVD's came with it, others are in the file.
  function readShareChapters() {
    const got = fromShare.chapters.length ? Promise.resolve(fromShare.chapters) : fileChapters(media.container, rangeReader(srv(), plainFile()));
    got.then(list => {
      if (!alive || list.length < 2) return;
      log('share:', list.length, 'chapters');
      setChapters(list);
      markers = markersFor({ Chapter: list }); // named Intro or Credits, they can be skipped
      renderMarks();
      if (el.classList.contains('osd-on')) renderControls();
    }).catch(e => warn('share: chapters can\'t be read', e.message));
  }
  // A DTS track of a file share's MKV, had as AC-3 (js/shares.js converted): one at
  // a time, by another address for the file. → whether it can be.
  const convertible = s => !!(fromShare && fromShare.converted && s && s.codec === 'dca');
  async function convertSound(stream, wanted = () => true) {
    const url = await fromShare.converted(stream.index);
    if (!alive || !url || !wanted()) return false;
    streamsOf(part, 2).forEach(s => { if (s.converted) { s.converted = false; s.codec = 'dca'; } });
    stream.converted = true;
    stream.codec = 'ac3';
    part.key = url;
    return true;
  }
  let soundPick = 0;
  async function chooseConverted(stream) {
    const mine = ++soundPick;
    closePanel();
    if (!await convertSound(stream, () => mine === soundPick)) { if (alive && mine === soundPick) note('The TV can\'t play this sound (' + codecName(stream.codec) + ')'); return; }
    audioStream = stream;
    fromShare.choose({ audio: stream.languageCode });
    log('share: sound track', stream.displayTitle);
    open(position).catch(e => failed(e.message));
  }
  function pickShareTracks() {
    const c = fromShare.choice(), every = streamsOf(part, 2), heard = every.filter(s => DIRECT.audio[s.codec]);
    const audios = heard.length ? heard : every; // DTS and TrueHD only when there's nothing else
    audioStream = audios.find(s => c.audio && sameLang(s.languageCode, c.audio)) || audios.find(s => s.isDefault) || audios[0] || null;
    subStream = firstSubtitle(part.Stream, c.subtitle, pref('preferredLanguage'));
    subDelay = loadDelay();
  }
  // Once it's open: what the TV found, where the file itself didn't say.
  function takeTvTracks() {
    if (part.known) return;
    part.known = true;
    const had = subStream, list = player.described();
    if (list.length && !list.some(t => t.type === 'AUDIO')) note('The TV can\'t play this file\'s sound (most likely DTS)');
    part.Stream = part.Stream.concat(tvStreams(part.id, fromShare.dvd ? list.filter(t => t.type !== 'TEXT') : list, fromShare.audio)); // a DVD's subtitles are known already
    pickShareTracks();
    if (had) subStream = had;
    log('share tracks, from the TV:', JSON.stringify(list));
  }
  // The chosen ones. A text subtitle inside the file that the TV doesn't
  // list: Velox reads its lines from the file itself.
  function applyShareTracks() {
    if (applyTracks() || !inFile(subStream)) return;
    drawOwn(subStream);
  }
  // Starts once the lines are there, so after a syncSidecar called with it.
  function drawOwn(stream) {
    linesOf(stream).then(lines => {
      if (!alive || subStream !== stream) return;
      cueFor = stream;
      cueTrack = { cues: [], showing: ms => lines.showing(ms) };
      clearInterval(cueTimer);
      cueTimer = setInterval(() => { if (started && cueTrack) showCues(cueTrack.showing(fileTime() - subDelay)); }, 120);
      log('Velox draws', stream.displayTitle);
    }).catch(e => { warn('subtitle can\'t be read', e.message); note('That subtitle can\'t be read'); });
  }

  async function start() {
    steps = { at: Date.now(), list: [] };
    try {
      // A trailer from Plex's catalogue (a title not in the library): its
      // link as is, nothing asked of or reported to the server.
      if (initial.streamUrl) {
        media = { container: initial.container || 'hls', videoCodec: fromShare ? '' : 'h264', Part: [{ id: fromShare ? fromShare.id : 'link', key: initial.streamUrl, file: fromShare ? fromShare.file : undefined }] };
        part = media.Part[0];
        if (fromShare) await readShareTracks();
        if (!alive) return;
        partStart = 0;
        mode = 'link';
        renderTitles();
        position = Math.max(0, (offset || 0) - (fromShare ? Number(pref('resumeRewind')) * 1000 : 0));
        renderProgress(position);
        showOsd();
        await open(position);
        if (fromShare) readShareChapters();
        return;
      }
      // A movie from the start: Plex's Cinema Trailers (and the server's
      // pre-roll video) first.
      const count = pref('cinemaTrailers');
      if (!preroll && !afterTrailers && count > 0 && initial.type === 'movie' && offset === 0 && !queue.length) {
        const before = await srv().prerolls(initial.ratingKey, count).catch(e => { warn('prerolls failed', e); return []; });
        if (!alive) return;
        step('prerolls');
        if (before.length) {
          log('player: ' + before.length + ' before the movie');
          router.replace(PlayerScreen(before[0], { offset: 0, preroll: { list: before, index: 0, feature: initial, mediaIndex } }));
          return;
        }
      }
      const full = await srv().metadata(item.ratingKey, { markers: true, chapters: true, checkFiles: true });
      if (!alive) return;
      step('metadata');
      item = full;
      duration = item.duration || duration;
      markers = markersFor(item);
      renderMarks();
      fillFromIntroDb(item);
      setChapters(item.Chapter || []);
      loadQueue();
      // The chosen version applies to the first item only; later episodes play their first.
      const versions = item.Media || [];
      media = versions[item.ratingKey === initial.ratingKey ? Math.min(mediaIndex, versions.length - 1) : 0] || versions[0];
      // A file Plex still lists but that's gone (an old copy after Sonarr or
      // Radarr upgraded it, before Plex empties its trash): another version
      // that's there, else say so instead of a player error.
      const gone = m => (m.Part || []).some(p => p.exists === false || p.accessible === false);
      if (media && gone(media)) {
        const other = versions.find(m => m !== media && !gone(m));
        if (!other) throw new Error(MISSING_FILE);
        warn('player: version missing on the server, playing another', (media.Part[0] || {}).file);
        media = other;
      }
      part = media && media.Part && media.Part[0];
      if (!part) throw new Error('No playable media');
      partStart = 0;
      rewind = null;
      // Your audio and subtitles for the show or movie, else its library's rule.
      await applyTrackChoice(item, part).catch(e => warn('track choice failed', e));
      if (!alive) return;
      step('tracks');
      const audios = streamsOf(part, 2);
      audioStream = audios.find(s => s.selected) || audios[0] || null;
      subStream = streamsOf(part, 3).find(s => s.selected) || null;
      subDelay = loadDelay();
      renderTitles();
      mode = decideMode();
      if (offset == null) offset = item.viewOffset || 0;
      // Settings → Skipping and rewinding → Rewind when resuming; from the start stays 0.
      position = Math.max(0, offset - Number(pref('resumeRewind')) * 1000);
      renderProgress(position);
      showOsd();
      await open(position);
      if (store.get('playbackInfo', false)) setInfo(true);
    } catch (e) {
      failed(e.message || String(e));
    }
  }

  function failed(msg) {
    if (!alive) return;
    // A converted stream that didn't load (it can trip over its own restart
    // after a seek): stop that conversion and try once more, same spot.
    if (mode === 'hls' && !retriedHls && media) {
      warn('converted stream failed (' + msg + '), retrying once');
      retriedHls = true;
      stopSubStream();
      srv().stopTranscode(playSession).then(() => {
        if (alive) open(position).catch(e => failed(e.message));
      });
      return;
    }
    if (mode === 'direct' && !triedFallback && media) {
      // The file looked direct-playable but the TV choked: let Plex convert it.
      warn('direct play failed (' + msg + '), falling back to HLS');
      triedFallback = true;
      if (onTv && msg !== NOT_LISTED) notOnTv.add(dtsKey(onTv.stream)); // the sound was fine then
      mode = 'hls';
      open(position).catch(e => failed(e.message));
      return;
    }
    if (fromShare && !ownPlayer && media && /^(avi|mov|wmv|asf)$/.test(media.container) && !/CONNECTION|NETWORK/i.test(msg)) { useOwnPlayer(msg); return; }
    // A trailer before the film: on to the next, or the film.
    if (preroll) { warn('trailer failed', msg); nextPreroll(false); return; }
    error('playback failed', msg);
    clearInterval(timelineTimer);
    if (reported) report('stopped');
    rest(true);
    toggleClass(spinner, 'on', false);
    errorEl.classList.remove('hidden');
    if (msg !== MISSING_FILE && initial.fromShare) { sayWhy(msg); return; }
    setText(errorEl, msg === MISSING_FILE ? msg : 'Playback failed: ' + msg);
  }
  // A file share's video that won't play: names the kind of video it is, when
  // that may be why. It can fail more than once; it's looked up once.
  let whyKnown = null;
  function sayWhy(msg) {
    const file = 'The TV couldn\'t play this ' + String(initial.container || '').toUpperCase() + ' file';
    if (!whyKnown) setText(errorEl, file);
    const slow = /too slow/.test(msg);
    if (whyKnown || /CONNECTION|NETWORK/i.test(msg)) return;
    whyKnown = videoKind(rangeReader(srv(), plainFile())).then(kind => {
      if (!alive || !kind) return;
      log('share: the video is', kind.name);
      setText(errorEl, slow ? 'This TV is too slow for this kind of video (' + kind.name + ')' : kind.old ? 'The TV can\'t play this kind of video (' + kind.name + ')' : file + ' (' + kind.name + ')');
    }).catch(e => warn('share: can\'t tell the kind of video', e.message));
  }

  // --- Controls ---------------------------------------------------------

  // Settings → Skipping and rewinding → Rewind after a pause: how far to go back now. Not
  // after a short pause, nor when it was moved meanwhile.
  let pausedAt = { when: 0, position: 0 };
  function pauseRewind() {
    const back = Number(pref('pauseRewind')) * 1000;
    return back && !preroll && position > 0 && seekTarget == null && Date.now() - pausedAt.when > 10000
      && Math.abs(position - pausedAt.position) < 1500 ? Math.min(back, position) : 0;
  }

  let afterOpen = ''; // a paused video opening at a new place: 'stay', or 'play' once OK or Play is pressed
  function togglePause() {
    if (!started) { if (afterOpen) afterOpen = 'play'; return; }
    if (paused) {
      const back = pauseRewind();
      paused = false;
      if (!back || mode !== 'hls') player.play(); // a converted stream opens again at the new spot
      if (back) {
        log('back ' + back + 'ms after a pause');
        seekTarget = position - back;
        commitSeek(true);
      }
      focusCast(-1);
      showOsd();
    } else {
      player.pause();
      paused = true;
      pausedAt = { when: Date.now(), position };
      showOsd(true);
    }
    toggleClass(el, 'paused', paused);
    renderControls();
    drawCountdown();
    report(paused ? 'paused' : 'playing');
  }

  // No later than just before the end, where the length is known.
  const inside = ms => Math.max(0, duration > 0 ? Math.min(duration - 3000, ms) : ms);
  function seekBy(dir) {
    if (!started) return;
    const now = Date.now();
    seekCount = now - lastSeekAt < 700 ? seekCount + 1 : 0;
    lastSeekAt = now;
    const step = seekCount < 3 ? 10000 : seekCount < 8 ? 30000 : seekCount < 16 ? 60000 : 180000;
    const from = seekTarget == null ? position : seekTarget;
    seekTarget = inside(from + dir * step);
    previewAt(seekTarget);
    toggleClass(el, 'seeking', true);
    setText(seekLabel, seekText(seekTarget));
    renderProgress(seekTarget);
    showOsd(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => commitSeek(), SEEK_COMMIT_MS);
  }

  // Preview frame over the knob while scrubbing, from the server's preview
  // thumbnails (Plex: "Generate video preview thumbnails"); one still per
  // request, fetched once the scrubbing pauses briefly.
  let thumbTimer = 0;
  function previewAt(ms) {
    const p = part && partAt(ms);
    if (!p || p.indexes !== 'sd' || mode === 'link') return;
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => {
      toggleClass(seekThumb, 'on', false);
      seekThumb.src = srv().url('/library/parts/' + p.id + '/indexes/sd/' + Math.floor(ms - partStartOf(p)));
    }, 120);
  }

  // The skip controls: same deferred commit as arrow seeking, so
  // repeated presses add up before the (slow) seek happens.
  function jumpBy(ms) {
    if (!started) return;
    const from = seekTarget == null ? position : seekTarget;
    seekTarget = inside(from + ms);
    previewAt(seekTarget);
    toggleClass(el, 'seeking', true);
    setText(seekLabel, seekText(seekTarget));
    renderProgress(seekTarget);
    showOsd(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(commitSeek, SEEK_COMMIT_MS);
  }

  // --- Subtitles after rewinding (Settings → Playback → Subtitles) --------
  // With subtitles off, a rewind shows them in the language being heard (else
  // the preferred one) until the video is back where it was, as in Apple's
  // player: a text file beside the video, or a text track inside a file
  // playing directly (a converted stream would have to restart for it).
  let rewind = null; // { until }
  function rewindSubs(until) {
    if (rewind) { rewind.until = Math.max(rewind.until, until); return; }
    if (!pref('rewindSubs') || subStream || !part) return;
    const audio = playedAudio() || audioStream;
    const lang = (audio && audio.languageCode) || pref('preferredLanguage');
    const subs = streamsOf(part, 3).filter(s => sameLang(s.languageCode, lang) && !isForced(s));
    const pick = subs.find(isSidecarText) || (mode === 'direct' || fromShare ? subs.find(isEmbeddedText) : null);
    if (!pick) return;
    rewind = { until };
    subStream = pick;
    restoreDelay();
    if (isSidecarText(pick)) syncSidecar(); else if (fromShare) applyShareTracks(); else if (!applyTracks()) drawHere();
    log('subtitles after rewinding', pick.displayTitle, 'until', until);
  }
  // Back where the rewind started (or a track picked meanwhile): off again.
  function endRewindSubs(keep) {
    if (!rewind) return;
    rewind = null;
    if (keep) return;
    subStream = null;
    syncSidecar();
    if (mode === 'direct' || fromShare) applyTracks();
  }

  // quiet: Velox's own little rewind, so no subtitles for it. A paused video stays
  // paused at the new place unless play: OK or Play went there.
  async function commitSeek(quiet, play = quiet) {
    clearTimeout(seekTimer);
    if (seekTarget == null) return;
    const target = seekTarget;
    seekTarget = null;
    const from = position;
    const wasPaused = paused;
    if (!quiet && target < position - 1000) rewindSubs(position);
    toggleClass(el, 'seeking', false);
    showOsd();
    position = target;
    try {
      if ((mode === 'direct' || mode === 'link') && partAt(target) === part) {
        toggleClass(spinner, 'on', true);
        await player.seek(target - partStart);
        toggleClass(spinner, 'on', false);
        if (paused && wasPaused && play) togglePause();
        else if (paused) stayed(target);
      } else {
        afterOpen = wasPaused && !play ? 'stay' : '';
        await open(target);
        if (afterOpen === 'stay' && alive && started && !paused) { togglePause(); stayed(target); } // it opens playing
        if (started) afterOpen = '';
      }
    } catch (e) {
      if (!alive) return;
      afterOpen = '';
      warn('seek failed, reopening', e.message);
      open(fromShare && !duration ? from : target).catch(err => failed(err.message));
    }
  }

  // Paused there: no little rewind to before it when it plays on.
  function stayed(at) {
    pausedAt = { when: Date.now(), position: at };
    renderProgress(at);
    showOsd(true);
    report('paused');
  }

  // --- Chapters ----------------------------------------------------------
  // From the file's chapter list (the server's chapter thumbnails, when it
  // made them). The strip opens on the current chapter; OK jumps there.

  function setChapters(list) {
    chapters = list.length > 1 ? list : [];
    CONTROLS[CHAPTERS_CTL].hidden = !chapters.length;
    toggleClass(ctlEls[CHAPTERS_CTL], 'hidden', !chapters.length);
    toggleClass(chapterStrip, 'plain', !chapters.some(c => c.thumb)); // names only
    ticks.innerHTML = '';
    if (!duration) return;
    chapters.slice(1).forEach(c => {
      const t = h('i', '', ticks);
      t.style.left = Math.round(c.startTimeOffset / duration * (W - 192)) + 'px';
    });
  }

  function chapterAt(ms) {
    let i = 0;
    chapters.forEach((c, k) => { if (ms >= c.startTimeOffset) i = k; });
    return i;
  }

  function chapterName(c, i) {
    return c.tag || 'Chapter ' + (i + 1);
  }

  // While seeking: the time, and the chapter it's in when the file has chapters.
  function seekText(ms) {
    if (!chapters.length) return clock(ms, long());
    const i = chapterAt(ms);
    return clock(ms, long()) + '  ·  ' + chapterName(chapters[i], i);
  }

  // The skippable parts on the seek bar, with what they are on them.
  const MARK_NAMES = { intro: 'Intro', credits: 'Credits', recap: 'Recap', commercial: 'Ad' };
  function renderMarks() {
    marks.innerHTML = '';
    if (!duration) return;
    const w = W - 192;
    // Labels over their stretch; one that would run into the label before it
    // (a recap straight before the intro) joins that one: "Recap · Intro".
    const CHAR = 10; // about one letter of the 18 px label
    let last = null;
    markers.forEach(m => {
      const from = Math.max(0, m.startTimeOffset) / duration;
      const to = Math.min(duration, m.endTimeOffset) / duration;
      if (!(to > from)) return;
      const s = h('i', 'mark-' + m.type, marks);
      const left = Math.round(from * w);
      s.style.left = left + 'px';
      s.style.width = Math.max(4, Math.round((to - from) * w)) + 'px';
      const name = MARK_NAMES[m.type] || '';
      if (!name || (to - from) * w <= 36) return;
      if (last && left < last.end + 12) {
        if (last.el.textContent.indexOf(name) === -1) last.el.textContent += ' \u00b7 ' + name;
        last.end = last.left + last.el.textContent.length * CHAR;
        return;
      }
      const label = h('span', '', s);
      label.textContent = name;
      last = { el: label, left, end: left + name.length * CHAR };
    });
  }

  function openChapters() {
    if (!chapters.length) return;
    if (!chapterTiles.length) {
      chapterTiles = chapters.map((c, i) => {
        const t = h('div', 'chapter', chapterTrack);
        const img = h('img', '', t);
        img.alt = '';
        if (c.thumb) img.src = srv().image(c.thumb, 352, 198);
        h('div', 'chapter-name', t).textContent = chapterName(c, i);
        h('div', 'chapter-time', t).textContent = clock(c.startTimeOffset, long());
        return t;
      });
    }
    chapterIndex = chapterAt(seekTarget == null ? position : seekTarget);
    renderChapters();
    chapterStrip.classList.remove('hidden');
    toggleClass(el, 'strip-on', true);
    hideOsd();
  }

  const CHAPTER_STEP = 376; // tile width + gap
  function renderChapters() {
    chapterTiles.forEach((t, i) => toggleClass(t, 'focus', i === chapterIndex));
    // Keep the focused tile in view, starting to scroll from the third.
    const shift = Math.max(0, Math.min(chapterIndex - 2, chapters.length - 5)) * CHAPTER_STEP;
    setTransform(chapterTrack, 'translateX(' + -shift + 'px)');
  }

  function closeChapters() {
    chapterStrip.classList.add('hidden');
    toggleClass(el, 'strip-on', !queueStrip.classList.contains('hidden'));
  }

  function chapterKey(action) {
    switch (action) {
      case 'left': case 'right':
        chapterIndex = Math.max(0, Math.min(chapters.length - 1, chapterIndex + (action === 'left' ? -1 : 1)));
        renderChapters();
        return true;
      case 'enter':
        closeChapters();
        goToChapter(chapterIndex, true);
        return true;
      case 'back': case 'up': closeChapters(); backToButton(CHAPTERS_CTL); return true;
    }
    return true;
  }

  function goToChapter(i, play) {
    if (!started || !chapters[i]) return;
    seekTarget = inside(chapters[i].startTimeOffset);
    toggleClass(el, 'seeking', true);
    setText(seekLabel, seekText(seekTarget));
    renderProgress(seekTarget);
    showOsd(true);
    clearTimeout(seekTimer);
    seekTimer = setTimeout(() => commitSeek(false, play), SEEK_COMMIT_MS);
  }

  // --- Play queue --------------------------------------------------------
  // What comes after this video: the shuffle or playlist queue, or the rest
  // of the season (then the next season's first). OK plays that one, and the
  // queue goes on from there.
  let upcoming = [];
  let queueTiles = [];
  let queueIndex = 0;

  let queueLoads = 0;

  async function loadQueue() {
    const mine = ++queueLoads;
    fillRepeat();
    try {
      if (queue.length) upcoming = queue.slice(0, 30);
      else if (item.type === 'episode') {
        const eps = await srv().children(item.parentRatingKey);
        const i = eps.findIndex(e => e.ratingKey === item.ratingKey);
        upcoming = i >= 0 ? eps.slice(i + 1, i + 31) : [];
        if (!upcoming.length) { const n = await loadNext(); upcoming = n ? [n] : []; }
      }
    } catch (e) { if (mine === queueLoads) upcoming = []; }
    if (!alive || mine !== queueLoads) return;
    queueTiles = [];
    queueTrack.innerHTML = '';
    CONTROLS[QUEUE_CTL].hidden = !upcoming.length;
    toggleClass(ctlEls[QUEUE_CTL], 'hidden', !upcoming.length);
  }

  // The picture of what comes next, in pictures w × ht: [its img, the item].
  // A season whose episodes all share one gets the right ones, straight away
  // when known, else once found (plex/stills.js).
  function drawNext(pairs, w, ht) {
    const items = pairs.map(p => p[1]);
    const draw = () => pairs.forEach(([img, it]) => {
      const ep = it.type === 'episode';
      const art = ep ? it.thumb : it.art || it.thumb;
      toggleClass(img, 'hidden', !!it.ready); // a file share's has no picture
      const src = art ? srv().image(art, w, ht, ep && spoilerPicture(it) ? spoilerBlur(w) : undefined) : '';
      if (src && img.getAttribute('src') !== src) img.src = src;
    });
    useKnownStills(items);
    draw();
    lookForStills(items).then(found => { if (found && alive && useKnownStills(items)) draw(); });
  }

  function openQueue() {
    if (!upcoming.length) return;
    if (!queueTiles.length) {
      const pairs = [];
      queueTiles = upcoming.map(it => {
        const t = h('div', 'chapter', queueTrack);
        const img = h('img', '', t);
        img.alt = '';
        const ep = it.type === 'episode';
        pairs.push([img, it]);
        h('div', 'chapter-name', t).textContent = ep ? episodeLabel(it) + '  ' + episodeTitle(it) : it.title;
        h('div', 'chapter-time', t).textContent = ep ? it.grandparentTitle || '' : String(it.year || '');
        return t;
      });
      drawNext(pairs, 352, 198);
    }
    queueIndex = 0;
    renderQueue();
    queueStrip.classList.remove('hidden');
    toggleClass(el, 'strip-on', true);
    hideOsd();
  }

  function renderQueue() {
    queueTiles.forEach((t, i) => toggleClass(t, 'focus', i === queueIndex));
    const shift = Math.max(0, Math.min(queueIndex - 2, upcoming.length - 5)) * CHAPTER_STEP;
    setTransform(queueTrack, 'translateX(' + -shift + 'px)');
  }

  function closeQueue() {
    queueStrip.classList.add('hidden');
    toggleClass(el, 'strip-on', !chapterStrip.classList.contains('hidden'));
  }

  function queueKey(action) {
    switch (action) {
      case 'left': case 'right':
        queueIndex = Math.max(0, Math.min(upcoming.length - 1, queueIndex + (action === 'left' ? -1 : 1)));
        renderQueue();
        return true;
      case 'enter': {
        closeQueue();
        const pick = upcoming[queueIndex];
        // From the queue: the rest of it after the pick. From the season:
        // the next episode is found again from wherever the pick is.
        const at = queue.indexOf(pick);
        const rest = queue.length ? queue.slice(at + 1) : [];
        stepList();
        if (rep.listed && at > 0) rep.played = rep.played.concat(queue.slice(0, at)); // jumped over: round again with Repeat
        goTo(pick, { offset: pick.viewOffset || 0, queue: rest, repeat: rep });
        return true;
      }
      case 'back': case 'up': closeQueue(); backToButton(QUEUE_CTL); return true;
    }
    return true;
  }

  // CH▲/CH▼: next chapter, or back to this chapter's start (the one before
  // when already within its first few seconds).
  function stepChapter(dir) {
    if (!chapters.length) return;
    const at = seekTarget == null ? position : seekTarget;
    let i = chapterAt(at);
    if (dir > 0) i++;
    else if (at - chapters[i].startTimeOffset < 5000) i--;
    goToChapter(Math.max(0, Math.min(chapters.length - 1, i)));
  }

  // --- Skip intro / credits ---------------------------------------------

  const INTRO_MAX = 300000; // a chapter longer than this isn't just an intro or recap
  // The server's intro and credits markers, plus (Settings → Playback →
  // Chapter markers) chapters whose names match the intro / recap / credits patterns:
  // when the server has none of that kind, or always.
  function markersFor(it) {
    const want = type => markerMode(type) !== 'off';
    const list = (it.Marker || []).filter(m => MARKER_PREFS[m.type] && want(m.type));
    const mode = pref('chapterMarkers');
    const chs = it.Chapter || [];
    if (mode === 'off' || chs.length < 2) return list;
    const used = new Set(); // "Opening Credits" matches both: it counts as the intro
    ['intro', 'recap', 'credits'].forEach(type => {
      if (!want(type) || (mode === 'missing' && list.some(m => m.type === type))) return;
      let re;
      try { re = new RegExp(pref(type + 'Pattern'), 'i'); } catch (e) { return; }
      chs.forEach((c, i) => {
        if (used.has(i) || !re.test((c.tag || '').trim())) return;
        used.add(i);
        const end = c.endTimeOffset || (chs[i + 1] && chs[i + 1].startTimeOffset) || duration;
        // With no chapter for what comes after it, an "Intro" lasts until the credits: where it ends isn't known.
        if (type !== 'credits' && end - c.startTimeOffset > Math.min(INTRO_MAX, duration / 2 || INTRO_MAX)) return;
        if (end > c.startTimeOffset) list.push({ type, startTimeOffset: c.startTimeOffset, endTimeOffset: end, fromChapter: true });
      });
    });
    return list.sort((a, b) => a.startTimeOffset - b.startTimeOffset);
  }

  // Settings → Playback → Fill in from IntroDB: for the marker types Plex
  // (and the chapter names) had nothing for.
  function fillFromIntroDb(it) {
    if (!pref('introDb') || it.type !== 'episode') return;
    const want = type => markerMode(type) !== 'off';
    const missing = ['intro', 'recap', 'credits'].filter(t => want(t) && !markers.some(m => m.type === t));
    if (!missing.length) return;
    introDbMarkers(it).then(list => {
      if (!alive || item.ratingKey !== it.ratingKey) return;
      const add = list.filter(m => missing.indexOf(m.type) !== -1);
      if (!add.length) return;
      log('IntroDB markers', add.map(m => m.type + ' ' + clock(m.startTimeOffset)).join(', '));
      markers = markers.concat(add).sort((a, b) => a.startTimeOffset - b.startTimeOffset);
      renderMarks();
      skipFor = undefined; // re-evaluate the Skip button now
      updateSkip(position);
    });
  }

  function updateSkip(ms) {
    tellEvent();
    fillRepeat();
    // The final credits bring up the up-next card instead of Skip Credits
    // (unless credits are auto-skipped, or there's nothing next). Without a
    // credits mark (Plex often has none), the card comes up UPNEXT_LEAD
    // before the end rather than only once the video has ended.
    const fc = markers.find(x => x.type === 'credits' && x.endTimeOffset >= duration - 60000);
    const from = fc ? (markerMode('credits') === 'auto' ? Infinity : fc.startTimeOffset)
      : duration > 2 * UPNEXT_LEAD ? duration - UPNEXT_LEAD : Infinity;
    const inFinal = ms >= from && (item.type === 'episode' || queue.length > 0) && !noNext && !repeatsThis();
    if (inFinal && upnextState === 'none' && !upnextDismissed) showUpnext(false, !fc);
    else if (!inFinal && upnextState === 'credits') hideUpnext();
    let m = markers.find(x => !x.dismissed && ms >= x.startTimeOffset && ms < x.endTimeOffset - 1000) || null;
    if (m === fc && inFinal) m = null;
    if (m === skipFor) return;
    skipFor = m;
    renderControls();
    toggleClass(skipBtn, 'hidden', !m);
    if (m) setText(skipBtn, SKIP_LABELS[m.type]);
    if (m && markerMode(m.type) === 'auto') skip();
  }

  function skip() {
    const m = skipFor;
    m.dismissed = true;
    updateSkip(position);
    // The final credits: straight to the next episode (or its card, when
    // autoplay is off or the credits were skipped by hand).
    if (m.type === 'credits' && (item.type === 'episode' || queue.length || repeatsThis()) && m.endTimeOffset >= duration - 60000) {
      if (repeatsThis()) {
        finished();
      } else if (markerMode('credits') === 'auto' && pref('autoplay') && !isAsleep()) {
        loadNext().then(next => {
          if (!alive) return;
          nextItem = next;
          if (next) { countAutoplay(); playNext(); } else finished();
        });
      } else {
        finished();
      }
      return;
    }
    seekTarget = inside(m.endTimeOffset);
    commitSeek(false, true);
  }

  // --- Audio / subtitle picker and options ------------------------------
  // Two columns: audio and subtitles, or in search mode language and results.
  // Options (quality, subtitle look and sync) is its own one-column overlay.

  let panelMode = 'tracks';
  let panelCol = 0;
  let panelIndex = [0, 0];
  let panelLists = [[], []];
  let panelHeads = [];
  let searchToken = 0;

  function openPanel(col) {
    const audios = streamsOf(part, 2);
    const texts = streamsOf(part, 3);
    panelMode = 'tracks';
    searchToken++;
    panelHeads = [{ name: 'Audio', icon: icons.audio }, { name: 'Subtitles', icon: icons.subtitles }];
    panelLists = [
      audios.map(s => Object.assign({ label: s.displayTitle || s.language || 'Track', stream: s, on: s === audioStream },
        !fromShare || convertible(s) ? {} : s.converted ? { label: (s.displayTitle || 'Track') + ' · converted' }
          : DIRECT.audio[s.codec] ? {} : { label: (s.displayTitle || 'Track') + ' · not on this TV', status: true })),
      [{ label: 'Off', stream: null, on: !subStream }]
        .concat(texts.map(s => ({ label: subtitleLabel(s), stream: s, on: s === subStream })))
        .concat(initial.streamUrl ? [] : [{ label: 'Search subtitles…', search: true }]), // Plex's search
    ];
    panelIndex = panelLists.map(l => Math.max(0, l.findIndex(x => x.on)));
    panelCol = col || 0;
    showPanel();
  }

  function openOptions() {
    panelMode = 'options';
    searchToken++;
    panelHeads = [{ name: 'Options', icon: icons.gear }];
    panelLists = [optionRows()];
    panelIndex = [1];
    panelCol = 0;
    showPanel();
  }

  // Options again, on the row that does this.
  function focusOption(pick) {
    panelIndex[0] = Math.max(1, panelLists[0].findIndex(r => r.pick === pick));
    renderPanel();
  }

  function refreshOptions() {
    if (panelMode !== 'options' || panel.classList.contains('hidden')) return;
    panelLists[0] = optionRows();
    renderPanel();
  }

  function showPanel() {
    renderPanel();
    panel.classList.remove('hidden');
    // Subtitles move into the space left of the panel.
    toggleClass(el, 'side-on', true);
    toggleClass(el, 'side-wide', panelMode !== 'options');
    hideOsd();
  }

  // Options: quality, subtitle look and sync. OK changes the value in place
  // (the overlay stays open so the effect is visible).
  // Label on the left, value on the right; ◀ ▶ change it either way and OK
  // steps forward (Sync: ◀ earlier, ▶ later, OK resets). Headings split
  // playback from the subtitle look.
  function optionRows() {
    const sub = (label, value, step) => ({ label, value, step });
    return [
      { heading: 'Playback' },
      ...(initial.streamUrl ? [] : [ // Plex converts nothing here, and knows nothing of the file
        { label: 'Quality', value: limitNow().label, pick: pickQuality },
        { label: 'File info', value: '', pick: () => showFileInfo(item) },
      ]),
      { label: 'Playback info', value: store.get('playbackInfo', false) ? 'On' : 'Off', step: () => setInfo(!store.get('playbackInfo', false)) },
      // Fit / Stretch, saved as the default too (Settings → Playback → Display).
      { label: 'Sleep timer', value: sleepLabel(), step: dir => setSleep((sleep.step + dir + SLEEP_STEPS.length) % SLEEP_STEPS.length) },
      // Original / 5.1 / Stereo: reopens at the same spot (saved as the default too).
      ...(initial.streamUrl ? [] : [{ label: 'Audio channels', value: AUDIO_CHANNELS[pref('audioChannels')] || 'Original', step: dir => setChannels(dir) }]),
      { label: 'Display', value: pref('displayMode') === 'stretch' ? 'Stretch' : 'Fit',
        step: () => { setPref('displayMode', pref('displayMode') === 'stretch' ? 'fit' : 'stretch'); player.setDisplay(pref('displayMode')); applySubStyle(); } },
      ...(fromShare && fromShare.louder ? [{ label: 'Volume boost', value: boostText(), step: stepBoost }] : []),
      ...(trakt.connected() && !fromShare && !preroll && (item.type === 'movie' || item.type === 'episode')
        ? [{ label: 'Trakt logging', value: trakt.muted() ? 'Muted' : 'On', step: () => trakt.setMuted(!trakt.muted()) }] : []),
      { heading: 'Subtitles' },
      { label: 'Subtitle look', value: lookSummary(), pick: openLook },
    ].concat(!subStream ? [] : [
      Object.assign(sub('Sync', syncLabel(), dir => setDelay(subDelay + dir * SYNC_STEP)), { reset: () => setDelay(0) }),
    ], canHear() ? [{ label: 'Sync to a line you hear', value: '', pick: startListening }] : [],
    subStream && item.type === 'episode' && item.grandparentRatingKey && (subDelay || delayByShow()) ? [
      sub('Same for the whole show', delayByShow() ? 'On' : 'Off', () => setDelay(subDelay, !delayByShow())),
    ] : [], secondRows());
  }

  // A file share's quiet file, louder (js/shares.js): the file is opened again
  // where it was, once you've stopped changing it.
  const BOOSTS = [0, 2, 4, 6, 8, 10, 12]; // steps of 1.5 dB
  let boostTimer = 0;
  const boostText = () => { const n = fromShare.louder.now(); return n ? '+' + n * 1.5 + ' dB' : 'Off'; };
  function stepBoost(dir) {
    fromShare.louder.set(BOOSTS[roundStep(Math.max(0, BOOSTS.indexOf(fromShare.louder.now())), BOOSTS.length, dir)]);
    clearTimeout(boostTimer);
    boostTimer = setTimeout(() => {
      const url = fromShare.louder.url();
      if (!alive || !started || part.key === url) return;
      part.key = url;
      log('share: volume boost', boostText());
      open(position).catch(e => failed(e.message));
    }, 900);
  }

  function secondRows() {
    if (!secondChoices().length) return [];
    const s = second && second.stream;
    const change = (key, map) => dir => {
      const keys = Object.keys(map), i = Math.max(0, keys.indexOf(String(pref(key))));
      setPref(key, keys[(i + dir + keys.length) % keys.length]);
      applySubStyle();
    };
    const moveSecond = ms => { secondDelay = ms; saveDelay(ms, delayByShow(s), s); };
    return [{ label: 'Second subtitle', value: !s ? 'Off' : second.failed ? 'Can\'t be read' : s.language || subtitleLabel(s), pick: chooseSecond }]
      .concat(!s || second.failed ? [] : [
        ...(mustPart() ? [] : [{ label: 'Second one\'s place', value: pref('secondApart') ? 'Other side' : 'Under the first',
          step: () => { setPref('secondApart', !pref('secondApart')); if (secondShown) secondLines.show(secondShown); } }]),
        { label: 'Second one\'s colour', value: SECOND_COLOURS[pref('secondColour')] || SECOND_COLOURS.same, step: change('secondColour', SECOND_COLOURS) },
        { label: 'Second one\'s size', value: SECOND_SIZES[pref('secondSize')] || SECOND_SIZES[75], step: change('secondSize', SECOND_SIZES) },
        { label: 'Second one\'s sync', value: syncLabel(secondDelay), step: dir => moveSecond(secondDelay + dir * SYNC_STEP), reset: () => moveSecond(0) },
      ]);
  }

  // Options → Subtitle look: the editor over the paused video. Back returns
  // to Options, and to playing if it was.
  const SAMPLE = 'Subtitles will look like this,\nhere and in the player';
  function openLook() {
    const resume = !paused && started;
    if (resume) togglePause();
    hideOsd();
    panel.classList.add('hidden');
    toggleClass(el, 'side-on', false);
    toggleClass(el, 'looking', true); // no pause badge over the picture
    const note = burned ? 'Plex draws this subtitle into the picture, so the look doesn’t show on it.'
      : pictureSubs.stream ? 'This subtitle is made of pictures: only Brightness changes it.' : '';
    editor = { resume, panel: SubEditorPanel({ container: el, note, onChange: applySubStyle, onClose: () => {
      closeLook();
      openOptions();
      focusOption(openLook);
    } }) };
    showCues(shownCues);
  }

  function closeLook() {
    if (!editor) return;
    const { resume, panel: p } = editor;
    editor = null;
    p.destroy();
    toggleClass(el, 'looking', false);
    if (shownCues.length === 1 && shownCues[0].text === SAMPLE) { shownCues = []; firstLines.show([], true); }
    if (resume && paused && started) {
      pausedAt.when = Date.now(); // not a pause to rewind after
      togglePause();
      hideOsd();
    }
  }

  // --- Stream tags (Settings → Stream tags): what plays, under the title.
  // Converting, the server's session says what each stream became; asked at
  // most every 5 s while the controls show.
  const VCODECS = { hevc: 'HEVC', h264: 'H.264', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2', mpeg4: 'MPEG-4', vc1: 'VC-1' };
  const ACODECS = { eac3: 'Dolby Digital+', ac3: 'Dolby Digital', truehd: 'TrueHD', dca: 'DTS', dts: 'DTS', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', pcm: 'PCM', vorbis: 'Vorbis' };
  const resName = h => (!h ? '' : h >= 1600 ? '4K' : h >= 900 ? '1080p' : h >= 650 ? '720p' : 'SD');
  const chName = n => ({ 1: 'Mono', 2: 'Stereo', 6: '5.1', 7: '6.1', 8: '7.1' }[n] || (n ? n + ' ch' : ''));
  const vName = (codec, height, extra) => [resName(height), VCODECS[codec] || String(codec || '').toUpperCase(), extra].filter(Boolean).join(' · ');
  const aName = a => {
    if (!a) return '';
    const codec = a.codec === 'dca' && /ma|hd/i.test(a.profile || '') ? 'DTS-HD MA' : ACODECS[a.codec] || String(a.codec || '').toUpperCase();
    const atmos = /atmos/i.test((a.displayTitle || '') + ' ' + (a.extendedDisplayTitle || '')) ? ' Atmos' : '';
    return codec + atmos + ' ' + chName(a.channels);
  };
  let tagSession = null;
  let tagAt = 0;
  let tagTimer = null;

  async function renderTags() {
    const on = pref('streamTags') && media && part;
    toggleClass(osdTags, 'hidden', !on);
    if (!on) return;
    const v = streamsOf(part, 1)[0] || {};
    const hdr = v.DOVIPresent ? 'Dolby Vision' : /pq|hlg|smpte2084/i.test(v.colorTrc || '') ? 'HDR' : '';
    const fileVideo = vName(v.codec || media.videoCodec, v.height || media.height, hdr);
    let video = { text: fileVideo };
    let audio = { text: aName(mode === 'direct' ? playedAudio() : audioStream) };
    if (onTv && isOnTv(audioStream)) audio = { text: aName({ codec: 'ac3', channels: onTv.channels }), conv: aName(audioStream) };
    if (mode === 'hls') {
      if (Date.now() - tagAt > 5000) {
        tagAt = Date.now();
        const mc = await srv().get('/transcode/sessions').catch(() => ({}));
        tagSession = (mc.TranscodeSession || []).find(s => s.key && s.key.indexOf(playSession) !== -1) || null;
        if (!alive) return;
        // Just started, Plex may not list it yet: again soon, or the tags go on naming the file's own.
        clearTimeout(tagTimer);
        if (!tagSession) tagTimer = setTimeout(() => { tagAt = 0; if (alive && mode === 'hls' && el.classList.contains('osd-on')) renderTags(); }, 1500);
      }
      const t = tagSession;
      // The session may not say the new size: the quality it was asked for, no bigger than the file.
      const asked = +String(limitNow().resolution || '').split('x')[1] || 0;
      const height = t && (+t.height || Math.min(asked || Infinity, v.height || media.height || Infinity));
      if (t && t.videoDecision === 'transcode') video = { text: vName(t.videoCodec, isFinite(height) ? height : 0, ''), conv: fileVideo };
      if (t && t.audioDecision === 'transcode') {
        audio = { text: aName({ codec: t.audioCodec, channels: t.audioChannels }), conv: aName(audioStream) };
      }
    }
    osdTags.innerHTML = '';
    [video, audio].forEach(x => {
      if (!x.text) return;
      const tag = h('span', 'osd-tag' + (x.conv ? ' conv' : ''), osdTags);
      tag.textContent = x.text + (x.conv ? '  ·  converted from ' + x.conv : '');
    });
  }

  // --- Playback info: what's actually playing (direct or converted, codecs,
  // resolution, bitrate), with the server's decisions while it converts.

  function setInfo(on) {
    store.set('playbackInfo', on);
    toggleClass(infoEl, 'hidden', !on);
    clearInterval(infoTimer);
    if (on) { renderInfo(); infoTimer = setInterval(renderInfo, 3000); }
  }

  const kbps = n => (n >= 1000 ? (n / 1000).toFixed(1) + ' Mbps' : n + ' kbps');

  async function renderInfo() {
    if (!media || !part) return;
    const v = streamsOf(part, 1)[0] || {};
    const lines = [];
    const add = (k, val) => { if (val) lines.push([k, val]); };
    add('Playback', mode === 'direct' ? 'Direct play' : 'Converted by Plex');
    add('File', [media.container && media.container.toUpperCase(), media.bitrate && kbps(media.bitrate)].filter(Boolean).join('  ·  '));
    add('Video', [String(v.codec || media.videoCodec || '').toUpperCase(), v.width && v.height ? v.width + '×' + v.height : '',
      v.frameRate ? Math.round(v.frameRate * 100) / 100 + ' fps' : '', v.DOVIPresent ? 'Dolby Vision' : /pq|hlg|smpte2084/i.test(v.colorTrc || '') ? 'HDR' : ''].filter(Boolean).join('  ·  '));
    const audio = mode === 'direct' ? playedAudio() : audioStream;
    add('Audio', audio ? [audio.displayTitle || audio.codec, audio.language].filter(Boolean).join('  ·  ') +
      (isOnTv(audio) ? '  (made Dolby Digital by the TV)' : audio !== audioStream ? '  (TV can\'t play ' + String(audioStream.codec).toUpperCase() + ')' : '') : 'None');
    add('Subtitles', subStream ? subtitleLabel(subStream) : 'Off');
    add('Quality', limitNow().label);
    add('Server', { local: 'Your network', remote: 'Remote', relay: 'Plex relay' }[connectionKind(srv().uri)]);
    if (mode === 'hls') {
      try {
        const mc = await srv().get('/transcode/sessions');
        const t = (mc.TranscodeSession || []).find(s => s.key && s.key.indexOf(playSession) !== -1);
        if (t) {
          add('Video stream', (t.videoDecision === 'copy' ? 'Copied' : 'Converted') + (t.videoCodec ? ' to ' + t.videoCodec.toUpperCase() : '') + (t.width ? '  ·  ' + t.width + '×' + t.height : ''));
          add('Audio stream', (t.audioDecision === 'copy' ? 'Copied' : 'Converted') + (t.audioCodec ? ' to ' + t.audioCodec.toUpperCase() : '') + (t.audioChannels ? '  ·  ' + t.audioChannels + ' ch' : ''));
          add('Server speed', t.speed ? Number(t.speed).toFixed(1) + '× real time' + (t.throttled ? ' (ahead, resting)' : '') : '');
        }
      } catch (e) { /* the rest still shows */ }
    }
    if (infoEl.classList.contains('hidden')) return;
    infoEl.innerHTML = '';
    h('div', 'pi-title', infoEl).textContent = 'Playback info';
    lines.forEach(([k, val]) => {
      const row = h('div', 'pi-row', infoEl);
      h('span', 'pi-k', row).textContent = k;
      h('span', 'pi-v', row).textContent = val;
    });
  }

  // Another quality for this video, as in Plex's own apps: the original,
  // Convert automatically, and the rungs below this file's bitrate and size.
  // Reopens at the current position once one is picked.
  function pickQuality() {
    if (!media) return; // nothing known of the video yet
    const limit = limitNow();
    const fits = !limit.kbps || !media.bitrate || media.bitrate <= limit.kbps;
    const current = quality === CONVERT ? CONVERT : fits ? 'original' : limit.kbps;
    const choice = (id, label) => ({
      label,
      on: id === current,
      run: () => {
        if (id === current && id !== CONVERT) return;
        setQuality(id).catch(e => failed(e.message));
      },
    });
    showMenu({
      title: 'Quality',
      items: [choice('original', originalLabel(media)), choice(CONVERT, streamLimit(CONVERT, srv().uri, convertKbps).label)]
        .concat(rungsFor(media).map(q => choice(q.id, q.label))),
    });
  }

  async function setQuality(id) {
    quality = id;
    convertKbps = undefined;
    refreshOptions();
    // Also while it's still loading, or when it failed.
    if (!alive || !media || !part) return;
    retriedHls = false;
    if (id === CONVERT) {
      // Measure with the player closed, or the video's own download shares the link.
      const gen = ++openGen;
      const at = placeNow();
      started = false;
      toggleClass(spinner, 'on', true);
      player.close();
      const link = await srv().linkSpeed(part);
      if (!alive || gen !== openGen) return;
      convertKbps = convertCap(media, link);
      log('link', link, 'kbps → ' + limitNow().label);
      refreshOptions();
      mode = decideMode();
      triedFallback = false;
      return open(at);
    }
    mode = decideMode();
    triedFallback = false;
    return open(placeNow());
  }

  function setChannels(dir) {
    const keys = Object.keys(AUDIO_CHANNELS);
    setPref('audioChannels', keys[(keys.indexOf(String(pref('audioChannels'))) + dir + keys.length) % keys.length]);
    if (!alive || !media || !part) return;
    retriedHls = false;
    mode = decideMode();
    triedFallback = false;
    open(placeNow()).catch(e => failed(e.message));
  }

  function closePanel() {
    if (listening) listen(false);
    searchToken++;
    panel.classList.add('hidden');
    toggleClass(el, 'side-on', false);
    toggleClass(el, 'side-wide', false);
  }

  // The TV's language and English first, then the file's languages, then the rest.
  function searchLanguages() {
    const names = Object.assign({}, LANGUAGES);
    const codes = [(navigator.language || '').slice(0, 2), 'en'];
    streamsOf(part, 2).concat(streamsOf(part, 3)).forEach(s => {
      const c = (s.languageTag || '').slice(0, 2);
      if (!c) return;
      codes.push(c);
      if (!names[c] && s.language) names[c] = s.language;
    });
    codes.push.apply(codes, Object.keys(LANGUAGES));
    return codes.filter((c, i) => c && names[c] && codes.indexOf(c) === i).map(c => ({ code: c, name: names[c] }));
  }

  function openSearch() {
    panelMode = 'search';
    panelHeads = [{ name: 'Language', icon: icons.subtitles }, { name: 'Download', icon: icons.search }];
    panelLists = [searchLanguages().map(l => ({ label: l.name, lang: l.code })), [{ label: 'Choose a language', status: true }]];
    panelIndex = [0, 0];
    panelCol = 0;
    renderPanel();
  }

  async function runSearch(opt) {
    const token = ++searchToken;
    panelLists[0].forEach(o => { o.on = o === opt; });
    panelLists[1] = [{ label: 'Searching…', status: true }];
    panelIndex[1] = 0;
    renderPanel();
    let results = null;
    try {
      results = await srv().searchSubtitles(item.ratingKey, opt.lang);
    } catch (e) {
      warn('subtitle search failed', e.message);
    }
    if (token !== searchToken) return;
    panelLists[1] = !results ? [{ label: 'Search failed', status: true }]
      : !results.length ? [{ label: 'Nothing found', status: true }]
      : results.map(r => ({ label: (r.hearingImpaired ? '[SDH]  ' : '') + (r.title || r.displayTitle), result: r }));
    if (results && results.length) panelCol = 1;
    renderPanel();
  }

  // The server downloads the file and adds it to the part as an external
  // stream; reload the metadata until it shows up, then select it.
  async function download(opt) {
    const token = ++searchToken;
    const server = srv();
    const before = streamsOf(part, 3).map(s => s.id);
    setText(panel.querySelector('.tracks-opt.focus'), 'Downloading…');
    try {
      await server.downloadSubtitle(item.ratingKey, opt.result);
      let added = null;
      for (let i = 0; i < 6 && !added; i++) {
        if (i) await new Promise(r => setTimeout(r, 1000));
        const full = await server.metadata(item.ratingKey, { markers: true });
        const fresh = [].concat.apply([], (full.Media || []).map(m => m.Part || [])).find(p => p.id === part.id);
        added = fresh && streamsOf(fresh, 3).find(s => before.indexOf(s.id) === -1);
        if (added) adoptPart(full, fresh);
      }
      if (token !== searchToken || !alive) return;
      if (!added) throw new Error('the new subtitle never appeared');
      log('subtitle downloaded', added.displayTitle, added.title || '');
      choose(1, { stream: added });
    } catch (e) {
      warn('subtitle download failed', e.message);
      if (token !== searchToken) return;
      panelLists[1] = [{ label: 'Download failed', status: true }];
      panelIndex[1] = 0;
      renderPanel();
    }
  }

  // Swap in reloaded metadata, keeping the current stream choices.
  function adoptPart(full, fresh) {
    const same = (list, s) => (s && list.find(x => x.id === s.id)) || s;
    item = full;
    media = (full.Media || []).find(m => (m.Part || []).indexOf(fresh) !== -1) || media;
    part = fresh;
    if (onTv) onTv.stream = same(streamsOf(part, 2), onTv.stream); // still what's playing
    drawnHere = same(streamsOf(part, 3), drawnHere);
    audioStream = same(streamsOf(part, 2), audioStream);
    subStream = same(streamsOf(part, 3), subStream);
  }

  function renderPanel() {
    panel.innerHTML = '';
    toggleClass(panel, 'searching', panelMode === 'search');
    toggleClass(panel, 'options', panelMode === 'options');
    panelHeads.forEach((head, c) => {
      const col = h('div', 'tracks-col', panel);
      const headEl = h('div', 'tracks-head', col);
      headEl.innerHTML = head.icon;
      h('span', '', headEl).textContent = head.name;
      // Long lists scroll: show a window of rows around the focused one.
      const list = panelLists[c];
      const first = Math.max(0, Math.min(panelIndex[c] - (PANEL_ROWS >> 1), list.length - PANEL_ROWS));
      list.slice(first, first + PANEL_ROWS).forEach((opt, j) => {
        const i = first + j;
        if (opt.heading) { h('div', 'tracks-group', col).textContent = opt.heading; return; }
        const row = h('div', 'tracks-opt', col);
        if (opt.step || opt.pick) {
          h('span', 'opt-label', row).textContent = opt.label;
          h('span', 'opt-value', row).textContent = opt.value;
        } else {
          row.textContent = opt.label;
        }
        toggleClass(row, 'on', !!opt.on);
        toggleClass(row, 'picks', !!opt.pick && !opt.step);
        toggleClass(row, 'status', !!opt.status);
        toggleClass(row, 'focus', c === panelCol && i === panelIndex[c]);
      });
    });
    const focused = panelLists[panelCol][panelIndex[panelCol]] || {};
    h('div', 'tracks-hint', panel).textContent = panelMode === 'options' ? (focused.reset ? '◀ Earlier   ▶ Later   OK Reset' : focused.pick ? 'OK Choose' : '◀ ▶ Change   OK Next') + '   Back Close'
      : panelMode === 'search' ? '◀ ▶ Column   OK Choose   Back Return'
        : '◀ ▶ Audio / Subtitles   OK Choose   Back Close';
  }

  async function choose(col, opt) {
    const server = srv();
    if (col === 0 && convertible(opt.stream)) { chooseConverted(opt.stream); return; }
    if (col === 0) soundPick++; // instead of one that's on its way
    if (col === 1) endRewindSubs(true); // your pick stands
    if (col === 0) audioStream = opt.stream;
    else { subStream = opt.stream; restoreDelay(); }
    if (initial.streamUrl) {
      if (fromShare) fromShare.choose(col === 0 ? { audio: audioStream ? audioStream.languageCode : undefined } : { subtitle: subStream ? subStream.languageCode : 'off' });
      closePanel();
      syncSidecar();
      syncPicture();
      if (fromShare) applyShareTracks();
      return;
    }
    recordChoice(item); // this episode keeps it, whatever the show's choice
    server.selectStreams(part.id, {
      audioStreamID: audioStream ? audioStream.id : undefined,
      subtitleStreamID: subStream ? subStream.id : 0,
    });
    closePanel();
    let wanted = decideMode();
    if (wanted === 'direct' && mode === 'direct') {
      const pick = subStream, gen = openGen, listed = applyTracks();
      if (!listed) { player.selectText(null); clearSubs(); } // the last one's lines, while these are read
      syncSidecar(); // before drawHere: it stops what Velox draws
      syncPicture();
      if (listed || await drawHere()) return;
      // Left, opened again or another one picked meanwhile: nothing to do here.
      if (!alive || gen !== openGen || subStream !== pick) return;
      cantDraw.add(pick.id);
      wanted = 'hls';
    }
    if (mode === 'hls' && wanted === 'hls' && col === 1 && (isSidecarText(subStream) || isPicture(subStream, media)) && !burned) {
      syncSidecar();
      syncPicture();
    } else {
      mode = wanted;
      triedFallback = false;
      await open(position).catch(e => failed(e.message));
    }
  }

  function panelKey(action) {
    if (action === 'back') {
      if (panelMode === 'search') openPanel(1);
      else { closePanel(); backToButton(panelMode === 'options' ? OPTIONS_CTL : SUBS_CTL); }
      return true;
    }
    if (panelMode === 'options') return optionsKey(action);
    if (action === 'left' || action === 'right') {
      panelCol = Math.max(0, Math.min(panelLists.length - 1, panelCol + (action === 'left' ? -1 : 1)));
    }
    if (action === 'up' || action === 'down') panelIndex[panelCol] = roundStep(panelIndex[panelCol], panelLists[panelCol].length, action === 'up' ? -1 : 1);
    if (action === 'enter') {
      const opt = panelLists[panelCol][panelIndex[panelCol]];
      if (!opt || opt.status) return true;
      if (opt.search) openSearch();
      else if (opt.lang) runSearch(opt);
      else if (opt.result) download(opt);
      else choose(panelCol, opt);
      return true;
    }
    renderPanel();
    return true;
  }

  function optionsKey(action) {
    const list = panelLists[0];
    const opt = list[panelIndex[0]];
    if (action === 'up' || action === 'down') {
      // Skip headings; round past the ends (a held key stops there).
      const rows = list.map((o, i) => i).filter(i => !list[i].heading);
      panelIndex[0] = rows[roundStep(rows.indexOf(panelIndex[0]), rows.length, action === 'up' ? -1 : 1)];
    } else if (opt.pick && (action === 'enter' || !opt.step)) {
      opt.pick();
      if (panelMode !== 'options') return true;
    } else if (action === 'left' || action === 'right') {
      opt.step(action === 'left' ? -1 : 1);
    } else if (action === 'enter') {
      if (opt.reset) opt.reset(); else opt.step(1);
    } else {
      return true;
    }
    panelLists[0] = optionRows();
    panelIndex[0] = Math.min(panelIndex[0], panelLists[0].length - 1); // the last row can go
    renderPanel();
    return true;
  }

  // --- Ending -----------------------------------------------------------

  async function nextEpisode() {
    const server = srv();
    const eps = await server.children(item.parentRatingKey);
    const i = eps.findIndex(e => e.ratingKey === item.ratingKey);
    if (i >= 0 && i < eps.length - 1) return eps[i + 1];
    const seasons = (await server.children(item.grandparentRatingKey)).filter(s => s.type === 'season');
    const si = seasons.findIndex(s => s.ratingKey === item.parentRatingKey);
    if (si >= 0 && si < seasons.length - 1) return (await server.children(seasons[si + 1].ratingKey))[0] || null;
    return null;
  }

  // Up next: a card with the next episode (or shuffle pick). It comes up when
  // the final credits start ('credits': the video keeps playing, Back hides
  // it) and when the video ends ('end': Back stops). Autoplay counts down
  // from the setting; when it's off the card just offers the next one.
  let upnextState = 'none';
  let upnextDismissed = false;
  let noNext = false;
  let nextLoad = null;

  function loadNext() {
    if (!nextLoad) {
      nextLoad = queue.length ? Promise.resolve(queue[0])
        : item.type === 'episode' ? nextEpisode().catch(() => null) : Promise.resolve(null);
    }
    return nextLoad;
  }

  // --- Repeat ------------------------------------------------------------
  // At its end this video starts again.
  const repeatsThis = () => rep.mode === 'once' || (rep.mode === 'all' && !rep.listed);

  // OK on the button: over and over, once more, off.
  function stepRepeat() {
    setRepeat({ off: 'all', all: 'once' }[rep.mode] || 'off');
    note(rep.mode === 'off' ? 'Repeat off' : rep.mode === 'once' ? 'Repeats once' : rep.listed ? 'Repeats the whole list' : 'Repeats until you turn it off');
    showOsd(paused);
  }

  function setRepeat(mode) {
    rep.mode = mode;
    if (mode !== 'all' && rep.wrapped) { queue = []; rep.wrapped = false; }
    // What comes next has changed.
    nextLoad = null;
    noNext = false;
    upnextDismissed = false;
    if (upnextState === 'credits') hideUpnext();
    loadQueue();
  }

  // Repeat all, on the list's last one: everything again, this one last.
  function fillRepeat() {
    if (rep.mode !== 'all' || !rep.listed || queue.length) return;
    queue = rep.played.concat([item]);
    rep.wrapped = true;
    nextLoad = null;
    noNext = false;
  }

  // On to another one of the list: this one has played.
  function stepList() {
    if (rep.wrapped) { rep.played = []; rep.wrapped = false; } else if (rep.listed) rep.played = rep.played.concat([item]);
  }

  // A few words at the corner for a moment.
  function note(text) {
    setText(noteEl, text);
    toggleClass(noteEl, 'hidden', false);
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => toggleClass(noteEl, 'hidden', true), 3000);
  }

  // toEnd: no credits mark says the story is over, so it counts down to the end
  // of the video, and the next one starts there (finished()).
  let drawCountdown = () => {};
  let countsToEnd = false;
  const cardWaits = () => paused || !!editor || listening || [panel, chapterStrip, queueStrip].some(x => !x.classList.contains('hidden'));
  async function showUpnext(ending, toEnd = false) {
    upnextState = ending ? 'end' : 'credits';
    renderControls();
    nextItem = await loadNext();
    if (!alive || upnextState === 'none') return;
    if (!nextItem) {
      noNext = true;
      upnextState = 'none';
      renderControls();
      if (ending) exit(); else updateSkip(position);
      return;
    }
    clearInterval(upnextTimer);
    // Passout protection: after hours of autoplay with no key press, ask
    // instead of playing on.
    const asleep = isAsleep();
    const seconds = asleep ? 0 : pref('autoplay');
    let left = seconds;
    const ep = nextItem.type === 'episode';
    upnext.innerHTML = '';
    const img = h('img', 'upnext-img', upnext);
    img.alt = '';
    drawNext([[img, nextItem]], 384, 216);
    const text = h('div', 'upnext-text', upnext);
    const label = h('div', 'upnext-label', text);
    h('div', 'upnext-title', text).textContent = ep ? nextItem.grandparentTitle || nextItem.title : nextItem.title;
    h('div', 'upnext-sub', text).textContent = ep ? episodeLabel(nextItem) + '  ' + episodeTitle(nextItem) : String(nextItem.year || '');
    const hint = h('div', 'upnext-hint', text);
    h('b', '', hint).textContent = asleep ? 'Keep going' : 'Play now';
    h('span', '', hint).textContent = 'Back to ' + (ending ? 'stop' : 'keep watching');
    countsToEnd = toEnd && !!seconds;
    const span = countsToEnd ? UPNEXT_LEAD / 1000 : seconds;
    const toGo = () => Math.max(0, Math.floor((duration - position) / 1000)); // as the seek bar's own
    let over = 0;
    const fill = h('i', '', h('div', 'upnext-bar', upnext));
    const render = () => {
      if (countsToEnd) left = toGo();
      setText(label, asleep ? 'Still watching?' : seconds ? (paused && !ending ? 'Up next · paused' : 'Up next in ' + left) : 'Up next');
      setTransform(fill, 'scaleX(' + (seconds ? Math.min(1, Math.max(0, (span - left) / span)) : 0).toFixed(3) + ')');
    };
    drawCountdown = render;
    render();
    toggleClass(upnext, 'hidden', false);
    toggleClass(el, 'next-on', true);
    renderControls();
    if (!seconds) { if (ending) rest(true); return; }
    upnextTimer = setInterval(() => {
      if (countsToEnd) {
        render();
        // Past its stated length and no end in sight: on to the next all the same.
        over = left > 0 || cardWaits() ? 0 : over + 1;
        if (over > END_LATE_S) { countAutoplay(); playNext(); }
        return;
      }
      if (!ending && cardWaits()) return;
      left--;
      render();
      if (left <= 0) {
        countAutoplay();
        playNext();
      }
    }, 1000);
  }

  // An episode started without a key press counts toward "Still watching?".
  function countAutoplay() {
    if (autoRun.keyAt !== lastKeyAt()) autoRun = { count: 0, keyAt: lastKeyAt() };
    autoRun.count++;
  }

  function isAsleep() {
    const hours = pref('stillWatching');
    const episodes = pref('stillWatchingEpisodes');
    return (!!hours && Date.now() - lastKeyAt() > hours * 3600000) ||
      (!!episodes && autoRun.keyAt === lastKeyAt() && autoRun.count >= episodes);
  }

  function hideUpnext() {
    clearInterval(upnextTimer);
    upnextState = 'none';
    drawCountdown = () => {};
    countsToEnd = false;
    toggleClass(upnext, 'hidden', true);
    toggleClass(el, 'next-on', false);
    renderControls();
  }

  async function finished() {
    position = duration;
    events.finished(playing, aboutThis);
    report(fromShare ? 'ended' : 'stopped');
    clearInterval(timelineTimer);
    clearInterval(cueTimer);
    clearInterval(pictureTimer);
    pictureSubs.stop();
    stopSubStream();
    clearTimeout(subTimer);
    clearSubs();
    player.close();
    const counted = countsToEnd && !!nextItem && !cardWaits(); // the card has said so all along
    hideUpnext();
    if (preroll) { nextPreroll(false); return; }
    if (sleepEnd()) { exit(); return; } // Sleep timer: at the end of this video
    // Again from the start: no card, no Still watching.
    if (repeatsThis()) {
      if (rep.mode === 'once') {
        rep.mode = 'off';
        if (rep.wrapped) { queue = []; rep.wrapped = false; }
      }
      router.replace(PlayerScreen(item, { offset: 0, queue, mediaIndex: Math.max(0, (item.Media || []).indexOf(media)), afterTrailers: true, repeat: rep }));
      return;
    }
    fillRepeat();
    if (!queue.length && item.type !== 'episode') { exit(); return; }
    if (counted) { countAutoplay(); playNext(); return; }
    showUpnext(true);
  }

  function playNext() {
    clearInterval(upnextTimer);
    if (sleepEnd()) { exit(); return; }
    stepList();
    goTo(nextItem, { offset: 0, queue: queue.slice(1), repeat: rep });
  }

  // On to another video. A file share's in a queue is only a name until its turn (ready).
  let going = false;
  function goTo(next, opts) {
    if (!next.ready) { router.replace(PlayerScreen(next, opts)); return; }
    if (going) return;
    going = true;
    next.ready().then(v => { if (alive) router.replace(PlayerScreen(v, opts)); }, e => { if (!alive) return; warn('share: the next one', e.message); exit(); });
  }

  // The sleep timer ran out: pause and count down on a card; OK keeps
  // watching (timer off), Back stops now.
  function sleepCountdown() {
    if (editor) editor.resume = false;
    closeLook();
    if (!paused) togglePause();
    closePanel();
    if (!chapterStrip.classList.contains('hidden')) closeChapters();
    closeQueue();
    hideOsd();
    let left = SLEEP_WARN_S;
    sleepCard.innerHTML = '';
    const text = h('div', 'upnext-text', sleepCard);
    const label = h('div', 'upnext-label', text);
    h('div', 'upnext-title', text).textContent = 'Sleep timer';
    h('div', 'upnext-hint', text).textContent = 'OK to keep watching · Back to stop now';
    const fill = h('i', '', h('div', 'upnext-bar', sleepCard));
    const render = () => {
      setText(label, 'Stopping in ' + left);
      setTransform(fill, 'scaleX(' + ((SLEEP_WARN_S - left) / SLEEP_WARN_S).toFixed(3) + ')');
    };
    render();
    toggleClass(sleepCard, 'hidden', false);
    sleepTimer = setInterval(() => {
      left--;
      render();
      if (left <= 0) exit();
    }, 1000);
  }

  function cancelSleep() {
    clearInterval(sleepTimer);
    sleepTimer = 0;
    toggleClass(sleepCard, 'hidden', true);
    setSleep(0);
  }

  function exit() {
    // Leaving the player ends the sleep timer (autoplay doesn't come through here).
    clearInterval(sleepTimer);
    sleepTimer = 0;
    setSleep(0);
    router.back();
  }

  function teardown() {
    if (!alive) return;
    alive = false;
    events.left();
    if ((started || reported) && position < duration) report('stopped'); // also while it's opened again, or failed
    [seekTimer, osdTimer, subTimer, thumbTimer, noteTimer, boostTimer].forEach(clearTimeout);
    clearInterval(infoTimer);
    clearInterval(timelineTimer);
    clearInterval(upnextTimer);
    clearInterval(cueTimer);
    clearInterval(pictureTimer);
    pictureSubs.destroy();
    clearInterval(secondTimer);
    stopSubStream();
    clearInterval(sleepTimer);
    player.destroy();
    if (burned !== undefined) srv().stopTranscode(playSession);
    document.documentElement.classList.remove('playing');
    setScreenSaver(true);
    document.removeEventListener('visibilitychange', onVisibility);
  }

  function onVisibility() {
    if (document.hidden) {
      events.away();
      if (started && !paused) togglePause();
      player.suspend();
    } else if ((fromShare || onTv) && started) comeBack();
    else player.restore();
  }

  // The service of a file share (and of DTS converted on the TV) quits when nothing has used it for a while, and the
  // TV lets go of the file while Velox is away: the video may have to be opened
  // again, at its new address. Paused where it was, as when it hasn't.
  let comingBack = false;
  async function comeBack() {
    if (comingBack) return;
    comingBack = true;
    started = false; // no keys for the video until it's there
    toggleClass(spinner, 'on', true);
    const at = position, was = onTv, gen = openGen;
    let opening = false;
    try {
      const url = fromShare ? '' : await was.again();
      const to = fromShare ? await fromShare.renew() : url !== onTv.url;
      // Another track picked meanwhile opened the video itself.
      if (!alive || gen !== openGen || onTv !== was) return;
      if (!to) {
        if (!document.hidden) player.restore(); // left again meanwhile: next time
        started = true;
        return;
      }
      log('share: opened again after a while away');
      if (fromShare) {
        part.key = to(part.key);
        part.file = to(part.file);
        (part.Stream || []).forEach(s => { if (s.key) s.key = to(s.key); });
        lineReaders.clear();
      } else if (url) onTv.url = url;
      else { notOnTv.add(dtsKey(onTv.stream)); mode = 'hls'; } // Plex, then
      pictureSubs.stop();
      stopSecond();
      opening = true;
      await open(at);
      if (!alive) return;
      if (started && !paused) togglePause();
      if (document.hidden) player.suspend();
    } catch (e) {
      if (alive && (opening || gen === openGen)) failed(e.message);
    } finally {
      comingBack = false;
      if (started || gen === openGen) toggleClass(spinner, 'on', false);
    }
  }

  return {
    el,
    name: 'player',
    onShow() {
      events.entered();
      stopTheme(true);
      document.documentElement.classList.add('playing');
      setScreenSaver(false);
      document.addEventListener('visibilitychange', onVisibility);
      renderTitles();
      if (!started) start();
    },
    onKey(action) {
      if (stoppedByServer) {
        if (action === 'enter' || action === 'back' || action === 'stop') exit();
        return true;
      }
      if (sleepTimer) {
        if (action === 'enter') { cancelSleep(); if (paused) togglePause(); return true; }
        if (action === 'back' || action === 'stop') { exit(); return true; }
        return true;
      }
      if (upnextState === 'end') {
        if (action === 'enter' && nextItem) { playNext(); return true; }
        if (action === 'back' || action === 'stop') { exit(); return true; }
        return true;
      }
      // During the credits the card takes OK and Back; everything else still
      // works on the video.
      if (upnextState === 'credits' && !editor && !listening && !upnext.classList.contains('hidden') && panel.classList.contains('hidden')
          && chapterStrip.classList.contains('hidden') && queueStrip.classList.contains('hidden') && (ctlIndex < 0 || ctlAuto) && seekTarget == null) {
        if (action === 'enter' && !paused) { playNext(); return true; }
        if (action === 'back') { upnextDismissed = true; hideUpnext(); return true; }
      }
      if (editor) return editor.panel.key(action);
      if (listening) return listenKey(action);
      if (!panel.classList.contains('hidden')) return panelKey(action);
      if (!chapterStrip.classList.contains('hidden')) return chapterKey(action);
      if (!queueStrip.classList.contains('hidden')) return queueKey(action);
      // In the cast (paused): ◀▶ along it, OK opens the person, ▼ or Back leaves it.
      if (castIndex >= 0 && paused && el.classList.contains('osd-on')) {
        if (action === 'left' || action === 'right') focusCast(Math.max(0, castIndex + (action === 'left' ? -1 : 1)));
        else if (action === 'enter') pickCast();
        else if (action === 'down' || action === 'back') focusCast(-1);
        else if (action === 'playpause' || action === 'play') { focusCast(-1); togglePause(); }
        showOsd(paused);
        return true;
      }
      // Those keys scrub whatever is selected; OK then plays from there.
      if ((action === 'rw' || action === 'ff') && ctlIndex >= 0) { ctlIndex = -1; ctlAuto = false; }
      if (ctlIndex >= 0 && el.classList.contains('osd-on') && !(action === 'enter' && okElsewhere())) {
        if (/^(left|right|up|down)$/.test(action)) ctlAuto = false;
        if (action === 'left' || action === 'right') {
          const dir = action === 'left' ? -1 : 1;
          let next = ctlIndex + dir;
          while (CONTROLS[next] && CONTROLS[next].hidden) next += dir;
          if (CONTROLS[next]) ctlIndex = next;
          showOsd(paused);
          return true;
        }
        if (action === 'enter') { CONTROLS[ctlIndex].run(); return true; }
        if (action === 'up') {
          ctlIndex = -1;
          showOsd(paused);
          return true;
        }
        if (action === 'down') { showOsd(paused); return true; }
      }
      if (skipFor && seekTarget == null) {
        if (action === 'enter') { skip(); return true; }
        if (action === 'back' && !el.classList.contains('osd-on')) {
          skipFor.dismissed = true;
          updateSkip(position);
          return true;
        }
      }
      switch (action) {
        case 'enter':
          if (seekTarget != null) commitSeek(false, true);
          else if (el.classList.contains('osd-on') || paused) togglePause();
          else showOsd();
          return true;
        case 'playpause': if (seekTarget != null) commitSeek(false, true); else togglePause(); return true;
        case 'play': if (seekTarget != null) commitSeek(false, true); else if (paused) togglePause(); return true;
        case 'pause': if (!paused) togglePause(); return true;
        case 'left': case 'rw': seekBy(-1); return true;
        case 'right': case 'ff': seekBy(1); return true;
        case 'up':
          // Paused, with the controls up: ▲ goes into the cast.
          if (paused && seekTarget == null && cast.length && el.classList.contains('osd-on')) { focusCast(0); showOsd(true); return true; }
          showOsd(paused);
          return true;
        case 'info': showOsd(); return true;
        case 'down':
          // ▼ goes to the control row (showing the OSD first if needed).
          if (seekTarget == null) { ctlIndex = PLAY_CTL; ctlAuto = false; }
          showOsd(paused);
          return true;
        case 'pageup': stepChapter(1); return true;
        case 'pagedown': stepChapter(-1); return true;
        case 'stop': exit(); return true;
        case 'back':
          if (seekTarget != null) { seekTarget = null; toggleClass(el, 'seeking', false); renderProgress(position); showOsd(); return true; }
          if (el.classList.contains('osd-on')) { hideOsd(); return true; }
          if (preroll) { nextPreroll(true); return true; } // a trailer: Back goes on to the movie
          exit();
          return true;
      }
      return true;
    },
    onHide() {},
    destroy: teardown,
  };
}
