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

// The page's address ends in a film's or show's name, one easy word to type: a new one each time, so an
// old page or someone else on the network doesn't happen on this prompt (the
// service closes the page after a few wrong ones).
const WORDS = ('airplane aladdin alien aliens amadeus amelie arrival atlantis avatar babe babylon bambi barbie batman beetlejuice bewitched blacula blade bluey '
  + 'bonanza bones borat brazil bridgerton bullitt cabaret cars casablanca casino castle charade cheers chernobyl chicago chinatown clueless coco columbo '
  + 'conclave coneheads congo contact coraline creed cujo dallas daredevil dexter dinosaurs dracula drive dumbo dune dynasty elvis encanto enchanted '
  + 'eraserhead evita fallout fame fargo firefly flashdance flipper footloose frankenstein frasier friends frozen futurama gandhi ghost ghostbusters gilda '
  + 'gladiator godzilla goldfinger goodfellas gravity grease gremlins hacks hairspray halloween hamilton hamlet hannibal heat hercules heroes homeland hook '
  + 'house inception insomnia interstellar jaws jumanji juno kojak labyrinth lassie laura leon lilo logan looper lost luca lucifer luther macgyver '
  + 'madagascar magnolia magnum mallrats manhattan maniac mash matilda matlock maverick megalopolis memento merlin metropolis minions misery moana moon '
  + 'moonlight moonraker moonstruck mulan munich narcos nashville network nikita nope nosferatu notorious octopussy oklahoma oppenheimer outlander ozark '
  + 'paddington parasite patton persepolis philadelphia pinocchio platoon poltergeist predator psycho rambo rango ratatouille rawhide reacher rebecca '
  + 'riverdale robocop rocky roma roots roseanne rushmore sabrina scandal scarface scream scrubs seinfeld selma serpico severance shaft shameless shane '
  + 'sherlock shogun shrek sicario sideways signs simpsons skyfall smallville soul spaceballs spartacus speed spellbound splash stargate succession '
  + 'superbad superman supernatural survivor suspiria taxi thunderball titanic tombstone tootsie traffic tremors tron troy twilight twister unforgiven '
  + 'utopia vertigo vikings vinyl volver watchmen wednesday weeds westworld whiplash wicked wings xena yellowstone yentl zelig zodiac zoolander zootopia '
  + 'zorro zulu').split(' ');
let lastWord = '';
function newToken() {
  const n = new Uint32Array(1);
  let word;
  do { crypto.getRandomValues(n); word = WORDS[n[0] % WORDS.length]; } while (word === lastWord);
  lastWord = word;
  return word;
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

// Opens the page for one prompt (below) or form.
async function openPage(what) {
  await startService();
  const token = newToken();
  const got = await post('/open', Object.assign({ token }, what));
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
  return { token, url, svg: qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true }) };
}

// One page for a whole form (ui/form.js). onValues({ key: text }) each time it's
// sent; again(note, fields) has the page ask once more, saying why.
export async function openPhoneForm({ title, fields, onValues }) {
  // A secret never goes to the page, only that there is one.
  const plain = list => list.map(f => ({ key: f.key, label: f.label, placeholder: f.placeholder, secret: f.secret, kept: f.kept, value: f.secret ? '' : f.value }));
  const page = await openPage({ title, fields: plain(fields) });
  let closed = false;
  let misses = 0;
  const poll = async () => {
    if (closed) return;
    try {
      const res = await fetch(LOCAL + '/poll?t=' + page.token);
      if (closed || res.status === 404) return;
      const json = await res.json();
      misses = 0;
      if (json.values) { onValues(json.values); return; } // on again after again()
      poll();
    } catch (e) {
      if (closed || ++misses > 5) { if (!closed) warn('phone form: lost the service:', e.message); return; }
      setTimeout(poll, 1500);
    }
  };
  poll();
  let sent = Promise.resolve();
  return {
    url: page.url,
    svg: page.svg,
    again(note, list) {
      sent = post('/again?t=' + page.token, { note, fields: plain(list) }).then(poll, e => warn('phone form:', e.message));
      return sent;
    },
    close() {
      if (closed) return;
      closed = true;
      post('/close?t=' + page.token).catch(() => {});
    },
  };
}

// Opens the page for one prompt. Resolves to { url, svg, sent, close }:
// sent resolves with the text once it arrives (never after close()).
// value: what the field starts with (left out for keys). Rejects when the
// service won't start or the TV has no address on a network.
export async function openPhoneText({ title, placeholder = '', value = '' }) {
  const { token, url, svg } = await openPage({ title, placeholder, value });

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
    svg,
    sent,
    close() {
      if (closed) return;
      closed = true;
      post('/close?t=' + token).catch(() => {});
    },
  };
}
