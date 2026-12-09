// A black hole with a glowing disc of gas round it, as the light really
// bends: the black shadow; the far side of the disc lifted over the top and
// under the bottom; a thin ring of light that has gone round the hole; the
// stars and the galaxy behind smeared into arcs near its edge. The disc
// swirls, faster further in, glowing at its own temperature, its near side
// brighter and bluer coming towards us, all of it reddened climbing out of
// the hole's pull. Seen from nearly edge on, the camera drifting slowly round.
//
// How: a ray of light passing the hole stays in one plane, and how it bends
// depends only on how far off centre it was aimed (b). So once, at the
// start, light's path from the camera is worked out for each b (the orbit
// equation for light, u'' + u = 1.5 u² with u = 1/r, the hole's radius 1):
// u along the angle it has gone round, into a texture (16 bits in two
// channels), with where it got away to (or that it fell in) in another. The
// rows crowd round the photon sphere's b (√27/2), where the paths change
// fastest, so the ring stays sharp. Each pixel then finds where its ray's
// plane cuts the disc and looks up how far out it is there: a few lookups,
// no tracing.
//
// The frame is drawn bright (unclipped) into a texture, then a glow of two
// blurred, smaller copies of its brightest parts goes over it, and only then
// is it brought into range. WebGL 1 may have no float textures to draw into
// (Tizen 6), so the bright frame is kept in ordinary 8-bit ones as c/(1+c):
// exact enough in the dark, and room up to about 250 for the brightest gas.
import { glCanvas } from './glsaver.js';
import { NOISE } from './scenes.js';

const NB = 256, NP = 512, BMAX = 26, PHIMAX = 4 * Math.PI;
const RIN = 3, ROUT = 15;    // the disc, in the hole's radius (the innermost orbit, 3)
const DIST = 30;             // the camera's distance from the hole
const TANV = 0.4;            // tan of half the view's height
// Rows by b: b = BC + A sinh(K (x - X0)) for x from 0 to 1, crowded at BC.
const BC = 1.5 * Math.sqrt(3), K = 7;
const X0 = (() => {
  // b(0) = 0 and b(1) = BMAX: X0 where sinh(K(1-X0)) / sinh(K X0) = (BMAX - BC) / BC.
  let lo = 0.001, hi = 0.999;
  for (let i = 0; i < 60; i++) {
    const x = (lo + hi) / 2;
    if (Math.sinh(K * (1 - x)) / Math.sinh(K * x) > (BMAX - BC) / BC) lo = x; else hi = x;
  }
  return (lo + hi) / 2;
})();
const A = BC / Math.sinh(K * X0);
const W = 864, H = 486;      // the frame (all a TV's GPU keeps up with); the glow about a quarter and a tenth of it
const G1 = [240, 135], G2 = [80, 45];

function table() {
  const paths = new Uint8Array(NP * NB * 4), ends = new Uint8Array(NB * 4);
  const sub = 8, steps = NP * sub, h = PHIMAX / steps;
  const put = (arr, i, v) => { const n = Math.round(Math.min(Math.max(v, 0), 1) * 65535); arr[i] = n >> 8; arr[i + 1] = n & 255; };
  const f = (u, du) => [du, -u + 1.5 * u * u];
  for (let j = 0; j < NB; j++) {
    const b = Math.max(BC + A * Math.sinh(K * (j / (NB - 1) - X0)), 1e-3);
    // From the camera, inwards: u = 1/DIST, du/dphi from the orbit's energy.
    let u = 1 / DIST, du = Math.sqrt(Math.max(1 / (b * b) - u * u + u * u * u, 0)), end = PHIMAX, fell = 0, done = false;
    for (let i = 0; i <= steps; i++) {
      if (i % sub === 0 && i / sub < NP) put(paths, ((j * NP) + i / sub) * 4, done ? (fell ? 1 : 0) : u);
      if (done || i === steps) continue;
      const k1 = f(u, du), k2 = f(u + h / 2 * k1[0], du + h / 2 * k1[1]), k3 = f(u + h / 2 * k2[0], du + h / 2 * k2[1]), k4 = f(u + h * k3[0], du + h * k3[1]);
      const was = u;
      u += h / 6 * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
      du += h / 6 * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
      if (u >= 1) { fell = 1; done = true; end = (i + 1) * h; }
      // Away: where within the step it crossed u = 0, or the stars behind
      // jump from one row to the next in rings.
      else if (u <= 0) { done = true; end = (i + was / (was - u)) * h; }
    }
    if (!done) fell = 1; // still going round at the end: as good as fallen in
    put(ends, j * 4, end / PHIMAX);
    ends[j * 4 + 2] = fell * 255;
    ends[j * 4 + 3] = 255;
  }
  for (let i = 3; i < paths.length; i += 4) paths[i] = 255;
  return { paths, ends };
}

const QUAD_VS = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';
const f1 = n => n.toFixed(5);
// Bright colour into 8 bits and back.
const ENCODE = 'vec4 enc(vec3 c) { return vec4(c / (1.0 + c), 1.0); }'
  + 'vec3 dec3(vec4 e) { return e.rgb / max(1.0 - e.rgb, 0.004); }';
const FS = NOISE + ENCODE + 'uniform sampler2D uPaths, uEnds, uGal, uDisc; uniform vec3 uCam, uE1, uE2; uniform float uYaw;'
  + 'const float NB = ' + f1(NB) + ', NP = ' + f1(NP) + ', BMAX = ' + f1(BMAX) + ', PHIMAX = ' + f1(PHIMAX) + ', RIN = ' + f1(RIN) + ', ROUT = ' + f1(ROUT) + ';'
  + 'const float BC = ' + f1(BC) + ', BK = ' + f1(K) + ', BX0 = ' + f1(X0) + ', BA = ' + f1(A) + ', DIST = ' + f1(DIST) + ', TANV = ' + f1(TANV) + ';'
  + 'float dec(vec4 c) { return (c.r * 65280.0 + c.g * 255.0) / 65535.0; }'
  // The row of the table for b (asinh, which GLSL ES 1 hasn't got).
  + 'float rowOf(float b) { float x = (b - BC) / BA; return BX0 + log(x + sqrt(x * x + 1.0)) / BK; }'
  // u at angle phi in row y (0..NB-1): four texels, mixed here (mixing the
  // two halves of a 16-bit number in the texture would garble it).
  + 'float pathU(float phi, float y) {'
  + '  vec2 p = vec2(phi / PHIMAX * (NP - 1.0), y), i = floor(p), f = p - i, s = vec2(1.0 / NP, 1.0 / NB);'
  + '  vec2 c = (i + 0.5) * s;'
  + '  return mix(mix(dec(texture2D(uPaths, c)), dec(texture2D(uPaths, c + vec2(s.x, 0.0))), f.x),'
  + '    mix(dec(texture2D(uPaths, c + vec2(0.0, s.y))), dec(texture2D(uPaths, c + s)), f.x), f.y); }'
  // The gas at p (in the disc's plane), turning at w: a pattern dragged
  // round, in two phases that take turns so it never winds too tight.
  // ring: the part that depends only on how far out (baked, below), one for each phase.
  + 'float gas(vec2 p, float w, float t, vec2 ring) { float m = 0.0;'
  + '  for (int i = 0; i < 2; i++) { float ph = fract(t / 40.0 + float(i) * 0.5), a = -w * ph * 40.0, c = cos(a), s = sin(a);'
  + '    vec2 q = vec2(c * p.x - s * p.y, s * p.x + c * p.y);'
  + '    m += (0.5 * noise(q * 1.1 + float(i) * 7.0) + 0.3 * noise(q * 3.1 + 3.0) + 0.2 * (i == 0 ? ring.x : ring.y)) * (1.0 - abs(ph * 2.0 - 1.0)); }'
  + '  return m; }'
  // What's behind, in direction d: stars of all brightnesses, and the band
  // of a galaxy across the sky (drawn once, below).
  + 'vec3 sky(vec3 d) {'
  + '  vec3 col = vec3(0.0);'
  + '  vec2 g = vec2(atan(d.y, d.x), asin(clamp(d.z, -1.0, 1.0)));'
  // The stars by cells of space round us, not of longitude and latitude,
  // which crowd together at the poles into a ring.
  + '  for (int i = 0; i < 2; i++) {'
  + '    float sc = i == 0 ? 260.0 : 110.0;'
  + '    vec3 q = d * sc, c = floor(q); vec2 cc = vec2(c.x + 0.37 * c.z, c.y - 0.61 * c.z);'
  + '    float h = hash(cc + float(i) * 17.0);'
  + '    float lim = i == 0 ? 0.972 : 0.992;'
  + '    float st = step(lim, h) * smoothstep(0.5, 0.05, length(q - c - 0.5)) * (0.3 + 1.7 * pow(hash(cc + 3.0), 4.0)) * (i == 0 ? 1.0 : 2.2);'
  + '    col += st * mix(vec3(1.0, 0.82, 0.62), vec3(0.7, 0.82, 1.0), hash(cc + 9.0));'
  + '  }'
  + '  return col + texture2D(uGal, vec2(g.x / 6.28318 + 0.5, g.y / 3.14159 + 0.5)).rgb / 8.0; }'
  + 'void main() {'
  // The pixel's ray from the camera, DIST out: its angle off the hole, and
  // so how far off centre it would pass (b).
  + '  vec2 s = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y * 2.0 * TANV; float sl = length(s), ang = atan(sl), t = uTime;'
  + '  float bb = DIST * sin(ang) / sqrt(1.0 - 2.0 / DIST);'
  + '  vec3 side = sl > 1e-5 ? (s.x * uE1 + s.y * uE2) / sl : uE1;'
  + '  float y = clamp(rowOf(bb), 0.0, 1.0) * (NB - 1.0);'
  // Where the ray ends: round to an angle and away, or fallen in.
  + '  float end, fell;'
  + '  if (bb < BMAX) {'
  + '    float y0 = floor(y); vec4 e0 = texture2D(uEnds, vec2((y0 + 0.5) / NB, 0.5)), e1 = texture2D(uEnds, vec2((min(y0 + 1.0, NB - 1.0) + 0.5) / NB, 0.5));'
  + '    end = mix(dec(e0), dec(e1), y - y0) * PHIMAX; fell = y - y0 < 0.5 ? e0.b : e1.b; }'
  + '  else { end = 3.14159 - ang; fell = 0.0; }'
  // The disc is the plane z = 0: the ray's plane cuts it every half turn.
  + '  float phi0 = atan(-uCam.z, side.z); if (phi0 < 0.0) phi0 += 3.14159;'
  + '  vec3 col = vec3(0.0); float clear = 1.0;'
  + '  float cy = cos(uYaw), sy = sin(uYaw);'
  + '  for (int k = 0; k < 3; k++) {'
  + '    float phi = phi0 + float(k) * 3.14159;'
  + '    if (phi > end || bb >= BMAX) break;'
  + '    float u = pathU(phi, y);'
  + '    if (u <= 0.0) continue;'
  + '    float r = 1.0 / u;'
  + '    if (r < RIN - 0.2 || r > ROUT) continue;'
  + '    vec3 p = (cos(phi) * uCam + sin(phi) * side) * r;'
  // Orbit speed, and the shift: towards us bluer and brighter, and redder
  // climbing out of the hole's pull.
  + '    float v = min(sqrt(0.5 / (r - 1.0)), 0.7), gam = 1.0 / sqrt(1.0 - v * v);'
  + '    vec3 dir = normalize(vec3(-p.y, p.x, 0.0));'
  + '    float shift = sqrt(1.0 - 1.0 / r) / (gam * (1.0 - v * dot(dir, normalize(DIST * uCam - p))));'
  // Hottest a little out from the inner edge (thin disc), cooler outwards.
  + '    float heat = pow(r / RIN, -0.75) * pow(max(1.0 - sqrt(RIN / r), 0.0), 0.25) * 2.2;'
  + '    vec3 rad = texture2D(uDisc, vec2((r - RIN + 0.2) / (ROUT - RIN + 0.2), 0.25)).rgb;' // the bands, and the gas's rings
  + '    float m = rad.r * (0.7 + 0.6 * gas(vec2(cy * p.x - sy * p.y, sy * p.x + cy * p.y), v / r, t, rad.gb));'
  + '    float a = smoothstep(RIN - 0.2, RIN + 0.5, r) * smoothstep(ROUT, ROUT - 5.0, r) * (0.45 + 0.55 * m);'
  // Inner gas near white, the edge a deep orange.
  + '    float T = 1000.0 + 2400.0 * heat * shift;'
  + '    col += clear * texture2D(uDisc, vec2((T - 1000.0) / 19000.0, 0.75)).rgb * 1.9 * pow(shift, 2.7) * (0.12 + heat * heat) * (0.35 + 0.9 * m) * a;'
  + '    clear *= 1.0 - a * 0.85;'
  + '  }'
  // Behind: on its way out along where it got to; none in the shadow.
  + '  if (fell < 0.5) {'
  + '    vec3 d = cos(end) * uCam + sin(end) * side;'
  + '    d = vec3(cy * d.x - sy * d.y, sy * d.x + cy * d.y, d.z);'
  + '    col += clear * sky(d);'
  + '  }'
  + '  gl_FragColor = enc(col);'
  + '}';
// What depends only on how far out in the disc, or on the gas's temperature,
// worked out once into two rows (2048 across) the frame looks up: the rings
// of brighter and darker gas and the gas's own rings in one, the colour of
// light at a temperature (1000 to 20000 K) in the other.
const DISC = NOISE + 'const float RIN = ' + f1(RIN) + ', ROUT = ' + f1(ROUT) + ';'
  // Light at a temperature (kelvin), brightest channel 1 (Tanner Helland's fit).
  + 'vec3 blackbody(float T) {'
  + '  float k = clamp(T, 1000.0, 40000.0) / 100.0;'
  + '  float r = k <= 66.0 ? 1.0 : clamp(1.292936 * pow(k - 60.0, -0.1332048), 0.0, 1.0);'
  + '  float g = k <= 66.0 ? clamp(0.3900816 * log(k) - 0.6318414, 0.0, 1.0) : clamp(1.1298909 * pow(k - 60.0, -0.0755148), 0.0, 1.0);'
  + '  float bl = k >= 66.0 ? 1.0 : k <= 19.0 ? 0.0 : clamp(0.5432068 * log(k - 10.0) - 1.1962541, 0.0, 1.0);'
  + '  return vec3(r, g, bl); }'
  // Rings of brighter and darker gas round the disc.
  + 'float bands(float r) {'
  + '  return (0.45 * noise(vec2(r * 1.7, 0.5)) + 0.3 * noise(vec2(r * 4.3, 1.5)) + 0.22 * noise(vec2(r * 10.3, 2.5)) + 0.14 * noise(vec2(r * 27.7, 3.5))) / 1.11; }'
  + 'void main() {'
  + '  float x = (gl_FragCoord.x - 0.5) / (uRes.x - 1.0);'
  + '  if (gl_FragCoord.y < 1.0) { float r = RIN - 0.2 + x * (ROUT - RIN + 0.2);'
  + '    gl_FragColor = vec4(bands(r), noise(vec2(r * 9.0, 0.0)), noise(vec2(r * 9.0, 1.0)), 1.0); }'
  + '  else gl_FragColor = vec4(blackbody(1000.0 + 19000.0 * x), 1.0);'
  + '}';
// The band of a galaxy across the sky, blue and violet with dark lanes of
// dust, in direction d. It doesn't change, so it's drawn once at the start
// into a map of the sky (longitude across, latitude up; 8 times as bright,
// for the 8 bits) that the frame looks up.
const GALAXY = NOISE + 'void main() {'
  + '  float lon = (gl_FragCoord.x / uRes.x - 0.5) * 6.28318, lat = (gl_FragCoord.y / uRes.y - 0.5) * 3.14159;'
  + '  vec3 d = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat)), col = vec3(0.0);'
  + '  vec3 n = normalize(vec3(0.25, 0.55, 0.8));'
  + '  vec3 a1 = normalize(cross(n, vec3(0.0, 0.0, 1.0))), a2 = cross(n, a1);'
  + '  float off = dot(d, n), along = atan(dot(d, a1), dot(d, a2));'
  + '  float band = exp(-off * off / 0.01);'
  + '  vec2 bp = vec2(along * 3.0, off * 14.0);'
  + '  float neb = fbm(bp * 1.7);'
  + '  float dust = smoothstep(0.45, 0.7, fbm(bp * 3.1 + 11.0));'
  + '  col += band * (vec3(0.012, 0.012, 0.025) + vec3(0.035, 0.025, 0.05) * neb * neb) * (1.0 - 0.8 * dust);'
  + '  gl_FragColor = vec4(col * 8.0, 1.0);'
  + '}';
// A smaller, blurred copy (9 taps of the one before); from the frame itself
// (uBright 1), only what's bright, so the stars don't get halos.
const BLUR_FS = 'precision mediump float; uniform sampler2D uSrc; uniform vec2 uRes; uniform float uBright;' + ENCODE
  + 'void main() {'
  + '  vec2 uv = gl_FragCoord.xy / uRes, px = 1.5 / uRes; vec3 c = vec3(0.0);'
  + '  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += dec3(texture2D(uSrc, uv + vec2(float(x), float(y)) * px)) * ((x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0));'
  + '  c /= 16.0;'
  + '  if (uBright > 0.5) c = max(c - 0.5, 0.0);'
  + '  gl_FragColor = enc(c);'
  + '}';
// The frame with its glow, brought into range.
const OUT_FS = 'precision mediump float; uniform sampler2D uFull, uG1, uG2; uniform vec2 uRes;' + ENCODE
  + 'float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }'
  + 'void main() {'
  + '  vec2 uv = gl_FragCoord.xy / uRes;'
  + '  vec3 c = dec3(texture2D(uFull, uv)) + 0.35 * dec3(texture2D(uG1, uv)) + 0.35 * dec3(texture2D(uG2, uv));'
  + '  c = pow(1.0 - exp(-1.1 * c), vec3(1.0 / 1.5));'
  + '  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);'
  + '}';

let cached = null;
export function startBlackHole(container) {
  const g = glCanvas(container, QUAD_VS, FS, { antialias: false }, [W, H]);
  if (!g) return null;
  const { gl, prog } = g;
  if (!cached) cached = table();
  const made = [];
  const texture = (data, w, h, filter) => {
    const tx = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, filter));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(p => gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE));
    made.push(tx);
    return tx;
  };
  const target = (w, h) => {
    const tx = texture(null, w, h, gl.LINEAR), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tx, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tx, fb, w, h };
  };
  const paths = texture(cached.paths, NP, NB, gl.NEAREST), ends = texture(cached.ends, NB, 1, gl.NEAREST);
  const full = target(W, H), glow1 = target(G1[0], G1[1]), glow2 = target(G2[0], G2[1]);
  const shader = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
  const program = fs => {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, QUAD_VS));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    return p;
  };
  const blur = program(BLUR_FS), out = program(OUT_FS), bake = program(GALAXY), discBake = program(DISC);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  [prog, blur, out].forEach(p => {
    const a = gl.getAttribLocation(p, 'aPos');
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  });
  const un = (p, n) => gl.getUniformLocation(p, n);
  // The galaxy, once (repeating round the sky, so no seam behind).
  const galaxy = target(1024, 512);
  gl.bindTexture(gl.TEXTURE_2D, galaxy.tx);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  { const a = gl.getAttribLocation(bake, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); }
  gl.useProgram(bake);
  gl.uniform2f(un(bake, 'uRes'), 1024, 512);
  gl.bindFramebuffer(gl.FRAMEBUFFER, galaxy.fb);
  gl.viewport(0, 0, 1024, 512);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteProgram(bake);
  const disc = target(2048, 2);
  { const a = gl.getAttribLocation(discBake, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); }
  gl.useProgram(discBake);
  gl.uniform2f(un(discBake, 'uRes'), 2048, 2);
  gl.bindFramebuffer(gl.FRAMEBUFFER, disc.fb);
  gl.viewport(0, 0, 2048, 2);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteProgram(discBake);
  gl.useProgram(prog);
  gl.uniform2f(un(prog, 'uRes'), W, H);
  gl.uniform1i(un(prog, 'uPaths'), 0);
  gl.uniform1i(un(prog, 'uEnds'), 1);
  gl.uniform1i(un(prog, 'uGal'), 3);
  gl.uniform1i(un(prog, 'uDisc'), 4);
  const uTime = un(prog, 'uTime'), uCam = un(prog, 'uCam'), uE1 = un(prog, 'uE1'), uE2 = un(prog, 'uE2'), uYaw = un(prog, 'uYaw');
  gl.useProgram(blur);
  gl.uniform1i(un(blur, 'uSrc'), 0);
  const bRes = un(blur, 'uRes'), bBright = un(blur, 'uBright');
  gl.useProgram(out);
  gl.uniform2f(un(out, 'uRes'), W, H);
  gl.uniform1i(un(out, 'uFull'), 0);
  gl.uniform1i(un(out, 'uG1'), 1);
  gl.uniform1i(un(out, 'uG2'), 2);
  const bind = (unit, tx) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); };
  const into = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : W, t ? t.h : H); };
  const from = Math.random() * 600;
  let running = true;
  const t0 = performance.now();
  (function frame(now) {
    if (!running) return;
    const t = from + (now - t0) / 1000;
    // The camera: DIST out, always nearly edge on (the thin disc straight
    // across, its far side arched over the top), rising and settling a
    // little, the disc level, drifting slowly round.
    const height = 3 + 1.2 * Math.sin(t * 0.021);
    const tilt = (90 - height) * Math.PI / 180, roll = 0.02 * Math.sin(t * 0.031);
    const cam = [0, -Math.sin(tilt), Math.cos(tilt)];
    let up = [-cam[2] * cam[0], -cam[2] * cam[1], 1 - cam[2] * cam[2]];
    const ul = Math.hypot(up[0], up[1], up[2]); up = up.map(x => x / ul);
    const right = [up[1] * cam[2] - up[2] * cam[1], up[2] * cam[0] - up[0] * cam[2], up[0] * cam[1] - up[1] * cam[0]];
    const c = Math.cos(roll), s = Math.sin(roll);
    into(full);
    gl.useProgram(prog);
    bind(0, paths); bind(1, ends); bind(3, galaxy.tx); bind(4, disc.tx);
    gl.uniform3fv(uCam, cam);
    gl.uniform3fv(uE1, right.map((x, i) => c * x + s * up[i]));
    gl.uniform3fv(uE2, up.map((x, i) => c * x - s * right[i]));
    gl.uniform1f(uYaw, t * 0.045);
    gl.uniform1f(uTime, t);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // The glow: a quarter and a twelfth the size, each blurred.
    gl.useProgram(blur);
    [[full, glow1], [glow1, glow2]].forEach(([src, dst]) => {
      into(dst);
      bind(0, src.tx);
      gl.uniform2f(bRes, dst.w, dst.h);
      gl.uniform1f(bBright, src === full ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    into(null);
    gl.useProgram(out);
    bind(0, full.tx); bind(1, glow1.tx); bind(2, glow2.tx);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    requestAnimationFrame(frame);
  })(t0);
  return () => {
    running = false;
    made.forEach(tx => gl.deleteTexture(tx));
    [full, glow1, glow2, galaxy, disc].forEach(t => gl.deleteFramebuffer(t.fb));
    [blur, out].forEach(p => gl.deleteProgram(p));
    g.dispose();
  };
}
