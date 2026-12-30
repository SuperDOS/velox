# Privacy

Velox is a free, open source Plex client for Samsung TVs. It has no servers of its
own, no accounts, no ads and no tracking or statistics. The people who make Velox
never receive anything about you or what you watch.

Velox does talk to other services to do its job. This page says which ones, what they
are sent and how to turn it off. Any service you connect to also sees your IP address,
as with any website, and handles what it gets under its own privacy policy.

*Last updated: 30 December 2026*

## What is kept on the TV

Everything Velox remembers is stored on the TV, in the app's own storage:

- your Plex sign-in, and the servers and users it gives access to
- your settings, and copies of some lists so that screens open faster
- if you use them: your Trakt sign-in, the address and API key of Seerr, a YouTube API
  key, the address for home automation, and the address, user name and password of your
  file shares, with what you've watched there

It isn't encrypted by Velox, so for a file share it's best to use an account that can only read
the videos.

Signing out of Plex in Velox removes your Plex and Trakt sign-ins from the TV, and Velox's
rows from the TV's home screen. Your file shares and settings stay, but another Plex account
can't open your file shares, only remove them. Uninstalling Velox removes everything. You can also remove
Velox under Authorized Devices in your Plex account.

## What is always used

- **Your Plex server, and servers shared with you:** what you browse and play, how far
  you've watched, and the ratings and changes you make.
- **Plex (plex.tv):** signing in, finding your servers, your Watchlist, information about
  titles and people, and you and your friends' activity. Requests carry your Plex sign-in,
  a random ID made for this installation, and the TV's model, name and system version.

## What is on from the start

- **GitHub:** Velox looks there for a new version, at most twice a day. Nothing about you
  is sent. Turn it off with Check for updates, in Settings → About.
- **Award lists (GitHub, the Kometa project):** whole lists are downloaded when Velox shows or
  filters by awards. Which titles you have or look at isn't sent.
- **The TV's home screen:** the rows Velox shows there, such as Continue Watching, are
  handed to Samsung's TV software. Choose which with Rows in the home bar, in
  Settings → Home.

## What is only used if you set it up or open it

- **Trakt:** see below.
- **Seerr:** your own Seerr server gets your Plex sign-in, to know who you are, and the
  requests you make. For single episodes, your own Sonarr server gets the request.
  Posters for requests come from TMDB (image.tmdb.org).
- **Season recaps:** a search with the show's name and season goes to YouTube (Google),
  with the API key you entered. Playing a recap opens YouTube's player, which may set
  cookies.
- **IntroDB:** the show's IMDb ID, season and episode number are sent, to find intros and
  credits.
- **Original titles in Latin letters:** the title's IMDb ID goes to Wikidata, and its article is
  read from Wikipedia.
- **File shares:** Velox connects straight to the NAS or computer you added. When you add one,
  it asks the addresses on your home network which of them share files.
- **Home automation:** the address you enter is told when a video starts, pauses, ends
  and so on. What you're watching is only included if you turn that on.
- **Typing on your phone:** the page is served by the TV itself, on your own network.
- **Check this TV:** the result is only sent if you scan the code and post it on GitHub
  yourself.

## Trakt

Trakt is only used if you connect your own account, in Settings → Account. Each Velox
user connects their own.

- **What Trakt is sent:** the film or episode you play (its title, year and IMDb, TMDB or
  TVDB ID, or the show, season and episode number), how far in you are, and when it
  starts, pauses and ends. Trailers and videos from a file share aren't sent.
- **What Velox reads from Trakt:** your account settings, once when you connect, to
  show your user name. Only the user name is kept.
- **What is kept on the TV:** your user name and the sign-in Trakt gives Velox. Velox never
  sees your Trakt password.
- **To pause it:** set Trakt logging to Muted, in Settings or in the player's Options.
- **To stop it:** choose Disconnect in Settings → Account. Velox forgets the sign-in and asks
  Trakt to cancel it. You can also remove Velox in Trakt's own settings. What Trakt has
  already logged stays there until you delete it on Trakt.

Velox uses Trakt but is not endorsed or certified by Trakt.

## Questions and changes

Ask by opening an [issue on GitHub](https://github.com/SuperDOS/velox/issues). Issues are
public, so leave out anything private. Changes to this page can be seen in its
[history](https://github.com/SuperDOS/velox/commits/main/PRIVACY.md).
