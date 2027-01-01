# Samsung's WASM player: can it change speed?

**Go, SDR and HDR, on the S85F (Tizen 10).** No older TV has been tried, so nothing is known below Tizen 10.
Build: `clips/make.py`, then `build.sh`.

| TV | Tizen | B0 loads | B1 plays | B2 playbackRate | B3 squeezed times | Change while playing | B4 |
|---|---|---|---|---|---|---|---|
| S85F (2025) | 10.0, Chromium 130 | yes | yes | yes | yes | 0.58 s | passes |

## S85F, 31 December 2026

EmssVersionInfo: emss 1, legacy 0, videoTexture 1, decodingMode 1, ultraLow 1, validation 1. SharedArrayBuffer is there though the page isn't isolated.
H.264 High 1080p24 with B-frames, Annex B with parameter sets on keyframes, no extradata: taken as it is. PCM 16-bit stereo.
20 s each (B1: 8 s), `currentTime` against `performance.now()`. No packet refused, no frame dropped, no stall while measuring.

| Step | Asked | Got | Frames | By eye |
|---|---|---|---|---|
| B1 with sound | 1 | 0.9999 | 192 | yes |
| B2 silent | 1.25 / 1.5 / 2 | 1.2500 / 1.5000 / 2.0000 | 601 / 721 / 961 | **no** / yes / **no** |
| B2 with sound | 1.25 / 1.5 / 2 | 1.2504 / 1.5002 / 2.0003 | 601 / 720 / 961 | yes / yes / yes |
| B3 with sound | 1.25 / 1.5 / 2 | 1.2500 / 1.5004 / 1.9994 | 601 / 720 / 960 | yes / yes / yes |

- The two marked no were the test's fault: "should be" stopped after 20 s while the picture went on (confirmed by the one who watched). The frame counts are what those speeds should give. Fixed since.
- Changing 1x to 1.5x while playing (B3, all opened again): 576 ms, on from the same place. By playbackRate nothing would have to be opened again; not tried in the middle of playing.
- Sync isn't measured in ms anywhere, only by eye and ear.

### B4, the same evening

| Step | Result | By eye and ear |
|---|---|---|
| playbackRate 1, 1.5, 2, 1 while playing | 1.000 / 1.499 / 2.000 / 1.002, no stall, nothing opened again | same tone all along, no break |
| AC-3 5.1 as it is, 1.5x (`audio/mp4; codecs="ac-3"`, kAc3) | 1.5001, none refused | beeps on the flashes |
| E-AC-3 5.1 as it is, 1.5x (`ec-3`, kEac3) | 1.5004, none refused | beeps on the flashes |
| HEVC Main 10 4K, 1x / 1.5x | 1.0005 / 1.5001, none dropped | smooth |
| HDR | see 1 January below | no HDR sign (none in the usual player either) |
| Ten quick seeks, 4K at 85 Mbit/s, data already in memory | 292-542 ms | plays on in step |
| Menu over 4K at 85 Mbit/s | 49.5 fps, longest frame 67 ms (mark: 50; this TV's page itself often runs at 49-50) | |
| Home and back after 14 s | goes on by itself where it was | yes |
| 10 minutes, 4K at 85 Mbit/s | 0 dropped, 0 stalls, speed 0.9999-1.0001 | beep still on the flash |

- **HDR:** the clip to compare with never played: AVPlay gave PLAYER_ERROR_INVALID_URI for the file's path in the package, and the plain `<video>` was taken away by a second error from it (the test's
  fault). So the yes to "same colours" says nothing, and the missing sign may be the player's, the clip's or nobody's: this TV puts up no sign for HDR in Velox's usual player either (seen 1 January 2027). Compare the pictures instead.
- Not tried: screen off and on, multichannel really coming out as 5.1, real films, the Frame.

### HDR, 1 January 2027

`velox-lab-hdr.wgt` (build.sh): bars from 0 to 1000 nits and BT.2020 colours, HEVC Main 10 4K HDR10, one at a time, back and forth: 1 AVPlay, 2 the WASM player, 3 the WASM player with the same values marked as SDR.

- By eye: 2 looks the same as 1, and 3 clearly greyer and duller than 2. All three played. So HDR10 gets through, from the stream itself (nothing about it is told to the player).
- By eye only, one person, knowing which was which. HDR10+ and Dolby Vision weren't tried.

### A real film, 1 January 2027

`velox-lab-film.wgt`: film.js takes an MKV apart while it's read from Plex (H.264 or HEVC, AC-3 or E-AC-3), films.mjs on the computer says which films. On the Mac: every packet as ffprobe has it in made-up files with
B-frames and open GOPs, also with the connection breaking. A film needs its bitrate times the speed from the network.

On the S85F (second run; the first found that the test itself read nothing after a skip backwards):

| | 1080p H.264, AC-3 5.1, 10 Mbit/s | 4K HDR10 HEVC, E-AC-3 5.1, 8.7 Mbit/s |
|---|---|---|
| Index read | 0.18 s | 0.27 s |
| 1x, 20 s | 0.9907 (another time 0.9993), 0 dropped | 0.9995, 0 dropped |
| 1.5x, 25 s | 1.5005, 0 dropped, 40 s ahead | 1.4999, 0 dropped, 40 s ahead |
| Ten skips | 3 to the place itself in 0.6-1.1 s, 7 **stuck**, then to the keyframe in 0.5-0.75 s | all to the place itself, 0.4-0.55 s, both ways |
| By eye and ear: lips at 1x, 1.5x and after the skips, voices | yes | yes |
| "Would you watch a film like this?" | yes | yes |

- **Stuck** when the keyframe is more than about 3 s before the place: on the way there the TV tells the keyframe's time, and lab.cc went by that, so the packets up to the place were never given. Fixed in lab.cc; **not run on a TV**.
- At 2x in free play the 1080p film had once been played past what was read (-2 s), 7-9 pictures dropped. Probably the network: reading gave 29-43 Mbit/s and a heavy scene at 2x can need that. `waits` stayed 0 then, so it
  doesn't show running dry: go by how far ahead it is.
- Not tried: long runs of a real film, subtitles, other tracks, MP4, sound other than Dolby, the end of a film, Dolby Vision, the Frame.
