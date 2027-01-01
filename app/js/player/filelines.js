// The lines of a text subtitle inside an MKV or MP4, read straight from the file
// through its index, a few at a time: the TV only hands over the line showing
// now, of the one track it plays. For a second subtitle (screens/player.js)
// and for syncing to a line that was heard.
import { openTrack } from './mkvcues.js';
import { openMp4Text } from './mp4text.js';
import { AssReader, CueTrack, srtCue } from './subtitles.js';
import { warn } from '../util/log.js';

const BEFORE = 10000, AHEAD = 30000; // kept read around the video, ms
const PARALLEL = 2;                  // while it plays; more when someone's waiting
const TRIES = 3;

// readRange(start, end) reads the video file; streamIndex as Plex gives it;
// mp4: { nth, of }, which of the file's text tracks it is, for an MP4.
// Throws when the file has no index of the track's lines.
export async function openLines(readRange, streamIndex, mp4) {
  const t = mp4 ? await openMp4Text(readRange, mp4.nth, mp4.of) : await openTrack(readRange, streamIndex);
  if (t.codec.indexOf('S_TEXT/') !== 0) throw new Error('codec ' + t.codec);
  const utf8 = new TextDecoder('utf-8');
  const ass = /\/(ASS|SSA)$/.test(t.codec) ? new AssReader() : null;
  if (ass) {
    utf8.decode(t.codecPrivate || new Uint8Array(0)).split(/\r?\n/).forEach(l => ass.line(l));
    ass.eventFields = []; // a packet's fields are always in the usual order
  }
  const entries = t.entries;
  const track = new CueTrack([]);
  const asked = new Map(); // entry index → its promise
  const tries = {};
  let inFlight = 0;

  function toCue(text, start, end) {
    if (!ass) return srtCue(start, end, text);
    // A packet: ReadOrder, Layer, Style, … A file's line has the times after Layer.
    const m = /^[^,]*,([^,]*),([\s\S]*)$/.exec(text);
    const cue = m && ass.line('Dialogue: ' + m[1] + ',0:00:00.00,0:00:00.00,' + m[2].replace(/\r?\n/g, '\\N'));
    return cue && Object.assign(cue, { start, end });
  }

  function read(n) {
    if (asked.has(n)) return asked.get(n);
    inFlight++;
    const p = t.timed(n).then(({ data, ms }) => {
      const start = Math.round(entries[n].ms);
      let next = n + 1;
      while (entries[next] && entries[next].ms <= start) next++;
      // No length given: until the next line, four seconds at most.
      const length = ms != null ? ms : Math.min(4000, entries[next] ? entries[next].ms - start : 4000);
      const cue = toCue(utf8.decode(data).replace(/\0+$/, ''), start, Math.round(start + length));
      if (cue && cue.text) track.add(cue);
    }).catch(e => {
      tries[n] = (tries[n] || 0) + 1;
      warn('subtitle line ' + n + ' failed', e.message);
      if (tries[n] < TRIES) setTimeout(() => asked.delete(n), 3000);
    }).then(() => { inFlight--; });
    asked.set(n, p);
    return p;
  }

  // The entries from one time to another.
  function range(from, to) {
    let lo = 0, hi = entries.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (entries[mid].ms < from) lo = mid + 1; else hi = mid; }
    const out = [];
    for (; lo < entries.length && entries[lo].ms < to; lo++) out.push(lo);
    return out;
  }

  return {
    count: entries.length,
    // The lines showing at ms, reading on from there.
    showing(ms) {
      for (const n of range(ms - BEFORE, ms + AHEAD)) {
        if (inFlight >= PARALLEL) break;
        if (!asked.has(n)) read(n);
      }
      return track.showing(ms);
    },
    // Every line that starts between two times, once they're read.
    async between(from, to) {
      const list = range(from, to);
      let i = 0;
      const work = async () => { while (i < list.length) await read(list[i++]); };
      await Promise.all([1, 2, 3, 4, 5, 6].map(work));
      return track.cues.filter(c => c.start >= from && c.start < to);
    },
  };
}
