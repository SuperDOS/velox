// How text subtitles look: the values (saved together in store 'subStyle')
// and drawing them. Changed in screens/subeditor.js, over the paused video or
// from Settings. Colours, fonts and the like are saved as indexes, so new
// choices go at the end of their lists.
import * as store from '../util/store.js';
import { W, H } from '../util/screen.js';
import { setText, toggleClass } from '../util/dom.js';

const BASE = 46; // px at 100%

export const SUB_COLOURS = [['White', '#FFFFFF'],
  ['Off-white', '#E6E1D6'], ['Light grey', '#BFBFBF'], // easier on the eyes than white in HDR
  ['Yellow', '#FFE14D'], ['Cyan', '#7FE7FF'], ['Green', '#8CFF8C'],
  ['Custom', null]]; // the look's own 'custom', from its sliders
export const SUB_CUSTOM = SUB_COLOURS.length - 1;
// A second subtitle's, next to the first one's.
export const SECOND_COLOURS = { same: 'As the first' };
SUB_COLOURS.forEach(c => { if (c[1]) SECOND_COLOURS[c[0]] = c[0]; });
export const SECOND_SIZES = { 60: '60%', 75: '75%', 90: '90%', 100: 'As the first' };
// The outline's and the box's.
export const SUB_EDGES = [['Black', '#000000'], ['Charcoal', '#2B2B2B'], ['Grey', '#6E6E6E'], ['White', '#FFFFFF'],
  ['Navy', '#0C1A3D'], ['Dark green', '#0C2E1A'], ['Dark red', '#4A0D12'], ['Purple', '#2A1145']];
// The TV has one system font; the rest ship with the app (fonts/, SIL Open Font License).
export const SUB_FONTS = [
  ['Inter', 'Inter, sans-serif'], ['Open Sans', '"Open Sans", sans-serif'], ['TV default', 'sans-serif'],
  ['Atkinson Hyperlegible', '"Atkinson Hyperlegible", sans-serif'], ['Roboto', 'Roboto, sans-serif'], ['Lato', 'Lato, sans-serif'],
  ['Fira Sans', '"Fira Sans", sans-serif'], ['Source Serif', '"Source Serif 4", serif'], ['Merriweather', 'Merriweather, serif'],
  ['Courier Prime', '"Courier Prime", monospace'], ['Comic Neue', '"Comic Neue", sans-serif'],
];
export const SUB_WEIGHTS = [['Semibold', 600], ['Bold', 700], ['Regular', 400]];
export const SUB_BOXES = ['Off', 'Box', 'Soft'];
export const SUB_ALIGNS = ['Centre', 'Left', 'Right'];
export const SUB_BASES = ['Screen', 'Picture'];
export const SUB_PLACEMENTS = ['From the file', 'Use this position'];
// Outline, shadow and box in one go.
export const SUB_PRESETS = [
  ['Outline', { outline: 3, shadow: 1, shadowStrength: 60, box: 0 }],
  ['Thick outline', { outline: 5, shadow: 3, shadowStrength: 90, box: 0 }],
  ['Heavy outline', { outline: 9, shadow: 3, shadowStrength: 90, box: 0 }],
  ['Box', { outline: 0, shadow: 0, box: 1, boxOpacity: 75 }],
  ['Drop shadow', { outline: 0, shadow: 5, shadowStrength: 80, box: 0 }],
  ['Light box', { outline: 0, shadow: 0, box: 1, boxOpacity: 40 }],
  ['Plain', { outline: 0, shadow: 0, box: 0 }],
];

const DEFAULTS = {
  look: 1,
  size: 100,         // percent
  font: 0, weight: 0,
  spacing: 0,        // between letters, px at 100%
  colour: 0, custom: '#FFFFFF', customSet: false,
  outline: 3,        // width, percent of the letters' size
  outlineColour: 0,
  shadow: 1,         // 0–10: how far it falls and how soft it is
  shadowStrength: 60,
  brightness: 100,   // letters, outline and box together
  y: 92,             // percent down; from 50 the last line sits on it, above that the first hangs from it
  x: 0,              // sideways from the middle, percent of the screen
  align: 0,
  inside: 0,         // y counts on the picture, not the screen
  placement: 0,      // 1: lines the file places itself come to y and x too
  ownColour: 0,      // 1: this colour for lines the file gives one too
  box: 0, boxColour: 0, boxOpacity: 75,
  fadeIn: 0, fadeOut: 0, // tenths of a second
};

// A look saved as choices from short lists (before look: 1), as values.
function moved(s) {
  const out = {};
  ['font', 'weight', 'custom', 'customSet'].forEach(k => { if (s[k] !== undefined) out[k] = s[k]; });
  if (s.size !== undefined) out.size = [80, 100, 125, 155][s.size] || 100;
  if (s.position !== undefined) out.y = [92, 80, 7][s.position] || 92;
  // Before the softer whites and the thicker outlines sat second and third.
  if (s.colour !== undefined) out.colour = (s.colours === 2 ? s.colour : [0, 3, 4, 5][s.colour]) || 0;
  const back = s.backs === 2 ? s.back : [0, 3, 4, 5, 6, 1, 2][s.back];
  if (SUB_PRESETS[back]) Object.assign(out, SUB_PRESETS[back][1]);
  return out;
}

export function loadLook() {
  const s = store.get('subStyle', {});
  return Object.assign({}, DEFAULTS, s.look === 1 ? s : moved(s));
}

export function changeLook(values) {
  store.set('subStyle', Object.assign(loadLook(), values));
}

export function resetLook() {
  store.set('subStyle', undefined);
}

export function lookColour(l) {
  return SUB_COLOURS[l.colour][1] || l.custom;
}

// The preset the values are, or -1 (changed by hand).
export function presetOf(l) {
  return SUB_PRESETS.findIndex(p => Object.keys(p[1]).every(k => l[k] === p[1][k]));
}

// In short, for a row: "100% · White · Inter".
export function lookSummary() {
  const l = loadLook();
  return l.size + '% · ' + SUB_COLOURS[l.colour][0] + ' · ' + SUB_FONTS[l.font][0];
}

// --- Drawing -------------------------------------------------------------

const SCREEN = { x: 0, y: 0, w: W, h: H };

// A picture this wide for its height, fitted on the screen.
export function fitted(aspect) {
  if (!aspect) return SCREEN;
  const w = Math.min(W, H * aspect), ph = Math.min(H, W / aspect);
  return { x: (W - w) / 2, y: (H - ph) / 2, w, h: ph };
}

function rgba(hex, l, alpha) {
  const n = parseInt(hex.slice(1), 16), k = l.brightness / 100;
  const c = [n >> 16, n >> 8 & 255, n & 255].map(v => Math.round(v * k));
  return 'rgba(' + c.join(', ') + ', ' + alpha + ')';
}

// The outline is a ring of copies around the letters, in em so it's in step
// with their size; a wide one needs a second ring inside, or gaps show.
function shadows(l) {
  const out = [];
  const colour = rgba(SUB_EDGES[l.outlineColour][1], l, 1);
  const ring = (r, n) => {
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n;
      out.push((Math.cos(a) * r).toFixed(3) + 'em ' + (Math.sin(a) * r).toFixed(3) + 'em 1px ' + colour);
    }
  };
  const w = l.outline / 100;
  if (w) ring(w, 16);
  if (w > 0.06) ring(w / 2, 8);
  if (l.shadow && l.shadowStrength) {
    const fall = (l.shadow * 0.0136 + w * 0.7).toFixed(3);
    out.push(fall + 'em ' + fall + 'em ' + (l.shadow * 0.0454 + w).toFixed(3) + 'em rgba(0, 0, 0, ' + l.shadowStrength / 100 + ')');
  }
  return out.join(', ') || 'none';
}

const FACE = ['fontSize', 'fontFamily', 'fontWeight', 'letterSpacing', 'textShadow'];

// The block that lines sit in (.subs, with a .subs-text in it) as the look
// says; placed: the layer for lines the file places (.subs-placed).
export function applyLook(l, subs, placed, picture) {
  const p = l.inside && picture || SCREEN;
  const st = subs.style;
  st.fontSize = BASE * l.size / 100 + 'px';
  st.fontFamily = SUB_FONTS[l.font][1];
  st.fontWeight = SUB_WEIGHTS[l.weight][1];
  st.letterSpacing = l.spacing ? l.spacing / BASE + 'em' : '';
  st.textShadow = shadows(l);
  const at = Math.round(p.y + p.h * l.y / 100);
  const top = l.y < 50;
  toggleClass(subs, 'subs-top', top);
  // Under the controls or a strip, lines move only as far as they have to.
  const from = top ? at : H - at;
  st.setProperty('--sub-at', from + 'px');
  st.setProperty('--sub-osd', Math.max(from, top ? 300 : 340) + 'px');
  st.setProperty('--sub-next', Math.max(from, top ? from : 370) + 'px'); // clear of the up-next card, and of it above the controls
  st.setProperty('--sub-next-osd', Math.max(from, top ? 300 : 550) + 'px');
  st.setProperty('--sub-strip', Math.max(from, top ? 300 : 450) + 'px');
  // Sideways: the block narrows as it moves, so long lines wrap on the screen.
  const shift = W * l.x / 100;
  const half = Math.min(W / 2 - 160, W / 2 - Math.abs(shift) - 60);
  st.setProperty('--sub-left', Math.round(W / 2 + shift - half) + 'px');
  st.setProperty('--sub-right', Math.round(W / 2 - shift - half) + 'px');
  st.setProperty('--sub-align', ['center', 'left', 'right'][l.align]);
  [subs, placed].forEach(box => {
    if (!box) return;
    toggleClass(box, 'subs-boxed', l.box > 0);
    toggleClass(box, 'subs-soft', l.box === 2);
    const edge = SUB_EDGES[l.boxColour][1], fill = rgba(edge, l, l.boxOpacity / 100), none = rgba(edge, l, 0);
    box.style.setProperty('--sub-box', l.box === 2
      ? 'linear-gradient(to right, ' + none + ', ' + fill + ' 22%, ' + fill + ' 78%, ' + none + ')' : fill);
  });
  if (!placed) return;
  FACE.forEach(k => { placed.style[k] = st[k]; });
  [['x', p.x], ['y', p.y], ['w', p.w], ['h', p.h]].forEach(([k, v]) => placed.style.setProperty('--pl-' + k, Math.round(v) + 'px'));
}

// The letters' colour, or a line's own (hex) unless the look says not to, dimmed as it says.
export function inkOf(l, own) {
  return rgba(!l.ownColour && /^#[0-9a-f]{6}$/i.test(own || '') ? own : lookColour(l), l, 1);
}

// A second subtitle's: by name, or the first one's.
export function secondInk(l, name) {
  const c = SUB_COLOURS.find(x => x[0] === name);
  return rgba(c && c[1] || lookColour(l), l, 1);
}

// One plain line in a block made with applyLook.
export function drawLine(l, subs, text) {
  setText(subs.firstChild, text);
  subs.style.color = inkOf(l);
}
