// plex.tv sign-in (PIN / plex.tv/link) and server discovery.
import { request, clientId, PRODUCT, query } from './client.js';
import { log, warn } from '../util/log.js';

const TV = 'https://plex.tv/api/v2';

export async function createPin() {
  // Non-strong PINs are the 4-character codes plex.tv/link accepts.
  return request(TV + '/pins', { method: 'POST', params: { strong: 'false' } });
}

export async function checkPin(id) {
  const pin = await request(TV + '/pins/' + id);
  return pin.authToken || null;
}

// Link that signs this device in from a phone, encoded in the login QR code.
export function authAppUrl(code) {
  return 'https://app.plex.tv/auth#?' + query({
    clientID: clientId,
    code,
    'context[device][product]': PRODUCT,
  });
}

export async function getUser(token) {
  return request(TV + '/user', { token });
}

// Plex Home: the account's users, and switching to one (its PIN when it has
// one). The switch answers with that user, including its own authToken.
export async function homeUsers(token) {
  const json = await request(TV + '/home/users', { token });
  return json.users || [];
}

export function switchHomeUser(token, uuid, pin) {
  return request(TV + '/home/users/' + uuid + '/switch', { method: 'POST', token, params: pin ? { pin } : undefined });
}

const isServer = r => (r.provides || '').indexOf('server') !== -1;
const resources = (token, base, ipv6) => request(base + '/resources', { token, params: { includeHttps: 1, includeRelay: 1, includeIPv6: ipv6 } });

// plex.tv's older lists, in XML, in the newer one's shape. Asked when that one
// has no server: some accounts get none from it, though they have one.
const OLDER = ['/resources?includeHttps=1&includeRelay=1', '/servers'];
export function fromXml(text) {
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const yes = (e, name) => /^(1|true)$/.test(e.getAttribute(name) || '');
  const made = e => {
    const of = name => e.getAttribute(name) || undefined;
    return { name: of('name'), accessToken: of('accessToken'), owned: yes(e, 'owned'), sourceTitle: of('sourceTitle') };
  };
  const devices = [...doc.querySelectorAll('Device')].map(e => Object.assign(made(e), {
    provides: e.getAttribute('provides') || '', clientIdentifier: e.getAttribute('clientIdentifier'), httpsRequired: yes(e, 'httpsRequired'),
    connections: [...e.querySelectorAll('Connection')].map(c => ({ address: c.getAttribute('address'), port: c.getAttribute('port'), uri: c.getAttribute('uri'), local: yes(c, 'local'), relay: yes(c, 'relay') })),
  }));
  const servers = [...doc.querySelectorAll('Server')].map(e => {
    const at = (address, port, local, scheme) => ({ address, port, uri: scheme + '://' + address + ':' + port, local, relay: false });
    const away = e.getAttribute('address');
    return Object.assign(made(e), {
      provides: 'server', clientIdentifier: e.getAttribute('machineIdentifier'),
      connections: (e.getAttribute('localAddresses') || '').split(',').filter(Boolean).map(a => at(a.trim(), '32400', true, 'http'))
        .concat(away ? [at(away, e.getAttribute('port') || '32400', false, e.getAttribute('scheme') || 'http')] : []),
    });
  });
  return devices.concat(servers).filter(r => isServer(r) && r.clientIdentifier && r.accessToken);
}
async function olderServers(token) {
  for (const path of OLDER) {
    try {
      const res = await request('https://plex.tv/api' + path, { token, raw: true, headers: { Accept: 'application/xml' } });
      const servers = fromXml(await res.text());
      log('older server list', path.split('?')[0] + ':', servers.length);
      if (servers.length) return servers;
    } catch (e) { warn('older server list failed', path.split('?')[0], e.message); }
  }
  return [];
}

export async function getServers(token) {
  const list = await resources(token, TV, 0);
  const servers = Array.isArray(list) ? list.filter(isServer) : [];
  return servers.length ? servers : olderServers(token);
}

// At sign-in: plex.tv has been seen to list no server for an account that has
// one, so then the older lists are asked, and the address Plex's own apps use. → { servers, devices: how many of any kind it lists, odd: not a list }
const TRIES = [[TV, 0, 0], ['https://clients.plex.tv/api/v2', 1, 1500], [TV, 1, 3000]];
export async function findServers(token) {
  let failed = null, devices = 0, odd = false, answered = false;
  for (const [base, ipv6, wait] of TRIES) {
    if (wait) await new Promise(r => setTimeout(r, wait));
    try {
      const list = await resources(token, base, ipv6);
      answered = true;
      odd = !Array.isArray(list);
      if (odd) { warn('server list: not a list but', typeof list, Object.keys(list || {}).join(',')); continue; }
      const servers = list.filter(isServer);
      if (servers.length) return { servers, devices: list.length, odd };
      devices = Math.max(devices, list.length);
      warn('server list: none among', list.length, 'devices:', list.map(r => r.provides || '-').join(' '));
    } catch (e) {
      if (e.status === 401) throw e;
      warn('server list failed', e.message);
      failed = e;
    }
    if (base === TV && !ipv6) {
      const servers = await olderServers(token);
      if (servers.length) return { servers, devices: servers.length, odd: false };
    }
  }
  if (!answered) throw failed;
  return { servers: [], devices, odd };
}

function probe(uri, token, timeout) {
  const started = Date.now();
  return request(uri + '/identity', { token, timeout }).then(() => ({ uri, ms: Date.now() - started }));
}

// Plain HTTP on the LAN is the fastest path on a TV CPU (no TLS), so try that
// first, then the plex.direct HTTPS URLs, then remote, then relay.
export function candidateUris(resource) {
  const conns = resource.connections || [];
  const local = conns.filter(c => c.local && !c.relay);
  const remote = conns.filter(c => !c.local && !c.relay);
  const relay = conns.filter(c => c.relay);
  const tiers = [];
  if (resource.httpsRequired !== true) {
    tiers.push(local.map(c => 'http://' + c.address + ':' + c.port));
  }
  tiers.push(local.map(c => c.uri));
  tiers.push(remote.map(c => c.uri));
  tiers.push(relay.map(c => c.uri));
  return tiers.filter(t => t.length);
}

function firstSuccess(promises) {
  return new Promise((resolve, reject) => {
    let pending = promises.length;
    if (!pending) reject(new Error('no candidates'));
    promises.forEach(p => p.then(resolve, () => { if (--pending === 0) reject(new Error('all failed')); }));
  });
}

export async function connect(resource) {
  const token = resource.accessToken;
  for (const tier of candidateUris(resource)) {
    try {
      const hit = await firstSuccess(tier.map(uri => probe(uri, token, 4000)));
      log('connected to', resource.name, 'via', hit.uri, hit.ms + 'ms');
      return hit.uri;
    } catch (e) {
      warn('connection tier failed', tier.join(', '));
    }
  }
  throw new Error('Could not reach ' + resource.name);
}

// A server by the address typed in, for when plex.tv doesn't list it: the
// account's own sign-in goes there, once it's known to be a Plex server.
// → { uri, resource } as connect's and useServer's; throws what to say.
export async function serverAt(text, token) {
  const m = /^\s*(?:(https?):\/\/)?(\[[0-9a-f:]+\]|[^\s\/:?#@]+)(?::(\d{1,5}))?(?:[\/?#]\S*)?\s*$/i.exec(text || '');
  if (!m) throw new Error('That isn\'t an address');
  const scheme = (m[1] || '').toLowerCase();
  const uris = (scheme ? [scheme] : ['http', 'https']).map(s => s + '://' + m[2] + ':' + (m[3] || '32400'));
  if (scheme && !m[3]) uris.push(scheme + '://' + m[2]); // behind a web server
  let hit;
  try {
    hit = await firstSuccess(uris.map(async uri => {
      const id = ((await request(uri + '/identity', { timeout: 6000 })).MediaContainer || {}).machineIdentifier;
      if (!id) throw new Error('not Plex');
      return { uri, id };
    }));
  } catch (e) { throw new Error('No Plex server at ' + m[2]); }
  let root;
  try {
    root = (await request(hit.uri + '/', { token, timeout: 8000 })).MediaContainer || {};
  } catch (e) {
    throw new Error(e.status === 401 || e.status === 403 ? 'That server refused this account' : 'The server stopped answering');
  }
  log('server by its address:', hit.uri);
  return { uri: hit.uri, resource: { name: root.friendlyName || m[2], clientIdentifier: hit.id, accessToken: token, typed: true } };
}
