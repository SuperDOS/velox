// Account, server and diagnostics.
import { TABS } from '../ui/libtabs.js';
import { DEV, VERSION } from '../config.js';
import qrcode from '../vendor/qrcode.js';
import { isNewer, newerRelease, knownRelease, thisRelease, showUpdate } from '../ui/update.js';
import { h, toggleClass, setTransform, setText } from '../util/dom.js';
import { pref, setPref, ORIGINAL_TITLES, originalTitleMode, DENSITY_STEPS, AUDIO_CHANNELS, TEXT_SIZES, SKIP_STEPS, AUTOPLAY_STEPS, HOME_REFRESH_STEPS, SCREENSAVER_STEPS, STILL_WATCHING_STEPS, STILL_WATCHING_EPISODES } from '../util/prefs.js';
import { session, signOut, useServer, signIn } from '../session.js';
import { getServers, connect } from '../plex/auth.js';
import { listShared, sharedOn, setSharedOn, connectShared } from '../plex/shared.js';
import { isOled } from '../platform/tizen.js';
import { cachedHomeUsers, loadHomeUsers, switchToUser, isAdmin } from '../homeUsers.js';
import { setHud, hudEnabled } from '../ui/hud.js';
import * as router from '../router.js';
import { ServerPicker, cantReach } from './login.js';
import { HomeRowsScreen } from './homerows.js';
import { error } from '../util/log.js';
import { clockMode } from '../util/format.js';
import { QUALITIES, qualityLabel } from '../util/quality.js';
import * as store from '../util/store.js';
import { accentName, nextAccent, accents, setAccent, accentIndex, THEMES, ROLES, themeId, themeIds, themeName, setTheme, customTheme, setCustomColor, copyIntoCustom, ambientOn, setAmbient, toHsb, fromHsb } from '../ui/theme.js';
import { useAmbience } from '../ui/backdrop.js';
import { republishPreview, previewChoices, PREVIEW_MAX } from '../platform/preview.js';
import { showMenu, showPrompt } from '../ui/menu.js';
import { SOUND_LEVELS, previewSound } from '../ui/sounds.js';
import { THEME_VOLUMES, themeVolumeChanged } from '../ui/themeMusic.js';
import { UI_SIZES, W } from '../util/screen.js';
import { showScreensaver } from '../ui/screensaver.js';
import { FOCUS_STYLES } from '../ui/focusfx.js';
import { CAROUSEL_SOURCES, MIN_SCORES, RELEASED, hiddenCount, clearHidden } from '../ui/carousel.js';
import { shelves, barShelves, homeRows, setHomeRows, setShelfOnHome, moveShelf, unpinShelf } from '../util/shelves.js';
import * as icons from '../ui/icons.js';
import { loadLook, applyLook, drawLine, lookSummary, fitted, SECOND_COLOURS, SECOND_SIZES } from '../player/substyle.js';
import { fresh } from '../input.js';
import { SubEditorScreen } from './subeditor.js';
import { TvCheckScreen } from './tvcheck.js';
import { showForm } from '../ui/form.js';
import * as trakt from '../trakt.js';
import { showTraktCode } from '../ui/traktcode.js';
import { shares, myShares, navIdOf, inHomeMenu, saveShare, removeShare, newId, whereIs, me, seenBy, showTo, checkShare, tidyHost, isForeign, findServers, sharesOn } from '../shares.js';
import { topBar, setTopBar, touchTopBar, arrangeNav, NAV_ICONS, UNHIDEABLE } from '../util/topbar.js';
import * as seerr from '../plex/seerr.js';
import { LANGUAGES, languageName } from '../player/tracks.js';
import { trackSettings, setTrackSetting, languageList, tagName, SUBTITLE_MODES, SDH_MODES, FORCED_MODES } from '../plex/tracklangs.js';
import { SKY_BANDS, zoneBand } from '../ui/nightsky.js';
import { FLY_PLACES } from '../ui/fireflies.js';
import { shuffleLabel } from '../plex/shuffle.js';
import { pickShuffle } from '../ui/shufflemenu.js';
import { sideMenu } from '../ui/sidemenu.js';
import { checkMatches, keepMatch } from '../plex/matchcheck.js';
import { fixMatch, openItem } from '../nav.js';
import { editIcons, givenCount, givenIcon, pickIcon, resetIcons, shelfIcon, shelfKey, usualIcon } from '../ui/menuicons.js';

const SKIPS = { button: 'Show a button', auto: 'Skip automatically', off: 'Off' };
const DISPLAYS = { fit: 'Fit (whole picture)', stretch: 'Stretch (fill the screen)' };
const CHAPTER_MARKERS = { missing: 'When Plex has none', always: 'Always', off: 'Off' };
const SPOT_LOOKS = { spotlight: 'Spotlight', pan: 'Pan' };
const WALL_LOOKS = { collage: 'Clean wall', street: 'Brick wall' };
const SAVER_STYLES = { logo: 'Velox logo', dvd: 'DVD logo', backdrops: 'Backdrops', posters: 'Poster rows', wall: 'Poster wall', spot: 'Poster spotlight', pipes: '3D Pipes', starfield: 'Starfield', matrix: 'Matrix rain', beziers: 'Bezier curves', scenes: 'Ambient scenes' };
const MATRIX_COLOURS = { green: 'Green', blue: 'Blue', amber: 'Amber', red: 'Red', purple: 'Purple', all: 'All colours' };
const MATRIX_PICTURES = { off: 'Off', code: 'In the code', full: 'Full picture' };
const MATRIX_RAIN = { light: 'Light', normal: 'Normal', heavy: 'Heavy' };
const MATRIX_SPEEDS = { slow: 'Slow', normal: 'Normal', fast: 'Fast' };
const MATRIX_SIZES = { tiny: 'Tiny', small: 'Small', normal: 'Normal', large: 'Large' };
const MATRIX_TRAILS = { short: 'Short', normal: 'Normal', long: 'Long' };
// A setting with more values than this: OK opens a list of them to pick from.
const MENU_NAMES = { open: 'When opened', always: 'Always', never: 'Icons with tooltip', none: 'Icons only' }; // a left menu's
const LIST_FROM = 5;
const EXPANDS = { off: 'Off', rest: 'After a moment', move: 'At once' };
const OPENINGS = { classic: 'Classic', fly: 'Through the V', facade: 'Falling front', dominoes: 'Dominoes', lever: 'Lever', tumbleweed: 'Tumbleweed', fin: 'Shark fin', ufo: 'Abducted', boulder: 'Boulder', drift: 'Drift', random: 'Random', off: 'Off' };
// Night sky: Auto names the band the time zone gives.
const nightSkies = () => Object.assign({ auto: 'Auto (' + SKY_BANDS[zoneBand()].name + ')' },
  ...Object.keys(SKY_BANDS).map(k => ({ [k]: SKY_BANDS[k].name })));
const SAVER_SCENES = { random: 'Random', aurora: 'Northern lights', nebula: 'Nebula', plasma: 'Silk', fireflies: 'Fireflies', lava: 'Lava lamp', waves: 'Wave machine', pool: 'Pool', blackhole: 'Black hole' };
const TEXT_LABELS = { small: 'Small', medium: 'Medium', large: 'Large' };
const CLOCKS = { 24: '24-hour', 12: '12-hour', off: 'Off' };
const REWINDS = { 0: 'Off', 5: '5 seconds', 10: '10 seconds', 15: '15 seconds', 30: '30 seconds' };
const VIEWS = { grid: 'Grid', list: 'List' };
const ACTIONS = { play: 'Play', page: 'Open details' };
const SPACINGS = { tight: 'Tight', normal: 'Normal', spacious: 'Spacious' };
const EPISODE_ART = { series: 'Show poster', season: 'Season poster', thumb: 'Episode picture (wide rows)' };

// The subtitle preview's backdrop: a random movie's or show's, one per app
// run, so going in and out doesn't swap it.
let backdropOnce = null;
function previewBackdrop() {
  if (!backdropOnce) {
    backdropOnce = (async () => {
      const server = session.server;
      const libs = await server.sections();
      const lib = libs[Math.floor(Math.random() * libs.length)];
      if (!lib) return '';
      const mc = await server.get('/library/sections/' + lib.key + '/all', {
        type: lib.type === 'show' ? 2 : 1, sort: 'random', 'X-Plex-Container-Start': 0, 'X-Plex-Container-Size': 1,
      });
      const m = (mc.Metadata || [])[0];
      return m && m.art ? server.image(m.art, 1280, 720) : '';
    })().catch(e => { error('subtitle preview backdrop failed', e); backdropOnce = null; return ''; });
  }
  return backdropOnce;
}

const libs = { of: null, list: [], state: {}, odd: null, checking: '' }; // Manage server: kept while Velox runs

export function SettingsScreen() {
  const el = h('div', 'screen settings');
  const ambience = useAmbience();
  // Three levels of short lists on the right (the
  // categories, a category's sections with their values in short, then a
  // section's settings), and on the left the focused one's icon, large, with
  // what it's about under it (on a setting, its help line). Subtitles shows a
  // preview of their look instead of the icon. ▲▼ move, OK goes in (or
  // flips, steps or opens a list), ◀▶ change the focused value, Back comes out.
  const titleBar = h('div', 'settings-titlebar', el);
  const eyebrow = h('div', 'settings-eyebrow', titleBar);
  const titleEl = h('h1', 'settings-title', titleBar);
  const side = h('div', 'settings-side', el);
  const sideIcon = h('div', 'settings-icon', side);
  const preview = h('div', 'settings-preview', side);
  const stage = h('div', 'settings-stage', preview);
  const previewImg = h('img', 'settings-preview-img', stage);
  const previewSubs = h('div', 'subs', stage);
  h('span', 'subs-text', previewSubs);
  setTransform(stage, 'scale(' + 534 / W + ')'); // the whole screen, small
  const sideQr = h('div', 'settings-qr', side);
  const sideText = h('div', 'settings-side-text', side);
  const foot = h('div', 'settings-foot', el); // fixed at the bottom, under the left side
  foot.textContent = 'Velox ' + VERSION + (DEV ? ' (dev)' : '') + ' for Samsung TV  ·  ' + (session.server ? session.server.uri.replace(/X-Plex-Token=.*/, '') : '');
  const clip = h('div', 'settings-clip', el);
  const list = h('div', 'settings-list', clip);

  let level = 'cats'; // 'cats', 'sections', 'rows' or 'results' (of a search)
  let catIndex = 0;
  let secIndex = 0;
  let sections = [];
  let index = 1; // Playback: the first row is the search
  let items = [];
  let query = '';
  let hitIndex = 0;      // the result last opened...
  let viaSearch = false; // ...and whether Back returns to them
  let seerrCheck = ''; // Library → Requests: who Seerr knows us as, or why not
  let sonarrCheck = '';
  let looking = null; // the search for servers on the network, while it runs
  const shareState = {}; // share id -> what checking it said

  // Playback, Home, Library, Title pages, Look, Screensaver, Account,
  // File shares, Manage server and About. A category's headings are its sections (sub headings stay
  // inside one); single: one section, its settings straight away.
  const tip = (row, help) => Object.assign(row, { help });
  const CATEGORIES = [
    { name: 'Playback', icon: icons.playRect, blurb: 'Picture, sound, subtitles and languages, skipping and what plays next.', rows: () => [
      { heading: 'Video' },
      tip({ label: 'Streaming quality', value: qualityLabel(pref('quality')), run: pickQuality, adjust: moveQuality },
        'Original plays the file as it is. A lower quality makes Plex convert it, for a slow connection.'),
      tip(cycleRow('Display', 'displayMode', DISPLAYS), 'Fit shows the whole picture with bars if needed. Stretch fills the screen.'),
      tip({ label: 'Playback info', value: store.get('playbackInfo', false) ? 'On' : 'Off', run: () => { store.set('playbackInfo', !store.get('playbackInfo', false)); build(); } },
        'A box in the player with the file, the stream and what\'s being converted.'),
      { heading: 'Audio' },
      ...trackRows('audio'),
      tip(cycleRow('Audio channels', 'audioChannels', AUDIO_CHANNELS), 'The most channels sent to the TV. More than this is mixed down by Plex.'),
      tip({ label: 'Convert DTS on the TV', value: pref('dtsOnTv') ? 'On' : 'Off', run: () => { setPref('dtsOnTv', !pref('dtsOnTv')); build(); } },
        'Samsung TVs can\'t play DTS. On: the TV turns it into Dolby Digital itself, up to 5.1, in MKV, M2TS and TS files. Off, or when the TV can\'t: Plex does.'),
      { heading: 'Subtitles' },
      ...trackRows('subtitles'),
      tip({ label: 'Subtitle look', value: lookSummary(), run: () => router.push(SubEditorScreen({ onClose: build })) },
        'Size, font, colours, outline, shadow, box and place, over the whole screen on a picture. The player\u2019s Options has it too.'),
      tip({ label: 'Second subtitle', value: pref('secondApart') ? 'Other side of the picture' : 'Under the first',
        run: () => { setPref('secondApart', !pref('secondApart')); build(); } },
      'Where a second subtitle goes, in another language with the first. Turn one on in the player: Options → Second subtitle.'),
      tip(cycleRow('Second subtitle\'s colour', 'secondColour', SECOND_COLOURS), 'A colour of its own tells the two languages apart. The player\u2019s Options has it too.'),
      tip(cycleRow('Second subtitle\'s size', 'secondSize', SECOND_SIZES), 'Next to the first one\u2019s. The rest of its look is the first one\u2019s.'),
      tip({ label: 'After rewinding', value: pref('rewindSubs') ? 'Show them until it\'s back where it was' : 'Off',
        run: () => { setPref('rewindSubs', !pref('rewindSubs')); build(); } },
      'With subtitles off, rewinding shows them until the video is back where it was, for “what did they say?”.'),
      { heading: 'Skipping and rewinding' },
      tip(cycleRow('Skip intro', 'introSkip', SKIPS), 'A Skip button over a show\'s intro, or skip it without asking.'),
      tip(cycleRow('Skip credits', 'credits', SKIPS), 'At the final credits: a button to go on, or go on by itself.'),
      // Plex marks intros and credits but never recaps: those come from IntroDB.
      tip(Object.assign(cycleRow('Skip recaps', 'recapSkip', SKIPS), pref('introDb') || pref('recapSkip') === 'off' ? {} : { value: SKIPS[pref('recapSkip')] + '  ·  needs IntroDB' }),
        pref('introDb') || pref('recapSkip') === 'off' ? '“Previously on…” at the start of an episode. Plex doesn\'t mark these: the times come from IntroDB (Intro and credits marks).'
          : '“Previously on…” at the start of an episode. Plex doesn\'t mark these, so this needs Fill in from IntroDB (Intro and credits marks) turned on.'),
      tip(cycleRow('Skip ads (recordings)', 'adSkip', SKIPS), 'Ad breaks Plex marked in TV recordings.'),
      tip(stepRow('Skip back', 'skipBack'), 'How far ◀ on the remote jumps back.'),
      tip(stepRow('Skip forward', 'skipForward'), 'How far ▶ on the remote jumps ahead.'),
      tip(cycleRow('Rewind when resuming', 'resumeRewind', REWINDS), 'Something you\'re partway through starts this much before where you stopped.'),
      tip(cycleRow('Rewind after a pause', 'pauseRewind', REWINDS), 'After a pause of more than ten seconds, playing goes on from this much earlier.'),
      { heading: 'Up next and trailers' },
      tip(autoplayRow(), 'At the end of an episode, the next one starts after this countdown.'),
      tip(stillWatchingRow(), 'Pause autoplay to ask after this long without a key press.'),
      tip(stillWatchingEpisodesRow(), 'Or ask after this many episodes autoplayed in a row.'),
      tip(trailersRow(), 'Trailers before a movie played from the start, with the server\'s pre-roll video, as Plex\'s Cinema Trailers.'),
      { heading: 'Controls and pausing' },
      { heading: 'With the controls', sub: true },
      tip(cycleRow('Summary', 'osdSummary', { off: 'Off', paused: 'When paused', always: 'Whenever the controls show' }), 'The story under the title in the player\'s controls.'),
      tip(cycleRow('Title art', 'osdArt', { off: 'Off', poster: 'Poster', logo: 'Logo' }), 'In the player\'s controls: the poster beside the title, or the title\'s logo in place of its name (its name when it has none).'),
      tip(toggleRow('Stream tags', 'streamTags'), 'Tags under the title in the player\u2019s controls: the picture and sound playing, and when Plex converts one, what it plays as and what it was.'),
      tip(toggleRow('Button names', 'playerLabels'), 'What the selected button on the right is called, written beside them.'),
      { heading: 'When paused', sub: true },
      tip(toggleRow('Cast when paused', 'castOnPause'), 'Paused, who\'s starring shows under the title. ▲ from the seek bar picks a face, OK opens their page.'),
      { heading: 'Intro and credits marks' },
      tip(cycleRow('From chapter names', 'chapterMarkers', CHAPTER_MARKERS), 'Find intros, recaps and credits by the file\'s chapter names (Intro, Recap, Credits…) when Plex hasn\'t marked them.'),
      ...(pref('chapterMarkers') === 'off' ? [] : [
        tip(patternRow('Intro chapter pattern', 'introPattern'), 'The chapter names that count as an intro: a regular expression, ignoring case. OK to edit.'),
        tip(patternRow('Recap chapter pattern', 'recapPattern'), 'The chapter names that count as a recap (Recap, Previously on…): a regular expression, ignoring case.'),
        tip(patternRow('Credits chapter pattern', 'creditsPattern'), 'The chapter names that count as credits: a regular expression, ignoring case.'),
      ]),
      tip({ label: 'Fill in from IntroDB', value: pref('introDb') ? 'On (sends the show\'s IMDb id)' : 'Off', run: () => { setPref('introDb', !pref('introDb')); build(); } },
        'Fill in missing intro, recap and credits marks from IntroDB. This sends the show\'s IMDb id there.'),
    ] },
    { name: 'Home', icon: icons.home, blurb: 'What Velox opens on, its menu, Shuffle, Home\'s rows and carousel.', rows: () => [
      { heading: 'Starting up' },
      tip({ label: 'Start on', value: startLabel(), run: () => pickStart() }, 'What Velox opens at launch: Home, Explore, a library or something pinned. Back from it goes to Home.'),
      tip(openingRow(), 'How Velox opens. All but the classic one end by opening straight onto Home.'),
      { heading: 'Menu' },
      tip(cycleRow('Place', 'homeMenu', { top: 'Along the top', side: 'Down the left side' }), 'Where Home\'s menu is. On the left, ◀ from the first poster opens it.'),
      ...(sideMenu() ? [tip(cycleRow('Names in the menu', 'menuNames', MENU_NAMES), 'Names beside the left menu\'s icons. With a tooltip, only the one you\'re on shows its name.')] : []),
      tip({ label: 'Menu entries', value: topBarLabel(), run: () => editTopBar() }, 'Order the menu\'s entries and hide the ones you don\'t use.'),
      tip({ label: 'Menu icons', value: givenCount() ? givenCount() + ' chosen' : sideMenu() ? 'The usual ones' : 'Names only', run: pickMenuIcons }, 'An icon of your choice for each library and pinned collection or playlist. In the top bar it goes before the name. Holding OK on one in Home\'s menu does the same.'),
      tip(cycleRow('Pinned', 'shelvesInBar', { fit: 'As many as fit, then a list', list: 'All in one list' }), 'Pinned collections and playlists in Home\'s menu: as many as fit, then a list; or all in one list.'),
      tip(toggleRow('Velox logo', 'homeLogo'), 'The Velox wordmark at the top of Home.'),
      { heading: 'Shuffle' },
      tip({ label: 'Shuffle button plays', value: shuffleLabel(), run: () => pickShuffle(() => { if (el.isConnected) build(); }) },
        'Movies (all, unwatched or by genre), TV shows (all, unwatched or some), playlists and collections: what you pick is mixed. With nothing picked, unwatched movies.'),
      tip({ label: 'Pressing Shuffle', value: pref('shuffleAsks') ? 'Asks what to play' : 'Plays it all, mixed', run: () => { setPref('shuffleAsks', !pref('shuffleAsks')); build(); } },
        'With more than one thing picked above, the Shuffle button can ask which to play, or everything mixed.'),
      { heading: 'Rows' },
      tip({ label: 'Rows on Home', value: rowsLabel(), run: () => router.push(HomeRowsScreen({ onClose: build })) }, 'Home\'s rows with their posters: move them, hide some, or add collections and playlists.'),
      tip({ label: 'Velox rows', value: pref('smartRows') ? 'Top 10 this week, Because you watched, moods, film series' : 'Off',
        run: () => { setPref('smartRows', !pref('smartRows')); build(); } }, 'Velox\'s own rows: Top 10 this week, Because you watched, moods and film series.'),
      tip(toggleRow('In progress row', 'inProgressRow'), 'Every film and episode you\'re partway through, latest first: Continue Watching shows one episode per show.'),
      tip(toggleRow('Airing rows', 'airingRows'), 'Recently aired and Airing soon: your shows\' episodes from the last two weeks and the next two, from Plex\'s catalogue, with premieres and finales marked. Ones not in your library yet are greyed.'),
      tip(refreshRow(), 'How often Home loads its rows again while it\'s showing.'),
      tip(toggleRow('Trailers on Home', 'homeTrailers'), 'Once the focus rests on a film or show, its trailer plays without sound in place of the backdrop, on Home and Recommended.'),
      { heading: 'Carousel' },
      tip(toggleRow('Featured carousel', 'heroCarousel'), 'Large featured titles at the top of Home.'),
      ...(pref('heroCarousel') ? [tip(cycleRow('Carousel shows', 'carouselSource', CAROUSEL_SOURCES), 'Where the featured titles come from.'),
        tip(cycleRow('Minimum score', 'carouselMinScore', MIN_SCORES),
          'Only titles the audience rated this high (out of 10). Continue Watching is always in.'),
        tip(cycleRow('Released within', 'carouselReleased', RELEASED), 'Only titles released (or episodes aired) this recently. Continue Watching is always in.'),
        tip({ label: 'Not interested', value: hiddenCount() ? hiddenCount() + (hiddenCount() === 1 ? ' title hidden · OK shows it again' : ' titles hidden · OK shows them again') : 'None hidden',
          run: () => { clearHidden(); build(); } }, 'Titles you marked Not interested (hold OK on a carousel slide) stay out of the carousel.')] : []),
      { heading: 'Pressing OK' },
      tip({ label: 'Continue Watching', value: ACTIONS[pref('continueWatching')] || ACTIONS.page,
        run: () => { setPref('continueWatching', pref('continueWatching') === 'play' ? 'page' : 'play'); build(); } },
      'OK on a Continue Watching title: open its page, or play straight away.'),
      tip({ label: 'Episodes', value: ACTIONS[pref('episodeAction')] || ACTIONS.page,
        run: () => { setPref('episodeAction', pref('episodeAction') === 'play' ? 'page' : 'play'); build(); } },
      'OK on an episode in Home\'s rows and season grids: open its page, or play it.'),
      { heading: 'The TV\'s home bar' },
      tip({ label: 'Velox tiles', value: pref('previewTiles') === 'poster' ? 'Posters' : 'Wide',
        run: () => { setPref('previewTiles', pref('previewTiles') === 'poster' ? 'wide' : 'poster'); republishPreview(); build(); } },
      'The tiles above Velox in the TV\'s home bar.'),
      tip({ label: 'Rows in the home bar', value: previewRowsLabel(), run: pickPreviewRows },
        'Which of Home\'s rows show in the TV\'s home bar, up to ' + PREVIEW_MAX + '. Plex\'s rows stay up to date there even with Velox closed.'),
    ] },
    { name: 'Library', icon: icons.books, blurb: 'How libraries open and look, watched titles, and requests.', rows: () => [
      { heading: 'Opening and layout' },
      tip(cycleRow('Library menu', 'libraryMenu', { top: 'Along the top', side: 'Down the left side' }), 'Where Recommended, Library, Collections and Genres are in Movies and TV Shows. On the left, Shuffle, Sort and Filter go with them, and ◀ from the first poster opens it.'),
      ...(pref('libraryMenu') === 'side' ? [tip(cycleRow('Names in the library menu', 'libraryNames', MENU_NAMES), 'Names beside the icons in a library\'s left menu. With a tooltip, only the one you\'re on shows its name.')] : []),
      tip(cycleRow('Movies open on', 'libraryTabMovies', TABS), 'The tab a movie library opens on.'),
      tip(cycleRow('TV shows open on', 'libraryTabShows', TABS), 'The tab a TV library opens on.'),
      tip(cycleRow('View', 'libraryView', VIEWS), 'A library\'s titles as a grid of posters or a list.'),
      tip({ label: 'Columns', value: pref('libraryDensity') + ' per row', run: () => moveDensity(1), adjust: moveDensity }, 'How many posters across a library\'s grid.'),
      tip(cycleRow('Spacing', 'gridSpacing', SPACINGS), 'The space between posters in a grid.'),
      { heading: 'Watched' },
      tip(cycleRow('Hide watched', 'hideWatched', { off: 'Off', home: 'On Home', all: 'Everywhere' }),
        'Leave out what you\'ve seen: on Home\'s rows only, or also in libraries, Recommended, collections and a show\'s episodes.'),
      tip(toggleRow('Watched marks', 'showWatched'), 'A check on posters of what you\'ve seen.'),
      tip(toggleRow('Unwatched counts', 'showUnwatchedCount'), 'How many episodes are left, on a show\'s or season\'s poster.'),
      { heading: 'Not in your library' },
      tip(toggleRow('Streaming service icons', 'serviceIcon'), 'On posters of titles that aren\'t in your library (Explore, the Watchlist, related titles): the service they stream on in your country, as Plex lists it.'),
      ...requestRows(),
    ] },
    { name: 'Title pages', icon: icons.page, blurb: 'What a movie\'s or show\'s page shows.', rows: () => [
      { heading: 'Buttons' },
      tip(cycleRow('Button labels', 'buttonLabels', { always: 'Always', focused: 'Beside the buttons', never: 'Icons only' }), 'Play, Trailer, Watchlist and the rest as icons with their words; as icons, with the selected one\'s words after the last; or as icons only.'),
      { heading: 'Ratings and awards' },
      tip(cycleRow('Rating logos', 'ratingLogos', { colour: 'Colour', mono: 'One colour' }), 'Rotten Tomatoes, IMDb and TMDB logos in their colours, or all in one.'),
      tip(toggleRow('Oscars', 'showOscars'), 'A film\'s Oscar wins, or nominations, after its ratings.'),
      tip(toggleRow('BAFTAs and Golden Globes', 'showAwards'), 'A film\'s or show\'s wins, or nominations, after its ratings: a gold face for BAFTAs, a globe on a stand for Golden Globes. A show\'s craft BAFTAs aren\'t counted. From the Kometa project\'s lists, fetched at most once a week.'),
      tip(toggleRow('Common Sense Media age', 'showAdvisory'), 'The age Common Sense Media recommends, beside a title\'s scores. ▲ from the buttons and OK opens its review: why that age, what parents should know, and what parents and kids say.'),
      tip(cycleRow('Ratings & Reviews row', 'reviews', { both: 'Plex users and critics', users: 'Plex users', critics: 'Rotten Tomatoes critics', off: 'Off' }),
        'Reviews on a title\'s page: from Plex users, Rotten Tomatoes critics, both, or none.'),
      { heading: 'Names and episodes' },
      tip({ label: 'Original title', value: ORIGINAL_TITLES[originalTitleMode()], run: () => moveOriginalTitle(1), adjust: moveOriginalTitle },
        'A title\'s name in its own language under its title, when the server has one that differs: as written, in Latin letters (千と千尋の神隠し → Sen to Chihiro no Kamikakushi, from Wikipedia or worked out here), or both.'),
      tip(toggleRow('Missing seasons and episodes', 'showMissing'), 'Seasons and episodes that have aired but aren\'t in your library, greyed in their places.'),
      { heading: 'Story and spoilers' },
      tip(spoilerRow(), 'For episodes you haven\'t watched to the end: hide their story; blur their pictures too; and their titles too (“Episode 3”). Home\'s trailers skip shows you\'re partway through. An episode\'s page can still show its story.'),
      { heading: 'Recaps' },
      tip(toggleRow('YouTube recaps', 'recapButton'), 'YouTube recaps of a season, to pick from up to three. A show\'s menu (hold OK, or ⋯ on its page): Recap… of any season, even one you don\'t have. A season\'s menu: Recap of the season before.'),
      ...(pref('recapButton') ? [tip(textRow('YouTube API key', 'youtubeKey', 'Google Cloud → YouTube Data API v3 → Credentials', null, true),
        'Finding recaps needs a free key: Google Cloud → enable YouTube Data API v3 → Credentials → API key. ◀▶ shows or hides it.'),
        tip(toggleRow('Recap subtitles', 'recapSubs'), 'YouTube\'s captions on recaps: written ones when the recap has them (CC in the list), else YouTube\'s automatic ones.'),
        tip({ label: 'Recap subtitle language', value: pref('recapSubLanguage') ? languageName(pref('recapSubLanguage')) : 'As your subtitles (' + languageName(pref('preferredLanguage')) + ')', run: pickRecapLanguage },
          'English when a recap has no captions in this language.')] : []),
      { heading: 'Cast and activity' },
      tip({ label: 'Cast photos', value: pref('castShape') === 'rounded' ? 'Rounded squares' : 'Circles',
        run: () => { setPref('castShape', pref('castShape') === 'rounded' ? 'round' : 'rounded'); build(); } }, 'The shape of cast and crew photos.'),
      tip(toggleRow('Activity from you and friends', 'showActivity'), 'Who of you and your Plex friends watched a title or put it on their Watchlist.'),
      { heading: 'Theme music' },
      tip(toggleRow('Theme music', 'themeMusic'), 'A show\'s theme tune plays quietly on its pages.'),
      ...(pref('themeMusic') ? [tip({ label: 'Theme music volume', value: THEME_VOLUMES[pref('themeVolume')] || '35%', run: () => moveThemeVolume(1), adjust: moveThemeVolume },
        'How loud theme tunes play, as a share of the TV\'s volume. ◀▶ changes it.')] : []),
    ] },
    { name: 'Look', icon: icons.palette, blurb: 'Colours, size and text, focus, posters and badges, sounds.', rows: () => themeRows().concat([
      { heading: 'Size and text' },
      // Takes a restart to lay everything out again; OK applies the choice.
      tip({ label: 'Interface size', value: UI_SIZES[pendingSize] + (pendingSize !== Number(pref('uiSize')) ? '  ·  OK restarts the app' : ''),
        adjust: dir => { const k = Object.keys(UI_SIZES).map(Number).sort((a, b) => b - a); pendingSize = k[Math.max(0, Math.min(k.length - 1, k.indexOf(pendingSize) + dir))]; build(); },
        run: () => { if (pendingSize !== Number(pref('uiSize'))) { setPref('uiSize', pendingSize); location.reload(); } } },
      'Everything larger for across the room, or smaller up close. ◀▶ picks, OK restarts with it.'),
      tip({ label: 'Text size', value: TEXT_LABELS[pref('textSize')] || 'Medium', run: () => moveTextSize(1), adjust: moveTextSize }, 'The size of summaries and longer text.'),
      tip({ label: 'Clock', value: CLOCKS[clockMode()], run: () => { store.set('clock', { 24: '12', 12: 'off', off: '24' }[clockMode()]); build(); } },
        'The clock in the corner: 24-hour, 12-hour or none.'),
      ...(clockMode() !== 'off' ? [tip(toggleRow('Clock on title pages', 'clockOnDetails'), 'The clock on movie, show and episode pages too.')] : []),
      { heading: 'Focus' },
      tip(cycleRow('Row focus', 'rowFocus', { left: 'Fixed on the left', middle: 'Follows to the middle' }),
        'Where the focused tile sits in a row: fixed on the left while the row slides (as Plex), or moving to the middle.'),
      tip({ label: 'Expand cards', value: EXPANDS[expandNow()], run: () => moveExpand(1), adjust: moveExpand },
        'A poster on Home or in a library\'s Recommended widens into its artwork: after a moment on it, or as soon as you land on it.'),
      tip(cycleRow('Focus style', 'focusStyle', FOCUS_STYLES), 'How the focused tile stands out.'),
      tip(toggleRow('Focus animation', 'focusAnimation'), 'The focus glides from tile to tile instead of jumping.'),
      tip(toggleRow('Scroll long titles', 'scrollTitles'), 'A title too long to fit, on the focused poster or at the top of a menu, scrolls round so you can read it all. Off: it ends in “…”.'),
      tip(toggleRow('Border glow', 'focusGlow'), 'A soft glow around the focused tile\'s border.'),
      { heading: 'Posters and badges' },
      tip({ label: 'Poster corners', value: pref('tileCorners') === 'square' ? 'Square' : 'Rounded',
        run: () => { setPref('tileCorners', pref('tileCorners') === 'square' ? 'rounded' : 'square'); build(); } }, 'Rounded or square corners on posters.'),
      tip({ label: 'Badge style', value: pref('badgeStyle') === 'box' ? 'Corner box' : 'Rounded',
        run: () => { setPref('badgeStyle', pref('badgeStyle') === 'box' ? 'pill' : 'box'); build(); } }, 'The look of counts and episode numbers on posters.'),
      tip(cycleRow('Episode artwork', 'episodeArt', EPISODE_ART), 'What an episode shows in rows: its show\'s or season\'s poster, or its own picture (wide rows).'),
      tip(toggleRow('Episode numbers', 'showEpisodeNumber'), 'S1 · E3 on episode posters.'),
      { heading: 'Sounds' },
      tip({ label: 'Navigation sounds', value: SOUND_LEVELS[pref('uiSounds')] || 'Off', run: () => moveSound('uiSounds', SOUND_LEVELS, 1), adjust: dir => moveSound('uiSounds', SOUND_LEVELS, dir) },
        'A soft tick as you move, and a sound for OK and Back. Not while a video plays.'),
    ]) },
    { name: 'Screensaver', icon: icons.saverTv, blurb: 'Velox\'s own screensaver.', single: true, rows: () => [
      tip(screensaverRow(), 'How long Velox waits without a key press before its screensaver.'),
      ...(pref('screensaver') ? [tip(toggleRow('Instead of the TV\'s', 'ownScreensaver'), 'Keep the TV\'s own screensaver from coming up over Velox, so Velox\'s always comes instead. Its pictures keep moving, which protects an OLED screen the same way.'
        + (isOled() ? ' On this TV it then starts after 1½ minutes at the latest: the TV\'s own comes after two.' : ''))] : []),
      tip({ label: 'Style', value: SAVER_STYLES[pref('screensaverLogo')] || 'Velox logo', run: () => pickFrom('Style', 'screensaverLogo', SAVER_STYLES), adjust: moveSaverStyle }, 'What the screensaver shows.'),
      ...(pref('screensaverLogo') === 'backdrops' ? [tip(toggleRow('Title and clock', 'screensaverText'), 'The title and the time over the backdrops.')] : []),
      ...(pref('screensaverLogo') === 'spot' ? [tip(cycleRow('Look', 'spotLook', SPOT_LOOKS), 'Spotlight: the poster beside its story and your history with it. Pan: close up across the poster, then the whole of it beside its title.')] : []),
      ...(pref('screensaverLogo') === 'wall' ? [tip(cycleRow('Wall', 'wallLook', WALL_LOOKS), 'Clean wall: a dense, crooked wall of posters with shadows. Brick wall: fly-posted on old brick, torn and fading.')] : []),
      ...(/^(posters|wall|spot)$/.test(pref('screensaverLogo')) ? [tip(toggleRow('Clock', 'screensaverText'), 'The time under the posters.')] : []),
      ...(pref('screensaverLogo') === 'scenes' ? [{ label: 'Scene', value: SAVER_SCENES[pref('screensaverScene')] || 'Random', run: () => pickFrom('Scene', 'screensaverScene', SAVER_SCENES), adjust: moveSaverScene }] : []),
      ...(pref('screensaverLogo') === 'scenes' && /^(random|fireflies)$/.test(pref('screensaverScene'))
        ? [tip(cycleRow('Fireflies scenery', 'flyPlace', Object.assign({ random: 'Random' }, FLY_PLACES)), 'Where the fireflies are: a meadow, a pond that mirrors the sky, or a clearing in the forest. Random changes every few minutes.'),
          tip(cycleRow('Night sky', 'nightSky', nightSkies()), 'The stars over the fireflies, as they are tonight where you are: by the TV\'s time zone, or a part of the world.')] : []),
      ...(pref('screensaverLogo') === 'matrix' ? [
        tip(cycleRow('Reveal backdrops', 'matrixPictures', MATRIX_PICTURES), 'The falling code uncovers backdrops from your library: drawn in the code, or the full picture, which the code then wipes away before the next.'),
        ...(pref('matrixPictures') === 'full' ? [tip(toggleRow('Title', 'screensaverText'), 'The title and year of each picture, while it stands uncovered.')] : []),
        tip(cycleRow('Colour', 'matrixColour', MATRIX_COLOURS), 'Green as in the film, another colour, or all of them in turn.'),
        tip(cycleRow('Rain', 'matrixRain', MATRIX_RAIN), 'How much code falls at once.'),
        tip(cycleRow('Speed', 'matrixSpeed', MATRIX_SPEEDS), 'How fast it falls.'),
        tip(cycleRow('Character size', 'matrixSize', MATRIX_SIZES), 'How large the characters are.'),
        tip(cycleRow('Trails', 'matrixTrail', MATRIX_TRAILS), 'How long a trail each stream leaves behind it.'),
      ] : []),
      tip({ label: 'Preview', value: 'Any key to exit', run: () => showScreensaver() }, 'See it now.'),
    ] },
    { name: 'Account', icon: icons.person, blurb: 'Server, users, servers shared with you, Trakt, signing out and resetting.', single: true, rows: () => [
      // A Home user who isn't the admin sees these but can't change them.
      tip({ label: 'Server', value: session.server ? session.server.name : '—', run: isAdmin() ? switchServer : () => {} },
        isAdmin() ? 'The Plex server Velox plays from. OK looks again or picks another.' : 'The Plex server Velox plays from.'),
      // Plex Home: only when the Home has more than one user.
      ...(home.length > 1 ? [
        tip({ label: 'User', value: session.user ? session.user.title : '—', action: 'Switch', run: pickUser },
          'Each Plex Home user has their own watch history, Continue Watching and settings.'),
        ...(isAdmin() ? [tip(toggleRow('Choose user at start', 'pickUserAtStart'), 'Ask “Who\'s watching?” each time Velox opens.')] : []),
      ] : []),
      isAdmin() ? tip({ label: 'Signed in as', value: session.user ? session.user.title : '—', run: confirmSignOut, action: 'Sign out' }, 'OK signs out of Plex on this TV.')
        : tip({ label: 'Signed in as', value: session.user ? session.user.title : '—', run: () => {} }, 'The Plex account Velox uses.'),
      ...sharedRows(),
      ...traktRows(),
      { heading: 'Reset' },
      tip({ label: 'Reset all settings', value: 'Back to the defaults', run: confirmResetSettings }, 'Everything in Settings as it came. You stay signed in.'),
      tip({ label: 'Reset menu and Home rows', value: 'For ' + (session.user ? session.user.title : 'this user'), run: confirmResetLayout },
        'The usual menu and Home rows, nothing hidden. What you pinned stays pinned.'),
    ] },
    // The server owner's, seldom needed: late in the list.
    ...(isAdmin() ? [{ name: 'File shares', icon: icons.folder, blurb: 'Folders on a NAS or computer, for videos that aren\'t in Plex.', single: true, rows: shareRows }] : []),
    ...(isAdmin() ? [{ name: 'Manage server', icon: icons.stack, blurb: 'Your libraries: new files, details and names, films Plex took for another, and deleting.', single: true, rows: libraryRows }] : []),
    // Focusing a row with qr shows that link as a code on the left, for a phone to scan.
    { name: 'About', icon: icons.info, blurb: 'The version, the source code and supporting Velox.', single: true, rows: () => [
      tip({ label: 'Version', value: VERSION + (DEV ? ' (dev)' : ''), run: () => {} }, 'Velox for Samsung TV.'),
      tip({ label: 'Updates', value: updateLabel(), run: checkUpdate }, 'OK looks on GitHub for a newer Velox and shows what\'s new in it.'),
      tip(toggleRow('Check for updates', 'updateCheck'), 'Look for a newer Velox when it starts, at most twice a day, and say once when there is one.'),
      tip({ label: 'What\'s new', value: newsState || 'In ' + VERSION, run: showNews }, 'What came with the version on this TV.'),
      tip(toggleRow('What\'s new after an update', 'updateNews'), 'Shows it once, the first time Velox opens after an update.'),
      tip({ label: 'Check this TV', value: 'About 2 minutes', run: () => router.push(TvCheckScreen()) },
        'Tries what Velox needs from the TV, plays a few short clips and asks how they looked. At the end, a code to send the result with. Nothing is marked as watched.'),
      tip({ label: 'Source code', value: 'github.com/SuperDOS/velox', run: () => {}, qr: 'https://github.com/SuperDOS/velox' },
        'Velox is free and open source. Releases, changes and bug reports are on GitHub.'),
      tip({ label: 'FFmpeg', value: 'LGPL 2.1 or later', run: () => {}, qr: 'https://github.com/SuperDOS/velox/tree/main/tools/dts' },
        'DTS sound in files on a file share is converted with parts of FFmpeg (ffmpeg.org). Its licence comes with Velox; the source and how it was built are at this address.'),
      tip({ label: 'Trakt', value: 'trakt.tv', run: () => {}, qr: 'https://trakt.tv' },
        'Velox uses Trakt but is not endorsed or certified by Trakt.'),
      tip({ label: 'Support Velox', value: 'ko-fi.com/superdos', run: () => {}, qr: 'https://ko-fi.com/superdos' },
        'If Velox is useful to you, you can buy me a coffee on Ko-fi. Thank you!'),
      tip({ label: 'Performance overlay', value: hudEnabled() ? 'On' : 'Off', run: () => { setHud(!hudEnabled()); build(); } },
        'Frames per second, the slowest frame and how fast a key press shows, in a corner of the screen.'),
    ] },
  ];

  // Each section's icon, by its heading (a category's own icon otherwise).
  const SECTION_ICONS = {
    Video: icons.tv, Audio: icons.audio, Subtitles: icons.subtitles, 'Skipping and rewinding': icons.forward,
    'Intro and credits marks': icons.marks, 'Up next and trailers': icons.upNext, 'Controls and pausing': icons.pauseRect,
    'Starting up': icons.sparkles, Menu: icons.menubar, Shuffle: icons.shuffle, Rows: icons.rowsIcon, Carousel: icons.stack, 'Pressing OK': icons.hand,
    'The TV\'s home bar': icons.homeBar, 'Opening and layout': icons.grid3, Watched: icons.eye,
    'Ratings and awards': icons.star, 'Story and spoilers': icons.book, 'Names and episodes': icons.list, Recaps: icons.restart, 'Requests (Seerr)': icons.plusCircle, 'Cast and activity': icons.people, 'Theme music': icons.audio,
    Theme: icons.palette, 'Size and text': icons.textSize, Focus: icons.scope, 'Posters and badges': icons.picture,
  };

  // A category's sections: its rows split at each heading (rows before the
  // first, a section named as the category).
  function sectionsOf(cat) {
    const all = cat.rows();
    if (cat.single) return [{ name: cat.name, icon: cat.icon, rows: all }];
    const out = [];
    all.forEach(r => {
      if (r.heading && !r.sub) { out.push({ name: r.heading, icon: SECTION_ICONS[r.heading] || cat.icon, rows: [] }); return; }
      if (!out.length) out.push({ name: cat.name, icon: cat.icon, rows: [] });
      out[out.length - 1].rows.push(r);
    });
    return out.filter(sec => sec.rows.some(r => !r.heading));
  }

  // A section's values in short: its first three settings'.
  // (A long value, such as a chapter pattern, is left out.)
  const summary = sec => sec.rows.filter(r => !r.heading && r.value && String(r.value).length <= 40).slice(0, 3).map(r => r.value).join('  ·  ');
  const single = () => sections.length === 1;
  // A section with just one setting (Starting up, Buttons…) is listed as that
  // setting, changed in place, rather than a level of its own.
  const lone = sec => { const rows = sec.rows.filter(r => !r.heading); return rows.length === 1 && rows.length === sec.rows.length ? rows[0] : null; };
  const inPlace = it => it && it.adjust && (level === 'rows' || it.lone);

  // --- Search: every setting by its name, where it is and its help line.

  // Without capitals and accents, and "color" as spelled here.
  const plain = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/color/g, 'colour');

  async function search() {
    const text = await showPrompt({ title: 'Search settings', value: query, placeholder: 'Subtitles, clock, trailers…', phone: true });
    if (text === null || !el.isConnected) return;
    if (!text.trim()) { if (level === 'results') { level = 'cats'; index = 0; build(); } return; }
    query = text.trim();
    level = 'results';
    viaSearch = false;
    index = 1;
    build();
  }

  // Every word has to be there; names come first.
  function find(text) {
    const words = plain(text).split(/\s+/).filter(Boolean);
    const all = (where) => words.every(w => where.indexOf(w) >= 0);
    const hits = [];
    CATEGORIES.forEach((cat, ci) => {
      const secs = sectionsOf(cat);
      secs.forEach((sec, si) => {
        let heading = '';
        sec.rows.forEach(r => {
          if (r.heading) { heading = r.heading; return; }
          const name = plain(r.label), place = name + ' ' + plain([cat.name, sec.name, heading].join(' '));
          if (!all(place + ' ' + plain(r.help) + ' ' + plain(r.value))) return;
          const rank = all(name) ? (name.split(' ').some(w => w.indexOf(words[0]) === 0) ? 0 : 1) : all(place) ? 2 : 3;
          // A category's only section, or a section's only setting, adds nothing to the way there.
          const way = secs.length === 1 || lone(sec) || sec.name === r.label ? cat.name : cat.name + '  ·  ' + sec.name;
          hits.push({ rank, at: hits.length, cat: ci, sec: si, icon: sec.icon, label: r.label, way, help: r.help });
        });
      });
    });
    return hits.sort((a, b) => a.rank - b.rank || a.at - b.at);
  }

  // Where it is, with it focused; Back returns to the results.
  function openHit(hit) {
    hitIndex = index;
    catIndex = hit.cat;
    secIndex = hit.sec;
    sections = sectionsOf(CATEGORIES[catIndex]);
    const sec = sections[secIndex];
    const inList = !single() && lone(sec);
    level = inList ? 'sections' : 'rows';
    index = inList ? secIndex : Math.max(0, sec.rows.findIndex(r => r.label === hit.label));
    viaSearch = true;
    build();
  }

  function enterCategory(i) {
    viaSearch = false;
    catIndex = i;
    secIndex = 0;
    sections = sectionsOf(CATEGORIES[i]);
    level = single() ? 'rows' : 'sections';
    index = 0;
    build();
  }

  function enterSection(i) {
    viaSearch = false;
    secIndex = i;
    level = 'rows';
    index = 0;
    build();
  }

  function build() {
    const cat = CATEGORIES[catIndex];
    sections = sectionsOf(cat);
    secIndex = Math.max(0, Math.min(secIndex, sections.length - 1));
    if (level === 'cats') {
      items = [{ label: 'Search settings', value: '', icon: icons.search, run: search }]
        .concat(CATEGORIES.map((c, i) => ({ label: c.name, value: '', chevron: true, run: () => enterCategory(i) })));
    } else if (level === 'results') {
      const hits = find(query);
      items = [{ label: 'Search again', value: '“' + query + '”', icon: icons.search, run: search,
        help: hits.length ? '' : 'Nothing in Settings matches that. Try fewer words, or another one for it.' }]
        .concat(hits.map(hit => ({ label: hit.label, value: hit.way, icon: hit.icon, help: hit.help, chevron: true, run: () => openHit(hit) })));
    }
    else if (level === 'sections') items = sections.map((sec, i) => lone(sec) ? Object.assign(lone(sec), { lone: true }) : { label: sec.name, value: summary(sec), chevron: true, run: () => enterSection(i) });
    else items = sections[secIndex] ? sections[secIndex].rows : [];
    const inSection = level === 'rows' && !single();
    setText(eyebrow, inSection ? cat.name : level === 'results' ? 'Settings' : '');
    setText(titleEl, level === 'cats' ? 'Settings' : level === 'results' ? 'Search' : inSection ? sections[secIndex].name : cat.name);
    list.innerHTML = '';
    index = Math.max(0, Math.min(index, items.length - 1));
    if (items[index] && items[index].heading) index = nextRow(index, 1);
    items.forEach(it => {
      if (it.heading) { it.el = h('div', 'setting-head', list); it.el.textContent = it.heading; return; }
      it.el = h('div', 'setting' + (inPlace(it) ? ' setting-adjust' : ''), list);
      h('span', 'setting-label', it.el).textContent = it.label;
      const value = h('span', 'setting-value', it.el);
      if (it.adjust) h('i', 'setting-step', value).innerHTML = icons.chevronLeft;
      h('span', 'setting-text', value).textContent = it.value + (it.action ? '  ·  ' + it.action : '');
      if (it.adjust) h('i', 'setting-step', value).innerHTML = icons.chevronRight;
      if (it.slider) {
        // A colour track under the row with a marker at the value (Hue, Saturation, Brightness).
        const bar = h('i', 'setting-bar', it.el);
        bar.style.background = it.slider.track;
        h('i', 'setting-thumb', bar).style.left = (it.slider.pos * 100).toFixed(1) + '%';
      }
      if (it.swatches) {
        const row = h('span', 'swatches', value);
        it.swatches.forEach(sw => {
          const dot = h('i', 'swatch' + (sw.on ? ' on' : ''), row);
          dot.style.background = sw.hex;
        });
      }
      if (it.chevron) h('i', 'setting-chevron', value).innerHTML = icons.chevronRight;
    });
    render();
  }

  // Hide spoilers: Off, Summaries, + pictures, + titles (three prefs, each
  // level adding to the one before).
  function spoilerRow() {
    const keys = ['hideSpoilers', 'spoilerPictures', 'spoilerTitles'];
    const names = ['Off', 'Summaries', 'Summaries and pictures', 'Summaries, pictures and titles'];
    const level = () => { let n = 0; while (n < keys.length && pref(keys[n])) n++; return n; };
    const move = dir => {
      const n = (level() + dir + names.length) % names.length;
      keys.forEach((k, i) => setPref(k, i < n));
      republishPreview(); // the TV's home bar blurs pictures and titles too
      build();
    };
    return { label: 'Hide spoilers', value: names[level()], run: () => move(1), adjust: move };
  }

  // Seconds the player's skip buttons jump; ◀▶ or OK steps through SKIP_STEPS.
  function stepRow(label, key) {
    const move = dir => {
      const i = Math.max(0, SKIP_STEPS.indexOf(pref(key)));
      setPref(key, SKIP_STEPS[(i + dir + SKIP_STEPS.length) % SKIP_STEPS.length]);
      build();
    };
    return { label, value: pref(key) + ' seconds', run: () => move(1), adjust: move };
  }

  // Overview text on Home and the show, season and episode pages.
  function moveTextSize(dir) {
    const keys = Object.keys(TEXT_SIZES);
    const i = Math.max(0, keys.indexOf(pref('textSize')));
    setPref('textSize', keys[Math.max(0, Math.min(keys.length - 1, i + dir))]);
    build();
  }

  // Hue, Saturation and Brightness on ◀▶ for one of the custom theme's
  // colours; set(hex, hsb) saves a change.
  const HSB_STEP = { h: 10, s: 5, b: 2 };
  const HSB_MAX = { h: 360, s: 100, b: 100 };
  function hsbRows(hsb, set) {
    // Each slider's track shows what moving along it does to the colour.
    const tracks = {
      h: 'linear-gradient(90deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
      s: 'linear-gradient(90deg, ' + fromHsb({ h: hsb.h, s: 0, b: hsb.b }) + ', ' + fromHsb({ h: hsb.h, s: 100, b: hsb.b }) + ')',
      b: 'linear-gradient(90deg, #000, ' + fromHsb({ h: hsb.h, s: hsb.s, b: 100 }) + ')',
    };
    return [['h', 'Hue', v => v + '°'], ['s', 'Saturation', v => v + '%'], ['b', 'Brightness', v => v + '%']].map(([k, label, fmt]) => {
      const move = dir => {
        const next = Object.assign({}, hsb);
        next[k] = k === 'h' ? (hsb.h + dir * HSB_STEP.h + 360) % 360 : Math.max(0, Math.min(HSB_MAX[k], hsb[k] + dir * HSB_STEP[k]));
        set(fromHsb(next), next);
        build();
      };
      return { label, value: fmt(hsb[k]), run: () => move(1), adjust: move, slider: { pos: hsb[k] / HSB_MAX[k], track: tracks[k] } };
    });
  }

  // Settings → Theme. Presets switch on ◀▶ (live). Custom adds an editor: pick
  // a colour with ◀▶ on "Edit", then Hue, Saturation and Brightness on ◀▶
  // (the screen itself is the preview), or copy a preset in with "Start from".
  let pendingSize = UI_SIZES[pref('uiSize')] ? Number(pref('uiSize')) : 100; // Interface size, before OK
  let editRole = 'bg';
  let copyFrom = 'velox';
  // The exact values being edited: re-deriving them from the rounded hex each
  // step would drift (and lose the hue of a grey).
  let editing = { role: '', hex: '', hsb: null };
  function themeRows() {
    const ids = themeIds();
    const moveTheme = dir => { setTheme(ids[(ids.indexOf(themeId()) + dir + ids.length) % ids.length]); build(); };
    const rows = [
      { heading: 'Theme' },
      { label: 'Theme', value: themeName(), run: () => moveTheme(1), adjust: moveTheme },
      { label: 'Background', value: ambientOn() ? 'Artwork colours' : 'Theme colour', run: () => { setAmbient(!ambientOn()); build(); } },
      // ◀▶ picks a swatch (live preview), OK cycles.
      { label: 'Accent colour', value: accentName(), swatches: accents(), run: () => { nextAccent(); build(); },
        adjust: dir => { setAccent(accentIndex() + dir); build(); } },
    ];
    if (themeId() !== 'custom') {
      rows.push({ label: 'Customise', value: 'Make your own from ' + themeName(), run: () => { setTheme('custom'); build(); } });
      return rows;
    }
    const c = customTheme();
    const roles = Object.keys(ROLES);
    const moveRole = dir => { editRole = roles[(roles.indexOf(editRole) + dir + roles.length) % roles.length]; build(); };
    rows.push({ heading: 'Custom colours', sub: true });
    rows.push({ label: 'Edit', value: ROLES[editRole] + '  ' + c[editRole], run: () => moveRole(1), adjust: moveRole,
      swatches: roles.map(r => ({ hex: c[r], on: r === editRole })) });
    if (editing.role !== editRole || editing.hex !== c[editRole]) editing = { role: editRole, hex: c[editRole], hsb: toHsb(c[editRole]) };
    rows.push(...hsbRows(editing.hsb, (hex, next) => {
      editing = { role: editRole, hex, hsb: next };
      setCustomColor(editRole, hex);
    }));
    const presets = Object.keys(THEMES);
    const moveCopy = dir => { copyFrom = presets[(presets.indexOf(copyFrom) + dir + presets.length) % presets.length]; build(); };
    rows.push({ label: 'Start from', value: THEMES[copyFrom].name, action: 'OK copies its colours', adjust: moveCopy,
      swatches: ['bg', 'surface', 'text', 'accent'].map(r => ({ hex: THEMES[copyFrom][r] })),
      run: () => { copyIntoCustom(copyFrom); build(); } });
    return rows;
  }

  // A regular expression matched (ignoring case) against chapter names, typed
  // here or changed on a phone or computer; empty goes back to the default.
  function patternRow(label, key) {
    const edit = async (title = label, value = pref(key)) => {
      const text = await showPrompt({ title, value, placeholder: 'Empty: the default pattern', phone: true });
      if (text === null) return;
      if (text) {
        try { new RegExp(text, 'i'); } catch (e) { edit('Not a valid pattern, try again', text); return; }
      }
      setPref(key, text || undefined);
      build();
    };
    const v = pref(key);
    return { label, value: v.length > 34 ? v.slice(0, 33) + '…' : v, run: () => edit() };
  }

  // Steps a pref through the keys of a { value: label } map, wrapping around.
  function cycle(key, map, dir) {
    const keys = Object.keys(map);
    const i = Math.max(0, keys.indexOf(String(pref(key))));
    setPref(key, keys[(i + dir + keys.length) % keys.length]);
    build();
  }
  function moveOriginalTitle(dir) {
    const keys = Object.keys(ORIGINAL_TITLES);
    setPref('originalTitle', keys[(keys.indexOf(originalTitleMode()) + dir + keys.length) % keys.length]);
    build();
  }
  // ◀▶ step through the values; OK the next one, or with a long list
  // (more than LIST_FROM) a list to pick from.
  function cycleRow(label, key, map) {
    const keys = Object.keys(map);
    const run = keys.length > LIST_FROM ? () => pickFrom(label, key, map) : () => cycle(key, map, 1);
    return { label, value: map[pref(key)] || map[keys[0]], run, adjust: dir => cycle(key, map, dir) };
  }
  // Expand cards: on (true) is how it was before there were two ways.
  const expandNow = () => pref('expandCards') === 'move' ? 'move' : pref('expandCards') ? 'rest' : 'off';
  function moveExpand(dir) {
    const keys = Object.keys(EXPANDS);
    setPref('expandCards', { off: false, rest: true, move: 'move' }[keys[(keys.indexOf(expandNow()) + dir + keys.length) % keys.length]]);
    build();
  }

  // Startup animation: which one, or off (a setting of its own from before there were more).
  function openingRow() {
    const keys = Object.keys(OPENINGS);
    const now = pref('startupAnimation') ? (OPENINGS[pref('startupStyle')] ? pref('startupStyle') : 'classic') : 'off';
    const choose = k => {
      setPref('startupAnimation', k !== 'off');
      if (k !== 'off') setPref('startupStyle', k);
      build();
    };
    return { label: 'Startup animation', value: OPENINGS[now],
      run: () => showMenu({ title: 'Startup animation', items: keys.map(k => ({ label: OPENINGS[k], on: k === now, run: () => choose(k) })) }),
      adjust: dir => choose(keys[(keys.indexOf(now) + dir + keys.length) % keys.length]) };
  }
  function pickFrom(title, key, map) {
    const now = String(pref(key));
    showMenu({ title, items: Object.keys(map).map(k => ({ label: map[k], on: k === now,
      run: () => { setPref(key, k); build(); } })) });
  }
  // Navigation sounds: a change plays OK's sound at the new level.
  const moveSound = (key, map, dir) => {
    cycle(key, map, dir);
    if (pref('uiSounds') !== 'off') setTimeout(() => previewSound('select'), 150);
  };
  const moveThemeVolume = dir => {
    const k = Object.keys(THEME_VOLUMES).map(Number);
    const i = Math.max(0, k.indexOf(Number(pref('themeVolume'))));
    setPref('themeVolume', k[Math.max(0, Math.min(k.length - 1, i + dir))]);
    themeVolumeChanged();
    build();
  };
  const moveSaverScene = dir => cycle('screensaverScene', SAVER_SCENES, dir);
  const moveSaverStyle = dir => cycle('screensaverLogo', SAVER_STYLES, dir);

  function moveDensity(dir) {
    const i = Math.max(0, DENSITY_STEPS.indexOf(pref('libraryDensity')));
    setPref('libraryDensity', DENSITY_STEPS[Math.max(0, Math.min(DENSITY_STEPS.length - 1, i + dir))]);
    build();
  }

  // Home → Rows in the home bar: ticks over Home's rows (as Home last showed them).
  function previewRowsLabel() {
    const on = previewChoices().filter(c => c.on).map(c => c.title);
    return on.length ? on.join(', ') : 'None';
  }
  function pickPreviewRows() {
    const choices = previewChoices();
    if (!choices.length) { showMenu({ title: 'Rows in the home bar', subtitle: 'Open Home once first, so Velox knows its rows.', items: [{ icon: icons.check, label: 'OK', run: () => {} }] }); return; }
    const items = choices.map(c => {
      const it = { label: c.title, on: c.on, stay: true, run: () => {
        if (!it.on && items.filter(x => x.on).length >= PREVIEW_MAX) return; // full
        it.on = !it.on;
      } };
      return it;
    });
    showMenu({ title: 'Rows in the home bar', subtitle: 'Up to ' + PREVIEW_MAX + ', in Home\'s order', items, oneLine: true,
      onClose: () => {
        setPref('previewRows', choices.filter((c, i) => items[i].on).map(c => c.id));
        republishPreview();
        if (el.isConnected) build();
      } });
  }

  function rowsLabel() {
    const r = homeRows();
    if (!r.order.length && !r.hidden.length) return 'As Plex orders them';
    return r.hidden.length ? r.hidden.length + ' hidden' : 'Your order';
  }
  // Home's top bar for this user: OK shows or hides an entry, ◀ ▶ move it.
  // Your picture (with a Plex Home) stays first; it can be hidden, Settings can't. Under Pinned, ◀ ▶ moves a collection or playlist, and OK unpins it.
  function topBarLabel() {
    const t = topBar();
    if (!t.order.length && !t.hidden.length) return 'The usual order';
    return t.hidden.length ? t.hidden.length + ' hidden' : 'Your order';
  }
  // Audio and subtitles by library: the preferred language, then each movie
  // and TV library's audio and subtitles in it (player/tracks.js).
  // kind: 'audio' (the preferred language and each library's audio) or
  // 'subtitles' (each library's subtitles).
  function pickRecapLanguage() {
    const now = pref('recapSubLanguage') || '';
    showMenu({
      title: 'Recap subtitle language', subtitle: 'English when a recap hasn\'t it',
      items: [{ label: 'As your subtitles (' + languageName(pref('preferredLanguage')) + ')', on: !now, run: () => { setPref('recapSubLanguage', ''); build(); } }]
        .concat(LANGUAGES.slice().sort((a, b) => a[1].localeCompare(b[1])).map(([code, name]) => ({ label: name, on: code === now, run: () => { setPref('recapSubLanguage', code); build(); } }))),
    });
  }
  // Your Plex account's audio and subtitle settings (plex.tv), under
  // Playback → Audio and → Subtitles.
  let tracks = null; // the account's profile, once read
  let tracksFailed = false;
  let tracksLoading = null;
  // which: 'audio' (its language) or 'subtitles' (theirs, when they show, SDH, forced).
  function trackRows(which) {
    const audio = which === 'audio';
    if (!tracks) {
      if (!tracksFailed && !tracksLoading) tracksLoading = trackSettings().then(p => { tracks = p; if (el.isConnected) build(); }, () => { tracksFailed = true; if (el.isConnected) build(); });
      return [{ label: audio ? 'Audio language' : 'Subtitle language', value: tracksFailed ? 'Plex didn\u2019t answer' : 'Looking\u2026', run: () => {} }];
    }
    const ACCOUNT = ' Your Plex account\u2019s setting: all Plex apps use it.';
    const change = (field, value) => {
      const was = tracks[field];
      tracks[field] = value;
      build();
      setTrackSetting(field, value).catch(() => { tracks[field] = was; if (el.isConnected) build(); });
    };
    const step = (field, map) => dir => {
      const keys = Object.keys(map).map(Number);
      change(field, keys[(Math.max(0, keys.indexOf(Number(tracks[field]))) + dir + keys.length) % keys.length]);
    };
    const pickTag = (field, title) => {
      const now = tracks[field] || '';
      showMenu({ title, oneLine: true, items: languageList(now).map(l => ({ label: l.name, on: l.tag === now, run: () => change(field, l.tag) })) });
    };
    const modeRow = (label, field, map, help) => tip({ label, value: map[tracks[field]] || map[0], run: () => step(field, map)(1), adjust: step(field, map) }, help + ACCOUNT);
    if (audio) {
      return [tip({ label: 'Audio language', value: tagName(tracks.defaultAudioLanguage), run: () => pickTag('defaultAudioLanguage', 'Audio language') },
        'Titles start with audio in this language when they have it.' + ACCOUNT)];
    }
    return [
      tip({ label: 'Subtitle language', value: tagName(tracks.defaultSubtitleLanguage), run: () => pickTag('defaultSubtitleLanguage', 'Subtitle language') },
        'The language subtitles are picked in.' + ACCOUNT),
      modeRow('Show subtitles', 'autoSelectSubtitle', SUBTITLE_MODES, 'When titles start with subtitles on, in your subtitle language.'),
      modeRow('SDH subtitles', 'defaultSubtitleAccessibility', SDH_MODES, 'Subtitles for the deaf and hard of hearing, with sounds like [door slams].'),
      modeRow('Forced subtitles', 'defaultSubtitleForced', FORCED_MODES, 'Short subtitles only for signs and lines in another language.'),
    ];
  }

  async function pickMenuIcons() {
    const secs = await session.server.sections().catch(() => []);
    const entries = secs.map(s => ({ key: 'section:' + s.key, title: s.title, usual: usualIcon(s) }))
      .concat(barShelves().map(sh => ({ key: shelfKey(sh), title: sh.title, usual: usualIcon(sh) })))
      .concat(inHomeMenu().map(x => ({ key: x.navId, title: x.title, usual: usualIcon({ share: true }) })));
    if (entries.length && el.isConnected) editIcons(entries, () => { if (el.isConnected) build(); });
  }

  let barSections = null;
  async function editTopBar(focus = 0) {
    if (!barSections) barSections = await session.server.sections().catch(() => []);
    const entries = barSections.map(s => ({ navId: 'section:' + s.key, title: s.title }))
      .concat([{ navId: 'shelves', title: 'Pinned' }])
      .concat(inHomeMenu().map(x => ({ navId: x.navId, title: x.title })))
      .concat(NAV_ICONS.map(([id, title]) => ({ navId: id, title: title + (id === 'collections' || id === 'playlists' ? '  (when there are any)' : '') })));
    const list = arrangeNav(entries, { keepHidden: true });
    const ids = list.map(e => e.navId);
    let menu = null;
    // Menu rows: the entries, with the pinned ones listed under Pinned.
    const rows = cachedHomeUsers().length > 1 ? [{ entry: { navId: 'profile', title: 'Profile (switch user)' }, i: -1 }] : [];
    const lead = rows.length;
    list.forEach((e, i) => {
      rows.push({ entry: e, i });
      if (e.navId === 'shelves') barShelves().forEach(sh => rows.push({ shelf: sh }));
    });
    const reopen = row => { menu.close(); editTopBar(row); };
    const items = rows.map((r, ri) => {
      if (r.shelf) {
        const sh = r.shelf;
        return {
          icon: shelfIcon(sh),
          label: sh.title,
          className: 'menu-nested',
          run() { unpinShelf(sh.ratingKey); reopen(Math.min(ri, rows.length - 2)); },
          adjust: dir => { if (moveShelf(sh.ratingKey, dir)) reopen(ri + dir); },
        };
      }
      const e = r.entry, i = r.i;
      const fixed = !!UNHIDEABLE[e.navId];
      const shown = fixed || topBar().hidden.indexOf(e.navId) === -1;
      return {
        icon: shown ? icons.eye : icons.eyeOff,
        label: e.title + (fixed ? '  (always shown)' : ''),
        stay: true,
        run() {
          if (fixed) return;
          const t = topBar();
          t.hidden = shown ? t.hidden.concat([e.navId]) : t.hidden.filter(id => id !== e.navId);
          if (!t.order.length && i >= 0) t.order = ids.slice();
          setTopBar(t);
          reopen(ri);
        },
        adjust: i < 0 ? undefined : dir => {
          const j = i + dir;
          if (j < 0 || j >= ids.length) return;
          const t = ids[i]; ids[i] = ids[j]; ids[j] = t;
          setTopBar({ order: ids, hidden: topBar().hidden });
          // Where the moved entry lands, counting the pinned rows under Pinned.
          const pinned = barShelves().length;
          let row = lead;
          for (let k = 0; k < j; k++) row += 1 + (ids[k] === 'shelves' ? pinned : 0);
          reopen(row);
        },
      };
    }).concat([null, { label: 'Back to the usual order, all shown', run: () => { setTopBar({ order: [], hidden: [] }); build(); } }]);
    menu = showMenu({ title: 'Menu entries', subtitle: 'OK shows, hides or unpins  ·  ◀ ▶ move up or down', items, focus, onClose: build, oneLine: true });
  }

  // Home, or a library to open at launch (Back from it goes to Home).
  let sectionList = null;
  function startLabel() {
    const s = pref('startupSection');
    if (!s || s === 'home') return 'Home';
    if (s === 'explore') return 'Explore';
    if (s.shelf) return s.title;
    const found = (sectionList || []).find(x => x.key === s.key);
    return (found || s).title || 'Home';
  }
  async function pickStart() {
    try {
      if (!sectionList) sectionList = await session.server.sections();
    } catch (e) {
      error('sections for startup failed', e);
      sectionList = [];
    }
    const cur = pref('startupSection');
    const set = v => { setPref('startupSection', v); build(); };
    const items = [{ label: 'Home', on: !cur || cur === 'home', run: () => set('home') },
      { label: 'Explore', on: cur === 'explore', run: () => set('explore') }]
      .concat(sectionList.map(s => ({ label: s.title, on: cur && cur.key === s.key, run: () => set({ key: s.key, title: s.title, type: s.type }) })))
      .concat(barShelves().map(sh => ({ label: sh.title + '  (pinned)', on: cur && cur.shelf === sh.ratingKey, run: () => set({ shelf: sh.ratingKey, title: sh.title }) })));
    showMenu({ title: 'Start on', items });
  }

  // OK lists the qualities with a check on the current one (◀▶ still step).
  function pickQuality() {
    showMenu({
      title: 'Streaming quality', subtitle: 'Original plays the file as it is; lower makes Plex convert it',
      items: QUALITIES.map(q => ({ label: qualityLabel(q.id), on: q.id === pref('quality'), run: () => { setPref('quality', q.id); build(); } })),
    });
  }

  function moveQuality(dir) {
    const i = Math.max(0, QUALITIES.findIndex(q => q.id === pref('quality')));
    setPref('quality', QUALITIES[(i + dir + QUALITIES.length) % QUALITIES.length].id);
    build();
  }

  // How often Home and the library grids look for new media while you're on them.
  function refreshRow() {
    const move = dir => {
      const i = Math.max(0, HOME_REFRESH_STEPS.indexOf(pref('homeRefresh')));
      setPref('homeRefresh', HOME_REFRESH_STEPS[(i + dir + HOME_REFRESH_STEPS.length) % HOME_REFRESH_STEPS.length]);
      build();
    };
    const m = pref('homeRefresh');
    return { label: 'Auto-refresh', value: m ? 'Every ' + (m === 1 ? 'minute' : m + ' minutes') : 'Only when opened', run: () => move(1), adjust: move };
  }

  function saverTime(m) {
    if (m < 1) return Math.round(m * 60) + ' seconds';
    return m === 1 ? '1 minute' : m + ' minutes';
  }

  function screensaverRow() {
    const move = dir => {
      const i = Math.max(0, SCREENSAVER_STEPS.indexOf(pref('screensaver')));
      setPref('screensaver', SCREENSAVER_STEPS[(i + dir + SCREENSAVER_STEPS.length) % SCREENSAVER_STEPS.length]);
      build();
    };
    const m = pref('screensaver');
    return { label: 'Screensaver', value: m ? 'After ' + saverTime(m) : 'Off', run: () => move(1), adjust: move };
  }

  // Up next: how long the countdown runs before the next episode plays, or off.
  // Passout protection: how long autoplay runs with no key press before asking.
  function stillWatchingRow() {
    const move = dir => {
      const i = Math.max(0, STILL_WATCHING_STEPS.indexOf(pref('stillWatching')));
      setPref('stillWatching', STILL_WATCHING_STEPS[(i + dir + STILL_WATCHING_STEPS.length) % STILL_WATCHING_STEPS.length]);
      build();
    };
    const hrs = pref('stillWatching');
    return { label: 'Still watching?', value: hrs ? 'Ask after ' + hrs + (hrs === 1 ? ' hour' : ' hours') : 'Never ask', run: () => move(1), adjust: move };
  }

  // ...or after a number of episodes autoplayed in a row.
  function stillWatchingEpisodesRow() {
    const steps = STILL_WATCHING_EPISODES;
    const move = dir => {
      const i = Math.max(0, steps.indexOf(pref('stillWatchingEpisodes')));
      setPref('stillWatchingEpisodes', steps[(i + dir + steps.length) % steps.length]);
      build();
    };
    const n = pref('stillWatchingEpisodes');
    return { label: 'Still watching? by episodes', value: n ? 'Ask after ' + n + ' episodes' : 'No limit', run: () => move(1), adjust: move };
  }

  function trailersRow() {
    const move = dir => { setPref('cinemaTrailers', (pref('cinemaTrailers') + dir + 6) % 6); build(); };
    const n = pref('cinemaTrailers');
    return { label: 'Cinema trailers', value: n ? n + (n === 1 ? ' trailer' : ' trailers') + ' and the server\'s pre-roll' : 'Off', run: () => move(1), adjust: move };
  }

  function autoplayRow() {
    const move = dir => {
      const i = Math.max(0, AUTOPLAY_STEPS.indexOf(pref('autoplay')));
      setPref('autoplay', AUTOPLAY_STEPS[(i + dir + AUTOPLAY_STEPS.length) % AUTOPLAY_STEPS.length]);
      build();
    };
    const s = pref('autoplay');
    return { label: 'Autoplay next episode', value: s ? 'After ' + s + ' seconds' : 'Off', run: () => move(1), adjust: move };
  }

  // Trakt (js/trakt.js): this user's own.
  let traktCheck = '';
  function traktRows() {
    const a = trakt.account(), who = home.length > 1 && session.user ? ' For ' + session.user.title + ' only.' : '';
    const connect = async () => {
      traktCheck = 'Asking Trakt…'; build();
      try { await showTraktCode(); traktCheck = ''; } catch (e) { traktCheck = e.message; }
      if (el.isConnected) build();
    };
    if (!a || a.lost) return [{ heading: 'Trakt' }, tip({ label: 'Connect Trakt', value: traktCheck || (a ? 'Signed out: connect again' : 'Not connected'), run: connect },
      'The films and episodes you watch in Velox go to your Trakt account as you watch them. You type a code on your phone; no Plex Pass or Trakt VIP needed.' + who)];
    return [{ heading: 'Trakt' },
      tip({ label: 'Connected as', value: a.name || 'Trakt', action: 'Disconnect', run: () => showMenu({ title: 'Disconnect Trakt?', subtitle: 'What Trakt already has stays there.', start: 0, items: [
        { icon: icons.restart, label: 'Stay connected', run: () => {} },
        { icon: icons.close, label: 'Disconnect', run: () => { trakt.disconnect(); build(); } },
      ] }) }, 'The Trakt account your watching goes to.' + who),
      tip({ label: 'Trakt logging', value: a.off ? 'Muted' : 'On', run: () => { trakt.setMuted(!a.off); build(); } },
        'Films and episodes, as they start, pause and end. Muted: nothing is sent until you turn it on again, here or in the player\'s Options. Trakt counts them as watched from 80%. Trailers and files from a share aren\'t sent.'),
    ];
  }

  // Manage server: each of its own libraries (libraryMenu), and Check matches
  // (plex/matchcheck.js). What's under way goes on after leaving Settings.
  function libraryRows() {
    const server = session.server;
    libs.redraw = build; // the Settings that's open now
    // The libraries come in above the focused row: it goes to the first of them,
    // or stays on the row it had been moved to.
    libs.filled = n => { if (level === 'rows' && CATEGORIES[catIndex].name === 'Manage server') index = index <= 2 ? 0 : index + n; };
    if (!libs.of || libs.of !== server) Object.assign(libs, { of: server, list: [], state: {}, odd: null, checking: '', failed: '', asked: 0 });
    // Asked again now and then: for a library added since, or when it didn't answer.
    if (server && Date.now() - libs.asked > 60000) {
      libs.asked = Date.now();
      server.sections().then(list => { if (libs.of === server) { if (!libs.list.length) libs.filled(list.length); libs.list = list; libs.unread = false; libs.redraw(); } },
        e => { error('libraries not read', e); if (libs.of === server) { libs.unread = true; libs.redraw(); } });
    }
    return [{ heading: 'Libraries', sub: true }]
      .concat(libs.list.map(s => tip({ label: s.title, value: libs.state[s.key] || (s.type === 'show' ? 'TV shows' : 'Movies'), run: () => libraryMenu(server, s) },
        'OK to look for new files, fetch its details again, rename it or choose its icon.')))
      .concat(libs.unread && !libs.list.length ? [tip({ label: 'The libraries couldn\'t be read', value: 'Try again', run: () => { libs.asked = 0; build(); } }, 'The server didn\'t answer.')] : [])
      .concat([
        { heading: 'Wrong titles', sub: true },
        tip({ label: 'Check matches', value: libs.checking || (libs.odd ? (libs.odd.length ? libs.odd.length + ' to look at' : 'All look right') : libs.failed || 'Movies'), run: () => (libs.odd && libs.odd.length ? oddList() : lookForOdd(server)) },
          'Compares each movie\'s file name with the title Plex gave it, and lists those that don\'t go together. Nothing changes until you choose a match.'),
        { heading: 'Deleting', sub: true },
        tip({ label: 'Delete in the item menu', value: pref('allowDelete') ? 'Movies, shows, seasons and episodes' : 'Off',
          run: () => { setPref('allowDelete', !pref('allowDelete')); build(); } },
        '“Delete…” in the item menu of movies, episodes, seasons and whole shows. It deletes their files from the server too.'),
      ]);
  }
  function libraryMenu(server, s, focus = 0) {
    const key = 'section:' + s.key, say = text => { if (libs.of === server) { libs.state[s.key] = text; libs.redraw(); } };
    const again = at => libraryMenu(server, s, at);
    showMenu({ title: s.title, subtitle: s.type === 'show' ? 'TV shows' : 'Movies', focus, items: [
      { icon: icons.search, label: 'Scan for new files', run: () => scanLibrary(server, s) },
      { icon: icons.restart, label: 'Refresh all metadata…', run: () => showMenu({ title: 'Refresh everything in ' + s.title + '?', start: 0, onBack: () => again(1),
        subtitle: 'Plex fetches all details and pictures again. That can take hours in a big library; you can go on watching.', items: [
          { icon: icons.close, label: 'Not now', run: () => again(1) },
          { icon: icons.restart, label: 'Refresh all', run: () => server.refreshAll(s.key).then(() => say('Plex is refreshing it'), e => { error('refresh all failed', e); say('Plex didn\'t refresh it'); }) },
        ] }) },
      { icon: icons.sort, label: 'Rename…', run: () => renameLibrary(server, s, say) },
      { icon: givenIcon(key) || usualIcon(s), label: 'Icon in the menu…', run: () => pickIcon({ key, title: s.title, usual: usualIcon(s), done: () => again(3), back: () => again(3) }) },
    ] });
  }
  async function renameLibrary(server, s, say) {
    const name = ((await showPrompt({ title: 'Rename ' + s.title + ', for everyone', value: s.title, placeholder: 'Library name' })) || '').trim();
    if (!name || name === s.title) return;
    try {
      await server.renameLibrary(s, name);
      server.invalidate();
      touchTopBar(); // Home's menu has the name
      libs.list = libs.list.map(x => (x.key === s.key ? Object.assign({}, x, { title: name }) : x));
      libs.asked = 0;
      say('Renamed');
    } catch (e) {
      error('rename library failed', e);
      say('Plex didn\'t rename it');
    }
  }
  async function scanLibrary(server, s) {
    if (/^Scanning/.test(libs.state[s.key] || '')) return;
    const say = text => { if (libs.of === server) { libs.state[s.key] = text; libs.redraw(); } };
    const count = () => server.items(s.key, 0, 0).then(r => r.total);
    say('Scanning…');
    let asked = false, missed = 0;
    try {
      const before = await count();
      await server.scan(s.key);
      asked = true;
      // A small scan may be over before it's first asked about.
      for (let n = 0; n < 400; n++) {
        await new Promise(r => setTimeout(r, n ? 3000 : 1500));
        // A busy server may miss a question or two: the scan goes on.
        const on = await server.scanning(s.key).then(r => { missed = 0; return r; }, e => { if (++missed > 5) throw e; return true; });
        if (!on) break;
      }
      const more = await count() - before;
      server.invalidate();
      say('Scanned  ·  ' + (more > 0 ? more + ' more' : more < 0 ? -more + ' fewer' : 'same number of titles'));
    } catch (e) {
      error('library scan failed', e);
      say(asked ? 'Asked to scan, but Plex stopped answering' : 'Plex didn\'t scan it');
    }
  }
  async function lookForOdd(server) {
    if (libs.checking) return;
    const say = text => { if (libs.of === server) { libs.checking = text; libs.redraw(); } };
    libs.failed = '';
    say('Looking…');
    try {
      const odd = await checkMatches(server, text => say('Looking…  ' + text), () => libs.of !== server);
      if (libs.of !== server) return;
      libs.odd = odd;
      say('');
    } catch (e) {
      error('match check failed', e);
      if (libs.of === server) libs.failed = 'That didn\'t work  ·  OK tries again'; // in its row: Settings may be closed by now
      say('');
    }
  }
  const plexTitle = it => it.title + (it.year ? ' (' + it.year + ')' : '');
  function oddList(focus = 0) {
    const server = libs.of, gone = o => { libs.odd = libs.odd.filter(x => x !== o); libs.redraw(); };
    const again = at => { if (libs.odd.length) oddList(Math.min(at, libs.odd.length - 1)); };
    showMenu({ title: 'Check matches', subtitle: 'The file  →  what Plex says it is', fit: true, center: true, focus,
      items: libs.odd.map((o, i) => ({ icon: o.doubt > 1 ? icons.info : icons.film, label: o.file + (o.year ? ' (' + o.year + ')' : '') + '  →  ' + plexTitle(o.item), run: () => showMenu({
        title: o.file, subtitle: 'Plex says: ' + plexTitle(o.item), onBack: () => again(i), items: [
          { icon: icons.search, label: 'Fix match…', run: () => {
            // Whichever you pick there is right: not asked about again.
            const done = guid => { keepMatch(server, { ratingKey: o.item.ratingKey, guid }); server.invalidate(); gone(o); again(i); };
            fixMatch(o.item, done, () => done(o.item.guid));
          } },
          { icon: icons.check, label: 'This is right', run: () => { keepMatch(server, o.item); gone(o); again(i); } },
          { icon: icons.film, label: 'Go to details', run: () => openItem(o.item) },
        ] }) })).concat([null, { icon: icons.restart, label: 'Look again', run: () => { libs.odd = null; lookForOdd(server); } }]) });
  }

  // File shares (js/shares.js): the ones added, then adding one.
  function shareRows() {
    return shares().map(a => isForeign(a) ? tip({ label: 'Another account\'s file share', value: 'Not shown to you', run: () => foreignMenu(a) },
      'Added by somebody signed in to Plex here before. Only they can open it. OK removes it from this TV.') : tip({ label: a.name, value: shareState[a.id] || whereIs(a), run: () => shareMenu(a) },
      'A file share: ' + whereIs(a) + '. ' + seers(a) + 'OK checks, changes or removes it.'))
      .concat([
        tip({ label: 'Add a file share', value: 'NAS or computer', run: addShare },
          'A shared folder on your network (SMB), opened by the TV itself. Its videos play as they are, without Plex, so the TV has to know the format. The password is kept on this TV: a user who can only read the videos is best.'),
      ]);
  }

  // Typed at once, or picked once the network has been looked through (that takes
  // some seconds); then who you are there.
  function addShare() {
    const menu = showMenu({ title: 'Add a file share', subtitle: 'Looking for more on your network…', fit: true, items: [
      { icon: icons.gear, label: 'Type the address…', run: () => editShare({}) },
    ] });
    if (!looking) looking = findServers().finally(() => { looking = null; });
    looking.then(found => {
      menu.setSubtitle(found.length ? 'These share files on your network' : 'Nothing on your network says it shares files');
      menu.add(found.map(s => ({ icon: icons.folder, label: s.name ? s.name + '  ·  ' + s.host : s.host, run: () => editShare({ host: s.host }) })));
    }, e => menu.setSubtitle(e.message));
  }

  function foreignMenu(a) {
    showMenu({ title: 'Another account\'s file share', subtitle: 'Removing it forgets its address and password on this TV.', items: [
      { icon: icons.restart, label: 'Keep it', run: () => {} },
      { icon: icons.close, label: 'Remove', run: () => { removeShare(a.id); build(); } },
    ] });
  }

  function shareMenu(a) {
    showMenu({ title: a.name, subtitle: whereIs(a), items: [
      { icon: icons.check, label: 'Check it', run: () => checkOne(a) },
      cachedHomeUsers().length > 1 && { icon: icons.people, label: 'Who sees it…', run: () => chooseSeers(a.id) },
      { icon: icons.gear, label: 'Change…', run: () => editShare(a) },
      { icon: icons.close, label: 'Remove', run: () => { removeShare(a.id); delete shareState[a.id]; build(); } },
    ].filter(Boolean) });
  }

  // 'Seen by Anna and Bo. ', with a Plex Home of more than one.
  function seers(a) {
    const home = cachedHomeUsers();
    if (home.length < 2) return '';
    const names = home.filter(u => seenBy(a, u.uuid)).map(u => u.title);
    if (names.length === home.length) return 'Seen by everyone. ';
    return names.length ? 'Seen by ' + names.join(', ').replace(/, ([^,]*)$/, ' and $1') + '. ' : 'Nobody sees it. ';
  }

  function chooseSeers(id) {
    const a = shares().find(x => x.id === id);
    if (!a) return;
    const users = cachedHomeUsers().map(u => {
      const it = { label: u.title, on: seenBy(a, u.uuid), stay: true, run: () => { it.on = !it.on; showTo(id, u.uuid, it.on); } };
      return it;
    });
    showMenu({ title: 'Who sees ' + a.name + '?', subtitle: 'Plex\'s age limits don\'t apply to what\'s in it.', items: users, focus: 0,
      onClose: () => { if (el.isConnected) build(); } });
  }

  function checkOne(a) {
    const say = t => { shareState[a.id] = t; if (el.isConnected) build(); };
    say('Checking…');
    checkShare(a).then(() => say('Works'), e => say(e.message));
  }

  // Saved only once it has answered.
  async function editShare(a) {
    const saved = await showForm({
      title: a.id ? 'Change the file share' : 'Add a file share',
      button: 'Connect',
      fields: [
        { key: 'host', label: 'Address of the NAS or computer', value: a.host, placeholder: '192.168.1.10' },
        { key: 'share', label: 'Name of the share', value: a.share, placeholder: 'Empty: choose from a list' },
        { key: 'user', label: 'User name (empty for a guest)', value: a.user },
        { key: 'password', label: 'Password', secret: true, kept: !!a.password },
        { key: 'name', label: 'What to call it in Velox (if you like)', value: a.name === a.share ? '' : a.name, placeholder: 'The share\'s own name' },
      ],
      submit: async v => {
        const at = tidyHost(v.host);
        const name = v.share.replace(/^[\\/]+|[\\/]+$/g, '') || at.share;
        if (!at.host) throw new Error('It needs the address of the NAS or computer');
        // An empty password keeps the one there was, for the same user on the same server.
        const same = a.host === at.host && a.user === v.user;
        const next = { id: a.id || newId(), host: at.host, share: name, user: v.user, password: v.user ? v.password || (same && a.password) || '' : '', name: v.name || name };
        if (!name) {
          next.list = await sharesOn(next);
          if (!next.list.length) throw new Error('That server doesn\'t say what it shares: type the name of the share');
          return next;
        }
        await checkShare(next);
        return next;
      },
    });
    if (!saved) return;
    if (saved.list) pickShare(saved); else keepShare(saved);
  }

  // The server's own list, when no name was given.
  function pickShare({ list, ...next }) {
    showMenu({ title: 'Which share?', subtitle: 'On ' + next.host, fit: true, items: list.map(name => ({ icon: icons.folder, label: name, run: async () => {
      const one = Object.assign({}, next, { share: name, name: next.name || name });
      try { await checkShare(one); } catch (e) {
        if (!el.isConnected) return;
        showMenu({ title: name, subtitle: e.message, center: true, items: [{ label: 'OK', run: () => pickShare({ list, ...next }) }] });
        return;
      }
      keepShare(one);
    } })) });
  }

  function keepShare(saved) {
    const old = shares().find(x => x.id === saved.id);
    saved.users = old ? old.users || [] : me() ? [me()] : [];
    saveShare(saved);
    shareState[saved.id] = 'Works';
    if (el.isConnected) build();
  }

  // Library → Requests (Seerr), with Seerr's API key (the
  // TV can't keep Seerr's sign-in cookie; plex/seerr.js).
  function requestRows() {
    const rows = [{ heading: 'Requests (Seerr)' },
      tip({ label: 'Requests', value: pref('requests') ? 'On' : 'Off', run: () => { setPref('requests', !pref('requests')); seerr.reset(); build(); } },
        'Request movies, shows and missing seasons through Seerr (Overseerr or Jellyseerr). Off keeps the address.')];
    if (!pref('requests')) return rows;
    rows.push(
      tip(textRow('Seerr address', 'seerrUrl', 'http://seerr.home:5055', () => { seerr.reset(); checkSeerr(); }),
        'Where Seerr is, such as http://seerr.home:5055. Each person requests as themselves, signed in with their Plex account.'),
      tip(textRow('Seerr API key', 'seerrApiKey', 'Seerr → Settings → General → API Key', () => { seerr.reset(); checkSeerr(); }, true),
        'From Seerr → Settings → General. The TV can\'t keep Seerr\'s sign-in, so requests go with the key, as the signed-in person. ◀▶ shows or hides it.'),
    );
    if (!seerr.base()) return rows;
    rows.push(
      tip({ label: 'Signed in', value: seerrCheck || 'OK to check', run: checkSeerr }, 'Who Seerr knows you as. OK signs in again.'),
      tip(toggleRow('Requests row on Home', 'seerrHomeRow'), 'What\'s been asked for and isn\'t here yet, with how far it has got.'),
      tip(textRow('Sonarr address', 'sonarrUrl', 'Empty: from Seerr\'s settings', () => { seerr.resetSonarr(); checkSonarr(); }),
        'Single episodes go to Sonarr (Seerr\'s admins only). Empty uses the address Seerr has; set one if the TV can\'t reach that.' + (sonarrCheck ? ' Now: ' + sonarrCheck + '.' : '')),
    );
    if (!seerrCheck) checkSeerr();
    return rows;
  }

  function checkSeerr() {
    seerrCheck = 'Checking Seerr…';
    seerr.reset();
    seerr.signIn().then(() => { const st = seerr.seerrState; seerrCheck = (st.userName || 'Yes') + (st.admin ? ' (admin)' : ''); checkSonarr(); },
      e => { seerrCheck = e.message; }).then(() => { if (el.isConnected) build(); });
  }

  function checkSonarr() {
    seerr.describeSonarr().then(v => { sonarrCheck = v; if (el.isConnected) build(); }, () => {});
  }

  // Typed with the on-screen keyboard; empty clears it. secret (API keys):
  // dots until ◀▶ shows it (hidden again on leaving Settings or on ◀▶).
  const revealed = new Set();
  function textRow(label, key, placeholder, changed, secret = false) {
    const v = String(pref(key) || '');
    const open = revealed.has(key);
    const cut = t => t.length > 34 ? t.slice(0, 33) + '…' : t;
    const shown = !v ? 'Not set' : secret && !open ? '\u2022'.repeat(12) : cut(v);
    const row = { label, value: shown, run: async () => {
      const text = await showPrompt({ title: label, value: v, placeholder, phone: secret ? 'key' : true });
      if (text === null) return;
      setPref(key, text || undefined);
      if (changed) changed();
      build();
    } };
    if (secret && v) row.adjust = () => { if (open) revealed.delete(key); else revealed.add(key); build(); };
    if (secret && open) row.reveal = v; // too long for the row: in full on the left
    return row;
  }

  // Settings → About → Updates: what the last look found; OK looks now.
  let updateState = '';
  function updateLabel() {
    if (updateState) return updateState;
    const known = knownRelease();
    if (!known) return 'Check now';
    return isNewer(known.version, VERSION) ? known.version + ' is out' : 'Up to date';
  }
  let newsState = '';
  async function showNews() {
    newsState = 'One moment…';
    build();
    let info = null;
    try { info = await thisRelease(); newsState = info && info.notes ? '' : 'No notes for ' + VERSION; } catch (e) { newsState = 'Couldn\'t reach GitHub'; }
    if (!el.isConnected) return;
    build();
    if (info && info.notes) showUpdate(info, { installed: true });
  }
  async function checkUpdate() {
    updateState = 'Checking…';
    build();
    try {
      const info = await newerRelease(true);
      updateState = '';
      if (el.isConnected) build();
      if (info && el.isConnected) showUpdate(info);
    } catch (e) {
      updateState = 'Couldn\'t reach GitHub';
      if (el.isConnected) build();
    }
  }

  // Account → Shared with you: servers other people share with this account,
  // each on or off. On, its titles join Home and search, and a title on both
  // servers offers its copy there as a version. Asked of plex.tv once per visit.
  let sharedList = null;
  let sharedAsked = false;
  function sharedRows() {
    if (!sharedAsked) {
      sharedAsked = true;
      listShared().then(list => { sharedList = list; if (el.isConnected) build(); });
    }
    if (sharedList && !sharedList.length) return [];
    const rows = [{ heading: 'Shared with you' }];
    if (!sharedList) return rows.concat([{ label: 'Servers shared with you', value: 'Looking…', run: () => {} }]);
    return rows.concat(sharedList.map(r => {
      const id = r.clientIdentifier;
      const owner = r.sourceTitle || '';
      const reached = session.shared.some(sv => sv.id === id);
      const value = !sharedOn(id) ? 'Off' : reached ? 'On' : 'On · not reached';
      return tip({ label: r.name + (owner ? ' · ' + owner : ''), value, run: () => {
        setSharedOn(id, !sharedOn(id));
        build();
        connectShared().then(() => { if (el.isConnected) build(); });
      } }, 'Show ' + (owner ? owner + '\u2019s' : 'this') + ' server beside yours: its titles on Home and in search, '
        + 'and its copy of a title as a version on that title\u2019s page. Off at first.');
    }), [tip(toggleRow('Shared server icon', 'serverDot'),
      'A small people icon in the shared server\u2019s colour on the posters of its titles, and whose server it is on their pages, so you can tell them from yours.')]);
  }

  function toggleRow(label, key) {
    return { label, value: pref(key) ? 'On' : 'Off', run: () => { setPref(key, !pref(key)); build(); } };
  }

  // Section headings aren't stops: ▲▼ skip them.
  function nextRow(i, dir) {
    let j = i + dir;
    while (items[j] && items[j].heading) j += dir;
    return items[j] ? j : i;
  }
  const firstRow = () => nextRow(-1, 1);
  // ▲▼: past either end, round to the other (a held key stops there).
  function step(dir) {
    const to = nextRow(index, dir);
    index = to === index && fresh() ? nextRow(dir > 0 ? -1 : items.length, dir) : to;
    render();
  }

  // The left side: the focused category's or section's icon and what it's
  // about (on a setting, its help line); Subtitles, a preview of their look.
  function renderSide() {
    const it = items[index];
    let icon = '';
    let text = '';
    if (level === 'cats') {
      const c = CATEGORIES[index - 1];
      icon = c ? c.icon : icons.search;
      text = c ? c.blurb || '' : 'Find a setting by its name or what it does.';
    } else if (level === 'results') { icon = it && it.icon; text = it && it.help || ''; }
    else if (level === 'sections') { const sec = sections[index]; icon = sec && sec.icon; text = it && it.lone && it.help || ''; }
    else { const sec = sections[secIndex]; icon = sec && sec.icon; text = it && it.help || ''; }
    const showPreview = level === 'rows' && sections[secIndex] && sections[secIndex].name === 'Subtitles';
    const qr = level === 'rows' && it && it.qr;
    preview.style.display = showPreview ? '' : 'none';
    sideIcon.style.display = showPreview || qr ? 'none' : '';
    sideQr.style.display = qr ? '' : 'none';
    if (qr && sideQr._url !== qr) {
      sideQr._url = qr;
      const code = qrcode(0, 'M');
      code.addData(qr);
      code.make();
      sideQr.innerHTML = code.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
    }
    if (!showPreview && sideIcon._icon !== icon) { sideIcon._icon = icon; sideIcon.innerHTML = icon || ''; }
    if (showPreview) showSubPreview();
    if (it && it.reveal && level === 'rows') text += '\n\n' + it.reveal;
    setText(sideText, text);
    foot.style.display = level === 'cats' ? '' : 'none';
  }

  // The subtitle look on a backdrop, as the player draws it, at under a
  // third of the screen's size.
  function showSubPreview() {
    const look = loadLook();
    applyLook(look, previewSubs, null, fitted(0));
    drawLine(look, previewSubs, 'Subtitles will look like this,\nhere and in the player');
    previewBackdrop().then(url => { if (url && previewImg.getAttribute('src') !== url) previewImg.src = url; });
  }

  // The list keeps the focused row a third of the way down once it has
  // scrolled; its top and bottom fade (app.css .settings-clip).
  let scrollY = 0;
  function render() {
    items.forEach((it, i) => { if (it.el) toggleClass(it.el, 'focus', i === index); });
    renderSide();
    const it = items[index];
    if (!it || !it.el) return;
    const room = clip.clientHeight - 20;
    if (index === firstRow()) scrollY = 0;
    else scrollY = Math.max(0, Math.min(it.el.offsetTop - room * 0.36, list.offsetHeight - room + 66));
    setTransform(list, 'translateY(' + (-scrollY) + 'px)');
  }

  // Plex Home users (listed with the token the account signed in with).
  let home = [];
  loadHomeUsers().then(users => { home = users; if (level === 'results' || (CATEGORIES[catIndex].name === 'Account' && level === 'rows')) build(); }, () => {});

  function pickUser() {
    const me = session.user && session.user.uuid;
    showMenu({
      title: 'Switch user', subtitle: 'Each user has their own watch history and Continue Watching',
      items: home.map(u => ({ label: u.title + (u.protected ? '  ·  PIN' : '') + (u.admin ? '  ·  admin' : ''), on: u.uuid === me, run: () => switchUser(u) })),
    });
  }

  async function switchUser(u) {
    let pin;
    if (u.protected) {
      pin = await showPrompt({ title: 'PIN for ' + u.title, placeholder: 'PIN', secret: true });
      if (pin === null) return;
    }
    try {
      await switchToUser(u, pin);
      restart();
    } catch (e) {
      error('switch user failed', e);
      const wrongPin = e.status === 401 || e.status === 403;
      showMenu({ title: wrongPin ? 'Wrong PIN' : 'Couldn\'t switch user', subtitle: wrongPin ? '' : e.message, items: [{ label: 'OK', run: () => {} }] });
    }
  }

  async function switchServer() {
    try {
      const servers = await getServers(session.token);
      if (!servers.length) { showMenu({ title: 'No other server', subtitle: 'plex.tv lists none for this account.', items: [{ label: 'OK', run: () => {} }] }); return; }
      if (servers.length === 1) {
        const tryIt = () => connect(servers[0]).then(uri => { useServer(servers[0], uri); restart(); },
          e => { error('server not reached', e); cantReach(e, { token: session.token, servers, again: tryIt, onDone: restart }); });
        await tryIt();
        return;
      }
      router.push(ServerPicker({ servers, onDone: restart }));
    } catch (e) {
      error('server list failed', e);
    }
  }

  // Settings back to their defaults: every pref plus the theme, accent, clock,
  // subtitle look and developer overlays. Kept: sign-in and users, shelves,
  // playlists and collections, recent searches, per-file subtitle sync, each
  // library's own view and filters, caches.
  const SETTING_KEYS = ['theme', 'customTheme', 'accent', 'ambient', 'clock', 'subStyle', 'playbackInfo', 'hud'];
  function confirmResetSettings() {
    showMenu({ title: 'Reset all settings?', subtitle: 'Everything in Settings goes back to how it came. You stay signed in; what you pinned, playlists and collections stay. The app restarts.',
      start: 0, items: [
        { icon: icons.restart, label: 'Keep my settings', run: () => {} },
        { icon: icons.close, label: 'Reset all settings', run: () => {
          store.keys('pref:').concat(SETTING_KEYS).forEach(k => store.set(k, undefined));
          location.reload(); // theme and interface size apply as the page loads
        } },
      ] });
  }

  // This user's top bar order and Home rows (hidden and order) back to the
  // usual. Pinned shelves stay pinned; playlist and collection rows go.
  function confirmResetLayout() {
    showMenu({ title: 'Reset menu and Home rows?', subtitle: 'For ' + (session.user ? session.user.title : 'this user') + ': the usual order and icons, nothing hidden. What you pinned stays pinned.',
      start: 0, items: [
        { icon: icons.restart, label: 'Keep them', run: () => {} },
        { icon: icons.close, label: 'Reset', run: () => {
          setTopBar({ order: [], hidden: [] });
          resetIcons();
          setHomeRows({ order: [], hidden: [] });
          shelves().filter(sh => sh.onHome).forEach(sh => setShelfOnHome(sh.ratingKey, false));
          build();
        } },
      ] });
  }

  function confirmSignOut() {
    showMenu({ title: 'Sign out?', subtitle: 'You\'ll sign in again with a code at plex.tv/link.', start: 0, items: [
      { icon: icons.restart, label: 'Stay signed in', run: () => {} },
      { icon: icons.close, label: 'Sign out', run: doSignOut },
    ] });
  }

  function doSignOut() {
    signOut();
    restart();
  }

  function restart() {
    // Rebuild from scratch: app.js decides between login and home.
    window.dispatchEvent(new Event('velox:restart'));
  }

  build();

  return {
    el,
    name: 'settings',
    onShow() { ambience.restore(); },
    onKey(action) {
      const it = items[index];
      switch (action) {
        case 'up': step(-1); return true;
        case 'down': step(1); return true;
        case 'enter': if (it) it.run(); return true;
        case 'left': case 'right':
          if (inPlace(it)) it.adjust(action === 'left' ? -1 : 1);
          return true;
        case 'back':
          if (viaSearch) { viaSearch = false; level = 'results'; index = hitIndex; build(); return true; }
          if (level === 'results') { level = 'cats'; index = 0; build(); return true; }
          if (level === 'rows' && !single()) { level = 'sections'; index = secIndex; build(); return true; }
          if (level !== 'cats') { level = 'cats'; index = catIndex + 1; build(); return true; }
          return false;
      }
      return true;
    },
  };
}
