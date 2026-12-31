// What happens to a video, for the parts of Velox that follow along (js/trakt.js):
// it starts or goes on, is paused, or is over. Only when something changes:
// seeking, or a stream that opens again, says nothing.
import { warn } from './util/log.js';

const LEFT_MS = 1500; // another video may be on its way

// fn(kind, about, seen), kind 'play', 'pause' or 'end' (once for each video,
// however it was left); seen: it got to its end credits.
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
}

// video: any object that stands for this one playing; state: 'playing', 'paused'
// or 'credits'; about(): what it is, asked only when it's needed.
export function playback(video, state, about) {
  if (!now && state === 'paused') return; // paused by leaving Velox: told already
  if (!now || now.video !== video) {
    done();
    now = { video, state: 'playing', about, credits: false };
    tell('play');
  }
  if (now.state === state || now.state === 'finished') return;
  const was = now.state;
  now.state = state;
  if (state !== 'paused') now.credits = state === 'credits';
  if (state === 'paused' || was === 'paused') tell(state === 'paused' ? 'pause' : 'play');
}
export function finished(video, about) {
  if (!now || now.video !== video || now.state === 'finished') return;
  now.state = 'finished';
  tell('end');
}
export function entered() { clearTimeout(leaving); }
export function left() {
  clearTimeout(leaving);
  leaving = setTimeout(away, LEFT_MS);
}
// At once: with the TV being turned off there's no later. Playing on is a new start.
export function away() {
  clearTimeout(leaving);
  done();
  now = null;
}
