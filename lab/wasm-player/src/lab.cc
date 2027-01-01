// A test of Samsung's WASM player: packets handed over by the page (lab.js) are
// given to ElementaryMediaStreamSource from a thread, their times divided by the
// speed (B3). Playing, seeking and playbackRate are the page's, on the <video>.
#include <emscripten/emscripten.h>
#include <samsung/html/html_media_element.h>
#include <samsung/html/html_media_element_listener.h>
#include <samsung/wasm/elementary_audio_track_config.h>
#include <samsung/wasm/elementary_media_packet.h>
#include <samsung/wasm/elementary_media_stream_source.h>
#include <samsung/wasm/elementary_media_stream_source_listener.h>
#include <samsung/wasm/elementary_media_track.h>
#include <samsung/wasm/elementary_media_track_listener.h>
#include <samsung/wasm/elementary_video_track_config.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

using namespace samsung::wasm;
using samsung::html::HTMLMediaElement;

static void say(const char* f, ...) {
  char b[400];
  va_list a;
  va_start(a, f);
  vsnprintf(b, sizeof b, f, a);
  va_end(a);
  MAIN_THREAD_ASYNC_EM_ASM({ labSay(UTF8ToString($0)); _free($0); }, strdup(b));
}

struct Packet { double pts, dts, duration; bool key; const uint8_t* data; size_t size; };

// A film's packets come while it plays (lab_feed), and are freed once the TV has them.
struct Fed { double pts, dts, duration; bool key; uint8_t* data; size_t size; };

static const double AHEAD = 2.8;          // the TV takes 3 s at most

struct Track : ElementaryMediaTrackListener {
  std::vector<Packet> packets;
  bool video = false, used = false;
  ElementaryMediaTrack track;
  std::mutex m;
  std::condition_variable changed;
  std::thread worker;
  bool open = false, quit = false, moved = false, told = false;
  double until = 0, seekTo = 0, rate = 1;
  uint32_t num = 0, den = 1;
  SessionId session = 0;
  std::atomic<int> appended{0}, refused{0}, full{0};
  std::atomic<double> last{-1};
  bool live = false, whole = false;  // live: fed; whole: the last one has been
  int round = 0;                     // goes up with every seek: packets read for an older one are dropped
  std::deque<Fed> queue;
  std::atomic<int> bytes{0};

  void drop() { for (auto& p : queue) free(p.data); queue.clear(); bytes = 0; whole = false; }

  const char* name() const { return video ? "video" : "audio"; }
  void begin(ElementaryMediaTrack&& t) {
    track = std::move(t);
    session = track.GetSessionId().value;
    track.SetListener(this);
    worker = std::thread([this] { live ? runLive() : run(); });
  }
  void end() {
    { std::lock_guard<std::mutex> l(m); quit = true; }
    changed.notify_all();
    if (worker.joinable()) worker.join();
  }
  void time(double t) {
    // Going to a place, the TV tells the keyframe's time before it: the packets up to the place itself are still needed.
    { std::lock_guard<std::mutex> l(m); until = std::max(t, seekTo) + AHEAD; }
    changed.notify_all();
  }
  void OnTrackOpen() override {
    say("%s track open", name());
    { std::lock_guard<std::mutex> l(m); open = true; until = seekTo + AHEAD; }
    changed.notify_all();
  }
  void OnTrackClosed(ElementaryMediaTrack::CloseReason r) override {
    say("%s track closed, reason %d", name(), (int)r);
    std::lock_guard<std::mutex> l(m);
    open = false;
  }
  void OnSeek(Seconds t) override {
    std::lock_guard<std::mutex> l(m);
    seekTo = t.count(); moved = true; until = seekTo + AHEAD;
    if (!live) return;
    drop();
    round++;
    MAIN_THREAD_ASYNC_EM_ASM({ labSeek($0, $1, $2); }, video ? 0 : 1, round, seekTo);
  }
  void OnSessionIdChanged(SessionId s) override { std::lock_guard<std::mutex> l(m); session = s; }
  void OnAppendError(OperationResult r) override { say("%s append error %d", name(), (int)r); }

  void runLive() {
    for (;;) {
      Fed p;
      SessionId s;
      int mine;
      {
        std::unique_lock<std::mutex> l(m);
        changed.wait(l, [&] { return quit || (open && !queue.empty() && queue.front().dts < until) || (open && queue.empty() && whole); });
        if (quit) { drop(); return; }
        s = session; mine = round;
        if (queue.empty()) { whole = false; l.unlock(); track.AppendEndOfTrack(s); say("%s all given", name()); continue; }
        p = queue.front(); queue.pop_front();
      }
      ElementaryMediaPacket e{};
      e.pts = Seconds(p.pts); e.dts = Seconds(p.dts); e.duration = Seconds(p.duration);
      e.is_key_frame = p.key; e.data = p.data; e.data_size = p.size; e.session_id = s;
      auto r = track.AppendPacket(e).operation_result;
      if (r == OperationResult::kAppendBufferFull || r == OperationResult::kAppendIgnored || r == OperationResult::kAppendInvalidTrackState) {
        if (r == OperationResult::kAppendBufferFull) full++;
        bool back;
        { std::lock_guard<std::mutex> l(m); back = mine == round && !quit; if (back) queue.push_front(p); }
        if (!back) free(p.data);
        std::this_thread::sleep_for(std::chrono::milliseconds(30));
        continue;
      }
      if (r == OperationResult::kSuccess) { appended++; last = p.pts; }
      else {
        refused++;
        if (!told) { told = true; say("%s packet refused: %d (pts %.3f dts %.3f, %d bytes)", name(), (int)r, p.pts, p.dts, (int)p.size); }
      }
      { std::lock_guard<std::mutex> l(m); if (mine == round) bytes -= (int)p.size; }
      free(p.data);
    }
  }

  void run() {
    size_t i = 0;
    bool ended = false;
    for (;;) {
      SessionId s;
      double to;
      {
        std::unique_lock<std::mutex> l(m);
        changed.wait(l, [&] { return quit || moved || (open && !ended && i < packets.size() && packets[i].dts / rate < until) || (open && !ended && i >= packets.size()); });
        if (quit) return;
        if (moved) {
          moved = false; ended = false; i = 0;
          for (size_t k = 0; k < packets.size() && packets[k].pts / rate <= seekTo + 1e-6; k++) if (packets[k].key) i = k;
          continue;
        }
        s = session; to = until;
      }
      if (i >= packets.size()) { track.AppendEndOfTrack(s); ended = true; say("%s all given, %d packets", name(), (int)packets.size()); continue; }
      const Packet& p = packets[i];
      ElementaryMediaPacket e{};
      e.pts = Seconds(p.pts / rate); e.dts = Seconds(p.dts / rate); e.duration = Seconds(p.duration / rate);
      e.is_key_frame = p.key; e.data = p.data; e.data_size = p.size; e.session_id = s;
      auto r = track.AppendPacket(e).operation_result;
      if (r == OperationResult::kSuccess) { i++; appended++; last = p.pts / rate; continue; }
      if (r == OperationResult::kAppendBufferFull) { full++; std::this_thread::sleep_for(std::chrono::milliseconds(60)); continue; }
      if (r == OperationResult::kAppendIgnored || r == OperationResult::kAppendInvalidTrackState) { std::this_thread::sleep_for(std::chrono::milliseconds(20)); continue; }
      refused++;
      if (!told) { told = true; say("%s packet %d refused: %d (pts %.3f dts %.3f, %d bytes)", name(), (int)i, (int)r, p.pts / rate, p.dts / rate, (int)p.size); }
      i++;
      (void)to;
    }
  }
};

static Track tracks[2];  // 0 video, 1 audio
static std::unique_ptr<ElementaryVideoTrackConfig> video;
static std::unique_ptr<ElementaryAudioTrackConfig> audio;

struct Player : ElementaryMediaStreamSourceListener, samsung::html::HTMLMediaElementListener {
  std::unique_ptr<HTMLMediaElement> element;
  std::unique_ptr<ElementaryMediaStreamSource> source;
  double duration = 0;
  bool configured = false;
  int waiting = 0;

  void OnSourceDetached() override { say("source detached"); }
  void OnSourceClosed() override {
    say("source closed");
    if (configured) return;
    configured = true;
    auto d = source->SetDuration(Seconds(duration));
    if (!d) say("SetDuration: %d", (int)d.operation_result);
    waiting = (tracks[0].used ? 1 : 0) + (tracks[1].used ? 1 : 0);
    auto got = [this](int n) { return [this, n](OperationResult r, ElementaryMediaTrack t) {
      say("AddTrack %s: %d", n ? "audio" : "video", (int)r);
      if (r == OperationResult::kSuccess) tracks[n].begin(std::move(t)); else EM_ASM({ labFailed('AddTrack ' + $0 + ': ' + $1); }, n, (int)r);
      if (!--waiting) open();
    }; };
    // Older TVs haven't the one that answers later.
    auto r = tracks[0].used ? source->AddTrack(*video, got(0)) : Result<void>{OperationResult::kSuccess};
    if (r.operation_result == OperationResult::kNotSupported) {
      say("AddTrack without a callback");
      auto v = source->AddTrack(*video);
      say("AddTrack video: %d", (int)v.operation_result);
      if (v) tracks[0].begin(std::move(v.value));
      if (tracks[1].used) { auto a = source->AddTrack(*audio); say("AddTrack audio: %d", (int)a.operation_result); if (a) tracks[1].begin(std::move(a.value)); }
      open();
      return;
    }
    if (!r) say("AddTrack video, at once: %d", (int)r.operation_result);
    if (tracks[1].used) { auto a = source->AddTrack(*audio, got(1)); if (!a) say("AddTrack audio, at once: %d", (int)a.operation_result); }
  }
  void open() {
    auto r = source->Open([](OperationResult r) { say("Open: %d", (int)r); });
    if (!r) say("Open, at once: %d", (int)r.operation_result);
  }
  void OnSourceOpen() override { say("source open"); }
  void OnSourceEnded() override { say("source ended"); }
  void OnPlaybackPositionChanged(Seconds t) override { for (auto& k : tracks) if (k.used) k.time(t.count()); }
  void OnPipelineError(MediaPipelineError e, const char* text) override { say("pipeline error %d %s", (int)e, text ? text : ""); }
  void OnError(samsung::html::MediaError e, const char* text) override { say("element error %d %s", (int)e, text ? text : ""); }
};
static std::unique_ptr<Player> player;

extern "C" {
EMSCRIPTEN_KEEPALIVE void lab_info() {
  auto v = EmssVersionInfo::Create();
  say("EmssVersionInfo emss=%d legacy=%d videoTexture=%d decodingMode=%d ultraLow=%d validation=%d", v.has_emss, v.has_legacy_emss, v.has_video_texture, v.has_decoding_mode, v.has_ultra_low_latency, v.has_config_validation);
}
EMSCRIPTEN_KEEPALIVE void lab_thread() {
  std::thread([] { say("a thread runs"); }).detach();
}
EMSCRIPTEN_KEEPALIVE void lab_clear(int n) { tracks[n].packets.clear(); tracks[n].used = tracks[n].live = false; }
// A film: say so before lab_open, then feed. round: the one labSeek gave (0 from the start). data is the player's from here.
EMSCRIPTEN_KEEPALIVE void lab_live(int n) { auto& t = tracks[n]; t.used = t.live = true; t.video = n == 0; t.round = 0; t.drop(); }
EMSCRIPTEN_KEEPALIVE void lab_feed(int n, int round, double pts, double dts, double duration, int key, uint8_t* data, int size) {
  auto& t = tracks[n];
  {
    std::lock_guard<std::mutex> l(t.m);
    if (round == t.round) { t.queue.push_back({pts, dts, duration, key != 0, data, (size_t)size}); t.bytes += size; data = nullptr; }
  }
  if (data) free(data); else t.changed.notify_all();
}
EMSCRIPTEN_KEEPALIVE void lab_whole(int n, int round) {
  auto& t = tracks[n];
  { std::lock_guard<std::mutex> l(t.m); if (round == t.round) t.whole = true; }
  t.changed.notify_all();
}
EMSCRIPTEN_KEEPALIVE void lab_packet(int n, double pts, double dts, double duration, int key, const uint8_t* data, int size) {
  tracks[n].packets.push_back({pts, dts, duration, key != 0, data, (size_t)size});
  tracks[n].used = true;
  tracks[n].video = n == 0;
}
EMSCRIPTEN_KEEPALIVE void lab_video(const char* mime, const uint8_t* extra, int n, int w, int h, int num, int den) {
  video.reset(new ElementaryVideoTrackConfig(mime, std::vector<uint8_t>(extra, extra + n), w, h, num, den));
}
EMSCRIPTEN_KEEPALIVE void lab_audio(const char* mime, int hertz, int kind) {  // kind: 0 PCM stereo, 1 AC-3 5.1, 2 E-AC-3 5.1
  audio.reset(new ElementaryAudioTrackConfig(mime, {}, kind == 1 ? SampleFormat::kAc3 : kind == 2 ? SampleFormat::kEac3 : SampleFormat::kS16, kind ? ChannelLayout::k5_1 : ChannelLayout::kStereo, hertz));
}
// The video's times are divided by rate; the sound is already as long as it should be.
EMSCRIPTEN_KEEPALIVE void lab_open(const char* id, double rate, double duration) {
  tracks[0].rate = rate;
  tracks[1].rate = 1;
  for (auto& t : tracks) { t.open = t.quit = t.moved = t.told = false; t.until = t.seekTo = 0; t.appended = t.refused = t.full = 0; }
  player.reset(new Player());
  player->duration = duration;
  player->element.reset(new HTMLMediaElement(id));
  player->element->SetListener(player.get());
  player->source.reset(new ElementaryMediaStreamSource(ElementaryMediaStreamSource::LatencyMode::kNormal, ElementaryMediaStreamSource::RenderingMode::kMediaElement));
  player->source->SetListener(player.get());
  auto r = player->element->SetSrc(player->source.get());
  if (!r) say("SetSrc: %d", (int)r.operation_result);
}
EMSCRIPTEN_KEEPALIVE void lab_close() {
  if (!player) return;
  for (auto& t : tracks) t.end();
  player->element->SetSrc(nullptr);
  for (auto& t : tracks) t.track = ElementaryMediaTrack();
  player->element.reset();
  player.reset();
}
EMSCRIPTEN_KEEPALIVE int lab_count(int n, int what) { auto& t = tracks[n]; return what == 0 ? t.appended.load() : what == 1 ? t.refused.load() : what == 2 ? t.full.load() : what == 4 ? t.bytes.load() : (int)(t.last.load() * 1000); }
}

int main() {
  EM_ASM(noExitRuntime = true);
}
