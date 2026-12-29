# Making an add-on for Velox

An add-on gives Velox something more to play than your Plex libraries: a folder of
recordings, a camera, a video archive. Velox shows its folders and videos as a list and
plays them in its own player.

**An add-on is a web address that answers two questions in JSON.** You can write it in any
language and run it anywhere the TV can reach. It never runs inside Velox.

This is the first version, and it's small on purpose. Things may be added; what's here
should keep working.

## Try the example

[`example/server.js`](example/server.js) shares the videos in a folder. It needs
[Node.js](https://nodejs.org) 18 or later and nothing else.

1. On a computer: `node server.js /path/to/videos`
2. On the TV, as the Plex server's owner: **Settings → Add-ons → Add by address**, and type `http://192.168.1.10:7070`, with your computer's own address.
3. It's now in Home's menu.

It has no password: anyone on your network can read what's in that folder while it runs.

## What to answer

### `GET /manifest.json`

Who you are. Velox asks this when the add-on is added or checked.

```json
{ "protocol": 1, "id": "example.folder", "name": "My recordings", "version": "1.0.0" }
```

| Field | |
|---|---|
| `protocol` | Always the number `1`. Required. |
| `name` | What it's called in Velox, unless the person types a name of their own. |
| `id`, `version` | Yours to choose. Velox doesn't use them yet. |

### `GET /browse` and `GET /browse?path=…`

What's in a folder. Without `path` it's the top one. `path` is whatever you gave as a
folder's `path`, so it can be a real path, a number or a search.

```json
{
  "items": [
    { "type": "folder", "id": "2026", "title": "2026", "path": "2026" },
    {
      "type": "video",
      "id": "2026/concert.mkv",
      "title": "Concert",
      "url": "file/2026/concert.mkv",
      "container": "mkv",
      "size": 1843200000,
      "modified": 1798531200000,
      "duration": 5400000,
      "subtitles": [{ "url": "file/2026/concert.sv.srt", "lang": "sv", "format": "srt" }]
    }
  ]
}
```

Every item:

| Field | |
|---|---|
| `type` | `"folder"` or `"video"`. Required. |
| `title` | What's shown. Required. |
| `id` | Different for every item, and always the same for the same video: where you stopped and what you've watched are remembered by it. Required. |
| `modified` | When it was last changed, in milliseconds since 1970. |
| `order` | A number, to have them in your own order instead of by name. |

Folders:

| Field | |
|---|---|
| `path` | What Velox asks `/browse` for to open it. Required. |
| `disc` | `true` when the folder is really a disc, like a DVD with its titles in it. Search doesn't look inside those. |

Videos:

| Field | |
|---|---|
| `url` | Where the video is. Required. It may be relative to the add-on's address. |
| `container` | The kind of file: `mp4`, `mkv`, `ts`, `avi`… Always give it: for `mkv` and `webm`, Velox reads the names of the sound tracks and subtitles from the file. |
| `size` | In bytes. |
| `duration` | In milliseconds. |
| `subtitles` | Files beside the video: `url`, `lang` (`sv`, `eng`, `en.forced`, `English SDH`…) and `format` (`srt`, `vtt`, `ass` or `ssa`). |
| `audio` | The sound tracks in the file's order, for files that don't name them: `[{ "lang": "en", "codec": "ac3" }]`. |

Items missing something required are left out.

### The video itself

- **Answer `Range`** (`206` with `Content-Range`), or the TV can't skip or resume.
- Expect requests to be broken off: that's what the TV does when somebody skips.
- The TV plays the file as it is. Nothing converts it, so it has to be something the TV can
  play. Most H.264 and HEVC files in MP4 or MKV are fine; DTS sound isn't.

### When something's wrong

Answer with an error status and say why. Velox shows the text:

```json
{ "error": "The recorder is switched off" }
```

Answer within 20 seconds, or Velox gives up.

Send `Access-Control-Allow-Origin: *` with everything. A browser needs it when you try
Velox on a computer.

## What Velox does for you

Search through the folders, sorting, filters, pinned folders, watched marks, resuming, the
next episode by its name, and the choice of sound and subtitles. All of it is kept on the TV.
Your add-on isn't told what somebody has watched.

Search opens the folders one after the other, four at a time, so answer `/browse` quickly.

## What an add-on gets to know

Only what it's asked for: which folder, which file, which part of it, and the TV's address
on the network, as any web server does. Never the Plex sign-in, who is watching, or what's
in the Plex library.

It works the other way too: people trust you with what you put on their TV. Each add-on is
shown only to the person who added it, until they choose who else sees it, because
**Plex's age limits don't apply to add-ons**.

## Before you share it

- Keep to the folder you mean to share: check every `path` and `url` you're asked for.
  The example shows one way.
- Say so if it has no password. Velox has no field for one yet, but the address can hold a
  long random part, like `http://192.168.1.10:7070/k3v9x…`.
- Only offer what you have the right to.

The code on Velox's side is in [`app/js/addons.js`](../app/js/addons.js), and the built-in
file share in [`app/service/share.js`](../app/service/share.js) answers the same questions.
