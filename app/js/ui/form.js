// Several things to fill in at once (Settings → File shares): the fields on the
// left, one after the other with the TV's keyboard, and on the right one code
// for a page where a phone fills in all of them (service/phone.js). The form
// stays while submit tries what was given, and says what was wrong, on the TV
// and on the phone's page alike, so nothing has to be scanned or typed again.
import { h, setText, toggleClass } from '../util/dom.js';
import * as router from '../router.js';
import { roundStep } from '../input.js';
import { openPhoneForm } from './phonetext.js';
import { warn } from '../util/log.js';

const IME_DONE = 65376;
const IME_CANCEL = 65385;

// fields: [{ key, label, value?, placeholder?, secret?, kept? }]
//   secret: hidden, and never sent to the phone's page; kept: there is one
//   already, which an empty field leaves as it is.
// submit(values): resolves when it's done (the form closes), or rejects with
// what to say. Resolves to submit's result, or null when left with Back.
export function showForm({ title, fields, button = 'Save', submit }) {
  return new Promise(resolve => {
    const el = h('div', 'menu-overlay', document.body);
    const box = h('div', 'menu-box form-box', el);
    h('div', 'menu-title', box).textContent = title;
    const cols = h('div', 'form-cols', box);
    const left = h('div', 'form-fields', cols);
    const inputs = fields.map(f => {
      const wrap = h('div', 'form-field', left);
      h('div', 'form-label', wrap).textContent = f.label;
      const input = h('input', 'prompt-input', wrap);
      input.type = f.secret ? 'password' : 'text';
      input.autocomplete = 'off';
      input.value = f.value || '';
      input.placeholder = f.kept ? 'Unchanged' : f.placeholder || '';
      input.addEventListener('keydown', e => {
        if (e.keyCode === IME_DONE) { stopTyping(); move(1); } else if (e.keyCode === IME_CANCEL) stopTyping();
      });
      return { wrap, input };
    });
    const go = h('div', 'btn form-go', left);
    go.textContent = button;
    const note = h('div', 'form-note', left);
    const side = h('div', 'form-side', cols);
    h('div', 'prompt-qr-label', side).textContent = 'Or fill it in on your phone';
    const qr = h('div', 'form-qr', side);
    const where = h('div', 'prompt-qr-url', side);
    const sideNote = h('div', 'prompt-qr-note', side);
    where.textContent = 'Getting the page ready…';

    let at = 0;
    let typing = false;
    let busy = false;
    let done = false;
    let page = null;

    const render = () => {
      inputs.forEach((x, i) => toggleClass(x.wrap, 'focus', i === at));
      toggleClass(go, 'focus', at === inputs.length);
      toggleClass(box, 'typing', typing); // up, clear of the TV's keyboard
    };
    const move = dir => { at = roundStep(at, inputs.length + 1, dir); render(); };
    function stopTyping() {
      typing = false;
      if (inputs[at]) inputs[at].input.blur();
      render();
    }
    function finish(v) {
      if (done) return;
      done = true;
      if (typing) stopTyping();
      if (page) page.close();
      router.setModal(null);
      if (el.parentNode) el.parentNode.removeChild(el);
      resolve(v);
    }
    const values = () => {
      const out = {};
      fields.forEach((f, i) => { out[f.key] = f.secret ? inputs[i].input.value : inputs[i].input.value.trim(); });
      return out;
    };
    async function send() {
      if (busy) return;
      busy = true;
      if (typing) stopTyping();
      at = inputs.length;
      render();
      toggleClass(note, 'bad', false);
      setText(note, 'Trying it…');
      try {
        const v = await submit(values());
        busy = false;
        finish(v === undefined ? true : v);
      } catch (e) {
        busy = false;
        if (done) return;
        const why = String(e && e.message || e);
        toggleClass(note, 'bad', true);
        setText(note, why);
        const now = values();
        if (page) page.again(why, fields.map(f => Object.assign({}, f, { value: now[f.key], kept: f.kept || (f.secret && !!now[f.key]) })));
      }
    }
    // From the phone; an empty secret leaves what's in the TV's field.
    function arrived(got) {
      if (busy || done) return;
      fields.forEach((f, i) => { if (got[f.key] != null && !(f.secret && !got[f.key])) inputs[i].input.value = got[f.key]; });
      send();
    }

    openPhoneForm({ title, fields, onValues: arrived }).then(p => {
      if (done) { p.close(); return; }
      page = p;
      qr.innerHTML = p.svg;
      qr.classList.add('ready');
      setText(where, p.url.replace(/^http:\/\//, ''));
      setText(sideNote, 'Everything on one page. Scan the code, or open the address in a browser on the same network as the TV.');
    }, e => {
      warn('phone form unavailable:', e && e.message);
      side.style.display = 'none';
    });

    router.setModal({
      onKey(action) {
        if (busy) { if (action === 'back') finish(null); return; }
        if (action === 'back') { if (typing) stopTyping(); else finish(null); return; }
        if (action === 'up' || action === 'down') { if (typing) stopTyping(); move(action === 'up' ? -1 : 1); return; }
        if (action !== 'enter') return;
        if (at === inputs.length) send();
        else if (typing) { stopTyping(); move(1); } else { typing = true; render(); inputs[at].input.focus(); }
      },
    });
    render();
  });
}
