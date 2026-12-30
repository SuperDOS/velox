// The chapters a video file has of its own (a file share's, which Plex knows
// nothing of), in the shape of Plex's: [{ startTimeOffset, tag }]. From an
// MKV's Chapters, or an MP4's list of them (moov › udta › chpl), read in small
// pieces wherever in the file they are. readRange(start, end) → Uint8Array.
import { listChapters } from './mkvcues.js';

const MOST = 200;
const name = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

// The box of that kind between from and to (to: null, as far as the file goes): { at (its data), end } or null.
async function box(readRange, kind, from, to) {
  for (let at = from, n = 0; (to == null || at + 8 <= to) && n < 100; n++) {
    const b = await readRange(at, at + 16);
    if (b.length < 8) return null;
    let size = u32(b, 0), head = 8;
    if (size === 1 && b.length >= 16) { size = u32(b, 8) * 4294967296 + u32(b, 12); head = 16; }
    if (name(b, 4) === kind) return { at: at + head, end: size ? at + size : to };
    if (size < 8) return null; // to the end of the file, or nonsense
    at += size;
  }
  return null;
}

async function mp4Chapters(readRange) {
  const moov = await box(readRange, 'moov', 0, null);
  const udta = moov && await box(readRange, 'udta', moov.at, moov.end);
  const list = udta && await box(readRange, 'chpl', udta.at, udta.end);
  if (!list || !list.end || list.end - list.at > 1 << 20) return [];
  const b = await readRange(list.at, list.end);
  const utf8 = new TextDecoder('utf-8'), out = [];
  let at = b[0] ? 8 : 4; // version 1 has four bytes more
  for (let left = b[at++]; left > 0 && at + 9 <= b.length; left--) {
    const ms = Math.round((u32(b, at) * 4294967296 + u32(b, at + 4)) / 10000), size = b[at + 8];
    out.push({ ms, name: utf8.decode(b.subarray(at + 9, at + 9 + size)) });
    at += 9 + size;
  }
  return out;
}

export async function fileChapters(container, readRange) {
  const list = /^(mkv|webm)$/.test(container) ? await listChapters(readRange) : /^(mp4|m4v|mov)$/.test(container) ? await mp4Chapters(readRange) : [];
  return list.slice(0, MOST).map(c => ({ startTimeOffset: c.ms, tag: c.name }));
}
