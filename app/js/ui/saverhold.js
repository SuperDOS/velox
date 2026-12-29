// Keeps the TV's own screensaver away while Velox's runs, on Samsung's OLED TVs.
// They show theirs after two minutes without a key press whatever the app asks
// for (setScreenSaver) and however much the picture moves, but not over a
// playing video. So a black, silent one plays behind Velox's screensaver
// (media/still.mp4), and only then: a still page gets the TV's, as it should.
import { h } from '../util/dom.js';
import { pref } from '../util/prefs.js';
import { isOled } from '../platform/tizen.js';
import { warn } from '../util/log.js';

const LONGEST = 4 * 3600000; // ms: after that the TV does as it likes
const AGAIN = 30;            // s before its end it goes back to the start (loop stops the TV's video at the end)
export const START_BEFORE = 1.5; // minutes: Velox's screensaver has to be up before the TV's

let video = null;
let timer = 0;

// Not over a paused film: the TV may have only one video decoder, and it's the film's.
export function canHold() {
  return !!pref('ownScreensaver') && isOled() && !document.querySelector('.screen.player');
}

export function hold() {
  release();
  if (!canHold()) return;
  const v = video = h('video', 'saver-hold');
  v.addEventListener('timeupdate', () => { if (v.duration && v.currentTime > v.duration - AGAIN) v.currentTime = 1; });
  v.src = 'media/still.mp4';
  document.body.insertBefore(v, document.body.firstChild);
  const playing = v.play();
  if (playing) playing.catch(e => { if (v === video) warn('the TV\'s screensaver can\'t be held back:', e.message); });
  timer = setTimeout(release, LONGEST);
}

export function release() {
  clearTimeout(timer);
  if (!video) return;
  const v = video;
  video = null;
  v.pause();
  v.removeAttribute('src');
  v.load(); // gives the decoder back
  if (v.parentNode) v.parentNode.removeChild(v);
}
