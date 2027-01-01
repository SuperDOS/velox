// One text subtitle (mov_text, "tx3g") inside an MP4, read over HTTP ranges
// without downloading the file: from the track's own tables, when each line is
// and where. The TV lists these tracks, but hands over none of their lines
// (seen on Tizen 10). As openTrack in mkvcues.js gives an MKV's:
// { codec, entries: [{ ms }], timed(i) → Promise<{ data, ms }> }.
// readRange(start, end) → Promise<Uint8Array> (end exclusive).
const u16 = (b, at) => (b[at] << 8) | b[at + 1];
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u64 = (b, at) => u32(b, at) * 4294967296 + u32(b, at + 4);
const name = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const PEEK = 2048;          // a track's own boxes are at its start, before its tables
const TABLES = 8 << 20;     // more than any subtitle's

function header(b, at) {
  if (at + 8 > b.length) return null;
  const size = u32(b, at);
  if (size === 1) return at + 16 > b.length ? null : { kind: name(b, at + 4), head: 16, size: u64(b, at + 8) };
  return { kind: name(b, at + 4), head: 8, size };
}

// The boxes between two places of the bytes at hand, { kind, at (its data), end }; the last may go on past them.
function boxes(b, from, to) {
  const out = [];
  for (let at = from; at < to;) {
    const h = header(b, at);
    if (!h || h.size < h.head) break;
    out.push({ kind: h.kind, at: at + h.head, end: at + h.size });
    at += h.size;
  }
  return out;
}
const find = (b, list, kind) => list.find(x => x.kind === kind) || null;
function inside(b, from, to, ...path) {
  let at = { at: from, end: to };
  for (const kind of path) {
    at = at && find(b, boxes(b, at.at, Math.min(at.end, b.length)), kind);
  }
  return at;
}

// nth of its `of` text tracks, as Plex lists them: a file with another number of them isn't read.
export async function openMp4Text(readRange, nth, of) {
  // The film's index, before or after its pictures.
  let moov = null;
  for (let at = 0, n = 0; n < 50 && !moov; n++) {
    const h = header(await readRange(at, at + 16), 0);
    if (!h || h.size < h.head) break;
    if (h.kind === 'moov') moov = { at: at + h.head, end: at + h.size };
    at += h.size;
  }
  if (!moov) throw new Error('mp4: no index');

  const found = [];
  let scale = 1000; // the film's own, for a track's delay
  for (let at = moov.at, n = 0; at + 8 <= moov.end && n < 200; n++) {
    const b = await readRange(at, Math.min(moov.end, at + PEEK));
    const h = header(b, 0);
    if (!h || h.size < h.head) break;
    if (h.kind === 'mvhd') scale = u32(b, h.head + (b[h.head] ? 20 : 12)) || scale;
    if (h.kind === 'trak') {
      const stsd = inside(b, h.head, h.size, 'mdia', 'minf', 'stbl', 'stsd');
      if (stsd && stsd.at + 16 <= b.length && name(b, stsd.at + 12) === 'tx3g') found.push({ at, end: at + h.size });
    }
    at += h.size;
  }
  if (found.length !== of || !found[nth]) throw new Error('mp4: ' + found.length + ' text tracks, not ' + of);

  const { at, end } = found[nth];
  if (end - at > TABLES) throw new Error('mp4: index too long');
  const b = await readRange(at, end);
  const head = header(b, 0).head;
  const mdhd = inside(b, head, b.length, 'mdia', 'mdhd');
  const stbl = inside(b, head, b.length, 'mdia', 'minf', 'stbl');
  const table = kind => inside(b, stbl.at, stbl.end, kind);
  const [stts, stsz, stsc, stco, co64] = ['stts', 'stsz', 'stsc', 'stco', 'co64'].map(table);
  if (!mdhd || !stts || !stsz || !stsc || !(stco || co64)) throw new Error('mp4: no table of the lines');
  const unit = 1000 / (u32(b, mdhd.at + (b[mdhd.at] ? 20 : 12)) || 1000);

  // An empty start (the track comes in later), or one that's cut.
  let shift = 0;
  const elst = inside(b, head, b.length, 'edts', 'elst');
  if (elst) {
    const long = b[elst.at] === 1, step = long ? 20 : 12;
    for (let i = 0, n = u32(b, elst.at + 4); i < n; i++) {
      const e = elst.at + 8 + i * step;
      const length = long ? u64(b, e) : u32(b, e);
      const from = long ? (u32(b, e + 8) === 0xffffffff ? -1 : u64(b, e + 8)) : u32(b, e + 4) | 0;
      if (from >= 0) { shift -= from * unit; break; }
      shift += length * 1000 / scale;
    }
  }

  const count = u32(b, stsz.at + 8), same = u32(b, stsz.at + 4);
  const sizeOf = i => same || u32(b, stsz.at + 12 + i * 4);
  const chunks = stco || co64, chunkCount = u32(b, chunks.at + 4);
  const runs = u32(b, stsc.at + 4);
  const entries = [];
  let sample = 0, run = 0;
  let tick = 0, t = 0, left = u32(b, stts.at + 4) ? u32(b, stts.at + 8) : 0;
  for (let c = 0; c < chunkCount && sample < count; c++) {
    while (run + 1 < runs && u32(b, stsc.at + 8 + (run + 1) * 12) <= c + 1) run++;
    let pos = stco ? u32(b, stco.at + 8 + c * 4) : u64(b, co64.at + 8 + c * 8);
    for (let k = u32(b, stsc.at + 12 + run * 12); k > 0 && sample < count; k--, sample++) {
      while (!left && t + 1 < u32(b, stts.at + 4)) { t++; left = u32(b, stts.at + 8 + t * 8); }
      const length = u32(b, stts.at + 12 + t * 8), size = sizeOf(sample);
      // Two bytes say how long the text is: with no more than that, it's the gap between two lines.
      if (size > 2) entries.push({ ms: tick * unit + shift, length: length * unit, pos, size });
      tick += length;
      left--;
      pos += size;
    }
  }
  if (!entries.length) throw new Error('mp4: no lines'); // in pieces (moof), or nothing said

  return {
    codec: 'S_TEXT/UTF8',
    entries,
    async timed(i) {
      const e = entries[i], d = await readRange(e.pos, e.pos + e.size);
      let data = d.subarray(2, 2 + u16(d, 0)); // after the text come its styles
      const order = data.length > 1 ? u16(data, 0) : 0;
      if (order === 0xfeff || order === 0xfffe) data = new TextEncoder().encode(new TextDecoder(order === 0xfeff ? 'utf-16be' : 'utf-16le').decode(data));
      return { data, ms: e.length };
    },
  };
}
