# Developing Velox

Plain JavaScript, no framework and no build step beyond bundling. How to install a release is
in the [README](README.md).

## Building it

You need a Mac or Linux computer with `git`, `zip` and [Node.js](https://nodejs.org) 18 or
newer, and `apps2samsung-cli` from [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung/releases).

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

Then put it on the TV:

```sh
./apps2samsung-cli install build/velox.wgt --tv <tv-ip> --launch
```

### With Samsung's Tizen Studio instead

As in the original project: run `./scripts/setup.sh` once. It installs Samsung's
command-line tools, finds your TV, creates a signing certificate and writes `.env`. After
that, `./scripts/deploy.sh --bundle` builds, signs, installs and launches the app in one
go.

## Dev loop: logs, remote control and benchmarks on the real TV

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

## How the code is laid out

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

## Tizen and Plex notes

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
