// Type it on your phone: a text prompt (ui/menu.js showPrompt, with phone)
// shows a QR code and an address; the page there has one field, and what's
// sent comes back here as the prompt's answer. The page is served by Velox's
// own service on the TV (service/phone.js), so the phone or computer has to be
// on the TV's network; nothing leaves it. In a desktop browser the same
// service runs by hand (node app/service/phone.js).
import qrcode from '../vendor/qrcode.js';
import { isTizen } from '../platform/tizen.js';
import { log, warn } from '../util/log.js';

const SERVICE = 'VeloxApp01.phone';
const LOCAL = 'http://127.0.0.1:41818';

// Starts the service and resolves once it's serving (rejects after 5 s).
function startService() {
  if (!isTizen) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const guard = setTimeout(() => reject(new Error('no reply')), 5000);
    const fail = e => { clearTimeout(guard); reject(e); };
    try {
      const ctl = new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick', null, null, null, []);
      tizen.application.launchAppControl(ctl, SERVICE, () => {}, fail, {
        onsuccess: data => {
          clearTimeout(guard);
          const status = (data.find(d => d.key === 'status') || { value: [''] }).value[0];
          if (/^ready/.test(status)) resolve(); else reject(new Error(status || 'no status'));
        },
        onfailure: () => fail(new Error('replied with failure')),
      });
    } catch (e) {
      fail(e);
    }
  });
}

// Easy to type on a computer too: no look-alikes (0 o, 1 l i).
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
function newToken() {
  const n = new Uint8Array(8);
  crypto.getRandomValues(n);
  return Array.from(n, x => LETTERS[x % LETTERS.length]).join('');
}

async function post(path, body) {
  const res = await fetch(LOCAL + path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
  if (!res.ok) throw new Error('service answered ' + res.status);
  return res.json();
}

// The TV's address, when the service couldn't tell.
function ownIp() {
  try { return webapis.network.getIp() || ''; } catch (e) { return ''; }
}

// Opens the page for one prompt. Resolves to { url, svg, sent, close }:
// sent resolves with the text once it arrives (never after close()).
// value: what the field starts with (left out for keys). Rejects when the
// service won't start or the TV has no address on a network.
export async function openPhoneText({ title, placeholder = '', value = '' }) {
  await startService();
  const token = newToken();
  const got = await post('/open', { token, title, placeholder, value });
  const ip = got.ip || ownIp();
  if (!ip) {
    post('/close?t=' + token).catch(() => {});
    throw new Error('the TV has no network address');
  }
  const url = 'http://' + ip + ':' + got.port + '/' + token;
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  log('phone text: open at', 'http://' + ip + ':' + got.port);

  let closed = false;
  const sent = new Promise(resolve => {
    let misses = 0;
    const poll = async () => {
      if (closed) return;
      try {
        const res = await fetch(LOCAL + '/poll?t=' + token);
        if (closed) return;
        if (res.status === 404) return; // another prompt took the page
        const json = await res.json();
        if (typeof json.value === 'string') { closed = true; resolve(json.value); return; }
        misses = 0;
        poll();
      } catch (e) {
        // The service went away (the TV can stop it): a few tries, then give up.
        if (closed || ++misses > 5) { if (!closed) warn('phone text: lost the service:', e.message); return; }
        setTimeout(poll, 1500);
      }
    };
    poll();
  });

  return {
    url,
    svg: qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true }),
    sent,
    close() {
      if (closed) return;
      closed = true;
      post('/close?t=' + token).catch(() => {});
    },
  };
}
