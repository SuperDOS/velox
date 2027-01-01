#!/usr/bin/env python3
"""The same picture in every HDR format, to see which ones a TV plays and shows right (into out/):
eight greys (their nits written on them) over eight BT.2020 colours, the format's name, and an O that moves.
Made from the light itself, so all of them should look alike; hdr10 is the one to compare with.

  hdr10 hlg            HEVC
  vp9-hdr10 vp9-hlg    VP9 profile 2
  av1-hdr10 av1-hlg    AV1
  hdr10plus            hdr10 with HDR10+ metadata
  dv81 dv84            Dolby Vision over HDR10 and over HLG
  dv5                  Dolby Vision alone: its colours are IPT, so a TV without Dolby Vision that plays it as HDR10 shows green and purple

  make.py [name]...    needs ffmpeg with libx265, dovi_tool and hdr10plus_tool
"""
import array, json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out'); os.makedirs(OUT, exist_ok=True)
W, H, LONG, FPS = 3840, 2160, 12, 24
run = lambda *a: subprocess.run(a, check=True, stdout=subprocess.DEVNULL)
ff = lambda *a: run('ffmpeg', '-v', 'error', '-y', *a)
path = lambda n: os.path.join(OUT, n)
GREYS = [0, 1, 10, 50, 100, 200, 400, 1000]
COLOURS = [(300, 0, 0), (0, 300, 0), (0, 0, 300), (300, 300, 0), (0, 300, 300), (300, 0, 300), (250, 90, 5), (110, 70, 50)]

def pq(nits):
    y = (max(nits, 0) / 10000) ** 0.1593017578125
    return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375 if nits > 0 else 0
def hlg(rgb):  # as a 1000-nit screen shows it
    import math
    yd = (0.2627 * rgb[0] + 0.678 * rgb[1] + 0.0593 * rgb[2]) / 1000
    if yd <= 0: return (0, 0, 0)
    k = (yd ** (1 / 1.2)) ** -0.2 / 1000
    f = lambda e: math.sqrt(3 * e) if e <= 1 / 12 else 0.17883277 * math.log(12 * e - 0.28466892) + 0.55991073
    return tuple(min(1, f(c * k)) for c in rgb)
def ycc(rgb):
    R, G, B = rgb
    Y = 0.2627 * R + 0.678 * G + 0.0593 * B
    return round(64 + 876 * Y), round(512 + 896 * (B - Y) / 1.8814), round(512 + 896 * (R - Y) / 1.4746)
def mul(m, v): return [sum(a * b for a, b in zip(r, v)) for r in m]
def ipt(rgb):  # Dolby Vision profile 5: IPT of PQ, 2 % crosstalk, full range
    xyz = mul([[0.636958, 0.144617, 0.168881], [0.262700, 0.677998, 0.059302], [0, 0.028073, 1.060985]], rgb)
    lms = mul([[0.4002, 0.7076, -0.0808], [-0.2263, 1.1653, 0.0457], [0, 0, 0.9182]], xyz)
    l, m, s = map(pq, mul([[0.96, 0.02, 0.02], [0.02, 0.96, 0.02], [0.02, 0.02, 0.96]], lms))
    i, p, t = 0.4 * l + 0.4 * m + 0.2 * s, 4.455 * l - 4.851 * m + 0.396 * s, 0.8056 * l + 0.3572 * m - 1.1628 * s
    return tuple(max(0, min(1023, round(1023 * x))) for x in (i, 0.5 + p, 0.5 + t))
CODES = {'pq': lambda c: ycc(tuple(map(pq, c))), 'hlg': lambda c: ycc(hlg(c)), 'ipt': ipt}

MARK = {'pq': 'setparams=range=tv:color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc', 'hlg': 'setparams=range=tv:color_primaries=bt2020:color_trc=arib-std-b67:colorspace=bt2020nc', 'ipt': 'setparams=range=pc'}

def source(name, kind, label):
    top, low = [CODES[kind]((n, n, n)) for n in GREYS], [CODES[kind](c) for c in COLOURS]
    plane = lambda i, w, h: b''.join(array.array('H', [c[i] for c in part for _ in range(w // 8)]).tobytes() * (h // 2) for part in (top, low))
    frame = path('tmp-' + name + '.yuv')
    open(frame, 'wb').write(plane(0, W, H) + plane(1, W // 2, H // 2) + plane(2, W // 2, H // 2))
    draw = [f"drawtext=text='{n}':x={i * 480 + 30}:y=960:fontsize=70:fontcolor={'gray' if n < 100 else 'black'}" for i, n in enumerate(GREYS)]
    draw += [f"drawtext=text='{label}':x=60:y=60:fontsize=130:fontcolor=gray", "drawtext=text='O':x='mod(t*480,3700)':y=1960:fontsize=120:fontcolor=black"]
    return ['-f', 'rawvideo', '-pix_fmt', 'yuv420p10le', '-s', f'{W}x{H}', '-framerate', str(FPS), '-stream_loop', '-1', '-i', frame, '-t', str(LONG), '-vf', ','.join(draw + [MARK[kind]])]
def tags(kind):
    if kind == 'ipt': return ['-color_range', 'pc']
    return ['-color_range', 'tv', '-color_primaries', 'bt2020', '-color_trc', 'smpte2084' if kind == 'pq' else 'arib-std-b67', '-colorspace', 'bt2020nc']
def x265(kind, more=''):
    p = 'repeat-headers=1:keyint=48:min-keyint=48:scenecut=0:bframes=2:log-level=error'
    if kind == 'ipt': p += ':range=full'
    else: p += ':colorprim=bt2020:colormatrix=bt2020nc:transfer=' + ('smpte2084:hdr10=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,50):max-cll=1000,400' if kind == 'pq' else 'arib-std-b67')
    return ['-c:v', 'libx265', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p10le', '-x265-params', p + more, *tags(kind)]
def raw(name, kind, label):
    ff(*source(name, kind, label), *x265(kind), '-f', 'hevc', path('tmp-' + name + '.hevc'))
    return path('tmp-' + name + '.hevc')

def hevc(name, kind, label): ff(*source(name, kind, label), *x265(kind), path(name + '.mkv'))
def vp9(name, kind, label): ff(*source(name, kind, label), '-c:v', 'libvpx-vp9', '-profile:v', '2', '-pix_fmt', 'yuv420p10le', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-tile-columns', '3', '-g', '48', '-b:v', '0', '-crf', '20', *tags(kind), path(name + '.mkv'))
def av1(name, kind, label): ff(*source(name, kind, label), '-c:v', 'libsvtav1', '-preset', '10', '-pix_fmt', 'yuv420p10le', '-g', '48', '-crf', '20', *tags(kind), path(name + '.mkv'))
def plus(name, kind, label):
    src, meta = raw(name, kind, label), path('tmp-' + name + '.json')
    scene = lambda n: {'BezierCurveData': {'Anchors': [102, 205, 307, 410, 512, 614, 717, 819, 922], 'KneePointX': 0, 'KneePointY': 0},
        'LuminanceParameters': {'AverageRGB': 1100, 'LuminanceDistributions': {'DistributionIndex': [1, 5, 10, 25, 50, 75, 90, 95, 99], 'DistributionValues': [0, 10000, 100, 100, 1000, 3000, 4000, 10000, 10000]}, 'MaxScl': [10000, 10000, 10000]},
        'NumberOfWindows': 1, 'TargetedSystemDisplayMaximumLuminance': 400, 'SceneFrameIndex': n, 'SceneId': 0, 'SequenceFrameIndex': n}
    n = LONG * FPS
    json.dump({'JSONInfo': {'HDR10plusProfile': 'B', 'Version': '1.0'}, 'SceneInfo': [scene(i) for i in range(n)], 'SceneInfoSummary': {'SceneFirstFrameIndex': [0], 'SceneFrameNumbers': [n]}, 'ToolInfo': {'Tool': 'hdr10plus_tool', 'Version': '1.7.2'}}, open(meta, 'w'))
    done = path('tmp-' + name + '-2.hevc')
    run('hdr10plus_tool', 'inject', '-i', src, '-j', meta, '-o', done)
    ff('-fflags', '+genpts', '-r', str(FPS), '-i', done, '-c', 'copy', path(name + '.mp4'))
def dolby(name, kind, label):
    src, rpu, done = raw(name, kind, label), path('tmp-' + name + '.rpu'), path('tmp-' + name + '-2.hevc')
    json.dump({'cm_version': 'V29', 'profile': {'dv81': '8.1', 'dv84': '8.4', 'dv5': '5'}[name], 'length': LONG * FPS,
               'level6': {'max_display_mastering_luminance': 1000, 'min_display_mastering_luminance': 1, 'max_content_light_level': 1000, 'max_frame_average_light_level': 400}}, open(path('tmp-' + name + '.json'), 'w'))
    run('dovi_tool', 'generate', '-j', path('tmp-' + name + '.json'), '-o', rpu)
    run('dovi_tool', 'inject-rpu', '-i', src, '--rpu-in', rpu, '-o', done)
    # Once more through x265, which hands ffmpeg the Dolby Vision record the file has to have.
    ff('-r', str(FPS), '-i', done, *x265(kind, ':vbv-maxrate=40000:vbv-bufsize=40000'), '-dolbyvision', '1', '-strict', 'unofficial', '-tag:v', 'hvc1' if name != 'dv5' else 'dvh1', path(name + '.mp4'))

CLIPS = {'hdr10': (hevc, 'pq', 'HDR10'), 'hlg': (hevc, 'hlg', 'HLG'), 'vp9-hdr10': (vp9, 'pq', 'VP9 HDR10'), 'vp9-hlg': (vp9, 'hlg', 'VP9 HLG'), 'av1-hdr10': (av1, 'pq', 'AV1 HDR10'), 'av1-hlg': (av1, 'hlg', 'AV1 HLG'),
         'hdr10plus': (plus, 'pq', 'HDR10+'), 'dv81': (dolby, 'pq', 'Dolby Vision 8.1'), 'dv84': (dolby, 'hlg', 'Dolby Vision 8.4'), 'dv5': (dolby, 'ipt', 'Dolby Vision 5')}
for what in sys.argv[1:] or CLIPS:
    make, kind, label = CLIPS[what]
    make(what, kind, label)
    for f in os.listdir(OUT):
        if f.startswith('tmp-' + what + '.') or f.startswith('tmp-' + what + '-2'): os.remove(path(f))
    print(what, 'made')
