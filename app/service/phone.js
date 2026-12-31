// Type it on your phone (js/ui/phonetext.js): while a text prompt is open in
// Velox, this serves a one-field page on the TV's own address, which a phone
// or computer on the same network opens from the QR code (or the address
// under it), and hands what's sent there to Velox.
//
//   From Velox only (127.0.0.1):
//     POST /open        {token, title, placeholder, value} → {port, ip}
//     GET  /poll?t=     waits up to 20 s → {value} once something's sent, else {}
//     POST /close?t=    the prompt closed
//   A form (js/ui/form.js) has fields: [{key, label, placeholder, value, secret}]
//   instead of the one value; the poll then gives {values: {key: text}}, and
//     POST /again?t=    {note, fields}: that didn't work, the same page asks once more
//   A secret one's value never goes to the page, only that there is one (kept).
//   From the network:
//     GET  /<token>     the page
//     POST /<token>     v=<text>: kept for Velox's next poll, and the token is spent
//
// One prompt at a time, known by its token (a word, made by Velox, shown only on the
// TV); anything else is a 404, and eight wrong guesses end the prompt's
// page (a browser asking for an icon isn't one). Nothing is kept: the service quits a minute after its last request
// (Velox polls for as long as the prompt is open).
var PORT = 41818;
var IDLE_MS = 60000;
var POLL_MS = 20000;
var MAX_TEXT = 2000;
var MAX_MISSES = 8;

var server = null;
var listening = false;
var idleTimer = null;
// { token, title, placeholder, value, fields, note, sent: null | text | values, waiting: [fn], misses }
var session = null;
var finished = ''; // the form last closed: its page says so

function quitLater() {
  clearTimeout(idleTimer);
  if (!IDLE_MS) return;
  idleTimer = setTimeout(function () {
    try { if (server) server.close(); } catch (e) {}
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { try { process.exit(0); } catch (e2) {} }
  }, IDLE_MS);
}

// The TV's address on the network (the first one that isn't its own loopback).
function lanIp() {
  try {
    var nets = require('os').networkInterfaces();
    var names = Object.keys(nets);
    for (var i = 0; i < names.length; i++) {
      for (var j = 0; j < nets[names[i]].length; j++) {
        var a = nets[names[i]][j];
        if ((a.family === 'IPv4' || a.family === 4) && !a.internal && a.address.indexOf('169.254.') !== 0) return a.address;
      }
    }
  } catch (e) {}
  return '';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

var STYLE = 'html{background:#0b0d12;color:#fff7e6;font:17px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
  'body{margin:0 auto;max-width:560px;padding:32px 22px}' +
  '.v{font-size:14px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#D95F0E}' +
  'h1{margin:10px 0 6px;font-size:26px;line-height:1.2}' +
  'p{margin:0 0 20px;color:#a89f8e}' +
  'textarea{display:block;box-sizing:border-box;width:100%;padding:14px;border:0;border-radius:12px;outline:0;resize:vertical;' +
  'background:#1d2027;color:#fff7e6;font:16px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;word-break:break-all}' +
  'textarea:focus{box-shadow:0 0 0 3px #D95F0E}' +
  '.n{color:#F0806A}label{display:block;margin:0 0 16px;color:#a89f8e;font-size:15px}' +
  'input{display:block;box-sizing:border-box;width:100%;margin-top:6px;padding:14px;border:0;border-radius:12px;outline:0;background:#1d2027;color:#fff7e6;font-size:17px;font-family:inherit}' +
  'input:focus{box-shadow:0 0 0 3px #D95F0E}' +
  'button{display:block;width:100%;margin-top:16px;padding:15px;border:0;border-radius:12px;background:#D95F0E;color:#0b0d12;font-family:inherit;font-size:17px;font-weight:700}';

function shell(title, inner) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">' +
    '<title>' + esc(title) + ' · Velox</title><style>' + STYLE + '</style></head><body><div class="v">Velox</div>' + inner + '</body></html>';
}

// The box is tall so a long key or address can be seen whole, but it's one line:
// Return sends it, and line breaks in what's pasted are left out.
var ONE_LINE = 'var t=document.querySelector("textarea");function go(){t.form.querySelector("button").click()}' +
  't.addEventListener("keydown",function(e){if(e.key==="Enter"&&!e.isComposing){e.preventDefault();go()}});' +
  't.addEventListener("input",function(e){if(!/[\\r\\n]/.test(t.value))return;var r=e.inputType==="insertLineBreak"||e.inputType==="insertParagraph";' +
  't.value=t.value.replace(/[\\r\\n]+/g,r?"":" ").trim();if(r)go()});';

function formPage(s) {
  return shell(s.title, '<h1>' + esc(s.title) + '</h1>' +
    '<p>Type or paste it here and it goes to the TV.</p>' +
    '<form method="post" action="/' + esc(s.token) + '">' +
    '<textarea name="v" rows="3" maxlength="' + MAX_TEXT + '" placeholder="' + esc(s.placeholder) + '" autofocus ' +
    'autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="send">' + esc(s.value) + '</textarea>' +
    '<button type="submit">Send to the TV</button></form><script>' + ONE_LINE + '</script>');
}

function fieldsOf(list) {
  return (Array.isArray(list) ? list : []).slice(0, 10).map(function (f) {
    return { key: String(f.key || ''), label: String(f.label || '').slice(0, 100), placeholder: String(f.placeholder || '').slice(0, 200),
      value: f.secret ? '' : String(f.value || '').slice(0, MAX_TEXT), secret: !!f.secret, kept: !!f.kept };
  }).filter(function (f) { return /^[a-z]{1,20}$/.test(f.key); });
}

function manyPage(s) {
  return shell(s.title, '<h1>' + esc(s.title) + '</h1>' +
    (s.note ? '<p class="n">' + esc(s.note) + '</p>' : '<p>Fill this in and it goes to the TV.</p>') +
    '<form method="post" action="/' + esc(s.token) + '" autocomplete="off">' +
    s.fields.map(function (f) {
      return '<label>' + esc(f.label) + '<input name="' + f.key + '" type="' + (f.secret ? 'password' : 'text') + '" maxlength="' + MAX_TEXT + '" value="' + esc(f.value) + '" placeholder="' +
        esc(f.kept ? 'Leave empty to keep the one the TV has' : f.placeholder) + '" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false"></label>';
    }).join('') +
    '<button type="submit">Send to the TV</button></form>');
}

function waitPage(s) {
  return shell(s.title, '<h1>The TV is trying it</h1><p>This page says how it went.</p>').replace('<meta charset', '<meta http-equiv="refresh" content="2;url=/' + esc(s.token) + '"><meta charset');
}

function notePage(title, text) {
  return shell(title, '<h1>' + esc(title) + '</h1><p>' + esc(text) + '</p>');
}

function local(rq) {
  var a = (rq.socket && rq.socket.remoteAddress) || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function body(rq, done) {
  var chunks = [], size = 0, over = false;
  rq.on('data', function (c) {
    size += c.length;
    if (size > MAX_TEXT * 12 + 4096) over = true; else chunks.push(c);
  });
  rq.on('end', function () { done(over ? null : Buffer.concat(chunks).toString('utf8')); });
  rq.on('error', function () { done(null); });
}

function json(rs, status, obj) {
  rs.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  rs.end(JSON.stringify(obj));
}

function html(rs, status, text) {
  rs.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  rs.end(text);
}

function query(url, name) {
  var m = new RegExp('[?&]' + name + '=([^&]*)').exec(url);
  try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
}

// Answers Velox's waiting polls with what was sent (or nothing, on closing).
function wake() {
  if (!session) return;
  var fns = session.waiting;
  session.waiting = [];
  for (var i = 0; i < fns.length; i++) fns[i]();
}

function end() {
  wake();
  if (session && session.fields.length) finished = session.token;
  session = null;
}

function fromVelox(rq, rs, path) {
  if (rq.method === 'OPTIONS') {
    rs.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type' });
    rs.end();
    return;
  }
  if (path === '/open' && rq.method === 'POST') {
    body(rq, function (text) {
      var o = null;
      try { o = JSON.parse(text); } catch (e) {}
      if (!o || !/^[a-z0-9]{4,32}$/.test(String(o.token || ''))) { json(rs, 400, { error: 'bad request' }); return; }
      end();
      session = {
        token: String(o.token), title: String(o.title || 'Text').slice(0, 200), placeholder: String(o.placeholder || '').slice(0, 200),
        value: String(o.value || '').slice(0, MAX_TEXT), fields: fieldsOf(o.fields), note: '', sent: null, waiting: [], misses: 0,
      };
      json(rs, 200, { port: PORT, ip: lanIp() });
    });
    return;
  }
  var s = session && session.token === query(rq.url, 't') ? session : null;
  if (path === '/poll' && rq.method === 'GET') {
    if (!s) { json(rs, 404, { error: 'closed' }); return; }
    var answered = false;
    var answer = function () {
      if (answered) return;
      answered = true;
      clearTimeout(timer);
      if (s.sent == null) json(rs, 200, {}); else json(rs, 200, s.fields.length ? { values: s.sent } : { value: s.sent });
    };
    var timer = setTimeout(answer, POLL_MS);
    if (s.sent != null) answer(); else s.waiting.push(answer);
    return;
  }
  if (path === '/again' && rq.method === 'POST') {
    if (!s) { json(rs, 404, { error: 'closed' }); return; }
    body(rq, function (text) {
      var o = {};
      try { o = JSON.parse(text) || {}; } catch (e) {}
      s.note = String(o.note || '').slice(0, 300);
      s.fields = fieldsOf(o.fields);
      s.sent = null;
      json(rs, 200, {});
    });
    return;
  }
  if (path === '/close' && rq.method === 'POST') {
    if (s) end();
    json(rs, 200, {});
    return;
  }
  json(rs, 404, { error: 'not found' });
}

function fromNetwork(rq, rs, path) {
  var s = session;
  if (finished && path === '/' + finished && (!s || s.token !== finished)) {
    html(rs, 200, notePage('All done', 'You can close this page.'));
    return;
  }
  if (!s || path !== '/' + s.token) {
    if (s && !/^\/(favicon|apple-touch-icon|robots|\.well-known)/.test(path) && ++s.misses >= MAX_MISSES) end();
    html(rs, 404, notePage('Nothing here', 'This page is only open while Velox is asking for text on the TV. Scan the code on the TV again.'));
    return;
  }
  if (rq.method === 'GET') {
    html(rs, 200, s.fields.length ? (s.sent == null ? manyPage(s) : waitPage(s)) : s.sent == null ? formPage(s) : notePage('Sent', 'Velox has it. You can close this page.'));
    return;
  }
  if (rq.method !== 'POST') { html(rs, 405, notePage('Nothing here', '')); return; }
  if (s.fields.length) {
    body(rq, function (text) {
      if (text == null || session !== s) { html(rs, 400, notePage('That didn\'t go through', 'Scan the code on the TV and try again.')); return; }
      if (s.sent == null) {
        var values = {};
        s.fields.forEach(function (f) {
          var m = new RegExp('(?:^|&)' + f.key + '=([^&]*)').exec(text);
          var v = '';
          try { v = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; } catch (e) {}
          v = v.replace(/[\r\n\t]+/g, ' ').slice(0, MAX_TEXT);
          values[f.key] = f.secret ? v : v.replace(/^\s+|\s+$/g, '');
        });
        s.sent = values;
        wake();
      }
      html(rs, 200, waitPage(s));
    });
    return;
  }
  body(rq, function (text) {
    var v = null;
    if (text != null) {
      var m = /(?:^|&)v=([^&]*)/.exec(text);
      try { v = m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null; } catch (e) {}
    }
    if (v == null || session !== s) { html(rs, 400, notePage('That didn\'t go through', 'Scan the code on the TV and try again.')); return; }
    // One line, as the TV's keyboard would give.
    s.sent = v.replace(/[\r\n\t]+/g, ' ').replace(/^\s+|\s+$/g, '').slice(0, MAX_TEXT);
    wake();
    html(rs, 200, notePage('Sent', 'Velox has it. You can close this page.'));
  });
}

function handle(rq, rs) {
  quitLater();
  var path = rq.url.split('?')[0];
  var mine = path === '/open' || path === '/poll' || path === '/again' || path === '/close';
  if (mine && local(rq)) fromVelox(rq, rs, path); else fromNetwork(rq, rs, path);
}

function start(done) {
  if (listening) { done('ready ' + PORT); return; }
  var http;
  try { http = require('http'); } catch (e) { done('failed ' + e.message); return; }
  server = http.createServer(handle);
  server.on('error', function (e) {
    // Still running from the last prompt (another instance of this service).
    if (e.code === 'EADDRINUSE') { listening = true; done('ready ' + PORT); return; }
    done('failed ' + e.code + ' ' + e.message);
  });
  server.listen(PORT, '0.0.0.0', function () { listening = true; done('ready ' + PORT); });
}

function reply(req, status) {
  try { if (req) req.replyResult([new tizen.ApplicationControlData('status', [status])]); } catch (e) {}
}

module.exports.onStart = function () {};

module.exports.onRequest = function () {
  var req = null;
  try { req = tizen.application.getCurrentApplication().getRequestedAppControl(); } catch (e) {}
  quitLater();
  start(function (status) { reply(req, status); });
};

module.exports.onExit = function () {
  try { if (server) server.close(); } catch (e) {}
};

// On a computer, for the app in a desktop browser: node app/service/phone.js
if (typeof tizen === 'undefined' && require.main === module) {
  IDLE_MS = 0; // nothing starts it again here: it stays up
  start(function (status) { console.log(status, lanIp()); });
}
