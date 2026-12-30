// What kind of video a file the TV refused has inside: AVI, MOV/MP4 and WMV say
// it by a four-letter name near the start. Only read once playing has failed.

// Kinds the TVs' player doesn't have.
const OLD = { DIV3: 'DivX 3', DIV4: 'DivX 3', DIV5: 'DivX 3', DIV6: 'DivX 3', MP43: 'DivX 3', MP42: 'Microsoft MPEG-4', MP41: 'Microsoft MPEG-4', MPG4: 'Microsoft MPEG-4',
  CVID: 'Cinepak', IV31: 'Indeo 3', IV32: 'Indeo 3', IV41: 'Indeo 4', IV50: 'Indeo 5', MSVC: 'Microsoft Video 1', CRAM: 'Microsoft Video 1',
  SVQ1: 'Sorenson 1', SVQ3: 'Sorenson 3', RLE: 'QuickTime Animation', RPZA: 'QuickTime Video', SMC: 'QuickTime Graphics',
  WMV1: 'WMV 7', WMV2: 'WMV 8', WMV3: 'WMV 9', WMVA: 'WMV 9', WVC1: 'VC-1', DVSD: 'DV', DVC: 'DV', DVCP: 'DV', HFYU: 'HuffYUV', VP60: 'VP6', VP61: 'VP6', VP62: 'VP6',
  APCN: 'ProRes', APCH: 'ProRes', APCS: 'ProRes', APCO: 'ProRes', AP4H: 'ProRes' };
// Kinds it has, so there's something else about the file.
const USUAL = { XVID: 'MPEG-4', DIVX: 'MPEG-4', DX50: 'MPEG-4', FMP4: 'MPEG-4', MP4V: 'MPEG-4', H264: 'H.264', X264: 'H.264', AVC1: 'H.264', HVC1: 'HEVC', HEV1: 'HEVC',
  AV01: 'AV1', MJPG: 'Motion JPEG', JPEG: 'Motion JPEG', H263: 'H.263', S263: 'H.263', MPG1: 'MPEG-1', MPG2: 'MPEG-2' };

const START = 65536;
const INDEX_MAX = 4 << 20;
const text = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const be32 = (s, i) => ((s.charCodeAt(i) << 24) | (s.charCodeAt(i + 1) << 16) | (s.charCodeAt(i + 2) << 8) | s.charCodeAt(i + 3)) >>> 0;
const VIDEO_STREAM = '\xc0\xef\x19\xbc\x4d\x5b\xcf\x11\xa8\xfd\x00\x80\x5f\x5c\x44\x2b'; // ASF's id for one

function inAvi(s) {
  for (let k = s.indexOf('strh'); k > 0; k = s.indexOf('strh', k + 4)) {
    if (s.substr(k + 8, 4) !== 'vids') continue;
    const f = s.indexOf('strf', k);
    return f > 0 ? s.substr(f + 24, 4) : '';
  }
  return '';
}
// The index (moov) is at the start or after the video.
async function inMov(s, read) {
  let at = 0;
  for (let n = 0; n < 16; n++) {
    const head = at + 16 <= s.length ? s.substr(at, 16) : text(await read(at, at + 16));
    if (head.length < 8) return '';
    let size = be32(head, 0);
    if (size === 1 && head.length >= 16) size = be32(head, 8) * 4294967296 + be32(head, 12);
    if (head.substr(4, 4) === 'moov') {
      const moov = text(await read(at, at + Math.min(size || INDEX_MAX, INDEX_MAX)));
      for (let k = moov.indexOf('stsd'); k > 0; k = moov.indexOf('stsd', k + 4)) {
        const name = moov.substr(k + 16, 4);
        if (known(name)) return name;
      }
      return '';
    }
    if (size < 8) return '';
    at += size;
  }
  return '';
}
function inWmv(s) {
  const k = s.indexOf(VIDEO_STREAM);
  return k < 0 ? '' : s.substr(k + 81, 4);
}
const plain = name => name.replace(/[\0 ]+$/, '').toUpperCase();
const known = name => OLD[plain(name)] || USUAL[plain(name)];

// read(start, end) → Promise<Uint8Array>. → { name, old: the TV doesn't have it }, or null.
export async function videoKind(read) {
  const s = text(await read(0, START));
  const name = s.substr(0, 4) === 'RIFF' ? inAvi(s) : s.substr(0, 4) === '\x30\x26\xb2\x75' ? inWmv(s)
    : /^(ftyp|moov|mdat|wide|free|skip|pnot)$/.test(s.substr(4, 4)) ? await inMov(s, read) : '';
  return known(name) ? { name: known(name), old: !!OLD[plain(name)] } : null;
}
