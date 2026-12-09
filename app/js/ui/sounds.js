// Navigation sounds (Settings → Look → Navigation sounds): a soft tick for
// each move, a two-note chime for OK and a falling note for Back. Made with
// Web Audio, no sound files. Played as the key goes down (input.js), before
// the app handles it: OK itself acts on release. Not in the player, where
// the arrows seek over the film's own sound, nor for the key that wakes the
// screensaver (setQuiet, app.js).
import { pref } from '../util/prefs.js';

export const SOUND_LEVELS = { off: 'Off', soft: 'Soft', normal: 'Normal' };
const GAIN = { soft: 0.05, normal: 0.12 };
const MOVE_GAP_MS = 70; // a held arrow: at most one tick this often

let ctx = null;
let quiet = () => false;
let lastMove = 0;

export function setQuiet(fn) {
  quiet = fn;
}

function context() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { return null; }
  }
  // Browsers start it suspended until a key press; this is one.
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// One note: freq gliding to freq2 over ms, starting after delay ms.
function note(c, level, freq, freq2, ms, delay = 0) {
  const t = c.currentTime + delay / 1000;
  const end = t + ms / 1000;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq2, end);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(g);
  g.connect(c.destination);
  osc.start(t);
  osc.stop(end + 0.01);
}

function play(c, kind, level) {
  if (kind === 'move') note(c, level * 0.7, 1500, 1100, 28);
  else if (kind === 'select') { note(c, level, 660, 680, 45); note(c, level, 990, 1000, 70, 40); }
  else note(c, level, 620, 440, 80);
}

export function playSound(action) {
  const level = GAIN[pref('uiSounds')];
  if (!level || quiet()) return;
  let kind = '';
  if (action === 'left' || action === 'right' || action === 'up' || action === 'down') kind = 'move';
  else if (action === 'enter' || action === 'menu') kind = 'select';
  else if (action === 'back') kind = 'back';
  if (!kind) return;
  const now = Date.now();
  if (kind === 'move') {
    if (now - lastMove < MOVE_GAP_MS) return;
    lastMove = now;
  }
  const c = context();
  if (c) play(c, kind, level);
}

// A sound once, for Settings to let you hear the level.
export function previewSound(kind) {
  const level = GAIN[pref('uiSounds')];
  const c = level && context();
  if (c) play(c, kind || 'select', level);
}
