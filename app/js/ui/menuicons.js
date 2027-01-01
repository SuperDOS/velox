// The icons of the libraries and the pinned collections and playlists in
// Home's top bar, chosen one by one: Settings → Home → Menu icons, holding OK
// on one in the bar, or a pinned one's own menu. The bar shows names, with an
// icon before the ones that were given one; the left menu (ui/sidemenu.js) has
// one for each. Saved on this TV, per user.
import * as store from '../util/store.js';
import { session } from '../session.js';
import { touchTopBar } from '../util/topbar.js';
import { showMenu } from './menu.js';
import { menuPlace, sideMenu } from './sidemenu.js';
import * as icons from './icons.js';

const line = d => '<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + d + '</g></svg>';
const dot = (x, y, r = 1) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="currentColor" stroke="none"/>';
const CLOUD = 'M7 14.5a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 7.6a3.5 3.5 0 0 1 .3 6.9z';

// [id, name, drawing]; the id is what's saved.
export const MENU_ICONS = [
  ['film', 'Film', icons.film],
  ['tv', 'TV', icons.tv],
  ['collection', 'Collection', icons.collection],
  ['playlist', 'Playlist', icons.list],
  ['pin', 'Pin', line('<path d="M9 3.5h6M10 3.5v6l-3.5 4.3h11L14 9.5v-6M12 13.8v6.7"/>')],
  ['popcorn', 'Popcorn', line('<path d="M5.5 10l1.6 10.5h9.8L18.5 10zM10 10l.6 10.5M14 10l-.6 10.5"/><path d="M5.5 10a2.6 2.6 0 0 1 1.8-4.6A3 3 0 0 1 12 4a3 3 0 0 1 4.7 1.4A2.6 2.6 0 0 1 18.5 10"/>')],
  ['ticket', 'Ticket', line('<path d="M3 6.5h18v3.3a2.3 2.3 0 0 0 0 4.4v3.3H3v-3.3a2.3 2.3 0 0 0 0-4.4z"/><path d="M14.5 9v.1M14.5 12v.1M14.5 15v.1" stroke-width="2"/>')],
  ['theatre', 'Theatre', line('<path d="M4 4.5c5 1.7 11 1.7 16 0v7.5c0 4.7-3.6 8-8 8.8C7.6 20 4 16.7 4 12z"/><path d="M7.7 9.7c.8-.8 1.9-.8 2.7 0M13.6 9.7c.8-.8 1.9-.8 2.7 0M8.3 13.7c1.9 2.7 5.5 2.7 7.4 0z"/>')],
  ['clapper', 'Clapperboard', line('<path d="M3.5 10h17v9a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19zM3.5 10l-.7-3.2L19 3.3l.7 3.2zM7.6 5.8l2.6 2.8M12.8 4.7l2.6 2.7"/>')],
  ['star', 'Star', line('<path d="M12 3.3l2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9-5.4 2.9 1.1-6-4.4-4.2 6-.9z"/>')],
  ['heart', 'Heart', line('<path d="M12 20.3C6.5 16.5 3 13.3 3 9.2A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 2.2c0 4.1-3.5 7.3-9 11.1z"/>')],
  ['trophy', 'Trophy', line('<path d="M7.5 3.5h9v6a4.5 4.5 0 0 1-9 0zM7.5 5.5h-4c0 3.5 1.5 5.5 4.3 5.7M16.5 5.5h4c0 3.5-1.5 5.5-4.3 5.7M12 14v3.5M8 20.5c0-2 1.5-3 4-3s4 1 4 3z"/>')],
  ['crown', 'Crown', line('<path d="M4 17.5L2.8 7.5l5 3.8L12 5l4.2 6.3 5-3.8L20 17.5zM4.5 20.5h15"/>')],
  ['flame', 'Flame', line('<path d="M12.5 2.8c.6 4-5.7 6.2-5.7 11.7a5.7 5.7 0 0 0 11.4 0c0-2.6-1.3-4.5-2.5-5.7-.2 1.5-.8 2.4-1.7 2.9.6-3.2.2-6.5-1.5-8.9z"/><path d="M12.3 20.2c-1.5 0-2.6-1.1-2.6-2.6 0-1.6 1.5-2.3 2.3-3.7 1.5 1.2 2.8 2.2 2.8 3.9a2.4 2.4 0 0 1-2.5 2.4z"/>')],
  ['bolt', 'Lightning', line('<path d="M13.5 2.8L5 13.5h6L10.5 21.2 19 10.5h-6z"/>')],
  ['sparkles', 'Sparkles', icons.sparkles],
  ['magic', 'Magic', line('<path d="M4 17.8L14.8 7l2.2 2.2L6.2 20zM12.6 9.2l2.2 2.2M8.5 3v3.6M6.7 4.8h3.6M19.5 13v3.6M17.7 14.8h3.6M19 3.2v2.6M17.7 4.5h2.6"/>')],
  ['night', 'Night', line('<path d="M19.5 14.7A8.3 8.3 0 1 1 10 4a6.7 6.7 0 0 0 9.5 10.7z"/><path d="M16.5 3.5v3.6M14.7 5.3h3.6M20.5 9v.1" />')],
  ['sun', 'Sun', line('<circle cx="12" cy="12" r="4"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>')],
  ['rain', 'Rain', line('<path d="' + CLOUD + '"/><path d="M8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3"/>')],
  ['snow', 'Snowflake', line('<path d="M12 2.8v18.4M4 7.4l16 9.2M20 7.4L4 16.6M9.7 4.3L12 6.5l2.3-2.2M9.7 19.7l2.3-2.2 2.3 2.2M4.2 10.7l3-.9-.7-3.1M19.8 13.3l-3 .9.7 3.1M19.8 10.7l-3-.9.7-3.1M4.2 13.3l3 .9-.7 3.1"/>')],
  ['gift', 'Gift', line('<path d="M3.5 8h17v4h-17zM5 12v8.5h14V12M12 8v12.5M12 8C10.5 4.5 9 3.3 7.6 3.7 5.7 4.3 6.5 7.5 12 8zM12 8c1.5-3.5 3-4.7 4.4-4.3C18.3 4.3 17.5 7.5 12 8z"/>')],
  ['tree', 'Christmas tree', line('<path d="M12 2.8L7.5 8.5h2L5.7 13h2.2L4 18h16l-3.9-5h2.2l-3.8-4.5h2zM12 18v3.2"/>')],
  ['leaf', 'Leaf', line('<path d="M5.5 18.5C2.5 10 9 4 20.5 4c.5 11.5-6 18-15 14.5zM3.5 20.5C6.5 15.5 10 12 15 9.5"/>')],
  ['cake', 'Cake', line('<path d="M4 20.5v-8a1.5 1.5 0 0 1 1.5-1.5h13a1.5 1.5 0 0 1 1.5 1.5v8M2.8 20.5h18.4M4 15.5c1.3 1.4 2.7 1.4 4 0 1.3 1.4 2.7 1.4 4 0 1.3 1.4 2.7 1.4 4 0 1.3 1.4 2.7 1.4 4 0M8 11V8M12 11V8M16 11V8"/><path d="M8 4.7v.2M12 4.7v.2M16 4.7v.2" stroke-width="2.2"/>')],
  ['balloons', 'Balloons', line('<path d="M9 14c-2.8-1.7-4.5-4-4.5-6.5a4.5 4.5 0 0 1 9 0C13.5 10 11.8 12.3 9 14zM15.5 6.2a4 4 0 0 1 4.5 4c0 2.3-1.5 4.4-4 5.9-1.2-.7-2.2-1.6-2.9-2.5M9 14c0 2.5 2.5 3.5 2.5 7M16 16.1c0 2-1.5 2.5-1.5 4.9"/>')],
  ['bear', 'Teddy bear', line('<path d="M6.2 9.2A3 3 0 1 1 9.5 5.3a8 8 0 0 1 5 0 3 3 0 1 1 3.3 3.9 7.3 7.3 0 1 1-11.6 0z"/><ellipse cx="12" cy="15.3" rx="3" ry="2.4"/>' + dot(9.2, 11) + dot(14.8, 11) + dot(12, 14.6))],
  ['family', 'Family', line('<circle cx="8" cy="5.5" r="2.5"/><path d="M3.8 20.5V14A4.2 4.2 0 0 1 8 9.8c2 0 3.3 1.2 4 3M8 20.5V15M12 20.5v-3.3"/><circle cx="16.5" cy="11" r="1.9"/><path d="M13.3 20.5v-2.7a3.2 3.2 0 0 1 6.4 0v2.7M12 12.8l1.8 3.3"/>')],
  ['people', 'Together', icons.people],
  ['comedy', 'Comedy', line('<circle cx="12" cy="12" r="8.8"/><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0zM8 9.7c.6-.9 1.6-.9 2.2 0M13.8 9.7c.6-.9 1.6-.9 2.2 0"/>')],
  ['mystery', 'Mystery', line('<circle cx="10.5" cy="10.5" r="7"/><path d="M15.6 15.6l5.2 5.2M8.6 8.9a2 2 0 1 1 2.9 1.8c-.7.4-1 .8-1 1.4M10.5 14v.1"/>')],
  ['eye', 'Thriller', icons.eye],
  ['spider', 'Creepy', line('<circle cx="12" cy="14" r="3.8"/><circle cx="12" cy="8.7" r="1.7"/><path d="M8.6 12.3L5.3 10.5 4.5 6M8.2 14.5L3 14.5M8.8 16.3L5.5 18l-.8 3.2M15.4 12.3l3.3-1.8.8-4.5M15.8 14.5H21M15.2 16.3l3.3 1.7.8 3.2M12 7V2.8"/>')],
  ['shield', 'Hero', line('<path d="M12 2.8l8 3v5.7c0 4.8-3.2 8-8 9.7-4.8-1.7-8-4.9-8-9.7V5.8z"/><path d="M12.8 7.5L9 12.7h3l-.8 4L15 11.5h-3z"/>')],
  ['travel', 'Travel', line('<path d="M12 2.5c1 0 1.6 1.2 1.6 2.7V9l7.4 4.6v2l-7.4-2.3v4.2l2.3 1.8v1.7L12 20l-3.9 1v-1.7l2.3-1.8v-4.2L3 15.6v-2L10.4 9V5.2c0-1.5.6-2.7 1.6-2.7z"/>')],
  ['car', 'Car', line('<path d="M3 17v-4.5l2-1.5 1.8-4.5a1.8 1.8 0 0 1 1.7-1.2h7a1.8 1.8 0 0 1 1.7 1.2L19 11l2 1.5V17zM5 11h14M4.7 17v2.3h2.6V17M16.7 17v2.3h2.6V17"/><path d="M6.7 14v.1M17.3 14v.1" stroke-width="2.2"/>')],
  ['sea', 'Sea', line('<path d="M11 2.8v12M11 4c4.5 2.5 6.7 6 7 10.8h-7M8.5 6.5C8 10 6.8 12.7 4.5 14.8h4M3 17.5h18l-2 3.2H5.5z"/>')],
  ['mountains', 'Mountains', line('<path d="M2.5 19.5L9 7l4 7.5M11 19.5l5-8.5 5.5 8.5zM2.5 19.5H11M6.7 11.5L9 13l1.9-2.3"/><circle cx="17.5" cy="5.5" r="1.9"/>')],
  ['world', 'World', line('<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18M4.5 7.2h15M4.5 16.8h15"/>')],
  ['paw', 'Animals', line('<path d="M12 12c-2.5 0-5.5 3.3-5.5 5.8 0 1.7 1.2 2.7 2.7 2.7 1.1 0 1.8-.5 2.8-.5s1.7.5 2.8.5c1.5 0 2.7-1 2.7-2.7 0-2.5-3-5.8-5.5-5.8z"/><ellipse cx="4.9" cy="11.5" rx="1.7" ry="2.2"/><ellipse cx="9" cy="6.2" rx="1.8" ry="2.5"/><ellipse cx="15" cy="6.2" rx="1.8" ry="2.5"/><ellipse cx="19.1" cy="11.5" rx="1.7" ry="2.2"/>')],
  ['science', 'Science', line('<ellipse cx="12" cy="12" rx="9.5" ry="3.7"/><ellipse cx="12" cy="12" rx="9.5" ry="3.7" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.7" transform="rotate(120 12 12)"/>' + dot(12, 12, 1.4))],
  ['tech', 'Tech', line('<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.7" y="9.7" width="4.6" height="4.6" rx=".6"/><path d="M9 6V3M12 6V3M15 6V3M9 21v-3M12 21v-3M15 21v-3M6 9H3M6 12H3M6 15H3M21 9h-3M21 12h-3M21 15h-3"/>')],
  ['rocket', 'Sci-fi', line('<path d="M12 2.8c3.2 2.3 4.5 5.5 4.5 9v4h-9v-4c0-3.5 1.3-6.7 4.5-9zM7.5 11.5L4.5 15v3.5l3-1.7M16.5 11.5l3 3.5v3.5l-3-1.7M10 18.5v2M14 18.5v2M12 18.5v3"/><circle cx="12" cy="9.5" r="1.7"/>')],
  ['robot', 'Robot', line('<rect x="5" y="8" width="14" height="11.5" rx="2.5"/><circle cx="12" cy="3.8" r="1"/><path d="M12 8V4.8M9.5 16h5M2.8 12v3.5M21.2 12v3.5"/>' + dot(9, 12.3) + dot(15, 12.3))],
  ['ghost', 'Horror', line('<path d="M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.3-2-2.4 2-2.3-2-2.3 2-2.4-2z"/>' + dot(9.5, 11) + dot(14.5, 11))],
  ['skull', 'Skull', line('<path d="M8 16.5v3.8h8v-3.8c2.2-1.2 3.7-3.4 3.7-6A7.6 7.6 0 0 0 12 3a7.6 7.6 0 0 0-7.7 7.5c0 2.6 1.5 4.8 3.7 6zM10.7 17.7v2.6M13.3 17.7v2.6"/><circle cx="9" cy="11.3" r="1.6"/><circle cx="15" cy="11.3" r="1.6"/>')],
  ['castle', 'Fantasy', line('<path d="M4 20.5V8h2.5v2h2.3V8h2v2h2.4V8h2v2h2.3V8H20v12.5zM10 20.5V17a2 2 0 0 1 4 0v3.5M12 8V3l3.5 1.4L12 5.8"/>')],
  ['sword', 'Adventure', line('<path d="M20.5 3.5l-1 4.5L10 17.5 6.5 14 16 4.5zM5 12.5l6.5 6.5M8 16l-4.5 4.5"/>')],
  ['hat', 'Western', line('<path d="M2.8 14.5c2.5 3.9 15.9 3.9 18.4 0-1 0-2.5.3-3.7.8L16 7.3c-.4-1.8-2.3-2-4-.8-1.7-1.2-3.6-1-4 .8l-1.5 8c-1.2-.5-2.7-.8-3.7-.8zM7 12.6c3 1.2 7 1.2 10 0"/>')],
  ['medal', 'War', line('<path d="M7.5 2.8h9v6.4L12 12 7.5 9.2zM10.5 2.8v8.2M13.5 2.8v8.2"/><circle cx="12" cy="16.6" r="4.6"/><path d="M12 14.4v4.4M9.8 16.6h4.4"/>')],
  ['handcuffs', 'Crime', line('<circle cx="6.8" cy="14.5" r="4.3"/><circle cx="17.2" cy="14.5" r="4.3"/><path d="M8.5 10.5c.6-4.2 6.4-4.2 7 0"/>')],
  ['rings', 'Romance', line('<circle cx="8.8" cy="14.5" r="5.5"/><circle cx="15.2" cy="14.5" r="5.5"/><path d="M8.8 9L6.5 6l1.2-2h2.2l1.2 2z"/>')],
  ['binoculars', 'Documentary', line('<circle cx="6.5" cy="16.3" r="3.7"/><circle cx="17.5" cy="16.3" r="3.7"/><path d="M3.2 14.5L6 5.5h3.5v9M20.8 14.5L18 5.5h-3.5v9M9.5 9.5h5M10.2 15.5h3.6"/>')],
  ['kite', 'Kids', line('<path d="M12 2.8l6.5 6.7L12 17.5 5.5 9.5zM12 2.8v14.7M5.5 9.5h13M12 17.5c0 2.4 3 1 3 3.7"/>')],
  ['torii', 'Anime', line('<path d="M2.8 5c6 1.7 12.4 1.7 18.4 0M5 10.5h14M7.5 6.2v14.3M16.5 6.2v14.3M12 6.4v4.1"/>')],
  ['book', 'Book', icons.book],
  ['history', 'History', line('<path d="M12 3L3.5 8v1.5h17V8zM5.5 9.5v8M9.8 9.5v8M14.2 9.5v8M18.5 9.5v8M4.5 17.5h15M3 20.5h18"/>')],
  ['language', 'Language', line('<path d="M3.5 4.5h17v12H12l-4.5 4v-4h-4z"/><path d="M9 13.5l3-6.5 3 6.5M10 11.5h4"/>')],
  ['sport', 'Sport', line('<circle cx="12" cy="12" r="9"/><path d="M12 8l3.8 2.8-1.5 4.4H9.7l-1.5-4.4zM12 8V3M15.8 10.8l4.7-1.6M14.3 15.2l2.9 4M9.7 15.2l-2.9 4M8.2 10.8L3.5 9.2"/>')],
  ['games', 'Games', line('<path d="M7.5 7h9c2.8 0 4 2.5 4.6 6.3.5 3-.3 5.2-2 5.2-1.9 0-2.3-3-4.1-3H9c-1.8 0-2.2 3-4.1 3-1.7 0-2.5-2.2-2-5.2C3.5 9.5 4.7 7 7.5 7zM8.5 9.5v3.4M6.8 11.2h3.4"/><path d="M15 12.3v.1M17.2 10v.1" stroke-width="2"/>')],
  ['food', 'Food', line('<path d="M7.5 12v9M4.5 3v5.5a3 3 0 0 0 6 0V3M7.5 3v5.5M16.5 14v7M16.5 14V3c2.3 1 3.5 4 3.5 7.5V14z"/>')],
  ['cosy', 'Cosy', line('<path d="M4 9.5h13V14a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10.5h1.5a2.5 2.5 0 0 1 0 5h-1.8M3 21.5h15M8 6.5c-1-1.3 1-2.2 0-3.7M12.5 6.5c-1-1.3 1-2.2 0-3.7"/>')],
  ['cabin', 'Cabin', line('<path d="M2.8 11.5L12 4l9.2 7.5M5 9.8v10.7h14V9.8M10 20.5V14h4v6.5M16 7.2V4.5h2v4.4"/>')],
  ['music', 'Music', line('<path d="M9 17.5V5.5L19.5 3.5v12M9 9l10.5-2"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17" cy="15.5" r="2.5"/>')],
  ['concert', 'Concert', line('<rect x="9" y="2.8" width="6" height="11.2" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v3.7M8.5 21.2h7"/>')],
  ['photo', 'Photos', icons.picture],
  ['video', 'Home video', line('<rect x="2.8" y="6.5" width="12.7" height="11" rx="2"/><path d="M15.5 11l5.7-3.5v9L15.5 13z"/>')],
  ['clock', 'Clock', icons.clockIcon],
  ['4k', '4K', line('<rect x="2.8" y="5" width="18.4" height="14" rx="2"/><path d="M9.7 15.2V8.8l-3.6 4.4h4.9M14 8.8v6.4M18 8.8l-4 3.7M15.3 11.5l2.9 3.7"/>')],
  ['retrotv', 'Classic TV', line('<rect x="3" y="8" width="18" height="11.5" rx="2.5"/><rect x="5.5" y="10.5" width="9.5" height="6.5" rx="1.8"/><path d="M12 8L7.5 2.8M12 8l4.5-5.2M6.5 19.5v1.7M17.5 19.5v1.7"/>' + dot(18, 12) + dot(18, 15.3))],
  ['reel', 'Film reel', line('<circle cx="12" cy="12" r="9.2"/><circle cx="12" cy="7" r="1.7"/><circle cx="16.8" cy="10.5" r="1.7"/><circle cx="14.9" cy="16.1" r="1.7"/><circle cx="9.1" cy="16.1" r="1.7"/><circle cx="7.2" cy="10.5" r="1.7"/>' + dot(12, 12))],
  ['camera', 'Film camera', line('<rect x="3" y="11" width="12.5" height="8.5" rx="1.5"/><circle cx="6.2" cy="6.8" r="2.8"/><circle cx="12.3" cy="6.8" r="2.8"/><path d="M15.5 14l5.5-3v8.5l-5.5-3z"/>')],
  ['tape', 'Video tape', line('<rect x="2.5" y="5.5" width="19" height="13" rx="1.5"/><path d="M5.5 9h13v6h-13z"/><circle cx="8.7" cy="12" r="1.5"/><circle cx="15.3" cy="12" r="1.5"/>')],
  ['glasses', '3D glasses', line('<path d="M2.8 7.5h18.4v7.2a1.8 1.8 0 0 1-1.8 1.8h-3.7L13.3 13a1.8 1.8 0 0 0-2.6 0l-2.4 3.5H4.6a1.8 1.8 0 0 1-1.8-1.8zM6 10.3h3.3V13H6zM14.7 10.3H18V13h-3.3z"/>')],
  ['ufo', 'Aliens', line('<path d="M7.5 9.8a4.5 4.5 0 0 1 9 0M8 17.5l-1.5 3M12 18v3M16 17.5l1.5 3"/><ellipse cx="12" cy="12.3" rx="9.3" ry="3.2"/>')],
  ['bomb', 'Action', line('<circle cx="10.5" cy="14" r="6.7"/><path d="M15.3 9.2l2-2M17.3 7.2c0-2.3 2.6-2.2 2.9-4.4M7 14a3.5 3.5 0 0 1 3.5-3.5"/>')],
  ['pumpkin', 'Halloween', line('<path d="M12 7c-5.5-2-9 1-9 6.2s3.8 7.6 9 6.3c5.2 1.3 9-1.1 9-6.3S17.5 5 12 7zM12 7c0-1.8.6-3 2.2-3.7M7.3 12.3l1.4-2.1 1.4 2.1zM13.9 12.3l1.4-2.1 1.4 2.1zM7.5 15.3c2.6 1.7 6.4 1.7 9 0"/>')],
  ['egg', 'Easter', line('<path d="M12 3c3.5 0 6.8 6 6.8 10.5a6.8 6.8 0 0 1-13.6 0C5.2 9 8.5 3 12 3zM5.6 11l3.2 2 3.2-2 3.2 2 3.2-2M5.8 16.2h12.4"/>')],
  ['flower', 'Flower', line('<circle cx="12" cy="4.7" r="2.1"/><circle cx="15.6" cy="7.3" r="2.1"/><circle cx="14.2" cy="11.5" r="2.1"/><circle cx="9.8" cy="11.5" r="2.1"/><circle cx="8.4" cy="7.3" r="2.1"/><path d="M12 13v8M12 18.3c2.5 0 4-1 4.5-2.8M12 20c-2.5 0-4-1-4.5-2.8"/>' + dot(12, 8.5))],
  ['cat', 'Cat', line('<path d="M5 10.5V4l4 2.7a9 9 0 0 1 6 0L19 4v6.5a7.6 7.6 0 1 1-14 0zM10.7 15.5h2.6L12 16.8zM12 16.8v1"/>' + dot(9, 12.3) + dot(15, 12.3))],
  ['fish', 'Fish', line('<path d="M3 12c3-5 9.5-6.3 14-1.5l4-3v9l-4-3C12.5 18.3 6 17 3 12zM10.5 9.5c1.2 1.6 1.2 3.4 0 5"/>' + dot(7.3, 11.4))],
  ['train', 'Train', line('<rect x="5.5" y="3.5" width="13" height="13.5" rx="3"/><path d="M5.5 11h13M12 3.5V11M8 17l-2.5 4M16 17l2.5 4"/>' + dot(9, 14) + dot(15, 14))],
  ['anchor', 'Anchor', line('<circle cx="12" cy="5" r="2.2"/><path d="M12 7.2v13.6M8 10.8h8M4 13.5c.5 4.5 3.5 7.3 8 7.3s7.5-2.8 8-7.3"/>')],
  ['tent', 'Camping', line('<path d="M12 4.5L2.8 19.5h18.4zM12 4.5l-1-1.7M12 4.5l1-1.7M12 11.5l-4.3 8M12 11.5l4.3 8"/>')],
  ['dice', 'Dice', line('<rect x="4" y="4" width="16" height="16" rx="3"/>' + dot(8.5, 8.5) + dot(15.5, 8.5) + dot(12, 12) + dot(8.5, 15.5) + dot(15.5, 15.5))],
  ['headphones', 'Headphones', line('<path d="M4.5 15v-2.5a7.5 7.5 0 0 1 15 0V15"/><rect x="3" y="14.5" width="4" height="6" rx="1.5"/><rect x="17" y="14.5" width="4" height="6" rx="1.5"/>')],
  ['learning', 'Learning', line('<path d="M12 5L2.5 9.5 12 14l9.5-4.5zM6.5 11.5v4.7c3 2.6 8 2.6 11 0v-4.7M21.5 9.5v5.5"/>')],
  ['news', 'News', line('<path d="M4 4.5h13v15H6a2 2 0 0 1-2-2zM17 9h3.2v8.5a2 2 0 0 1-2 2H17M7 8h7M7 11.5h3v4H7zM12.3 11.5H14M12.3 15.5H14"/>')],
  ['medical', 'Medical', line('<rect x="3" y="7.5" width="18" height="12" rx="2"/><path d="M8.5 7.5V5A1.5 1.5 0 0 1 10 3.5h4A1.5 1.5 0 0 1 15.5 5v2.5M12 10.5v6M9 13.5h6"/>')],
  ['gem', 'Gem', line('<path d="M7 4.5h10l4.5 5L12 20.5 2.5 9.5zM2.5 9.5h19M12 20.5L8 9.5l2.2-5M12 20.5l4-11-2.2-5"/>')],
  ['flag', 'Flag', line('<path d="M5.5 21V3.5M5.5 4.5c4-2.2 7 2.2 13 0v9c-6 2.2-9-2.2-13 0"/>')],
  ['archive', 'Archive', line('<path d="M3 4.5h18V9H3zM4.5 9v10.5h15V9M9.5 12.5h5"/>')],
];

// The list's groups, folded out one at a time. Each icon is in one of them.
export const ICON_GROUPS = [
  ['Film and TV', 'film tv retrotv clapper reel camera tape glasses popcorn ticket theatre video photo 4k'],
  ['Genres', 'comedy bomb sword castle rocket ufo robot ghost skull spider eye mystery handcuffs shield hat medal history rings binoculars torii'],
  ['Family and animals', 'kite bear family people balloons cake paw cat fish'],
  ['Seasons and holidays', 'gift tree snow pumpkin egg flower sun leaf rain night'],
  ['Places and travel', 'world travel train car sea anchor mountains tent cabin'],
  ['Hobbies and learning', 'sport games dice music concert headphones food cosy book learning language science tech news medical'],
  ['Symbols', 'star heart trophy crown gem flag flame bolt sparkles magic pin collection playlist archive clock'],
].map(([name, ids]) => ({ name, list: ids.split(' ').map(id => MENU_ICONS.find(x => x[0] === id)) }));

const storeKey = () => 'menuIcons:' + ((session.user && session.user.uuid) || '');
const chosen = () => store.get(storeKey(), {});
const drawing = id => { const found = MENU_ICONS.find(x => x[0] === id); return found ? found[2] : ''; };

// What an icon belongs to: a library, by its place in the bar (navId), or a pinned shelf.
export const shelfKey = sh => 'shelf:' + sh.ratingKey;

// The one it was given, or ''.
export const givenIcon = key => drawing(chosen()[key]);
export const shelfIcon = sh => givenIcon(shelfKey(sh)) || usualIcon(sh);
// x: a pinned shelf, a library, or a file share ({ share: true }, js/shares.js).
export const usualIcon = x => (x.share ? icons.folder : x.kind === 'playlist' ? icons.list : x.kind ? icons.collection : x.type === 'show' ? icons.tv : icons.film);
export const givenCount = () => Object.keys(chosen()).length;

function give(key, id) {
  const all = Object.assign({}, chosen());
  if (id) all[key] = id; else delete all[key];
  store.set(storeKey(), Object.keys(all).length ? all : undefined);
  touchTopBar();
}

export function resetIcons() {
  store.set(storeKey(), undefined);
  touchTopBar();
}

// The list to choose from: OK on a group folds it out, and the one before it
// in; ◀ goes up to the group from its icons, and there folds it in. done: after choosing; back: when Back closed it.
export function pickIcon({ key, title, usual, done, back }) {
  const now = chosen()[key];
  const pick = id => { give(key, id); if (done) done(); };
  let open = ICON_GROUPS.findIndex(g => g.list.some(x => x[0] === now));
  let menu = null;
  const rows = () => [{ icon: usual, label: sideMenu() ? 'The usual one' : 'None, just the name', on: !now, run: () => pick(null) }, null]
    .concat(...ICON_GROUPS.map((g, i) => {
      const fold = () => { open = open === i ? -1 : i; menu.replace(rows(), 1 + i); };
      return [{ icon: g.list[0][2], label: g.name, end: i === open ? icons.chevronDown : icons.chevronRight, stay: true, run: fold,
        sideways: dir => { if ((dir < 0) === (open === i)) fold(); } }]
        .concat(i !== open ? [] : g.list.map(([id, name, icon]) => ({ icon, label: name, className: 'menu-nested', on: now === id, run: () => pick(id),
          sideways: dir => { if (dir < 0) menu.focus(1 + i); } })));
    }));
  menu = showMenu({ title, subtitle: 'Its icon in the ' + menuPlace(), oneLine: true, onBack: back, items: rows() });
}

// Settings → Home → Menu icons: each library and pinned one, with its icon.
export function editIcons(entries, changed, focus = 0) {
  showMenu({ title: 'Menu icons', subtitle: sideMenu() ? 'Shown in the left menu' : 'Shown before the name in the top bar', oneLine: true, focus, onClose: changed,
    items: entries.map((e, i) => {
      const given = givenIcon(e.key);
      const again = () => editIcons(entries, changed, i);
      return { icon: given || e.usual, className: given ? '' : 'menu-faint', label: e.title,
        run: () => pickIcon({ key: e.key, title: e.title, usual: e.usual, done: again, back: again }) };
    }) });
}
