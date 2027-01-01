// Sign in with a plex.tv/link code (or by scanning the QR code with a phone),
// then pick a server.
import qrcode from '../vendor/qrcode.js';
import { h, setText } from '../util/dom.js';
import { createPin, checkPin, authAppUrl, getUser, findServers, connect, serverAt } from '../plex/auth.js';
import { signIn, useServer, session } from '../session.js';
import * as router from '../router.js';
import { error, log } from '../util/log.js';
import { showMenu, showPrompt } from '../ui/menu.js';
import { useAmbience } from '../ui/backdrop.js';

// A server plex.tv lists, but none of its addresses answered: which were tried,
// and what can be done. e: connect's error. other: signs in with another account.
export function cantReach(e, { token, servers, again, onDone, other, onLeave = () => {} }) {
  const tried = e.tried || [];
  const ask = () => showMenu({
    title: e.message, onBack: onLeave,
    subtitle: tried.length ? 'Tried from this TV:\n' + tried.slice(0, 5).map(t => t.at + '  ·  ' + t.why).join('\n') + (tried.length > 5 ? '\nand ' + (tried.length - 5) + ' more' : '')
      : 'plex.tv gave no address for it.',
    items: [
      { label: 'Try again', run: again },
      { label: 'Type the server\'s address…', run: () => askAddress({ token, servers, onDone, onCancel: ask }) },
      other && { label: 'Sign in with another account', run: other },
    ].filter(Boolean),
  });
  ask();
}

// On the TV or a phone; asked again, with what was typed, until it works.
// alive: whether whoever asked is still there.
async function askAddress({ token, servers, onDone, onCancel, onTry = () => {}, alive = () => true, title = 'Address of your Plex server', value = '' }) {
  const text = await showPrompt({ title, value, placeholder: '192.168.1.10', phone: true });
  if (!alive()) return;
  if (!text) { onCancel(); return; }
  onTry(text);
  try {
    const { uri, resource } = await serverAt(text, token, servers);
    if (!alive()) return;
    useServer(resource, uri);
    onDone();
  } catch (e) {
    if (alive()) askAddress({ token, servers, onDone, onCancel, onTry, alive, title: e.message, value: text });
  }
}

export function LoginScreen({ onDone }) {
  const el = h('div', 'screen login');
  const ambience = useAmbience({ topLeft: '3a1a0a', topRight: '161922', bottomLeft: '1b1f2b', bottomRight: '2a140a' });
  const left = h('div', 'login-art', el);
  const art = h('img', '', left);
  art.src = 'img/velox-mark.png';
  const panel = h('div', 'login-panel', el);
  h('h1', 'login-title', panel).textContent = 'Sign in to Plex';
  const steps = h('ol', 'login-steps', panel);
  h('li', '', steps).innerHTML = 'On your phone or computer, go to <b>plex.tv/link</b>';
  h('li', '', steps).textContent = 'Enter this code:';
  const code = h('div', 'login-code', panel);
  const qrWrap = h('div', 'login-qr', panel);
  const qrBox = h('div', 'login-qr-box', qrWrap);
  h('div', 'login-qr-label', qrWrap).textContent = 'or scan to sign in';
  const status = h('div', 'login-status', panel);

  let timer = 0;
  let alive = true;
  let retry = null;       // no server found: OK asks what to do
  let signedToken = null; // set once the PIN is claimed; OK then retries connecting

  async function start() {
    clearTimeout(timer);
    try {
      setText(status, '');
      const pin = await createPin();
      if (!alive) return;
      setText(code, pin.code);
      const qr = qrcode(0, 'M');
      qr.addData(authAppUrl(pin.code));
      qr.make();
      qrBox.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
      const expires = Date.now() + (pin.expiresIn || 900) * 1000 - 5000;
      const poll = async () => {
        if (!alive) return;
        if (Date.now() > expires) { start(); return; }
        let token = null;
        try {
          token = await checkPin(pin.id);
        } catch (e) {
          error('pin poll failed', e);
        }
        if (token) {
          // The PIN is used up now: stop polling, and on failure say why.
          signedToken = token;
          finish(token).catch(failed);
          return;
        }
        timer = setTimeout(poll, 2000);
      };
      timer = setTimeout(poll, 2000);
    } catch (e) {
      error('createPin failed', e);
      setText(status, 'Can\'t reach plex.tv. Retrying…');
      timer = setTimeout(start, 4000);
    }
  }

  function failed(e) {
    error('sign-in failed', e);
    setText(status, (e && e.message || 'Sign-in failed') + '. Press OK to try again.');
  }

  function otherAccount() { signedToken = null; retry = null; start(); }

  // Which account it is and what plex.tv said, so it can be told why.
  function noServers(devices, odd) {
    const who = session.user && session.user.title;
    const found = odd ? 'plex.tv gave an answer Velox doesn\'t understand.'
      : 'plex.tv lists ' + (devices ? devices + (devices === 1 ? ' device' : ' devices') + ' for this account, but no server.' : 'nothing at all for this account.');
    setText(status, 'No Plex server found. Press OK for what you can do.');
    const ask = () => showMenu({
      title: 'No Plex server found', subtitle: (who ? 'You\'re signed in as ' + who + '. ' : '') + found + ' Is it the account your server is signed in to?',
      items: [
        { label: 'Look again', run: () => finish(signedToken).catch(failed) },
        { label: 'Type the server\'s address…', run: () => typeAddress() },
        { label: 'Sign in with another account', run: otherAccount },
      ],
    });
    retry = ask;
    ask();
  }

  const typeAddress = () => askAddress({ token: signedToken, onDone, onCancel: () => retry(), alive: () => alive,
    onTry: text => setText(status, 'Trying ' + text + '…') });

  async function finish(token) {
    retry = null;
    setText(status, 'Signed in. Finding your servers…');
    const user = await getUser(token);
    signIn(token, user);
    log('signed in as', session.user.title);
    const { servers, devices, odd } = await findServers(token);
    if (!alive) return;
    if (!servers.length) {
      noServers(devices, odd);
      return;
    }
    if (servers.length === 1) {
      setText(status, 'Connecting to ' + servers[0].name + '…');
      let uri;
      try { uri = await connect(servers[0]); } catch (e) {
        if (!alive) return;
        error('server not reached', e);
        setText(status, e.message + '. Press OK for what you can do.');
        retry = () => cantReach(e, { token, servers, again: () => finish(token).catch(failed), onDone, other: otherAccount });
        retry();
        return;
      }
      if (!alive) return;
      useServer(servers[0], uri);
      onDone();
      return;
    }
    router.replace(ServerPicker({ servers, onDone }));
  }

  start();

  return {
    el,
    name: 'login',
    onShow() { ambience.restore(); },
    onKey(action) {
      if (action === 'enter') {
        if (retry) retry();
        else if (signedToken) finish(signedToken).catch(failed);
        else start();
        return true;
      }
      return false;
    },
    destroy() {
      alive = false;
      clearTimeout(timer);
    },
  };
}

export function ServerPicker({ servers, onDone }) {
  const el = h('div', 'screen picker');
  const ambience = useAmbience();
  h('h1', 'picker-title', el).textContent = 'Choose a server';
  const list = h('div', 'picker-list', el);
  const status = h('div', 'login-status', el);
  const buttons = servers.map(s => {
    const b = h('div', 'btn btn-wide', list);
    h('span', '', b).textContent = s.name;
    h('small', '', b).textContent = s.owned ? 'Your server' : 'Shared by ' + (s.sourceTitle || 'a friend');
    return b;
  });
  let index = 0;
  const render = () => buttons.forEach((b, i) => b.classList.toggle('focus', i === index));
  render();

  return {
    el,
    name: 'picker',
    onShow() { ambience.restore(); },
    onKey(action) {
      if (action === 'up' || action === 'down') {
        index = Math.max(0, Math.min(servers.length - 1, index + (action === 'down' ? 1 : -1)));
        render();
        return true;
      }
      if (action === 'enter') {
        const s = servers[index];
        setText(status, 'Connecting to ' + s.name + '…');
        const go = () => connect(s).then(uri => { useServer(s, uri); onDone(); }, e => {
          setText(status, e.message);
          if (el.parentNode) cantReach(e, { token: session.token, servers, again: go, onDone });
        });
        go();
        return true;
      }
      return false;
    },
  };
}
