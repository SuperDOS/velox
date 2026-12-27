// Matrix rain: the falling green code of the 1999 film, in three depths, after
// MatrixRainWallpaper (github.com/FrostedxFlames/MatrixRainWallpaper, MIT),
// with the film's glyphs (fonts/matrix-code.ttf, from Rezmason/matrix, MIT).
//
// The glyphs stand still, as in the film: what falls is the light. Each cell
// of each depth's grid is one point, and the vertex shader works out from the
// clock how far above it the last head passed, so a frame is one draw call
// and no work in JavaScript. Dark cells are put off the screen and cost nothing.
//
// With Reveal backdrops the farthest grid keeps a picture: where a head has
// passed since the picture came, its cell shows the new one, elsewhere still
// the one before. So the rain itself uncovers each picture, stream by stream.
// Or the full picture: the cells uncovered are plain picture, then no new
// streams start and the last run out, and it stands there whole; then new ones
// come and wipe it away, and there's only the code until the next.
import { glCanvas } from './glsaver.js';
import { pref } from '../util/prefs.js';

const GLYPHS = '"*+012345789:<>z|¦╌▪アウエオカキケコサシスセソタツテナニヌネハヒホマミムメモヤヨラリワー\ua78a\ue937'; // the font's 56 (already mirrored in it)
const CELL = 128, ACROSS = 8;  // the glyph texture: 8 × 8 squares
const GLYPH = 64;              // a glyph's height in its square; the rest is room for its glow

// Farthest first, so nearer glyphs cover them. size: a row's height in px;
// speed: rows a second; gap: dark rows between streams, trail: lit ones (both
// up to twice this); light: how bright.
const DEPTHS = [
  { size: 18, speed: 9, trail: 15, gap: 26, light: 0.3 },
  { size: 27, speed: 10, trail: 13, gap: 26, light: 0.6 },
  { size: 40, speed: 11, trail: 11, gap: 34, light: 1 },
];

// Settings → Screensaver, with this style: the colour, and what the numbers
// above are multiplied by (rain: the dark between streams, divided).
const COLOURS = { green: [0.03, 1, 0.28], blue: [0.1, 0.5, 1], amber: [1, 0.55, 0.05], red: [1, 0.1, 0.08], purple: [0.62, 0.25, 1], all: [0, 0, 0] }; // all: the shader's wheel
const RAIN = { light: 0.5, normal: 1, heavy: 2.2 };
const SPEEDS = { slow: 0.55, normal: 1, fast: 1.7 };
const SIZES = { small: 0.75, normal: 1, large: 1.45 };
// Tiny: all three depths about as small as the letters Reveal backdrops draws
// its picture with, rather than a multiple of the above.
const TINY = [14, 16, 18], PICTURE_SIZE = 18;
const TRAILS = { short: 0.55, normal: 1, long: 1.8 };
// With a picture, every other frame is drawn: an older TV's GPU can't fill the
// screen each time (a 2021 Frame, 50 Hz, got an uneven 32 fps), and the light
// steps a row at a time, so it looks the same. Between one frame and two.
const REVEAL_FRAME_MS = 30;
// Seconds: how long a picture stands once uncovered, and the full one's code
// alone, before the first and between two.
const LOOK = 7, LOOK_FULL = 5, CODE_FIRST = 3, CODE = 1.5;
// A colour of the wheel (0 to 1), the blues lifted, as they look darker.
const WHEEL = 'vec3 wheel(float h) {'
  + ' vec3 c = clamp(abs(fract(h + vec3(0.0, 0.6667, 0.3333)) * 6.0 - 3.0) - 1.0, 0.03, 1.0);'
  + ' return mix(c, vec3(1.0), 0.2 * c.b * (1.0 - c.g)); }';
const chosen = (map, key) => map[pref(key)] || map[Object.keys(map)[key === 'matrixColour' ? 0 : 1]];

// reveal: with pictures; full: the full picture; all: through all the colours.
const VS = ({ reveal, full, all }) => 'precision highp float;'
  + 'attribute vec4 aCell;'   // x, y (px, the middle), row, the row's height
  + 'attribute vec4 aStream;' // the column's speed, start, rows from one head to the next, a number of its own
  + 'attribute vec4 aLook;'   // trail, light, two random numbers of the cell's own
  + 'uniform float uTime; uniform vec3 uHue; varying vec3 vColour; varying vec2 vGlyph; varying vec3 vPart;'
  // uKeep: 1 for the grid that keeps the picture; uSince: seconds since it
  // came; uHalf: half a cell, px. vShow: how much picture in the glyph, new
  // (1) or the one before, how much behind the glyph; vBox: the cell.
  + (reveal ? 'uniform float uKeep, uSince; uniform vec2 uHalf; varying vec3 vShow; varying vec4 vBox;' : '')
  // When the full picture came, when new streams stop and when they come again.
  + (full ? 'uniform vec3 uFull;' : '')
  + (all ? 'varying vec3 vHue;' + WHEEL : '')
  // Whole numbers in, so every GPU gets the same answer (see scenes.js).
  + 'float perm(float x) { x = mod(x, 289.0); return mod((x * 34.0 + 1.0) * x, 289.0); }'
  + 'float rnd(float a, float b) { return fract(perm(perm(a) + b) * 0.0346021); }'
  + 'void main() {'
  + '  float above = floor(uTime * aStream.x + aStream.y) - aCell.z;'
  + '  float n = floor(above / aStream.z), d = above - n * aStream.z;' // which stream, rows behind its head
  + '  float trail = aLook.x * (0.6 + 1.4 * rnd(n, aStream.w));'
  + '  float fade = 1.0 - d / trail;'
  // When this stream set out from the top. Through all the colours, it has the
  // one of that moment, so each comes in with the rain; round the wheel in
  // 70 s, neighbours a shade apart.
  + (full || all ? '  float setOut = uTime - (uTime * aStream.x + aStream.y - n * aStream.z) / aStream.x;' : '')
  + (all ? '  vec3 hue = wheel(setOut / 70.0 + 0.05 * rnd(n + 7.0, aStream.w)); vHue = hue;' : '  vec3 hue = uHue;')
  + (reveal ? '  float ago = (uTime * aStream.x + aStream.y - aCell.z - n * aStream.z) / aStream.x;'
    // The full picture: how much of it the cell shows. Wiped away again by the
    // first stream to come (the next find nothing there); before that, none
    // sets out, and it's the picture alone.
    + (full ? '  float whole;'
      + '  if (setOut > uFull.z) whole = setOut - aStream.z / aStream.x > uFull.z ? 0.0 : 1.0 - smoothstep(0.0, 0.5, ago);'
      + '  else if (setOut > uFull.y) { fade = -1.0; d = 1000.0; whole = 1.0; }'
      + '  else whole = uTime - ago > uFull.x ? smoothstep(0.1, 1.5, ago) : 0.0;'
      + '  vShow = vec3(0.0, 1.0, whole * uKeep);'
      : '  vShow = vec3(1.0 - max(fade, 0.0), step(ago, uSince), 0.6 * smoothstep(0.3, 3.0, ago)) * vec3(uKeep, 1.0, uKeep);')
    + '  vBox = vec4(aCell.x, 1080.0 - aCell.y, uHalf);' : '')
  + '  if (fade <= 0.0' + (reveal ? ' && uKeep < 0.5' : '') + ') { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vColour = vec3(0.0); vGlyph = vec2(0.0); vPart = vec3(0.0);' + (all ? ' vHue = vec3(0.0);' : '') + ' return; }'
  // The glyph: changes now and then, in a few cells all the time.
  + '  float rate = aLook.z > 0.93 ? 6.0 : 0.1 + 0.4 * aLook.z;'
  + '  float turn = floor(uTime * rate + aLook.w * 97.0);'
  + '  float g = floor(rnd(turn, floor(aLook.w * 289.0)) * ' + (GLYPHS.length - 0.01).toFixed(2) + ');'
  + '  vGlyph = vec2(mod(g, ' + ACROSS + '.0), floor(g / ' + ACROSS + '.0));'
  + '  float lit = smoothstep(0.0, 0.15, fade); fade = max(fade, 0.0);'
  // One stream in four has a white head; the others' are a bright green (or the colour chosen).
  + '  float white = step(rnd(n + 31.0, aStream.w), 0.25);'
  // (less white the farther, or it turns grey)
  + '  vec3 c = hue * (0.12 + 0.78 * fade * sqrt(fade)) * (0.75 + 0.35 * aLook.w) * lit;'
  + '  if (d < 0.5) c = mix(hue, vec3(1.0), 0.4 + 0.48 * white * min(1.0, 0.25 + aLook.y));'
  + '  else if (d < 1.5) c = mix(hue, vec3(1.0), 0.16);'
  + '  vColour = c * (d < 0.5 ? min(1.0, aLook.y * 1.3) : aLook.y);'
  // Only the head glows: the others are drawn without the room round them.
  // Last in vPart: how much it covers what's behind, less as it dies out.
  + '  float part = d < 0.5 ? 1.0 : 0.5625;'
  + '  vPart = vec3(part, d < 0.5 ? 0.35 + 0.55 * white : 0.0, smoothstep(0.0, 0.5, fade));'
  // The picture's cells are drawn no larger than they are: they fill the screen.
  + (reveal ? '  if (uKeep > 0.5 && d >= 0.5) { part = 0.5; vPart.x = 0.5; }' : '')
  + '  gl_PointSize = floor(aCell.w * 2.0 * part + 0.5);'
  + '  gl_Position = vec4(aCell.x / 960.0 - 1.0, 1.0 - aCell.y / 540.0, 0.0, 1.0);'
  + '}';
// Red: the glyph; green: its glow.
const FS = ({ reveal, full, all }) => 'precision highp float; uniform sampler2D uGlyphs; ' + (all ? 'varying vec3 vHue;' : 'uniform vec3 uHue;') + ' varying vec3 vColour; varying vec2 vGlyph; varying vec3 vPart;'
  + (reveal ? 'uniform sampler2D uOld, uNew; varying vec3 vShow; varying vec4 vBox;' : '')
  + 'void main() {'
  + '  vec2 p = 0.5 + (gl_PointCoord - 0.5) * vPart.x;'
  + '  vec2 t = texture2D(uGlyphs, (vGlyph + p) / ' + ACROSS + '.0).rg;'
  + '  gl_FragColor = vec4(vColour * t.r + mix(' + (all ? 'vHue' : 'uHue') + ', vec3(1.0), 0.22) * max(vColour.r, max(vColour.g, vColour.b)) * t.g * vPart.y * (1.0 - t.r), t.r * vPart.z);'
  + (reveal ? '  if (' + (full ? 'vShow.z' : 'vShow.x') + ' > 0.0) {'
    + '    vec2 at = vec2(gl_FragCoord.x / 1920.0, 1.0 - gl_FragCoord.y / 1080.0);'
    + '    vec3 pic; if (vShow.y > 0.5) pic = texture2D(uNew, at).rgb; else pic = texture2D(uOld, at).rgb;'
    + '    vec2 off = abs(gl_FragCoord.xy - vBox.xy);'
    + '    float inside = step(off.x, vBox.z) * step(off.y, vBox.w);'
    + '    gl_FragColor.rgb += pic * (1.35 * vShow.x * t.r + vShow.z * inside * (1.0 - t.r' + (full ? ' * vPart.z' : '') + '));'
    + '  }' : '')
  + '}';

// The glyphs drawn once, sharp in red with a blurred copy in green.
function drawGlyphs() {
  const c = document.createElement('canvas');
  c.width = c.height = CELL * ACROSS;
  const x = c.getContext('2d');
  x.fillStyle = '#000';
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'lighter';
  x.font = GLYPH + 'px "Matrix Code"';
  x.textAlign = 'center';
  x.textBaseline = 'alphabetic';
  Array.from(GLYPHS).forEach((g, i) => {
    const left = (i % ACROSS) * CELL, top = Math.floor(i / ACROSS) * CELL;
    const m = x.measureText(g);
    const y = top + CELL / 2 + ((m.actualBoundingBoxAscent || GLYPH * 0.8) - (m.actualBoundingBoxDescent || 0)) / 2;
    x.save();
    x.beginPath();
    x.rect(left, top, CELL, CELL); // the glow stays in its own square
    x.clip();
    x.translate(left + CELL / 2, 0);
    x.scale(0.82, 1); // slimmer, as on the film's screens
    // The glow, the glyph itself in it (the shader leaves that part out). Not
    // the shadow alone of a glyph off the canvas: Chrome 76 skips drawing that.
    x.fillStyle = x.shadowColor = '#0f0';
    x.shadowBlur = 30;
    x.fillText(g, 0, y);
    x.shadowColor = 'transparent';
    x.fillStyle = '#f00';
    x.fillText(g, 0, y);
    x.restore();
  });
  return c;
}

let font = null;
function loadFont() {
  if (!font) {
    font = new FontFace('Matrix Code', 'url(fonts/matrix-code.ttf)').load().then(f => { document.fonts.add(f); });
    font.catch(() => { font = null; }); // try again next time
  }
  return font;
}

const cellWidth = size => 2 * Math.round(size * 0.4);

function makeCells({ reveal, full }) {
  const out = [];
  let kept = 0;
  let round = 0, fall = 0; // the picture's grid: the longest to a column's next stream, and to the bottom, s
  const rain = chosen(RAIN, 'matrixRain'), fast = chosen(SPEEDS, 'matrixSpeed');
  const big = chosen(SIZES, 'matrixSize'), long = chosen(TRAILS, 'matrixTrail');
  const tiny = pref('matrixSize') === 'tiny';
  DEPTHS.map((D, i) => ({ size: tiny ? (reveal && !i ? PICTURE_SIZE : TINY[i]) : Math.round(D.size * big), speed: D.speed * fast, trail: D.trail * long, gap: D.gap / rain, light: D.light })).forEach((D, i) => {
    const keeps = reveal && !i;
    // Whole, even px for the picture's cells, so they meet without seams.
    if (keeps) { D.size = 2 * Math.round(D.size / 2); D.trail *= 0.7; }
    const w = keeps ? cellWidth(D.size) : D.size * 0.8, cols = Math.ceil(1920 / w), rows = Math.ceil(1080 / D.size);
    for (let c = 0; c < cols; c++) {
      // The picture's grid keeps closer together, so a picture is uncovered in seconds.
      const speed = D.speed * (!keeps ? 0.6 + 0.8 * Math.random() : (full ? 1.05 : 0.85) + 0.55 * Math.random());
      const every = Math.round(D.trail * 2 + D.gap * (keeps ? 0.2 + 0.5 * Math.random() : 0.3 + 1.7 * Math.random()));
      if (keeps) { round = Math.max(round, every / speed); fall = Math.max(fall, rows / speed); }
      const start = 1000 + Math.random() * every, own = Math.floor(Math.random() * 289);
      const light = D.light * (0.75 + 0.25 * Math.random());
      for (let r = 0; r < rows; r++) {
        if (keeps) kept++;
        out.push(Math.round((c + 0.5) * w), Math.round((r + 0.5) * D.size), r, D.size,
          speed, start, every, own, D.trail, light, Math.random(), Math.random());
      }
    }
  });
  return { data: new Float32Array(out), kept, round, fall, half: [cellWidth(out[3]) / 2, out[3] / 2] };
}

// A backdrop decoded off the main thread, ready to be a texture.
async function loadPicture(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('backdrop ' + r.status);
  return createImageBitmap(await r.blob());
}

// nextPicture: gives (a promise of) the next backdrop's address, or null for
// none; left out, it's rain alone. full: each picture uncovered whole, and
// onPicture told when it will be (ms from now) and for how long.
export function startMatrix(container, nextPicture, full = false, onPicture = null) {
  const reveal = !!nextPicture;
  const kind = { reveal, full: reveal && full, all: pref('matrixColour') === 'all' };
  const g = glCanvas(container, VS(kind), FS(kind), { antialias: false });
  if (!g) return null;
  const { gl, prog } = g;
  const { data: cells, kept, half, round, fall } = makeCells(kind);
  // From one picture to the next.
  const stay = kind.full ? 2 * (round + fall) + LOOK_FULL + CODE : round + LOOK;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
  ['aCell', 'aStream', 'aLook'].forEach((name, i) => {
    const at = gl.getAttribLocation(prog, name);
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 48, i * 16);
  });
  const uTime = gl.getUniformLocation(prog, 'uTime');
  gl.uniform3fv(gl.getUniformLocation(prog, 'uHue'), chosen(COLOURS, 'matrixColour'));
  const uKeep = gl.getUniformLocation(prog, 'uKeep'), uSince = gl.getUniformLocation(prog, 'uSince');
  const uFull = gl.getUniformLocation(prog, 'uFull');
  let pictures = null, came = 0, timer = 0;
  const show = () => pictures.forEach((t, i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
  if (reveal) {
    gl.uniform2fv(gl.getUniformLocation(prog, 'uHalf'), half);
    gl.uniform1i(gl.getUniformLocation(prog, 'uOld'), 1);
    gl.uniform1i(gl.getUniformLocation(prog, 'uNew'), 2);
    pictures = [0, 1].map(() => gl.createTexture()); // black to begin with
    show();
    [1, 2].forEach(unit => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    });
    gl.activeTexture(gl.TEXTURE0);
  }
  const change = async () => {
    let wait = 5000; // after one that wouldn't load
    try {
      const url = await nextPicture();
      const img = url && running ? await loadPicture(url) : null;
      if (img && running) {
        pictures.reverse();
        show(); // the new one's unit is left active
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
        gl.activeTexture(gl.TEXTURE0);
        came = performance.now();
        wait = stay * 1000;
        if (kind.full && onPicture) onPicture((round + fall) * 1000, LOOK_FULL * 1000);
      }
      if (img) img.close();
    } catch (e) { /* the next one, then */ }
    if (running) timer = setTimeout(change, wait);
  };
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  let running = true;
  const begin = () => {
    if (!running) return;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawGlyphs());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const t0 = performance.now();
    let drawn = 0;
    (function frame(now) {
      if (!running) return;
      requestAnimationFrame(frame);
      if (reveal && now - drawn < REVEAL_FRAME_MS) return;
      drawn = now;
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, Math.max(0, now - t0) / 1000);
      if (reveal) {
        gl.uniform1f(uSince, came ? Math.max(0, now - came) / 1000 : 0);
        if (kind.full) {
          const at = came ? (came - t0) / 1000 : 1e6;
          gl.uniform3f(uFull, at, at + round, at + round + fall + LOOK_FULL);
        }
        gl.uniform1f(uKeep, 1);
        gl.drawArrays(gl.POINTS, 0, kept);
        gl.uniform1f(uKeep, 0);
      }
      gl.drawArrays(gl.POINTS, kept, cells.length / 12 - kept);
    })(t0);
    if (reveal) timer = setTimeout(change, kind.full ? CODE_FIRST * 1000 : 0);
  };
  // Without the film's font the system's own katakana will do.
  loadFont().then(begin, begin);
  return () => { running = false; clearTimeout(timer); g.dispose(); };
}
