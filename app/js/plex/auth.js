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

export async function getServers(token) {
  return (await resources(token, TV, 0)).filter(isServer);
}

// At sign-in: plex.tv has been seen to list no server for an account that has
// one, so an empty answer is asked for again, also at the address Plex's own
// apps use. → { servers, devices: how many of any kind it lists, odd: not a list }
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
