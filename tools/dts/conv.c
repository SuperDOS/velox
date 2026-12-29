// DTS to AC-3 for app/service/dts.js: FFmpeg's DTS decoder (its core only) and
// AC-3 encoder. Three DTS frames of 512 samples make one AC-3 frame of 1536.
// Built by build.sh into app/service/dtsconv.js.
#include <libavcodec/avcodec.h>
#include <libavutil/channel_layout.h>
#include <libavutil/opt.h>
#include <string.h>
#include <stdlib.h>
#include <emscripten.h>
static AVCodecContext *dec, *enc;
static AVFrame *in, *out;
static AVPacket *pi, *po;
static uint8_t *ibuf;
static int icap, rate;

static void blank(void) { for (int c = 0; c < out->ch_layout.nb_channels; c++) memset(out->extended_data[c], 0, out->nb_samples * 4); }

// Starts afresh; kbps: the AC-3's.
EMSCRIPTEN_KEEPALIVE int start(int kbps) {
  rate = kbps * 1000;
  avcodec_free_context(&enc);
  av_frame_free(&out);
  avcodec_free_context(&dec);
  if (!in) { in = av_frame_alloc(); pi = av_packet_alloc(); po = av_packet_alloc(); }
  dec = avcodec_alloc_context3(avcodec_find_decoder(AV_CODEC_ID_DTS));
  av_opt_set_int(dec->priv_data, "core_only", 1, 0);
  dec->request_sample_fmt = AV_SAMPLE_FMT_FLTP;
  dec->thread_count = 1;
  return avcodec_open2(dec, 0, 0);
}
EMSCRIPTEN_KEEPALIVE uint8_t *room(int n) {
  if (n > icap) { icap = n * 2; ibuf = realloc(ibuf, icap + AV_INPUT_BUFFER_PADDING_SIZE); }
  memset(ibuf + n, 0, AV_INPUT_BUFFER_PADDING_SIZE);
  return ibuf;
}
// The DTS frame in room() is the slot'th (0-2) of the AC-3 frame under way.
EMSCRIPTEN_KEEPALIVE int put(int n, int slot) {
  pi->data = ibuf; pi->size = n;
  int r = avcodec_send_packet(dec, pi);
  if (r < 0) return r;
  if ((r = avcodec_receive_frame(dec, in)) < 0) return r;
  if (in->format != AV_SAMPLE_FMT_FLTP || in->nb_samples != 512 || in->sample_rate != 48000) return -2;
  if (!enc) {
    enc = avcodec_alloc_context3(avcodec_find_encoder(AV_CODEC_ID_AC3));
    enc->sample_rate = 48000; enc->sample_fmt = AV_SAMPLE_FMT_FLTP; enc->bit_rate = rate; enc->time_base = (AVRational){1, 48000};
    if (in->ch_layout.nb_channels >= 6) enc->ch_layout = (AVChannelLayout)AV_CHANNEL_LAYOUT_5POINT1; else av_channel_layout_copy(&enc->ch_layout, &in->ch_layout);
    if ((r = avcodec_open2(enc, 0, 0)) < 0) return r;
    out = av_frame_alloc();
    out->format = AV_SAMPLE_FMT_FLTP; out->nb_samples = 1536; out->sample_rate = 48000;
    av_channel_layout_copy(&out->ch_layout, &enc->ch_layout);
    if ((r = av_frame_get_buffer(out, 0)) < 0) return r;
    blank();
  }
  for (int c = 0; c < out->ch_layout.nb_channels && c < in->ch_layout.nb_channels; c++) memcpy((float *)out->extended_data[c] + slot * 512, in->extended_data[c], 512 * 4);
  return 0;
}
// The AC-3 frame of what was put (silence where nothing was): its size, at data().
EMSCRIPTEN_KEEPALIVE int take(void) {
  if (!enc) return -3;
  av_packet_unref(po);
  int r = avcodec_send_frame(enc, out);
  if (r < 0 || (r = avcodec_receive_packet(enc, po)) < 0) return r;
  av_frame_make_writable(out);
  blank();
  return po->size;
}
EMSCRIPTEN_KEEPALIVE uint8_t *data(void) { return po->data; }
EMSCRIPTEN_KEEPALIVE int channels(void) { return enc ? enc->ch_layout.nb_channels : 0; }
