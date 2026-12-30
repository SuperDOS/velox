// Decodes the kinds of video the TVs' player doesn't have, for app/oldvideo/worker.js:
// FFmpeg's decoders for them, reading the file through the worker's readAt().
// Built by build.sh into app/oldvideo/ffmpeg.js.
#include <libavformat/avformat.h>
#include <libavcodec/avcodec.h>
#include <libavutil/pixdesc.h>
#include <string.h>
#include <stdlib.h>
#include <emscripten.h>

EM_JS(int, js_read, (double at, uint8_t *to, int n), { return Module.readAt(at, to, n); });

static double size, pos;
static AVFormatContext *f;
static AVCodecContext *dec[2]; // video, audio
static int st[2] = { -1, -1 }, ended;
static AVPacket *pkt;
static AVFrame *fr;
static double skip = -1; // after a jump: what's before it isn't handed out
static uint8_t *out;     // the picture's planes, packed
static float *pcm;
static int outcap, pcmcap, planes, w, h, cw, ch;
static double at, len;
static char said[160];

static int rd(void *o, uint8_t *b, int n) {
  if (pos >= size) return AVERROR_EOF;
  int r = js_read(pos, b, n);
  if (r <= 0) return r ? AVERROR(EIO) : AVERROR_EOF;
  pos += r;
  return r;
}
static int64_t sk(void *o, int64_t p, int whence) {
  if (whence & AVSEEK_SIZE) return (int64_t)size;
  whence &= ~AVSEEK_FORCE;
  double to = whence == SEEK_CUR ? pos + p : whence == SEEK_END ? size + p : p;
  if (to < 0) return -1;
  return (int64_t)(pos = to);
}
static double first(void) { return f->start_time == AV_NOPTS_VALUE ? 0 : f->start_time / 1e6; }

// Old WMV files made for streaming hold the video at several speeds, and some of
// those can be empty: the first of each kind that has something in it.
static void choose(void) {
  int n[2] = { 0, 0 }, left = 2000;
  for (unsigned i = 0; i < f->nb_streams; i++) {
    int t = f->streams[i]->codecpar->codec_type;
    if (t == AVMEDIA_TYPE_VIDEO) n[0]++; else if (t == AVMEDIA_TYPE_AUDIO) n[1]++;
  }
  if (n[0] < 2 && n[1] < 2) return;
  while (left-- && ((n[0] && st[0] < 0) || (n[1] && st[1] < 0)) && av_read_frame(f, pkt) >= 0) {
    int t = f->streams[pkt->stream_index]->codecpar->codec_type, k = t == AVMEDIA_TYPE_VIDEO ? 0 : t == AVMEDIA_TYPE_AUDIO ? 1 : -1;
    if (k >= 0 && st[k] < 0 && pkt->size) st[k] = pkt->stream_index;
    av_packet_unref(pkt);
  }
  av_seek_frame(f, -1, (int64_t)(first() * 1e6), AVSEEK_FLAG_BACKWARD);
}
// 0, or below it: why it can't.
EMSCRIPTEN_KEEPALIVE int openfile(double bytes) {
  av_log_set_level(AV_LOG_QUIET);
  size = bytes;
  f = avformat_alloc_context();
  f->pb = avio_alloc_context(av_malloc(65536), 65536, 0, 0, rd, 0, sk);
  int r = avformat_open_input(&f, 0, 0, 0);
  if (r < 0) return -1;
  pkt = av_packet_alloc();
  fr = av_frame_alloc();
  choose();
  for (int k = 0; k < 2; k++) {
    for (unsigned i = 0; i < f->nb_streams && st[k] < 0; i++) {
      AVStream *s = f->streams[i];
      if (s->codecpar->codec_type == (k ? AVMEDIA_TYPE_AUDIO : AVMEDIA_TYPE_VIDEO) && !(s->disposition & AV_DISPOSITION_ATTACHED_PIC)) st[k] = i;
    }
    if (st[k] < 0) continue;
    AVCodecParameters *p = f->streams[st[k]]->codecpar;
    const AVCodec *c = avcodec_find_decoder(p->codec_id);
    int ok = 0;
    if (c && (dec[k] = avcodec_alloc_context3(c))) {
      avcodec_parameters_to_context(dec[k], p);
      dec[k]->pkt_timebase = f->streams[st[k]]->time_base;
      dec[k]->thread_count = 1;
      ok = avcodec_open2(dec[k], c, 0) >= 0;
    }
    if (!ok) { avcodec_free_context(&dec[k]); if (!k) return -2; }
  }
  if (st[0] < 0) return -3;
  for (unsigned i = 0; i < f->nb_streams; i++) if ((int)i != st[0] && ((int)i != st[1] || !dec[1])) f->streams[i]->discard = AVDISCARD_ALL;
  return 0;
}
// 0 length in seconds (0: not known), 1-2 size, 3 the picture's shape (width / height),
// 4 sound: channels, 5 its rate, 6 there is sound that can't be decoded
EMSCRIPTEN_KEEPALIVE double info(int i) {
  AVCodecParameters *v = f->streams[st[0]]->codecpar;
  AVRational sar = f->streams[st[0]]->sample_aspect_ratio;
  if (!sar.num) sar = dec[0]->sample_aspect_ratio;
  if (!sar.num || !sar.den) sar = (AVRational){ 1, 1 };
  int W = w ? w : v->width, H = h ? h : v->height;
  switch (i) {
    case 0: return f->duration > 0 ? f->duration / 1e6 : f->streams[st[0]]->duration > 0 ? f->streams[st[0]]->duration * av_q2d(f->streams[st[0]]->time_base) : 0;
    case 1: return W;
    case 2: return H;
    case 3: return H ? W * av_q2d(sar) / H : 0;
    case 4: return dec[1] ? dec[1]->ch_layout.nb_channels : 0;
    case 5: return dec[1] ? dec[1]->sample_rate : 0;
    case 6: return st[1] >= 0 && !dec[1];
  }
  return 0;
}
EMSCRIPTEN_KEEPALIVE const char *names(void) {
  snprintf(said, sizeof said, "%s/%s", dec[0] ? dec[0]->codec->name : "-", dec[1] ? dec[1]->codec->name : st[1] >= 0 ? avcodec_get_name(f->streams[st[1]]->codecpar->codec_id) : "-");
  return said;
}

static void put(const uint8_t *s, int line, int bytes, int rows, uint8_t **to) {
  for (int y = 0; y < rows; y++) { memcpy(*to, s + y * line, bytes); *to += bytes; }
}
// The planes: 3 of brightness and colour, or 1 of red, green and blue.
static int picture(void) {
  const AVPixFmtDescriptor *d = av_pix_fmt_desc_get(fr->format);
  if (!d) return 0;
  w = fr->width; h = fr->height;
  int need = w * h * 3;
  if (need > outcap) { free(out); out = malloc(outcap = need); }
  uint8_t *to = out;
  if (d->nb_components == 3 && (d->flags & AV_PIX_FMT_FLAG_PLANAR) && !(d->flags & AV_PIX_FMT_FLAG_RGB) && d->comp[0].depth == 8) {
    planes = 3;
    cw = AV_CEIL_RSHIFT(w, d->log2_chroma_w); ch = AV_CEIL_RSHIFT(h, d->log2_chroma_h);
    put(fr->data[0], fr->linesize[0], w, h, &to);
    put(fr->data[1], fr->linesize[1], cw, ch, &to);
    put(fr->data[2], fr->linesize[2], cw, ch, &to);
    return 1;
  }
  planes = 1; cw = ch = 0;
  for (int y = 0; y < h; y++) {
    const uint8_t *s = fr->data[0] + y * fr->linesize[0];
    for (int x = 0; x < w; x++, to += 3) {
      if (fr->format == AV_PIX_FMT_RGB24) { to[0] = s[x * 3]; to[1] = s[x * 3 + 1]; to[2] = s[x * 3 + 2]; }
      else if (fr->format == AV_PIX_FMT_BGR24) { to[0] = s[x * 3 + 2]; to[1] = s[x * 3 + 1]; to[2] = s[x * 3]; }
      else if (fr->format == AV_PIX_FMT_PAL8) { uint32_t c = ((uint32_t *)fr->data[1])[s[x]]; to[0] = c >> 16; to[1] = c >> 8; to[2] = c; }
      else if (fr->format == AV_PIX_FMT_RGB555LE) { int c = s[x * 2] | s[x * 2 + 1] << 8; to[0] = (c >> 10 & 31) * 255 / 31; to[1] = (c >> 5 & 31) * 255 / 31; to[2] = (c & 31) * 255 / 31; }
      else if (fr->format == AV_PIX_FMT_GRAY8) to[0] = to[1] = to[2] = s[x];
      else return 0;
    }
  }
  return 1;
}
// The sound as floats, one channel after the other.
static int sound(void) {
  int c = fr->ch_layout.nb_channels, n = fr->nb_samples, flat = !av_sample_fmt_is_planar(fr->format);
  if (c * n > pcmcap) { free(pcm); pcm = malloc((pcmcap = c * n) * sizeof(float)); }
  for (int k = 0; k < c; k++) {
    const uint8_t *s = fr->extended_data[flat ? 0 : k];
    int step = flat ? c : 1, o = flat ? k : 0;
    float *to = pcm + k * n;
    switch (av_get_packed_sample_fmt(fr->format)) {
      case AV_SAMPLE_FMT_U8: for (int i = 0; i < n; i++) to[i] = (s[i * step + o] - 128) / 128.f; break;
      case AV_SAMPLE_FMT_S16: for (int i = 0; i < n; i++) to[i] = ((const int16_t *)s)[i * step + o] / 32768.f; break;
      case AV_SAMPLE_FMT_S32: for (int i = 0; i < n; i++) to[i] = ((const int32_t *)s)[i * step + o] / 2147483648.f; break;
      case AV_SAMPLE_FMT_FLT: for (int i = 0; i < n; i++) to[i] = ((const float *)s)[i * step + o]; break;
      default: return 0;
    }
  }
  return 1;
}

// One step on: 1 a picture, 2 sound, 0 neither yet, -1 the end.
EMSCRIPTEN_KEEPALIVE int step(void) {
  for (int k = 0; k < 2; k++) {
    if (!dec[k] || avcodec_receive_frame(dec[k], fr) < 0) continue;
    AVStream *s = f->streams[st[k]];
    int64_t t = fr->best_effort_timestamp;
    at = t == AV_NOPTS_VALUE ? at + len : t * av_q2d(s->time_base) - first();
    len = k ? (double)fr->nb_samples / fr->sample_rate : fr->duration * av_q2d(s->time_base);
    if (skip >= 0 && at + len <= skip) return 0;
    return k ? (sound() ? 2 : 0) : (picture() ? 1 : 0);
  }
  if (ended) return -1;
  int r = av_read_frame(f, pkt);
  if (r < 0) {
    ended = 1;
    for (int k = 0; k < 2; k++) if (dec[k]) avcodec_send_packet(dec[k], 0);
    return 0;
  }
  for (int k = 0; k < 2; k++) if (dec[k] && pkt->stream_index == st[k]) avcodec_send_packet(dec[k], pkt);
  av_packet_unref(pkt);
  return 0;
}
EMSCRIPTEN_KEEPALIVE void jump(double to) {
  int64_t t = (int64_t)((to + first()) * 1e6);
  if (av_seek_frame(f, -1, t, AVSEEK_FLAG_BACKWARD) < 0) av_seek_frame(f, -1, t, 0);
  for (int k = 0; k < 2; k++) if (dec[k]) avcodec_flush_buffers(dec[k]);
  ended = 0;
  skip = to;
}
// What step() found: 0 when, 1 how long; a picture's 2 width, 3 height, 4-5 its colour planes', 6 planes, 7 full range;
// sound's 8 samples, 9 channels, 10 rate
EMSCRIPTEN_KEEPALIVE double got(int i) {
  double v[] = { at, len, w, h, cw, ch, planes, fr->color_range == AVCOL_RANGE_JPEG || fr->format == AV_PIX_FMT_YUVJ420P, fr->nb_samples, fr->ch_layout.nb_channels, fr->sample_rate };
  return v[i];
}
EMSCRIPTEN_KEEPALIVE uint8_t *pixels(void) { return out; }
EMSCRIPTEN_KEEPALIVE float *samples(void) { return pcm; }
