// The subtitle look's editor, over the whole screen: the lines at their real
// size and place, and a panel with everything about them. From the player's
// Options (over the paused video) and from Settings (over a test picture).
// Every change shows at once and is kept.
import { h, setText, setTransform, toggleClass } from '../util/dom.js';
import { session } from '../session.js';
import { W, H } from '../util/screen.js';
import * as router from '../router.js';
import { toHsb, fromHsb } from '../ui/theme.js';
import { warn } from '../util/log.js';
import { SUB_COLOURS, SUB_CUSTOM, SUB_EDGES, SUB_FONTS, SUB_WEIGHTS, SUB_BOXES, SUB_ALIGNS, SUB_BASES, SUB_PLACEMENTS, SUB_PRESETS,
  loadLook, changeLook, resetLook, lookColour, presetOf, applyLook, drawLine, fitted } from '../player/substyle.js';

const TABS = ['Font', 'Style', 'Layout', 'Effects'];
const SCENES = ['Picture 1', 'Picture 2', 'Picture 3', 'Bright', 'Dark', 'Wide film'];
const SAMPLE = 'Subtitles will look like this,\nhere and in the player';
const ROW = 60;    // app.css .se-row, with its gap
const SHOWN = 8;

// The panel. scenes: { at(), pick(i) } for Settings' test pictures; note:
// about the subtitle playing, when the look only partly reaches it.
export function SubEditorPanel({ container, scenes, note, onChange, onClose }) {
  const panel = h('div', 'se-panel', container);
  h('div', 'se-title', panel).textContent = 'Subtitle look';
  const tabsEl = h('div', 'se-tabs', panel);
  const tabEls = TABS.map(t => { const e = h('div', 'se-tab', tabsEl); e.textContent = t; return e; });
  const listName = h('div', 'se-list-name', panel);
  const clip = h('div', 'se-clip', panel);
  const track = h('div', 'se-track', clip);
  const help = h('div', 'se-help', panel);
  if (note) h('div', 'se-note', panel).textContent = note;

  let tab = 0;
  let index = -1;       // the focused row; -1: the tabs
  let hidden = false;
  let listing = null;   // OK on a row: its choices, { row, at, was }
  let rows = [];
  let els = [];
  let drawn = '';
  let hsb = null;       // Custom's sliders as moved: black or white has no hue to read back
  let run = { label: '', dir: 0, count: 0, at: 0 };

  function touch() { onChange(); render(); }
  const set = values => { changeLook(values); touch(); };

  // --- Rows

  function number(label, key, min, max, step, text, tip) {
    const v = loadLook()[key];
    return { label, value: text(v), help: tip, level: (v - min) / (max - min),
      step: d => set({ [key]: Math.max(min, Math.min(max, v + d * step)) }) };
  }
  // names: [name] or [name, hex]; at -1: none of them.
  function choice(label, names, at, pick, tip) {
    const n = names.length;
    return { label, value: at < 0 ? 'Your own' : names[at][0], hex: at < 0 ? null : names[at][1], help: tip, choices: names, at: Math.max(0, at), pick,
      step: d => pick(at < 0 ? (d > 0 ? 0 : n - 1) : (at + d + n) % n) };
  }
  const plain = names => names.map(x => [x]);
  const keyed = (label, key, names, tip) => choice(label, names, loadLook()[key], i => set({ [key]: i }), tip);

  function colourRows() {
    const l = loadLook();
    const now = lookColour(l);
    const row = choice('Text colour', SUB_COLOURS.map(c => [c[0], c[1] || (l.colour === SUB_CUSTOM ? now : l.customSet ? l.custom : null)]), l.colour,
      // Custom starts as the colour it's picked from, until its sliders have been moved.
      i => set(Object.assign({ colour: i }, i === SUB_CUSTOM && !l.customSet ? { custom: now } : {})),
      'For subtitles without a colour of their own; File\u2019s colours below changes that. Picture subtitles keep theirs.');
    if (l.colour !== SUB_CUSTOM) return [row];
    const c = hsb && hsb.hex === now ? hsb : toHsb(now);
    const slider = (label, key, top, by, unit) => ({ label, value: c[key] + unit, help: 'The custom text colour.', level: c[key] / top, step: d => {
      const to = c[key] + d * by;
      const next = Object.assign({}, c, { [key]: top === 360 ? (to + 360) % 360 : Math.max(0, Math.min(top, to)) });
      next.hex = fromHsb(next);
      hsb = next;
      set({ custom: next.hex, customSet: true });
    } });
    return [row, slider('Hue', 'h', 360, 5, '°'), slider('Saturation', 's', 100, 5, '%'), slider('Lightness', 'b', 100, 5, '%')];
  }

  const secs = v => (v ? (v / 10).toFixed(1) + ' s' : 'Off');
  const orNone = v => (v ? String(v) : 'None');

  function makeRows() {
    const out = [
      () => [
        number('Size', 'size', 50, 250, 5, v => v + '%', 'How big the letters are.'),
        Object.assign(keyed('Font', 'font', SUB_FONTS.map(f => [f[0]]), 'OK lists every font, each name in its own face.'), { faces: true }),
        keyed('Weight', 'weight', SUB_WEIGHTS.map(w => [w[0]]), 'How heavy the letters are. Some fonts have no Semibold and show Bold.'),
        number('Letter spacing', 'spacing', -2, 12, 1, v => (!v ? 'Normal' : v > 0 ? '+' + v : '−' + -v), 'Room between the letters.'),
      ],
      () => [
        choice('Preset', SUB_PRESETS.map(p => [p[0]]), presetOf(loadLook()), i => set(SUB_PRESETS[i][1]), 'Outline, shadow and box in one go. Change any of them after.'),
        ...colourRows(),
        keyed('File\u2019s colours', 'ownColour', [['Keep'], ['Use mine']], 'Some files colour their lines, often to tell who speaks. Keep those, or use your text colour for all.'),
        keyed('Outline colour', 'outlineColour', SUB_EDGES, 'The line around the letters.'),
        number('Outline width', 'outline', 0, 15, 1, orNone, 'How thick the line around the letters is.'),
        number('Shadow size', 'shadow', 0, 10, 1, orNone, 'How far the shadow falls, and how soft it is.'),
        number('Shadow strength', 'shadowStrength', 0, 100, 10, v => v + '%', 'How dark the shadow is.'),
        number('Brightness', 'brightness', 20, 100, 5, v => v + '%', 'Turn it down when subtitles glare in HDR. Picture subtitles follow it too.'),
      ],
      () => [
        number('Height', 'y', 2, 98, 1, String, 'From the top (2) to the bottom (98).'),
        number('Sideways', 'x', -30, 30, 1, v => (!v ? 'Middle' : v < 0 ? -v + ' left' : v + ' right'), 'Left or right of the middle.'),
        keyed('Line up', 'align', plain(SUB_ALIGNS), 'How two lines of different length sit together.'),
        keyed('Measured from', 'inside', plain(SUB_BASES), 'Screen can put subtitles in a wide film’s black bars. Picture keeps them inside the film.'),
        keyed('Placed lines', 'placement', plain(SUB_PLACEMENTS), 'Some files put lines at the top or beside a sign. Follow them, or keep every line in this position.'),
      ],
      () => [
        keyed('Box', 'box', plain(SUB_BOXES), 'Behind the letters. Soft fades out at both ends.'),
        keyed('Box colour', 'boxColour', SUB_EDGES, 'The box behind the letters.'),
        number('Box opacity', 'boxOpacity', 10, 100, 5, v => v + '%', 'How much of the picture the box covers.'),
        number('Fade in', 'fadeIn', 0, 10, 1, secs, 'How long a line takes to come. Lines that follow at once don’t fade.'),
        number('Fade out', 'fadeOut', 0, 10, 1, secs, 'How long the last line takes to go.'),
      ],
    ][tab]();
    if (scenes) out.push(choice('Test picture', plain(SCENES), scenes.at(), i => { scenes.pick(i); touch(); }, 'What the subtitles are tried on.'));
    out.push({ label: 'Reset the look', value: '', help: 'Everything on all four tabs as it came.', run: () => { resetLook(); hsb = null; touch(); } });
    return out;
  }

  // --- Drawing

  function build(list) {
    track.innerHTML = '';
    els = list.map(r => {
      const el = h('div', 'se-row', track);
      const e = { el };
      if (listing) {
        if (r[1]) e.dot = h('i', 'se-dot', el);
        e.label = h('span', 'se-label', el);
        if (r.face) { e.label.style.fontFamily = r.face; e.label.style.fontSize = '28px'; }
        e.label.textContent = r[0];
      } else {
        e.label = h('span', 'se-label', el);
        e.label.textContent = r.label;
        if (r.level != null) e.fill = h('i', '', h('span', 'se-bar', el));
        if (r.hex) e.dot = h('i', 'se-dot', el);
        e.value = h('span', 'se-value' + (r.level != null ? ' num' : ''), el);
      }
      return e;
    });
  }

  function render() {
    rows = makeRows();
    index = Math.min(index, rows.length - 1);
    const from = listing && rows[listing.row];
    const list = from ? from.choices.map((c, i) => Object.assign([c[0], c[1]], { face: from.faces ? SUB_FONTS[i][1] : null })) : rows;
    const at = listing ? listing.at : index;
    // Rebuilt only when other rows are listed, so the scroll can glide.
    const key = tab + (listing ? 'L' + listing.row : '') + list.map(r => (listing ? r[0] : r.label) + (r.hex ? '.' : '')).join('|');
    const fresh = key !== drawn;
    if (fresh) { build(list); drawn = key; }
    list.forEach((r, i) => {
      const e = els[i];
      toggleClass(e.el, 'focus', i === at);
      if (e.dot) e.dot.style.background = listing ? r[1] : r.hex;
      if (e.fill) setTransform(e.fill, 'scaleX(' + Math.max(0.04, Math.min(1, r.level)).toFixed(3) + ')');
      if (e.value) setText(e.value, r.value);
    });
    const most = Math.max(0, list.length - SHOWN);
    const top = Math.min(most, Math.max(0, at - SHOWN / 2));
    track.style.transition = fresh ? 'none' : '';
    setTransform(track, 'translateY(' + -top * ROW + 'px)');
    toggleClass(clip, 'more-up', top > 0);
    toggleClass(clip, 'more-down', top < most);
    tabEls.forEach((e, i) => { toggleClass(e, 'here', i === tab); toggleClass(e, 'focus', i === tab && index < 0); });
    tabsEl.style.display = listing ? 'none' : '';
    listName.style.display = listing ? '' : 'none';
    if (from) setText(listName, from.label);
    setText(help, index < 0 ? '◀ ▶ Tab   ▼ or OK Go in   Play/Pause hides this panel' : rows[index].help);
    // Out of the lines' way: at the bottom while they're at the top.
    toggleClass(panel, 'low', loadLook().y < 50);
    toggleClass(panel, 'away', hidden);
  }

  // --- Remote

  function step(dir) {
    const r = rows[index];
    if (!r.step) return;
    const now = Date.now();
    const going = run.label === r.label && run.dir === dir && now - run.at < 250;
    // Held, a choice waits between steps; a number runs, faster after a while.
    if (going && r.level == null) return;
    run = { label: r.label, dir, count: going ? run.count + 1 : 0, at: now };
    r.step(run.count > 12 ? dir * 3 : dir);
  }

  function key(action) {
    const toggles = action === 'playpause' || action === 'play' || action === 'pause';
    if (hidden || toggles) {
      if (listing && toggles) listing = null;
      hidden = !hidden;
      render();
      return true;
    }
    const r = rows[index];
    if (listing) {
      if (action === 'up' || action === 'down') {
        const to = Math.max(0, Math.min(rows[listing.row].choices.length - 1, listing.at + (action === 'up' ? -1 : 1)));
        if (to !== listing.at) { listing.at = to; rows[listing.row].pick(to); }
      } else if (action === 'enter' || action === 'back') {
        const l = listing;
        listing = null;
        if (action === 'back') { changeLook(l.was); if (l.scene != null) scenes.pick(l.scene); touch(); } else render();
      }
      return true;
    }
    if (action === 'back' || action === 'stop') { onClose(); return true; }
    if (index < 0) {
      if (action === 'left' || action === 'right') tab = Math.max(0, Math.min(TABS.length - 1, tab + (action === 'left' ? -1 : 1)));
      else if (action === 'down' || action === 'enter') index = 0;
    } else if (action === 'up') index--;
    else if (action === 'down') index = Math.min(rows.length - 1, index + 1);
    else if (action === 'left' || action === 'right') { step(action === 'left' ? -1 : 1); return true; }
    else if (action === 'enter') {
      if (r.run) { r.run(); return true; }
      if (r.choices && r.choices.length > 2) listing = { row: index, at: r.at, was: loadLook(), scene: scenes ? scenes.at() : null };
      else if (r.choices) { r.step(1); return true; }
    }
    render();
    return true;
  }

  render();
  return { key, destroy() { panel.remove(); } };
}

// Artwork from the library to try the look on, asked for once per app run.
let artsOnce = null;
function testArts() {
  if (!artsOnce) {
    artsOnce = (async () => {
      const libs = await session.server.sections();
      const lib = libs.find(l => l.type === 'movie') || libs[0];
      if (!lib) return [];
      const mc = await session.server.get('/library/sections/' + lib.key + '/all', {
        type: lib.type === 'show' ? 2 : 1, sort: 'random', 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 8,
      });
      return (mc.Metadata || []).filter(m => m.art).slice(0, 3).map(m => session.server.image(m.art, 1920, 1080));
    })().catch(e => { warn('no test pictures for subtitles', e.message); artsOnce = null; return []; });
  }
  return artsOnce;
}

// From Settings: over a test picture.
export function SubEditorScreen({ onClose }) {
  const el = h('div', 'screen se-screen');
  const back = h('div', 'se-picture', el);
  const img = h('img', '', back);
  const tint = h('i', '', back);
  const subs = h('div', 'subs', el);
  h('span', 'subs-text', subs);
  let scene = 0;
  let arts = [];
  img.onload = () => img.classList.add('in');

  function draw() {
    const name = SCENES[scene];
    const picture = fitted(name === 'Wide film' ? 2.39 : W / H);
    back.style.top = Math.round(picture.y) + 'px';
    back.style.height = Math.round(picture.h) + 'px';
    const url = arts[scene] || arts[0];
    if (url && img.getAttribute('src') !== url) { img.classList.remove('in'); img.src = url; }
    tint.style.background = name === 'Bright' ? 'rgba(255, 255, 255, 0.5)' : name === 'Dark' ? 'rgba(0, 0, 0, 0.7)' : 'none';
    const look = loadLook();
    applyLook(look, subs, null, picture);
    drawLine(look, subs, SAMPLE);
  }

  const editor = SubEditorPanel({
    container: el, onChange: draw, onClose: () => router.back(),
    scenes: { at: () => scene, pick: i => { scene = i; } },
  });
  draw();
  testArts().then(list => { arts = list; draw(); });
  return { el, name: 'subeditor', onKey: action => editor.key(action), destroy() { if (onClose) onClose(); } };
}
