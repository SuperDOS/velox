<p align="center">
  <img src="app/icon.png" alt="Velox" width="117">
</p>

<h1 align="center">Velox</h1>

<p align="center">
  <b>A fast Plex app for Samsung TVs, including older Tizen 5.5 and 6.0 models.</b><br>
  Opens in about a second, scrolls smoothly, plays your files as they are.
</p>

Velox is a Plex app for Samsung smart TVs that you install yourself, next to or instead
of the official one. It's the same Plex: your server, your libraries, your users and
your watch history. What's different is how it feels. It opens in about a second (the
official app takes about a minute on these TVs), rows and grids scroll without
stuttering, and almost every file plays directly on the TV's own hardware.

It runs on Samsung TVs from 2020 on (Tizen 5.5 and newer) and was made on a 2021 Frame (Tizen 6.0). It's
built on [SamSUCKS](https://github.com/rfaile313/samsucks) by rfaile313.

<p align="center">
  <img src="docs/media/home.jpg" alt="Home with the left menu and a row of BAFTA-winning shows" width="100%">
</p>

## Why use it

- **It's fast.** About a second from the remote to your Home screen, and smooth
  scrolling through big libraries.
- **It plays files as they are.** MKV, MP4 and AVI with H.264 or HEVC, up to 4K, play
  straight from the server. Plex converts only what the TV can't play (usually DTS
  audio), and leaves the picture alone.
- **It does what you expect from Plex:** Continue Watching, skip intro and credits,
  chapters, subtitles (and finding missing ones), Plex Home users with PINs,
  playlists and collections, and progress synced back to Plex.
- **It's yours to arrange.** Each user gets their own top bar and Home rows. Pin a
  collection or playlist next to the libraries (a "Disney" collection for the kids, a
  playlist of favourite episodes for you), and hide what you never use.
- **Extras:** Rotten Tomatoes and Plex user reviews, Common Sense Media ages, a sleep
  timer, themes, an adjustable interface size, and screensavers.

<table>
  <tr>
    <td><img src="docs/media/detail.jpg" alt="Show page with season posters"></td>
    <td><img src="docs/media/season.jpg" alt="Season page with episodes"></td>
    <td><img src="docs/media/movie.jpg" alt="Movie page with ratings, awards and media flags"></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/media/library-awards.jpg" alt="Movie library showing only Oscar winners"></td>
    <td><img src="docs/media/home-rows.jpg" alt="Rows on Home: every row with its posters, to move or hide"></td>
    <td><img src="docs/media/subtitle-look.jpg" alt="Subtitle look: the editor over a test picture"></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/media/shared-row.jpg" alt="Home with a New from friend row of titles from a shared server"></td>
    <td><img src="docs/media/shared-title.jpg" alt="Title page of a film on a friend's server"></td>
  </tr>
  <tr>
    <td><img src="docs/media/diary.jpg" alt="Diary of films watched, day by day, with half-star ratings"></td>
    <td><img src="docs/media/diary-films.jpg" alt="Diary as a grid of films with ratings"></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/media/screensaver-fireflies.jpg" alt="Fireflies screensaver: a pond under tonight's moon"></td>
    <td><img src="docs/media/screensaver-matrix.jpg" alt="Matrix rain screensaver"></td>
  </tr>
</table>

<sub>Screenshots of the real app with a real Plex library. The shared-server and Diary shots
use a made-up library, watch history and ratings. Taken in Chrome on a computer, which
runs the same app code as the TV.</sub>

**Quick install:** with Developer Mode on and
[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung/releases) on your computer,
`./apps2samsung-cli install Velox --tv <tv-ip> --launch`. The full steps are under
[Install](#install).

## Everything it does

<details>
<summary><b>The full list, screen by screen</b></summary>

### Browsing

- **Home** with poster rows, a featured carousel and a clock.
- **Rows keep focus in the middle** and scroll under it. Long rows end in **View all**,
  which opens the whole list as a grid.
- **Featured carousel:** pick what it shows:
  - a mix of in-progress and recent titles (the default)
  - Continue Watching or recently added
  - random movies, shows or episodes
  - top rated, or a theme of the day ("Thriller night")
  - Surprise me: a different one each time the app starts
- **Rows step as in Plex's app:** the focused title's details move with its row. Going down,
  the old row and its details slide up and out of frame while the new details rise from
  behind the new row; the old backdrop fades at once and the new tint and picture come
  once the rows have landed. Moving quickly along a row (several presses, or an arrow
  held) keeps the details where you started and leaves the picture out; the title you
  stop on comes in with its picture fading in. The same on each library's Recommended tab.
- **Trailers on Home** (Settings → Home, off by default): when the focus rests on a film or
  show, its trailer plays without sound in place of the backdrop, on Home and Recommended.
  It loads out of sight, then the picture fades away to show it.
- **Explore:** what's popular and trending on Plex Discover, with what you own marked.
- **Search** finds titles, actors and directors. It keeps what you searched for and what
  you opened from it (OK runs a search again; Clear history empties both). With Seerr
  set up, a **Not in your library** row shows what you could request.
- **Start in** Home, Explore or any library.
- **Stays fresh:** new media appears without restarting the app, and a title changed on
  the server (new artwork, a fixed match, edited details) updates within seconds. New
  posters and backgrounds fade in over the old ones, and episodes show their show's and
  season's current pictures.
- **Velox rows:** Top 10 on your server this week, Because you watched…, two mood rows
  that change each time (Feel-Good Comedies, Dark Sci-Fi…), Waiting on Your Shelf, and
  Film series, where Play starts the saga from the first film you haven't seen.
- **In progress row** (Settings → Home, off by default): every film and episode you're
  partway through, latest first. Continue Watching shows one episode per show, so a
  second episode you've started of the same show has its place here.
- **Your own rows:** each user can hide Home rows, put them in their own order, and
  turn their playlists and the collections into rows.
- **Award rows:** Oscar, BAFTA and Golden Globe winners or nominees from your libraries as
  Home rows, a different few each day (Settings → Home → Rows on Home → Add).
- **Home's menu** along the top, or down the left side with an icon each: names when it's
  opened, always, or never.
- **Startup animations:** the classic one, or one that opens straight onto Home: through
  the V, a falling front, dominoes, a lever or a tumbleweed; or a different one each time
  (Settings → Home → Starting up).
- **Your own top bar:** each user can reorder the libraries, pinned items and icons (and the
  pinned ones among themselves), and hide the ones they don't use (Settings stays).
  Home's and the libraries' menus, the letters and Settings go round: past the last you're
  at the first.

### Libraries

- **Tabs**, as Plex's own apps: **Recommended · Library · Collections · Genres** across
  the top, on one row with the library's buttons (◄► along it); switching keeps Back
  going Home. Settings → Library picks the tab movies and TV shows open on
  (Recommended unless changed).
- **Recommended** laid out as Home: the focused title's logo, details, ratings and
  summary over its backdrop, the library's own rows under them.
- **Hide watched:** off, on Home, or everywhere (Settings → Library): also libraries
  (they open on Unwatched), Recommended, what's in a collection, season pages and a
  show's episodes; the episode you opened always stays.
- **Grid or list view**, with adjustable columns and spacing.
- **A–Z rail:** sorted by title, the letters run down the right edge; ► from the last
  column reaches them and ▲▼ jump straight to each letter.
- **Filters:** unwatched, in progress, title, studio, year, genre, critic and audience
  rating, runtime (or episode resolution) and more, saved per library.
- **Award filters:** Oscar, BAFTA and Golden Globe winners or nominees, in a library's
  Filter menu and with the Awards button on collections and playlists; Play and Shuffle
  then keep to them.
- **Sorts:** every sort the server has for the library, plus plays, file size, bitrate,
  last updated, year and your rating where they work, and Random; the one in use again
  turns it around, and each library remembers its sort.
- **Collection groups:** collections that share a label show as one tile in Collections
  (their posters 2×2); the owner puts one in a group with Group… in its menu.
- **Genres**, **collections** and **Shuffle**. The server's owner can make collections,
  add and remove movies or shows, rename and delete them, from the item menu, and build
  **smart collections** like Plex Web's advanced filters: rules on any field (genre,
  year, unwatched, date added, actor, resolution…), all or any of them, groups of
  rules, a sort and a limit, with a live count of what matches.
- **Playlists:** add movies, episodes or whole shows from the item menu, then play or
  shuffle them.
- **Icons in the top bar:** give a library or a pinned one an icon of its own, from 56 (hold
  OK on it, or Settings → Home → Menu icons).
- **Pinned:** pin a collection or playlist for a user and it sits next to the libraries
  in Home's top bar (as many as fit before the clock, the rest in a Pinned list, or
  all of them in the list), and any playlist or collection can be a Home row. Give a
  kid's profile a pinned "Disney" collection, or yourself a playlist of favourite
  episodes. Home can also start on something pinned. **Add to…** on a title's page adds it to a playlist or
  collection.
- A **Shuffle button on Home** that plays unwatched movies back to back, or any mix you
  pick of movies (all, unwatched, by genre), shows (all, unwatched episodes, or some),
  playlists and collections. It can ask which of them to play (Settings → Home → Shuffle).

### Requests (Seerr)

- **Request through Seerr** (Overseerr, Jellyseerr or Seerr; Settings → Library →
  Requests): each person signs in with their own Plex account and requests under
  Seerr's rules for them. Velox needs Seerr's API key too: the TV can't keep Seerr's
  sign-in cookie.
- **Type keys and addresses on your phone:** the prompt for Seerr's address and API
  key, Sonarr's address and the YouTube API key shows a QR code and an address. Open it
  on a phone or computer on the TV's network, type or paste, and it lands on the TV.
  The page comes from the TV itself and is only there while the prompt is open.
- **Where it's streaming:** a title that isn't in your library says which services
  stream it in your country, as Plex's own apps list it; **Where to watch** lists them
  all with what they ask to rent or buy. Posters of such titles carry the service's
  icon (Settings → Library → Streaming service icons).
- **Request** on a missing season's page, a season with missing episodes, a show with
  missing seasons and a missing episode's page: that season, all the missing ones, or
  one by one, each with where it stands (waiting for approval, downloading 45%…), and
  Try again on a failed request.
- **Just this episode:** Seerr only asks for whole seasons, so for Seerr's admins a
  missing episode can go straight to Sonarr (its address is read from Seerr).
- **Titles not in your library** (Search, Home's **Requests** row of what's been asked
  for, the Watchlist, Explore, a person's filmography) open a page as Seerr has them:
  poster, backdrop, tagline, ratings, each season's state, and Request.

### File shares
- **File shares:** the folders on a NAS or computer (SMB), opened by the TV itself, for videos
  that aren't in Plex. Settings → File shares → Add looks for servers on your network, and
  lists what they share.
- **Continue watching:** what you've started is on top where the share opens, and the next
  episode after one you've finished. ⋯ takes one out of it.
- **Folders:** search through them all, sort, filter, unwatched only and shuffle. In a long
  list, ▶ or CH ▲▼ jumps by letter. Hold OK on a folder to
  pin it to the top or to show it in Home's menu.
- **Playing:** in the usual player, with resume, watched marks, subtitles beside and inside the
  file, chapters (MKV, MP4 and DVD), and the next episode by its name. DVD folders and disc images too, with
  their subtitles, unless copy-protected (no disc menus: the titles are listed instead).
- **Old clips:** small AVI, MOV and WMV files the TV refuses (Cinepak, Indeo, Sorenson, DivX 3, WMV…) are
  played by Velox itself, on TVs fast enough for it.
- **Sound:** Volume boost for quiet AVI files with MP3 sound. DTS in MKV, M2TS and TS files is
  converted as it plays, on TVs fast enough for it.
- **Who sees it:** only the one who added it, until you choose others. Plex's age limits don't apply to these files.

### Trakt
- **What you watch, on Trakt:** films and episodes go to your Trakt account as they start, pause
  and end, from your own server and from shared ones. No Plex Pass or Trakt VIP needed.
  Settings → Account → Connect Trakt, then type the code on your phone.
- **Trakt logging** mutes it, in the player's Options while you watch or in Settings, until you
  turn it on again.
- **Each user connects their own.** The sign-in is kept on the TV only. Trailers and videos from
  a file share aren't sent, and all Velox reads from Trakt is your user name.
- Velox uses Trakt but is not endorsed or certified by Trakt.

### Home automation
- **Playback events:** Velox can tell an address of your choice when a video starts, is paused,
  resumes, reaches its end credits or finishes, and when you leave the player, so lights can
  follow. Off until you give it an address. Settings → Home automation.
- **What it sends:** a POST with JSON, `{"event": "paused"}`, as a Home Assistant webhook takes.
  The events are `started`, `paused`, `resumed`, `credits`, `finished` and `stopped` (`stopped`
  when the player is left, Home is pressed or the TV is turned off, never between episodes; `finished` also when a video is left
  during its end credits), and `test` from Settings.
- **What's playing** is left out unless you turn on *Tell what's playing*: then `type`, `title`,
  `year`, `show`, `season`, `episode`, `ids`, `position` and `duration` (in seconds) come along.

### Season recaps (YouTube)

- **Recap…** in a show's menu (hold OK, or ⋯ on its page): pick any aired season, even
  one that isn't in your library, and get up to three YouTube recaps of it. A season's
  menu has **Recap of season N** for the season before.
- **The official recap first:** videos from the streaming service's or the show's own
  channel (Netflix, Prime Video, Apple TV, HBO…) come first and are marked Official;
  CC marks recaps with written captions.
- **Plays inside Velox** with YouTube's controls hidden: OK pauses, ◄ ► skip 10 s, Back
  closes, and it closes by itself at the end, before YouTube's suggestions.
- **Subtitles** in your language, else English; written captions before YouTube's
  automatic ones (Settings → Title pages → Recaps).
- **Needs a free YouTube API key**, entered once in Settings → Title pages → Recaps (or
  when you first pick a recap):
  1. Go to [console.cloud.google.com](https://console.cloud.google.com/) and create a
     project (any name).
  2. APIs & Services → Library → **YouTube Data API v3** → Enable.
  3. APIs & Services → Credentials → Create credentials → **API key**.
  4. Optional but wise: edit the key and, under API restrictions, allow only the
     YouTube Data API v3.

  The key's free quota is 10,000 units a day: a search costs 100 (each season is searched
  once a week), and with a subtitle language other than English the first play of a
  recap costs 50 more. The key stays on the TV.

### Detail pages

- **Ratings** from Rotten Tomatoes, IMDb and TMDB, in colour or grey.
- **Ratings & Reviews:** a row of review cards like Plex Web's: Plex users' reviews in
  Plex's order (the most commented and liked first) with their stars and counts, then
  Rotten Tomatoes critics' quotes (users, critics, both or neither); OK reads one in
  full, with its comments. Plus Common Sense Media's age beside the scores; OK on it
  opens its review (why that age, what parents should know, what parents and kids say).
- **Activity by you and friends:** under the buttons, who watched the title or put it on
  their Watchlist (their pictures, "Activity by you and …"); OK lists them, newest first.
- **Original title:** a film's name in its own language under its title, when the server
  has one that differs: as written, in Latin letters (千と千尋の神隠し → Sen to Chihiro no
  Kamikakushi, from Wikipedia or worked out by Velox), or both (Settings → Title pages).
- **Oscars:** a statuette with the number a film won.
- **BAFTAs and Golden Globes:** the same for films and shows, a mask and a globe (the
  wins, or the nominations). A show's craft BAFTAs aren't counted.
- **Media flags:** 4K, HDR10 / Dolby Vision, Atmos, DTS, 5.1, subtitles.
- **Cast & crew**, a **Trailer** button and the full synopsis.
- **Episode pages** with the rest of the season in a row: move along it to read
  about each episode, OK plays it.
- **Audio and subtitles before you play:** the chosen tracks show on the page, and
  ⋯ changes them (saved on your Plex server). ⋯ also has everything else, like
  holding OK.
- **Resume** says how much is left ("Resume · 49m left").
- **Clear progress** in the item menu: a title you only started plays from the start and
  leaves Continue Watching, and stays watched or unwatched as it was.
- **Season pages** like the official app, with Play all and Shuffle.
- **Episode stills:** a season whose episodes all show the same picture gets each one's
  own still from Plex Discover.
- **Missing seasons and episodes:** aired ones that aren't in your library show greyed in
  their places (from Plex Discover), with their air dates and summaries. Turn it off in
  Settings → Title pages.
- **Actor pages** with photo, what they do, bio, what they're known for, clips they
  feature in, what you've seen them in and their filmography.
- **Versions:** pick which file to play when there are several, each with its HDR or
  Dolby Vision and file size.
- **Editions:** a film's edition (Director's Cut, Extended, IMAX…, from Plex or the file
  name) as a chip on its page and next to its year.
- **File info:** streams, bitrates and the file's path.
- **Hide spoilers:** unwatched episodes' summaries stay hidden until you reveal them.
- **Fix match:** find the right movie or show by comparing posters, years and summaries.
- **For the server's owner:** change a title's poster or background (from what Plex has,
  and your own files; an episode's menu changes its show's poster and background and its
  season's poster), a show's episode order (aired, DVD, absolute…), and, when turned on
  in Settings → Account, delete a title and its files.
- **Theme music** plays quietly on a show's pages, at the volume you choose.

### Playback

- **Hardware decoding** whenever the TV can play the file; otherwise Plex converts only
  what it must (usually just DTS audio).
- **Cinema trailers:** 1–5 trailers (and the server's pre-roll video) before a movie
  played from the start, as Plex's own apps; Back skips to the movie.
- **Skip intro and credits:** a button, automatic, or off. Uses Plex's markers, or chapter
  names like "Intro" and "Credits". Recaps and ads in recordings can be skipped the same way.
  For episodes Plex hasn't analysed, the times can come from
  [IntroDB](https://introdb.app) (off unless you turn it on).
- **Chapters:** thumbnails, marks on the seek bar, the chapter's name while you seek, and
  CH ▲ / CH ▼ to jump. Intros, recaps, credits and ads show as named stretches of the bar.
- **Seeking:** jump back and forward (you choose the steps), and seek that speeds up as
  you hold.
- **Quality:** Original, a bitrate cap, or Auto. Per video, Convert automatically measures
  your connection and picks what fits; handy on weak Wi-Fi.
- **Subtitles:** external `.srt` files, finding missing ones (your Plex server fetches them
  from OpenSubtitles), sync, and a full-screen editor for their look over the
  paused video: size, font, colour (softer whites for HDR, or your own), outline, shadow,
  brightness, box, place and fades. Text subtitles
  inside the file stay text even when Plex converts the audio, so the picture isn't
  re-encoded for them.
- **Sync to a line you hear:** press OK the moment someone starts to speak, choose which line
  it was, and the subtitles move to fit.
- **Two subtitles at once:** another language under the first, or across the picture from it,
  with its own sync. Remembered for the film or show; Plex converts nothing for it.
- **Subtitles after rewinding:** with subtitles off, a rewind shows them in the language
  being spoken until the video is back where it was.
- **Picture:** Fit or Stretch, with anamorphic video at its real shape.
- **Sound:** limit to 5.1 or Stereo for soundbars and TV speakers.
- **Audio and subtitles by library:** a preferred language, and for each library its
  audio (Plex's choice, the original, or your language) and subtitles (off, forced only,
  your language for foreign audio, always, or SDH). What you pick for a show carries on
  to its next episodes, and a movie keeps your pick.
- **Sleep timer:** 15–90 minutes or the end of the video.
- **Play queue:** see what plays next (the rest of the season, a shuffle or a
  playlist) and jump to any of it.
- **Up next** with autoplay, and **Still watching?** after hours or a number of episodes
  without the remote.
- **Movies in several files** play through, part after part.
- **Resume**, with progress synced back to Plex.
- **Playback info:** direct play or converted, codecs, resolution and bitrate.
- **With the controls up:** the poster and the summary next to the title, if you want
  them (always, or only while paused).
- **Cast when paused** (Settings → Playback, off by default): who's starring under the
  title; ▲ from the seek bar onto the faces, OK opens that person's page.

### Look and feel

- **Themes:** Velox, Dark, OLED, Ember, Glacier, Forest and Plum, or your own colours.
- **Interface size:** from Large (across the room) down to Smallest (up close).
- **Row focus:** the focus follows along a row to the middle and the row slides under
  it there, or stays in the first place as in Plex's own apps (Settings → Look).
- **Expand cards** (off by default): rest on a poster on Home or in a library's Recommended
  and it widens into its artwork, an episode into its own picture.
- **Focus style:**
  - Border: a border that glides between posters
  - Spotlight: the rest of the row dims
  - Magnify: the focused poster grows, like the macOS Dock
  - Pop (the default): only the focused poster grows, in a blink
- **Screensaver:** the bouncing Velox or DVD logo, a slideshow of your artwork, 3D Pipes,
  Starfield, Matrix rain (which can uncover your backdrops as it falls, in the code or whole), Bezier curves,
  ambient scenes (northern lights, nebula, silk, fireflies over a meadow, a pond or a forest
  clearing, lava lamp, wave machine, pool, black hole), or your posters: drifting rows, a wall they're pasted up on
  (clean or brick), or one at a time. It can stand in for the TV's own screensaver,
  on OLED TVs too.
- **Navigation sounds:** soft tones as you move and select, if you like.

### Insights

- **What's been watched**, from the server's watch history (the owner's to read): hours,
  films, episodes and days with something on, plays over the period, top shows and films,
  when in the day and week, the last twelve months, genres, decades and studios; for 7,
  30 or 90 days, this year or all time, just you or everyone (with who watched most).

### Users and settings

- **Plex Home:** switch user from your picture at the start of Home's menu (or in Settings →
  Account), with a PIN on the TV's number keyboard.
- **Who's watching?** can greet you at start to pick a user, however many there are.
- **Non-admin users** can't sign out, change server or fix matches.
- **Reset:** put every setting back to its default, or one user's top bar and Home rows
  (Settings → Account); sign-in, what you pinned, playlists and collections stay.
- **Settings** laid out in three levels: categories (Playback, Home, Library, Title pages,
  Look, Screensaver, Account, About), then each one's sections with their values in short, then
  the settings. The focused one's icon stands large on the left with a line saying what
  it does; under Subtitles, a preview of your subtitle look on a random backdrop instead.
  **Search settings** finds one by its name or what it does (typed on the TV or a phone),
  and opens it where it is.
- **Switching user** starts afresh: nothing the last user saw (Velox's rows, the
  carousel, cached details) shows for the next, so a kid's account sees only its own.

### On the TV

- **Home-bar tiles:** rows of tiles in the TV's home bar, above or beside Velox: Continue
  Watching and Recently Added, or up to five of Home's rows you pick (Settings → Home),
  wide or poster. Where the TV's background service can reach the network (Tizen 10),
  Plex's rows there update with Velox closed.
- **Opens in about a second**, against a minute for the official app on these TVs.

</details>

## Install

You need:
- a Samsung TV from 2020 or newer, Tizen 5.5 and up (tested on a 2021 Frame, Tizen 6.0; the
  original project was tested on a 2022 Q60B, Tizen 6.5; Tizen 5.5 is reported working by a
  user). On a TV not listed here, Settings → About → **Check this TV** tries everything in about
  two minutes and gives you a code to send the result with,
- a Mac or Linux computer on the same network, with `git`, `zip` and
  [Node.js](https://nodejs.org) 18 or newer,
- a Plex Media Server the TV can reach. If the TV and server are on different VLANs,
  allow the TV to reach the server on TCP 32400.

**1. Turn on Developer Mode on the TV**

1. Press **Home** and open **Apps**.
2. On the Apps screen, type **1 2 3 4 5** on the remote (use the **123** button for the
   on-screen keypad if your remote has no number keys).
3. Switch **Developer mode** to **On** and enter your computer's IP address. Only that
   computer can install apps, so if its IP changes, enter the new one here.
4. Restart the TV: hold the **Power** button until it turns off and back on.

**2. Get the Apps2Samsung CLI**

[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) installs apps on Samsung
TVs and signs them for you. Download `apps2samsung-cli` for your computer from its
[releases page](https://github.com/Apps2Samsung/Apps2Samsung/releases) and unpack it. On
a Mac, unblock it once with `xattr -d com.apple.quarantine apps2samsung-cli`.

**3. Get the app**

Easiest: nothing to download. Velox is in the Apps2Samsung catalog, so step 4 can
install it by name. Or download `velox.wgt` from the
[latest release](https://github.com/SuperDOS/velox/releases/latest). To build it
yourself instead:

```sh
git clone https://github.com/SuperDOS/velox.git
cd velox
cp .env.example .env    # the build script reads it; nothing in it needs changing for this
./scripts/deploy.sh --bundle --build-only
(cd build/app && rm -f ../velox.wgt && zip -qr -X ../velox.wgt . -x '.*')
```

This makes `build/velox.wgt`. `--bundle` packs the app into one script with esbuild
(fetched by `npx` the first time). Tizen 5.5 and 6.0 need it, since their browser won't load
JavaScript modules from an app's own files, and it works on newer TVs too.

**4. Install on the TV**

```sh
./apps2samsung-cli scan                                         # find the TV's IP
./apps2samsung-cli install Velox --tv <tv-ip> --launch          # from the catalog
./apps2samsung-cli install velox.wgt --tv <tv-ip> --launch      # or a downloaded or built file
```

(Use the paths to wherever `apps2samsung-cli` and `velox.wgt` are; a build of your
own is at `build/velox.wgt`.) On Tizen 7 and newer you're
asked to sign in with a Samsung account to sign the package.

**5. Sign in**

The app opens on the TV. Go to **[plex.tv/link](https://plex.tv/link)** and enter the
code it shows, or scan the QR code.

**Updating:** run step 4 again (the catalog has the newest release), or download the new release (or `git pull` and build) and install that. Installing over the existing app keeps
your sign-in and settings, so don't uninstall first.

**Uninstalling:** `./apps2samsung-cli uninstall VeloxApp01.velox --tv <tv-ip>`

<details>
<summary><b>Installing with Samsung's Tizen Studio instead</b></summary>

As in the original project: run `./scripts/setup.sh` once. It installs Samsung's
command-line tools, finds your TV, creates a signing certificate and writes `.env`. After
that, `./scripts/deploy.sh --bundle` builds, signs, installs and launches the app in one
go.
</details>

## Using it

| Remote | What it does |
| --- | --- |
| Arrows / OK | Move around / select |
| ▲ from the top row of a library | The tabs, then Shuffle, Unwatched, Sort, Filter, List |
| Play/Pause | Play whatever is focused, or pause and resume |
| Hold OK on a tile | Item menu: resume or restart, mark watched or unwatched (also whole seasons and shows), rate, fix match, file info, add to Watchlist, remove from Continue Watching, Request… (Seerr), Recap… (YouTube) |
| Hold an arrow | After a second, rows move five tiles at a time and library grids three rows |
| Back | Go back (while watching, the first press hides the controls). At the top of Home, back to the TV with Velox kept open, as the Home key does |
| ▲ at the top of a page two or more pages in | Home and Settings buttons (◄► between them): Home jumps straight there from however deep you are, Settings opens over the page; ▼ or Back dismisses them |
| ◄ ► while watching | Seek; hold to go faster |
| ▼ while watching | The control row: Stop, jump back, play/pause, jump forward, Chapters, Audio & Subtitles (including search), and Options (quality, playback info, subtitle look and sync) |
| CH ▲ / CH ▼ while watching | Next chapter / start of this chapter (press again for the one before) |
| OK during an intro | Skip intro |
| CH ▲ / CH ▼ | Jump by letter in a library |

## For developers

<details>
<summary><b>Dev loop: logs, remote control and benchmarks on the real TV</b></summary>

Chrome DevTools can't attach to a retail TV, so dev builds talk to a small server on
your computer instead. Put your computer's `host:port` in `.env` as `DEV_HOST`, then:

```sh
node tools/devserver.mjs                    # receives logs and perf samples (build/tv.log)
./scripts/deploy.sh --dev --bundle --build-only
(cd build/app && rm -f ../velox.wgt && zip -qr -X ../velox.wgt . -x '.*')
./apps2samsung-cli install build/velox.wgt --tv <tv-ip> --launch

curl 'localhost:8790/send?keys=down,right,right,enter'       # press buttons
tools/tveval.sh 'document.title'                              # run JS on the TV, print the result
tools/tveval.sh '__bench(["right","right","left","left"], 250)'   # frame stats while replaying keys
tools/scan-tracks.sh 30                                       # files with over 30 tracks (the TV lists 32 at most)
```

Dev builds also report errors that happen before the app's own logger loads (such as
a module failing to load), and show a performance overlay (Settings → Performance overlay).
Set `window.__ss.muteTimeline = true` with `tveval.sh` to test playback without touching
watch history.
</details>

<details>
<summary><b>How the code is laid out</b></summary>

```
app/            the whole TV app; deploy.sh copies it to build/app and packages it
  js/screens/   home, library, detail, season, person, player, search, settings, login
  js/ui/        rows, grids, tiles, focus styles, menus, file info, ratings, theme, image loader, backdrop, perf overlay
  js/plex/      plex.tv sign-in and Home users, Plex Media Server API, Plex Discover (people, Explore), Seerr and Sonarr
  js/platform/  Tizen keys and device info, AVPlay / <video> player, home-bar tiles
  js/util/      preferences, interface size, formatting, streaming quality, storage
  service/      background services: the home-bar tiles, and the YouTube recap page on 127.0.0.1,
                and the page for typing a key or an address on your phone
scripts/        setup.sh (Tizen Studio, optional) and deploy.sh (build, bundle, install)
tools/          dev server, TV eval, network remote; browser/ drives a desktop Chrome
```

Plain JavaScript, no framework. Without `--bundle`, newer TVs (Chromium 85+) run the ES
modules directly with `<link rel="modulepreload">`.
</details>

<details>
<summary><b>Tizen and Plex notes</b></summary>

- Tizen 5.5 is Chromium 69: `js/util/compat.js` fills in what it lacks (`Object.fromEntries`,
  a sort that keeps equal items in order).
- Tizen 6.0 (Chromium 76) blocks `<script type="module">` from `file://`; Tizen 6.5
  allows it. Hence `--bundle`.
- No zoom-to-fill: AVPlay rejects a display rect larger than the screen, and its
  `setVideoRoi` crop isn't supported on this TV.
- No playback speed: AVPlay only does whole-number speeds (trick play), and the TV's
  `<video>` can't decode the AC3/EAC3 audio Plex sends it (it plays silent).
- AVPlay ignores the pixel aspect ratio of anamorphic files, so the app sizes the video
  rectangle itself.
- Trailers redirect to Plex's CDN, which AVPlay can't play, so they're streamed through
  the server.
- Plex Media Server 1.42 returns `400` for `start.m3u8` unless
  `/video/:/transcode/universal/decision` was called for the same session first.
- `X-Plex-Platform=Tizen` selects the server's profile for the official app, which
  rejects these transcode requests, so the app identifies itself as `Samsung`.
- With `X-Plex-Platform=Samsung`, requests from the TV get every file's container as
  `xxx` (the same request from a computer gets `mkv`), so the app takes it from the
  file's extension.
- Smart Hub Preview (the home-bar tiles) works for a sideloaded app. The background
  service in `app/service/` gets `webapis` as a global on Tizen 6.0; the
  `require('$WEBAPIS/webapis/webapis.js')` in Samsung's guide fails there.
- Seerr keeps its sign-in in a SameSite=Lax cookie, which the TV never sends back: the
  app runs from `file://`, so every call to Seerr is cross-site. After `/auth/plex` says
  who's asking, calls carry Seerr's API key and `X-API-User` with that person's id.
  The TV's web runtime lets the app call Seerr and Sonarr without CORS headers.
- YouTube's embedded player won't play in a page from `file://` (error 153: it wants a
  website to name). The app's second service serves `yt.html` on `127.0.0.1` and the
  app shows that page, which holds the player and passes YouTube's postMessage API
  through. The player fills the screen, since YouTube draws captions at its bottom edge;
  the app covers YouTube's title bar and "More videos" itself while they show.
- The home-bar service on Tizen 10 has `fetch` and Node's `fs`, so it keeps a recipe
  (server, token, each row's Plex key) and refreshes the tiles by itself; on Tizen 6
  it most likely has neither and only passes on what the app sends.
- Samsung TVs from 2018 on can't decode DTS. Plex copies the video and converts only
  the audio, to AC3 5.1.
- The full-screen CSS gradient behind the UI took almost two seconds per repaint on the
  TV's CPU; it's a 2×2 WebGL texture stretched by the GPU instead. See the
  [SamSUCKS README](https://github.com/rfaile313/samsucks#why-its-fast) for that story and
  the other performance work this app inherits.
</details>

## Privacy

Velox has no servers, ads or tracking of its own. [What it keeps and who it talks to](PRIVACY.md).

## Support

Velox is free. If it's useful to you, you can
[buy me a coffee on Ko-fi](https://ko-fi.com/superdos). It's also in the app, as a code
to scan in Settings → About.

## Credits

Based on [SamSUCKS](https://github.com/rfaile313/samsucks) by rfaile313, itself inspired
by [plx-native](https://github.com/GLinnik21/plx-native). Headings use
[Open Sans](https://fonts.google.com/specimen/Open+Sans) and body text
[Inter](https://rsms.me/inter/) (SIL Open Font License). QR codes:
[qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase
(MIT). The Matrix rain screensaver is modelled on
[MatrixRainWallpaper](https://github.com/FrostedxFlames/MatrixRainWallpaper) (MIT), with the
glyph font from [Rezmason/matrix](https://github.com/Rezmason/matrix) (MIT). BAFTA and Golden Globe
results come from the [Kometa](https://kometa.wiki) project's
[IMDb-Awards](https://github.com/Kometa-Team/IMDb-Awards) lists (MIT). DTS sound on file shares is converted
with the DTS decoder and AC-3 encoder of [FFmpeg](https://ffmpeg.org) 8.1.4, unchanged and built to WebAssembly
([LGPL 2.1 or later](app/service/dtsconv.LICENSE.txt); [its source](https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz)
and [how it's built](tools/dts)), and old kinds of video are played
with its decoders ([how they're built](tools/oldvideo)), both with [Emscripten](https://emscripten.org) (MIT). Rating logos belong to Rotten Tomatoes, IMDb and TMDB; the DVD Video logo to
DVD Format/Logo Licensing Corporation; Plex and the Plex logo belong to Plex, Inc.

Velox is an independent project, not affiliated with Plex or Samsung.

## License

Copyright © 2026 rfaile313 (SamSUCKS) and Velox contributors. Released under the
[GNU General Public License v3.0](LICENSE): you can use, study, change and share it,
and anything you distribute that's built on it must stay open source under the same
license.
