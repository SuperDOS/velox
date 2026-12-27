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
  var STYLES = ['fly', 'facade', 'dominoes', 'lever', 'tumbleweed'];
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

    // VELOX painted on a stage front, like a western town's. It wobbles, then
    // the whole front falls on you, and you stand where the hole in the O lands.
    // It goes on past every edge of the screen.
    var WALL = [[-4000, -3000], [4500, -3000], [4500, 5000], [-4000, 5000]];
    function facade() {
      var fall = ramp(1, 2.1);
      // Rocks back and forth, more each time, then goes.
      var rock = s < 0.4 ? 0 : Math.sin((s - 0.4) * 13) * ramp(0.4, 0.8) * (1 - ramp(1, 1.3));
      var lean = -0.12 * rock + 0.87 * Math.pow(fall, 1.8), cos = Math.cos(lean), sin = Math.sin(lean);
      // On past it at the end, until the foot of the O is behind you too.
      var away = 900 - 985 * Math.pow(fall, 2.2), f = 900, near = 1;
      var cx = LW / 2 + (369.5 - LW / 2) * smooth(ramp(0.95, 1.6)), cy = 130;
      // A shape on the front as seen from the camera; what's behind it is cut off.
      var seen = function (shape) {
        var pts = shape.map(function (p) { var up = cy - p[1]; return [p[0] - cx, -up * cos, away - up * sin]; }), out = [];
        pts.forEach(function (a, i) {
          var b = pts[(i + 1) % pts.length];
          if (a[2] >= near) out.push([LW / 2 + f * a[0] / a[2], LH / 2 + f * a[1] / a[2]]);
          if ((a[2] >= near) !== (b[2] >= near)) {
            var t = (near - a[2]) / (b[2] - a[2]);
            out.push([LW / 2 + f * (a[0] + t * (b[0] - a[0])) / near, LH / 2 + f * (a[1] + t * (b[1] - a[1])) / near]);
          }
        });
        return out;
      };
      turned(3 * rock, LW / 2, LH / 2 + 85, 0, 0, function () { // swaying on its foot
        fill(seen(WALL), bg);
        LETTERS.forEach(function (l, i) { fill(seen(l), i ? CREAM : ORANGE, come(i)); });
        var o = seen(HOLE);
        fill(o, bg); // just the wall in the O until it goes
        cut(o, ramp(0.95, 1.2));
      });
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

    var draw = { fly: fly, facade: facade, dominoes: dominoes, lever: lever, tumbleweed: tumbleweed }[style];
    return {
      bg: function (c) { bg = c; },
      // VELOX stands (hold) until Home is there; then on to the end.
      hold: { fly: 0.58, facade: 0.4, dominoes: 0.55, lever: 0.6, tumbleweed: 1.2 }[style],
      end: style === 'fly' ? 2 : 2.2,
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
