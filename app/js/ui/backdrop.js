// Full-screen ambience from Plex's UltraBlur corner colors, plus a hero image.
//
// Painting a full-screen CSS gradient takes ~2s on a 2022 TV CPU, and even a
// software canvas stretched to full screen costs ~100ms per change. Instead the
// ambience is a 2x2-pixel WebGL canvas (one pixel per corner color): WebGL
// output always lives on the GPU, so the compositor just stretches a 2x2
// texture over the screen and bilinear filtering produces the smooth blend.
// One shared instance sits behind every screen; two layers cross-fade.
import { h } from '../util/dom.js';
import { Trailer } from './trailer.js';
import { W, H } from '../util/screen.js';

// Tizen 6's browser drops a mask from anything on its own graphics layer,
// which the backdrop's picture is while it fades in: its soft left and
// bottom edges showed sharp. There the fade is painted instead, in the
// ambience's colours, over the picture (as for trailers, ui/trailer.js).
export const PAINTED_EDGES = /Tizen [1-6]\./.test(navigator.userAgent);
if (PAINTED_EDGES) document.documentElement.classList.add('painted-edges');
const ambienceChanged = new Set();

const FALLBACK = { topLeft: '1b1f2b', topRight: '0f1118', bottomLeft: '2a2112', bottomRight: '0b0d12' };
const DIM = 0.78; // keep text readable on bright posters

// Settings → Theme → Background: Theme colour. The ambience then ignores the
// artwork and shows the theme's background, a touch lighter at the top left.
let themeBg = null;
function lift(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16 & 255, n >> 8 & 255, n & 255].map(v => Math.round(v + (255 - v) * amount));
}

function rgb(hex) {
  const n = parseInt(hex || '0b0d12', 16);
  return [(n >> 16 & 255) * DIM, (n >> 8 & 255) * DIM, (n & 255) * DIM];
}

function createLayer(parent, className) {
  const canvas = h('canvas', className, parent);
  canvas.width = 2;
  canvas.height = 2;
  const opts = { preserveDrawingBuffer: true, antialias: false, alpha: false, depth: false, stencil: false };
  canvas._gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
  if (!canvas._gl) canvas._ctx = canvas.getContext('2d');
  return canvas;
}

function corners(colors) {
  const c = colors || FALLBACK;
  return themeBg ? [lift(themeBg, 0.06), lift(themeBg, 0.025), lift(themeBg, 0.025), lift(themeBg, 0)]
    : [c.topLeft, c.topRight, c.bottomLeft, c.bottomRight].map(rgb);
}

function paint(canvas, colors) { paintPx(canvas, corners(colors)); }

function paintPx(canvas, px) {
  const gl = canvas._gl;
  if (gl) {
    gl.enable(gl.SCISSOR_TEST);
    px.forEach(([r, g, b], i) => {
      // GL's origin is bottom-left.
      gl.scissor(i % 2, i < 2 ? 1 : 0, 1, 1);
      gl.clearColor(r / 255, g / 255, b / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    return;
  }
  const img = canvas._ctx.createImageData(2, 2);
  px.forEach(([r, g, b], i) => { img.data.set([r, g, b, 255], i * 4); });
  canvas._ctx.putImageData(img, 0, 0);
}

class Ambience {
  constructor(parent) {
    this.el = h('div', 'ambience', parent);
    this.layers = [createLayer(this.el, 'amb-layer on'), createLayer(this.el, 'amb-layer')];
    this.px = corners(null);
    paintPx(this.layers[0], this.px);
    this.front = 0;
    this.key = '';
    this.token = 0;
  }

  set(colors) {
    const key = colors ? colors.topLeft + colors.topRight + colors.bottomLeft + colors.bottomRight : '';
    if (key === this.key) return;
    this.key = key;
    this.colors = colors;
    if (PAINTED_EDGES) {
      // One layer, its colours blended here frame by frame, and the painted
      // edges given the same colours in the same frame: two blends running
      // apart (the compositor's crossfade and this) showed the backdrop's
      // edge as a box while the TV was busy with the next title.
      const from = this.px, to = corners(colors), t0 = performance.now(), token = ++this.token;
      const step = now => {
        if (token !== this.token) return;
        const k = Math.min(1, Math.max(0, now - t0) / 700);
        const q = k * k * (3 - 2 * k);
        this.px = to.map((c, i) => c.map((v, j) => from[i][j] + (v - from[i][j]) * q));
        paintPx(this.layers[0], this.px);
        ambienceChanged.forEach(fn => fn(this.px));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      return;
    }
    const back = 1 - this.front;
    paint(this.layers[back], colors);
    this.layers[back].classList.add('on');
    this.layers[this.front].classList.remove('on');
    this.front = back;
  }
}

let shared = null;

export function setAmbienceTheme(bgHex) {
  if (themeBg === bgHex) return;
  themeBg = bgHex;
  if (shared) { const c = shared.colors; shared.key = '\u0000'; shared.set(c); }
}

// The ambience's colour at a point of the screen (fx, fy from 0 to 1), as
// 'r,g,b': what the trailer's edges blend into (ui/trailer.js).
export function ambienceAt(fx, fy) {
  const px = corners(shared && shared.colors);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // As the GPU stretches the 2×2 canvas: each colour at its pixel's centre
  // (a quarter in), blended between, flat beyond.
  const at = f => Math.max(0, Math.min(1, (f - 0.25) * 2));
  return mix(mix(px[0], px[1], at(fx)), mix(px[2], px[3], at(fx)), at(fy)).map(Math.round).join(',');
}

// Per-screen handle on the shared ambience: remembers the screen's colors so
// they can be restored when the screen comes back to the top.
export function useAmbience(initial) {
  if (!shared) shared = new Ambience(document.body.insertBefore(document.createElement('div'), document.body.firstChild));
  let colors = initial || null;
  return {
    set(c) { colors = c || null; shared.set(colors); },
    restore() { shared.set(colors); },
  };
}

// OLED theme: how much of the shade over a picture it needs for the text to
// read, 0.3 to 1, from how bright it is behind the text (its left and upper
// part; the brightest twentieth aside). Dark pictures keep most of their light.
const SAMPLE_W = 32, SAMPLE_H = 18;
let sampler = null;
// Shrunk by createImageBitmap, away from the page: drawing the full picture
// small held a 2025 TV up 40-60 ms, each time the focus moved on.
async function shadeFor(img) {
  try {
    const small = await createImageBitmap(img, { resizeWidth: SAMPLE_W, resizeHeight: SAMPLE_H, resizeQuality: 'low' });
    if (!sampler) {
      const canvas = document.createElement('canvas');
      canvas.width = SAMPLE_W;
      canvas.height = SAMPLE_H;
      sampler = canvas.getContext('2d', { willReadFrequently: true });
    }
    sampler.clearRect(0, 0, SAMPLE_W, SAMPLE_H);
    sampler.drawImage(small, 0, 0);
    small.close();
    const w = Math.round(SAMPLE_W * 0.6), hh = Math.round(SAMPLE_H * 0.75);
    const d = sampler.getImageData(0, 0, w, hh).data;
    if (d[3] < 255) return 1; // nothing came out: the full shade
    const light = [];
    for (let i = 0; i < d.length; i += 4) light.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
    light.sort((a, b) => a - b);
    return Math.max(0.3, Math.min(1, (light[Math.floor(light.length * 0.95)] - 60) / 80));
  } catch (e) { return 1; } // a picture from elsewhere can't be read
}

export class HeroArt {
  constructor(parent, className) {
    this.el = h('div', className || 'hero-art', parent);
    this.imgs = [h('img', 'hero-img', this.el), h('img', 'hero-img', this.el)];
    this.front = 0;
    this.url = '';
    this.token = 0;
    this.fade = h('div', 'hero-fade', this.el);
    this.trailer = null;
    if (PAINTED_EDGES && /home-art/.test(className || '')) {
      this.edges = edgeLayer(this.el, 'hero-edges');
      this.repaintEdges = px => paintEdgeLayer(this.edges, px || (shared ? shared.px : corners(null)));
      this.offAmbience = () => ambienceChanged.delete(this.repaintEdges);
      this.repaintEdges();
      ambienceChanged.add(this.repaintEdges);
    }
  }

  // Settings → Home → Trailers on Home: item's trailer over the picture once
  // the focus rests (ui/trailer.js); null stops it.
  playTrailer(item) {
    if (!this.trailer) this.trailer = new Trailer(this.el);
    this.trailer.want(item);
  }

  stopTrailer() { if (this.trailer) this.trailer.stop(); }
  destroy() {
    if (this.trailer) this.trailer.destroy();
    if (this.offAmbience) this.offAmbience();
  }

  set(url) {
    if (url === this.url) return;
    this.url = url;
    const token = ++this.token;
    // Taken away (a step between Home's rows): quickly; a new one fades in as usual.
    this.el.classList.toggle('clearing', !url);
    if (!url) {
      this.imgs.forEach(i => i.classList.remove('on'));
      return;
    }
    const back = this.imgs[1 - this.front];
    const loader = new Image();
    loader.src = url;
    const swap = () => {
      if (token !== this.token) return;
      // The new one fades in over the old, which stays solid until it's
      // covered: crossfading both let the background through halfway (a dip,
      // even when a reload brought the same picture at a new address).
      const old = this.imgs[this.front];
      // Still showing (back to a title whose picture was fading out): hide it
      // at once, or adding .on again changes nothing and it's on top at once.
      if (back.classList.contains('on')) {
        back.style.transition = 'none';
        back.classList.remove('on');
        void back.offsetWidth; // apply opacity 0 before the fade
        back.style.transition = '';
      }
      back.src = url;
      back.style.zIndex = 1;
      old.style.zIndex = 0;
      this.front = 1 - this.front;
      if (document.documentElement.classList.contains('theme-oled')) {
        shadeFor(loader).then(k => { if (token === this.token) this.fade.style.setProperty('--shade', k.toFixed(2)); });
      }
      requestAnimationFrame(() => { if (token === this.token) back.classList.add('on'); }); // from opacity 0
      setTimeout(() => { if (this.imgs[this.front] !== old) old.classList.remove('on'); }, 650); // app.css .hero-img: 600 ms
    };
    if (loader.decode) loader.decode().then(swap, () => {});
    else loader.onload = swap;
  }
}

// The backdrop's soft left and bottom edges where masks don't work
// (PAINTED_EDGES): the ambience as it is at each point, see-through where the
// picture shows, drawn by WebGL so it stays on the GPU (a 2D canvas, redrawn
// for every title, cost the TV 150 ms a step). Over .home-art: 1344 × 756 at
// the screen's top right.
const EDGE_VS = 'attribute vec2 p; varying vec2 uv; void main() { uv = vec2(p.x, -p.y) * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
const EDGE_FS = `precision mediump float;
varying vec2 uv;
uniform vec3 c0, c1, c2, c3; // the ambience's corners, as its 2x2 canvas has them
uniform vec4 box;            // the art on the screen: x, y, width, height (0 to 1)
void main() {
  vec2 f = box.xy + uv * box.zw;
  vec2 t = clamp((f - 0.25) * 2.0, 0.0, 1.0);
  vec3 amb = mix(mix(c0, c1, t.x), mix(c2, c3, t.x), t.y) / 255.0;
  float s = clamp(uv.x / 0.42, 0.0, 1.0) * clamp((1.0 - uv.y) / 0.45, 0.0, 1.0);
  float a = 1.0 - s;
  gl_FragColor = vec4(amb * a, a);
}`;

function edgeLayer(parent, className) {
  const canvas = h('canvas', className, parent);
  canvas.width = 168;
  canvas.height = 95;
  const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, depth: false, stencil: false });
  if (!gl) return canvas;
  const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, EDGE_VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, EDGE_FS));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.uniform4f(gl.getUniformLocation(prog, 'box'), (W - 1344) / W, 0, 1344 / W, 756 / H);
  canvas._edge = { gl, at: ['c0', 'c1', 'c2', 'c3'].map(n => gl.getUniformLocation(prog, n)) };
  return canvas;
}

function paintEdgeLayer(canvas, px) {
  const e = canvas._edge;
  if (!e) return;
  px.forEach((c, i) => e.gl.uniform3f(e.at[i], c[0], c[1], c[2]));
  e.gl.drawArrays(e.gl.TRIANGLE_STRIP, 0, 4);
}
