// Poster wall screensaver (Settings → Screensaver → Clean wall / Brick wall):
// the library's posters pasted up one after another, over each other, until
// the wall is covered, and then on and on over the old ones. Never blank.
// - Clean wall: a dense, crooked, layered wall of posters of every size,
//   with shadows (like a poster-collage wallpaper).
// - Brick wall: wheat-pasted on old brick, flatter and straighter, now and
//   then a run of the same poster side by side, edges torn back to the white
//   paper, older ones fading (a fly-posted wall in a city street).
// Only the newest few posters are elements (the one being pasted animates);
// older ones are drawn into one canvas, the wall so far, so however many go
// up the TV only ever composites a handful. The next poster goes where the
// wall is least covered (a coarse grid of counts).
import { h } from '../util/dom.js';
import { W, H } from '../util/screen.js';
import { pictureReady } from './posterspot.js';

const CELL = 120;          // coverage grid
const LIVE = 4;            // posters kept as elements; older ones are drawn into the canvas
const FILL_MS = 650;       // between pastes until the wall is covered
const PASTE_MS = 2600;     // then
const RUN_MS = 450;        // between the posters of a run
const AGE_EVERY = 6;       // every this many pastes, everything drawn so far fades a little

const rnd = (a, b) => a + Math.random() * (b - a);

// list: titles with a thumb; image(thumb, w, h): its URL. Returns stop().
export function startPosterWall(root, list, image, look) {
  const brick = look === 'street';
  const wall = h('div', 'pwall ' + (brick ? 'pwall-street' : 'pwall-collage'), root);
  if (brick) wall.appendChild(brickWall());
  const baked = document.createElement('canvas');
  baked.className = 'pwall-baked';
  baked.width = W;
  baked.height = H;
  wall.appendChild(baked);
  const g = baked.getContext('2d');
  const board = h('div', 'pwall-board', wall);
  if (brick) wall.appendChild(grime());

  const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
  const cover = [];
  for (let i = 0; i < cols * rows; i++) cover.push(0);
  const live = []; // { el, img, x, y, w, h, deg, outer, inner }, oldest first
  let next = Math.floor(Math.random() * list.length);
  let pasted = 0;
  let timer = 0;
  let stopped = false;

  function cellsFor(x, y, w, ht) {
    const out = [];
    const x0 = Math.max(0, Math.floor((x + w * 0.1) / CELL)), x1 = Math.min(cols - 1, Math.floor((x + w * 0.9) / CELL));
    const y0 = Math.max(0, Math.floor((y + ht * 0.08) / CELL)), y1 = Math.min(rows - 1, Math.floor((y + ht * 0.92) / CELL));
    for (let r = y0; r <= y1; r++) for (let c = x0; c <= x1; c++) out.push(r * cols + c);
    return out;
  }

  function leastCovered() {
    let min = Infinity;
    cover.forEach(n => { if (n < min) min = n; });
    const at = [];
    cover.forEach((n, i) => { if (n === min) at.push(i); });
    const i = at[Math.floor(Math.random() * at.length)];
    return { x: (i % cols + 0.5) * CELL + rnd(-40, 40), y: (Math.floor(i / cols) + 0.5) * CELL + rnd(-40, 40), min };
  }

  function step() {
    if (stopped) return;
    const item = list[next++ % list.length];
    const spot = leastCovered();
    const w = Math.round(brick ? rnd(230, 290) : rnd(200, 340));
    const ht = Math.round(w * 1.5);
    // Street posters go up fairly straight, a few skewed; the collage leans every way.
    const lean = brick ? (Math.random() < 0.8 ? rnd(-2, 2) : rnd(-7, 7)) : (Math.random() + Math.random() - 1) * 16;
    let run = 1;
    if (brick && Math.random() < 0.3) run = 2 + Math.floor(Math.random() * 3);
    const gap = brick ? rnd(0, 6) : -w * 0.2;
    const x0 = spot.x - (run * w + (run - 1) * gap) / 2; // a run is centred on the spot
    const y = spot.y - ht / 2 + (brick ? 0 : rnd(-20, 20));
    const src = image(item.thumb, w, ht);
    const go = ok => {
      if (stopped) return;
      if (ok) {
        for (let i = 0; i < run; i++) {
          const x = x0 + i * (w + gap) + (brick ? rnd(-3, 3) : 0);
          const deg = lean + (run > 1 ? rnd(-0.8, 0.8) : 0);
          const yy = y + (run > 1 ? rnd(-6, 6) : 0);
          if (i) setTimeout(() => { if (!stopped) paste(x, yy, w, ht, deg, src); }, i * RUN_MS);
          else paste(x, yy, w, ht, deg, src);
        }
        if (++pasted % AGE_EVERY === 0) age();
      }
      const covered = spot.min > 0;
      timer = setTimeout(step, (ok ? (covered ? PASTE_MS : FILL_MS) : 100) + (run - 1) * RUN_MS);
    };
    pictureReady(src).then(go); // decoded first: decoding on paste stalled a frame on Tizen 6
  }

  function paste(x, y, w, ht, deg, src) {
    const place = h('div', 'pwall-place', board);
    place.style.width = w + 'px';
    place.style.height = ht + 'px';
    place.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px) rotate(' + deg.toFixed(2) + 'deg)';
    const p = h('div', 'pwall-p', place);
    const img = h('img', 'pwall-img', p);
    img.alt = '';
    img.src = src;
    const torn = brick && Math.random() < 0.5 ? tear() : null;
    if (torn) {
      p.style.clipPath = cssPolygon(torn.outer);
      img.style.clipPath = cssPolygon(torn.inner);
    }
    cellsFor(x, y, w, ht).forEach(i => cover[i]++);
    live.push({ el: place, img, x, y, w, h: ht, deg, torn });
    // The oldest live one is long since pasted: into the canvas with it.
    while (live.length > LIVE) bake(live.shift());
  }

  // Draw a poster into the wall canvas just as the element showed it, and
  // drop the element.
  function bake(p) {
    g.save();
    g.translate(p.x + p.w / 2, p.y + p.h / 2);
    g.rotate(p.deg * Math.PI / 180);
    g.translate(-p.w / 2, -p.h / 2);
    if (brick) {
      // The paper sheet, then the picture inside its own (deeper) tear.
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.45)';
      g.shadowBlur = 3;
      g.shadowOffsetY = 1;
      g.fillStyle = '#e9e3d4';
      path(g, p.torn ? p.torn.outer : null, p.w, p.h);
      g.fill();
      g.restore();
      g.save();
      path(g, p.torn ? p.torn.inner : null, p.w, p.h);
      g.clip();
      g.drawImage(p.img, 0, 0, p.w, p.h);
      sheen(g, p.w, p.h, 170, [[0, 'rgba(255,255,255,0.07)'], [0.3, 'rgba(0,0,0,0)'], [0.6, 'rgba(0,0,0,0.08)'], [1, 'rgba(255,255,255,0.05)']]);
      g.restore();
    } else {
      const s = softShadow(p.w, p.h);
      g.drawImage(s, -s.pad, -s.pad + 10, s.width * SHADOW_Q, s.height * SHADOW_Q);
      g.drawImage(p.img, 0, 0, p.w, p.h);
      sheen(g, p.w, p.h, 115, [[0, 'rgba(255,255,255,0.12)'], [0.4, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,0.14)']]);
    }
    g.restore();
    if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
  }

  // What's been up a while fades: pasted paper bleaching on the brick wall,
  // the lower layers of the clean one sinking into shadow.
  function age() {
    g.save();
    g.globalCompositeOperation = 'source-atop'; // only where there's paper
    g.fillStyle = brick ? 'rgba(216,207,186,0.06)' : 'rgba(0,0,0,0.05)';
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  step();
  return () => {
    stopped = true;
    clearTimeout(timer);
    if (wall.parentNode) wall.parentNode.removeChild(wall);
  };
}

// A poster's shadow, drawn at a quarter of the size and stretched under it:
// a 26 px canvas shadow at full size took 110 ms a poster on Tizen 6.
const SHADOW_Q = 4;
function softShadow(w, h) {
  const blur = 26 / SHADOW_Q, pad = Math.ceil(blur * 1.5);
  const c = document.createElement('canvas');
  c.width = Math.ceil(w / SHADOW_Q) + 2 * pad;
  c.height = Math.ceil(h / SHADOW_Q) + 2 * pad;
  const sg = c.getContext('2d');
  sg.shadowColor = 'rgba(0,0,0,0.7)';
  sg.shadowBlur = blur;
  sg.fillStyle = 'rgba(0,0,0,0.7)';
  sg.fillRect(pad, pad, w / SHADOW_Q, h / SHADOW_Q);
  c.pad = pad * SHADOW_Q;
  return c;
}

function sheen(g, w, ht, deg, stops) {
  const a = deg * Math.PI / 180;
  const dx = Math.sin(a) * w / 2, dy = -Math.cos(a) * ht / 2;
  const grad = g.createLinearGradient(w / 2 - dx, ht / 2 - dy, w / 2 + dx, ht / 2 + dy);
  stops.forEach(s => grad.addColorStop(s[0], s[1]));
  g.fillStyle = grad;
  g.fillRect(0, 0, w, ht);
}

// A polygon of [x%, y%] points as a canvas path over w × h (none: the rectangle).
function path(g, pts, w, ht) {
  g.beginPath();
  if (!pts) { g.rect(0, 0, w, ht); return; }
  pts.forEach((p, i) => { if (i) g.lineTo(p[0] * w / 100, p[1] * ht / 100); else g.moveTo(p[0] * w / 100, p[1] * ht / 100); });
  g.closePath();
}

function cssPolygon(pts) {
  return 'polygon(' + pts.map(p => p[0].toFixed(1) + '% ' + p[1].toFixed(1) + '%').join(',') + ')';
}

// Torn edges: the paper ragged on one or two sides (now and then a piece
// ripped away), the picture torn further in, so white paper shows between.
// Clockwise point lists in percent: { outer: the sheet, inner: the picture }.
function tear() {
  const sides = [0, 1, 2, 3].filter(() => Math.random() < 0.4);
  if (!sides.length) sides.push(Math.floor(Math.random() * 4));
  const bite = Math.random() < 0.35 ? { side: sides[0], at: rnd(0.15, 0.85), depth: rnd(10, 28), width: rnd(0.12, 0.3) } : null;
  const outer = [], inner = [];
  const STEPS = 22;
  for (let s = 0; s < 4; s++) { // top, right, bottom, left
    for (let k = 0; k < STEPS; k++) {
      const t = k / STEPS;
      let d = 0, din = 0;
      if (sides.indexOf(s) !== -1) {
        d = rnd(0, 3.5);
        if (bite && bite.side === s && Math.abs(t - bite.at) < bite.width / 2) d += bite.depth * (1 - Math.abs(t - bite.at) / (bite.width / 2));
        din = d + rnd(1, 4);
      }
      outer.push(pt(s, t, d));
      inner.push(pt(s, t, din));
    }
  }
  return { outer, inner };
}

// A point t along side s, d percent in from it.
function pt(s, t, d) {
  if (s === 0) return [t * 100, d];
  if (s === 1) return [100 - d, t * 100];
  if (s === 2) return [100 - t * 100, 100 - d];
  return [d, 100 - t * 100];
}

// An old brick wall, drawn once: courses that wander a little, bricks of
// slightly different sizes and colours (yellow London stock with the odd
// red or soot-black one), mottled faces, chipped corners, recessed mortar,
// rain streaks and grime.
function brickWall() {
  const c = document.createElement('canvas');
  c.className = 'pwall-bg';
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  // Mortar: grey, uneven.
  g.fillStyle = '#5a544b';
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.05)';
    g.fillRect(rnd(0, W), rnd(0, H), rnd(1, 4), rnd(1, 3));
  }
  const STOCK = [[150, 118, 72], [138, 106, 64], [160, 128, 84], [126, 98, 62], [146, 112, 70], [118, 92, 60]];
  const ODD = [[124, 74, 52], [112, 66, 48], [70, 56, 44], [84, 68, 52]]; // dull red, and sooty
  let y = -rnd(0, 20);
  let row = 0;
  while (y < H) {
    const bh = rnd(27, 32);
    let x = row % 2 ? -rnd(40, 60) : -rnd(0, 20);
    while (x < W) {
      const bw = rnd(84, 100);
      const mx = rnd(4, 7); // head joint
      const set = Math.random() < 0.06 ? ODD : STOCK;
      const tone = set[Math.floor(Math.random() * set.length)];
      const by = y + rnd(-1.5, 1.5);
      const bhh = bh - rnd(4, 7); // bed joint
      brickFace(g, x, by, bw, bhh, tone);
      x += bw + mx;
    }
    y += bh;
    row++;
  }
  // Rain streaks from the top, and grime; darker overall so the posters stand out.
  for (let i = 0; i < 40; i++) {
    const sx = rnd(0, W), sw = rnd(10, 60), sl = rnd(150, 600);
    const s = g.createLinearGradient(0, 0, 0, sl);
    s.addColorStop(0, 'rgba(10,8,6,' + rnd(0.15, 0.35).toFixed(2) + ')');
    s.addColorStop(1, 'rgba(10,8,6,0)');
    g.fillStyle = s;
    g.fillRect(sx, 0, sw, sl);
  }
  for (let i = 0; i < 18; i++) {
    const gx = rnd(0, W), gy = rnd(0, H), gr = rnd(120, 420);
    const r = g.createRadialGradient(gx, gy, 0, gx, gy, gr);
    r.addColorStop(0, 'rgba(0,0,0,' + rnd(0.15, 0.35).toFixed(2) + ')');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(gx - gr, gy - gr, gr * 2, gr * 2);
  }
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, 'rgba(0,0,0,0.5)');
  v.addColorStop(0.5, 'rgba(0,0,0,0.3)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  return c;
}

// One brick: its face mottled with darker and lighter flecks, a corner or
// two chipped, shadow under the top edge (the mortar is recessed) and light
// on the bottom.
function brickFace(g, x, y, w, ht, tone) {
  const v = rnd(-12, 12);
  const col = (k, d) => Math.max(0, Math.min(255, Math.round(tone[k] + v + d)));
  g.fillStyle = 'rgb(' + col(0, 0) + ',' + col(1, 0) + ',' + col(2, 0) + ')';
  // Slightly out of square.
  g.beginPath();
  g.moveTo(x + rnd(0, 2), y + rnd(0, 1.5));
  g.lineTo(x + w - rnd(0, 2), y + rnd(0, 1.5));
  g.lineTo(x + w - rnd(0, 2), y + ht - rnd(0, 1.5));
  g.lineTo(x + rnd(0, 2), y + ht - rnd(0, 1.5));
  g.closePath();
  g.fill();
  // Mottling: blotches of the brick's own colour, lighter and darker.
  for (let i = 0; i < 14; i++) {
    const d = rnd(-38, 30);
    g.fillStyle = 'rgba(' + col(0, d) + ',' + col(1, d) + ',' + col(2, d * 0.9) + ',' + rnd(0.3, 0.7).toFixed(2) + ')';
    g.beginPath();
    g.ellipse(x + rnd(4, w - 4), y + rnd(3, ht - 3), rnd(2, 12), rnd(1.5, 6), rnd(0, 3), 0, Math.PI * 2);
    g.fill();
  }
  // Dark specks (the stock's ash).
  for (let i = 0; i < 10; i++) {
    g.fillStyle = 'rgba(30,22,16,' + rnd(0.3, 0.7).toFixed(2) + ')';
    g.fillRect(x + rnd(2, w - 3), y + rnd(2, ht - 3), rnd(1, 2.5), rnd(1, 2.5));
  }
  // Recessed joints: shadow under the top edge and down the left, light on the bottom.
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(x, y, w, 2.5);
  g.fillRect(x, y, 2, ht);
  g.fillStyle = 'rgba(255,240,210,0.08)';
  g.fillRect(x, y + ht - 2, w, 2);
  // Chipped corners and edges, back to mortar.
  g.fillStyle = '#4e4840';
  for (let i = 0; i < 3; i++) {
    if (Math.random() < 0.45) {
      const cx = Math.random() < 0.5 ? x : x + w, cy = Math.random() < 0.5 ? y : y + ht;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + (cx === x ? 1 : -1) * rnd(3, 10), cy);
      g.lineTo(cx, cy + (cy === y ? 1 : -1) * rnd(3, 8));
      g.closePath();
      g.fill();
    }
  }
}

// A grimy, uneven film over everything (small noise, scaled up soft).
function grime() {
  const c = document.createElement('canvas');
  c.className = 'pwall-grime';
  c.width = 240;
  c.height = 135;
  const g = c.getContext('2d');
  const d = g.createImageData(c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = Math.random() * 255;
    d.data[i] = d.data[i + 1] = d.data[i + 2] = n * 0.6;
    d.data[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return c;
}
