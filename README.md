<p align="center">
  <img src="app/icon.png" alt="Velox" width="117">
</p>

<h1 align="center">Velox</h1>

<p align="center"><b>A Plex app for Samsung TVs from 2020 on</b></p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="FEATURES.md">All features</a> ·
  <a href="https://github.com/SuperDOS/velox/releases">Releases</a>
</p>

Velox is a Plex app you install yourself, beside the official one or instead of it. It uses
your own Plex server, users and watch history. It was made on a 2021 Frame, where Home is up
about a second after it starts, and it's free and open source.

<p align="center">
  <img src="docs/media/home.jpg" alt="Home with the left menu and a row of BAFTA-winning shows" width="100%">
</p>

- **Plays the file you have.** MKV, MP4 and AVI with H.264 or HEVC play directly, up to 4K.
  When only the sound is a problem, usually DTS, Plex converts just the sound.
- **Draws Blu-ray and DVD subtitles itself,** so Plex doesn't have to re-encode the film to
  show them.
- **Fixes subtitles that are out of step:** press OK when someone speaks, then pick
  the line you heard.
- **Shows two subtitles at once,** in two languages, each with its own sync.
- **Knows the whole show.** Seasons you don't have are there too, greyed, and can be requested
  through Seerr. A ratings page has every episode's score.
- **Puts friends' servers on your Home,** with a row of what they have and you don't.
- **Lets everyone arrange their own Home:** each Plex user has their own rows and menu.
- **Plays files outside Plex** from a folder on your NAS, old AVIs and DVD folders included.

## Install

You need a Samsung TV from 2020 or newer (Tizen 5.5 and up), a Plex Media Server it can reach,
and a computer or phone on the same network.

**1. Turn on Developer Mode on the TV**

1. Press **Home** and open **Apps**.
2. On the Apps screen, type **1 2 3 4 5** on the remote (use the **123** button for the
   on-screen keypad if your remote has no number keys).
3. Switch **Developer mode** to **On** and enter the IP address of the computer or phone
   you'll install from. Only that one can install apps, so if its address changes, enter the
   new one here.
4. Restart the TV: hold the **Power** button until it turns off and back on.

**2. Install Velox with Apps2Samsung**

[Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung#get-it) puts apps on Samsung TVs and
signs them for you. It runs on Windows, Mac, Linux, Android and iPhone. Open it, pick your TV,
find **Velox** in the catalog and press Install. The first time, it may ask you to sign in with a
Samsung account to make the certificate.

<details>
<summary>From a terminal, or with a downloaded file</summary>

```sh
./apps2samsung-cli scan                                         # find the TV's IP
./apps2samsung-cli install Velox --tv <tv-ip> --launch          # from the catalog
./apps2samsung-cli install velox.wgt --tv <tv-ip> --launch      # or a file from the releases page
```

On a Mac, unblock the tool once with `xattr -d com.apple.quarantine apps2samsung-cli`.
</details>

**3. Sign in**

Velox opens on the TV. Go to **[plex.tv/link](https://plex.tv/link)** and enter the code it
shows, or scan the QR code.

**Updating:** install it again the same way. Your sign-in and settings stay, so don't uninstall
first. Velox tells you when there's a new version. With
[TV-Store](https://github.com/Apps2Samsung/TV-Store) from Apps2Samsung on the TV, it can be
updated right there.

**If something doesn't work:** Settings → About → **Check this TV** tries what Velox needs in
about two minutes and gives you a code to send the result with. If the TV and the server are on
different VLANs, the TV must reach the server on TCP 32400.

## What it looks like

<table>
  <tr>
    <td width="50%"><img src="docs/media/detail.jpg" alt="Show page with season posters"><br><sub>A show, with the seasons you have and the ones you don't</sub></td>
    <td width="50%"><img src="docs/media/ratings.jpg" alt="Every episode's rating in a grid, a row per season"><br><sub>Every episode's rating, in a grid or a timeline; the ones you don't have are dark with a coloured edge</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/subtitle-look.jpg" alt="Subtitle look: the editor over a test picture"><br><sub>How subtitles look, set over a picture</sub></td>
    <td><img src="docs/media/home-rows.jpg" alt="Rows on Home: every row with its posters, to move or hide"><br><sub>Arranging the rows on Home</sub></td>
  </tr>
  <tr>
    <td><img src="docs/media/shared-row.jpg" alt="Home with a New from friend row of titles from a shared server"><br><sub>What's new on a friend's server</sub></td>
    <td><img src="docs/media/screensaver-fireflies.jpg" alt="Fireflies screensaver: a pond under tonight's moon"><br><sub>A screensaver: fireflies under tonight's moon</sub></td>
  </tr>
</table>

<sub>Taken in Chrome on a computer, which runs the same app as the TV. The shared-server picture
uses a made-up library.</sub>

## What else it does

- **Home and libraries:** trailers, award winners as rows and filters, collections, genres,
  playlists, a jump by letter, and pinned collections in the menu.
- **Watching:** skip intro, recap and credits, chapters, up next, play queue, sleep timer,
  finding missing subtitles.
- **Title pages:** scores, reviews, Common Sense Media ages, where to watch what you don't have.
- **With other services:** Seerr and Sonarr, Trakt, season recaps from YouTube.
- **Look:** themes, your own colours, interface size, screensavers.

All of it, screen by screen, and the remote's shortcuts: **[FEATURES.md](FEATURES.md)**.

## What it doesn't do

- Zoom to fill the screen, or change the playback speed: the TV's player can't.
- Play DTS as it is: Samsung TVs from 2018 on can't, so the sound is converted.
- Music and photo libraries, and live TV.

## Developing

Building it yourself, logs and tests on a real TV, and what we've learned about Tizen and Plex:
**[DEVELOPMENT.md](DEVELOPMENT.md)**.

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
[IMDb-Awards](https://github.com/Kometa-Team/IMDb-Awards) lists (MIT). DTS sound, on file shares
and from Plex, is converted with the DTS decoder and AC-3 encoder of [FFmpeg](https://ffmpeg.org) 8.1.4, unchanged and built to WebAssembly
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
