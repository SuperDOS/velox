// Who is signed in and which server we're talking to. Persisted so a restart
// goes straight to the home screen.
import * as store from './util/store.js';
import { Server } from './plex/server.js';
import { getServers, connect, serverAt } from './plex/auth.js';
import { log } from './util/log.js';
import { clearPreview } from './platform/preview.js';

export const session = {
  token: store.get('token'),
  user: store.get('user'),
  server: null,
};

const saved = store.get('server');
if (saved) session.server = Object.assign(new Server(saved), { typed: !!saved.typed });

// Servers other people share with you, browsed beside your own (plex/shared.js
// connects them). Kept so a restart shows their tiles before they're reached.
session.shared = (store.get('sharedServers') || []).map(s => new Server(s));
// Every shared server seen this run: one turned off or not reached since
// still answers for its own tiles (still on screen, or cached), so they are
// never taken for your own server's titles with the same ratingKey.
const seen = new Map(session.shared.map(s => [s.id, s]));

// The server an item (a title, a hub, a version) came from: Server.get marks
// what it returns with its id. Unmarked things are your own server's. One
// never seen gets a stand-in that reaches nothing.
export function serverOf(x) {
  const id = x && x.$srv;
  if (!id || !session.server || id === session.server.id) return session.server;
  let s = session.shared.find(s => s.id === id) || seen.get(id);
  if (!s) { s = new Server({ uri: 'http://127.0.0.1:9', token: '', name: 'Unavailable', id }); seen.set(id, s); }
  return s;
}

// Is it from a server someone shared with you (so owner-only actions are out)?
export const isShared = x => serverOf(x) !== session.server;

export function setShared(list) {
  session.shared = list;
  list.forEach(s => seen.set(s.id, s));
  store.set('sharedServers', list.length ? list.map(s => s.info()) : undefined);
}

// What one user saw mustn't show for the next (a kid's account after the
// admin's): caches kept in memory register here and are emptied on sign-in.
const forgetters = [];
export function onUserChange(fn) { forgetters.push(fn); }

export function signIn(token, user) {
  session.token = token;
  session.user = { title: user.title || user.username, username: user.username, thumb: user.thumb, uuid: user.uuid };
  store.set('token', token);
  store.set('user', session.user);
  seen.clear();
  setShared([]); // each user has their own shares
  forgetters.forEach(fn => fn());
}

// What was saved by the old server's numbers (they mean other things on the
// next): pins and Start on are marked with it, filters and kept rows go.
function leaveServer(old) {
  store.keys('shelves:').forEach(k => {
    const list = store.get(k);
    if (Array.isArray(list)) store.set(k, list.map(s => (s.srv ? s : Object.assign({}, s, { srv: old }))));
  });
  const start = store.get('pref:startupSection');
  if (start && typeof start === 'object' && !start.srv) store.set('pref:startupSection', Object.assign({}, start, { srv: old }));
  store.keys('filters:').forEach(k => store.set(k, undefined));
  forgetRows();
  forgetters.forEach(fn => fn());
}

export function useServer(resource, uri) {
  const before = (session.server || store.get('server') || {}).id;
  if (before && before !== resource.clientIdentifier) leaveServer(before);
  // typed: by an address typed in, as plex.tv doesn't list it.
  session.server = Object.assign(new Server({ uri, token: resource.accessToken, name: resource.name, id: resource.clientIdentifier }), { typed: !!resource.typed });
  store.set('server', { uri, token: resource.accessToken, name: resource.name, id: resource.clientIdentifier, typed: resource.typed || undefined });
}

export function signOut() {
  session.token = null;
  session.user = null;
  session.server = null;
  session.shared = [];
  seen.clear();
  store.set('sharedServers', undefined);
  store.set('token', undefined);
  store.set('user', undefined);
  store.set('server', undefined);
  forgetRows();
  store.set('homeToken', undefined);
  store.keys('trakt:').forEach(k => store.set(k, undefined));
  clearPreview(); // the TV's home bar, and what its service keeps
}

// Rows kept to show at once (Home's and each library's): never another user's.
export function forgetRows() {
  store.set('homeCache', undefined);
  store.set('homeSharedSections', undefined);
  store.keys('libRows:').forEach(k => store.set(k, undefined));
}

// The saved URI can go stale (DHCP, remote vs. home). Re-resolve it from plex.tv.
export async function reconnect() {
  const { token, server } = session;
  const servers = await getServers(token);
  const current = server && servers.find(s => s.clientIdentifier === server.id);
  // Typed in because plex.tv's addresses didn't work (or it has none): that one first.
  const at = server && server.typed ? await serverAt(server.uri, token, servers).catch(e => { if (!current) throw e; return null; }) : null;
  const resource = at ? at.resource : current || servers[0];
  if (!resource) throw new Error('No Plex servers on this account');
  const uri = at ? at.uri : await connect(resource);
  if (session.token !== token || session.server !== server) return;
  useServer(resource, uri);
  log('reconnected', resource.name, uri);
  return session.server;
}
