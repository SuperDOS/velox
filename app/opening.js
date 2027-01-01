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
  var STYLES = ['fly', 'facade', 'dominoes', 'lever', 'tumbleweed', 'fin', 'ufo', 'boulder', 'drift', 'ring', 'warp', 'axe'];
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
  function drawer(ctx, style, bg) {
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
    function letter(i, alpha) {
      ctx.globalAlpha = alpha == null ? come(i) : alpha;
      ctx.fillStyle = i ? CREAM : ORANGE;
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
    // One jaw: down (1) or up (-1) to where its gum is; its teeth fit between the other's.
    function jaw(way, gum) {
      var n = 9, w = W / n, far = way > 0 ? Y0 - 400 : Y0 + H + 400, off = way > 0 ? 0 : -w / 2;
      ctx.fillStyle = '#0D1116'; ctx.fillRect(X0, Math.min(far, gum), W, Math.abs(gum - far));
      ctx.fillStyle = '#7A2226'; ctx.fillRect(X0, Math.min(gum, gum - way * 46), W, 46);
      for (var i = 0; i <= n; i++) {
        var l = X0 + off + i * w;
        fill([[l, gum - way], [l + w, gum - way], [l + w / 2, gum + way * 190]], CREAM);
        fill([[l + w * 0.62, gum - way], [l + w, gum - way], [l + w / 2, gum + way * 190]], '#D9CDB4');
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
        jaw(1, 35 - gap + shake); jaw(-1, 225 + gap + shake);
      }
    }

    // A saucer comes for the letters: up its light they go, and the light
    // opens until Home is all there is.
    // A picture drawn once, then only moved about.
    function picture(w, h, draw) {
      var c = typeof document === 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
      c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      return c;
    }
    // One worked out point by point, which takes a TV some time: a few rows a
    // frame while VELOX stands. at(x, y, out): its colour there.
    var JOBS = [];
    function slowly(w, h, at) {
      return picture(w, h, function (g) { JOBS.push({ g: g, img: g.createImageData(w, h), y: 0, at: at }); });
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
    var STARS = [], SHIP, BEAM, WARM, MINT, HALO;
    for (var n = 0; n < 70; n++) STARS.push([X0 + (n * 733 % 1920), Y0 + (n * 421 % 1080), 1 + (n % 3) * 0.7]);
    if (style === 'ufo') {
      MINT = spot('190,255,225', 0); WARM = spot('255,205,120', 0.1); HALO = spot('0,0,0', 0.72);
      SHIP = picture(600, 280, function (g) {
        g.scale(0.5, 0.5);
        function oval(x, y, a, b, colour) { g.fillStyle = colour; g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); }
        function down(y0, y1, stops) { var f = g.createLinearGradient(0, y0, 0, y1); stops.forEach(function (c, k) { f.addColorStop(k / (stops.length - 1), c); }); return f; }
        // The glass, and who's in it.
        g.save();
        g.beginPath(); g.ellipse(600, 220, 190, 178, 0, Math.PI, 0); g.closePath(); g.clip();
        g.fillStyle = down(40, 225, ['#2C6F78', '#143A44', '#0A2028']); g.fillRect(400, 30, 400, 200);
        oval(600, 232, 74, 52, '#5FA882'); oval(600, 142, 52, 60, '#79C79B'); oval(600, 176, 30, 32, '#79C79B');
        [-1, 1].forEach(function (k) { g.save(); g.translate(600 + k * 23, 146); g.rotate(k * -0.5); oval(0, 0, 13, 22, '#071A14'); oval(-3, -8, 4, 5, '#D8FFEE'); g.restore(); });
        g.restore();
        g.strokeStyle = 'rgba(190,240,245,0.55)'; g.lineWidth = 5;
        g.beginPath(); g.ellipse(600, 220, 190, 178, 0, Math.PI, 0); g.stroke();
        g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 11; g.lineCap = 'round';
        g.beginPath(); g.ellipse(600, 220, 162, 150, 0, Math.PI * 1.1, Math.PI * 1.32); g.stroke();
        // The hull: the underside, the wide rim, the collar round the glass.
        oval(600, 318, 400, 92, down(250, 410, ['#3A434F', '#1B2129', '#0D1116']));
        oval(600, 278, 560, 82, down(196, 360, ['#F3F6F9', '#AAB4C0', '#59636F', '#2A313A']));
        oval(600, 268, 540, 66, down(204, 332, ['#DDE3E9', '#98A3AF', '#6A7480']));
        g.strokeStyle = 'rgba(40,48,58,0.35)'; g.lineWidth = 3;
        for (var k = -6; k <= 6; k++) { g.beginPath(); g.moveTo(600 + k * 36, 232); g.lineTo(600 + k * 86, 268 + 64 * Math.sqrt(Math.max(0, 1 - Math.pow(k * 86 / 540, 2)))); g.stroke(); }
        oval(600, 232, 236, 40, down(192, 272, ['#FFFFFF', '#A3AEBA', '#4D5763']));
        oval(600, 224, 200, 27, '#1A2530');
        g.globalCompositeOperation = 'destination-over'; oval(600, 222, 190, 30, '#0A2028'); g.globalCompositeOperation = 'source-over';
        oval(600, 384, 168, 28, '#0B0F13'); oval(600, 384, 146, 20, '#D9FFEC');
      });
      // The light: bright in the middle and up by the ship, soft at the sides.
      BEAM = picture(512, 512, function (g) {
        for (var k = 0; k < 24; k++) {
          var w = 1 - k / 24;
          g.fillStyle = 'rgba(200,255,228,0.034)';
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
      dark();
      warm([SHIP, BEAM, MINT, WARM, HALO]);
      ctx.fillStyle = '#FFFFFF';
      STARS.forEach(function (t, i) { ctx.globalAlpha = ramp(0, 0.4) * (0.35 + 0.25 * Math.sin(i * 2 + s * 3)); ctx.fillRect(t[0], t[1], t[2] * 2, t[2] * 2); });
      ctx.globalAlpha = 1;
      var on = smooth(ramp(1.02, 1.2)) * (1 - ramp(1.95, 2.1)), long = 490 * smooth(ramp(1.02, 1.2));
      if (on) {
        put(MINT, x, 236, 900, 130, 0.55 * on * ramp(1.14, 1.24));
        ctx.globalAlpha = on; ctx.drawImage(BEAM, x - 400, y + 42, 800, long); ctx.globalAlpha = 1;
        // Rings of light going up it.
        ctx.strokeStyle = '#D9FFEC'; ctx.lineWidth = 3;
        for (var k = 0; k < 4; k++) {
          var u = (s * 1.15 + k / 4) % 1, ry = y + 42 + long * (1 - u), wide = 82 + 275 * (1 - u);
          ctx.globalAlpha = 0.3 * on * Math.sin(Math.PI * u); ctx.beginPath(); ctx.ellipse(x, ry, wide, wide * 0.13, 0, 0, 7); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // They lose their weight first, then go up one by one, the middle first.
      [2, 1, 0, 1, 2].forEach(function (from, i) {
        var at = 1.2 + 0.09 * from + 0.03 * i, up = Math.pow(ramp(at, at + 0.52), 2.1), afloat = smooth(ramp(1.1, 1.32));
        if (up >= 1) return;
        var b = LETTERS[i], mx = (b[0][0] + b[Math.floor(b.length / 2)][0]) / 2, k = 1 - 0.88 * up;
        ctx.save();
        ctx.translate(mx + (x - mx) * smooth(up), 130 + (y + 40 - 130) * up - 16 * afloat + 5 * Math.sin(s * 6 + i * 1.7) * afloat);
        ctx.rotate(((i % 2 ? 1 : -1) * (0.08 * afloat + 1.1 * up)) + 0.05 * Math.sin(s * 5 + i) * afloat); ctx.scale(k, k); ctx.translate(-mx, -130);
        letter(i);
        ctx.restore();
      });
      // Home comes up in the pool of light they left, and spreads.
      var open = Math.pow(ramp(1.84, 2.6), 2.3);
      if (open > 0) {
        var wide2 = 380 + 4200 * open;
        put(MINT, 280, 190, wide2 * 1.25, wide2 * (0.3 + 0.95 * Math.min(1, open * 3)), 0.5 * (1 - open));
        ctx.globalCompositeOperation = 'destination-out';
        put(HALO, 280, 190, wide2, wide2 * (0.22 + 0.78 * Math.min(1, open * 3)), ramp(1.84, 1.98));
        ctx.globalCompositeOperation = 'source-over';
      }
      if (leave >= 1 || into <= 0) return; // not in sight while VELOX waits for Home
      ctx.save();
      ctx.translate(x, y); ctx.rotate((-0.3 * Math.sin(Math.PI * into) + 0.03 * Math.sin(s * 3.1) * hang + 0.4 * leave)); ctx.scale(near * 0.42, near * 0.42);
      put(MINT, 0, 110, 900, 300, 0.25 + 0.45 * on);
      ctx.drawImage(SHIP, -600, -280, 1200, 560);
      for (var n1 = -4; n1 <= 4; n1++) {
        var lit = 0.5 + 0.5 * Math.cos(s * 9 - n1 * 1.4), lx = n1 * 118, ly = -2 + 62 * Math.sqrt(1 - Math.pow(lx / 560, 2));
        put(WARM, lx, ly, 110, 92, 0.25 + 0.75 * lit);
      }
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
      var p = ramp(0.82, 2.35), run = 2420 * Math.pow(p, 1.8), front = 42 + run - 790 * Math.pow(1 - p, 1.5) - 30, x = front - STONE;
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
          put(DUST, x + 330 - 190 * k + 60 * age, 690 - 150 * age, size * 1.5, size, 0.5 * (1 - age) * Math.min(1, p * 6));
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
      ctx.drawImage(FOG, X0, Y0, W, H);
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
    // Each blow: when, where, half as wide and high as the hole, how the blade leans.
    var BLOWS = [[0.84, 650, 10, 74, 230, 0.1], [1.14, -105, 190, 80, 250, -0.12], [1.42, 600, 370, 105, 230, 0.16], [1.68, 262, 60, 125, 400, -0.06]];
    var DOOR, BLADE, CHIP;
    if (style === 'axe') {
      DOOR = picture(1280, 720, function () {});
      JOBS.push(function () {
        var g = DOOR.getContext('2d'), seed = 11;
        function any() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
        function wood(x, y, w, h, base, along) { // a board, with its grain
          g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
          g.fillStyle = base; g.fillRect(x, y, w, h);
          for (var k = 0, wide = along ? h : w; k < wide / 2.2; k++) {
            var p = any() * wide, bend = 10 * (any() - 0.5), q = 0.05 + 0.13 * any();
            g.strokeStyle = any() < 0.62 ? 'rgba(25,10,2,' + q + ')' : 'rgba(255,205,150,' + q * 0.6 + ')'; g.lineWidth = 0.6 + 1.7 * any();
            g.beginPath();
            if (along) { g.moveTo(x, y + p); g.bezierCurveTo(x + w * 0.3, y + p + bend, x + w * 0.7, y + p - bend, x + w, y + p + bend); }
            else { g.moveTo(x + p, y); g.bezierCurveTo(x + p + bend, y + h * 0.3, x + p - bend, y + h * 0.7, x + p + bend, y + h); }
            g.stroke();
          }
          g.restore();
        }
        [0, 1, 2, 3].forEach(function (k) { wood(k * 320, 0, 320, 720, ['#5E3A20', '#64401F', '#5A371D', '#623D22'][k]); });
        // Panels let into it, their edges catching the light from above.
        [[60, 40, 500, 150], [720, 40, 500, 150], [60, 500, 500, 180], [720, 500, 500, 180]].forEach(function (b) {
          g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(b[0] - 12, b[1] - 12, b[2] + 24, b[3] + 24);
          g.fillStyle = 'rgba(255,200,140,0.28)'; g.fillRect(b[0] - 12, b[1] + b[3] + 8, b[2] + 24, 4);
          wood(b[0], b[1], b[2], b[3], '#6B4425');
          g.strokeStyle = 'rgba(255,205,150,0.25)'; g.lineWidth = 3; g.strokeRect(b[0] + 22, b[1] + 22, b[2] - 44, b[3] - 44);
          g.strokeStyle = 'rgba(0,0,0,0.35)'; g.strokeRect(b[0] + 19, b[1] + 19, b[2] - 38, b[3] - 38);
        });
        wood(0, 232, 1280, 228, '#573419', true);
        g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 228, 1280, 5); g.fillRect(0, 459, 1280, 5);
        var f = g.createRadialGradient(640, 330, 150, 640, 360, 800);
        f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,0.78)'); g.fillStyle = f; g.fillRect(0, 0, 1280, 720);
      });
      // The head of the axe, its edge towards the left.
      BLADE = picture(300, 420, function (g) {
        var f = g.createLinearGradient(20, 0, 290, 0);
        f.addColorStop(0, '#F4F8FB'); f.addColorStop(0.16, '#C4CDD6'); f.addColorStop(0.19, '#7C8792'); f.addColorStop(0.7, '#4A535D'); f.addColorStop(1, '#23292F');
        g.fillStyle = f; g.beginPath(); g.moveTo(62, 8); g.quadraticCurveTo(-34, 210, 62, 412); g.quadraticCurveTo(140, 292, 290, 276); g.lineTo(290, 144); g.quadraticCurveTo(140, 128, 62, 8); g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 3; g.beginPath(); g.moveTo(62, 12); g.quadraticCurveTo(-30, 210, 62, 408); g.stroke();
      });
      CHIP = picture(64, 20, function (g) { g.fillStyle = '#DDB47C'; g.beginPath(); g.moveTo(0, 9); g.lineTo(40, 1); g.lineTo(64, 8); g.lineTo(44, 17); g.lineTo(12, 15); g.fill(); g.fillStyle = '#9C6A38'; g.fillRect(12, 11, 32, 3); });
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
    var CRACK = [[262, -520], [240, -330], [275, -190], [238, -60], [285, 60], [245, 190], [280, 330], [250, 470], [270, 800]];
    function axe() {
      var fall = Math.pow(ramp(1.84, 2.5), 2), shake = 0;
      BLOWS.forEach(function (b) { if (s > b[0]) shake += 15 * Math.sin((s - b[0]) * 75) * Math.exp(-(s - b[0]) * 15); });
      if (s <= 0.5 && !JOBS.length) warm([DOOR, BLADE, CHIP]);
      var door = function () {
        dark();
        ctx.globalAlpha = smooth(ramp(0.5, 0.78)); ctx.drawImage(DOOR, X0 - 20, Y0 - 20, W + 40, H + 40); ctx.globalAlpha = 1;
        for (var i = 0; i < 5; i++) letter(i);
        BLOWS.forEach(function (b, k) { if (s >= b[0]) { fill(torn(b, k, 13), '#3A210F'); fill(torn(b, k, 9), '#D8AC72'); } });
        BLOWS.forEach(function (b, k) { if (s >= b[0]) cut(torn(b, k, 0)); });
      };
      ctx.save(); ctx.translate(shake, shake * 0.4);
      if (!fall) door();
      else if (fall < 1) [-1, 1].forEach(function (way) { // in two, each half off to its side
        ctx.save();
        ctx.translate(way * 1500 * fall, 420 * fall); ctx.translate(262, 700); ctx.rotate(way * 0.75 * fall); ctx.translate(-262, -700);
        ctx.beginPath(); ctx.moveTo(way < 0 ? X0 - 40 : X0 + W + 40, -520); CRACK.forEach(function (p) { ctx.lineTo(p[0], p[1]); }); ctx.lineTo(way < 0 ? X0 - 40 : X0 + W + 40, 800); ctx.clip();
        door();
        ctx.restore();
      });
      BLOWS.forEach(function (b, k) {
        var t = s - b[0];
        if (t < 0 || t > 0.75) return;
        // Through it comes, sticks a moment, and is pulled back.
        var out = 1 - smooth(ramp(b[0] + 0.1, b[0] + 0.2));
        if (out > 0) {
          ctx.save(); ctx.translate(b[1], b[2]); ctx.rotate(b[5]); ctx.scale(k % 2 ? -1 : 1, 1);
          put(BLADE, 30 * (1 - out), 0, 250 * (0.4 + 0.6 * out), 350 * (0.55 + 0.45 * out), Math.min(1, out * 2)); ctx.restore();
        }
        for (var c = 0; c < 12; c++) {
          var a = c * 2.4 + k, v = 320 + 110 * (c % 5), off = t + 0.09;
          ctx.save(); ctx.translate(b[1] + Math.cos(a) * v * off * 1.9, b[2] + Math.sin(a) * v * off * 1.5 - 120 * t + 1500 * t * t); ctx.rotate(a + t * (9 - c % 7 * 3));
          put(CHIP, 0, 0, 34 + 8 * (c % 6), 11 + 2 * (c % 4), 1 - ramp(b[0] + 0.5, b[0] + 0.75)); ctx.restore();
        }
      });
      ctx.restore();
    }

    var draw = { fly: fly, facade: facade, dominoes: dominoes, lever: lever, tumbleweed: tumbleweed, fin: fin, ufo: ufo, boulder: boulder, drift: drift, ring: ring, warp: warp, axe: axe }[style];
    var hold = { fly: 0.58, facade: 0.4, dominoes: 0.55, lever: 0.6, tumbleweed: 1.2, fin: 1.2, ufo: 0.5, boulder: 0.5, drift: 0.5, ring: 0.5, warp: 0.5, axe: 0.5 }[style];
    var stage = null, next = hold + 0.01;
    return {
      bg: function (c) { bg = c; },
      // VELOX stands (hold) until Home is there; then on to the end.
      hold: hold,
      end: { fly: 2, fin: 2.37, ufo: 2.6, boulder: 2.35, drift: 2.45, ring: 2.4, warp: 2.4, axe: 2.5 }[style] || 2.2,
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
  // many of them late, the longest in ms].
  // Returns what app.js's word that Home is there calls.
  function run(ctx, style, bg, say, drawer) {
    var d = drawer(ctx, style, bg), at = 0, last = 0, shown = -1, going = false, was = true, went = [0, 0, 0];
    var next = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : function (f) { setTimeout(function () { f(performance.now()); }, 16); };
    function tick(now) {
      // A stall holds it up for a moment instead of skipping a piece of it.
      if (last) at += Math.min(0.1, Math.max(0, (now - last) / 1000));
      if (shown > d.hold) { went[0]++; if (now - last > 25) went[1]++; went[2] = Math.max(went[2], Math.round(now - last)); }
      last = now;
      var ready = d.ready(9, at >= d.hold);
      if (!going || !ready) at = Math.min(at, d.hold);
      // (Once more when it's all there, for its pictures to have been shown.)
      if (at !== shown || ready !== was) d.frame(at);
      was = ready;
      shown = at;
      if (at >= d.end) say(went); else next(tick);
    }
    next(tick);
    return function (colour) { d.bg(colour); shown = -2; going = true; };
  }

  var canvas = document.createElement('canvas');
  canvas.width = 1920; canvas.height = 1080;
  splash.appendChild(canvas);
  splash.className = 'drawn-one';
  var go = null, finish = null, asked = null, done = false;
  function hear(e) { done = true; window.veloxOpening.went = e.data || e; if (finish) finish(); }
  try {
    var off = canvas.transferControlToOffscreen();
    var source = '(' + function (run, drawer) {
      var go = null;
      onmessage = function (e) {
        if (e.data.canvas) go = run(e.data.canvas.getContext('2d'), e.data.style, e.data.bg, postMessage.bind(self), drawer);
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
    go = run(c.getContext('2d'), style, colour(), hear, drawer);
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
      setTimeout(finish, 5000); // whatever happens, Home isn't left covered
    },
  };
})();
