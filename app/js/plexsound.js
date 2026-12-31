// DTS from Plex, which Samsung TVs can't play: Velox's service on the TV reads the
// file from the server and turns that sound into AC-3 as it goes by, as for file
// shares (service/share.js, plexfile.js), so the server converts nothing.
// Settings → Playback → Convert DTS on the TV.
import { askService } from './shares.js';
import { log } from './util/log.js';

const TS = { ts: 1, mpegts: 1 };
export const canConvert = container => container === 'mkv' || !!TS[container];

// part: the file, stream: its DTS track → { url, channels, again } or null when it
// can't be done here. again(): its address now (the service may have quit), or null.
export async function dtsOnTv(server, part, stream, container) {
  const ts = !!TS[container];
  // A TS's tracks are counted otherwise by Plex: there it's which of the DTS ones.
  const track = ts ? part.Stream.filter(s => s.streamType === 2 && s.codec === 'dca').indexOf(stream) : stream.index;
  if (track == null || track < 0) return null;
  const from = Date.now();
  // The token goes along by itself, so that no address has it.
  const ask = () => askService('/plex', { url: server.uri + part.key, token: server.token, ts, track }, 15000).catch(e => ({ why: e.message }));
  const can = await ask();
  log('DTS on the TV:', can.ok ? can.kbps + ' kbps, ' + can.channels + ' channels, ' + can.speed + ' times playback' : 'no, ' + can.why, '(' + (Date.now() - from) + 'ms, node ' + (can.node || '?') + ')');
  return can.ok ? { url: can.address, channels: can.channels, again: () => ask().then(r => (r.ok ? r.address : null)) } : null;
}
