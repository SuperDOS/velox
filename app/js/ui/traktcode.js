// Connecting Trakt: its address and a code to type there, and a QR code of the
// address for a phone. Closes by itself once Trakt says yes.
import { h } from '../util/dom.js';
import * as router from '../router.js';
import qrcode from '../vendor/qrcode.js';
import { connect } from '../trakt.js';

// Resolves to the account, or null when left with Back; rejects with what to say.
export async function showTraktCode() {
  const c = await connect();
  return new Promise((resolve, reject) => {
    const el = h('div', 'menu-overlay', document.body);
    const box = h('div', 'menu-box prompt-box prompt-phone', el);
    h('div', 'menu-title', box).textContent = 'Connect Trakt';
    h('div', 'menu-sub', box).textContent = 'Back to cancel';
    const wrap = h('div', 'prompt-qr ready', box);
    const qr = qrcode(0, 'M');
    qr.addData(c.url);
    qr.make();
    h('div', 'prompt-qr-box', wrap).innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
    const side = h('div', 'prompt-qr-side', wrap);
    h('div', 'prompt-qr-label', side).textContent = 'Scan this, or go to';
    h('div', 'prompt-qr-url', side).textContent = c.url.replace(/^https?:\/\//, '');
    h('div', 'prompt-qr-note', side).textContent = 'Sign in to Trakt there, and type this code:';
    h('div', 'trakt-code', side).textContent = c.code;
    const close = () => { router.setModal(null); if (el.parentNode) el.parentNode.removeChild(el); };
    c.done.then(a => { close(); resolve(a); }, e => { close(); reject(e); });
    router.setModal({ onKey(action) { if (action === 'back') { c.cancel(); close(); resolve(null); } } });
  });
}
