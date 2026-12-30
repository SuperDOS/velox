// The tracks of a video Plex knows nothing of (a file share's), in the shape of
// Plex's streams, so the player treats them alike: text files beside it, and
// what's inside, from the file itself for MKV (names, languages, picture
// subtitles), else what the TV says of it once it's open.
import { listTracks } from './mkvcues.js';
import { LANGUAGES, languageName, toTag, norm, sameLang, isForced, isSDH } from './tracks.js';

const CODECS = { 'S_TEXT/UTF8': 'srt', 'S_TEXT/ASS': 'ass', 'S_TEXT/SSA': 'ssa', 'S_TEXT/WEBVTT': 'vtt', 'S_HDMV/PGS': 'pgs', S_VOBSUB: 'vobsub',
  A_AC3: 'ac3', A_EAC3: 'eac3', A_DTS: 'dca', A_TRUEHD: 'truehd', A_FLAC: 'flac', A_OPUS: 'opus', A_VORBIS: 'vorbis', 'A_MPEG/L3': 'mp3', 'A_MPEG/L2': 'mp2',
  'V_MPEG4/ISO/AVC': 'h264', 'V_MPEGH/ISO/HEVC': 'hevc', V_VP9: 'vp9', V_AV1: 'av1', V_MPEG2: 'mpeg2video' };
const SAID = { dca: 'DTS', truehd: 'TrueHD', eac3: 'E-AC-3', ac3: 'AC-3' };
const codecOf = c => CODECS[c] || (/^A_AAC/.test(c) ? 'aac' : /^A_PCM/.test(c) ? 'pcm' : /^V_MPEG4/.test(c) ? 'mpeg4' : c.toLowerCase());
export const codecName = c => SAID[c] || String(c || '').toUpperCase();
const speakers = n => (!n ? '' : n === 1 ? 'mono' : n === 2 ? 'stereo' : n === 6 ? '5.1' : n === 8 ? '7.1' : n + ' channels');

// The two-letter form of more languages, by which an old text file's letters are known (subtitles.js).
const TAGS = { ces: 'cs', slk: 'sk', hun: 'hu', slv: 'sl', hrv: 'hr', bos: 'bs', ron: 'ro', sqi: 'sq', ukr: 'uk', bul: 'bg', srp: 'sr', mkd: 'mk', bel: 'be',
  ell: 'el', heb: 'he', fas: 'fa', urd: 'ur', vie: 'vi', tha: 'th', est: 'et', lav: 'lv', lit: 'lt', isl: 'is' };
// Chinese is written in two ways, with letters of their own.
const CHINESE = { cht: 'zh-TW', 'zh-tw': 'zh-TW', 'zh-hk': 'zh-TW', 'zh-hant': 'zh-TW', chs: 'zh', 'zh-cn': 'zh', 'zh-hans': 'zh' };
const tagOf = code => toTag(code) || TAGS[norm(code)] || '';

// 'sv', 'swe', 'en-US' or 'English': the language codes a stream carries.
function language(word) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return {};
  if (CHINESE[w.replace('_', '-')]) return { languageCode: 'zho', languageTag: CHINESE[w.replace('_', '-')], language: 'Chinese' };
  const l = LANGUAGES.find(x => x[1].toLowerCase() === w || x[2] === w.split(/[-_]/)[0] || sameLang(x[0], w));
  if (l) return { languageCode: l[0], languageTag: l[2], language: l[1] };
  const named = Object.keys(TAGS).find(c => languageName(c).toLowerCase() === w);
  if (named) return { languageCode: named, languageTag: TAGS[named], language: languageName(named) };
  if (!/^[a-z]{2,3}([-_][a-z]{2,4})?$/.test(w)) return {};
  const code = w.split(/[-_]/)[0], name = languageName(code);
  return name === code ? {} : { languageCode: code, languageTag: code.length === 2 ? code : tagOf(code), language: name };
}
const titled = (lang, name) => (!lang ? name : name && name.toLowerCase().indexOf(lang.toLowerCase()) < 0 ? lang + ' · ' + name : name || lang);

// What a name's words say of its language, from the last one back. whole: they
// may be the film's name ('A Star Is Born.eng'), so only the last one counts.
const MARKS = /^(forced|signs|sdh|cc|hi|full|default|utf-?8|\d+)$/i;
function saidIn(words, whole) {
  const real = words.filter(w => !MARKS.test(w)).reverse();
  return (whole ? real.slice(0, 1) : real).map(language).find(x => x.language) || (/^hi$/i.test(words[words.length - 1] || '') && language('hi')) || {};
}

// [{ url, lang: what the file's name says after the video's ('sv', 'en.forced', 'English SDH'), whole: it's the whole name, format }]
export function besideStreams(id, files) {
  return files.map((f, i) => {
    const words = f.lang.split(/[.\s_()[\]]+/).filter(Boolean);
    const l = saidIn(words, f.whole);
    const forced = words.some(w => /^(forced|signs)$/i.test(w)), hearing = words.some(w => /^(sdh|cc|hi)$/i.test(w)) && words.length > 1;
    return Object.assign({ id: id + ':b' + i, streamType: 3, key: f.url, codec: f.format, forced, hearingImpaired: hearing,
      displayTitle: l.language ? l.language + (forced ? ' (forced)' : hearing ? ' (SDH)' : '') : f.lang || 'Subtitles' }, l);
  });
}

export async function mkvStreams(id, readRange) {
  return (await listTracks(readRange)).filter(t => t.type).map(t => {
    const l = language(t.language), codec = codecOf(t.codec);
    const s = Object.assign({ id: id + ':' + t.index, index: t.index, streamType: { video: 1, audio: 2, subtitle: 3 }[t.type], codec, title: t.name, isDefault: t.isDefault, forced: t.forced, hearingImpaired: t.hearing }, l);
    if (t.type === 'video') return Object.assign(s, { width: t.width, height: t.height });
    if (t.type === 'subtitle') return Object.assign(s, { displayTitle: titled(l.language, t.name) || 'Track ' + (t.index + 1) });
    return Object.assign(s, { channels: t.channels, displayTitle: (titled(l.language, t.name) || 'Track ' + (t.index + 1)) + ' (' + [codecName(codec), speakers(t.channels)].filter(Boolean).join(' ') + ')' });
  });
}

// What a file share's service says a file's sounds are: [{ codec, lang }].
export function soundStreams(id, sounds) {
  return sounds.map((s, i) => {
    const l = language(s.lang);
    return Object.assign({ id: id + ':s' + i, index: i, streamType: 2, codec: s.codec, displayTitle: (l.language || 'Audio ' + (i + 1)) + ' (' + codecName(s.codec) + ')' }, l);
  });
}

// A DVD's, from its IFO files: { stream, lang, kind (what they're for) }.
export function dvdStreams(id, list) {
  return list.map((s, i) => {
    const l = language(s.lang), forced = s.kind === 9, hearing = s.kind >= 5 && s.kind <= 7;
    const name = (l.language || 'Subtitles ' + (i + 1)) + (forced ? ' (forced)' : hearing ? ' (SDH)' : s.kind >= 13 && s.kind <= 15 ? ' (commentary)' : '');
    return Object.assign({ id: id + ':d' + s.stream, streamType: 3, codec: 'vobsub', dvd: true, index: s.stream, forced, hearingImpaired: hearing,
      title: s.kind >= 13 && s.kind <= 15 ? 'Commentary' : '', displayTitle: name }, l);
  });
}

// From AVPlay (platform/player.js described()): only tracks it can play are there.
// said: what the share told of the sound tracks (a DVD's languages), used when it's as many.
export function tvStreams(id, list, said = []) {
  let n = 0, a = 0;
  const sounds = list.filter(t => t.type === 'AUDIO').length;
  const known = [said, said.filter(x => x.codec !== 'dca')].find(l => l.length === sounds) || []; // the TV leaves DTS out
  return list.filter(t => t.type === 'AUDIO' || t.type === 'TEXT').map(t => {
    const sound = t.type === 'AUDIO', told = sound ? known[a++] : null;
    const l = language((told && told.lang) || t.language);
    return Object.assign({ id: id + ':t' + t.index, index: t.index, streamType: sound ? 2 : 3, codec: sound ? 'aac' : 'srt', channels: t.channels,
      displayTitle: (l.language || (sound ? 'Audio ' : 'Subtitles ') + ++n) + (sound && t.channels ? ' (' + speakers(t.channels) + ')' : '') }, l);
  });
}

// Which subtitle to start with. choice: the language you last picked for this
// share, or 'off'. Before that: one beside the video, in your language if
// there is one, as somebody put it there to be used; else one the file wants shown.
export function firstSubtitle(streams, choice, preferred) {
  const subs = streams.filter(s => s.streamType === 3);
  if (choice === 'off') return null;
  const plain = list => list.find(s => !isForced(s) && !isSDH(s)) || list.find(s => !isForced(s)) || null;
  if (choice) { const got = plain(subs.filter(s => sameLang(s.languageCode, choice))); if (got) return got; }
  const beside = subs.filter(s => s.key);
  return plain(beside.filter(s => sameLang(s.languageCode, preferred))) || plain(beside.filter(s => sameLang(s.languageCode, 'eng'))) || plain(beside)
    || subs.find(s => !s.key && s.forced && s.isDefault) || subs.find(s => !s.key && s.isDefault && sameLang(s.languageCode, preferred)) || null;
}
