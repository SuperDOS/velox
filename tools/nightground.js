// Paints the land of the Fireflies screensaver (app/js/ui/fireflies.js): the
// meadow, the pond and the forest clearing, each a far and a near layer, into
// app/img/night-*.webp. Hundreds of thousands of leaves and blades of grass:
// too slow for a TV, so it's done once, here.
//
// In a desktop Chrome on any page: load this file, then
//   await nightGround('meadow', 'far', 1)   // or 'near'; 1: under a full moon, 0: none
// gives a canvas. Save it with canvas.toBlob(…, 'image/webp', 0.8). Only the full
// moon's are shipped; fireflies.js darkens them for the others (CURVES there, a
// fit of the 0 ones against these).
//
// Colours are painted BRIGHT times as light as they're shown, so the dark
// keeps its shades in 8 bits. x: the screen's px, y: up from the horizon.
(() => {
  const WIDE = 3420, LEFT = 700, W = 2020, BRIGHT = 2.8;
  // Where each strip's foot and top are, from the horizon.
  const STRIPS = {
    meadow: { far: [-30, 230], near: [-292, 330] },
    pond: { far: [-30, 330], near: [-292, 60] },
    clearing: { far: [-60, 788], near: [-292, 788] },
  };
  let g, seed;
  const r = (lo = 0, hi = 1) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return lo + (hi - lo) * ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const colour = (c, a = 1) => 'rgba(' + c.map(v => Math.min(255, Math.max(0, v * BRIGHT * 255)).toFixed(2)).join(',') + ',' + a + ')';
  const BLACK = [0, 0, 0];
  const wave = (x, n) => {
    const at = i => { const s = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return s - Math.floor(s); };
    const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
    return at(i) + (at(i + 1) - at(i)) * u;
  };
  const rough = (x, n, octaves = 5) => {
    let s = 0, a = 0.5, q = x;
    for (let i = 0; i < octaves; i++) { s += a * wave(q, n + i * 7.3); q *= 2.07; a *= 0.5; }
    return s;
  };
  const rect = (x, y, w, h, c) => { g.fillStyle = colour(c); g.fillRect(x, y, w, h); };
  const ellipse = (x, y, w, h) => { g.beginPath(); g.ellipse(x, y, w / 2, h / 2, 0, 0, 2 * Math.PI); g.fill(); };
  const stroke = (c, w, path, a = 1) => { g.strokeStyle = colour(c, a); g.lineWidth = w; g.beginPath(); path(); g.stroke(); };
  const line = (c, w, x1, y1, x2, y2, a) => stroke(c, w, () => { g.moveTo(x1, y1); g.lineTo(x2, y2); }, a);
  // Everything under a line across the strip, from one colour at the top to another at the foot.
  function land(top, foot, down, y) {
    let most = -400;
    g.beginPath(); g.moveTo(0, -400);
    for (let x = 0; x <= WIDE; x += 1.5) { const h = y(x); most = Math.max(most, h); g.lineTo(x, h); }
    g.lineTo(WIDE, -400); g.closePath();
    const grad = g.createLinearGradient(0, most, 0, most - down);
    grad.addColorStop(0, colour(top)); grad.addColorStop(1, colour(foot));
    g.fillStyle = grad; g.fill();
  }
  function mist(y, h, c, a) {
    const grad = g.createLinearGradient(0, y - h / 2, 0, y + h / 2);
    grad.addColorStop(0, colour(c, 0)); grad.addColorStop(0.5, colour(c, a)); grad.addColorStop(1, colour(c, 0));
    g.fillStyle = grad; g.fillRect(0, y - h / 2, WIDE, h);
  }
  // A field of grass, far off to near: fine strokes, longer and further apart the nearer.
  function field(from, to, dark, light, only) {
    for (let y = from; y > to;) {
      const near = (-20 - y) / 310, h = 7 + 30 * near;
      for (let x = 0; x < WIDE; x += 2.2 + 2.4 * near) {
        if (only && !only(x, y)) continue;
        const shade = rough(x / 60 + y, 3, 3) * r(0.3, 1.5);
        line(mix(dark, light, Math.min(1, Math.max(0, shade * (1 - 0.35 * near)))), 0.8 + 0.9 * near,
          x, y - 12, x + r(-3, 3) * (1 + near), y + h * r(0.5, 1.1));
      }
      y -= 5 + 7 * near;
    }
  }
  // Grass over the foot of something that stands in the field.
  function tufts(from, to, dark, light, y) {
    for (let x = from; x < to; x += 0.7) {
      const foot = y(x) - r(4, 16), near = -foot / 310, h = (13 + 34 * near) * r(0.5, 1.25);
      line(mix(dark, light, r() * r() * 0.8), 0.9 + 0.9 * near, x, foot, x + r(-5, 5), foot + h);
    }
  }
  // A tree in leaf: a trunk, limbs, and its crown in lobes of small leaves
  // with sky between them at the edge; moonlight on them up to the right.
  function leafy(x, y, h, c, wide, moon) {
    const wood = mix(c, BLACK, 0.35), fx = x + r(-0.02, 0.02) * h, fy = y + h * r(0.2, 0.28);
    // Its trunk grown with a bend, thicker at the foot.
    const thick = Math.max(0.8, h * 0.026), sway = (wave(x * 0.37, 71) - 0.5) * h * 0.07, tall = fy - y + 6;
    const stem = k => x + (fx - x) * k + sway * Math.sin(Math.PI * k) + (wave(x + k * 3.1, 73) - 0.5) * h * 0.014 * Math.sin(Math.PI * k);
    const half = k => thick * (0.82 + 0.25 * (1 - k) + 0.75 * Math.exp(-k * 7));
    g.fillStyle = colour(wood); g.beginPath();
    for (let i = 0; i <= 12; i++) g.lineTo(stem(i / 12) - half(i / 12), y - 6 + tall * i / 12);
    for (let i = 12; i >= 0; i--) g.lineTo(stem(i / 12) + half(i / 12), y - 6 + tall * i / 12);
    g.closePath(); g.fill();
    const lobes = [], n = Math.floor(7 + h / 26);
    for (let i = 0; i < n; i++) {
      // Round the crown, and some in its middle; broad low, narrower at the top.
      const a = i / n * 2 * Math.PI + r(-0.3, 0.3), q = i % 3 === 0 ? r(0, 0.45) : r(0.7, 1);
      const up = 0.6 + 0.27 * Math.sin(a) * q, side = Math.cos(a) * q * wide * (1.12 - 0.35 * (up - 0.5));
      lobes.push([x + side * h, y + up * h, h * r(0.11, 0.18)]);
    }
    lobes.forEach(l => stroke(wood, Math.max(1, h * r(0.012, 0.024)), () => {
      g.moveTo(fx, fy); g.quadraticCurveTo(fx + (l[0] - fx) * 0.35, fy + (l[1] - fy) * 0.65, l[0], l[1]);
    }));
    lobes.sort((a, b) => a[1] - b[1]);
    const leaf = 1.6 + h * 0.011;
    lobes.forEach(l => {
      g.fillStyle = colour(mix(c, BLACK, 0.25), 0.8); ellipse(l[0], l[1], l[2] * 1.45, l[2] * 1.2);
      for (let k = Math.floor(110 + h * 0.9); k > 0; k--) {
        const a = r(0, 2 * Math.PI), q = Math.pow(r(), 0.55) * 1.18, dx = Math.cos(a) * q, dy = Math.sin(a) * q * 0.82;
        const lit = Math.max(0, dx * 0.55 + dy * 0.8) * (0.5 + 0.5 * (l[1] - y) / h);
        g.fillStyle = colour(mix(mix(c, BLACK, r(0, 0.4)), [0.17, 0.25, 0.27], lit * (0.18 + 0.75 * moon) * r(0.3, 1)), 0.92);
        ellipse(l[0] + dx * l[2], l[1] + dy * l[2], leaf * r(0.7, 1.9), leaf * r(0.5, 1.2));
      }
    });
  }
  // A spruce: tiers of boughs that hang a little, ragged with needles.
  function spruce(x, y, h, c, moon) {
    line(mix(c, BLACK, 0.4), Math.max(1, h * 0.009), x, y - 6, x, y + h);
    const wide = h * r(0.17, 0.27), tiers = Math.floor(18 + h / 8), lean = r(-0.012, 0.012) * h;
    for (let i = 0; i < tiers; i++) {
      const k = i / tiers, up = y + h * (0.05 + 0.95 * k) + r(-0.012, 0.012) * h;
      [-1, 1].forEach(side => {
        const len = wide * Math.pow(1 - k, 0.85) * r(0.45, 1.2) + 2, sag = len * r(0.3, 0.6), n = Math.floor(6 + len / 2.2);
        for (let q = 0; q < n; q++) {
          const e = q / n, bx = x + lean * k + side * len * e, by = up - sag * e * e + len * 0.08 * e;
          const lit = (side > 0 ? 1 : 0.35) * e * (0.1 + 0.6 * moon) * r(0.2, 1);
          const col = mix(mix(c, BLACK, r(0, 0.4)), [0.15, 0.23, 0.25], lit), w = Math.max(0.9, h * 0.0045) * r(0.7, 1.4);
          const l = (4 + h * 0.022) * r(0.6, 1.3) * (1.1 - 0.5 * e);
          line(col, w, bx, by, bx + side * l * r(0.5, 1), by - l * r(0.35, 0.9), 0.92);
        }
      });
    }
  }

  // Two ridges in the haze, a wood's edge and its mist.
  function meadowFar(moon) {
    const lift = 1 + 0.35 * moon, up = c => c.map(v => v * lift);
    land(up([0.04, 0.078, 0.115]), up([0.058, 0.105, 0.14]), 90, x => 62 + 120 * (rough(x / 620, 3, 6) - 0.35));
    land(up([0.03, 0.06, 0.085]), up([0.05, 0.09, 0.115]), 80, x => 34 + 90 * (rough(x / 410, 14, 6) - 0.38) + 5 * rough(x / 16, 9, 2));
    mist(16, 70, [0.09, 0.15, 0.18], 0.5);
    [[0.034, 0.064, 0.08], [0.024, 0.046, 0.056], [0.015, 0.03, 0.036]].forEach((c, pass) => {
      for (let x = -40; x < WIDE + 40;) {
        const tall = 26 + 92 * rough(x / 210, 21 + pass * 5, 3);
        leafy(x, 2 - pass * 5, tall * r(0.75, 1.2), c, r(0.4, 0.6), moon);
        x += tall * r(0.35, 0.8);
      }
    });
    // Bushes along its foot, so no trunks stand bare in a row.
    for (let i = 0; i < 900; i++) {
      const x = r(0, WIDE), h = r(6, 13) + 24 * Math.max(rough(x / 90, 51, 3) - 0.4, 0) * r(0.6, 1.6);
      for (let k = 0; k < 14; k++) {
        g.fillStyle = colour(mix([0.013, 0.027, 0.032], [0.05, 0.085, 0.09], r() * r() * (0.25 + 0.6 * moon)), 0.9);
        ellipse(x + r(-0.8, 0.8) * h, 2 + r(0, 1) * h, r(2.5, 6), r(2, 4.5));
      }
    }
    rect(0, -400, WIDE, 404, [0.015, 0.03, 0.034]);
    mist(-4, 60, [0.12, 0.185, 0.2], 0.42);
  }
  // The field before it, with a few great trees; clear above.
  function meadowNear(moon) {
    const dark = [0.014, 0.031, 0.027], light = mix([0.075, 0.125, 0.09], [0.12, 0.19, 0.16], moon);
    land([0.03, 0.055, 0.05], dark, 60, x => -15 + 9 * rough(x / 300, 41, 3));
    field(-16, -80, dark, light);
    mist(-34, 54, [0.13, 0.2, 0.21], 0.3);
    // Off the middle: an old oak with its younger neighbours, and one far to the right.
    const oak = WIDE / 2 - r(420, 560), own = [0.012, 0.024, 0.026];
    [[-250, 120], [-150, 175], [175, 135], [1290, 190], [1400, 130], [-900, 200]].forEach(([dx, h]) =>
      leafy(oak + dx + r(-20, 20), -46 - h * 0.08, h * r(0.9, 1.15), own, r(0.4, 0.52), moon));
    leafy(oak, -74, r(330, 370), own, 0.5, moon);
    // Their shade in the grass, then the field on towards us.
    [[0, 360], [-200, 220], [1330, 260]].forEach(([dx, w]) => {
      for (let i = 0; i < 4; i++) { g.fillStyle = colour([0.004, 0.01, 0.01], 0.22); ellipse(oak + dx, -80, w * (1 - 0.18 * i), 26 - 4 * i); }
    });
    field(-80, -330, dark, light);
    mist(-120, 80, [0.12, 0.19, 0.19], 0.12);
  }
  // The same far land, with trees at the water's edge to be mirrored in it.
  function pondFar(moon) {
    meadowFar(moon);
    const own = [0.013, 0.026, 0.029], mid = WIDE / 2;
    [[-640, 170], [-560, 215], [-300, 130], [560, 120], [900, 185], [980, 140], [-1100, 190], [1300, 160]].forEach(([dx, h]) =>
      leafy(mid + dx + r(-25, 25), -2, h * r(0.9, 1.12), own, r(0.42, 0.56), moon));
    leafy(mid - 440, -3, r(265, 295), own, 0.52, moon);
    [640, 690, 755, -800, -850].forEach(dx => spruce(mid + dx, -2, r(120, 205), own, moon));
    // Rushes and bushes along the bank.
    for (let i = 0; i < 2600; i++) {
      const x = r(0, WIDE), h = 2 + 26 * Math.max(rough(x / 55, 61, 3) - 0.28, 0);
      line(mix([0.012, 0.026, 0.026], [0.06, 0.1, 0.09], r() * r() * (0.4 + 0.6 * moon)), 0.9, x, -8, x + r(-3, 3), -6 + h * r(0.5, 1.2));
    }
  }
  // The near bank, round to both sides, and water lilies; clear where the water is.
  function pondNear(moon) {
    const mid = WIDE / 2;
    const bank = x => { const k = Math.min(Math.abs(x - mid + 40) / 1000, 1); return -236 + 178 * k * k * k + 34 * (rough(x / 150, 71, 4) - 0.45); };
    for (let i = 0; i < 26; i++) {
      const y = r(-205, -34), near = -y / 230, cx = mid + r(-1000, 1000);
      for (let k = Math.floor(r(5, 20)); k > 0; k--) {
        const x = cx + r(-1, 1) * (40 + 120 * near), py = y + r(-1, 1) * (3 + 14 * near), w = (7 + 34 * near) * r(0.6, 1.2);
        g.fillStyle = colour([0.006, 0.013, 0.014], 0.7); ellipse(x, py - 1 - near, w * 1.04, w * 0.27);
        g.fillStyle = colour(mix([0.018, 0.042, 0.034], [0.085, 0.14, 0.125], r(0.1, 0.8) * (0.35 + 0.65 * moon))); ellipse(x, py, w, w * 0.25);
        if (r() < 0.06) { g.fillStyle = colour([0.3, 0.33, 0.34], 0.5 + 0.4 * moon); ellipse(x, py + w * 0.13, w * 0.28, w * 0.2); }
      }
    }
    const dark = [0.012, 0.027, 0.023], light = mix([0.07, 0.115, 0.082], [0.115, 0.18, 0.15], moon);
    land([0.02, 0.04, 0.034], [0.006, 0.013, 0.012], 170, bank);
    field(-44, -330, dark, light, (x, y) => y < bank(x) - 14);
    // Rushes where it meets the water.
    for (let i = 0; i < 5200; i++) {
      const x = r(0, WIDE), y = bank(x) - r(-3, 9), near = -y / 230;
      const h = (10 + 40 * near) * (0.15 + 2.1 * Math.max(rough(x / 60, 77, 3) - 0.25, 0)) * r(0.35, 1.3), lean = r(-0.5, 0.5) * h;
      stroke(mix([0.01, 0.022, 0.02], light, r() * r()), 0.8 + 0.6 * near, () => {
        g.moveTo(x, y - 5); g.quadraticCurveTo(x + lean * 0.2, y + h * 0.6, x + lean, y + h);
      });
    }
  }
  // How high the forest stands round the clearing: open before us, closing in to both sides.
  const canopy = x => { const k = Math.min(Math.max((Math.abs(x - WIDE / 2 - 60) - 420) / 620, 0), 1); return 215 + 520 * k * k * (3 - 2 * k); };
  // Rank upon rank, paler the deeper in.
  function clearingFar(moon) {
    const lift = 1 + 0.3 * moon, left = 560, right = 2860, up = c => c.map(v => v * lift);
    for (let pass = 0; pass < 4; pass++) {
      const k = pass / 3, foot = 14 - 24 * k, c = mix(up([0.042, 0.08, 0.098]), [0.011, 0.022, 0.025], k), shine = moon * (0.4 + 0.6 * k);
      rect(left, -400, right - left, 408 + foot, mix(c, BLACK, 0.2));
      for (let x = left - 60; x < right + 60;) {
        // In groups, old ones and young, and gaps between.
        const h = canopy(x) * (0.62 + 0.2 * k) * (0.5 + 0.75 * rough(x / 95, 81 + pass * 3, 3)) * (r() < 0.25 ? r(0.45, 0.7) : r(0.85, 1.25));
        if (r() < 0.66) spruce(x, foot, h, c, shine); else leafy(x, foot, h * 0.82, c, r(0.28, 0.4), shine);
        x += canopy(x) * (r() < 0.14 ? r(0.25, 0.42) : r(0.05, 0.17)) * (0.8 + 0.5 * k);
      }
      if (pass < 3) mist(foot + 34, 150, up([0.085, 0.145, 0.16]), 0.42);
    }
    mist(0, 80, [0.1, 0.165, 0.175], 0.35);
  }
  // The clearing itself, and the great trunks we stand among.
  function clearingNear(moon) {
    const mid = WIDE / 2, dark = [0.012, 0.027, 0.023], light = mix([0.066, 0.112, 0.08], [0.115, 0.18, 0.15], moon);
    land([0.022, 0.043, 0.038], dark, 60, x => -14 + 12 * rough(x / 260, 43, 3));
    field(-14, -330, dark, light);
    mist(-40, 60, [0.12, 0.185, 0.19], 0.26);
    // Ferns, in the shade towards the trees.
    for (let i = 0; i < 150; i++) {
      const y = r(-230, -20), near = -y / 230, side = r() < 0.5 ? -1 : 1, x = mid + side * r(260 + 200 * near, 1150), s = (16 + 52 * near) * r(0.7, 1.2);
      for (let f = 0; f < 7; f++) {
        const a = (f - 3) * 0.36 + r(-0.12, 0.12), c = mix([0.012, 0.028, 0.024], [0.075, 0.125, 0.09], r(0.1, 0.8) * (0.45 + 0.55 * moon));
        for (let q = 1; q < 13; q++) {
          const e = q / 13, px = x + Math.sin(a) * s * e * 1.2, py = y + Math.cos(a) * s * e - Math.abs(Math.sin(a)) * s * 0.5 * e * e, l = s * 0.17 * (1 - e) + 1.2;
          stroke(c, 0.8 + 1.1 * near, () => {
            g.moveTo(px - Math.cos(a) * l, py + Math.sin(a) * l - l * 0.2); g.lineTo(px, py + l * 0.25); g.lineTo(px + Math.cos(a) * l, py - Math.sin(a) * l - l * 0.2);
          }, 0.95);
        }
      }
    }
    // A fallen trunk, broken off, mossy on top and half sunk in the grass.
    const lx = mid - 330 + r(-40, 40), ly = -118;
    const log = u => [lx - 170 + 340 * u, ly + 16 - 20 * u + 5 * rough(u * 5, 90, 2), (10 + 8 * u) * (0.85 + 0.3 * rough(u * 9, 93, 3))];
    for (let i = 0; i < 5200; i++) {
      const u = r(), v = r(-1, 1), [x, y, h] = log(u);
      if (u < 0.03 * (1 + rough(v * 4, 97, 2)) || u > 1 - 0.03 * (1 + rough(v * 4, 99, 2))) continue; // splintered at both ends
      const top = Math.max(0, v), moss = rough(u * 14, 95, 3) > 0.48 && v > 0.1;
      const c = moss ? mix([0.03, 0.055, 0.035], [0.085, 0.14, 0.09], top * (0.5 + 0.5 * moon)) : mix([0.008, 0.013, 0.012], [0.07, 0.095, 0.09], top * (0.4 + 0.6 * moon));
      const col = mix(c, [0.005, 0.009, 0.009], r(0, 0.6)), w = r(1, 2.4), l = moss ? r(1, 4) : r(5, 16);
      line(col, w, x, y + v * h, x + l, y + v * h - l * 0.06 + (moss ? r(1, 4) : 0));
    }
    [[34, 44, 4.5], [52, 52, 2]].forEach(([dx, dy, w]) => line([0.02, 0.032, 0.031], w, lx + 40, ly + 12, lx + 40 + dx, ly + 12 + dy)); // a broken bough on it
    tufts(lx - 185, lx + 185, dark, light, x => ly - 12 - 20 * (x - lx + 170) / 340);
    // Trunks to both sides, past the top of the picture.
    [[-905, 74, -150], [-740, 40, -74], [-1010, 60, -90], [862, 58, -112], [985, 88, -170], [745, 30, -58]].forEach(([dx, w, y]) => {
      const x = mid + dx + r(-14, 14), lean = r(-0.03, 0.03);
      // No trunk grows straight: where its middle is, so far up, and how far out each side goes.
      const n = dx * 0.013, turn = (wave(n, 61) - 0.5) * 2;
      const sway = h => (9 + w * 0.5) * (rough(h / 330 + n, 57, 3) - rough(n, 57, 3)) + turn * (13 * Math.sin(h / 260) + 24 * h * h / 1e6);
      const stem = h => x + lean * h + sway(Math.max(0, h));
      const edge = (h, side) => w * (0.33 + 0.1 * (1 - h / 1000) + (0.34 + 0.34 * wave(n + side * 3, 63)) * Math.exp(-Math.max(0, h) / (w * (0.6 + 0.5 * wave(n + side * 5, 67))))
        + 0.15 * (rough(h / 85 + side * 11 + n, 69, 3) - 0.45));
      // Boughs it lost, broken off short.
      const stubs = [];
      for (let i = 0; i < 1 + (wave(n, 83) > 0.6); i++) {
        const side = wave(n + i * 2.3, 75) < 0.5 ? -1 : 1, h = 250 + 210 * i + 190 * wave(n + i, 77), l = w * (0.16 + 0.3 * wave(n + i * 1.7, 79));
        stubs.push([side, h]);
        line([0.009, 0.015, 0.016], w * 0.11, stem(h), y + h - w * 0.12, stem(h) + side * (edge(h, side) + l), y + h + l * 0.5);
        line([0.03, 0.045, 0.045], w * 0.03, stem(h) + side * edge(h, side), y + h + w * 0.04, stem(h) + side * (edge(h, side) + l * 0.9), y + h + l * 0.5 + w * 0.03, 0.7);
      }
      g.save();
      g.beginPath();
      for (let h = -10; h <= 1000; h += 6) g.lineTo(stem(h) - edge(h, -1), y + h);
      for (let h = 1000; h >= -10; h -= 6) g.lineTo(stem(h) + edge(h, 1), y + h);
      g.closePath(); g.clip();
      rect(x - w * 4, y - 20, w * 8, 1100, [0.007, 0.013, 0.014]);
      // Bark: long broken ridges, the moon on the side towards it.
      const lit = dx > 0 ? -0.2 : 0.5;
      for (let i = Math.floor(w * 26); i > 0; i--) {
        const u = r(-1, 1), by = y + r(-10, 960), l = r(8, 34), bright = Math.max(0.08, 1 - Math.abs(u - lit) * 1.3) * r(0.1, 1) * (0.4 + 0.6 * moon);
        const at = by - y, bx = stem(at) + u * edge(at, u < 0 ? -1 : 1), on = stem(at + l) + u * edge(at + l, u < 0 ? -1 : 1) - bx;
        line(mix([0.004, 0.008, 0.009], [0.075, 0.105, 0.105], bright), r(0.8, 2.2), bx, by, bx + on + r(-2.5, 2.5), by + l, 0.8);
      }
      stubs.forEach(([side, h]) => { // the collar each one grew from
        const cx = stem(h) + side * edge(h, side) * 0.55;
        g.fillStyle = colour([0.004, 0.008, 0.009], 0.6); ellipse(cx, y + h - w * 0.06, w * 0.2, w * 0.3);
      });
      g.restore();
      tufts(x - w * 1.25, x + w * 1.25, dark, light, () => y - 12);
      // Boughs hanging in from above, their leaves in sprays along the twigs.
      for (let i = 0; i < 5; i++) {
        const side = i % 2 === 0 ? 1 : -1, len = r(130, 300), fy = r(660, 860), fx = stem(fy - y), tx = fx + side * len, ty = fy - len * r(0.05, 0.4);
        const along = e => [fx + (tx - fx) * e, fy + (ty - fy) * e * e + 22 * Math.sin(e * Math.PI)], wood = [0.006, 0.011, 0.012];
        stroke(wood, w * 0.07, () => { g.moveTo(fx, fy); for (let q = 1; q <= 10; q++) g.lineTo(...along(q / 10)); });
        for (let k = Math.floor(len / 5); k > 0; k--) {
          const e = r(0.18, 1), [ox, oy] = along(e), a = r(-1.9, 1.1), l = r(22, 74) * (1.15 - 0.5 * e), ex = ox + side * Math.cos(a) * l, ey = oy + Math.sin(a) * l;
          line(wood, 1.3, ox, oy, ex, ey);
          for (let m = Math.floor(l / 2); m > 0; m--) {
            const q = r(0.15, 1.1);
            g.fillStyle = colour(mix([0.005, 0.011, 0.012], [0.065, 0.1, 0.095], r() * r() * (0.25 + 0.65 * moon)), 0.94);
            ellipse(ox + (ex - ox) * q + r(-6, 6), oy + (ey - oy) * q + r(-6, 6), r(4, 10), r(3, 7));
          }
        }
      }
    });
  }

  const PAINT = { meadow: { far: meadowFar, near: meadowNear }, pond: { far: pondFar, near: pondNear }, clearing: { far: clearingFar, near: clearingNear } };
  window.nightGround = (place, layer, moon, from = 7) => {
    const [foot, top] = STRIPS[place][layer], c = document.createElement('canvas');
    c.width = W; c.height = top - foot;
    g = c.getContext('2d', { willReadFrequently: true });
    seed = from;
    g.setTransform(1, 0, 0, -1, -LEFT, top);
    g.lineCap = 'round';
    PAINT[place][layer](moon);
    return c;
  };
})();
