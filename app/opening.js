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
  var STYLES = ['fly', 'facade', 'dominoes', 'lever', 'tumbleweed', 'fin', 'ufo', 'boulder', 'drift'];
  var style = saved('pref:startupStyle', 'classic');
  if (style === 'random') style = ['classic'].concat(STYLES)[Math.floor(Math.random() * (STYLES.length + 1))];
  if (STYLES.indexOf(style) < 0) return;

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
    // the V. Then it goes under, jaws shut over it all, and open onto Home.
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
      var stands = smooth(ramp(0.78, 1.08)), back = smooth(ramp(1.22, 1.42)), shape = stands * (1 - back);
      var swim = 1 - Math.pow(1 - ramp(0.05, 0.85), 2), under = Math.pow(ramp(1.36, 1.56), 2);
      var shut = Math.pow(ramp(1.46, 1.74), 2.4), wide = Math.pow(ramp(1.9, 2.55), 1.7);
      if (shut < 1) {
        dark();
        for (var i = 1; i < 5; i++) letter(i);
        ctx.save();
        ctx.translate(1260 * (1 - swim) - 150 * under, 4 * Math.sin(s * 9) * (1 - shape) + 130 * under);
        fill(VEE.map(function (v, k) { return [FIN[k][0] + shape * (v[0] - FIN[k][0]), FIN[k][1] + shape * (v[1] - FIN[k][1])]; }), ORANGE);
        ctx.restore();
        // The water it pushes aside, then what it throws up as it stands.
        sea(level);
        var fx = 82 + 1260 * (1 - swim) - 150 * under;
        if (shape < 1 && under < 1) {
          ctx.strokeStyle = 'rgba(225,245,252,0.8)'; ctx.lineWidth = 4;
          [0, 1, 2].forEach(function (k) {
            ctx.globalAlpha = (1 - shape) * (1 - under) * (0.9 - 0.25 * k);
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
        var shake = s > 1.74 ? 9 * Math.sin((s - 1.74) * 70) * Math.exp(-(s - 1.74) * 22) : 0;
        // Shut, the teeth meet across the middle of the word.
        var gap = 760 * (1 - shut) + 800 * wide;
        jaw(1, 35 - gap + shake); jaw(-1, 225 + gap + shake);
      }
    }

    // A saucer comes for the letters: up its light they go, and the light
    // opens until Home is all there is.
    var STARS = [];
    for (var n = 0; n < 70; n++) STARS.push([X0 + (n * 733 % 1920), Y0 + (n * 421 % 1080), 1 + (n % 3) * 0.7]);
    function saucer(x, y, tilt) {
      turned(tilt, 0, 0, x, y, function () {
        ctx.fillStyle = 'rgba(150,225,235,0.85)'; ctx.beginPath(); ctx.ellipse(0, -24, 78, 62, 0, Math.PI, 0); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(-30, -50, 16, 20, 0.5, 0, 7); ctx.fill();
        var g = ctx.createLinearGradient(0, -36, 0, 40);
        g.addColorStop(0, '#E3E8EE'); g.addColorStop(0.5, '#98A3B0'); g.addColorStop(1, '#454E59');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 210, 40, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#2B323B'; ctx.beginPath(); ctx.ellipse(0, 24, 92, 17, 0, 0, 7); ctx.fill();
        for (var i = 0; i < 7; i++) {
          ctx.fillStyle = (i + Math.floor(s * 12)) % 3 ? '#FFE9B8' : ORANGE;
          ctx.beginPath(); ctx.arc(-168 + i * 56, 6 + 13 * Math.cos((i - 3) / 3 * 1.3), 8, 0, 7); ctx.fill();
        }
      });
    }
    function ufo() {
      var come1 = ramp(0.5, 1), into = 1 - Math.pow(1 - come1, 3), leave = Math.pow(ramp(1.95, 2.45), 2), open = Math.pow(ramp(1.8, 2.4), 2.2);
      var x = 280 + 1150 * (1 - into) + 16 * Math.sin(s * 5) * come1, y = -235 - 330 * (1 - into) - 420 * leave;
      dark();
      ctx.fillStyle = '#FFFFFF';
      STARS.forEach(function (t, i) { ctx.globalAlpha = ramp(0, 0.4) * (0.35 + 0.3 * Math.sin(i * 2 + s * 6)); ctx.fillRect(t[0], t[1], t[2] * 2, t[2] * 2); });
      ctx.globalAlpha = 1;
      var on = ramp(0.98, 1.06), top = 84 + 1500 * open, foot = 360 + 2600 * open, ground = 250 + 500 * open;
      var beam = [[x - top, y + 26], [x + top, y + 26], [x + foot, ground], [x - foot, ground]];
      if (on) {
        fill(beam, '#BFFFE0', on * (0.2 + 0.04 * Math.sin(s * 60)));
        fill([[x - top * 0.6, y + 26], [x + top * 0.6, y + 26], [x + foot * 0.6, ground], [x - foot * 0.6, ground]], '#E6FFF2', on * 0.16);
      }
      // From the middle outwards, each turning as it goes.
      [3, 4, 2, 0, 1].forEach(function (from, i) {
        var up = Math.pow(ramp(1.06 + 0.07 * from, 1.48 + 0.07 * from), 1.8);
        if (up >= 1) return;
        var b = LETTERS[i], mx = (b[0][0] + b[Math.floor(b.length / 2)][0]) / 2, k = 1 - 0.9 * up;
        ctx.save();
        ctx.translate(mx + (x - mx) * up, 130 + (y + 30 - 130) * up - 10 * Math.sin(Math.PI * ramp(1, 1.1)));
        ctx.rotate((i % 2 ? 1 : -1) * 1.7 * up); ctx.scale(k, k); ctx.translate(-mx, -130);
        letter(i);
        ctx.restore();
      });
      cut(beam, ramp(1.72, 1.95));
      saucer(x, y, 14 * (1 - into) + 3 * Math.sin(s * 4));
    }

    // A rolling stone as high as the screen, and the letters running for it.
    // Home is what's left behind the stone.
    var STONE = 575, ROCK = [], FACES = [];
    // Hewn, not round: a rough edge, and flat faces catching more or less light.
    for (n = 0; n < 40; n++) ROCK.push([n * Math.PI / 20, STONE - 26 * ((n * 7) % 5) / 4]);
    for (n = 0; n < 26; n++) {
      var out = n < 14 ? 440 : n < 23 ? 245 : 70, turn0 = n < 14 ? n / 14 : n < 23 ? (n - 14) / 9 + 0.05 : (n - 23) / 3, face = [];
      for (var v = 0; v < 6; v++) {
        var size = (n < 14 ? 104 : 96) * (0.72 + 0.28 * ((n * 5 + v * 3) % 4) / 3), at0 = v * Math.PI / 3 + n;
        face.push([out * Math.cos(turn0 * 2 * Math.PI) + size * Math.cos(at0), out * Math.sin(turn0 * 2 * Math.PI) + size * Math.sin(at0)]);
      }
      FACES.push([face, (n * 11) % 5]);
    }
    var CRACKS = [[[-540, 60], [-400, 20], [-330, 70], [-200, -20], [-90, 30], [-20, -40]], [[120, -550], [80, -420], [160, -360], [100, -230], [140, -120]], [[540, 200], [420, 180], [350, 260], [230, 230], [170, 320]], [[-320, 450], [-250, 340], [-120, 310], [-60, 190]], [[400, -360], [300, -250], [310, -130]]];
    function boulder() {
      var p = ramp(0.82, 2.35), run = 2420 * Math.pow(p, 1.8), front = 42 + run - 790 * Math.pow(1 - p, 1.5) - 30, x = front - STONE;
      var fear = ramp(0.5, 0.82), quake = 5 * fear * Math.sin(s * 95) * (1 - ramp(1.9, 2.3));
      ctx.save(); ctx.translate(0, quake);
      if (x < X0 + W) { ctx.fillStyle = bg; ctx.fillRect(Math.max(X0, x), Y0 - 20, W + 40, H + 40); }
      for (var i = 0; i < 5; i++) {
        // The last one's off first.
        var q = ramp(0.82 - 0.03 * i, 0.95), hop = q * 46 * Math.abs(Math.sin(s * 15 + i * 1.1)), b = LETTERS[i];
        turned(q * (11 + 7 * Math.sin(s * 15 + i * 1.1)), (b[0][0] + b[Math.floor(b.length / 2)][0]) / 2, 213, run + 16 * i * q * Math.min(1, p * 4), -hop, function () { letter(i); });
      }
      if (p > 0) {
        var g = ctx.createRadialGradient(x - 190, -90, 60, x, 130, STONE);
        g.addColorStop(0, '#B98F5F'); g.addColorStop(0.6, '#7E5B38'); g.addColorStop(1, '#2E1F12');
        ctx.fillStyle = g; ctx.beginPath(); trace(ROCK.map(function (t) { return [x + t[1] * Math.cos(t[0] + x / STONE), 130 + t[1] * Math.sin(t[0] + x / STONE)]; })); ctx.fill();
        turned(x / STONE * 180 / Math.PI, 0, 0, x, 130, function () {
          FACES.forEach(function (t) { fill(t[0], ['#1E140B', '#E0C7A0', '#3A2918', '#C9AC82', '#140D06'][t[1]], [0.26, 0.14, 0.24, 0.1, 0.2][t[1]]); });
          ctx.strokeStyle = 'rgba(25,18,11,0.6)'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
          CRACKS.forEach(function (c) { ctx.beginPath(); c.forEach(function (t, k) { if (k) ctx.lineTo(t[0], t[1]); else ctx.moveTo(t[0], t[1]); }); ctx.stroke(); });
        });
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
    var SET_OFF = 0.55, GONE = 2.05;
    function drift() {
      var d = ROUND * ramp(SET_OFF, GONE), here = onTrack(d), puffs = [];
      var left = 1 - smooth(ramp(2.1, 2.45));
      ctx.globalAlpha = left; dark(); ctx.globalAlpha = 1;
      for (var i = 0; i < 5; i++) letter(i, come(i) * left);
      for (var at = 60, k = 0; at < d - 70; at += 105, k++) {
        var age = s - (SET_OFF + (GONE - SET_OFF) * (at + 70) / ROUND), p = onTrack(at);
        puffs.push([p[0] + 26 * Math.sin(k * 2.4), p[1] + 26 * Math.cos(k * 3.1) - 40 * age, 42 + 330 * (1 - Math.exp(-1.9 * age)), age]);
      }
      var blow = function (size, alpha) {
        puffs.forEach(function (p) {
          var a = alpha(p[3]);
          if (a <= 0) return;
          ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * size, 0, 7); ctx.fill();
        });
      };
      ctx.fillStyle = '#C9CCD2';
      blow(1, function (a) { return 0.34 * (1 - a / 1.1); });
      blow(0.7, function (a) { return 0.4 * (1 - a / 0.8); });
      ctx.globalCompositeOperation = 'destination-out';
      blow(0.98, function (a) { return Math.min(0.3, a * 0.7); });
      blow(0.84, function (a) { return Math.min(0.6, a * 1.2); });
      blow(0.68, function (a) { return Math.min(1, a * 1.8); });
      ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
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

    var draw = { fly: fly, facade: facade, dominoes: dominoes, lever: lever, tumbleweed: tumbleweed, fin: fin, ufo: ufo, boulder: boulder, drift: drift }[style];
    return {
      bg: function (c) { bg = c; },
      // VELOX stands (hold) until Home is there; then on to the end.
      hold: { fly: 0.58, facade: 0.4, dominoes: 0.55, lever: 0.6, tumbleweed: 1.2, fin: 1.2, ufo: 0.5, boulder: 0.5, drift: 0.5 }[style],
      end: { fly: 2, fin: 2.55, ufo: 2.45, boulder: 2.35, drift: 2.45 }[style] || 2.2,
      frame: function (at) {
        s = at;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.translate(-X0, -Y0);
        draw();
      },
    };
  }

  // Runs one: say('done') at the end.
  // Returns what app.js's word that Home is there calls.
  function run(ctx, style, bg, say, drawer) {
    var d = drawer(ctx, style, bg), at = 0, last = 0, shown = -1, going = false;
    var next = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : function (f) { setTimeout(function () { f(performance.now()); }, 16); };
    function tick(now) {
      // A stall holds it up for a moment instead of skipping a piece of it.
      if (last) at += Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (!going) at = Math.min(at, d.hold);
      if (at !== shown) d.frame(at);
      shown = at;
      if (at >= d.end) say('done'); else next(tick);
    }
    next(tick);
    return function (colour) { d.bg(colour); shown = -2; going = true; };
  }

  var canvas = document.createElement('canvas');
  canvas.width = 1920; canvas.height = 1080;
  splash.appendChild(canvas);
  splash.className = 'drawn-one';
  var go = null, finish = null, asked = null, done = false;
  function hear() { done = true; if (finish) finish(); }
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
