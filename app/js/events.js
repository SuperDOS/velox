// Playback events (Settings → Home automation): Velox tells an address of your
// choice when a video starts, is paused, reaches its end credits and so on, for
// lights or anything else. A POST with JSON, such as a Home Assistant webhook takes.
//   started, paused, resumed, credits, finished   about one video; finished also when it's left during its credits
//   stopped                                       the player was left, or Velox was (Home, the TV turned off); never between two videos
// Sent only when something changes: seeking, or a stream that opens again, says nothing.
import { pref } from './util/prefs.js';
import { log, warn } from './util/log.js';

const TIMEOUT_MS = 5000;
const LEFT_MS = 1500; // another video may be on its way

export function address() {
  const u = String(pref('eventsUrl') || '').trim();
  return !u ? null : u.indexOf('://') < 0 ? 'http://' + u : u;
}

// The address isn't logged: with a webhook, whoever knows it can use it.
async function post(body) {
  const to = address();
  if (!to) throw new Error('No address');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error('It answered ' + r.status);
  } catch (e) {
    throw new Error(ctl.signal.aborted ? 'No answer' : /^It answered/.test(e.message) ? e.message : 'Can\'t be reached');
  } finally { clearTimeout(timer); }
}
export const test = () => post({ event: 'test' });

// One after the other, so they arrive in order; one that fails is let go.
let line = Promise.resolve();
function send(event, about) {
  if (!address()) return;
  const body = Object.assign({ event }, pref('eventsTitles') && about ? about() : {});
  line = line.then(() => post(body)).then(() => log('event:', event), e => warn('event not sent:', event, e.message));
}

// Inside Velox (js/trakt.js): fn(kind, about, seen), kind 'play', 'pause' or 'end'
// (once for each video, however it was left); seen: it got to its end credits.
const watchers = [];
export function watch(fn) { watchers.push(fn); }
function tell(kind) {
  watchers.forEach(fn => { try { fn(kind, now.about, now.credits || now.state === 'finished'); } catch (e) { warn('event watcher', e.message); } });
}

let now = null;   // { video, state, about, credits } of what was last told of
let leaving = 0;

// Left for another video or for good during its end credits: seen to the end.
function done() {
  if (!now || now.state === 'finished') return;
  tell('end');
  if (now.credits) send('finished', now.about);
}

// video: any object that stands for this one playing; state: 'playing', 'paused'
// or 'credits'; about(): what it is, asked only when titles are to be told.
export function playback(video, state, about) {
  if (!now && state === 'paused') return; // paused by leaving Velox: told already
  if (!now || now.video !== video) {
    done();
    now = { video, state: 'playing', about, credits: false };
    send('started', about);
    tell('play');
  }
  if (now.state === state || now.state === 'finished') return;
  const was = now.state;
  now.state = state;
  if (state !== 'paused') now.credits = state === 'credits';
  send(state === 'playing' ? 'resumed' : state, about);
  if (state === 'paused' || was === 'paused') tell(state === 'paused' ? 'pause' : 'play');
}
export function finished(video, about) {
  if (!now || now.video !== video || now.state === 'finished') return;
  now.state = 'finished';
  send('finished', about);
  tell('end');
}
export function entered() { clearTimeout(leaving); }
export function left() {
  clearTimeout(leaving);
  leaving = setTimeout(away, LEFT_MS);
}
// At once: with the TV being turned off there's no later. Playing on is 'started' again.
export function away() {
  clearTimeout(leaving);
  done();
  if (now) send('stopped');
  now = null;
}
