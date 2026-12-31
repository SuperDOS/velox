#!/usr/bin/env python3
"""Made-up clips as packets, so the test app needs no demuxer (into clips/out):
a second counter, and a white flash with a beep on every second.

  h264-1080p24.json/.bin    Annex B, with the parameter sets on every keyframe; B-frames
  hdr-4k, heavy-4k          HEVC Main 10, 2160p24, HDR10, 10 s, played round and round; heavy is about 80 Mbit/s of noise
  hdr-4k.mp4                the same as a file, for AVPlay to compare with
  bars-hdr, bars-sdr        bright steps and strong colours in HDR10, and the very same values marked as SDR: what losing HDR looks like
  ac3.bin, eac3.bin         the same beep in Dolby Digital 5.1, 32 ms a packet
  pcm-<speed>.bin           16-bit stereo, 48 kHz, already sped up (atempo)
"""
import json, os, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
LONG = 60
run = lambda *a: subprocess.run(['ffmpeg', '-v', 'error', '-y', *a], check=True)
tmp = os.path.join(OUT, 'tmp')

def video(name, mime, args, size, fmt, src, LONG=60, more='', keep=False, inp=None):
    w, h = size
    tmp = os.path.join(OUT, 'tmp-' + name)
    run(*inp) if inp else run('-f', 'lavfi', '-i', f"{src}=s={w}x{h}:r=24:d={LONG},drawbox=x=0:y=0:w=iw/4:h=ih/4:color=white:t=fill:enable='lt(mod(t,1),0.0833)'{more}", *args, tmp + '.mp4')
    p = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_packets', '-show_entries', 'packet=pts_time,dts_time,flags', '-of', 'json', tmp + '.mp4'], check=True, capture_output=True).stdout)['packets']
    # The same packets in Annex B: ffmpeg's own framing, one per packet.
    run('-i', tmp + '.mp4', '-c', 'copy', '-bsf:v', fmt, '-f', 'framehash', '-hash', 'md5', tmp + '.txt')
    sizes = [int(l.split(',')[4]) for l in open(tmp + '.txt') if l[0] != '#']
    run('-i', tmp + '.mp4', '-c', 'copy', '-bsf:v', fmt, '-f', 'data', '-map', '0:v', tmp + '.raw')
    raw = open(tmp + '.raw', 'rb').read()
    assert len(sizes) == len(p) and sum(sizes) == len(raw), (len(sizes), len(p), sum(sizes), len(raw))
    first = min(float(x['dts_time']) for x in p)
    head = {'mime': mime, 'width': w, 'height': h, 'num': 24, 'den': 1, 'duration': LONG,
            'packets': [[round(float(x['pts_time']), 6), round(float(x['dts_time']), 6), round(1 / 24, 6), int('K' in x['flags']), n] for x, n in zip(p, sizes)]}
    json.dump(head, open(os.path.join(OUT, name + '.json'), 'w')); open(os.path.join(OUT, name + '.bin'), 'wb').write(raw)
    if keep: shutil.copy(tmp + '.mp4', os.path.join(OUT, name + '.mp4'))
    print(name, len(p), 'packets', round(len(raw) / 1e6, 1), 'MB, first dts', first, 'reordered', any(x['pts_time'] != x['dts_time'] for x in p))

HDR = 'repeat-headers=1:open-gop=0:keyint=48:min-keyint=48:scenecut=0:bframes=2:hdr10=1:colorprim=bt2020:transfer=smpte2084:colormatrix=bt2020nc:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,50):max-cll=1000,400:log-level=error'
COLOUR = ['-pix_fmt', 'yuv420p10le', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084', '-colorspace', 'bt2020nc', '-tag:v', 'hvc1']
def h264():
    video('h264-1080p24', 'video/mp4; codecs="avc1.640029"', ['-c:v', 'libx264', '-profile:v', 'high', '-level', '4.1', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '48', '-bf', '2', '-b:v', '3M'], (1920, 1080), 'h264_mp4toannexb', 'testsrc')
def hdr():
    video('hdr-4k', 'video/mp4; codecs="hev1.2.4.L153.B0"', ['-c:v', 'libx265', '-preset', 'ultrafast', '-b:v', '15M', '-x265-params', HDR, *COLOUR], (3840, 2160), 'hevc_mp4toannexb', 'testsrc', 10, keep=True)
def heavy():
    video('heavy-4k', 'video/mp4; codecs="hev1.2.4.L153.B0"', ['-c:v', 'libx265', '-preset', 'ultrafast', '-b:v', '80M', '-x265-params', HDR + ':vbv-maxrate=100000:vbv-bufsize=100000', *COLOUR], (3840, 2160), 'hevc_mp4toannexb', 'testsrc', 10, more=',noise=alls=30:allf=t')
def pq(nits):
    y = (nits / 10000) ** 0.1593017578125
    return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375 if nits else 0
def bars():
    """Eight greys (nits) over eight BT.2020 colours at up to 300 nits, and a box that moves so it's seen to play."""
    import array
    W, H = 3840, 2160
    greys = [0, 1, 10, 50, 100, 200, 400, 1000]
    colours = [(300, 0, 0), (0, 300, 0), (0, 0, 300), (300, 300, 0), (0, 300, 300), (300, 0, 300), (250, 90, 5), (110, 70, 50)]
    def code(rgb):
        R, G, B = map(pq, rgb)
        Y = 0.2627 * R + 0.678 * G + 0.0593 * B
        return round(64 + 876 * Y), round(512 + 896 * (B - Y) / 1.8814), round(512 + 896 * (R - Y) / 1.4746)
    top, low = [code((n, n, n)) for n in greys], [code(c) for c in colours]
    plane = lambda i, w, h: b''.join(array.array('H', [c[i] for c in part for _ in range(w // 8)]).tobytes() * (h // 2) for part in (top, low))
    frame = os.path.join(OUT, 'tmp-bars.yuv')
    open(frame, 'wb').write(plane(0, W, H) + plane(1, W // 2, H // 2) + plane(2, W // 2, H // 2))
    words = ''.join(f",drawtext=text='{n}':x={i * 480 + 30}:y=960:fontsize=70:fontcolor={'white' if n < 100 else 'black'}" for i, n in enumerate(greys))
    move = ",drawtext=text='O':x='mod(t*480,3700)':y=1960:fontsize=120:fontcolor=black"
    for name, tags, col in (('bars-hdr', HDR, COLOUR), ('bars-sdr', 'repeat-headers=1:open-gop=0:keyint=48:min-keyint=48:scenecut=0:bframes=2:colorprim=bt709:transfer=bt709:colormatrix=bt709:log-level=error',
                                                      ['-pix_fmt', 'yuv420p10le', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-tag:v', 'hvc1'])):
        inp = ['-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-s', f'{W}x{H}', '-framerate', '24', '-stream_loop', '-1', '-i', frame, '-t', '30', '-vf', (words + move)[1:],
               '-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '16', '-x265-params', tags, *col, os.path.join(OUT, 'tmp-' + name + '.mp4')]
        video(name, 'video/mp4; codecs="hev1.2.4.L153.B0"', [], (W, H), 'hevc_mp4toannexb', '', 30, keep=name == 'bars-hdr', inp=inp)
BEEP = "0.4*sin(2*PI*1000*t)*lt(mod(t,1),0.0833)"
def sound():
    for r in ('1.0', '1.25', '1.5', '2.0'):
        run('-f', 'lavfi', '-i', f"aevalsrc='0.4*sin(2*PI*1000*t)*lt(mod(t,1),0.0833)|0.4*sin(2*PI*1000*t)*lt(mod(t,1),0.0833)':s=48000:d={LONG}", '-af', f'atempo={r}', '-f', 's16le', os.path.join(OUT, f'pcm-{r}.bin'))
        print('pcm', r, os.path.getsize(os.path.join(OUT, f'pcm-{r}.bin')) / 192000, 's')
    for c in ('ac3', 'eac3'):
        run('-f', 'lavfi', '-i', f"aevalsrc='{'|'.join([BEEP] * 6)}':s=48000:c=5.1:d={LONG}", '-c:a', c, '-b:a', '448k', '-f', c, os.path.join(OUT, c + '.bin'))
        print(c, os.path.getsize(os.path.join(OUT, c + '.bin')) / 1792, 'packets of 1792 bytes')

# make.py [h264|hdr|heavy|bars|sound]...: just those (they can be made at the same time); none: all.
for what in sys.argv[1:] or ('h264', 'hdr', 'heavy', 'bars', 'sound'): globals()[what]()
for f in os.listdir(OUT):
    if f.startswith(tuple('tmp-' + x for x in ('h264-1080p24', 'hdr-4k', 'heavy-4k', 'bars') if not sys.argv[1:] or x.split('-')[0] in sys.argv[1:])): os.remove(os.path.join(OUT, f))
