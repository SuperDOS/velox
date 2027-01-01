// Plex Home users: listing them and switching between them, shared by
// Settings → Account → User and the "Who's watching?" screen.
import { session, signIn, useServer, forgetRows } from './session.js';
import { getServers, connect, serverAt, homeUsers, switchHomeUser } from './plex/auth.js';
import * as store from './util/store.js';

// The Home is listed with the token the account signed in with (a managed
// user's own token can't see the Home).
export function homeToken() {
  return store.get('homeToken') || session.token;
}

// The last list seen, so the start screen can show at once.
export function cachedHomeUsers() {
  return store.get('homeUsers') || [];
}

export async function loadHomeUsers() {
  const token = homeToken();
  const users = await homeUsers(token);
  if (token === homeToken()) store.set('homeUsers', users.map(u => ({ uuid: u.uuid, title: u.title, thumb: u.thumb, protected: !!u.protected, admin: !!u.admin, restricted: !!u.restricted })));
  return users;
}

// The users for "Who's watching?": in Plex's order while they all fit on the
// screen (avatars stay where people know them), else the most recently used
// on this TV first, then the rest in Plex's order.
export const USERS_THAT_FIT = 6;
export function byRecentUse(users) {
  if (users.length <= USERS_THAT_FIT) return users;
  const recent = recentUsers();
  const first = recent.map(id => users.find(u => u.uuid === id)).filter(Boolean);
  return first.concat(users.filter(u => first.indexOf(u) < 0));
}

// uuids, the signed-in user first, then the ones before them.
function recentUsers() {
  const me = session.user && session.user.uuid;
  const saved = store.get('recentUsers') || [];
  return me ? [me].concat(saved.filter(id => id !== me)) : saved;
}

// Becomes that user (pin when they have one) on the same server if they can
// reach it, else their first. Throws with .status 401/403 on a wrong PIN.
export async function switchToUser(u, pin) {
  const previous = session.token;
  const token = homeToken();
  const user = await switchHomeUser(token, u.uuid, pin);
  // The new user's servers first: nothing changes if this fails.
  const servers = await getServers(user.authToken);
  const listed = servers.find(r => session.server && r.clientIdentifier === session.server.id);
  const at = session.server && session.server.typed ? await serverAt(session.server.uri, user.authToken, servers).catch(e => { if (!listed) throw e; return null; }) : null;
  const resource = at ? at.resource : listed || servers[0];
  if (!resource) throw new Error('No servers for ' + u.title);
  const uri = at ? at.uri : await connect(resource);
  if (session.token !== previous) throw new Error('The active Plex session changed');
  store.set('homeToken', token);
  store.set('recentUsers', [u.uuid].concat(recentUsers().filter(id => id !== u.uuid)));
  signIn(user.authToken, { ...user, title: user.title || u.title, thumb: user.thumb || u.thumb, uuid: user.uuid || u.uuid });
  useServer(resource, uri);
  forgetRows();
}

// Whether the signed-in user is the Home's admin. Everyone is, without a
// Plex Home of more than one user. Non-admins (Settings and Fix match) can't
// sign out, change server, stop "Who's watching?", or change matches.
export function isAdmin() {
  const users = cachedHomeUsers();
  if (users.length < 2) return true;
  const me = users.find(u => session.user && u.uuid === session.user.uuid);
  return !me || me.admin;
}
