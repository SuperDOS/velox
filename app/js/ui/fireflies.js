// Fireflies: a summer meadow, a pond or a clearing in the forest under
// tonight's real sky (nightsky.js). In layers, so the flies have somewhere to
// be: the sky with the moon and the Milky Way, the stars, the far land and the
// near one (both painted beforehand, tools/nightground.js), and grass blade by
// blade in three depths. We drift slowly from side to side, the nearer the
// layer the more.
//
// The flies are unhurried, each in its own way: most glow softly as they
// drift, some light up as they rise a little, some sit in the grass and
// breathe, a few give two or three soft blinks. Between glows an ember stays,
// so the eye can follow one. The brightest light the grass and field round them.
//
// Kept light for a TV: the sky is drawn once a minute into a texture, the
// water at half size, and the flies' light on the field worked out on a coarse
// mesh rather than for every pixel.
import { glCanvas } from './glsaver.js';
import { makeSky } from './nightsky.js';
import { pref } from '../util/prefs.js';
import { DEV } from '../config.js';
import { warn } from '../util/log.js';

export const FLY_PLACES = { meadow: 'Meadow', pond: 'Pond', clearing: 'Forest clearing' };
const HORIZON = 292;                                // px from the foot of the screen
const FAR = 12, FIELD = 38, GRASS = [66, 88, 115];  // px each layer drifts to each side: ridges and wood, field, grass
const BLADES = [1500, 1000, 620], SEGMENTS = 5;
const HEAD = [0, 0.4, 0.75, 0.83, 0.92, 1];         // a stalk's corners, close together over its seed head
const SKY_MS = 60000;
// The painted strips: their foot and top from the horizon, px; and what makes
// a full moon's land a moonless one's: colour × (a + b × colour), per channel.
const STRIP_LEFT = 50, STRIP_W = 2020, BRIGHT = '2.8'; // STRIP_LEFT: how much of it is off the screen's left
const LAND = {
  meadow: [{ foot: -30, top: 230, a: [1.174, 1.151, 1.037], b: [-2.696, -1.429, -0.77] }, { foot: -292, top: 330, a: [0.806, 0.877, 0.843], b: [-0.516, -0.415, -0.541] }],
  pond: [{ foot: -30, top: 330, a: [1.047, 1.043, 0.947], b: [-2.364, -1.268, -0.665] }, { foot: -292, top: 60, a: [0.723, 0.85, 0.779], b: [-0.484, -0.608, -0.677] }],
  clearing: [{ foot: -60, top: 788, a: [0.763, 0.783, 0.786], b: [-0.65, -0.307, -0.276] }, { foot: -292, top: 788, a: [0.647, 0.735, 0.713], b: [0, -0.116, -0.228] }],
};
const GRASS_TALL = { meadow: [1, 0], pond: [0.9, 0.5], clearing: [0.72, 0.5] }; // how tall, how much lower in the middle

const NOISE = 'precision highp float;'
  + 'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }'
  + 'float perm(float x) { return mod((x * 34.0 + 1.0) * x, 289.0); }'
  + 'float lattice(vec2 i) { i = mod(i, 289.0); return fract(perm(perm(i.x) + i.y) * 0.0346021); }'
  + 'float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);'
  + '  return mix(mix(lattice(i), lattice(i + vec2(1.0, 0.0)), f.x), mix(lattice(i + vec2(0.0, 1.0)), lattice(i + vec2(1.0, 1.0)), f.x), f.y); }';
const MOON_AT = 'const vec2 moonAt = vec2(1.38, 0.78);';
const QUAD_VS = 'attribute vec2 aPos; varying vec2 vUv; void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }';
const COPY_FS = 'precision mediump float; uniform sampler2D uTex; varying vec2 vUv; void main() { gl_FragColor = texture2D(uTex, vUv); }';

// uView: latitude, sidereal time, the way we face, the tilt (nightsky.js's
// camera); uMoon: 1 if it's up, its phase (0 new, 0.5 full), how it leans (nightsky.js moonLean), how much is lit.
const SKY_FS = NOISE + MOON_AT + 'uniform vec4 uView, uMoon; varying vec2 vUv;'
  + 'void main() {'
  + '  vec2 u = vUv; float x = u.x * 1.7778, lit = uMoon.w;'
  + '  vec3 col = mix(vec3(0.05, 0.105, 0.15), vec3(0.011, 0.02, 0.05), pow(clamp((u.y - 0.22) / 0.78, 0.0, 1.0), 0.62));'
  + '  col += vec3(0.02, 0.05, 0.045) * exp(-abs(u.y - 0.33) * 7.0);'
  // The Milky Way, where it is tonight, when the moon doesn't drown it: this
  // pixel's way back through the stars' camera to the sky's own coordinates,
  // then how far from the galaxy's plane.
  + '  vec2 s = (vec2(x, u.y) - vec2(0.8889, 0.5)) / 0.6;'
  + '  vec3 fh = vec3(sin(uView.z), cos(uView.z), 0.0), right = vec3(cos(uView.z), -sin(uView.z), 0.0);'
  + '  vec3 v = normalize(cos(uView.w) * fh + vec3(0.0, 0.0, sin(uView.w)) + s.x * right + s.y * (vec3(0.0, 0.0, cos(uView.w)) - sin(uView.w) * fh));'
  + '  float ch = v.z * cos(uView.x) - v.y * sin(uView.x), sh = -v.x, cl = cos(uView.y), sl = sin(uView.y);'
  + '  vec3 e = vec3(cl * ch + sl * sh, sl * ch - cl * sh, v.y * cos(uView.x) + v.z * sin(uView.x));'
  + '  float off = dot(e, vec3(-0.8676, -0.1981, 0.4560)), along = dot(e, vec3(-0.0549, -0.8734, -0.4838));'
  + '  vec2 q = vec2(atan(dot(e, vec3(-0.4941, 0.4448, -0.7470)), along) * 5.0, off * 9.0);'
  + '  float puff = noise(q * 1.3 + 40.0) * 0.55 + noise(q * 3.1 + 11.0) * 0.3 + noise(q * 7.0 + 70.0) * 0.15;'
  + '  float dust = smoothstep(0.45, 0.75, noise(q * vec2(1.1, 2.6) + 90.0)) * exp(-off * off * 160.0);'
  + '  float band = exp(-off * off * 26.0) * (0.35 + 0.95 * puff) * (0.825 + 0.375 * along) * (1.0 - 0.6 * dust);'
  + '  col += vec3(0.034, 0.038, 0.05) * band * (1.0 - 0.8 * lit) * smoothstep(0.2, 0.6, u.y);'
  // The moon: a ball with the sun on it from one side. The light comes in lower
  // and lower towards the line between day and night, so it fades into it, and
  // the ground's unevenness makes that line ragged. Shaded as lunar photos are
  // (Lunar-Lambert): near full, flat all over; at half, brightest at the edge.
  // The halo follows how much is lit. Near new it isn't in the night sky at all
  // (it sets with the sun); a thin crescent's dark side is only a breath of
  // earthshine, never a disc of its own.
  + '  const float R = 0.034; vec2 m = vec2(x, u.y) - moonAt; float r = length(m), c = cos(6.2832 * uMoon.y);'
  + '  col += (vec3(0.25, 0.3, 0.38) * exp(-r * 9.0) * 0.6 + vec3(0.02, 0.028, 0.036)) * lit;'
  + '  float whole = 1.0 - smoothstep(R - 0.0008, R + 0.0008, r), disc = whole * uMoon.x;'
  + '  float lc = cos(uMoon.z), ls = sin(uMoon.z); vec2 d = vec2(m.x * lc + m.y * ls, m.y * lc - m.x * ls) / R;'
  + '  float z = sqrt(max(1.0 - dot(d, d), 0.0)), rough = noise(d * 9.0 + 31.0) * 0.5 + noise(d * 19.0 + 3.0) * 0.5 - 0.5;'
  + '  float sun = d.x * sin(6.2832 * uMoon.y) - z * c; sun += 0.13 * rough * (1.0 - smoothstep(0.1, 0.6, sun)); float low = max(sun, 0.0);'
  + '  float even = mix(0.45, 1.0, lit * lit), day = pow(clamp(even * 2.0 * low / (low + z + 0.05) + (1.0 - even) * low, 0.0, 1.0), 0.6) * smoothstep(-0.06, mix(0.1, 0.3, smoothstep(0.03, 0.4, lit)), sun);'
  // Its seas, and a rougher shore between them.
  + '  float seas = smoothstep(0.42, 0.62, noise(d * 1.7 + 5.0) * 0.7 + 0.3 * noise(d * 4.5 + 9.0));'
  + '  vec3 face = vec3(0.9, 0.91, 0.84) * (1.0 - 0.2 * seas) * (0.94 + 0.08 * noise(d * 11.0)) * (0.88 + 0.12 * z);'
  + '  col = mix(col, mix(col + vec3(0.012, 0.015, 0.02) * (1.0 - lit), face, day), disc);'
  + '  col += vec3(0.55, 0.6, 0.65) * 0.22 * uMoon.x * (1.0 - lit) * exp(-max(r - R, 0.0) * 60.0)'
  + '    * smoothstep(-0.2, 0.9, dot(normalize(d + 1e-4), vec2(uMoon.y < 0.5 ? 1.0 : -1.0, 0.0))) * (1.0 - whole * (1.0 - day));'
  + '  gl_FragColor = vec4(col + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);'
  + '}';

// The brightest flies' places (px) and light, and how much they light a spot, over a round wide.x by wide.y.
const GLOW = 'uniform vec3 uFlies[8]; const vec3 FLY = vec3(0.72, 0.95, 0.22);'
  + 'float glow(vec2 at, vec2 wide) { float s = 0.0;'
  + '  for (int i = 0; i < 8; i++) { vec2 d = (at - uFlies[i].xy) / wide; s += uFlies[i].z * exp(-dot(d, d)); } return s; }';

// A painted strip: aPos over it, 0 to 1; uStrip: foot and top (px from the screen's foot), drift, how much the flies light it.
const LAND_VS = 'precision highp float; attribute vec2 aPos; uniform vec4 uStrip; varying vec2 vUv; varying float vGlow;' + GLOW
  + 'void main() {'
  + '  vec2 at = vec2(aPos.x * 1920.0, mix(uStrip.x, uStrip.y, aPos.y));'
  + '  vUv = vec2((at.x + uStrip.z + ' + STRIP_LEFT + '.0) / ' + STRIP_W + '.0, 1.0 - aPos.y);'
  + '  vGlow = uStrip.w > 0.0 ? uStrip.w * glow(at + vec2(0.0, 26.0), vec2(130.0, 48.0)) : 0.0;' // in a pool on the ground under each
  + '  gl_Position = vec4(at.x / 960.0 - 1.0, at.y / 540.0 - 1.0, 0.0, 1.0);'
  + '}';
const LAND_FS = 'precision highp float; uniform sampler2D uTex; uniform vec3 uA, uB; uniform float uLit; varying vec2 vUv; varying float vGlow;'
  + 'void main() {'
  + '  vec4 c = texture2D(uTex, vUv);'
  + '  c.rgb *= mix(uA + uB * c.rgb, vec3(1.0), uLit) / ' + BRIGHT + ';'
  + '  c.rgb += vec3(0.72, 0.95, 0.22) * vGlow * c.a * (0.012 + 1.6 * c.g);'
  + '  gl_FragColor = c;'
  + '}';

// The pond, at half size: what's behind it upside down, shaken by small
// ripples, finer the farther off. uPond: seconds, drift, moonlight.
const POND_FS = NOISE + GLOW + 'uniform sampler2D uTex; uniform vec3 uPond;'
  + 'void main() {'
  + '  vec2 at = gl_FragCoord.xy * 2.0; float t = uPond.x, line = ' + (HORIZON - 6) + '.0, d = line - at.y;'
  + '  if (d < 0.0) { gl_FragColor = vec4(0.0); return; }'
  + '  float v = d / 1080.0, far = 1.0 / (v + 0.02), x = (at.x + uPond.y) / 1080.0, each = far * far / 540.0;'
  + '  float rip = (noise(vec2(x * 9.0 + t * 0.12, far * 3.0 + t * 0.35)) - 0.5) * (1.0 - smoothstep(0.2, 0.5, each * 3.0));'
  + '  float rip2 = (noise(vec2(x * 26.0 - t * 0.2, far * 8.0 - t * 0.5)) - 0.5) * (1.0 - smoothstep(0.2, 0.5, each * 8.0));'
  // Where a breath of wind roughens it.
  + '  float wind = smoothstep(0.45, 0.75, noise(vec2(x * 1.6 + t * 0.03, v * 14.0 - t * 0.02)));'
  + '  float shake = smoothstep(0.0, 0.1, v) * (0.35 + 0.9 * wind);'
  + '  float up = max(d + (rip * 34.0 + rip2 * 16.0) * shake, 0.0);'
  + '  vec3 col = texture2D(uTex, vec2((at.x + (rip * 9.0 + rip2 * 5.0) * shake) / 1920.0, (line + up) / 1080.0)).rgb;'
  // We see into it more the nearer it is, and it's dark.
  + '  col *= mix(0.86, 0.5, smoothstep(0.0, 0.25, v)) * (1.0 + 0.5 * rip2 * shake);'
  + '  col += vec3(0.012, 0.022, 0.026) * wind * smoothstep(0.0, 0.03, v);'
  // The moon, broken up by the ripples.
  + '  if (uPond.z > 0.0) {'
  + '    float glint = smoothstep(0.62, 0.85, noise(vec2(x * 34.0 + t * 0.25, far * 5.0 + t * 0.6)) * 0.6 + 0.4 * noise(vec2(x * 70.0 - t * 0.3, d * 0.22 - t * 0.7)));'
  + '    float k = (at.x - 1490.0) / (60.0 + 0.5 * d);'
  + '    col += vec3(0.5, 0.56, 0.6) * uPond.z * glint * exp(-k * k) * smoothstep(0.02, 0.2, v) * 0.55;'
  + '  }'
  // The flies light the mist over it and the water under them.
  + '  col += FLY * 0.05 * glow(at + vec2(0.0, 24.0), vec2(95.0, 60.0));'
  + '  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;'
  + '  gl_FragColor = vec4(col, 1.0) * smoothstep(0.0, 1.5, d);'
  + '}';

// aFly: px from the left and the foot, the halo's px, light.
const FLY_VS = 'precision highp float; attribute vec4 aFly; attribute vec3 aCol; uniform float uScale; varying vec4 vCol; varying float vPx;'
  + 'void main() {'
  + '  gl_Position = aFly.w > 0.004 ? vec4(aFly.x / 960.0 - 1.0, aFly.y / 540.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);'
  + '  gl_PointSize = vPx = aFly.z * uScale; vCol = vec4(aCol, aFly.w);'
  + '}';
// A small hot core, a close glow and a wide faint one, gone before the edge.
const FLY_FS = 'precision highp float; varying vec4 vCol; varying float vPx;'
  + 'void main() {'
  + '  float r = length(gl_PointCoord - 0.5) * 2.0, edge = 1.0 - smoothstep(0.45, 1.0, r), q = r * vPx * 0.5;'
  + '  float core = exp(-q * q / max(vPx * vPx * 0.0011, 1.1)), halo = 0.42 * exp(-r * r * 26.0) + 0.15 * exp(-r * r * 5.0);'
  + '  gl_FragColor = vec4((mix(vCol.rgb, vec3(0.95, 1.0, 0.68), 0.75) * core + vCol.rgb * halo * edge) * vCol.a, 1.0);'
  + '}';

// Summer grass: thin blades that arch over in tufts, and a few stalks with
// small seed heads, barely moving in the night air. aBlade: where it stands (px
// from the middle), its height, how it bends, how far up this corner is;
// aEdge: half its width there, to this side; three numbers of its own.
// uGrass: seconds, drift, nearness (0 to 1), moonlight.
const BLADE_VS = 'precision highp float; attribute vec4 aBlade, aEdge; uniform vec4 uGrass; varying vec2 vEdge; varying vec3 vCol;' + GLOW
  + 'void main() {'
  + '  float t = uGrass.x, e = aBlade.w, h = aBlade.y, x = aBlade.x;'
  + '  float gust = 0.3 * sin(x * 0.009 - t * 0.11) + 0.2 * sin(x * 0.0047 - t * 0.067 + 2.0);'
  + '  float bend = aBlade.z + 0.12 * gust + 0.012 * sin(t * (0.8 + aEdge.y) + aEdge.w);'
  + '  vec2 p = vec2(960.0 + x - uGrass.y + bend * h * e * e, -6.0 + h * (e - 0.28 * bend * bend * e * e * e));'
  + '  vec2 along = normalize(vec2(2.0 * bend * e, 1.0 - 0.84 * bend * bend * e * e));'
  + '  float side = aEdge.x + sign(aEdge.x);'
  + '  p += vec2(along.y, -along.x) * side;'
  + '  vEdge = vec2(side, abs(aEdge.x));'
  + '  vec3 tip = mix(vec3(0.065, 0.115, 0.075), vec3(0.13, 0.2, 0.175), uGrass.w) * (0.55 + 0.75 * aEdge.y) * (1.0 - 0.45 * uGrass.z);'
  + '  vec3 col = mix(vec3(0.006, 0.013, 0.012) * (1.6 - uGrass.z), tip, e * e * 0.85 + (1.0 - uGrass.z) * 0.12);'
  // By the flies near it: greener than their own light, more on the upper half.
  + '  vCol = col + vec3(0.42, 0.72, 0.13) * glow(p, vec2(105.0)) * (0.05 + 0.3 * e) * (0.5 + 0.7 * aEdge.z);'
  + '  gl_Position = vec4(p / vec2(960.0, 540.0) - 1.0, 0.0, 1.0);'
  + '}';
const BLADE_FS = 'precision highp float; varying vec2 vEdge; varying vec3 vCol;'
  + 'void main() { float a = clamp(vEdge.y - abs(vEdge.x) + 0.5, 0.0, 1.0); gl_FragColor = vec4(vCol * a, a); }';

const between = (lo, hi) => lo + (hi - lo) * Math.random();
const ease = x => { const k = Math.min(Math.max(x, 0), 1); return k * k * (3 - 2 * k); };

// The moon's phase on date: 0 new, 0.25 first quarter, 0.5 full, 0.75 last
// quarter. Days since a known new moon (6 January 2000, 18:14 UTC) over the
// average lunar month; within about half a day of the real thing.
function moonPhase(date) {
  const p = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 / 29.530588853) % 1;
  return p < 0 ? p + 1 : p;
}

// n flies between y0 and y1 (px from the foot), their halos h0 to h1 px. way:
// drift, a long soft glow on the wing; rise, brighter and shorter, going up a
// little; rest, sitting, its light breathing; blink, a few soft pulses.
function swarm(n, [y0, y1], [h0, h1], peak) {
  return Array.from({ length: n }, () => {
    const k = Math.random(), way = k < 0.5 ? 'drift' : k < 0.7 ? 'rise' : k < 0.88 ? 'rest' : 'blink';
    // Seconds the light takes to come, stays, takes to go, and it's dark.
    const [come, stay, go, dark] = {
      drift: [between(1.2, 2.2), between(1, 3.2), between(1.8, 3.2), between(2.5, 7)],
      rise: [between(0.5, 0.9), between(0.5, 1.1), between(1.3, 2.2), between(4, 8)],
      rest: [between(1.6, 2.6), between(3, 7), between(2, 3.5), between(2, 5)],
      blink: [0.35, between(1.6, 2.6), between(0.8, 1.4), between(4, 8)],
    }[way];
    const every = come + stay + go + dark;
    return {
      x: between(-80, 2000), y: way === 'rest' ? y0 + (y1 - y0) * between(0, 0.45) : between(y0, y1), // the sitting ones are down in the grass
      halo: between(h0, h1), peak: peak * between(0.6, 1) * (way === 'rise' ? 1 : 0.85),
      s: [between(0, 6.28), between(0, 6.28), between(0.6, 1.4), between(0.6, 1.4)], way,
      colour: Math.random() < 0.15 ? [1, 0.78, 0.25] : [0.72 + between(-0.08, 0.1), 0.95, 0.22 + between(-0.04, 0.06)],
      every, phase: between(0, every), come, stay, go,
      over: between(14, 70), // how far below it the water is, for its reflection
      at: [0, 0, 0, 0],
    };
  });
}

// Where it is and how bright, into f.at.
function move(f, t, drift) {
  const size = f.halo / 60, w = f.way === 'rest' ? 0 : 26 * (0.6 + size), [a, b, c, d] = f.s;
  const x = f.x - drift + w * (2.4 * Math.sin(t * 0.09 * c + a) + 0.8 * Math.sin(t * 0.23 * d + b));
  let y = f.y + w * (0.8 * Math.sin(t * 0.13 * d + b) + 0.22 * Math.sin(t * 0.34 * c + a));
  const p = t + f.phase, turn = Math.floor(p / f.every), now = p - turn * f.every, lit = f.come + f.stay + f.go;
  // Not as bright every time, nor every time at all.
  const dice = Math.sin(turn * 12.9898 + a * 78.2) * 43758.5453, k = dice - Math.floor(dice);
  let light = now < f.come + f.stay ? ease(now / f.come) : 1 - ease((now - f.come - f.stay) / f.go);
  light *= light;
  if (f.way === 'rest') light *= 0.8 + 0.2 * Math.sin(t * 1.3 * c + b);
  else if (f.way === 'blink') light *= 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.cos((now - f.come) * 6.2832 / 1.15), 2);
  light *= k < 0.12 ? 0 : 0.55 + 0.45 * k;
  // It goes up as it shines, and sinks back in the dark.
  y += (f.way === 'rise' ? 34 : f.way === 'drift' ? 10 : 0) * size * (ease(now / lit) - ease((now - lit) / (f.every - lit)));
  const ember = f.halo > 40 ? 0.05 : 0; // in between, on the nearer ones
  f.at[0] = x; f.at[1] = y; f.at[2] = f.halo; f.at[3] = (ember + (1 - ember) * light) * f.peak;
}

// One depth of grass: eight numbers a corner (BLADE_VS), two corners at each height.
function makeGrass(layer, [tall, dip]) {
  const near = layer / 2, n = BLADES[layer], out = new Float32Array(n * (SEGMENTS + 1) * 2 * 8);
  const hills = Array.from({ length: 14 }, Math.random); // where it grows thicker
  const clump = x => { const p = (x + 1120) / 2240 * 12, i = Math.max(0, Math.min(12, Math.floor(p))); return hills[i] + (hills[i + 1] - hills[i]) * ease(p - i); };
  const tufts = Array.from({ length: 90 }, () => [Math.random(), 0.008 + 0.014 * Math.random()]);
  let o = 0;
  for (let i = 0; i < n; i++) {
    let at = Math.random();
    if (Math.random() < 0.55) { const tuft = tufts[Math.floor(at * 90)]; at = tuft[0] + (Math.random() + Math.random() - 1) * tuft[1]; }
    const x = (at - 0.5) * 2240, thick = clump(x), r2 = Math.random(), r3 = Math.random(), head = Math.random() > 0.93, own = Math.random() * 6.28;
    const h = (52 + 26 * near + (90 + 100 * near) * thick * thick) * (0.5 + 0.65 * r2) * (head ? 1.3 : 1)
      * tall * (1 - dip * (1 - ease((Math.abs(x) / 1000 - 0.15) / 0.7)));
    const bend = (r3 - 0.5) * (head ? 0.5 : 1.5);
    for (let k = 0; k <= SEGMENTS; k++) {
      const e = head ? HEAD[k] : k / SEGMENTS;
      let wide = Math.max(0.05, (0.9 + 1.5 * near) * (1 - e * e * 0.9));
      // Its head: slim and rough, over the top.
      if (head) wide = Math.max(0.6, 0.7 * wide) + (e > 0.75 ? (1.6 + 1.6 * near) * Math.sin(Math.PI * (e - 0.75) / 0.25) : 0);
      [-1, 1].forEach(side => { out.set([x, h, bend, e, side * wide, r2, r3, own], o); o += 8; });
    }
  }
  return out;
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(src));
  img.src = src;
});

let lastPlace = '';
function pickPlace() {
  if (DEV && window.__flyPlace) return window.__flyPlace; // dev tools
  if (FLY_PLACES[pref('flyPlace')]) return pref('flyPlace');
  const others = Object.keys(FLY_PLACES).filter(p => p !== lastPlace);
  return others[Math.floor(Math.random() * others.length)];
}

export function startFireflies(container) {
  const g = glCanvas(container, QUAD_VS, COPY_FS, { antialias: false });
  if (!g) return null;
  const { gl, canvas } = g;
  const place = lastPlace = pickPlace(), pond = place === 'pond', wood = place === 'clearing';
  const program = (vs, fs) => {
    const shader = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (DEV && !gl.getProgramParameter(p, gl.LINK_STATUS)) warn('fireflies: a shader failed', gl.getProgramInfoLog(p));
    return p;
  };
  // use(prog): on, its uniforms by name; its attributes from a buffer.
  const made = prog => {
    const places = {};
    const u = name => (name in places ? places[name] : (places[name] = gl.getUniformLocation(prog, name)));
    const attributes = (buffer, stride, list) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      list.forEach(([name, size, from]) => {
        const at = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, from * 4);
      });
    };
    return { prog, u, attributes };
  };
  const copy = made(g.prog), skyP = made(program(QUAD_VS, SKY_FS)), landP = made(program(LAND_VS, LAND_FS));
  const flyP = made(program(FLY_VS, FLY_FS)), bladeP = made(program(BLADE_VS, BLADE_FS)), pondP = pond ? made(program(QUAD_VS, POND_FS)) : null;
  const buffer = (data, kind = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(kind, b); gl.bufferData(kind, data, gl.STATIC_DRAW); return b; };
  const texture = (w, h, source) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (source) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (w, h) => {
    const tx = texture(w, h), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
    return { tx, fb, w, h };
  };
  const screen = { fb: null, w: canvas.width, h: canvas.height };
  const into = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); };

  const quad = buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
  const drawQuad = p => { p.attributes(quad, 2, [['aPos', 2, 0]]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };
  // The strips' mesh, fine enough for the flies' light on it.
  const NX = 64, NY = 40, mesh = [], order = [];
  for (let y = 0; y <= NY; y++) for (let x = 0; x <= NX; x++) mesh.push(x / NX, y / NY);
  const cell = (a, across) => [a, a + 1, a + across, a + across, a + 1, a + across + 1];
  for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) order.push(...cell(y * (NX + 1) + x, NX + 1));
  const meshBuf = buffer(new Float32Array(mesh)), meshOrder = buffer(new Uint16Array(order), gl.ELEMENT_ARRAY_BUFFER);
  const grassBufs = BLADES.map((n, i) => buffer(makeGrass(i, GRASS_TALL[place])));
  const bladeOrder = new Uint16Array(BLADES[0] * SEGMENTS * 6);
  for (let i = 0; i < BLADES[0]; i++) for (let k = 0; k < SEGMENTS; k++) bladeOrder.set(cell((i * (SEGMENTS + 1) + k) * 2, 2), (i * SEGMENTS + k) * 6);
  const grassOrder = buffer(bladeOrder, gl.ELEMENT_ARRAY_BUFFER);

  // The flies along the wood's foot, over the field, and among the grass
  // (behind and before its middle layer). In the forest some are up between
  // the trees; over the pond, low across the water.
  const distant = swarm(wood ? 90 : 110, wood ? [270, 440] : [268, 326], [18, 30], 0.8);
  const middle = swarm(wood ? 58 : 52, wood ? [120, 400] : [120, 300], [48, 84], 0.9);
  const close = [swarm(6, [50, 230], [110, 170], 0.9), swarm(4, [40, 190], [170, 240], 0.85)];
  const lamps = middle.concat(close[0], close[1]);
  const flyData = new Float32Array(distant.length * 7), flyBuf = gl.createBuffer();

  const phase = DEV && window.__moonPhase != null ? window.__moonPhase : moonPhase(new Date()); // __moonPhase: dev tools
  const part = 0.5 - 0.5 * Math.cos(2 * Math.PI * phase), up = part > 0.03, moon = up ? part : 0;
  const stars = makeSky(gl, 'precision highp float; uniform float uTime;' + MOON_AT + 'const float moonUp = ' + (up ? '1.0' : '0.0') + ', moonLit = ' + moon.toFixed(3) + ';',
    (ctx, vs, fs) => program(vs, fs));
  const skyT = target(1280, 720), mirror = pond ? target(960, 540) : null, water = pond ? target(960, HORIZON / 2) : null;

  let running = true, skyAt = -Infinity, land = null;
  const flies8 = new Float32Array(24);
  const paintSky = () => {
    const v = stars.view();
    into(skyT);
    gl.disable(gl.BLEND);
    gl.useProgram(skyP.prog);
    gl.uniform4f(skyP.u('uView'), v.lat, v.lst, v.face, v.tilt);
    gl.uniform4f(skyP.u('uMoon'), up ? 1 : 0, phase, stars.lean(phase), moon);
    drawQuad(skyP);
  };
  const over = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA), add = () => gl.blendFunc(gl.ONE, gl.ONE);
  const drawCopy = tx => { gl.useProgram(copy.prog); gl.bindTexture(gl.TEXTURE_2D, tx); drawQuad(copy); };
  const drawLand = (i, drift, lit) => {
    if (!land) return;
    const L = LAND[place][i];
    over();
    gl.useProgram(landP.prog);
    gl.bindTexture(gl.TEXTURE_2D, land[i]);
    gl.uniform4f(landP.u('uStrip'), HORIZON + L.foot, HORIZON + L.top, drift, lit);
    gl.uniform3fv(landP.u('uA'), L.a);
    gl.uniform3fv(landP.u('uB'), L.b);
    gl.uniform1f(landP.u('uLit'), moon);
    gl.uniform3fv(landP.u('uFlies'), flies8);
    landP.attributes(meshBuf, 2, [['aPos', 2, 0]]);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, meshOrder);
    gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);
  };
  // reflect(f): where its mirror image is, or null for none.
  const drawFlies = (list, scale, reflect) => {
    let n = 0;
    list.forEach(f => {
      const at = reflect ? reflect(f) : f.at;
      if (!at) return;
      flyData.set(at, n * 7); flyData.set(f.colour, n * 7 + 4);
      n++;
    });
    add();
    gl.useProgram(flyP.prog);
    gl.uniform1f(flyP.u('uScale'), scale);
    gl.bindBuffer(gl.ARRAY_BUFFER, flyBuf);
    gl.bufferData(gl.ARRAY_BUFFER, flyData, gl.DYNAMIC_DRAW);
    flyP.attributes(flyBuf, 7, [['aFly', 4, 0], ['aCol', 3, 4]]);
    gl.drawArrays(gl.POINTS, 0, n);
  };
  const drawGrass = (i, t, sway) => {
    over();
    gl.useProgram(bladeP.prog);
    gl.uniform4f(bladeP.u('uGrass'), t, sway * GRASS[i], i / 2, moon);
    gl.uniform3fv(bladeP.u('uFlies'), flies8);
    bladeP.attributes(grassBufs[i], 8, [['aBlade', 4, 0], ['aEdge', 4, 4]]);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, grassOrder);
    gl.drawElements(gl.TRIANGLES, BLADES[i] * SEGMENTS * 6, gl.UNSIGNED_SHORT, 0);
  };
  // The sky, the stars and the far land with its flies.
  const behind = (t, sway, scale) => {
    gl.disable(gl.BLEND);
    drawCopy(skyT.tx);
    gl.enable(gl.BLEND);
    add();
    stars.draw(t, scale);
    drawLand(0, sway * FAR, 0);
    drawFlies(distant, scale);
  };
  const from = Math.random() * 600, t0 = performance.now();
  const frame = now => {
    if (!running) return;
    requestAnimationFrame(frame);
    const t = from + Math.max(0, now - t0) / 1000, sway = Math.sin(t * 0.028);
    distant.forEach(f => move(f, t, sway * FAR * 1.3));
    middle.forEach(f => move(f, t, sway * FIELD * 1.15));
    close[0].forEach(f => move(f, t, sway * 77));
    close[1].forEach(f => move(f, t, sway * 101));
    // The eight brightest light what's round them, less the nearer they are to
    // being ninth, so none comes or goes at once.
    const much = f => f.at[2] * f.at[3];
    lamps.sort((a, b) => much(b) - much(a));
    const ninth = much(lamps[8]);
    for (let i = 0; i < 8; i++) {
      const f = lamps[i], m = much(f);
      flies8[i * 3] = f.at[0]; flies8[i * 3 + 1] = f.at[1]; flies8[i * 3 + 2] = m > 0 ? f.at[3] * (1 - ninth / m) : 0;
    }
    if (now - skyAt > SKY_MS) { paintSky(); skyAt = now; }
    if (pond) {
      into(mirror);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 135, 960, 180); // all that's seen in the water
      behind(t, sway, 0.5);
      gl.disable(gl.SCISSOR_TEST);
      into(water);
      gl.disable(gl.BLEND);
      gl.useProgram(pondP.prog);
      gl.bindTexture(gl.TEXTURE_2D, mirror.tx);
      gl.uniform3f(pondP.u('uPond'), t % 3600, sway * FIELD, moon);
      gl.uniform3fv(pondP.u('uFlies'), flies8);
      drawQuad(pondP);
    }
    into(screen);
    behind(t, sway, 1);
    if (pond) {
      over();
      gl.viewport(0, 0, screen.w, HORIZON);
      drawCopy(water.tx);
      gl.viewport(0, 0, screen.w, screen.h);
      // Each fly over the water, in it.
      drawFlies(middle, 1, f => {
        const y = 2 * Math.min(f.y - f.over, HORIZON - 14) - f.at[1];
        return y < HORIZON - 10 ? [f.at[0] + 2.5 * Math.sin(t * 1.7 + f.s[0] * 9), y + 2 * Math.sin(t * 1.2 + f.s[1] * 7), f.at[2] * 0.9, f.at[3] * 0.42] : null;
      });
    }
    drawLand(1, sway * FIELD, 1);
    drawFlies(middle, 1);
    drawGrass(0, t, sway);
    drawFlies(close[0], 1);
    drawGrass(1, t, sway);
    drawFlies(close[1], 1);
    drawGrass(2, t, sway);
  };
  // In from black once the land is there (without it, if it won't load).
  canvas.style.opacity = 0;
  canvas.style.transition = 'opacity 1.2s linear';
  Promise.all(['far', 'near'].map(l => loadImage('img/night-' + place + '-' + l + '.webp'))).then(images => {
    if (running) land = images.map(img => texture(0, 0, img));
  }).catch(e => warn('fireflies: no land', e.message)).then(() => {
    if (!running) return;
    requestAnimationFrame(now => { frame(now); canvas.style.opacity = 1; });
  });
  return () => { running = false; stars.dispose(); g.dispose(); };
}
