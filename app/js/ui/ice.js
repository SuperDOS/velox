// Waves under fresh ice, from straight above: a thin sheet, cracked all over, that
// gives as the swell rolls by beneath it. Each piece between the cracks tips as one
// flat plate and catches the light as one, so a wave shows as plates going light
// and dark in turn, with its edges always along the cracks.
//
// The ice itself is worked out once, into two textures the size of the screen (too
// slow for a TV in every frame): how it looks, and for each spot where its plate
// lies in the waves' way. A frame then only works out the waves. The colours go
// slowly from one light to the next.
import { glCanvas } from './glsaver.js';
import { NOISE } from './scenes.js';
import { warn } from '../util/log.js';

const VS = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';

// What both textures share: a spot of the ice (p), turned so that x runs along the
// crests, down to the right, and bent a little (w); and the plate it's on.
const ICE = NOISE
  + 'vec2 cell(vec2 i) { return vec2(lattice(i), lattice(i + 57.0)); }'
  // x: how far to the nearest crack, px; y, z: the middle of the plate. by: how many plates, each way.
  + 'vec3 plate(vec2 p, vec2 by) { p *= by; vec2 n = floor(p), f = p - n, mg, mr; float md = 8.0;'
  + '  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 g = vec2(float(i), float(j)), r = g + cell(n + g) - f; float d = dot(r, r); if (d < md) { md = d; mr = r; mg = g; } }'
  + '  md = 8.0;'
  + '  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 g = mg + vec2(float(i), float(j)), r = g + cell(n + g) - f, e = r - mr; if (dot(e, e) > 0.0001) { e = normalize(e); md = min(md, dot(0.5 * (mr + r), e) / length(e * by)); } }'
  + '  return vec3(md * 1080.0, (p + mr) / by); }'
  + 'vec2 turned(vec2 p) { return vec2(dot(p, vec2(0.80, -0.60)), dot(p, vec2(0.60, 0.80))); }'
  + 'vec2 bent(vec2 p) { return turned(p) + 0.17 * (vec2(fbm(p * 2.2 + 4.0), fbm(p * 2.2 + 31.0)) - 0.5) + 0.030 * (vec2(fbm(p * 17.0 + 9.0), fbm(p * 17.0 + 60.0)) - 0.5); }'
  + 'const vec2 BIG = vec2(3.5, 12.0), SMALL = vec2(7.0, 21.0);';

// Red: the cracks; green: grain; blue: frost; alpha: fainter cracks, seen where it's light.
const LOOKS = ICE
  + 'void main() {'
  + '  vec2 p = gl_FragCoord.xy / 1080.0 + 3.0, w = bent(p);'
  + '  float big = plate(w, BIG).x, small = plate(w + 4.0, SMALL).x;'
  + '  float here = smoothstep(0.25, 0.7, fbm(p * 3.1 + 80.0)), there = smoothstep(0.35, 0.7, fbm(p * 4.3 + 120.0));'
  + '  float mottle = fbm(p * 24.0), speck = noise(p * 210.0) * 0.6 + noise(p * 380.0) * 0.4;'
  + '  float grain = 0.55 * mottle + 0.45 * speck + 0.5 * smoothstep(0.70, 0.9, speck) * smoothstep(0.4, 0.65, mottle);'
  // Frost, gathered in long torn drifts.
  + '  float drift = fbm(vec2(w.x * 1.1, w.y * 3.4) + 200.0), torn = fbm(w * vec2(44.0, 78.0) + 300.0), bits = noise(w * vec2(170.0, 290.0)) * 0.5 + noise(p * 400.0 + 7.0) * 0.5;'
  + '  float frost = smoothstep(0.50, 0.72, drift) * (0.3 * smoothstep(0.25, 0.75, torn) + 0.9 * smoothstep(0.5, 0.95, bits * 0.7 + torn * 0.5));'
  + '  gl_FragColor = vec4(exp(-big * big / 0.8) * (0.3 + 0.6 * here) + 0.08 * exp(-big / 5.0) * here, grain, min(frost, 1.0), exp(-small * small / 0.6) * (0.25 + 0.75 * there));'
  + '}';
// Where the plates lie, across the crests of the two swells (red, green) and, the
// smaller ones, of the first (blue); alpha: how much light a plate catches.
const LIES = ICE
  + 'void main() {'
  + '  vec2 w = bent(gl_FragCoord.xy / 1080.0 + 3.0);'
  + '  vec2 big = plate(w, BIG).yz, small = plate(w + 4.0, SMALL).yz - 4.0;'
  + '  vec3 at = vec3(dot(big, vec2(0.10, 1.0)), dot(big, vec2(-0.24, 1.0)), dot(small, vec2(0.10, 1.0)));'
  + '  gl_FragColor = vec4((at - 3.4) / 3.0, hash(floor(big * 97.0)) * 0.6 + 0.4 * hash(floor(small * 97.0)));'
  + '}';

const FS = 'precision highp float; uniform float uTime; uniform sampler2D uLooks, uLies, uSoft; uniform vec3 uDeep, uMid, uPale; uniform float uFrost;'
  + 'void main() {'
  + '  vec2 uv = gl_FragCoord.xy / vec2(1920.0, 1080.0), p = uv * vec2(1.7778, 1.0);'
  // We drift a little over it, so nothing stays on one spot of the screen.
  + '  vec2 on = 0.5 + (uv - 0.5) * 0.95 + vec2(0.022 * sin(uTime * 0.017), 0.022 * cos(uTime * 0.013));'
  + '  vec3 soft = texture2D(uSoft, p * 0.17 + vec2(uTime * 0.0031, -uTime * 0.0023)).rgb - 0.5;'
  // Two swells, nearly the same way and not quite as long, so they come in sets.
  // Each crest wavers, and is lower here and higher there.
  + '  vec2 i = on * vec2(1.7778, 1.0) + 3.0; vec2 q = vec2(dot(i, vec2(0.80, -0.60)), dot(i, vec2(0.60, 0.80)));'
  + '  vec2 own = vec2(dot(q, vec2(0.10, 1.0)), dot(q, vec2(-0.24, 1.0)));'
  + '  const vec2 LONG = vec2(8.6, 11.3); vec2 go = uTime * vec2(1.55, 1.80) + soft.rg * vec2(3.4, 4.2);'
  // The sheet rides up and down on them.
  + '  float lift = sin(own.x * LONG.x + go.x) + 0.6 * sin(own.y * LONG.y + go.y);'
  + '  on += vec2(0.0009, 0.0021) * lift;'
  + '  vec4 lies = texture2D(uLies, on), d = texture2D(uLooks, on);'
  + '  vec3 at = lies.rgb * 3.0 + 3.4;'
  + '  float first = at.x * 0.42 + at.z * 0.28 + own.x * 0.30, second = at.y * 0.66 + own.y * 0.34;'
  + '  float one = sin(first * LONG.x + go.x - 0.7), two = sin(second * LONG.y + go.y - 0.7);'
  + '  float light = (one * (0.62 + 0.9 * soft.b) + two * (0.42 - 0.9 * soft.b)) * (0.72 + 0.56 * lies.a);'
  // Lighter to the top right, where the light comes from, and deep at the foot.
  + '  float sky = smoothstep(-0.1, 1.25, uv.y * 0.95 + (uv.x - 0.5) * 0.28);'
  + '  float tone = 0.07 + 0.60 * sky + 0.35 * soft.r + light * (0.085 + 0.20 * sky) + (lies.a - 0.5) * 0.05;'
  + '  tone = clamp(tone + (d.g - 0.42) * 0.16 * (0.35 + tone), 0.0, 1.0);'
  + '  vec3 col = mix(uDeep, uMid, smoothstep(0.0, 0.52, tone)); col = mix(col, uPale, smoothstep(0.45, 1.05, tone));'
  + '  float lit = 0.25 + 0.9 * tone;'
  + '  col += (uPale * 0.42 + 0.03) * (d.r + 0.55 * d.a * tone) * lit;'
  + '  col += (uPale * 0.7 + 0.12) * d.b * uFrost * lit;'
  + '  col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;' // no steps in the dark
  + '  gl_FragColor = vec4(col, 1.0);'
  + '}';

// The lights: deep, middle and pale ice, and how much frost.
const LIGHTS = [
  [[0.004, 0.055, 0.060], [0.015, 0.315, 0.315], [0.44, 0.68, 0.62], 0.10],  // teal
  [[0.006, 0.050, 0.055], [0.130, 0.245, 0.185], [0.76, 0.69, 0.48], 0.75],  // in low sun
  [[0.003, 0.045, 0.055], [0.100, 0.330, 0.340], [0.66, 0.78, 0.77], 0.25],  // pale, under cloud
  [[0.004, 0.040, 0.045], [0.060, 0.205, 0.165], [0.47, 0.56, 0.38], 0.15],  // green
];
const STAY = 75, TURN = 25; // seconds in one, and to the next

// Soft noise that repeats, in three channels: where the swells waver and sink.
function softNoise(size) {
  const out = new Uint8Array(size * size * 4);
  for (let c = 0; c < 3; c++) {
    const sum = new Float32Array(size * size);
    [[6, 1], [12, 0.5], [24, 0.25]].forEach(([n, much]) => {
      const grid = Array.from({ length: n * n }, Math.random);
      for (let y = 0; y < size; y++) {
        const v = y / size * n, j = Math.floor(v), fv = v - j, sv = fv * fv * (3 - 2 * fv);
        for (let x = 0; x < size; x++) {
          const u = x / size * n, i = Math.floor(u), fu = u - i, su = fu * fu * (3 - 2 * fu);
          const g = (a, b) => grid[(b % n) * n + a % n];
          sum[y * size + x] += much * ((g(i, j) * (1 - su) + g(i + 1, j) * su) * (1 - sv) + (g(i, j + 1) * (1 - su) + g(i + 1, j + 1) * su) * sv) / 1.75;
        }
      }
    });
    for (let k = 0; k < sum.length; k++) out[k * 4 + c] = Math.round(sum[k] * 255);
  }
  return out;
}

export function startIce(container, show = null) { // show: a moment to hold, { time, light } (tests)
  const made = glCanvas(container, VS, FS, { antialias: false, depth: false });
  if (!made) return null;
  const { gl, prog, dispose } = made;
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) warn('ice: ' + gl.getShaderInfoLog(s));
    return s;
  };
  const program = fs => {
    const pr = gl.createProgram();
    gl.attachShader(pr, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, shader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(pr);
    return pr;
  };
  const once = [LOOKS, LIES].map(program);
  if (![prog].concat(once).every(pr => gl.getProgramParameter(pr, gl.LINK_STATUS))) { warn('ice: no shaders ' + (gl.getProgramInfoLog(prog) || '')); dispose(); return null; }

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const quad = pr => { const a = gl.getAttribLocation(pr, 'aPos'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); };
  const texture = (unit, w, h, data, wrap) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return t;
  };
  // In strips: one long draw can make a TV's driver give up.
  gl.viewport(0, 0, 1920, 1080);
  gl.enable(gl.SCISSOR_TEST);
  once.forEach((pr, unit) => {
    const kept = texture(unit, 1920, 1080, null, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, kept, 0);
    gl.useProgram(pr); quad(pr);
    for (let y = 0; y < 1080; y += 90) { gl.scissor(0, y, 1920, 90); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.flush(); }
  });
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  texture(2, 256, 256, softNoise(256), gl.REPEAT);

  gl.useProgram(prog); quad(prog);
  const at = {};
  ['uTime', 'uLooks', 'uLies', 'uSoft', 'uDeep', 'uMid', 'uPale', 'uFrost'].forEach(n => { at[n] = gl.getUniformLocation(prog, n); });
  gl.uniform1i(at.uLooks, 0); gl.uniform1i(at.uLies, 1); gl.uniform1i(at.uSoft, 2);

  const first = Math.floor(Math.random() * LIGHTS.length), from = Math.random() * 400;
  let raf = 0, start = 0, alive = true;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    if (!start) start = now;
    const t = show ? show.time : (now - start) / 1000;
    const n = Math.floor(t / (STAY + TURN)), p = Math.max(0, t - n * (STAY + TURN) - STAY) / TURN, k = p * p * (3 - 2 * p);
    const pick = show ? show.light : first;
    const one = LIGHTS[(pick + n) % LIGHTS.length], two = LIGHTS[(pick + n + 1) % LIGHTS.length];
    const mix = i => one[i].map((v, c) => v + (two[i][c] - v) * k);
    gl.uniform1f(at.uTime, show ? t : t + from);
    gl.uniform3fv(at.uDeep, mix(0)); gl.uniform3fv(at.uMid, mix(1)); gl.uniform3fv(at.uPale, mix(2));
    gl.uniform1f(at.uFrost, one[3] + (two[3] - one[3]) * k);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  raf = requestAnimationFrame(frame);
  return () => { alive = false; cancelAnimationFrame(raf); dispose(); };
}
