// The night sky over the Fireflies' meadow, pond or clearing (fireflies.js): the real stars to
// magnitude 5, as they stand now, for a rough idea of where the TV is. The
// TV's time zone gives one of four bands (Settings → Screensaver → Night sky
// can set one): far north and north look north, at the Plough turning
// around the Pole Star; the tropics and the south look south, where the
// Southern Cross is. Longitude comes from the time zone's offset, close
// enough for the sky's turn. The stars are points drawn each frame over the
// sky, so it turns with the clock, and the land is drawn over them; hidden
// behind the moon, dimmer and twinklier low down.
import { STARS, ZONES } from './skydata.js';
import { pref } from '../util/prefs.js';
import { DEV } from '../config.js';

export const SKY_BANDS = {
  far: { name: 'Far north', lat: 58, face: 0 },
  north: { name: 'North', lat: 40, face: 0 },
  tropics: { name: 'Tropics', lat: 5, face: 180 },
  south: { name: 'South', lat: -34, face: 180 },
};
const ZONE_BAND = { F: 'far', T: 'tropics', S: 'south' };

function zoneName() {
  try { if (window.tizen && tizen.time) return tizen.time.getLocalTimezone(); } catch (e) {}
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
  return '';
}

// The band the time zone is in: 'far', 'north', 'tropics' or 'south'.
export function zoneBand() {
  const zone = zoneName();
  for (const k in ZONES) if ((' ' + ZONES[k] + ' ').indexOf(' ' + zone + ' ') >= 0) return ZONE_BAND[k];
  if (/^(Australia|Antarctica)\/|^NZ/.test(zone)) return 'south'; // old names zone.tab hasn't got
  return 'north';
}

// The band in use: the setting, or the time zone's.
export function skyBand() {
  if (DEV && window.__skyBand) return window.__skyBand; // dev tools
  const p = pref('nightSky');
  return SKY_BANDS[p] ? p : zoneBand();
}

// East longitude from the time zone's standard offset (summer time aside).
function longitude() {
  const y = new Date().getFullYear();
  const std = Math.max(new Date(y, 0, 1).getTimezoneOffset(), new Date(y, 6, 1).getTimezoneOffset());
  return -std / 4; // minutes west → degrees east
}

// Local sidereal time in radians at ms since 1970.
function siderealTime(ms, lon) {
  const d = ms / 86400000 + 2440587.5 - 2451545;
  const deg = (280.46061837 + 360.98564736629 * d + lon) % 360;
  return (deg < 0 ? deg + 360 : deg) * Math.PI / 180;
}

// How the moon leans: the way to its lit side when it's waxing (the way to its
// sunset side), in radians anticlockwise from the screen's right. Upright in
// the north as it's highest, upside down in the south; it leans one way
// rising and the other setting, and in the tropics lies on its side.
// phase: 0 new, 0.5 full. The moon stands in one place in the picture, whatever the hour.
const LOW = 12 * Math.PI / 180, // as good as down
  TILT = 23.44 * Math.PI / 180;
function moonLean(ms, phase, lat, lst) {
  // Near enough: the sun and the moon both on the ecliptic (the moon is within 5° of it).
  const sun = (280.46 + 0.9856474 * (ms / 86400000 + 2440587.5 - 2451545)) * Math.PI / 180;
  const l = sun + phase * 2 * Math.PI;
  const dec = Math.asin(Math.sin(TILT) * Math.sin(l)), ra = Math.atan2(Math.cos(TILT) * Math.sin(l), Math.cos(l));
  const turn = 2 * Math.PI;
  let h = ((lst - ra) % turn + turn) % turn; // how far past due south (north, down there) it is
  const most = Math.acos(Math.max(-1, Math.min(1, (Math.sin(LOW) - Math.sin(lat) * Math.sin(dec)) / (Math.cos(lat) * Math.cos(dec)))));
  if (h > Math.PI) h -= turn;
  // It's always night here: by day, or with the moon down, as at the nearest
  // hour it's up in the dark (a crescent's lit side is never on top then).
  const past = phase * turn; // the sun is this far ahead of it
  let from = Math.max(-most, Math.PI / 2 - past), to = Math.min(most, 1.5 * Math.PI - past);
  if (from > to) from = to = phase < 0.5 ? most : -most;
  if (h < from || h > to) {
    const off = a => Math.abs(Math.atan2(Math.sin(h - a), Math.cos(h - a)));
    h = off(from) < off(to) ? from : to;
  }
  // How far straight up is turned from the way to the Pole Star, then from
  // there to the ecliptic, along which the light comes.
  const pole = Math.atan2(Math.sin(h), Math.tan(lat) * Math.cos(dec) - Math.sin(dec) * Math.cos(h));
  const along = Math.atan2(Math.sin(TILT) * Math.cos(l), Math.cos(TILT)); // the ecliptic's slope against due east there
  return -pole - along;
}

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function decode() {
  const n = STARS.length / 6;
  const out = new Float32Array(n * 4);
  const v = (i, w) => { let x = 0; for (let k = 0; k < w; k++) x = x * 64 + A.indexOf(STARS[i + k]); return x; };
  for (let s = 0; s < n; s++) {
    const i = s * 6;
    out[s * 4] = v(i, 2) / 10 * Math.PI / 180;            // right ascension
    out[s * 4 + 1] = (v(i + 2, 2) / 10 - 90) * Math.PI / 180; // declination
    out[s * 4 + 2] = v(i + 4, 1) / 10 - 1.5;                // magnitude
    out[s * 4 + 3] = v(i + 5, 1) / 10 - 0.4;                // B-V colour
  }
  return out;
}

// A camera with a 112° wide view, tilted up so the horizon sits at a fifth
// of the screen's height, behind the hills and trees.
const FOCAL = 0.6;   // in screen heights
const HORIZON = 0.2; // of the height, from the bottom

// prelude: GLSL with moonAt, the moon's centre, moonUp, 1.0 if it's in the sky
// (the stars behind it hidden), and moonLit, how much of it is lit (it drowns
// the faint ones); uTime comes with it.
function vertexShader(prelude) {
  return prelude
    + 'attribute vec4 aStar; uniform float uLat, uLst, uFace, uTilt, uScale;'
    + 'varying float vLight; varying vec3 vCol;'
    + 'void main() {'
    + '  float h = uLst - aStar.x, dec = aStar.y;'
    + '  vec3 v = vec3(-cos(dec) * sin(h), sin(dec) * cos(uLat) - cos(dec) * sin(uLat) * cos(h), sin(dec) * sin(uLat) + cos(dec) * cos(uLat) * cos(h));' // east, north, up
    + '  vec3 fh = vec3(sin(uFace), cos(uFace), 0.0), right = vec3(cos(uFace), -sin(uFace), 0.0);'
    + '  vec3 fwd = cos(uTilt) * fh + vec3(0.0, 0.0, sin(uTilt)), up = -sin(uTilt) * fh + vec3(0.0, 0.0, cos(uTilt));'
    + '  float z = dot(v, fwd);'
    + '  vec2 s = ' + FOCAL.toFixed(3) + ' * vec2(dot(v, right), dot(v, up)) / max(z, 0.001);'
    + '  float x = s.x + 0.8889, y = s.y + 0.5;'
    + '  bool hidden = z <= 0.05 || v.z < 0.0 || abs(s.x) > 0.9 || y > 1.01 || (moonUp > 0.5 && length(vec2(x, y) - moonAt) < 0.042);'
    + '  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(s.x / 0.8889, s.y * 2.0, 0.0, 1.0);'
    + '  float low = 1.0 - clamp(v.z / 0.5, 0.0, 1.0);' // 1 at the horizon, 0 from 30° up
    + '  float seed = fract(aStar.x * 13.7 + aStar.y * 7.3);'
    + '  float tw = 1.0 - (0.12 + 0.35 * low) * (0.5 + 0.5 * sin(uTime * (1.5 + 3.0 * seed) + seed * 60.0));'
    + '  vLight = clamp(1.2 - (aStar.z + 1.0) * 0.12, 0.42, 1.0) * (1.0 - 0.5 * low * low) * tw * (1.0 - 0.45 * moonLit * smoothstep(3.0, 4.2, aStar.z));'
    + '  vCol = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.82, 0.62), clamp((aStar.w + 0.2) / 1.8, 0.0, 1.0));'
    + '  gl_PointSize = hidden ? 0.0 : 3.5 + max(0.0, 4.0 - aStar.z) * 2.4; gl_PointSize *= uScale;'
    + '}';
}
const FS = 'precision mediump float; varying float vLight; varying vec3 vCol;'
  + 'void main() {'
  + '  float r = length(gl_PointCoord - 0.5) * 2.0;'
  + '  float a = smoothstep(0.75, 0.15, r) * 0.75 + (1.0 - r) * (1.0 - r) * 0.5;'
  + '  gl_FragColor = vec4(vCol * vLight * min(a, 1.0), 1.0);'
  + '}';

// The sky for this scene's GL context: view() is where we look (radians, for
// the Milky Way), draw(seconds, scale) adds the stars (blend
// one, one already on), dispose() frees them.
export function makeSky(gl, prelude, program) {
  const band = SKY_BANDS[skyBand()];
  const prog = program(gl, vertexShader(prelude), FS);
  const data = decode();
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const aStar = gl.getAttribLocation(prog, 'aStar');
  const u = name => gl.getUniformLocation(prog, name);
  const uTime = u('uTime');
  const uLst = u('uLst');
  gl.useProgram(prog);
  gl.uniform1f(u('uLat'), band.lat * Math.PI / 180);
  gl.uniform1f(u('uFace'), band.face * Math.PI / 180);
  gl.uniform1f(u('uTilt'), Math.atan((0.5 - HORIZON) / FOCAL));
  const lon = longitude();
  const skyMs = () => Date.now() + (DEV && window.__skyHours ? window.__skyHours * 3600000 : 0); // __skyHours: dev tools
  const lst = () => siderealTime(skyMs(), lon);
  const uScale = u('uScale');
  const count = data.length / 4;
  let leans = null; // how the moon leans now
  return {
    // Asked once a minute; at most 3° further each time: from one night to the
    // next, and passing overhead in the tropics, it swings half round at once.
    lean(phase) {
      const to = moonLean(skyMs(), phase, band.lat * Math.PI / 180, lst());
      if (leans == null) leans = to;
      const by = Math.atan2(Math.sin(to - leans), Math.cos(to - leans)), most = 3 * Math.PI / 180;
      leans += Math.max(-most, Math.min(most, by));
      return leans;
    },
    view: () => ({ lat: band.lat * Math.PI / 180, lst: lst(), face: band.face * Math.PI / 180, tilt: Math.atan((0.5 - HORIZON) / FOCAL) }),
    draw(seconds, scale = 1) {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aStar);
      gl.vertexAttribPointer(aStar, 4, gl.FLOAT, false, 0, 0);
      gl.uniform1f(uTime, seconds);
      gl.uniform1f(uLst, lst());
      gl.uniform1f(uScale, scale);
      gl.drawArrays(gl.POINTS, 0, count);
    },
    dispose() { gl.deleteBuffer(buf); gl.deleteProgram(prog); },
  };
}
