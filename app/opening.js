// The startup animation (Settings → Home → Starting up). A classic script of its
// own, so it runs before the app itself has loaded. The first one, Classic, is
// all CSS (app.css #splash); the others are drawn here on a canvas and end by
// opening straight onto Home. They're drawn in a worker: starting up keeps the
// page's own thread busy, and there they'd stutter. Each waits with VELOX
// standing until app.js says Home is there (veloxOpening.open).
(function () {
  function saved(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem('ss.' + key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  var splash = document.getElementById('splash');
  if (saved('pref:startupAnimation', true) === false) { splash.className = 'still'; return; }
  // The theme's background as it was last time: the theme itself comes later.
  var bg = saved('splashBg', '');
  if (bg) document.documentElement.style.setProperty('--bg', bg);
  var STYLES = ['fly', 'facade', 'dominoes', 'lever', 'tumbleweed', 'fin', 'ufo', 'boulder', 'drift', 'ring', 'warp', 'axe',
    'steps', 'barrel', 'moon', 'code', 'bus', 'hill', 'doll'];
  var style = saved('pref:startupStyle', 'classic');
  if (style === 'classic') return;
  // Which one it'll be is a surprise, and never the one before. (?fin and so
  // on in the address shows that one, for trying them in a browser.)
  style = location.search.slice(1);
  if (STYLES.indexOf(style) < 0) {
    var before = saved('splashLast', ''), others = STYLES.filter(function (n) { return n !== before; });
    style = others[Math.floor(Math.random() * others.length)];
    try { localStorage.setItem('ss.splashLast', JSON.stringify(style)); } catch (e) { /* full: it may come twice */ }
  }

  // Everything that draws, in one function: its source is the worker's too.
  // Sizes are in the logo picture's points (561×260); the screen goes from
  // (-679.5, -410) to (1240.5, 670) around it, and the letters stand on 213.
  function drawer(ctx, style, bg, gl) {
    var W = 1920, H = 1080, LW = 561, LH = 260, X0 = -679.5, Y0 = -410;
    var ORANGE = '#D95F0E', CREAM = '#FFF7E6';
    var s = 0;

    function rounded(l, t, w, h, k) {
      var out = [];
      [[l + w - k, t + k, -90], [l + w - k, t + h - k, 0], [l + k, t + h - k, 90], [l + k, t + k, 180]].forEach(function (c) {
        for (var i = 0; i <= 10; i++) {
          var a = (c[2] + i * 9) * Math.PI / 180;
          out.push([c[0] + k * Math.cos(a), c[1] + k * Math.sin(a)]);
        }
      });
      return out;
    }
    // The letters' outlines, traced from the logo: V, E, L, O, X.
    var LETTERS = [
      [[42.5, 47], [67.8, 47], [86, 173], [104.5, 47], [126.7, 47], [104, 213], [67, 213]],
      [[148, 47], [219, 47], [219, 71], [174, 71], [174, 115], [210, 115], [210, 138], [174, 138], [174, 189], [219, 189], [219, 213], [148, 213]],
      [[242, 47], [268, 47], [268, 189], [311, 189], [311, 213], [242, 213]],
      rounded(330, 45, 79, 170, 36),
      [[428.7, 47], [456.7, 47], [474, 103], [492.3, 47], [516.6, 47], [490, 131], [518, 213], [491, 213], [471.5, 151], [452, 213], [427, 213], [455.5, 131]],
    ];
    var HOLE = rounded(356.5, 69, 26, 122, 11); // in the O

    function ramp(a, b) { return Math.min(1, Math.max(0, (s - a) / (b - a))); }
    function smooth(p) { return p * p * (3 - 2 * p); }
    function come(i) { return ramp(0.05 + 0.05 * i, 0.25 + 0.05 * i); } // the letters, one just after the other
    function trace(points) {
      points.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); });
      ctx.closePath();
    }
    function fill(points, colour, alpha) {
      if (alpha <= 0 || points.length < 3) return;
      ctx.globalAlpha = alpha == null ? 1 : alpha;
      ctx.fillStyle = colour;
      ctx.beginPath(); trace(points); ctx.fill();
      ctx.globalAlpha = 1;
    }
    // Cut out of what's drawn, so Home shows through.
    function cut(points, alpha) {
      ctx.globalCompositeOperation = 'destination-out';
      fill(points, '#000', alpha);
      ctx.globalCompositeOperation = 'source-over';
    }
    function dark(x) { ctx.fillStyle = bg; ctx.fillRect(X0 + (x || 0), Y0, W, H); }
    function letter(i, alpha, ink) {
      ctx.globalAlpha = alpha == null ? come(i) : alpha;
      ctx.fillStyle = i ? ink || CREAM : ORANGE;
      ctx.beginPath(); trace(LETTERS[i]);
      if (i === 3) trace(HOLE);
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
    }
    // Drawn turned (degrees, clockwise) around a point, then moved.
    function turned(degrees, x, y, dx, dy, draw) {
      ctx.save();
      ctx.translate(x + dx, y + dy); ctx.rotate(degrees * Math.PI / 180); ctx.translate(-x, -y);
      draw();
      ctx.restore();
    }

    // The V tips onto its side as a play button, and the camera goes in
    // through it: Home is on the other side.
    function fly() {
      var ex = 86.1, ey = 84; // where the camera goes in
      var tip = smooth(ramp(0.62, 1.05)), away = ramp(0.58, 0.85), go = ramp(1.12, 1.95);
      // Even to the eye: each moment as many times closer as the last.
      var zoom = (1 + 0.5 * tip) * Math.exp(5 * go * go);
      dark();
      for (var i = 1; i < 5; i++) {
        var p = ramp(0.01 + 0.07 * i, 0.27 + 0.07 * i), e = 1 - Math.pow(1 - p, 3);
        ctx.save();
        ctx.translate(-26 * (1 - e) + 60 * away * away, 0);
        if (e * (1 - away) > 0) letter(i, e * (1 - away));
        ctx.restore();
      }
      ctx.save();
      // From its place in the logo to the middle of the screen.
      ctx.translate(ex + (LW / 2 - ex) * tip, ey + (LH / 2 - ey) * tip);
      ctx.scale(zoom, zoom); ctx.rotate(-Math.PI / 2 * tip); ctx.translate(-ex, -ey);
      fill(LETTERS[0], ORANGE, ramp(0, 0.2));
      cut([[67.8, 47], [104.5, 47], [86, 173]], ramp(1, 1.25)); // between its arms
      ctx.restore();
    }

    // VELOX painted on a stage front, like a western town's. The whole front
    // falls straight on you, as on Buster Keaton, and you stand where the hole
    // in the O lands.
    // It goes on past every edge of the screen.
    var WALL = [[-4000, -3000], [4500, -3000], [4500, 5000], [-4000, 5000]];
    function facade() {
      // One fall, hinged at its foot far below, faster and faster; on past
      // you at the end, until the foot of the O is behind you too.
      var lean = 0.9 * Math.pow(ramp(0.7, 2.1), 2.3), cos = Math.cos(lean), sin = Math.sin(lean);
      var away = 900 - 1257 * sin, f = 900, near = 1;
      // Seen from right in front of the O, which stays where it is in the word
      // and only grows: nothing slides sideways.
      var cx = 369.5, cy = 130;
      // A shape on the front as seen from the camera; what's behind it is cut off.
      var seen = function (shape) {
        var pts = shape.map(function (p) { var up = cy - p[1]; return [p[0] - cx, -up * cos, away - up * sin]; }), out = [];
        pts.forEach(function (a, i) {
          var b = pts[(i + 1) % pts.length];
          if (a[2] >= near) out.push([cx + f * a[0] / a[2], cy + f * a[1] / a[2]]);
          if ((a[2] >= near) !== (b[2] >= near)) {
            var t = (near - a[2]) / (b[2] - a[2]);
            out.push([cx + f * (a[0] + t * (b[0] - a[0])) / near, cy + f * (a[1] + t * (b[1] - a[1])) / near]);
          }
        });
        return out;
      };
      fill(seen(WALL), bg);
      LETTERS.forEach(function (l, i) { fill(seen(l), i ? CREAM : ORANGE, come(i)); });
      var o = seen(HOLE);
      fill(o, bg); // just the wall in the O until it goes
      cut(o, ramp(0.8, 1.1));
    }

    // The V tips over into the E, and so on down the word; the X lands flat, and
    // the dark behind them is the last to go over, with Home behind it.
    // Each: the corner it tips over, when it's hit, how far it goes.
    var TILES = [[104, 0.55, 43], [219, 0.68, 36], [311, 0.79, 34], [400, 0.90, 48], [518, 1.01, 90]];
    function dominoes() {
      var over = Math.pow(ramp(1.38, 2.15), 2.2);
      turned(92 * over, X0 + W, Y0 + H, 0, 0, function () {
        if (over > 0) { // its shadow on Home, along the edge that lifts
          var g = ctx.createLinearGradient(X0 - 70, 0, X0, 0);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.55)');
          ctx.fillStyle = g; ctx.fillRect(X0 - 70, Y0, 71, H);
        }
        dark();
        TILES.forEach(function (t, i) {
          // Falls faster and faster, and gives a little as it lands.
          var after = s - t[1] - 0.36;
          var drop = after < 0 ? Math.pow(ramp(t[1], t[1] + 0.36), 2.2) : 1 - 0.06 * Math.abs(Math.sin(after * 20)) * Math.exp(-after * 12);
          turned(t[2] * drop, t[0], 213, 0, 0, function () { letter(i); });
        });
      });
    }

    // The L is pulled like a lever, shoving O and X along, and the dark rolls
    // up like a blind.
    function lever() {
      var pull = 52 * smooth(ramp(0.6, 0.92)) - 5 * Math.sin(ramp(0.92, 1.12) * Math.PI), a = pull * Math.PI / 180;
      var push = Math.max(0, -43 * Math.cos(a) + 166 * Math.sin(a) - 15);
      var edge = Y0 + H + 40 - 1160 * Math.pow(ramp(1.12, 2.08), 1.9);
      if (edge > Y0) {
        ctx.save();
        ctx.beginPath(); ctx.rect(X0, Y0, W, edge - Y0); ctx.clip();
        dark();
        letter(0); letter(1);
        turned(pull, 311, 213, 0, 0, function () { letter(2); });
        ctx.translate(push, 0);
        letter(3); letter(4);
        ctx.restore();
      }
      if (s > 1.12) { // what's rolled up so far, a little thicker all the time
        var h = 26 + 30 * ramp(1.12, 2.08), g = ctx.createLinearGradient(0, edge - h / 2, 0, edge + h / 2);
        g.addColorStop(0, '#1A1A1A'); g.addColorStop(0.5, '#3D3D3D'); g.addColorStop(1, '#0D0D0D');
        ctx.fillStyle = g; ctx.fillRect(X0, edge - h / 2, W, h);
      }
    }

    // The O comes tumbling in over the others to its place, and doesn't stay:
    // off it rolls, and the dark goes with it.
    // Hops: from, to, start, end, how high.
    var HOPS = [[-780, -420, 0.15, 0.42, 90], [-420, -90, 0.42, 0.68, 120], [-90, 369.5, 0.68, 1.02, 260], [369.5, 369.5, 1.02, 1.12, 14],
      [369.5, 640, 1.24, 1.52, 220], [640, 1300, 1.52, 1.76, 110], [1300, 1900, 1.76, 2, 60]];
    function tumbleweed() {
      var away = Math.pow(ramp(1.42, 2.12), 2.2) * 2100, x = -780, air = 0;
      dark(away);
      ctx.save(); ctx.translate(away, 0); [0, 1, 2, 4].forEach(function (i) { letter(i); }); ctx.restore();
      HOPS.forEach(function (h) {
        if (s < h[2]) return;
        var p = ramp(h[2], h[3]);
        x = h[0] + (h[1] - h[0]) * p;
        air = h[4] * 4 * p * (1 - p);
      });
      // Upright when it lands in the word; round once for each stretch of ground.
      var angle = 360 * (x - 369.5) / (x <= 369.5 ? 460 : 420);
      // Longer than it's wide: its middle rides up and down as it rolls.
      var middle = 215 - (45.5 * Math.abs(Math.cos(angle * Math.PI / 180)) + 39.5);
      turned(angle, 369.5, 130, x - 369.5, middle - 130 - air, function () { letter(3, 1); });
    }

    // A fin comes through the water to the head of the word and stands up as
    // the V. Then jaws shut over it all, and open onto Home.
    var SEA = 192;
    // Any outline as n points, evenly round it, so one can turn into another.
    function around(points, n) {
      var sides = points.map(function (p, i) { var q = points[(i + 1) % points.length]; return Math.sqrt(Math.pow(q[0] - p[0], 2) + Math.pow(q[1] - p[1], 2)); });
      var all = sides.reduce(function (a, b) { return a + b; }, 0), out = [], i = 0, past = 0;
      for (var k = 0; k < n; k++) {
        var d = all * k / n;
        while (d > past + sides[i]) past += sides[i++];
        var a = points[i], b = points[(i + 1) % points.length], t = (d - past) / sides[i];
        out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
      }
      return out;
    }
    var FIN = around([[30, 213], [44, 183], [62, 150], [84, 121], [108, 101], [132, 92], [122, 112], [117, 136], [118, 164], [124, 190], [134, 213]], 84);
    var VEE = around([[67, 213], [42.5, 47], [67.8, 47], [86, 173], [104.5, 47], [126.7, 47], [104, 213]], 84);
    function sea(level) {
      var pts = [];
      for (var x = X0; x <= X0 + W + 24; x += 24) {
        pts.push([x, level + 5 * Math.sin(x / 46 + s * 7) + 3 * Math.sin(x / 23 - s * 5)]);
      }
      var g = ctx.createLinearGradient(0, level, 0, level + 330);
      g.addColorStop(0, '#1B5A78'); g.addColorStop(0.25, '#113D55'); g.addColorStop(1, '#071823');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(X0, Y0 + H); pts.forEach(function (p) { ctx.lineTo(p[0], p[1]); }); ctx.lineTo(X0 + W + 24, Y0 + H);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,230,245,0.75)'; ctx.lineWidth = 3;
      ctx.beginPath(); pts.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.stroke();
    }
    // One jaw, the upper (1) or the lower (-1), gap away from shut. It's arched as
    // a mouth is: deep in the middle, with the long teeth, and low at its corners,
    // which open less. Each row's teeth fit between the other's.
    function jaw(way, gap) {
      var n = 11, w = W / n, mid = 280.5, far = way > 0 ? Y0 - 500 : Y0 + H + 500, off = way > 0 ? 0 : -w / 2, k, half = gap / 800;
      function arch(x) { var u = Math.min(1, Math.abs(x - mid) / (W / 2)); return 1 - u * u; }
      function deep(x) { return 62 + 118 * arch(x); }
      function gum(x) { var a = arch(x); return 130 - way * (deep(x) + gap * (1 - 1.9 * half * (1 - half) * (1 - a))); }
      function edge(out) { for (k = 0; k <= 32; k++) { var x = X0 + W * k / 32; ctx.lineTo(x, gum(x) - way * out); } }
      ctx.fillStyle = '#7A2226'; ctx.beginPath(); ctx.moveTo(X0, far); edge(0); ctx.lineTo(X0 + W, far); ctx.fill();
      ctx.fillStyle = '#0D1116'; ctx.beginPath(); ctx.moveTo(X0, far); edge(50); ctx.lineTo(X0 + W, far); ctx.fill();
      for (var i = 0; i <= n; i++) {
        var l = X0 + off + i * w, r = l + w, c = l + w / 2, long = deep(c) * 1.98, tx = c - (c - mid) * 0.035, ty = gum(c) + way * long;
        var ly = gum(l) - way * 5, ry = gum(r) - way * 5, my = gum(c) + way * long * 0.45;
        ctx.fillStyle = CREAM; ctx.beginPath(); ctx.moveTo(l, ly); ctx.quadraticCurveTo(l + w * 0.2, my, tx, ty); ctx.quadraticCurveTo(r - w * 0.2, my, r, ry); ctx.fill();
        ctx.fillStyle = '#D9CDB4'; ctx.beginPath(); ctx.moveTo(l + w * 0.64, gum(l + w * 0.64) - way * 5); ctx.quadraticCurveTo(l + w * 0.68, my, tx, ty); ctx.quadraticCurveTo(r - w * 0.2, my, r, ry); ctx.fill();
      }
    }
    function fin() {
      var level = SEA + 60 * ramp(1.02, 1.2);
      var shape = smooth(ramp(0.78, 1.08));
      var swim = 1 - Math.pow(1 - ramp(0.05, 0.85), 2);
      var shut = Math.pow(ramp(1.25, 1.56), 2.4), wide = Math.pow(ramp(1.72, 2.37), 1.7);
      if (shut < 1) {
        dark();
        for (var i = 1; i < 5; i++) letter(i);
        ctx.save();
        ctx.translate(1260 * (1 - swim), 4 * Math.sin(s * 9) * (1 - shape));
        fill(VEE.map(function (v, k) { return [FIN[k][0] + shape * (v[0] - FIN[k][0]), FIN[k][1] + shape * (v[1] - FIN[k][1])]; }), ORANGE);
        ctx.restore();
        // The water it pushes aside, then what it throws up as it stands.
        sea(level);
        var fx = 82 + 1260 * (1 - swim);
        if (shape < 1) {
          ctx.strokeStyle = 'rgba(225,245,252,0.8)'; ctx.lineWidth = 4;
          [0, 1, 2].forEach(function (k) {
            ctx.globalAlpha = (1 - shape) * (0.9 - 0.25 * k);
            ctx.beginPath(); ctx.moveTo(fx - 62 + 30 * k, level + 4 + 9 * k); ctx.quadraticCurveTo(fx + 80, level - 4 + 11 * k, fx + 190 + 60 * k, level + 12 + 12 * k); ctx.stroke();
          });
          ctx.globalAlpha = 1;
        }
        var p = ramp(0.8, 1.2);
        if (p > 0 && p < 1) {
          for (var d = 0; d < 14; d++) {
            var a = -Math.PI * (0.12 + 0.76 * d / 13), v = 150 + 70 * ((d * 7) % 5) / 4;
            ctx.fillStyle = 'rgba(210,238,248,' + (1 - p).toFixed(2) + ')';
            ctx.beginPath(); ctx.arc(85 + Math.cos(a) * v * p, SEA + Math.sin(a) * v * p + 210 * p * p, 5 - 2 * p, 0, 7); ctx.fill();
          }
        }
      }
      if (shut > 0) {
        var shake = s > 1.56 ? 9 * Math.sin((s - 1.56) * 70) * Math.exp(-(s - 1.56) * 22) : 0;
        // Shut, the teeth meet across the middle of the word.
        var gap = 760 * (1 - shut) + 800 * wide;
        // Dark inside until it opens.
        if (shut >= 1 && s < 1.95) { ctx.globalAlpha = 1 - smooth(ramp(1.74, 1.95)); dark(); ctx.globalAlpha = 1; }
        ctx.save(); ctx.translate(0, shake); jaw(1, gap); jaw(-1, gap); ctx.restore();
      }
    }

    // A saucer comes for the letters: up its light they go, and the light
    // opens until Home is all there is.
    // A picture drawn once, then only moved about. Drawn by the processor and
    // then copied over: a TV's graphics chip stops everything, for a second or
    // two, over shapes of thousands of points (the saucer's trees, the bus's street).
    var SOFT = true;
    function blank(w, h) {
      var c = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
      c.width = w; c.height = h;
      return c;
    }
    function picture(w, h, draw, later) {
      var c = blank(w, h), g = c.getContext('2d');
      if (!SOFT || later || !draw.length) { draw(g, w, h); return c; } // (later: drawn on after this, with what it set)
      var made = blank(w, h);
      draw(made.getContext('2d', { willReadFrequently: true }), w, h);
      g.drawImage(made, 0, 0);
      return c;
    }
    // One worked out point by point, which takes a TV some time: a few rows a
    // frame while VELOX stands. at(x, y, out): its colour there.
    var JOBS = [];
    function slowly(w, h, at) {
      return picture(w, h, function (g) { JOBS.push({ g: g, img: g.createImageData(w, h), y: 0, at: at }); }, true);
    }
    function work(ms) {
      var until = performance.now() + ms, job, out = [0, 0, 0, 0];
      while ((job = JOBS[0]) && performance.now() < until) {
        if (typeof job === 'function') { job(); JOBS.shift(); continue; }
        var w = job.img.width, px = job.img.data, o = job.y * w * 4;
        for (var x = 0; x < w; x++, o += 4) {
          out[3] = 0;
          job.at(x, job.y, out);
          px[o] = out[0]; px[o + 1] = out[1]; px[o + 2] = out[2]; px[o + 3] = out[3];
        }
        if (++job.y === job.img.height) { job.g.putImageData(job.img, 0, 0); JOBS.shift(); }
      }
    }
    // Shown once too faint to see: a picture's first time on the screen holds a TV up.
    function warm(pics) {
      if (s <= 0.5) pics.forEach(function (c) { put(c, X0 + 40, Y0 + 40, 60, 60, 0.004); });
    }
    // A soft round spot: solid to `core` of the way out, then fading.
    function spot(colour, core) {
      return picture(256, 256, function (g) {
        var f = g.createRadialGradient(128, 128, 128 * core, 128, 128, 128);
        f.addColorStop(0, 'rgba(' + colour + ',1)'); f.addColorStop(0.5, 'rgba(' + colour + ',0.38)'); f.addColorStop(1, 'rgba(' + colour + ',0)');
        g.fillStyle = f; g.fillRect(0, 0, 256, 256);
      });
    }
    function put(pic, x, y, w, h, alpha) {
      if (alpha <= 0) return;
      ctx.globalAlpha = alpha == null ? 1 : Math.min(1, alpha);
      ctx.drawImage(pic, x - w / 2, y - h / 2, w, h);
      ctx.globalAlpha = 1;
    }
    var STARS = [], SHIP, BEAM, MINT, HALO, SKY;
    for (var n = 0; n < 70; n++) STARS.push([X0 + (n * 733 % 1920), Y0 + (n * 421 % 1080), 1 + (n % 3) * 0.7]);
    if (style === 'ufo') {
      MINT = spot('215,242,228', 0); HALO = spot('0,0,0', 0.72);
      // An old photograph on an office wall: a saucer over the treetops.
      // Seen a little from below against the day: dark, with a dull shine here and there.
      SHIP = picture(600, 250, function (g) {
        g.scale(0.5, 0.5);
        function grade(x0, y0, x1, y1, stops) { var f = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(function (c, k) { f.addColorStop(k / (stops.length - 1), c); }); return f; }
        function oval(x, y, a, b, colour, turn) { g.fillStyle = colour; g.beginPath(); g.ellipse(x, y, a, b, turn || 0, 0, 7); g.fill(); }
        // A low cabin with a cap on it.
        g.fillStyle = grade(440, 0, 760, 0, ['#1B1D1D', '#4B4F4D', '#6E726E', '#33373A', '#141718']);
        g.beginPath(); g.moveTo(436, 236); g.bezierCurveTo(452, 168, 486, 146, 520, 142); g.lineTo(530, 120); g.quadraticCurveTo(600, 104, 670, 120); g.lineTo(680, 142); g.bezierCurveTo(714, 146, 748, 168, 764, 236); g.closePath(); g.fill();
        g.strokeStyle = 'rgba(12,14,15,0.7)'; g.lineWidth = 5;
        g.beginPath(); g.moveTo(520, 143); g.quadraticCurveTo(600, 158, 680, 143); g.stroke();
        // The disc: its top slopes to a thin rim, all underneath is in shadow.
        g.fillStyle = grade(0, 205, 0, 318, ['#686C68', '#414645', '#232728']);
        g.beginPath(); g.moveTo(34, 300); g.quadraticCurveTo(290, 226, 436, 216); g.quadraticCurveTo(600, 204, 764, 216); g.quadraticCurveTo(910, 226, 1166, 300); g.quadraticCurveTo(600, 356, 34, 300); g.fill();
        g.fillStyle = grade(0, 285, 0, 410, ['#2B2724', '#1A1817', '#0E0F10']);
        g.beginPath(); g.moveTo(34, 300); g.quadraticCurveTo(600, 316, 1166, 300); g.quadraticCurveTo(960, 382, 742, 400); g.quadraticCurveTo(600, 412, 458, 400); g.quadraticCurveTo(240, 382, 34, 300); g.fill();
        oval(330, 336, 92, 7, 'rgba(176,134,98,0.55)', 0.13); oval(470, 356, 40, 6, 'rgba(206,170,134,0.6)', 0.08);
        oval(790, 346, 110, 7, 'rgba(160,122,92,0.5)', -0.12); oval(930, 320, 60, 5, 'rgba(206,176,146,0.45)', -0.16);
        g.strokeStyle = 'rgba(190,196,190,0.5)'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(60, 297); g.quadraticCurveTo(290, 230, 436, 219); g.stroke();
        oval(600, 392, 128, 15, '#090A0B'); oval(600, 393, 104, 10, '#F4F6EE');
      });
      SKY = picture(W, H, function (g) {
        var seed = 11, chance = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
        // Half the size, so it's as soft as the photograph.
        var photo = picture(W / 2, H / 2, function (d, w, h) {
          var f = d.createLinearGradient(0, 0, 0, h);
          [[0, '#8499A3'], [0.35, '#A3B3B8'], [0.75, '#C9D0CC'], [1, '#C9D0CC']].forEach(function (c) { f.addColorStop(c[0], c[1]); });
          d.fillStyle = f; d.fillRect(0, 0, w, h);
          // The trees: up high to the left, lower to the right, a gap between. Each
          // is boughs of leaves about its stem, ragged, with sky through its edges.
          var height = function (x) { var l = Math.max(0, 1 - x / 250), t = Math.max(0, (x - 690) / 270); return 172 + 215 * Math.pow(l, 0.8) + 95 * Math.pow(t, 0.9); };
          [['#1F2A2B', 1], ['#0E1415', 0.9]].forEach(function (rank, n) {
            d.fillStyle = rank[0]; d.beginPath();
            for (var x = -20 + 17 * n; x < w + 20; x += 24 + 26 * chance()) {
              var tall = height(x) * rank[1] * (0.78 + 0.34 * chance()), wide = 26 + 0.13 * tall;
              d.rect(x - 1.5, h - tall, 3, tall);
              for (var k = Math.floor(tall * 0.17); k > 0; k--) {
                // One bough: out from the stem, longer the lower it is.
                var up = Math.pow(chance(), 0.8), side = chance() < 0.5 ? -1 : 1, len = wide * (0.22 + 0.95 * (1 - up)) * (0.45 + 0.75 * chance()), by = h - tall * up;
                for (var q = 0; q < 11; q++) {
                  var e = (q + chance()) / 11, lx = x + side * len * e, ly = by - len * 0.28 * e + 9 * (chance() - 0.5) * (1 + e), z = (2.2 + 4.6 * chance()) * (1.15 - 0.5 * e), turn = chance() * 3;
                  for (var c = 0; c < 4; c++) { var a = turn + c * 1.571, far = z * (c % 2 ? 0.55 : 1); if (c) d.lineTo(lx + far * Math.cos(a), ly + far * Math.sin(a)); else d.moveTo(lx + far * Math.cos(a), ly + far * Math.sin(a)); }
                  d.closePath();
                }
              }
            }
            d.fill('nonzero');
            var deep = d.createLinearGradient(0, h - 120, 0, h - 40);
            deep.addColorStop(0, rank[0] + '00'); deep.addColorStop(1, rank[0]);
            d.fillStyle = deep; d.fillRect(0, h - 120, w, 120);
          });
        });
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(photo, 0, 0, W, H);
        var v = g.createRadialGradient(W / 2, H * 0.45, 500, W / 2, H * 0.45, 1200);
        v.addColorStop(0, 'rgba(20,28,30,0)'); v.addColorStop(1, 'rgba(20,28,30,0.5)');
        g.fillStyle = v; g.fillRect(0, 0, W, H);
        var grain = picture(200, 200, function (d) {
          for (var i = 0; i < 5000; i++) { d.fillStyle = i % 2 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'; d.fillRect(Math.floor(chance() * 200), Math.floor(chance() * 200), 2, 2); }
        });
        g.fillStyle = g.createPattern(grain, 'repeat'); g.fillRect(0, 0, W, H);
        g.fillStyle = '#F7F8F3'; g.font = '900 124px "Helvetica Neue", Arial, sans-serif'; g.textAlign = 'center';
        g.fillText('I WANT TO', W / 2, H - 158); g.fillText('BELIEVE', W / 2, H - 44);
      });
      // The light: bright in the middle and up by the ship, soft at the sides.
      BEAM = picture(512, 512, function (g) {
        for (var k = 0; k < 24; k++) {
          var w = 1 - k / 24;
          g.fillStyle = 'rgba(255,255,246,0.05)';
          g.beginPath(); g.moveTo(256 - 58 * w, 0); g.lineTo(256 + 58 * w, 0); g.lineTo(256 + 250 * w, 512); g.lineTo(256 - 250 * w, 512); g.fill();
        }
        var f = g.createLinearGradient(0, 0, 0, 512);
        f.addColorStop(0, 'rgba(0,0,0,1)'); f.addColorStop(0.75, 'rgba(0,0,0,0.62)'); f.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalCompositeOperation = 'destination-in'; g.fillStyle = f; g.fillRect(0, 0, 512, 512);
      });
    }
    function ufo() {
      // In from far off in a curve, and away again the same as it came: small.
      var into = smooth(ramp(0.5, 1.08)), leave = Math.pow(ramp(1.98, 2.42), 2.2);
      var near = (0.12 + 0.88 * into * into) * (1 - 0.8 * leave), hang = into * (1 - leave);
      var x = 280 + 1040 * Math.pow(1 - into, 1.3) + 9 * Math.sin(s * 3.1) * hang + 520 * leave;
      var y = -215 - 105 * Math.sin(Math.PI * (1 - into) * 0.9) + 8 * Math.sin(s * 4.3) * hang - 520 * leave;
      var seen = smooth(ramp(0, 0.4)); // the picture, out of the dark
      if (seen < 1) dark();
      ctx.globalAlpha = seen; ctx.drawImage(SKY, X0, Y0); ctx.globalAlpha = 1;
      warm([SHIP, BEAM, MINT, HALO]);
      var on = smooth(ramp(1.02, 1.2)) * (1 - ramp(1.95, 2.1)), long = 660 * smooth(ramp(1.02, 1.2));
      if (on) {
        put(MINT, x, 440, 1150, 150, 0.55 * on * ramp(1.14, 1.24));
        ctx.globalAlpha = on; ctx.drawImage(BEAM, x - 400, y + 42, 800, long); ctx.globalAlpha = 1;
      }
      // They lose their weight first, then go up one by one, the middle first.
      [2, 1, 0, 1, 2].forEach(function (from, i) {
        var at = 1.2 + 0.09 * from + 0.03 * i, up = Math.pow(ramp(at, at + 0.52), 2.1), afloat = smooth(ramp(1.1, 1.32));
        if (up >= 1) return;
        var b = LETTERS[i], mx = (b[0][0] + b[Math.floor(b.length / 2)][0]) / 2, k = 1 - 0.88 * up;
        ctx.save();
        ctx.translate(mx + (x - mx) * smooth(up), 130 + (y + 40 - 130) * up - 16 * afloat + 5 * Math.sin(s * 6 + i * 1.7) * afloat);
        ctx.rotate(((i % 2 ? 1 : -1) * (0.08 * afloat + 1.1 * up)) + 0.05 * Math.sin(s * 5 + i) * afloat); ctx.scale(k, k); ctx.translate(-mx, -130);
        letter(i, come(i), '#12181A'); // dark, against the day
        ctx.restore();
      });
      // Home comes up in the pool of light they left, and spreads.
      var open = Math.pow(ramp(1.84, 2.6), 2.3);
      if (open > 0) {
        var wide2 = 380 + 4200 * open, mid = 190 + 240 * (1 - smooth(Math.min(1, open * 3))); // from the treetops up
        put(MINT, 280, mid, wide2 * 1.25, wide2 * (0.3 + 0.95 * Math.min(1, open * 3)), 0.5 * (1 - open));
        ctx.globalCompositeOperation = 'destination-out';
        put(HALO, 280, mid, wide2, wide2 * (0.22 + 0.78 * Math.min(1, open * 3)), ramp(1.84, 1.98));
        ctx.globalCompositeOperation = 'source-over';
      }
      if (leave >= 1 || into <= 0) return; // not in sight while VELOX waits for Home
      ctx.save();
      ctx.translate(x, y); ctx.rotate((-0.3 * Math.sin(Math.PI * into) + 0.03 * Math.sin(s * 3.1) * hang + 0.4 * leave)); ctx.rotate(-0.07); ctx.scale(near * 0.56, near * 0.56);
      put(MINT, 0, 110, 700, 200, 0.5 * on);
      ctx.globalAlpha = 0.55 + 0.45 * smooth(Math.min(1, near)); // paler far off, in the haze
      ctx.drawImage(SHIP, -600, -290, 1200, 500);
      ctx.globalAlpha = 1;
      ctx.restore();
    }

    // A rolling stone as high as the screen, and the letters running for it.
    // Home is what's left behind the stone.
    var STONE = 625, ROCK, SHADE, DUST, CAVE;
    if (style === 'boulder') {
      var GRID = [], seed = 7;
      for (n = 0; n < 4096; n++) { seed = (seed * 16807) % 2147483647; GRID.push(seed / 2147483647); }
      // Smooth chance: a value at every point, the same each time.
      var rough = function (x, y) {
        var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
        u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        var a = GRID[(j & 63) * 64 + (i & 63)], b = GRID[(j & 63) * 64 + (i + 1 & 63)], c = GRID[(j + 1 & 63) * 64 + (i & 63)], d = GRID[(j + 1 & 63) * 64 + (i + 1 & 63)];
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
      };
      // Hewn, not round: flat faces, each catching the light its own way, here and
      // there a crack between them, chipped edges and weathered all over.
      var SPOTS = [];
      for (n = 0; n < 46; n++) {
        var ring = Math.sqrt((n + 0.5) / 46) * 1.04, way = n * 2.39996 + 0.5 * GRID[n];
        SPOTS.push([ring * Math.cos(way), ring * Math.sin(way), GRID[n + 99] - 0.5, GRID[n + 200] - 0.5, GRID[n + 300]]);
      }
      ROCK = slowly(360, 360, function (x, y, out) {
        var w = 360, u = x / w * 2 - 1, v = y / w * 2 - 1, far = Math.sqrt(u * u + v * v);
        if (far > 1) return;
        // Bent a little first, so the seams aren't ruled.
        var bu = u + 0.13 * (rough(u * 5 + 9, v * 5 + 9) - 0.5), bv = v + 0.13 * (rough(u * 5 + 31, v * 5 + 17) - 0.5);
        var one = 9, two = 9, face = null;
        for (var k = 0; k < 46; k++) {
          var t = SPOTS[k], d = (t[0] - bu) * (t[0] - bu) + (t[1] - bv) * (t[1] - bv);
          if (d < one) { two = one; one = d; face = t; } else if (d < two) two = d;
        }
        var seam = Math.sqrt(two) - Math.sqrt(one), grain = 0.55 * rough(u * 17 + 30, v * 17 + 30) + 0.45 * rough(u * 47 + 50, v * 47 + 50);
        var light = 0.74 + 0.2 * face[2] + 1.9 * (face[2] * (bu - face[0]) + face[3] * (bv - face[1])) + 0.62 * (grain - 0.5) + 0.4 * (rough(u * 3 + 3, v * 3 + 3) - 0.5);
        var split = Math.max(0, Math.min(1, (rough(u * 2.6 + 44, v * 2.6 + 12) - 0.56) * 9)); // where the cracks are
        if (seam < 0.035) light *= 1 - 0.62 * split * (1 - seam / 0.035);
        light *= 1 - 0.8 * Math.pow(far, 5); // round, for all that
        var edge = 0.995 - 0.075 * face[4] - 0.02 * grain;
        out[0] = 190 * light; out[1] = 163 * light; out[2] = (122 + 16 * face[4]) * light;
        out[3] = 255 * Math.max(0, Math.min(1, (edge - far) * w / 2));
      });
      // The passage it comes down: rock walls in torchlight, and a worn floor.
      var WALLS = slowly(320, 180, function (x, y, out) {
        x *= 1.5; y *= 1.5;
        var u = x / 60, v = y / 60, tall = 0.62 * rough(u * 1.3 + 2, v * 2.1 + 7) + 0.38 * rough(u * 3.4 + 22, v * 5 + 3);
        var light = (0.16 + 0.62 * tall) * (0.55 + 0.6 * Math.exp(-(Math.pow((x - 300) / 170, 2) + Math.pow((y - 110) / 110, 2))));
        out[0] = 150 * light; out[1] = 98 * light; out[2] = 54 * light; out[3] = 255;
      });
      // Grain, at the screen's own fineness: light and dark specks in a tile that repeats.
      var GRAIN = slowly(256, 256, function (x, y, out) {
        var t = 0.4 * rough(x / 8, y / 8) + 0.3 * rough(x / 4, y / 4) + 0.3 * rough(x / 2, y / 2) - 0.5;
        out[0] = t > 0 ? 255 : 0; out[1] = t > 0 ? 225 : 0; out[2] = t > 0 ? 180 : 0;
        out[3] = Math.min(255, Math.abs(t) * (t > 0 ? 400 : 700));
      });
      // Put together at full size, with the roof's and the floor's edges drawn sharp.
      CAVE = picture(1440, 810, function () {});
      JOBS.push(function () {
        var g = CAVE.getContext('2d'), grain = g.createPattern(GRAIN, 'repeat');
        function ridge(from, to, f, colours) { // the rock from that height to the edge, along a broken line
          var fade = g.createLinearGradient(0, from, 0, to);
          colours.forEach(function (c, k) { fade.addColorStop(k / (colours.length - 1), c); });
          g.fillStyle = fade; g.beginPath(); g.moveTo(-10, to);
          for (var x = -10; x <= 1450; x += 10) g.lineTo(x, f(x));
          g.lineTo(1450, to); g.fill();
        }
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(WALLS, 0, 0, 1440, 810);
        var roof = function (deep) { return function (x) { var u = x / 180 + deep; return 95 + 150 * rough(u * 1.7 + 3, 9) + 26 * rough(u * 9, 21) - 70 * deep; }; };
        ridge(0, 260, function () { return 0; }, ['rgba(0,0,0,0.75)', 'rgba(0,0,0,0)']);
        ridge(250, 0, roof(0), ['#24160B', '#0D0804']);
        ridge(190, 0, roof(1), ['#150C06', '#070402']);
        ridge(630, 810, function (x) { return 640 + 34 * rough(x / 90 + 11, 5) + 9 * rough(x / 22, 31); }, ['#6B4526', '#3A2413', '#1C1008']);
        // Twice, each askew its own way, or the tile shows as a weave.
        g.globalAlpha = 0.09; g.fillStyle = grain;
        [0.5, -0.9].forEach(function (a) { g.save(); g.translate(720, 405); g.rotate(a); g.fillRect(-850, -850, 1700, 1700); g.restore(); });
        g.globalAlpha = 1;
      });
      var CHIPS = [0, 1, 2, 3, 4, 5].map(function (k) {
        return picture(24, 24, function (g) {
          g.fillStyle = '#6E5232'; g.beginPath();
          for (var n = 0; n < 5; n++) {
            var far = 11 * (0.6 + 0.4 * ((k * 7 + n * 3) % 5) / 4);
            g.lineTo(12 + far * Math.cos(k + n * 1.257), 12 + far * Math.sin(k + n * 1.257));
          }
          g.fill();
        });
      });
      var STONES = ROCK;
      ROCK = picture(900, 900, function () {});
      JOBS.push(function () {
        var g = ROCK.getContext('2d');
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(STONES, 0, 0, 900, 900);
        g.globalCompositeOperation = 'source-atop'; g.globalAlpha = 0.2;
        g.fillStyle = g.createPattern(GRAIN, 'repeat');
        g.translate(450, 450); g.rotate(0.6); g.fillRect(-650, -650, 1300, 1300);
      });
      // What doesn't turn with it: torchlight from ahead, and its own dark side.
      SHADE = picture(400, 400, function (g) {
        [[262, 132, 125, '255,196,120', 0.4], [112, 262, 95, '10,5,2', 0.6], [170, 300, 85, '10,5,2', 0.4]].forEach(function (t) {
          var f = g.createRadialGradient(t[0], t[1], 0, t[0], t[1], t[2]);
          f.addColorStop(0, 'rgba(' + t[3] + ',' + t[4] + ')'); f.addColorStop(0.5, 'rgba(' + t[3] + ',' + t[4] * 0.55 + ')'); f.addColorStop(1, 'rgba(' + t[3] + ',0)');
          g.fillStyle = f; g.fillRect(0, 0, 400, 400);
        });
      });
      DUST = spot('150,122,88', 0);
    }
    function boulder() {
      var p = ramp(0.82, 2.35), run = 2640 * Math.pow(p, 1.8), front = 42 + run - 790 * Math.pow(1 - p, 1.5) - 30, x = front - STONE;
      var fear = ramp(0.5, 0.82), quake = 5 * fear * Math.sin(s * 95) * (1 - ramp(1.7, 2.1));
      ctx.save(); ctx.translate(0, quake);
      if (x < X0 + W) {
        // The torches come up as it starts to shake.
        ctx.save();
        ctx.beginPath(); ctx.rect(Math.max(X0, x), Y0 - 20, W + 40, H + 40); ctx.clip();
        ctx.fillStyle = bg; ctx.fillRect(X0, Y0 - 20, W, H + 40);
        ctx.globalAlpha = smooth(ramp(0.5, 0.8)) * (0.93 + 0.07 * Math.sin(s * 31) * Math.sin(s * 17));
        ctx.drawImage(CAVE, X0 - 12, Y0 - 12, W + 24, H + 24);
        ctx.restore();
      }
      if (!JOBS.length) warm([ROCK, SHADE, CAVE, DUST].concat(CHIPS));
      // Grit from the roof, shaken loose before it's seen.
      if (fear > 0 && s < 1.7) {
        for (var d = 0; d < 26; d++) {
          var drop = ((s - 0.5) * (0.9 + (d % 5) * 0.16) + d * 0.137) % 1, gx = X0 + (d * 577 % 1920);
          if (gx > front) { // a chip of stone: five uneven corners, tumbling
            var big = 8 + d % 4 * 2;
            put(CHIPS[(d + Math.floor(s * (9 + d % 5))) % 6], gx, Y0 + 1100 * drop * drop, big, big, 0.7 * fear);
          }
        }
        ctx.globalAlpha = 1;
      }
      for (var i = 0; i < 5; i++) {
        // The last one's off first.
        var q = ramp(0.82 - 0.03 * i, 0.95), hop = q * 46 * Math.abs(Math.sin(s * 15 + i * 1.1)), b = LETTERS[i];
        turned(q * (11 + 7 * Math.sin(s * 15 + i * 1.1)), (b[0][0] + b[Math.floor(b.length / 2)][0]) / 2, 213, run + 16 * i * q * Math.min(1, p * 4), -hop, function () { letter(i); });
      }
      if (p > 0) {
        ctx.save();
        ctx.translate(x, 130); ctx.rotate(x / STONE);
        ctx.drawImage(ROCK, -STONE, -STONE, STONE * 2, STONE * 2);
        ctx.restore();
        ctx.drawImage(SHADE, x - STONE, 130 - STONE, STONE * 2, STONE * 2);
        // Dust off the ground, before it and behind.
        for (var k = 0; k < 9; k++) {
          var age = (s * 1.6 + k / 9) % 1, size = 240 + 420 * age;
          put(DUST, x + 330 - 190 * k + 60 * age, 690 - 150 * age, size * 1.5, size, 0.5 * (1 - age) * Math.min(1, p * 6) * (1 - ramp(2.08, 2.32)));
        }
      }
      ctx.restore();
    }

    // A race car slides round the word and off through it; where its tyre
    // smoke clears, Home is there.
    var TRACK = [], LAP = [[[-900, 380], [-300, 640], [800, 700], [960, 300]], [[960, 300], [1090, -30], [700, -330], [240, -290]], [[240, -290], [-250, -250], [-620, -120], [-420, 60]], [[-420, 60], [-250, 220], [500, 130], [1560, 60]]];
    (function () {
      var far = 0, last = null;
      LAP.forEach(function (b) {
        for (var i = last ? 1 : 0; i <= 40; i++) {
          var t = i / 40, u = 1 - t, at = [0, 1].map(function (k) { return u * u * u * b[0][k] + 3 * u * u * t * b[1][k] + 3 * u * t * t * b[2][k] + t * t * t * b[3][k]; });
          if (last) far += Math.sqrt(Math.pow(at[0] - last[0], 2) + Math.pow(at[1] - last[1], 2));
          TRACK.push([at[0], at[1], far]); last = at;
        }
      });
    })();
    var ROUND = TRACK[TRACK.length - 1][2];
    function onTrack(d) {
      var i = 1;
      while (i < TRACK.length - 1 && TRACK[i][2] < d) i++;
      var a = TRACK[i - 1], b = TRACK[i], t = (d - a[2]) / (b[2] - a[2]);
      return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), Math.atan2(b[1] - a[1], b[0] - a[0])];
    }
    var SET_OFF = 0.55, GONE = 2.05, SMOKE, CLEAR, FOG, HOLES;
    if (style === 'drift') { SMOKE = spot('201,204,210', 0.45); CLEAR = spot('0,0,0', 0.55); FOG = picture(W / 4, H / 4, function () {}); HOLES = picture(W / 4, H / 4, function () {}); }
    function drift() {
      var d = ROUND * ramp(SET_OFF, GONE), here = onTrack(d), puffs = [];
      var left = 1 - smooth(ramp(2.1, 2.45));
      ctx.globalAlpha = left; dark(); ctx.globalAlpha = 1;
      for (var i = 0; i < 5; i++) letter(i, come(i) * left);
      for (var at = 60, k = 0; at < d - 70; at += 125, k++) {
        var age = s - (SET_OFF + (GONE - SET_OFF) * (at + 70) / ROUND), p = onTrack(at);
        puffs.push([p[0] + 26 * Math.sin(k * 2.4), p[1] + 26 * Math.cos(k * 3.1) - 40 * age, 42 + 330 * (1 - Math.exp(-1.9 * age)), age]);
      }
      // Worked out at a quarter of the size: so many big soft pictures on top of
      // one another are more than a TV has time for, and nobody sees it on smoke.
      var whole = ctx;
      [[FOG, SMOKE, 2.1, function (p) { return 0.62 * (1 - p[3] / 1.1); }], [HOLES, CLEAR, 1.9, function (p) { return p[3] * 1.9; }]].forEach(function (t) {
        ctx = t[0].getContext('2d');
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W / 4, H / 4);
        ctx.setTransform(0.25, 0, 0, 0.25, -X0 / 4, -Y0 / 4);
        puffs.forEach(function (p) { put(t[1], p[0], p[1], p[2] * t[2], p[2] * t[2], t[3](p)); });
      });
      ctx = whole;
      ctx.globalAlpha = left; ctx.drawImage(FOG, X0, Y0, W, H); ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.drawImage(HOLES, X0, Y0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      if (d <= 0 || d >= ROUND) return;
      // Its nose points into the bend, more than it goes: that's the slide.
      var on = onTrack(Math.min(ROUND, d + 260)), turn = Math.atan2(Math.sin(on[2] - here[2]), Math.cos(on[2] - here[2]));
      ctx.save();
      ctx.translate(here[0], here[1]); ctx.rotate(here[2] + Math.max(-1, Math.min(1, turn * 2.6))); ctx.scale(1.5, 1.5);
      [-22, 22].forEach(function (y) {
        var g = ctx.createLinearGradient(70, 0, 420, 0);
        g.addColorStop(0, 'rgba(255,244,210,0.5)'); g.addColorStop(1, 'rgba(255,244,210,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(70, y - 5); ctx.lineTo(420, y * 2.4 - 62); ctx.lineTo(420, y * 2.4 + 62); ctx.lineTo(70, y + 5); ctx.fill();
      });
      ctx.fillStyle = '#15171A';
      [[-58, -42], [-58, 28], [34, -42], [34, 28]].forEach(function (t) { ctx.fillRect(t[0], t[1], 30, 14); });
      ctx.fillStyle = '#7C3407'; ctx.fillRect(-86, -38, 13, 76); // the wing
      fill([[-76, -30], [-40, -35], [20, -33], [62, -27], [80, -14], [80, 14], [62, 27], [20, 33], [-40, 35], [-76, 30]], ORANGE);
      fill([[-76, -7], [80, -5], [80, 5], [-76, 7]], CREAM);
      fill([[14, -23], [30, -18], [30, 18], [14, 23]], '#1B2530');
      fill([[-44, -24], [-32, -21], [-32, 21], [-44, 24]], '#1B2530');
      ctx.fillStyle = '#FFF4D2'; ctx.fillRect(68, -25, 8, 9); ctx.fillRect(68, 16, 8, 9);
      ctx.restore();
    }

    // The O turns into a ring of gold, writing of fire comes up on it, and
    // it grows until you go through it, to Home.
    var GOLD, SIDE, FIRE, GLOW;
    if (style === 'ring') {
      GLOW = spot('255,110,20', 0);
      // A ring of these colours, slantwise across it.
      var band = function (g, out, into, colours) {
        var f = g.createLinearGradient(160, 60, 860, 960);
        colours.forEach(function (c, k) { f.addColorStop(k / (colours.length - 1), c); });
        g.fillStyle = f; g.beginPath(); g.arc(512, 512, out, 0, 7); g.closePath(); g.moveTo(512 + into, 512); g.arc(512, 512, into, 0, 7); g.fill('evenodd');
      };
      GOLD = picture(1024, 1024, function (g) {
        band(g, 510, 398, ['#FFF1B8', '#C98A1E', '#6E4208', '#E9B44A', '#FFF6CF', '#B87A18', '#5A3406']);
        band(g, 498, 412, ['#D9A441', '#F3CF7A', '#A66E14', '#7E4D0B', '#C28A2B', '#F0CC78', '#94600F']);
        band(g, 412, 398, ['#3E2204', '#8A560F', '#FFE08A', '#8A560F', '#4A2A06', '#C98A1E', '#FFF1B8']);
      });
      // What shows of its thickness: the same all through, or it looks like a stack.
      SIDE = picture(512, 512, function (g) { g.scale(0.5, 0.5); band(g, 510, 398, ['#F2C766', '#B57A1B', '#6B410A', '#A8701A', '#F7DC92', '#A06A15', '#4F2E06']); });
      // No real writing: hooks, bows and dots along a line.
      FIRE = picture(1024, 1024, function (g) {
        g.translate(512, 512); g.lineCap = 'round';
        [[17, 'rgba(110,22,0,0.75)', 0], [11, '#E23A00', 26], [7, '#FF8A1C', 10], [3.5, '#FFF6CC', 0]].forEach(function (t) {
          g.lineWidth = t[0]; g.strokeStyle = t[1]; g.shadowColor = '#FF5A00'; g.shadowBlur = t[2];
          for (var k = 0; k < 44; k++) {
            g.save(); g.rotate(k * Math.PI / 22); g.translate(0, -452);
            var kind = (k * 5 + Math.floor(k / 3)) % 6;
            g.beginPath();
            if (kind < 5) { g.moveTo(-30, 12); g.quadraticCurveTo(-4, 20, 24, 10); }
            if (kind % 2) { g.moveTo(-8, 14); g.bezierCurveTo(-22, -20, 22, -26, 8, 4); } else { g.moveTo(4, 14); g.quadraticCurveTo(-10, -8, 12, -30); }
            if (kind === 2 || kind === 4) { g.moveTo(-16, -14); g.lineTo(-13, -19); g.moveTo(-5, -20); g.lineTo(-2, -25); }
            if (kind === 1) { g.moveTo(10, 12); g.quadraticCurveTo(20, 30, 2, 30); }
            g.stroke(); g.restore();
          }
        });
      });
    }
    function mixed(a, b, t) { return 'rgb(' + a.map(function (v, k) { return Math.round(v + (b[k] - v) * t); }).join(',') + ')'; }
    function ring() {
      var turn = smooth(ramp(0.5, 0.92)), go = ramp(1.62, 2.4), lit = smooth(ramp(1.15, 1.6));
      var size = (95 + 155 * smooth(ramp(0.85, 1.62))) * Math.exp(2.3 * go * go), x = 369.5 - 89.5 * turn, y = 130;
      dark();
      if (s <= 0.5) warm([GOLD, SIDE, FIRE, GLOW]);
      [0, 1, 2, 4].forEach(function (i) { letter(i, come(i) * (1 - smooth(ramp(0.55, 1)))); });
      put(GLOW, x, y, size * 5, size * 5, 0.5 * lit * (0.9 + 0.1 * Math.sin(s * 37)) * (1 - go));
      var gold = ramp(0.84, 1);
      if (gold < 1) { // the O, on its way from upright to round
        var to = function (points, r) {
          return points.map(function (p, k) {
            var a = (Math.floor(k / 11) * 90 - 90 + k % 11 * 9) * Math.PI / 180;
            return [p[0] + (x + r * Math.cos(a) - p[0]) * turn, p[1] + (y + r * Math.sin(a) - p[1]) * turn];
          });
        };
        ctx.globalAlpha = come(3); ctx.fillStyle = mixed([255, 247, 230], [226, 169, 60], turn);
        ctx.beginPath(); trace(to(LETTERS[3], size)); trace(to(HOLE, size * 0.78)); ctx.fill('evenodd'); ctx.globalAlpha = 1;
      }
      if (gold > 0) {
        // It sways to one side and the other, and its thickness shows.
        var p = ramp(0.92, 1.62), a = 1.15 * Math.sin(2 * Math.PI * smooth(p)) * (1 - 0.35 * p), flat = Math.cos(a), deep = size * 0.34 * Math.sin(a);
        var slices = Math.min(30, Math.ceil(Math.abs(deep) / 2));
        for (var k = 0; k < slices; k++) put(SIDE, x + deep * (k / slices - 0.5), y, size * 2 * flat, size * 2, gold);
        put(GOLD, x + deep / 2, y, size * 2 * flat, size * 2, gold);
        put(FIRE, x + deep / 2, y, size * 2 * flat, size * 2, lit * (0.88 + 0.12 * Math.sin(s * 29)));
      }
      var open = smooth(ramp(1.56, 1.85));
      if (open > 0) { ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = open; ctx.beginPath(); ctx.arc(x, y, size * 0.776, 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    }

    // VELOX leans back and glides off among the stars; then they stretch into
    // streaks, and where those come from is Home.
    var FAR = [], VOID, BLUE;
    if (style === 'warp') {
      VOID = spot('0,0,0', 0.6); BLUE = spot('150,200,255', 0);
var dice = 5, any01 = function () { dice = (dice * 16807) % 2147483647; return dice / 2147483647; };
      for (n = 0; n < 420; n++) FAR.push([any01() * 6.2832, 25 + 1100 * Math.pow(any01(), 0.62), n % 3]);
    }
    function warp() {
      var cx = 280, cy = 130, off = ramp(0.5, 1.5), lean = 1.12 * smooth(ramp(0.5, 0.9)), jump = ramp(1.3, 2.3);
      var cos = Math.cos(lean), sin = Math.sin(lean), away = 900 + 9000 * Math.pow(off, 2.6), lift = 150 * smooth(ramp(0.5, 0.9));
      dark();
      if (s <= 0.5) warm([VOID, BLUE]);
      // A dot, then longer and longer, outwards, faster and faster.
      var rush = 1700 * Math.pow(jump, 2.6), long = 2600 * Math.pow(jump, 1.8);
      ['#FFFFFF', '#BFDCFF', '#86B4F5'].forEach(function (colour, c) {
        ctx.fillStyle = colour; ctx.globalAlpha = ramp(0, 0.4) * (0.45 + 0.5 * ramp(1.3, 1.6)); ctx.beginPath();
        FAR.forEach(function (t) {
          if (t[2] !== c) return;
          var k = t[1] / 700, r = t[1] + rush * k, e = r + 3 + long * k, ca = Math.cos(t[0]), sa = Math.sin(t[0]), w = 1.4 + 5 * jump * k;
          if (r > 1150) return;
          ctx.moveTo(cx + r * ca - sa, cy + r * sa + ca); ctx.lineTo(cx + e * ca - sa * w, cy + e * sa + ca * w);
          ctx.lineTo(cx + e * ca + sa * w, cy + e * sa - ca * w); ctx.lineTo(cx + r * ca + sa, cy + r * sa - ca);
        });
        ctx.fill();
      });
      ctx.globalAlpha = 1;
      // The word on a floor that leans away from you.
      var seen = function (p) { var up = 130 - p[1] - lift * 0.6, z = away + up * sin; return [cx + (p[0] - cx) * 900 / z, cy + (lift * 1.5 - up * cos) * 900 / z]; };
      var yellow = smooth(ramp(0.5, 0.85)), gone = 1 - ramp(1.28, 1.48);
      LETTERS.forEach(function (l, i) {
        var a = come(i) * gone;
        if (a <= 0) return;
        ctx.globalAlpha = a; ctx.fillStyle = mixed(i ? [255, 247, 230] : [217, 95, 14], [255, 206, 58], yellow);
        ctx.beginPath(); trace(l.map(seen)); if (i === 3) trace(HOLE.map(seen)); ctx.fill('evenodd');
      });
      ctx.globalAlpha = 1;
      var open = Math.pow(ramp(1.82, 2.4), 2);
      put(BLUE, cx, cy, 300 + 3600 * Math.pow(jump, 3), 300 + 3600 * Math.pow(jump, 3), 0.9 * ramp(1.5, 1.9) * (1 - ramp(2.05, 2.35)));
      if (open > 0) {
        ctx.globalCompositeOperation = 'destination-out';
        put(VOID, cx, cy, 60 + 4300 * open, 60 + 4300 * open, ramp(1.82, 1.92));
        ctx.globalCompositeOperation = 'source-over';
      }
    }

    // An axe comes through the door VELOX is on, blow by blow, until the door
    // gives way: behind it is Home.
    // Each blow: when, where, half as wide and high as the hole, how the blade
    // leans. The right-hand panel first.
    var BLOWS = [[0.84, 560, -190, 78, 165, 0.1], [1.12, 455, -205, 84, 160, -0.1], [1.4, 62, -195, 112, 168, 0.14], [1.68, 268, 70, 120, 400, -0.06]];
    var DOOR, ROOM, BLADE, CHIP, HALVES = null, DL = -240, DR = 800; // the door's sides
    if (style === 'axe') {
      DOOR = picture(780, 840, function () {});
      ROOM = picture(960, 540, function () {});
      JOBS.push(function () {
        var g = DOOR.getContext('2d'), seed = 11;
        function any() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
        g.scale(0.75, 0.75); g.translate(-DL, 430);
        g.fillStyle = '#CFC8B6'; g.fillRect(DL, -430, 1040, 1120);
        // Brush strokes in the paint: up and down, and along the rail.
        function brushed(x, y, w, h, along) {
          g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
          for (var k = 0; k < (along ? h : w) / 3; k++) {
            g.fillStyle = any() < 0.5 ? 'rgba(90,78,58,' + 0.07 * any() + ')' : 'rgba(255,255,248,' + 0.13 * any() + ')';
            if (along) g.fillRect(x, y + any() * h, w, 1 + 2 * any()); else g.fillRect(x + any() * w, y, 1 + 2 * any(), h);
          }
          g.restore();
        }
        brushed(DL, -430, 1040, 1120); brushed(DL + 95, 5, 850, 250, true);
        g.fillStyle = 'rgba(70,58,40,0.28)'; g.fillRect(DL + 95, 4, 850, 2); g.fillRect(DL + 95, 255, 850, 2);
        // The panels: let in, with a moulding round them, raised in the middle.
        [[-145, -520, 385, 510], [320, -520, 385, 510], [-145, 272, 385, 520], [320, 272, 385, 520]].forEach(function (b) {
          [[0, '#8F8774', '#F1ECDC'], [9, '#B9B19D', '#DDD6C4'], [18, '#7E7663', '#E6E0CF']].forEach(function (m) {
            var x = b[0] + m[0], y = b[1] + m[0], w = b[2] - 2 * m[0], h = b[3] - 2 * m[0], t = 9;
            fillIn([[x, y], [x + w, y], [x + w - t, y + t], [x + t, y + t], [x + t, y + h - t], [x, y + h]], m[1]);
            fillIn([[x + w, y], [x + w, y + h], [x, y + h], [x + t, y + h - t], [x + w - t, y + h - t], [x + w - t, y + t]], m[2]);
          });
          g.fillStyle = '#C6BFAC'; g.fillRect(b[0] + 27, b[1] + 27, b[2] - 54, b[3] - 54);
          brushed(b[0] + 27, b[1] + 27, b[2] - 54, b[3] - 54);
          g.fillStyle = '#D3CCBA'; g.fillRect(b[0] + 58, b[1] + 58, b[2] - 116, b[3] - 116);
          brushed(b[0] + 58, b[1] + 58, b[2] - 116, b[3] - 116);
          g.strokeStyle = 'rgba(80,68,48,0.35)'; g.lineWidth = 2; g.strokeRect(b[0] + 58, b[1] + 58, b[2] - 116, b[3] - 116);
        });
        function fillIn(points, colour) { g.fillStyle = colour; g.beginPath(); points.forEach(function (p) { g.lineTo(p[0], p[1]); }); g.fill(); }
        // The knob and its plate.
        g.fillStyle = '#6E5524'; g.fillRect(736, 70, 38, 150);
        var k = g.createRadialGradient(746, 122, 3, 755, 132, 30);
        k.addColorStop(0, '#FFF3C4'); k.addColorStop(0.35, '#C79A3B'); k.addColorStop(1, '#4E3810');
        g.fillStyle = k; g.beginPath(); g.arc(755, 132, 27, 0, 7); g.fill();
        // A lamp somewhere above; the rest in shade.
        var f = g.createRadialGradient(280, 30, 180, 280, 130, 800);
        f.addColorStop(0, 'rgba(40,22,8,0.05)'); f.addColorStop(1, 'rgba(22,12,6,0.72)'); g.fillStyle = f; g.fillRect(DL, -430, 1040, 1120);
      });
      // The wall round the door, and its frame; where the door is, nothing.
      JOBS.push(function () {
        var g = ROOM.getContext('2d');
        g.scale(0.5, 0.5); g.translate(-X0, -Y0);
        g.fillStyle = '#4A4136'; g.fillRect(X0, Y0, W, H);
        for (var x = X0; x < X0 + W; x += 48) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x, Y0, 24, H); }
        [[DL - 62, 62], [DR, 62]].forEach(function (b, i) {
          g.fillStyle = '#A9A18E'; g.fillRect(b[0], Y0, b[1], H);
          g.fillStyle = 'rgba(255,250,235,0.35)'; g.fillRect(b[0] + 8, Y0, 5, H);
          g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(b[0] + 44, Y0, 4, H); g.fillRect(i ? b[0] : b[0] + 56, Y0, 6, H);
        });
        var f = g.createRadialGradient(280, 60, 300, 280, 130, 1120);
        f.addColorStop(0, 'rgba(12,7,4,0.25)'); f.addColorStop(1, 'rgba(8,5,3,0.9)'); g.fillStyle = f; g.fillRect(X0, Y0, W, H);
        g.fillStyle = '#0C0906'; g.fillRect(DL - 4, Y0, DR - DL + 8, H);
        g.clearRect(DL + 14, Y0, DR - DL - 28, H); // a little in over the door's edges
      });
      // The head of the axe, its edge towards the left.
      BLADE = picture(300, 420, function (g) {
        var f = g.createLinearGradient(20, 0, 290, 0);
        f.addColorStop(0, '#F4F8FB'); f.addColorStop(0.16, '#C4CDD6'); f.addColorStop(0.19, '#7C8792'); f.addColorStop(0.7, '#4A535D'); f.addColorStop(1, '#23292F');
        g.fillStyle = f; g.beginPath(); g.moveTo(62, 8); g.quadraticCurveTo(-34, 210, 62, 412); g.quadraticCurveTo(140, 292, 290, 276); g.lineTo(290, 144); g.quadraticCurveTo(140, 128, 62, 8); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(62, 12); g.quadraticCurveTo(-30, 210, 62, 408); g.stroke();
      });
      // A splinter: bare wood, paint still on one side.
      CHIP = picture(64, 20, function (g) { g.fillStyle = '#C08A4E'; g.beginPath(); g.moveTo(0, 9); g.lineTo(40, 1); g.lineTo(64, 8); g.lineTo(44, 17); g.lineTo(12, 15); g.fill(); g.fillStyle = '#E4DDCB'; g.beginPath(); g.moveTo(2, 9); g.lineTo(40, 2); g.lineTo(62, 8); g.lineTo(30, 9); g.fill(); });
    }
    // Torn along the grain: splinters up and down, each its own length.
    function torn(b, k, more) {
      var up = [], down = [], n = 12, w = b[3] + more;
      for (var i = 0; i <= n; i++) {
        var x = i / n * 2 - 1, tall = (b[4] + more * 2.4) * Math.pow(1 - Math.pow(Math.abs(x), 2.6), 0.6), odd = i % 2;
        var a = ((i * 7 + k * 5) % 11) / 10, c = ((i * 5 + k * 3 + 4) % 11) / 10, px = b[1] + w * (x + 0.05 * (a - 0.5));
        up.push([px, b[2] - 12 - tall * (odd ? 0.5 + 0.5 * a : 0.3 + 0.35 * c)]);
        down.unshift([px + 6, b[2] + 12 + tall * (odd ? 0.3 + 0.35 * a : 0.5 + 0.5 * c)]);
      }
      return up.concat(down);
    }
    var CRACK = [[262, -430], [240, -330], [275, -190], [238, -60], [285, 60], [245, 190], [280, 330], [250, 470], [270, 690]];
    function axe() {
      var fall = Math.pow(ramp(1.84, 2.5), 2), shake = 0, light = smooth(ramp(0.5, 0.78)), blows = BLOWS.filter(function (b) { return s >= b[0]; });
      BLOWS.forEach(function (b) { if (s > b[0]) shake += 13 * Math.sin((s - b[0]) * 75) * Math.exp(-(s - b[0]) * 15); });
      if (s <= 0.5) { dark(); if (!JOBS.length) warm([DOOR, ROOM, BLADE, CHIP]); for (var n = 0; n < 5; n++) letter(n); return; }
      var door = function () {
        ctx.globalAlpha = light; ctx.drawImage(DOOR, DL, -430, 1040, 1120); ctx.globalAlpha = 1;
        LETTERS.forEach(function (l, i) { // painted on it: dark, now that what's behind is pale
          ctx.fillStyle = i ? mixed([255, 247, 230], [44, 28, 20], light) : ORANGE;
          ctx.beginPath(); trace(l); if (i === 3) trace(HOLE); ctx.fill('evenodd');
        });
        blows.forEach(function (b) { var k = BLOWS.indexOf(b); fill(torn(b, k, 15), '#8D8571'); fill(torn(b, k, 11), '#7A4A20'); fill(torn(b, k, 8), '#D6A264'); });
        blows.forEach(function (b) { cut(torn(b, BLOWS.indexOf(b), 0)); });
      };
      ctx.save(); ctx.translate(shake, shake * 0.4);
      // In through the doorway at the end.
      ctx.translate(280, 130); ctx.scale(1 + 1.5 * fall, 1 + 1.5 * fall); ctx.translate(-280, -130);
      if (light < 1) dark();
      if (s < 1.84) door();
      ctx.globalAlpha = light; ctx.drawImage(ROOM, X0 - 20, Y0 - 11, W + 40, H + 22); ctx.globalAlpha = 1;
      if (s >= 1.84 && fall < 1) {
        // The door in two, each half a picture of its own: drawn the once.
        if (!HALVES) HALVES = [-1, 1].map(function (way) {
          return picture(780, 840, function (g) {
            var whole = ctx;
            ctx = g; g.scale(0.75, 0.75); g.translate(-DL, 430);
            g.beginPath(); g.moveTo(way < 0 ? DL : DR, -430); CRACK.forEach(function (p) { g.lineTo(p[0], p[1]); }); g.lineTo(way < 0 ? DL : DR, 690); g.clip();
            door(); ctx = whole;
          });
        });
        HALVES.forEach(function (half, i) {
          var way = i ? 1 : -1;
          ctx.save(); ctx.translate(262 + way * 900 * fall, 700 + 420 * fall); ctx.rotate(way * 0.8 * fall); ctx.translate(-262, -700);
          ctx.drawImage(half, DL, -430, 1040, 1120); ctx.restore();
        });
      }
      blows.forEach(function (b) {
        var k = BLOWS.indexOf(b), t = s - b[0], off = t + 0.09;
        if (t > 0.75) return;
        // Through it comes, sticks a moment, and is pulled back.
        var out = 1 - smooth(ramp(b[0] + 0.1, b[0] + 0.2));
        if (out > 0) {
          // Smaller first, then away behind the wood.
          var back = 1 - 0.5 * Math.min(1, (1 - out) * 2), aside = 300 * Math.max(0, 0.5 - out);
          ctx.save(); if (out < 0.5) { ctx.beginPath(); trace(torn(b, k, 0)); ctx.clip(); }
          ctx.translate(b[1], b[2]); ctx.rotate(b[5]); ctx.scale(k % 2 ? -1 : 1, 1);
          put(BLADE, 15 * Math.min(1, (1 - out) * 2) + aside * 1.4, 0, 235 * back, 330 * back); ctx.restore();
        }
        for (var c = 0; c < 12; c++) {
          var a = c * 2.4 + k, v = 320 + 110 * (c % 5);
          ctx.save(); ctx.translate(b[1] + Math.cos(a) * v * off * 1.9, b[2] + Math.sin(a) * v * off * 1.5 - 120 * t + 1500 * t * t); ctx.rotate(a + t * (9 - c % 7 * 3));
          put(CHIP, 0, 0, 34 + 8 * (c % 6), 11 + 2 * (c % 4), 1 - ramp(b[0] + 0.5, b[0] + 0.75)); ctx.restore();
        }
      });
      ctx.restore();
    }

    // Something heavy comes this way: at each step the picture shivers in
    // rings, like water in a glass. The last one comes down right here.
    var STEPS = [0.58, 0.98, 1.38], PRINT = [], SHARDS = [], FINE = [], PLATE = null;
    if (style === 'steps') {
      // The foot: three thick toes, a claw's mark off the end of each, and a heel.
      // Each: where it starts, which way, how long, how wide.
      [[280, 330, -90, 440, 80], [262, 330, -130, 380, 70], [298, 330, -50, 380, 70], [280, 230, 90, 215, 108]].forEach(function (t, k) {
        var a = t[2] * Math.PI / 180, at = function (along, side) { return [t[0] + along * Math.cos(a) - side * Math.sin(a), t[1] + along * Math.sin(a) + side * Math.cos(a)]; }, l = [], back = [];
        for (var i = 0; i <= 16; i++) { var q = i / 16, w = t[4] * (k === 3 ? 1 : 0.8 + 0.28 * Math.sin(Math.PI * Math.pow(q, 1.3))) * Math.sqrt(1 - Math.pow(q, k === 3 ? 3 : 4)); l.push(at(t[3] * q, w)); back.unshift(at(t[3] * q, -w)); }
        PRINT.push(l.concat(back));
        if (k < 3) PRINT.push([at(t[3] + 8, 30), at(t[3] + 84, 5), at(t[3] + 8, -30)]);
      });
      // The dark in pieces round it: rings of corners, shifted a little each.
      var RINGS = [0, 190, 430, 780, 1500], corner = function (r, a) { a = (a + 13) % 13; var j = ((a * 7 + r * 5) % 9) / 9 - 0.5; var t = (a + 0.75 * j) * Math.PI / 6.5, f = RINGS[r] * (1 + 0.5 * j); return [280 + f * Math.cos(t), 130 + f * Math.sin(t)]; };
      for (var r = 0; r < 4; r++) for (n = 0; n < 13; n++) SHARDS.push(r ? [corner(r, n), corner(r + 1, n), corner(r + 1, n + 1), corner(r, n + 1)] : [[280, 130], corner(1, n), corner(1, n + 1)]);
      // The letters with points all along their sides, so they can ripple.
      FINE = LETTERS.concat([HOLE]).map(function (l) {
        var out = [];
        l.forEach(function (p, i) {
          var q = l[(i + 1) % l.length], m = Math.max(1, Math.round(Math.sqrt(Math.pow(q[0] - p[0], 2) + Math.pow(q[1] - p[1], 2)) / 14));
          for (var k = 0; k < m; k++) out.push([p[0] + (q[0] - p[0]) * k / m, p[1] + (q[1] - p[1]) * k / m]);
        });
        return out;
      });
    }
    function steps() {
      var shake = 0, down = ramp(1.62, 1.67), fall = ramp(1.86, 2.5);
      STEPS.concat([1.64]).forEach(function (t, i) { if (s > t) shake += (5 + 5 * i) * Math.sin((s - t) * 62) * Math.exp(-(s - t) * 11); });
      ctx.save(); ctx.translate(shake * 0.3, shake);
      // How far a point is pushed out from the middle by the rings going by.
      var push = function (p) {
        var dx = p[0] - 280, dy = p[1] - 130, d = Math.sqrt(dx * dx + dy * dy) || 1, o = 0;
        STEPS.forEach(function (t, i) { var q = s - t; if (q > 0 && q < 0.8) o += (7 + 4 * i) * Math.sin((d - q * 900) / 26) * Math.exp(-Math.pow((d - q * 620) / 170, 2)) * (1 - q / 0.8); });
        return [p[0] + dx / d * o, p[1] + dy / d * o];
      };
      var word = function () {
        LETTERS.forEach(function (l, i) {
          ctx.globalAlpha = come(i); ctx.fillStyle = i ? CREAM : ORANGE;
          ctx.beginPath(); trace(FINE[i].map(push)); if (i === 3) trace(FINE[5].map(push)); ctx.fill('evenodd');
        });
        ctx.globalAlpha = 1;
      };
      // What's left round the print, in pieces, and the letters: drawn once, each falls with its bit of it.
      if (!PLATE || PLATE.of !== bg) {
        PLATE = [0, 1].map(function (word) { return picture(W, H, function (g) {
          var whole = ctx; ctx = g; g.translate(-X0, -Y0);
          if (word) LETTERS.forEach(function (l, i) { letter(i, 1); });
          else { dark(); g.strokeStyle = 'rgba(190,215,230,0.45)'; g.lineWidth = 3; SHARDS.forEach(function (shard) { g.beginPath(); trace(shard); g.stroke(); }); }
          PRINT.forEach(function (part) { cut(part); }); ctx = whole;
        }); });
        PLATE.of = bg;
      }
      warm(PLATE);
      if (!fall) { ctx.fillStyle = bg; ctx.fillRect(X0 - 30, Y0 - 30, W + 60, H + 60); word(); }
      else SHARDS.forEach(function (shard, k) { // the nearest go first
        var wait = 0.36 * Math.floor(k / 13) / 3 + 0.1 * ((k * 5) % 7) / 7, p = Math.max(0, (fall - wait) / (1 - wait)), far = 2600 * p * p;
        if (far > 2400) return;
        var mx = 0, my = 0; shard.forEach(function (c) { mx += c[0] / shard.length; my += c[1] / shard.length; });
        turned((k % 2 ? 1 : -1) * 70 * p * p, mx, my, (mx - 280) * 0.3 * p, far, function () {
          if (k < 39) { ctx.beginPath(); trace(shard); ctx.clip(); ctx.drawImage(PLATE[0], X0, Y0); return; }
          fill(shard, bg);
          ctx.strokeStyle = 'rgba(190,215,230,0.45)'; ctx.lineWidth = 2; ctx.beginPath(); trace(shard); ctx.stroke();
        });
      });
      if (fall > 0) LETTERS.forEach(function (l, i) { // the letters go with the pieces
        var p = Math.max(0, fall - 0.05 * ((i * 3) % 5)); if (p < 0.8) turned((i % 2 ? 80 : -70) * p, l[0][0] + 30, 130, (i - 2) * 160 * p, 1700 * p * p, function () { var x, t = LETTERS.map(function (o) { return Math.min.apply(null, o.map(function (c) { return c[0]; })); }); x = t[i] - 3; var w = (i < 4 ? t[i + 1] - 3 : 525) - x; ctx.drawImage(PLATE[1], x - X0, 30 - Y0, w, 200, x, 30, w, 200); });
      });
      // The rings themselves, as light on water.
      ctx.lineWidth = 3;
      STEPS.forEach(function (t, i) {
        var q = s - t;
        if (q < 0 || q > 0.8) return;
        for (var k = 0; k < 4; k++) {
          var rr = q * 900 - k * 82;
          if (rr < 20) continue;
          ctx.strokeStyle = 'rgba(190,222,240,' + (0.62 * (1 - q / 0.8) * (1 - k / 5)).toFixed(3) + ')';
          ctx.beginPath(); ctx.ellipse(280, 130, rr, rr, 0, 0, 7); ctx.stroke();
        }
      });
      if (down > 0 && !fall) {
        // The foot comes down: cracks run from it, and there's light in the print.
        var run = ramp(1.64, 1.84);
        ctx.strokeStyle = 'rgba(200,222,235,0.75)'; ctx.lineWidth = 3; ctx.beginPath();
        SHARDS.forEach(function (c, k) { if (Math.floor(k / 13) >= 4 * run) return; ctx.moveTo(c[0][0], c[0][1]); ctx.lineTo(c[1][0], c[1][1]); if (k > 12 && (k * 7) % 5 < 2) ctx.lineTo(c[2][0], c[2][1]); });
        ctx.stroke();
      }
      if (down > 0 && !fall) {
        var big = 1.5 - 0.5 * down, seen = function (p) { return [280 + (p[0] - 280) * big, 130 + (p[1] - 130) * big]; };
        ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = down; ctx.fillStyle = '#000';
        PRINT.forEach(function (part) { ctx.beginPath(); trace(part.map(seen)); ctx.fill(); });
        ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      }
      ctx.restore();
    }

    // White dots blink across over VELOX, and the last one opens into the
    // barrel of a gun. It looks about, finds VELOX at the other end, and
    // fires: red runs down, and what was white is Home.
    var BARREL, INNER = 0.27;
    if (style === 'barrel') {
      BARREL = picture(1200, 1200, function () {});
      // Dark steel: eight lands winding away from you, lit from two sides.
      for (n = 0; n < 8; n++) JOBS.push((function (k) {
        return function () {
          var g = BARREL.getContext('2d'), SLICES = 12;
          g.setTransform(1, 0, 0, 1, 600, 600);
          for (var j = 0; j < SLICES; j++) {
            var from = (k + j / SLICES) * Math.PI / 4, u = j / SLICES, wide = Math.PI / 4 / SLICES + 0.006, pts = [], back = [];
            // Across one: the flat of it, its bright edge, then the groove, deep in shade.
            var steel = u < 0.5 ? 0.5 + 0.35 * u : u < 0.6 ? 1 : 0.1 + 0.28 * (u - 0.6);
            var lit = steel * (0.3 + 0.7 * Math.pow(Math.abs(Math.cos(from + 0.5)), 1.6));
            for (var i = 0; i <= 30; i++) {
              var t = i / 30, rr = 600 * (INNER + (1 - INNER) * t), tw = from + 0.95 * Math.log(rr / (600 * INNER));
              pts.push([rr * Math.cos(tw), rr * Math.sin(tw)]); back.unshift([rr * Math.cos(tw + wide), rr * Math.sin(tw + wide)]);
            }
            var f = g.createRadialGradient(0, 0, 600 * INNER, 0, 0, 600);
            [1, 0.72, 0.36, 0.13, 0.03].forEach(function (c, q) { var v = lit * c * 215; f.addColorStop(q / 4, 'rgb(' + Math.round(v * 0.95) + ',' + Math.round(v * 0.98) + ',' + Math.round(v * 1.04) + ')'); });
            g.fillStyle = f; g.beginPath(); pts.concat(back).forEach(function (p) { g.lineTo(p[0], p[1]); }); g.fill();
          }
        };
      })(n));
      JOBS.push(function () {
        var g = BARREL.getContext('2d');
        // Marks of the drill round it, and the rim at the far end.
        g.lineWidth = 1;
        for (var i = 0; i < 60; i++) { g.strokeStyle = i % 2 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.035)'; g.beginPath(); g.arc(0, 0, 600 * INNER + 6 + i * i * 0.12 + i * 2, 0, 7); g.stroke(); }
        g.lineWidth = 12; g.strokeStyle = '#050506'; g.beginPath(); g.arc(0, 0, 600 * INNER + 4, 0, 7); g.stroke();
        g.lineWidth = 2; g.strokeStyle = 'rgba(210,218,228,0.5)'; g.beginPath(); g.arc(0, 0, 600 * INNER + 11, 0.3, 2.6); g.stroke();
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(0, 0, 600 * INNER, 0, 7); g.fill();
      });
    }
    function barrel() {
      var wide = smooth(ramp(0.96, 1.2)), red = ramp(1.86, 2.5), go = ramp(2.2, 2.85), shot = s - 1.78;
      // From the right past the word, back, and still; unsteady once it has fired.
      var sway = red * (1 - go), still = 1 - ramp(1.5, 1.66), kick = shot > 0 ? Math.exp(-shot * 9) * Math.sin(shot * 42) : 0;
      var x = 280 + 250 * (1 - smooth(ramp(1.0, 1.3))) - 210 * Math.sin(Math.PI * smooth(ramp(1.18, 1.62))) + 26 * Math.sin(red * 9) * sway;
      var y = 130 + 34 * Math.sin(2 * Math.PI * ramp(1.05, 1.62)) * still + 22 * Math.sin(red * 7) * sway - 34 * kick;
      var hole = (22 + 283 * wide) * Math.exp(1.7 * go * go);
      dark();
      if (s <= 0.5) { if (!JOBS.length) warm([BARREL]); }
      if (s < 0.96) {
        if (s > 0.68) { ctx.globalAlpha = ramp(0.68, 0.94); ctx.fillStyle = '#000'; ctx.fillRect(X0, Y0, W, H); ctx.globalAlpha = 1; }
        // One dot after another, and each letter is gone once one has been by.
        for (var k = 0; k < 5; k++) {
          var t = 0.52 + 0.09 * k, px = -330 + k * 215;
          if (s >= t) { ctx.globalAlpha = k === 4 ? 1 : 1 - ramp(t + 0.07, t + 0.17); ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(px, 130, 22, 0, 7); ctx.fill(); }
        }
        LETTERS.forEach(function (l, i) { letter(i, come(i) * (1 - ramp(0.66 + 0.045 * i, 0.72 + 0.045 * i))); });
        return;
      }
      ctx.fillStyle = '#000'; ctx.fillRect(X0, Y0, W, H);
      ctx.fillStyle = '#F4F4F1'; ctx.beginPath(); ctx.arc(x, y, hole + 2, 0, 7); ctx.fill();
      var left = 1 - ramp(2.1, 2.3);
      if (left > 0) { // the word at the far end, where it was all along
        ctx.save(); ctx.beginPath(); ctx.arc(x, y, hole, 0, 7); ctx.clip();
        LETTERS.forEach(function (l, i) { ctx.globalAlpha = left; ctx.fillStyle = i ? '#121316' : ORANGE; ctx.beginPath(); trace(l); if (i === 3) trace(HOLE); ctx.fill('evenodd'); });
        if (shot > 0 && shot < 0.12) { ctx.globalAlpha = 1 - shot / 0.12; ctx.fillStyle = '#FFE9B0'; ctx.fillRect(x - hole, y - hole, hole * 2, hole * 2); }
        ctx.restore(); ctx.globalAlpha = 1;
      }
      var size = hole / INNER * 2;
      put(BARREL, x, y, size, size, ramp(0.97, 1.1));
      if (red > 0) { // uneven at its lower edge, as it runs
        ctx.globalAlpha = 0.84; ctx.fillStyle = '#9E0B10'; ctx.beginPath(); ctx.moveTo(X0, Y0);
        for (var c = 0; c <= 120; c++) ctx.lineTo(X0 + c * 16, Y0 - 200 + 1480 * Math.pow(red, 1.3) + (46 * Math.sin(c * 0.13) + 24 * Math.sin(c * 0.31 + 1) + 110 * Math.pow(Math.abs(Math.sin(c * 0.16 + 2)), 9)) * (0.5 + 0.5 * red));
        ctx.lineTo(X0 + W, Y0); ctx.fill(); ctx.globalAlpha = 1;
      }
      var open = smooth(ramp(2.14, 2.4));
      if (open > 0) { ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = open; ctx.beginPath(); ctx.arc(x, y, hole, 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
    }

    // A great moon comes up behind VELOX, a bicycle flies over it, and the
    // moon grows into Home.
    var MOON, BIKE, TREES, SHEEN;
    if (style === 'moon') {
      SHEEN = spot('190,210,255', 0.3);
      MOON = picture(720, 720, function (g) {
        g.beginPath(); g.arc(360, 360, 358, 0, 7); g.clip();
        var f = g.createRadialGradient(300, 280, 60, 360, 360, 370);
        f.addColorStop(0, '#FFFDF0'); f.addColorStop(0.7, '#EFE9D2'); f.addColorStop(1, '#BDB79F'); g.fillStyle = f; g.fillRect(0, 0, 720, 720);
        // Its seas, soft at the edges, and some craters.
        [[250, 210, 120], [330, 170, 90], [180, 320, 100], [420, 250, 84], [500, 340, 70], [300, 400, 60], [230, 470, 74], [540, 220, 52]].forEach(function (m) {
          var t = g.createRadialGradient(m[0], m[1], m[2] * 0.35, m[0], m[1], m[2]); t.addColorStop(0, 'rgba(146,142,128,0.5)'); t.addColorStop(1, 'rgba(146,142,128,0)'); g.fillStyle = t; g.fillRect(0, 0, 720, 720);
        });
        for (var k = 0; k < 34; k++) {
          var a = k * 2.4, d = 330 * Math.sqrt(k / 34), x = 360 + d * Math.cos(a), y = 360 + d * Math.sin(a), rr = 4 + (k * 7) % 15;
          g.fillStyle = 'rgba(120,114,98,0.22)'; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
          g.strokeStyle = 'rgba(255,255,245,0.5)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, rr, 0.4, 2.6); g.stroke();
        }
      });
      // Someone in a hood on a bicycle, with someone small in the basket.
      BIKE = picture(420, 320, function (g) {
        g.fillStyle = g.strokeStyle = '#060A14'; g.lineCap = g.lineJoin = 'round';
        function line(w, points) { g.lineWidth = w; g.beginPath(); points.forEach(function (p) { g.lineTo(p[0], p[1]); }); g.stroke(); }
        [[100, 238], [310, 238]].forEach(function (c) {
          g.lineWidth = 8; g.beginPath(); g.arc(c[0], c[1], 62, 0, 7); g.stroke();
          g.lineWidth = 1.5; for (var k = 0; k < 9; k++) { g.beginPath(); g.moveTo(c[0], c[1]); g.lineTo(c[0] + 60 * Math.cos(k * 0.698), c[1] + 60 * Math.sin(k * 0.698)); g.stroke(); }
        });
        line(8, [[100, 238], [150, 160], [270, 158], [192, 240], [100, 238]]); line(8, [[192, 240], [144, 142]]); line(8, [[310, 238], [266, 128], [286, 116]]); line(11, [[124, 140], [164, 138]]);
        // Legs, back, arms and the hood.
        line(25, [[150, 130], [216, 168], [196, 226]]); line(13, [[196, 232], [220, 236]]);
        line(42, [[152, 118], [184, 66]]); line(17, [[190, 76], [232, 118], [280, 116]]);
        g.beginPath(); g.ellipse(202, 36, 29, 32, 0.25, 0, 7); g.fill(); g.beginPath(); g.moveTo(176, 24); g.lineTo(160, 62); g.lineTo(196, 70); g.fill();
        // The basket, and a wide head under a cloth.
        g.beginPath(); g.moveTo(286, 112); g.lineTo(366, 112); g.lineTo(354, 166); g.lineTo(296, 166); g.fill();
        g.beginPath(); g.ellipse(326, 84, 34, 22, -0.1, 0, 7); g.fill(); g.beginPath(); g.moveTo(294, 88); g.lineTo(290, 118); g.lineTo(364, 118); g.lineTo(358, 84); g.fill();
      });
      TREES = picture(960, 190, function (g) {
        g.fillStyle = '#04070F';
        for (var k = 0; k < 46; k++) {
          var x = k * 21.5, h = 62 + (k * 37) % 74 + 34 * Math.abs(k - 23) / 23, w = h * 0.24;
          for (var t = 0; t < 4; t++) { g.beginPath(); g.moveTo(x, 190 - h + t * h * 0.2); g.lineTo(x + w * (0.45 + 0.2 * t), 190 - h + (t + 1.5) * h * 0.22); g.lineTo(x - w * (0.45 + 0.2 * t), 190 - h + (t + 1.5) * h * 0.22); g.fill(); }
          g.fillRect(x - 14, 190 - h * 0.25, 28, h);
        }
      });
    }
    function moon() {
      var up = 1 - Math.pow(1 - ramp(0.5, 1.15), 2.4), go = ramp(1.78, 2.45), big = 430 * Math.exp(1.7 * go * go), y = 1140 - 1010 * up, night = smooth(ramp(0.5, 1));
      dark();
      if (s <= 0.5) warm([MOON, BIKE, TREES, SHEEN]);
      ctx.fillStyle = '#FFFFFF';
      STARS.forEach(function (t, i) { ctx.globalAlpha = ramp(0, 0.4) * (0.35 + 0.25 * Math.sin(i * 2 + s * 3)); ctx.fillRect(t[0], t[1], t[2] * 2, t[2] * 2); });
      ctx.globalAlpha = 1;
      if (s > 0.5) { put(SHEEN, 280, y, big * 3.4, big * 3.4, 0.34 * night); put(MOON, 280, y, big * 2, big * 2); }
      var left = 1 - ramp(1.8, 2.05);
      LETTERS.forEach(function (l, i) { // dark against the moon as it comes up behind them
        if (left <= 0) return;
        ctx.globalAlpha = come(i) * left; ctx.fillStyle = mixed(i ? [255, 247, 230] : [217, 95, 14], i ? [16, 24, 46] : [217, 95, 14], smooth(ramp(0.66, 0.84)));
        ctx.beginPath(); trace(l); if (i === 3) trace(HOLE); ctx.fill('evenodd');
      });
      ctx.globalAlpha = 1;
      var open = smooth(ramp(1.84, 2.15));
      if (open > 0) { ctx.globalCompositeOperation = 'destination-out'; ctx.globalAlpha = open; ctx.beginPath(); ctx.arc(280, y, big * 0.995, 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
      // Up over the trees and across, and out the other side.
      var p = (s - 0.86) / 1.19;
      if (s > 0.5 && p > -0.14 && p < 1.12) turned(-16 + 26 * p, 0, 0, -620 + 1850 * p, 225 - 340 * Math.sin(Math.PI * (0.12 + 0.72 * p)), function () { ctx.drawImage(BIKE, -150, -114, 300, 229); });
      if (go < 1 && s > 0.5) ctx.drawImage(TREES, X0, Y0 + H - 300 * night + 700 * go * go, W, 320);
    }

    // What the next three share: a corner-rounded box, and chance that's the same each time.
    function box(g, l, t, w, h, k, colour) {
      g.beginPath(); g.moveTo(l + k, t); g.arcTo(l + w, t, l + w, t + h, k); g.arcTo(l + w, t + h, l, t + h, k); g.arcTo(l, t + h, l, t, k); g.arcTo(l, t, l + w, t, k); g.closePath();
      if (colour) { g.fillStyle = colour; g.fill(); }
    }
    function dice(seed) { return function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }
    function shade(g, x0, y0, x1, y1, stops) { var f = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(function (c, k) { f.addColorStop(k / (stops.length - 1), c); }); return f; }
    // A flat picture on a hinge at x, its free edge `way` of it (1 or -1), turned by a
    // (0 flat): in strips, each as high as it's near. near: towards us (1) or away (-1).
    function hinged(pic, sx, sw, x, y, w, h, way, a, near, n, edge) {
      var c = Math.cos(a), deep = 0.45 * Math.sin(a) * near, at = function (d) { var k = 1 + deep * d; return [x + way * w * d * c * (1 + 0.35 * deep * d), k]; };
      for (var i = 0; i < n; i++) {
        var p = at(i / n), q = at((i + 1) / n), k = (p[1] + q[1]) / 2, l = Math.min(p[0], q[0]), wide = Math.abs(q[0] - p[0]);
        if (wide < 0.05) continue;
        ctx.drawImage(pic, way > 0 ? sx + sw * i / n : sx + sw * (1 - (i + 1) / n), 0, sw / n, pic.height, l - 0.4, y + h / 2 - h * k / 2, wide + 0.8, h * k);
      }
      var e = at(1); if (!edge) return e;
      var thick = Math.min(Math.abs(X0 + W / 2 - e[0]), 34 * Math.sin(a) * Math.min(1, c * 6)), up = y + h / 2 - h * e[1] / 2; // how thick it is, and its shadow
      if (thick < 0.1) return;
      ctx.fillStyle = 'rgba(0,0,0,' + (0.13 * Math.min(1, c * 2.5)).toFixed(3) + ')'; [26, 54].forEach(function (d) { d = Math.min(d, Math.abs(X0 + W / 2 - e[0]) - thick); if (d > 0) ctx.fillRect(way > 0 ? e[0] + thick : e[0] - thick - d, up, d, h * e[1]); });
      ctx.fillStyle = edge; ctx.fillRect(way > 0 ? e[0] : e[0] - thick, up, thick, h * e[1]);
      // What's inside, seen edge on: a wall of each room, the floor between, and the shell.
      [[0.14, 0.43, '#9DE3E6'], [0.6, 0.36, '#FFD65C']].forEach(function (q) { ctx.fillStyle = q[2]; ctx.fillRect(way > 0 ? e[0] + thick * 0.3 : e[0] - thick, up + h * e[1] * q[0], thick * 0.7, h * e[1] * q[1]); });
    }

    // A city bus comes by with VELOX on its side, through a puddle; where the
    // water runs off, Home is there.
    var STREET, BUS, WHEEL, LAMP, WALKER, CROWN, SHEET, BEAD, DROPS = [];
    if (style === 'bus') {
      LAMP = spot('255,226,170', 0.04);
      STREET = picture(W, H, function (g) {
        var luck = dice(5), road = 742; // the kerb, from the top
        g.fillStyle = shade(g, 0, 0, 0, 640, ['#2A2352', '#7B3F7E', '#DB7A8C', '#F7B58C']); g.fillRect(0, 0, W, H);
        // Houses far and near, with their lights on.
        [[150, '#7D4C80', 0.25], [300, '#2B2346', 0.62]].forEach(function (rank, n) {
          for (var x = -30; x < W; ) {
            var w = 90 + 150 * luck() + 60 * n, top = rank[0] + 170 * luck();
            g.fillStyle = rank[1]; g.fillRect(x, top, w + 1, H);
            if (luck() < 0.35) { g.fillRect(x + w * 0.4, top - 60, 5, 60); } else if (luck() < 0.5) { g.fillRect(x + w * 0.25, top - 26, w * 0.5, 30); }
            for (var wy = top + 22; wy < road - 120; wy += 32) for (var wx = x + 14; wx < x + w - 18; wx += 26) {
              if (luck() > rank[2] * 0.62 || (wx > 690 && wx < 1225 && wy > 425)) continue; // dark behind the word
              g.fillStyle = luck() < 0.8 ? 'rgba(255,214,140,' + (0.25 + 0.6 * luck()) + ')' : 'rgba(190,220,255,0.5)'; g.fillRect(wx, wy, 12, 18);
            }
            x += w + (n ? 0 : 6);
          }
        });
        // Two towers in steps, with a spire, between the far houses and the near.
        [[330, 92, '#5A3A6E'], [1500, 64, '#4B3264']].forEach(function (q) {
          var x = q[0], t = q[1]; g.fillStyle = q[2];
          [[9, 70], [26, 104], [46, 150], [66, 220], [86, 330]].forEach(function (b) { g.fillRect(x - b[0], t + b[1], b[0] * 2, 620 - t - b[1]); });
          g.beginPath(); g.moveTo(x - 9, t + 72); g.lineTo(x, t - 40); g.lineTo(x + 9, t + 72); g.fill();
          if (x > 1000) g.fillRect(x - 3, t - 90, 6, 100);
          g.fillStyle = 'rgba(255,214,140,0.75)'; if (x < 1000) for (var k = 0; k < 3; k++) { g.beginPath(); g.arc(x, t + 104 + k * 24, 10 + k * 8, Math.PI, 0); g.arc(x, t + 104 + k * 24, 6 + k * 8, 0, Math.PI, true); g.fill(); }
          for (var wy = t + 176; wy < 420; wy += 30) for (var wx = -40; wx <= 40; wx += 20) if (Math.abs(wx) < 30 || wy > t + 230) if (luck() < 0.5) g.fillRect(x + wx - 3, wy, 6, 15);
        });
        g.fillStyle = '#2B2346'; [[218, 470, 226], [1400, 440, 190]].forEach(function (b) { g.fillRect(b[0], b[1], b[2], 300); });
        // Shops along the pavement.
        for (var sx = -20, k = 0; sx < W; sx += 242, k++) {
          g.fillStyle = '#1C1733'; g.fillRect(sx, road - 108, 236, 90);
          g.fillStyle = shade(g, 0, road - 84, 0, road - 20, ['#FFE2A8', '#F0A86A']); g.fillRect(sx + 14, road - 84, 208, 60);
          g.fillStyle = '#1C1733'; g.fillRect(sx + 148, road - 84, 8, 62);
          for (var t = 0; t < 8; t++) { g.fillStyle = t % 2 ? '#F6E9E4' : ['#D2386C', '#2F7F86', '#7A4BA0'][k % 3]; g.beginPath(); g.moveTo(sx + 8 + t * 27.5, road - 108); g.lineTo(sx + 36 + t * 27.5, road - 108); g.lineTo(sx + 36 + t * 27.5, road - 86); g.arc(sx + 22 + t * 27.5, road - 86, 13.7, 0, Math.PI); g.fill(); }
        }
        g.fillStyle = '#4A4058'; g.fillRect(0, road - 20, W, 26); g.fillStyle = '#6C5F78'; g.fillRect(0, road - 20, W, 5);
        // The road, wet: everything lit above runs down in it.
        g.fillStyle = shade(g, 0, road, 0, H, ['#2C2440', '#1A1630', '#100E20']); g.fillRect(0, road + 6, W, H);
        for (var r = 0; r < 150; r++) { var rx = W * luck(), ry = road + 14 + 240 * luck(), c = luck(); g.fillStyle = (c < 0.5 ? 'rgba(255,190,120,' : c < 0.8 ? 'rgba(235,110,150,' : 'rgba(150,200,240,') + (0.05 + 0.16 * luck()) + ')'; g.fillRect(rx, ry, 30 + 130 * luck(), 2 + 3 * luck()); }
        // A puddle where its wheel will go, with the lights broken up in it.
        g.save(); g.beginPath(); [[150, 778, 150, 17], [52, 784, 74, 13], [246, 772, 78, 11], [190, 789, 84, 11]].forEach(function (e) { g.moveTo(e[0] + e[2], e[1]); g.ellipse(e[0], e[1], e[2], e[3], 0, 0, 7); });
        g.fillStyle = shade(g, 0, 756, 0, 802, ['#5A4472', '#8A5E86', '#4A3A68']); g.fill(); g.clip();
        for (r = 0; r < 34; r++) { g.fillStyle = ['rgba(255,214,150,0.7)', 'rgba(255,170,160,0.5)', 'rgba(230,235,255,0.45)'][r % 3]; g.fillRect(-20 + 340 * luck(), 760 + 38 * luck(), 10 + 34 * luck(), 2); }
        g.restore();
        // The pavement on our side.
        g.fillStyle = '#15122A'; g.fillRect(0, 888, W, 10); g.fillStyle = '#8A7C98'; g.fillRect(0, 898, W, 7); g.fillStyle = shade(g, 0, 905, 0, 1080, ['#5E5272', '#40375A', '#2C2544']); g.fillRect(0, 905, W, 175);
        g.strokeStyle = 'rgba(20,14,40,0.4)'; g.lineWidth = 2; for (r = -6; r < 20; r++) { g.beginPath(); g.moveTo(960 + (r * 150 - 1000) * 0.9, 905); g.lineTo(960 + (r * 150 - 1000) * 1.25, 1080); g.stroke(); } g.beginPath(); g.moveTo(0, 976); g.lineTo(W, 976); g.stroke();
        for (r = 0; r < 26; r++) { g.fillStyle = 'rgba(255,205,160,' + (0.05 + 0.1 * luck()) + ')'; g.fillRect(W * luck(), 912 + 160 * luck(), 40 + 110 * luck(), 3); }
        var under = g.createRadialGradient(0, 0, 4, 0, 0, 100); under.addColorStop(0, 'rgba(10,6,24,0.75)'); under.addColorStop(1, 'rgba(10,6,24,0)'); g.save(); g.translate(206, 1016); g.scale(1, 0.16); g.fillStyle = under; g.fillRect(-110, -110, 220, 220); g.restore();
      });
      // Someone at the kerb in a pale tutu, from behind: her feet at (150, 470).
      WALKER = picture(300, 490, function (g) {
        var luck = dice(19), k;
        g.lineCap = 'round'; g.lineJoin = 'round';
        // Legs, and shoes with heels.
        g.strokeStyle = '#E9B394'; g.lineWidth = 15; g.beginPath(); g.moveTo(136, 300); g.lineTo(132, 372); g.lineTo(136, 446); g.stroke(); g.beginPath(); g.moveTo(166, 300); g.lineTo(172, 372); g.lineTo(166, 446); g.stroke();
        g.fillStyle = '#F4F0F2'; [[136, -1], [166, 1]].forEach(function (f) { g.beginPath(); g.moveTo(f[0] - 9, 436); g.lineTo(f[0] + 9, 436); g.lineTo(f[0] + 9 + 5 * f[1], 462); g.lineTo(f[0] + 2, 470); g.lineTo(f[0] - 9 + 5 * f[1], 462); g.fill(); g.fillRect(f[0] - 2, 448, 4, 27); });
        // Arms a little out, and a top with thin straps.
        g.strokeStyle = '#E9B394'; g.lineWidth = 13; g.beginPath(); g.moveTo(118, 128); g.quadraticCurveTo(92, 168, 74, 214); g.stroke(); g.beginPath(); g.moveTo(184, 128); g.quadraticCurveTo(212, 166, 232, 206); g.stroke();
        g.fillStyle = '#E9B394'; g.beginPath(); g.moveTo(114, 122); g.quadraticCurveTo(151, 104, 188, 122); g.lineTo(182, 160); g.lineTo(120, 160); g.fill();
        g.fillStyle = '#F08CB0'; g.beginPath(); g.moveTo(119, 142); g.quadraticCurveTo(151, 156, 183, 142); g.lineTo(174, 208); g.lineTo(128, 208); g.fill(); g.strokeStyle = '#F08CB0'; g.lineWidth = 4; g.beginPath(); g.moveTo(126, 146); g.lineTo(130, 116); g.moveTo(176, 146); g.lineTo(172, 116); g.stroke();
        // The skirt: three layers of tulle, each of many pleats.
        [[330, 128, '#E9B9CC'], [296, 116, '#F7D3DF'], [262, 98, '#FFF1F4']].forEach(function (q) {
          g.fillStyle = q[2]; g.beginPath(); g.moveTo(130, 200); g.quadraticCurveTo(151 - q[1] * 0.8, 214, 151 - q[1], q[0] - 8); for (k = 0; k <= 16; k++) g.quadraticCurveTo(151 - q[1] + q[1] * 2 * (k - 0.5) / 16, q[0] + 9 + 12 * Math.sin(Math.PI * k / 16), 151 - q[1] + q[1] * 2 * k / 16, q[0] - 6 + 14 * Math.sin(Math.PI * k / 16)); g.quadraticCurveTo(151 + q[1] * 0.8, 214, 172, 200); g.fill();
          g.lineWidth = 1.5; for (k = 1; k < 24; k++) { var e = -1 + 2 * k / 24; g.strokeStyle = k % 2 ? 'rgba(200,120,155,0.28)' : 'rgba(255,255,255,0.5)'; g.beginPath(); g.moveTo(151 + e * 20, 204); g.quadraticCurveTo(151 + e * q[1] * 0.8, 226, 151 + e * q[1] * 0.97, q[0] - 4 + 12 * (1 - e * e)); g.stroke(); }
        });
        g.fillStyle = '#E77FA6'; g.fillRect(128, 198, 46, 9);
        // A head of loose curls.
        for (k = 0; k < 150; k++) { var a = 6.283 * luck(), d = Math.sqrt(luck()), y = 68 + 56 * d * Math.sin(a); g.strokeStyle = ['#C98A3E', '#E0A955', '#A86A2A', '#F0C476', '#B97A34'][k % 5]; g.lineWidth = 4; g.beginPath(); g.arc(151 + (40 + 7 * Math.max(0, (y - 60) / 50)) * d * Math.cos(a), y, 5 + 5 * luck(), a, a + 4.2); g.stroke(); }
      });
      // Its picture starts at (-580, -230); there VELOX is where it stands.
      BUS = picture(1720, 600, function (g) {
        g.translate(580, 230);
        box(g, -540, -200, 1630, 505, 34, shade(g, 0, -200, 0, 300, ['#FFFFFF', '#E6E9F0', '#C9CEDA', '#8E93A8']));
        g.save(); box(g, -540, -200, 1630, 505, 34); g.clip(); g.fillStyle = shade(g, 0, -12, 0, 300, ['#2A5FB8', '#1F4FA3', '#163A78']); g.fillRect(-540, -6, 1630, 320); g.restore();
        box(g, -480, -214, 1500, 30, 12, '#C4C9D6');
        g.fillStyle = '#E8ECF4'; g.fillRect(-539, 254, 1628, 8); g.fillStyle = '#FFFFFF'; g.fillRect(-539, -12, 1628, 7);
        g.fillStyle = '#23263A'; g.fillRect(-530, 284, 1610, 44);
        // Windows, with the light on and people in them.
        box(g, -390, -166, 1440, 148, 16, '#161A2C');
        for (var k = 0; k < 9; k++) {
          var l = -382 + k * 159;
          g.save(); box(g, l, -158, 150, 132, 10, shade(g, 0, -158, 0, -26, ['#FFE7B4', '#E9B878', '#9C7466'])); g.clip();
          [[38, 0], [106, 1]].forEach(function (q, j) { // no two alike, and some seats empty
            var who = (k * 5 + j * 3) % 8; if (who > 5) return;
            var x = l + q[0], y = -80 + [0, 8, -8, 12, 2, -4][who], big = [18, 16, 19, 14, 17, 18][who];
            g.fillStyle = ['#3A2B46', '#5A3350', '#2C2A48', '#4B2F3E', '#36405E', '#50304A'][who];
            g.beginPath(); g.ellipse(x, y + 62, 33, 44, 0, 0, 7); g.fill(); g.fillRect(x - 6, y + 8, 12, 20); g.beginPath(); g.ellipse(x, y, big * 0.86, big, 0, 0, 7); g.fill();
            g.beginPath(); if (who === 0) g.arc(x + 4, y - 24, 9, 0, 7); else if (who === 1) g.ellipse(x, y + 8, 21, 27, 0, 0, 7); else if (who === 2) { g.ellipse(x, y - 8, 18, 14, 0, 0, 7); g.rect(x - 28, y - 9, 20, 5); } else if (who === 4) g.ellipse(x - 13, y + 12, 10, 24, 0.3, 0, 7); else if (who === 5) g.ellipse(x + 3, y - 5, 21, 18, 0, 0, 7); g.fill();
          });
          g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(l + 20, -158); g.lineTo(l + 62, -158); g.lineTo(l + 10, -26); g.lineTo(l - 32, -26); g.fill();
          g.restore();
        }
        // The door and the windscreen, at the front.
        box(g, -536, -160, 46, 190, 12, shade(g, 0, -160, 0, 30, ['#9FC4DD', '#3A4A68']));
        box(g, -478, -160, 78, 420, 8, '#161A2C'); [-472, -437].forEach(function (x) { box(g, x, -152, 31, 404, 5, shade(g, 0, -152, 0, 60, ['#E3B77F', '#8F7480', '#2A3350'])); });
        box(g, -542, 196, 26, 40, 8, '#FFF3CF'); box(g, 1068, 190, 22, 50, 6, '#D42B3A');
        // What's on its side: VELOX goes here, beside a shoe.
        box(g, -34, 8, 776, 232, 6, '#C9CEDA'); g.fillStyle = shade(g, -60, 0, 716, 0, ['#2A1030', '#4A1540', '#8C1F5A']); g.fillRect(-26, 16, 760, 216);
        g.save(); g.translate(594, 81); g.scale(0.85, 0.85); g.fillStyle = '#FF5FA2';
        g.beginPath(); g.moveTo(112, 6); g.bezierCurveTo(128, 30, 132, 52, 126, 74); g.lineTo(119, 156); g.lineTo(112, 156); g.lineTo(108, 92); g.bezierCurveTo(84, 92, 62, 138, 22, 156); g.lineTo(-28, 156); g.bezierCurveTo(-34, 142, -16, 134, 4, 124); g.bezierCurveTo(44, 104, 78, 52, 112, 6); g.fill();
        g.strokeStyle = '#FFC2DC'; g.lineWidth = 4; g.beginPath(); g.moveTo(106, 20); g.bezierCurveTo(78, 62, 48, 106, 6, 128); g.stroke(); g.restore();
        [-330, 800].forEach(function (x) { g.fillStyle = '#171A28'; g.beginPath(); g.arc(x, 300, 76, Math.PI, 0); g.fill(); });
      });
      WHEEL = picture(128, 128, function (g) {
        g.translate(64, 64); [[63, '#0D0E16'], [40, '#9AA0B2'], [33, '#5B6074'], [12, '#C6CBD8']].forEach(function (c) { g.fillStyle = c[1]; g.beginPath(); g.arc(0, 0, c[0], 0, 7); g.fill(); });
        g.fillStyle = '#1B1D2A'; for (var k = 0; k < 6; k++) { g.beginPath(); g.arc(23 * Math.cos(k * 1.047), 23 * Math.sin(k * 1.047), 5, 0, 7); g.fill(); }
      });
      // Water: what the wheel throws up, the sheet that is when it's over us, and a drop.
      var bead = function (g, x, y, big, tall) {
        g.beginPath(); g.moveTo(x, y - big * tall); g.bezierCurveTo(x + big * 0.35, y - big * tall * 0.4, x + big, y - big * 0.5, x + big, y); g.arc(x, y, big, 0, Math.PI); g.bezierCurveTo(x - big, y - big * 0.5, x - big * 0.35, y - big * tall * 0.4, x, y - big * tall); g.closePath();
      };
      CROWN = picture(1200, 1200, function (g) {
        var luck = dice(91), k;
        g.translate(600, 600);
        // Tongues of it, see-through, out of a middle; round at their ends, with a bright side.
        for (k = 0; k < 46; k++) { // up and out to the sides; hardly any down
          var a = 6.283 * k / 46 + 0.14 * luck(), high = Math.sin(a) > 0.15 ? 0.34 : 0.62 + 0.38 * Math.abs(Math.cos(a * 2)), far = (250 + 300 * luck()) * high, wide = 24 + 34 * luck();
          g.save(); g.rotate(a + Math.PI / 2);
          g.beginPath(); g.moveTo(-wide * 2.4, 0); g.bezierCurveTo(-wide * 1.6, -far * 0.5, -wide * 0.45, -far * 0.7, -wide * 0.55, -far); g.arc(0, -far, wide * 0.55, Math.PI, 0); g.bezierCurveTo(wide * 0.45, -far * 0.7, wide * 1.6, -far * 0.5, wide * 2.4, 0); g.closePath();
          g.fillStyle = shade(g, 0, 0, 0, -far, ['rgba(150,172,214,0.75)', 'rgba(186,204,234,0.5)', 'rgba(232,240,252,0.6)']); g.fill();
          g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-wide * 1.1, -far * 0.42); g.bezierCurveTo(-wide * 0.6, -far * 0.7, -wide * 0.5, -far * 0.85, -wide * 0.42, -far); g.stroke();
          g.restore();
          for (var d = 0; d < 3; d++) { var at = far + 14 + 46 * d * luck() + 20 * luck(), big = 3 + 8 * luck() * (1 - d * 0.25), b = a + 0.05 * (luck() - 0.5); if (at > 585) continue; g.fillStyle = 'rgba(214,228,248,0.85)'; g.beginPath(); g.arc(Math.cos(b) * at, Math.sin(b) * at, big, 0, 7); g.fill(); g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(Math.cos(b) * at - big * 0.3, Math.sin(b) * at - big * 0.35, big * 0.35, 0, 7); g.fill(); }
        }
        var f = g.createRadialGradient(0, 0, 40, 0, 0, 300); f.addColorStop(0, 'rgba(226,236,250,0.95)'); f.addColorStop(0.6, 'rgba(196,212,238,0.7)'); f.addColorStop(1, 'rgba(196,212,238,0)'); g.fillStyle = f; g.fillRect(-300, -300, 600, 600);
      });
      SHEET = picture(960, 760, function (g) { // at half its size: it's water, and soft
        var luck = dice(47), k, top = [];
        for (k = 0; k <= 48; k++) top.push([k * 20, 66 + 30 * Math.sin(k * 0.21 + 1) + 17 * Math.sin(k * 0.52) + 8 * Math.sin(k * 1.1 + 2)]);
        var line = function () { g.beginPath(); g.moveTo(-10, top[0][1]); for (k = 1; k < top.length; k++) g.quadraticCurveTo(top[k - 1][0], top[k - 1][1], (top[k - 1][0] + top[k][0]) / 2, (top[k - 1][1] + top[k][1]) / 2); g.lineTo(970, top[48][1]); };
        line(); g.lineTo(970, 770); g.lineTo(-10, 770); g.closePath(); g.save(); g.clip();
        g.fillStyle = shade(g, 0, 40, 0, 760, ['#DCE7F6', '#B4C6E6', '#8FA4D0', '#7186B8']); g.fillRect(0, 0, 960, 760);
        // It runs: long wavering streaks, light and dark.
        for (k = 0; k < 120; k++) { var x = 960 * luck(), y = 40 + 620 * luck(), h = 80 + 260 * luck(), w = 2 + 15 * luck() * luck(), sway = 14 * (luck() - 0.5); g.strokeStyle = k % 3 ? 'rgba(255,255,255,' + (0.06 + 0.16 * luck()) + ')' : 'rgba(64,84,140,' + (0.05 + 0.1 * luck()) + ')'; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + sway, y + h * 0.3, x - sway, y + h * 0.7, x + sway * 0.4, y + h); g.stroke(); }
        for (k = 0; k < 90; k++) { var r = 2 + 6 * luck() * luck(), bx = 960 * luck(), by = 90 + 650 * luck(); g.strokeStyle = 'rgba(255,255,255,0.5)'; g.lineWidth = 1.2; g.beginPath(); g.arc(bx, by, r, 0, 7); g.stroke(); g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(bx - r * 0.3, by - r * 0.3, r * 0.28, 0, 7); g.fill(); }
        g.restore();
        g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 12; line(); g.stroke(); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 2.5; line(); g.stroke();
      });
      BEAD = picture(64, 128, function (g) {
        bead(g, 32, 96, 24, 3.4); g.fillStyle = shade(g, 0, 10, 0, 122, ['rgba(220,232,250,0.15)', 'rgba(190,208,238,0.6)', 'rgba(150,172,214,0.85)']); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.ellipse(23, 90, 4.5, 8, 0.3, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2.5; g.beginPath(); g.arc(32, 96, 18, 0.5, 1.7); g.stroke();
      });
      var fling = dice(77);
      for (n = 0; n < 34; n++) DROPS.push([fling(), fling(), fling()]);
    }
    function bus() {
      var seen = smooth(ramp(0, 0.4)), b = s < 1.24 ? 2000 * Math.pow((1.24 - s) / 0.74, 2.1) : -2000 * Math.pow(Math.max(0, s - 1.3) / 0.8, 1.6), off = ramp(1.82, 2.56), up = ramp(1.38, 1.8);
      if (off <= 0) {
        if (seen < 1) dark();
        ctx.globalAlpha = seen; ctx.drawImage(STREET, X0, Y0); ctx.globalAlpha = 1;
        warm([BUS, WHEEL, LAMP, WALKER, CROWN, SHEET, BEAD]);
        var bump = 2.5 * Math.sin(s * 31);
        if (s > 0.5) {
          ctx.globalAlpha = 0.45; ctx.fillStyle = '#05050C'; ctx.beginPath(); ctx.ellipse(275 + b, 362, 840, 20, 0, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
          put(LAMP, -700 + b, 300, 760, 260, 0.5);
          ctx.drawImage(BUS, -580 + b, -230 + bump);
          [-330, 800].forEach(function (w) { turned(b * 0.9, 0, 0, w + b, 300, function () { ctx.drawImage(WHEEL, -64, -64); }); });
          put(LAMP, -530 + b, 216 + bump, 190, 190, 0.9);
        }
        // They stand in the street until it's behind them, and go with it.
        ctx.save(); ctx.translate(Math.min(0, b), b < 0 ? bump : 0); LETTERS.forEach(function (l, i) { letter(i); }); ctx.restore();
        // Up from under the wheel, behind her first, then over us all.
        var hit = Math.max(-560, -330 + b), size = 1200 * (0.06 + 0.9 * up + 4.2 * up * up * up), over = ramp(1.48, 1.56);
        if (up > 0 && over < 1) put(CROWN, hit, 372, size, size * 0.86, Math.min(1, up * 8));
        // She sees it coming, too late.
        ctx.globalAlpha = seen; turned(-7 * smooth(ramp(1.36, 1.5)), 0, 0, -478, 604 - 14 * Math.sin(Math.PI * ramp(1.36, 1.56)), function () { ctx.drawImage(WALKER, -150, -470); }); ctx.globalAlpha = 1;
        if (over > 0) put(CROWN, hit, 372, size, size * 0.86, over);
      }
      // A sheet of it, and it runs off; drops are left behind, and follow.
      var wet = smooth(ramp(1.6, 1.78)), gone = Math.pow(off, 1.7);
      if (wet <= 0) return;
      ctx.globalAlpha = wet * (1 - 0.3 * ramp(1.9, 2.2)); ctx.drawImage(SHEET, X0, Y0 - 260 + 1420 * gone, W, 1520); ctx.globalAlpha = 1;
      if (off > 0) DROPS.forEach(function (d) {
        var x = X0 + 30 + (W - 60) * d[0], set = 0.1 + 0.66 * d[1], p = Math.max(0, off - set), y = Y0 - 20 + 1180 * Math.pow(set, 1.7) + (60 + 900 * d[2] * d[2]) * p * p, big = 16 + 26 * d[2] * d[2];
        if (off > set) put(BEAD, x, y, big, big * 2.4, Math.min(1, p * 14) * (1 - ramp(2.36, 2.54)));
      });
    }

    // A row of houses in pastels, VELOX over the shop; its blue door opens and we
    // go in: Home.
    var ROW, NEAR, LEAF, HALL, GATE = [205, 262, 150, 298], PETALS = [];
    if (style === 'hill') {
      var street = function (g) { // in the letters' own points
        var luck = dice(9);
        g.fillStyle = shade(g, 0, -410, 0, -250, ['#8FB9DA', '#CFE2EE']); g.fillRect(-700, -420, 1960, 400);
        var pane = function (l, t, w, h, frame) { // a sash window
          g.fillStyle = 'rgba(60,40,80,0.17)'; g.fillRect(l - 4, t - 2, w + 26, h + 26);
          g.fillStyle = frame; g.fillRect(l - 10, t - 10, w + 20, h + 20); g.fillRect(l - 18, t - 22, w + 36, 14); g.fillRect(l - 18, t + h + 6, w + 36, 10);
          g.fillStyle = shade(g, l, t, l + w, t + h, ['#6E8CA2', '#3E566C', '#8BA6B8']); g.fillRect(l, t, w, h);
          g.fillStyle = 'rgba(255,250,240,0.35)'; g.beginPath(); g.moveTo(l, t); g.lineTo(l + w * 0.24, t); g.quadraticCurveTo(l + w * 0.2, t + h * 0.6, l, t + h * 0.8); g.fill(); g.beginPath(); g.moveTo(l + w, t); g.lineTo(l + w * 0.76, t); g.quadraticCurveTo(l + w * 0.8, t + h * 0.6, l + w, t + h * 0.8); g.fill();
          g.fillStyle = frame; g.fillRect(l + w / 2 - 2.5, t, 5, h); g.fillRect(l, t + h / 2 - 3, w, 6);
        };
        var flowers = function (l, y, w) {
          g.fillStyle = '#4B3A36'; g.fillRect(l, y, w, 16);
          for (var k = 0; k < w * 0.9; k++) { g.fillStyle = ['#3F7A48', '#5B9A58', '#E85D8A', '#F7C1D2', '#FFF3E0', '#D93A62'][Math.floor(luck() * 6)]; g.beginPath(); g.arc(l + w * luck(), y - 1 - 17 * luck() * luck(), 2.5 + 3 * luck(), 0, 7); g.fill(); }
        };
        [[-700, 340, '#F0A9BC', '#2F6B57', 46], [-360, 320, '#F6D98A', '#B5433C', 14], [-40, 640, '#F6F1E7', '', 24], [600, 320, '#A5D4C6', '#6B3F73', 34], [920, 340, '#F2A58C', '#2B4A73', 62]].forEach(function (q) {
          var l = q[0], w = q[1], m = l + w / 2;
          var d = q[4], top = -372 + d;
          // Chimneys, the front, and its cornice with the shadow it throws.
          (q[3] ? [l + 40, l + w - 84] : []).forEach(function (x, n) { g.fillStyle = '#A8604E'; g.fillRect(x, top - 34, 46, 40); g.fillStyle = '#8A4C3E'; g.fillRect(x + 32, top - 34, 14, 40); g.fillStyle = '#C98A5E'; [8, 26].forEach(function (c) { g.fillRect(x + c, top - 46, 11, 13); }); });
          g.fillStyle = q[2]; g.fillRect(l, top + 10, w, 930);
          g.fillStyle = '#FBF8F1'; g.fillRect(l - 3, top, w + 6, 30); g.fillStyle = 'rgba(60,40,80,0.16)'; g.fillRect(l, top + 30, w, 15); g.fillStyle = 'rgba(60,40,80,0.12)'; g.fillRect(l + w - 4, top + 10, 4, 940);
          if (!q[3]) return;
          pane(m - 105, -284 + d, 76, 144 - d, '#FBF8F1'); pane(m + 30, -284 + d, 76, 144 - d, '#FBF8F1');
          if (d === 14 || d === 62) { [-122, -29, 64].forEach(function (x) { pane(m + x, -60, 58, 160, '#FBF8F1'); }); flowers(m - 134, 104, 268); } // three in a row
          else { pane(m - 105, -60, 76, 160, '#FBF8F1'); pane(m + 30, -60, 76, 160, '#FBF8F1'); flowers(m - 118, 104, 102); flowers(m + 17, 104, 102); }
          g.fillStyle = '#FBF8F1'; g.fillRect(l, 150, w, 14); g.fillStyle = 'rgba(60,40,50,0.15)'; g.fillRect(l, 164, w, 7);
          pane(m - 112, 240, 98, 190, '#FBF8F1');
          g.fillStyle = '#FBF8F1'; g.fillRect(m + 14, 214, 122, 346); g.fillStyle = q[3]; g.fillRect(m + 29, 262, 92, 298); g.fillStyle = '#9DB7C6'; g.beginPath(); g.arc(m + 75, 258, 42, Math.PI, 0); g.fill();
          g.fillStyle = 'rgba(0,0,0,0.2)'; [[40, 284], [80, 284], [40, 400], [80, 400]].forEach(function (d) { g.fillRect(m + d[0], d[1], 30, 90); });
          g.fillStyle = '#E9C46A'; g.beginPath(); g.arc(m + 110, 418, 4, 0, 7); g.fill();
        });
        // The shop: windows upstairs, its board, and the door between two windows of books.
        [30, 228, 426].forEach(function (l) { pane(l, -282, 104, 182, '#E9E2D4'); flowers(l - 14, -92, 132); });
        g.fillStyle = 'rgba(60,40,80,0.24)'; g.fillRect(2, 20, 582, 234); g.fillStyle = '#16304F'; g.fillRect(-10, 6, 581, 232); g.strokeStyle = '#D9B65E'; g.lineWidth = 4; g.strokeRect(0, 16, 561, 212);
        [14, 390].forEach(function (l) {
          g.fillStyle = '#16304F'; g.fillRect(l - 12, 268, 180, 292); g.fillStyle = shade(g, 0, 282, 0, 480, ['#FFE9B8', '#E9B877']); g.fillRect(l, 282, 156, 200);
          g.save(); g.beginPath(); g.rect(l, 282, 156, 200); g.clip();
          for (var r = 0; r < 3; r++) { for (var x = l + 4; x < l + 146;) { var bw = 7 + 9 * luck(), bh = 34 + 18 * luck(); g.fillStyle = ['#A33B3B', '#2F5D7C', '#D9A441', '#4E7F5B', '#EFE6D2', '#7A4A78', '#C9683F'][Math.floor(luck() * 7)]; g.fillRect(x, 340 + r * 66 - bh, bw - 1, bh); x += bw; } g.fillStyle = '#6B4B3A'; g.fillRect(l, 340 + r * 66, 156, 6); }
          if (l > 100) { // it sells travel books: a globe, and a map on the other side
            g.fillStyle = '#F3D9A0'; g.fillRect(l + 84, 352, 66, 54); g.strokeStyle = '#C79A4A'; g.lineWidth = 4; g.beginPath(); g.arc(l + 117, 376, 25, -1.2, 1.9); g.stroke(); g.fillStyle = '#4C9CCB'; g.beginPath(); g.arc(l + 115, 375, 20, 0, 7); g.fill(); g.fillStyle = '#6DB36A'; g.beginPath(); g.ellipse(l + 109, 369, 9, 6, 0.5, 0, 7); g.ellipse(l + 121, 383, 6, 8, 0.2, 0, 7); g.fill(); g.fillStyle = '#C79A4A'; g.fillRect(l + 112, 400, 6, 4); g.fillRect(l + 102, 402, 26, 4);
          } else { g.fillStyle = '#F3D9A0'; g.fillRect(l + 6, 352, 78, 54); g.fillStyle = '#FFF7E0'; g.fillRect(l + 11, 358, 68, 46); g.fillStyle = '#8CC6DC'; g.fillRect(l + 11, 358, 68, 46); g.fillStyle = '#B9D79A'; g.beginPath(); g.ellipse(l + 29, 374, 14, 11, 0.4, 0, 7); g.ellipse(l + 36, 390, 8, 11, 0, 0, 7); g.ellipse(l + 63, 372, 12, 9, -0.3, 0, 7); g.ellipse(l + 66, 392, 9, 7, 0.3, 0, 7); g.fill(); g.fillStyle = '#D9482F'; [[24, 372], [31, 378], [39, 381], [47, 380], [54, 376]].forEach(function (d) { g.beginPath(); g.arc(l + d[0], d[1], 1.8, 0, 7); g.fill(); }); g.beginPath(); g.arc(l + 63, 371, 4, 0, 7); g.fill(); g.strokeStyle = 'rgba(90,70,40,0.35)'; g.lineWidth = 1.5; [28, 45, 62].forEach(function (x) { g.beginPath(); g.moveTo(l + x, 358); g.lineTo(l + x, 404); g.stroke(); }); }
          g.restore();
          g.fillStyle = 'rgba(255,255,255,0.14)'; g.beginPath(); g.moveTo(l + 20, 282); g.lineTo(l + 70, 282); g.lineTo(l + 20, 482); g.lineTo(l - 0, 482); g.lineTo(l, 360); g.fill();
          flowers(l - 6, 494, 168);
        });
        g.fillStyle = '#FFFDF8'; g.fillRect(184, 246, 192, 314); g.fillStyle = 'rgba(70,50,60,0.18)'; g.fillRect(198, 256, 164, 304); g.fillStyle = '#FFFDF8'; g.fillRect(176, 242, 208, 12);
        // Pavement, the step, railings and a tree in a tub on each side.
        g.fillStyle = shade(g, 0, 560, 0, 680, ['#C9C2BC', '#A39C98']); g.fillRect(-700, 560, 1960, 130);
        g.fillStyle = 'rgba(70,60,65,0.25)'; for (var f = -700; f < 1260; f += 120) { g.fillRect(f, 590, 2, 90); } g.fillRect(-700, 590, 1960, 2); g.fillRect(-700, 634, 1960, 2);
        g.fillStyle = '#8B8582'; g.fillRect(-700, 682, 1960, 12); g.fillStyle = shade(g, 0, 694, 0, 960, ['#5A5658', '#474446']); g.fillRect(-700, 694, 1960, 270);
        for (f = 0; f < 46; f++) { g.fillStyle = f % 3 ? '#F4B6CB' : '#FFE0EA'; g.beginPath(); g.ellipse(-690 + 1940 * luck(), 586 + 84 * luck(), 7, 3, luck() * 3, 0, 7); g.fill(); } // fallen blossom
        g.fillStyle = '#EDE7DD'; g.fillRect(178, 558, 204, 18); g.fillStyle = '#BDB5AC'; g.fillRect(178, 574, 204, 6);
        g.fillStyle = '#20242C'; [[-690, 300], [-350, 130], [612, 140], [930, 150]].forEach(function (q) { for (var x = q[0]; x < q[0] + 140; x += 17) { g.fillRect(x, 462, 4, 112); g.beginPath(); g.moveTo(x - 3, 464); g.lineTo(x + 2, 450); g.lineTo(x + 7, 464); g.fill(); } g.fillRect(q[0] - 4, 474, 148, 5); g.fillRect(q[0] - 4, 556, 148, 5); });
        [-36, 597].forEach(function (x) { g.fillStyle = '#3B4048'; g.fillRect(x - 30, 520, 60, 62); g.fillStyle = '#6A4A3A'; g.fillRect(x - 4, 420, 8, 104); for (var k = 0; k < 420; k++) { var a = 6.283 * luck(), d = 54 * Math.sqrt(luck()); g.fillStyle = ['#2F5E3A', '#3F7A48', '#5B9A58', '#77B069'][Math.floor(luck() * 4)]; g.beginPath(); g.arc(x + d * Math.cos(a), 388 + d * Math.sin(a), 5, 0, 7); g.fill(); } });
      };
      ROW = picture(W, H + 290, function (g) { g.translate(-X0, -Y0); street(g); }); // on past the foot: we rise to the door
      NEAR = picture(1550, 1600, function (g) { g.scale(2.5, 2.5); g.translate(30, 10); street(g); }); // round the door, for when we're close
      HALL = picture(300, 596, function (g) {
        g.fillStyle = shade(g, 0, 0, 0, 596, ['#FFE9B8', '#FFD796', '#E9B26A']); g.fillRect(0, 0, 300, 596);
        g.fillStyle = '#F3C67E'; g.beginPath(); g.moveTo(0, 0); g.lineTo(84, 96); g.lineTo(84, 440); g.lineTo(0, 596); g.fill(); g.beginPath(); g.moveTo(300, 0); g.lineTo(216, 96); g.lineTo(216, 440); g.lineTo(300, 596); g.fill();
        g.fillStyle = '#9C6238'; g.beginPath(); g.moveTo(0, 596); g.lineTo(84, 440); g.lineTo(216, 440); g.lineTo(300, 596); g.fill(); g.fillStyle = '#B5433C'; g.beginPath(); g.moveTo(74, 596); g.lineTo(122, 440); g.lineTo(178, 440); g.lineTo(226, 596); g.fill();
        g.fillStyle = '#FFF3D2'; g.fillRect(84, 428, 132, 12); g.fillStyle = '#8C5A3A'; g.fillRect(118, 190, 64, 238); g.fillStyle = '#FFF0C0'; g.fillRect(126, 200, 48, 84);
        g.fillStyle = '#5A7F8E'; g.beginPath(); g.moveTo(22, 170); g.lineTo(62, 196); g.lineTo(62, 290); g.lineTo(22, 288); g.fill(); g.beginPath(); g.moveTo(278, 170); g.lineTo(238, 196); g.lineTo(238, 290); g.lineTo(278, 288); g.fill();
        var f = g.createRadialGradient(150, 92, 4, 150, 92, 150); f.addColorStop(0, 'rgba(255,255,240,0.95)'); f.addColorStop(1, 'rgba(255,240,190,0)'); g.fillStyle = f; g.fillRect(0, 0, 300, 300); g.fillStyle = '#7B5A1E'; g.fillRect(148, 0, 4, 66); g.fillStyle = '#FFFBE6'; g.beginPath(); g.arc(150, 84, 20, 0, 7); g.fill();
      });
      LEAF = picture(450, 894, function (g) {
        g.scale(3, 3);
        g.fillStyle = shade(g, 0, 0, 150, 298, ['#2F78C4', '#1F5FA8', '#174A86']); g.fillRect(0, 0, 150, 298);
        [[16, 20, 52, 110], [82, 20, 52, 110], [16, 172, 52, 104], [82, 172, 52, 104]].forEach(function (p) {
          g.fillStyle = '#123E72'; g.fillRect(p[0], p[1], p[2], p[3]); g.fillStyle = '#4C93DA'; g.fillRect(p[0] + 2, p[1] + 3, p[2], p[3]); g.fillStyle = shade(g, 0, p[1], 0, p[1] + p[3], ['#1D5A9F', '#2A6FB8']); g.fillRect(p[0] + 3, p[1] + 4, p[2] - 4, p[3] - 5);
        });
        g.fillStyle = '#E3BE62'; g.fillRect(52, 146, 46, 9); g.fillStyle = '#7B5A1E'; g.fillRect(56, 149, 38, 3);
        g.fillStyle = '#E3BE62'; g.beginPath(); g.arc(138, 158, 5.5, 0, 7); g.fill(); g.strokeStyle = '#E3BE62'; g.lineWidth = 3.5; g.beginPath(); g.arc(75, 84, 10, 0, 7); g.stroke(); g.beginPath(); g.arc(75, 74, 4, 0, 7); g.fill();
      });
      var blow = dice(31);
      for (n = 0; n < 18; n++) PETALS.push([blow(), blow(), blow()]);
    }
    function hill() {
      var seen = smooth(ramp(0, 0.4)), go = ramp(0.85, 2.4), zoom = Math.exp(2.85 * Math.pow(go, 1.9)), to = smooth(ramp(0.85, 1.75)), swing = 1.5 * smooth(ramp(1.0, 1.75));
      var mx = GATE[0] + GATE[2] / 2, my = GATE[1] + GATE[3] / 2;
      if (seen < 1) dark();
      warm([NEAR, LEAF, HALL]);
      ctx.save();
      // To the door, which comes to the middle of the screen as it grows.
      ctx.translate(mx + (X0 + W / 2 - mx) * to, my + (Y0 + H / 2 - my) * to); ctx.scale(zoom, zoom); ctx.translate(-mx, -my);
      ctx.globalAlpha = seen;
      if (zoom < 3.3) ctx.drawImage(ROW, X0, Y0);
      if (zoom > 1.25) { ctx.globalAlpha = Math.min(1, (zoom - 1.25) * 5); ctx.drawImage(NEAR, -30, -10, 620, 640); }
      ctx.globalAlpha = 1;
      if (zoom < 4) LETTERS.forEach(function (l, i) { letter(i); });
      if (swing > 0) { ctx.globalCompositeOperation = 'destination-out'; ctx.fillStyle = '#000'; ctx.fillRect(GATE[0], GATE[1], GATE[2], GATE[3]); ctx.globalCompositeOperation = 'source-over';
        // A hall with the light on first, and out over the step; Home comes up in it.
        var glow = 1 - smooth(ramp(1.38, 1.72));
        if (glow > 0) { ctx.globalAlpha = glow; ctx.drawImage(HALL, GATE[0], GATE[1], GATE[2], GATE[3]); ctx.fillStyle = '#FFD796'; ctx.globalAlpha = glow * 0.45 * Math.min(1, swing); ctx.beginPath(); ctx.moveTo(GATE[0], 560); ctx.lineTo(GATE[0] + GATE[2], 560); ctx.lineTo(GATE[0] + GATE[2] + 70, 628); ctx.lineTo(GATE[0] + 30, 628); ctx.fill(); } }
      ctx.globalAlpha = seen; var free = hinged(LEAF, 0, 450, GATE[0], GATE[1], GATE[2], GATE[3], 1, swing, -1, 90); ctx.globalAlpha = 1;
      if (swing > 0) { ctx.fillStyle = '#123E72'; ctx.fillRect(free[0], my - GATE[3] * free[1] / 2, 4 * Math.sin(swing), GATE[3] * free[1]); } // its edge
      ctx.restore();
      // Blossom on the wind.
      PETALS.forEach(function (p, i) {
        var t = (p[1] + s * (0.16 + 0.12 * p[2])) % 1, x = X0 - 60 + (W + 260) * ((p[0] + s * 0.13) % 1), y = Y0 - 30 + (H + 60) * t;
        ctx.globalAlpha = 0.9 * ramp(0.5, 0.8) * (1 - ramp(2, 2.3)); if (ctx.globalAlpha <= 0) return;
        ctx.fillStyle = i % 3 ? '#F9C6D6' : '#FFE6EE'; ctx.beginPath(); ctx.ellipse(x + 30 * Math.sin(s * 2 + i), y, 9 + 5 * p[2], 5 + 3 * p[2], s * 2.4 + i, 0, 7); ctx.fill();
      });
      ctx.globalAlpha = 1;
    }

    // VELOX on the balcony of a doll's house; they wake, and its front swings open,
    // in a cloud of glitter, on Home.
    var FRONT, FULL, SPARK, ROSE, GLITTER = [];
    function toy(i) { // a letter with a white edge, like a sticker
      ctx.lineJoin = 'round'; ctx.beginPath(); trace(LETTERS[i]); ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 17; ctx.stroke();
      ctx.fillStyle = i ? '#C90F72' : ORANGE; ctx.beginPath(); trace(LETTERS[i]); if (i === 3) trace(HOLE); ctx.fill('evenodd');
    }
    if (style === 'doll') {
      var star = function (colour) { return picture(96, 96, function (g) {
        var f = g.createRadialGradient(48, 48, 0, 48, 48, 40); f.addColorStop(0, 'rgba(' + colour + ',0.75)'); f.addColorStop(1, 'rgba(' + colour + ',0)'); g.fillStyle = f; g.fillRect(0, 0, 96, 96);
        g.fillStyle = 'rgb(' + colour + ')'; g.beginPath(); for (var k = 0; k < 8; k++) { var r = k % 2 ? 7 : 46; g.lineTo(48 + r * Math.cos(k * Math.PI / 4), 48 + r * Math.sin(k * Math.PI / 4)); } g.closePath(); g.fill();
      }); };
      SPARK = star('255,255,255'); ROSE = star('255,170,214');
      FRONT = picture(W, H, function (g) {
        var M = 280.5, k, luck = dice(3);
        g.translate(-X0, -Y0);
        var arch = function (l, t, w, h, r) { g.beginPath(); g.moveTo(l, t + h); g.lineTo(l, t + r); g.ellipse(l + w / 2, t + r, w / 2, r, 0, Math.PI, 0); g.lineTo(l + w, t + h); g.closePath(); };
        var rect = function (l, t, w, h, c) { g.fillStyle = c; g.fillRect(l, t, w, h); };
        var disc = function (x, y, r, c) { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
        var heart = function (x, y, r, c) { g.fillStyle = c; g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 1.7, y - r * 0.1, x - r * 0.9, y - r * 1.2, x, y - r * 0.4); g.bezierCurveTo(x + r * 0.9, y - r * 1.2, x + r * 1.7, y - r * 0.1, x, y + r); g.fill(); };
        rect(-690, -420, 1940, 200, '#8EDBE6');
        // The front, its boards, and the light from the upper left.
        g.beginPath(); g.moveTo(-690, -300); g.lineTo(M, -376); g.lineTo(1250, -300); g.lineTo(1250, 680); g.lineTo(-690, 680); g.closePath();
        g.save(); g.fillStyle = shade(g, 0, -380, 0, 670, ['#FF9FD0', '#FF86C2', '#F76BB0']); g.fill(); g.clip();
        for (k = -380; k < 680; k += 27) { rect(-690, k, 1940, 2, 'rgba(190,20,110,0.16)'); rect(-690, k + 2, 1940, 2, 'rgba(255,255,255,0.18)'); }
        g.restore();
        // The roof: its edge, and white lace under it.
        [[-1, -690], [1, 1250]].forEach(function (q) {
          for (var t = 0; t < 1; t += 0.034) { var x = M + (q[1] - M) * t, y = -364 + 76 * t; disc(x, y + 24, 17, 'rgba(150,10,85,0.2)'); disc(x, y + 17, 17, '#FFFFFF'); disc(x, y + 20, 5, '#FF86C2'); }
          g.lineCap = 'butt'; g.lineJoin = 'miter';
          g.strokeStyle = '#FFFFFF'; g.lineWidth = 26; g.beginPath(); g.moveTo(M - q[0] * 4, -368); g.lineTo(q[1], -292); g.stroke();
          g.strokeStyle = '#E3238A'; g.lineWidth = 22; g.beginPath(); g.moveTo(M - q[0] * 4, -390); g.lineTo(q[1], -314); g.stroke();
          g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4; g.beginPath(); g.moveTo(M, -398); g.lineTo(q[1], -322); g.stroke();
        });
        disc(M, -232, 62, 'rgba(150,10,85,0.2)'); disc(M, -238, 62, '#FFFFFF'); disc(M, -238, 50, '#62C9DB'); heart(M, -240, 34, '#FFFFFF'); heart(M, -240, 27, '#E3238A');
        // Round windows under the roof.
        [-370, 931].forEach(function (x) { disc(x, -196, 46, 'rgba(150,10,85,0.2)'); disc(x, -201, 46, '#FFFFFF'); disc(x, -201, 36, '#FFD65C'); rect(x - 3, -237, 6, 72, '#FFFFFF'); rect(x - 36, -204, 72, 6, '#FFFFFF'); });
        // A floor's band across.
        rect(-690, 205, 1940, 30, '#FFFFFF'); rect(-690, 235, 1940, 8, 'rgba(150,10,85,0.2)');
        // Rooms behind arched windows: what's on the wall, and what stands there.
        var room = function (l, t, h, wall, floor, inside) {
          var w = 196;
          arch(l - 14, t - 8, w + 28, h + 22, 88); g.fillStyle = 'rgba(150,10,85,0.2)'; g.fill();
          arch(l - 14, t - 14, w + 28, h + 22, 88); g.fillStyle = '#FFFFFF'; g.fill();
          g.save(); arch(l, t, w, h, 76); g.clip();
          rect(l, t, w, h, wall); for (var x = l + 8; x < l + w; x += 24) rect(x, t, 10, h, 'rgba(255,255,255,0.28)');
          rect(l, t + h - 42, w, 42, floor); rect(l, t + h - 46, w, 5, '#FFFFFF');
          inside(l, t + h - 42, w);
          g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.moveTo(l + 20, t); g.lineTo(l + 74, t); g.lineTo(l + 10, t + h); g.lineTo(l - 44, t + h); g.fill();
          g.restore();
          rect(l + w / 2 - 4, t, 8, h, '#FFFFFF'); rect(l, t + h * 0.42, w, 8, '#FFFFFF');
          // Its box of flowers.
          rect(l - 18, t + h + 6, w + 36, 26, '#FFFFFF'); rect(l - 18, t + h + 32, w + 36, 6, 'rgba(150,10,85,0.2)');
          for (var f = 0; f < 34; f++) { var fx = l - 8 + (w + 16) * luck(), fy = t + h + 4 - 16 * luck(); disc(fx, fy, 7, ['#3FB59B', '#FFE14D', '#FFFFFF', '#E3238A', '#3FB59B'][f % 5]); }
        };
        var bed = function (l, y, w) { box(g, l + 26, y - 78, 24, 96, 10, '#FFFFFF'); box(g, l + 40, y - 34, w - 60, 44, 12, '#E3238A'); box(g, l + 46, y - 48, 50, 24, 12, '#FFFFFF'); rect(l + 40, y - 8, w - 60, 6, '#FF9FD0'); };
        var lamp = function (l, y, w) { rect(l + w / 2 - 44, y - 110, 5, 112, '#FFFFFF'); g.fillStyle = '#FFE14D'; g.beginPath(); g.moveTo(l + w / 2 - 62, y - 104); g.lineTo(l + w / 2 - 52, y - 142); g.lineTo(l + w / 2 - 32, y - 142); g.lineTo(l + w / 2 - 22, y - 104); g.fill(); box(g, l + w / 2 - 6, y - 76, 84, 50, 20, '#E3238A'); box(g, l + w / 2 - 12, y - 36, 98, 34, 12, '#FF5FAE'); };
        var clothes = function (l, y, w) { rect(l + 20, y - 128, w - 40, 5, '#C98B2B'); ['#E3238A', '#FFE14D', '#62C9DB', '#FFFFFF', '#FF86C2'].forEach(function (c, n) { var x = l + 40 + n * 29; g.fillStyle = c; g.beginPath(); g.moveTo(x - 6, y - 122); g.lineTo(x + 6, y - 122); g.lineTo(x + 9, y - 84); g.lineTo(x + 18, y - 34 - 8 * (n % 2)); g.lineTo(x - 18, y - 34 - 8 * (n % 2)); g.lineTo(x - 9, y - 84); g.fill(); }); };
        var table = function (l, y, w) { disc(l + w / 2, y - 64, 42, '#FFFFFF'); disc(l + w / 2, y - 64, 34, '#BDEFF2'); rect(l + 30, y - 22, w - 60, 8, '#FFFFFF'); rect(l + 42, y - 14, 7, 34, '#FFFFFF'); rect(l + w - 50, y - 14, 7, 34, '#FFFFFF'); disc(l + w / 2, y + 4, 18, '#E3238A'); };
        room(-618, -96, 236, '#9DE3E6', '#F7C86A', bed); room(-318, -96, 236, '#FFD65C', '#FF86C2', clothes); room(683, -96, 236, '#FFD65C', '#FF86C2', table); room(983, -96, 236, '#9DE3E6', '#F7C86A', lamp);
        room(-618, 318, 226, '#FFD3E7', '#62C9DB', lamp); room(-318, 318, 226, '#9DE3E6', '#F7C86A', table); room(683, 318, 226, '#9DE3E6', '#F7C86A', bed); room(983, 318, 226, '#FFD3E7', '#62C9DB', clothes);
        // The balcony they stand on, and the bay behind it.
        arch(-44, -126, 649, 340, 112); g.fillStyle = 'rgba(150,10,85,0.2)'; g.fill(); arch(-44, -134, 649, 340, 112); g.fillStyle = '#FFFFFF'; g.fill();
        g.save(); arch(-24, -114, 609, 330, 98); g.clip(); rect(-24, -114, 609, 330, shade(g, 0, -114, 0, 213, ['#FFC4E0', '#FFE6F2', '#FFF6FA'])); [-24, 485].forEach(function (x) { g.fillStyle = '#FF9FD0'; g.beginPath(); g.moveTo(x, -130); g.lineTo(x + 100, -130); if (x < 0) { g.quadraticCurveTo(x + 70, 40, x + 18, 110); g.lineTo(x + 30, 220); g.lineTo(x, 220); } else { g.lineTo(x + 100, 220); g.lineTo(x + 70, 220); g.lineTo(x + 82, 110); g.quadraticCurveTo(x + 30, 40, x, -130); } g.fill(); }); g.restore();
        for (k = 0; k < 24; k++) { box(g, -14 + k * 25.4, 128, 7, 88, 3, '#FFB0D5'); disc(-10.5 + k * 25.4, 168, 6.5, '#FFB0D5'); } box(g, -24, 118, 609, 13, 6, '#FF9FD0'); // its railing, behind them
        box(g, -74, 213, 709, 34, 10, '#FFFFFF'); rect(-64, 247, 689, 12, 'rgba(150,10,85,0.24)'); rect(-66, 236, 693, 4, '#FF9FD0');
        [-50, 585].forEach(function (x) { g.fillStyle = '#FFFFFF'; g.beginPath(); g.moveTo(x, 247); g.lineTo(x + 26, 247); g.lineTo(x + 26, 300); g.quadraticCurveTo(x + 24, 268, x, 262); g.fill(); });
        // The doors, which part in the middle, two lamps, and the steps.
        arch(142, 274, 277, 366, 92); g.fillStyle = '#FFFFFF'; g.fill(); g.save(); arch(160, 292, 241, 348, 80); g.clip(); rect(160, 292, 241, 348, '#E3238A');
        [170, 290].forEach(function (x) { box(g, x, 470, 101, 130, 12, '#FF5FAE'); box(g, x + 6, 476, 89, 118, 9, '#EE3A98'); }); arch(172, 306, 97, 146, 60); g.fillStyle = '#BDEFF2'; g.fill(); arch(292, 306, 97, 146, 60); g.fill();
        rect(M - 2, 292, 4, 348, '#A90B5E'); disc(M - 16, 462, 7, '#FFE14D'); disc(M + 16, 462, 7, '#FFE14D'); g.restore();
        [88, 473].forEach(function (x) { disc(x, 404, 34, 'rgba(255,240,150,0.4)'); disc(x, 404, 18, '#FFF3A8'); rect(x - 3, 422, 6, 26, '#FFFFFF'); });
        rect(-690, 626, 1940, 60, '#3FB59B'); rect(-690, 626, 1940, 8, '#7FDCC4');
        rect(112, 618, 337, 22, '#FFFFFF'); rect(86, 640, 389, 40, '#FFD3E7'); rect(86, 640, 389, 5, 'rgba(150,10,85,0.2)');
        [[-60, 62], [20, 44], [560, 62], [500, 42]].forEach(function (b) { disc(b[0], 622, b[1], '#2E9E86'); disc(b[0] - 8, 612, b[1] * 0.78, '#3FB59B'); for (var n = 0; n < 9; n++) { var a = 6.283 * luck(), d = b[1] * 0.75 * Math.sqrt(luck()); disc(b[0] + d * Math.cos(a), 614 + d * Math.sin(a), 6, '#FF9FD0'); } });
      });
      // The front with them on it, for when it opens.
      FULL = picture(W, H, function (g) { g.drawImage(FRONT, 0, 0); g.translate(-X0, -Y0); var was = ctx; ctx = g; for (var i = 0; i < 5; i++) toy(i); ctx = was; });
      var toss = dice(41);
      for (n = 0; n < 70; n++) GLITTER.push([toss(), toss(), toss()]);
    }
    function doll() {
      var seen = smooth(ramp(0, 0.4)), open = ramp(1.36, 2.34), a = Math.PI / 2 * Math.pow(open, 1.7), mid = X0 + W / 2;
      if (open <= 0) {
        if (seen < 1) dark();
        ctx.globalAlpha = seen; ctx.drawImage(FRONT, X0, Y0);
        LETTERS.forEach(function (l, i) {
          // Each gives a hop, and lands a little squashed.
          var p = ramp(0.56 + 0.09 * i, 0.86 + 0.09 * i), hop = 62 * 4 * p * (1 - p), flat = 0.1 * Math.sin(Math.PI * ramp(0.84 + 0.09 * i, 0.98 + 0.09 * i)), mx = (l[0][0] + l[Math.floor(l.length / 2)][0]) / 2;
          ctx.globalAlpha = come(i); ctx.save(); ctx.translate(mx, 213 - hop); ctx.rotate(0.16 * Math.sin(Math.PI * 2 * p) * (i % 2 ? 1 : -1)); ctx.scale(1 + flat, 1 - flat); ctx.translate(-mx, -213); toy(i); ctx.restore();
        });
        ctx.globalAlpha = 1; warm([FULL, SPARK, ROSE]);
      } else {
        hinged(FULL, 0, W / 2, X0, Y0, W / 2, H, 1, a, 1, 96, '#FFD3E7'); hinged(FULL, W / 2, W / 2, X0 + W, Y0, W / 2, H, -1, a, 1, 96, '#FFD3E7');
      }
      // Light in the crack, going as it widens.
      var crack = ramp(1.2, 1.36) * (1 - ramp(1.36, 1.72)); if (crack > 0) put(SPARK, mid, 130, 90 + 900 * open, 2200, crack * (0.5 + 0.5 * ramp(1.36, 1.44)));
      var t = ramp(1.3, 2.42);
      if (t > 0 && t < 1) GLITTER.forEach(function (p, i) {
        var way = 6.283 * p[0], far = (200 + 1050 * p[1]) * (1 - Math.pow(1 - t, 2.4)), big = (26 + 74 * p[2]) * (0.55 + 0.45 * Math.sin(s * 16 + i * 2)) * Math.min(1, t * 8);
        put(i % 3 ? SPARK : ROSE, mid + far * Math.cos(way), 130 + 0.72 * far * Math.sin(way) + 260 * t * t, big, big, Math.pow(1 - t, 0.7));
      });
    }

    // The green code of the film, as in the screensaver (ui/matrix.js): the
    // signs stand still and light falls over them. VELOX turns into it, and
    // where the light has been, Home shows.
    // The signs are the film's: fonts/matrix-code.ttf (from Rezmason/matrix,
    // MIT), as outlines, each point two of these characters (0 to 61).
    var SIGNS = 'J0f0s6wGwissfyJy6s2i2G66J0 TrUsbpdidMNoOpPqQrRrTr U7T7NALHLca9Z9Y8W8V7U7|PyPDHDH6Y0h0hy|d7U7S7Q7P8N9M9MBLCLDLHPPdZeZhcleohqjtmuovqwrwy2y2rdrZjLZKZGWCT9R7P5M4K3I3H3F3C496785B3E1H0K0L0d0q3wDmDk8d7|2rdrBeBXUXVXWXYWZVaUbUbTcScRcDcCcBbAa9Z8Y8W8V7U7M7H8FADCBD2D83L0d0e0h0k1o2q4s6u8vAwDwRvTuWtYraobldheeedeUewrwy2y|5b5Uc0u0uy4y4scscb5b DUcUc8|wRURSRQRPSNTMUMVLWLXLlLmMnMpNpPqQrSrUrdrkqmlwlqvdyLyKyHyExBw8u6s4q3o2l2X3U4S6Q8OBMELHKKKLKdKd72720w0|iZgeejeyKyKiPYdEd72720w0wEsJpOmTjY|J0f0s6wGvKuNrQoSmTkTiUfUjVoWrYubvewissfyJy6s2i3e4b7YAWCVEVHUJUHUETCTAS7Q4N3K2G66J0 UYTYNaLhNoUrbodhbaUY U7T7NALHNOURbOdHbAU7|J0f0s6wGwPwQwUuXraocmckdhefeReOdLaLbLcMgNjQmTpWqZrdrgshsishskrnrnyVyHv7n5l4i3f2d2c2G66J0 U7T7NALHLNLOLRMTNVPWQXRXSYUYbVdNdHdGdDcBaAZ8|20s0sELnLrwrwy2y2lZBZ727|KhFgAe7b4Y2U1Q0N0L00y0yBGBGHGMHQITJWLYNZQaQKiKiammysyyxywysynxjvetbrXoUlRh|s0s6a6aFtFtbgbgOJOJaMlXrasdshtktltlyPvAm8j7g6d5Z5FOFO65650|cDckykyv0v0kMkMD3D33v3vD|t0t6R6RFrFrOXOXSYWZaaeadbgdjflhnjpmqpsstsyrypxmxkxiwfvctasYqVoUmSjQhQgPyCyCiDbEO5O5FEFE65650|kJkQkXldmiomqptswswysypxlvgsdoZiWcUTUJJJIJHKGLGMGNGlGnHnIoJoRoRyDy9x5v3s2n29U9U0k0k9t9tJ|Q0f0e9w9wJdJbZwZwiaiYyIyKi2i2ZLZNJ2J29P9|t5t06065V5VF5F5OFOFbIlNrTvaxgylyoxoshtcrYoVkUfTZSTSOZObRdUgWiYlZnaqatatVrUpTnRmPkNjKiIiFi5|qCBCBmymyy0y00q0|lslykyiygybyWxSwPvLtIrGpEmBiAe9Z8U8T8S8R8P9O9P2P2E9E90N0NEZEZ0o0oEwEwPnPnbYbYPNPMRMSMTMUMTNaOgRkUoXqareshsisjsksls|T0T8v8v0 TKTSvSvK 3G3D9DANDUIaOeVheinjvjvxixXvOrGmAg6Y3Q3G|SCXZjnmpqqurysyyduOkFy0y0vEWDUCRBNAI9D988480y0yC|t0t5n5nEtEtOnOnmmrkvixdy5y5oUoZmbfbOJOJPJQJRKWLaOcReRiMiIhEfBd8a7W6S6O6EbEb56560|20H0H5IDJMMVQdWlfpqrqyixZwQtIoCi6Z3O1920 ZUg0x0pU|n0101G2S6cBkIqQuZwjxtxtrnriqepaoXmUlSjRhQgQeQdRcgXgONTKTJRJMIBbBdFfIiMlPoRrTuUxUxNvMtKsIqFpCo8n4|10G0GKLdapeqirmsrssststyQt8g5c3X2T1O Q0e0aTMTQ0 tTgTk0x0|DT1T1IxIxTYTYZZebidmgokqprtrtxkxdwXtSqOnLjJgIdHXGUET w0wA1A10|F0V0VEwEwPVPVRWWXaYfbkfolqsssxlxewXuSqNlJfGXFP2P2EFE|yx0x0kyk 3D31w1wD|iKiXUdXgajelhnlppqtrxrxyauHj1q1d9Z8V6S5O3K2G2C1713121110v0vBJBKGLLMPOT|b5b6b7c8t8tINIOLPNRQTSdZtdtjojjifhagbgbtttty5y5tOtOd6l6bHVESBO8K7G6E6C5A58M8N7N6O5O0b0|0yD0S0Fy Y0ZCaNdWgekloqsuwwymwkvitfsbrWpOpEo0|2ybyfyjxnvqtsqumwhwbw0f0fD2D2PePebefbjXmTn2n|P0c0c8v8vHcHcsvsvy3y3sANLNLRFsPsPH7H78P8 vqqqiegNqNrdvk|004RFiIkLmPnTnOyhyvRdRWfLXHHIFIEICIByBy0|xt1y1mxg xD1I16x0 sX6c6RsL|R4g4yucuFqEu0u0qCMRMJgfk|VTqKq8SIRERAQ5Q181828384899EAKBPBO0S0gGZKfOjTnYretlvrxyxyqtqopkngkdhadXYVT|U8V9VAWAWHVIVJUJ1J1UUUVUVVWWWhVjUlSmQn1n1yayfxitknlilUxUxKlKl8w8w01018|05a5b0q0p5y5yFoFjsysyy6y6sVsZFHFHGHKINJQKTMVNXQaSbSgMgGeBb7W4R2K1D05|w0wy2y20 C9CRmRm9 mpmXCXCp|gyMv7l5i3f1c0Y0IyIyTHTHWIaKdLgNiQkSmVoWoYpbqeqirlrprssusuy v0vA3A30|vXfXf0v0 JPKXLcNhQlUnapgqpqqwdxTwKuEq9k5e4X3P30J0|HCHOIXKeOiTlZngoopovavPsGoAk5e2Y1T0O02y2ySjSjC'.split('|');
    var DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    // Each depth: a column's width, a row's height, rows a second, how bright,
    // from when to when the streams set out, the signs standing, and the light.
    var DEEP = [{ w: 20, h: 27, speed: 42, light: 0.5, from: 0.5, over: 0.95 }, { w: 30, h: 40, speed: 25, light: 1, from: 0.72, over: 0.62 }], WORD, LOGO;
    if (style === 'code') {
      var luck = 23, chance = function () { luck = (luck * 16807) % 2147483647; return luck / 2147483647; };
      var sign = function (g, k, x, y, w, h) { // in the middle of its cell, slimmer, as on the film's screens
        g.beginPath();
        SIGNS[k].split(' ').forEach(function (l) {
          for (var i = 0; i < l.length; i += 2) { var px = x + w / 2 + (DIGITS.indexOf(l[i]) - 30) / 60 * h * 0.66, py = y + h / 2 + (DIGITS.indexOf(l[i + 1]) - 30) / 60 * h * 0.8; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
          g.closePath();
        });
        g.fill();
      };
      DEEP.forEach(function (D) {
        D.cols = Math.ceil(W / D.w); D.rows = Math.ceil(H / D.h);
        D.signs = picture(W, H, function (g) { g.fillStyle = '#FFF'; }, true);
        D.streams = [];
        for (var c = 0; c < D.cols; c++) D.streams.push([D.from + D.over * chance(), D.speed * (0.8 + 0.45 * chance())]);
        for (var r = 0; r < D.rows; r++) JOBS.push((function (r) {
          return function () {
            var g = D.signs.getContext('2d');
            for (var c = 0; c < D.cols; c++) sign(g, Math.floor(chance() * SIGNS.length), c * D.w, r * D.h, D.w, D.h);
          };
        })(r));
      });
      LOGO = picture(1122, 520, function (g) {
        g.scale(2, 2);
        LETTERS.forEach(function (l, i) { g.fillStyle = i ? CREAM : ORANGE; g.beginPath(); l.concat([null], i === 3 ? HOLE : []).forEach(function (p, k, all) { if (!p) g.closePath(); else if (!k || !all[k - 1]) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]); }); g.closePath(); g.fill('evenodd'); });
      });
      WORD = picture(1122, 520, function () {});
      JOBS.push(function () {
        var g = WORD.getContext('2d'), whole = ctx;
        ctx = g; g.scale(2, 2); LETTERS.forEach(function (l, i) { ctx.fillStyle = '#07351A'; ctx.beginPath(); trace(l); if (i === 3) trace(HOLE); ctx.fill('evenodd'); }); ctx = whole;
        g.globalCompositeOperation = 'source-atop';
        for (var y = 0; y < 13; y++) for (var x = 0; x < 45; x++) { g.fillStyle = chance() < 0.12 ? '#DCFFE8' : chance() < 0.4 ? '#37F57C' : '#1FC75A'; sign(g, Math.floor(chance() * SIGNS.length), 40 + x * 10.8, 44 + y * 13.2, 10.8, 13.2); }
      });
    }
    // The graphics chip draws it, from lists of four-sided pieces of pictures: as
    // a canvas's own pieces, over a thousand a frame, a TV kept losing frames.
    function rain() {
      var prog = gl.createProgram(), list = new Float32Array(6 * 8 * 3000), n = 0, done = 0, layers = [], ground = [0, 0, 0], shown = 0;
      [[gl.VERTEX_SHADER, 'attribute vec4 a; attribute vec4 b; varying vec2 uv; varying vec4 c; void main() { uv = a.zw; c = b; gl_Position = vec4(a.x / 960.0 - 1.0, 1.0 - a.y / 540.0, 0.0, 1.0); }'],
        [gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D t; varying highp vec2 uv; varying vec4 c; void main() { gl_FragColor = texture2D(t, uv) * c; }']].forEach(function (k) {
        var sh = gl.createShader(k[0]); gl.shaderSource(sh, k[1]); gl.compileShader(sh); gl.attachShader(prog, sh);
      });
      gl.bindAttribLocation(prog, 0, 'a'); gl.bindAttribLocation(prog, 1, 'b');
      gl.linkProgram(prog); gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, list.byteLength, gl.STREAM_DRAW);
      [0, 1].forEach(function (i) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      function texture(pic) {
        var t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(function (k) { gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); });
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
        return t;
      }
      var plain = texture(picture(1, 1, function (g) { g.fillStyle = '#FFF'; g.fillRect(0, 0, 1, 1); })), glow = texture(spot('255,255,255', 0)), logo = texture(LOGO), word = null;
      JOBS.push(function () { DEEP.forEach(function (D) { D.lit = texture(D.signs); }); }, function () { word = texture(WORD); });

      // A piece from (x, y) to (X, Y), its part of the picture, and how strong it is at the top and at the bottom.
      function piece(x, y, X, Y, u, v, U, V, c, top, low) {
        for (var k = 0; k < 6; k++) {
          var right = k === 1 || k === 2 || k === 4, down = k === 2 || k === 4 || k === 5, a = down ? low : top;
          list[n++] = right ? X : x; list[n++] = down ? Y : y; list[n++] = right ? U : u; list[n++] = down ? V : v;
          list[n++] = c[0] * a; list[n++] = c[1] * a; list[n++] = c[2] * a; list[n++] = a;
        }
      }
      // The pieces since the last one are of this picture. All of a frame's go to the chip at once.
      function paint(t) { if (n > done) layers.push([t, done / 8, (n - done) / 8]); done = n; }
      function send() {
        gl.bufferData(gl.ARRAY_BUFFER, list.byteLength, gl.STREAM_DRAW); // a fresh one: the last may still be in use
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, list.subarray(0, n));
        layers.forEach(function (l) { gl.bindTexture(gl.TEXTURE_2D, l[0]); gl.drawArrays(gl.TRIANGLES, l[1], l[2]); });
        n = done = 0; layers = [];
      }
      // Where a stream is: its head's row.
      function head(D, c) { var t = s - D.streams[c][0]; return t <= 0 ? -1 : Math.floor(t * D.streams[c][1] * (1 + 0.45 * t)); }
      var near = DEEP[1];
      // A picture, gone column by column where the near streams have been: Home comes up
      // behind each of them, more the longer since it passed.
      var THERE = [[-15, 0.075], [-8, 0.565], [-1, 0.964]];
      function veiled(x, y, w, h, c, alpha) {
        for (var k = Math.max(0, Math.floor(x / near.w)); k < near.cols && k * near.w < x + w; k++) {
          var l = Math.max(x, k * near.w), e = Math.min(x + w, (k + 1) * near.w), r = head(near, k), u = (l - x) / w, U = (e - x) / w;
          if (r < 2) { piece(l, y, e, y + h, u, 0, U, 1, c, alpha, alpha); continue; }
          for (var i = 0; i < 3; i++) {
            var from = (r + THERE[i][0]) * near.h, to = i < 2 ? (r + THERE[i + 1][0]) * near.h : Math.max(from, y + h), a = i < 2 ? THERE[i][1] : 1, b = i < 2 ? THERE[i + 1][1] : 1;
            var f = Math.max(from, y), g = Math.min(to, y + h);
            if (g > f) piece(l, f, e, g, u, (f - y) / h, U, (g - y) / h, c, alpha * (a + (b - a) * (f - from) / (to - from)), alpha * (a + (b - a) * (g - from) / (to - from)));
          }
        }
      }
      var WHITE = [1, 1, 1], GREEN = [0.133, 0.961, 0.424], PALE = [0.894, 1, 0.925], GLOW = [0.157, 1, 0.431], PARTS = [0, 137, 230, 320, 418, 561];
      var TRAIL = [[16, 0], [11, 0.22], [5, 0.614], [0, 1]]; // how the light dies away, rows behind the head
      function ink(c) { ground = [].slice.call(picture(1, 1, function (g) { g.fillStyle = c; g.fillRect(0, 0, 1, 1); }).getContext('2d').getImageData(0, 0, 1, 1).data, 0, 3).map(function (v) { return v / 255; }); }
      ink(bg);
      return {
        bg: ink,
        hold: 0.5,
        end: 2.6,
        ready: function (ms) {
          if (JOBS.length) { work(ms); return false; }
          if (shown > 7) return true;
          // Each picture's first time holds a TV up: a few moments of it out of sight
          // (what's drawn next covers them), and the chip is waited for each time.
          if (shown < 5) { this.frame(0.9 + 0.3 * shown); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); }
          shown++;
          return false;
        },
        frame: function (now) {
          s = now;
          if (s > this.hold) work(Infinity);
          var turn = smooth(ramp(0.52, 0.85)), end = 1 - ramp(2.35, 2.6);
          gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
          veiled(0, 0, W, H, ground, 1); paint(plain);
          if (turn < 1) {
            for (var i = 0; i < 5; i++) piece(PARTS[i] - X0, -Y0, PARTS[i + 1] - X0, LH - Y0, PARTS[i] / LW, 0, PARTS[i + 1] / LW, 1, WHITE, come(i) * (1 - turn), come(i) * (1 - turn));
            paint(logo);
          }
          if (s <= 0.5) { send(); return; }
          veiled(280 - 450 - X0, 130 - 210 - Y0, 900, 420, GLOW, 0.16 * turn); paint(glow);
          veiled(-X0, -Y0, LW, LH, WHITE, turn); paint(word);
          DEEP.forEach(function (D, deep) { // the light falls over signs that stand still
            var light = D.light * (deep ? 1 : 1 - ramp(1.3, 1.9)) * end;
            if (light <= 0) return;
            D.streams.forEach(function (w, c) {
              var r = head(D, c), x = c * D.w, X = x + D.w;
              if (r < 0 || r >= D.rows + 16) return;
              for (var k = 0; k < 3; k++) {
                var y = (r - TRAIL[k][0]) * D.h, Y = (r - TRAIL[k + 1][0]) * D.h;
                if (Y > 0 && y < H) piece(x, y, X, Y, x / W, y / H, X / W, Y / H, GREEN, light * TRAIL[k][1], light * TRAIL[k + 1][1]);
              }
              if (r < D.rows) piece(x, r * D.h, X, (r + 1) * D.h, x / W, r * D.h / H, X / W, (r + 1) * D.h / H, PALE, light, light);
            });
            paint(D.lit);
          });
          near.streams.forEach(function (w, c) {
            var r = head(near, c), x = (c + 0.5) * near.w, y = (r + 0.5) * near.h;
            if (r >= 0 && r < near.rows) piece(x - 50, y - 55, x + 50, y + 55, 0, 0, 1, 1, GLOW, 0.4, 0.4);
          });
          paint(glow);
          send();
        },
      };
    }
    if (gl) return rain();

    var draw = { fly: fly, facade: facade, dominoes: dominoes, lever: lever, tumbleweed: tumbleweed, fin: fin, ufo: ufo, boulder: boulder, drift: drift, ring: ring, warp: warp, axe: axe,
      steps: steps, barrel: barrel, moon: moon, bus: bus, hill: hill, doll: doll }[style];
    var hold = { fly: 0.58, facade: 0.46, dominoes: 0.55, lever: 0.6, tumbleweed: 1.2, fin: 1.2, ufo: 0.5, boulder: 0.5, drift: 0.5, ring: 0.5, warp: 0.5, axe: 0.5 }[style] || 0.5;
    var stage = null, next = hold + 0.01;
    return {
      bg: function (c) { bg = c; },
      // VELOX stands (hold) until Home is there; then on to the end.
      hold: hold,
      end: { fly: 2, fin: 2.37, ufo: 2.6, boulder: 2.35, drift: 2.45, ring: 2.4, warp: 2.4, axe: 2.5, steps: 2.5, barrel: 2.85, moon: 2.45, bus: 2.6, hill: 2.42, doll: 2.46 }[style] || 2.2,
      // Whether all it needs is drawn; until then VELOX stands. Standing, it
      // also goes through the rest once out of sight, a moment a frame: a TV
      // stops for a tenth of a second at each sort of shape it hasn't drawn yet.
      ready: function (ms, standing) {
        if (JOBS.length) { work(ms); return false; }
        if (!standing || next > this.end) return next > this.end;
        var shown = ctx, was = s;
        if (!stage) stage = picture(W, H, function () {});
        ctx = stage.getContext('2d');
        this.frame(next);
        ctx = shown; s = was;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 0.004; ctx.drawImage(stage, 0, 0, 8, 8); ctx.globalAlpha = 1; // or it's never really drawn
        next += 0.07;
        if (next > this.end) stage = null;
        return false;
      },
      frame: function (at) {
        s = at;
        if (s > this.hold) work(Infinity);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.translate(-X0, -Y0);
        draw();
      },
    };
  }

  // Runs one: at the end, says how it went: [frames since Home was there, how
  // many of them late, the longest in ms, and when they came].
  // Returns what app.js's word that Home is there calls.
  function run(canvas, style, bg, say, drawer) {
    // The one the graphics chip draws whole; where it can't, another.
    var gl = style === 'code' ? canvas.getContext('webgl', { antialias: false, depth: false }) : null;
    if (style === 'code' && !gl) style = 'moon';
    var d = drawer(gl ? null : canvas.getContext('2d'), style, bg, gl), at = 0, last = 0, shown = -1, going = false, was = true, off = false, went = [0, 0, 0, []];
    var next = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : function (f) { setTimeout(function () { f(performance.now()); }, 16); };
    function tick(now) {
      // A stall holds it up for a moment instead of skipping a piece of it.
      if (last) at += Math.min(0.1, Math.max(0, (now - last) / 1000));
      if (shown > d.hold) { went[0]++; if (now - last > 25) { went[1]++; went[3].push(at.toFixed(2)); } went[2] = Math.max(went[2], Math.round(now - last)); }
      last = now;
      var ready = d.ready(9, at >= d.hold);
      if (!going || !ready) at = Math.min(at, d.hold);
      // (Once more when it's all there, for its pictures to have been shown.)
      if (at !== shown || ready !== was || (gl && !ready)) d.frame(at);
      was = ready;
      shown = at;
      if (!off && at > d.hold) { off = true; say('off'); }
      if (at >= d.end) say(went); else next(tick);
    }
    next(tick);
    return function (colour) { d.bg(colour); shown = -2; going = true; };
  }

  var canvas = document.createElement('canvas');
  canvas.width = 1920; canvas.height = 1080;
  splash.appendChild(canvas);
  splash.className = 'drawn-one';
  var go = null, finish = null, asked = null, done = false, moving = false;
  // 'off': it stands no longer; else how it went, at its end.
  function hear(e) {
    e = e.data || e;
    if (e === 'off') { moving = true; return; }
    done = true; window.veloxOpening.went = e; if (finish) finish();
  }
  try {
    var off = canvas.transferControlToOffscreen();
    var source = '(' + function (run, drawer) {
      var go = null;
      onmessage = function (e) {
        if (e.data.canvas) go = run(e.data.canvas, e.data.style, e.data.bg, postMessage.bind(self), drawer);
        else go(e.data.go);
      };
    } + ')(' + run + ',' + drawer + ')';
    var worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    worker.onmessage = hear;
    // No worker after all: on the page's own thread.
    worker.onerror = function () {
      worker.terminate();
      var again = document.createElement('canvas');
      again.width = 1920; again.height = 1080;
      splash.replaceChild(again, canvas);
      here(again);
    };
    worker.postMessage({ canvas: off, style: style, bg: colour() }, [off]);
    go = function (c) { worker.postMessage({ go: c }); };
  } catch (e) {
    if (off) { splash.className = ''; splash.removeChild(canvas); return; } // Classic instead
    here(canvas);
  }
  function here(c) {
    go = run(c, style, colour(), hear, drawer);
    if (asked) go(asked);
  }
  function colour() { return getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#0B0D12'; }

  window.veloxOpening = {
    // Home is there: open onto it, then call then().
    open: function (then) {
      var once = false;
      finish = function () { if (!once) { once = true; if (worker) worker.terminate(); then(); } };
      if (done) { finish(); return; }
      asked = colour();
      splash.classList.add('opening'); // see-through now; the canvas has the dark
      go(asked);
      // Whatever happens, Home isn't left covered; one that got going late has its end, though.
      var cut = function () { if (!once) window.veloxOpening.cut = style; finish(); };
      setTimeout(function () { if (moving) setTimeout(cut, 2500); else cut(); }, 5000);
    },
  };
})();
