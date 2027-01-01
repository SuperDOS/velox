// Video backend: Samsung AVPlay (hardware decode, plays straight to the video
// plane under the web layer) on the TV, <video> in a desktop browser.
//
// listener: { onTime(ms), onBuffering(bool), onEnd(), onError(msg), onSubtitle(text, durationMs) }

function avplayBackend(container, listener) {
  const av = webapis.avplay;
  const obj = document.createElement('object');
  obj.type = 'application/avplayer';
  obj.className = 'av-object';
  container.appendChild(obj);
  let opened = false;
  // Subtitles off, or not turned on yet in this video: AVPlay reports a track
  // all the same, and may keep them hidden from the video before.
  let silenced = true;

  const api = {
    // aspect: display aspect ratio for anamorphic files, whose pixel aspect
    // AVPlay ignores; the picture is then fitted into a rect of that shape.
    // display: 'fit' keeps the picture's shape; 'stretch' fills the screen.
    open(url, { uhd = false, aspect = 0, display = 'fit' } = {}) {
      api.close();
      silenced = true;
      av.open(url);
      opened = true;
      api.lastAspect = aspect;
      api.setDisplay(display);
      if (uhd) {
        try { av.setStreamingProperty('SET_MODE_4K', 'TRUE'); } catch (e) { /* not a UHD panel */ }
      }
      api._listen();
    },
    // Fit: the picture at its shape (anamorphic files at their real one),
    // black bars around it. Stretch: the whole screen. (No zoom: AVPlay
    // refuses a rect larger than the screen.) Works while playing.
    setDisplay(display) {
      if (!opened) return;
      const aspect = api.lastAspect;
      if (display === 'stretch') {
        av.setDisplayRect(0, 0, 1920, 1080);
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_FULL_SCREEN');
      } else if (aspect) {
        const w = aspect > 16 / 9 ? 1920 : Math.round(1080 * aspect);
        const hh = aspect > 16 / 9 ? Math.round(1920 / aspect) : 1080;
        av.setDisplayRect(Math.round((1920 - w) / 2), Math.round((1080 - hh) / 2), w, hh);
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_FULL_SCREEN');
      } else {
        av.setDisplayRect(0, 0, 1920, 1080);
        av.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX');
      }
    },
    _listen() {
      av.setListener({
        onbufferingstart: () => listener.onBuffering(true),
        onbufferingprogress: () => {},
        onbufferingcomplete: () => listener.onBuffering(false),
        oncurrentplaytime: ms => listener.onTime(ms),
        onstreamcompleted: () => listener.onEnd(),
        onerror: e => listener.onError(String(e)),
        onevent: () => {},
        // AVPlay ends embedded subtitle text with a NUL, which the TV can draw as a box.
        onsubtitlechange: (duration, text) => listener.onSubtitle(String(text || '').replace(/\u0000/g, ''), Number(duration)),
        ondrmevent: () => {},
      });
    },
    prepare() {
      return new Promise((resolve, reject) => av.prepareAsync(resolve, e => reject(new Error(String(e && e.name || e)))));
    },
    play() { av.play(); },
    pause() { av.pause(); },
    seek(ms) {
      return new Promise((resolve, reject) => av.seekTo(Math.max(0, Math.floor(ms)), resolve, e => reject(new Error(String(e && e.name || e)))));
    },
    time() {
      try { return av.getCurrentTime(); } catch (e) { return 0; }
    },
    // The file's length in ms, once prepared (0: not known).
    duration() {
      try { return av.getDuration() || 0; } catch (e) { return 0; }
    },
    tracks() {
      let info = [];
      try { info = av.getTotalTrackInfo() || []; } catch (e) {}
      return {
        audio: info.filter(t => t.type === 'AUDIO').map(t => t.index),
        text: info.filter(t => t.type === 'TEXT').map(t => t.index),
      };
    },
    // The same with what AVPlay says of each: [{ type, index, language, name, channels, width }].
    described() {
      let info = [];
      try { info = av.getTotalTrackInfo() || []; } catch (e) {}
      return info.map(t => {
        let x = {};
        try { x = JSON.parse(t.extra_info) || {}; } catch (e) {}
        return { type: t.type, index: t.index, language: String(x.language || x.track_lang || '').trim(), codec: String(x.fourCC || '').trim(), channels: Number(x.channels) || 0, width: Number(x.Width) || 0 };
      });
    },
    selectAudio(avIndex) {
      try { av.setSelectTrack('AUDIO', avIndex); return true; } catch (e) { return false; }
    },
    // The AUDIO or TEXT track AVPlay is on (its index), or null (for TEXT,
    // also until selectText has turned subtitles on).
    current(type) {
      if (type === 'TEXT' && silenced) return null;
      try {
        const a = (av.getCurrentStreamInfo() || []).find(t => t.type === type);
        return a ? a.index : null;
      } catch (e) { return null; }
    },
    selectText(avIndex) {
      try {
        if (avIndex == null) { av.setSilentSubtitle(true); silenced = true; return true; }
        try { av.setSelectTrack('TEXT', avIndex); } catch (e) {
          // Refused, but already on it: only to be shown.
          const on = (av.getCurrentStreamInfo() || []).find(t => t.type === 'TEXT');
          if (!on || on.index !== avIndex) throw e;
        }
        av.setSilentSubtitle(false);
        silenced = false;
        return true;
      } catch (e) { return false; }
    },
    // Shifts embedded text subtitles; positive is later.
    setSubtitleDelay(ms) { try { av.setSubtitlePosition(Math.round(ms)); } catch (e) {} },
    suspend() { try { av.suspend(); } catch (e) {} },
    restore() { try { av.restore(); } catch (e) {} },
    close() {
      if (!opened) return;
      opened = false;
      try { av.stop(); } catch (e) {}
      try { av.close(); } catch (e) {}
    },
    destroy() {
      api.close();
      if (obj.parentNode) obj.parentNode.removeChild(obj);
    },
  };
  return api;
}

function videoBackend(container, listener) {
  const v = document.createElement('video');
  v.className = 'av-object';
  // Black around a letterboxed picture, as the TV's video plane draws it
  // (otherwise the page's background shows through in the browser).
  v.style.background = '#000';
  container.appendChild(v);
  v.addEventListener('timeupdate', () => listener.onTime(v.currentTime * 1000));
  v.addEventListener('waiting', () => listener.onBuffering(true));
  v.addEventListener('playing', () => listener.onBuffering(false));
  v.addEventListener('ended', () => listener.onEnd());
  v.addEventListener('error', () => listener.onError('video error ' + (v.error && v.error.code)));
  return {
    open(url, { display = 'fit' } = {}) { v.src = url; this.setDisplay(display); },
    setDisplay(display) { v.style.objectFit = display === 'stretch' ? 'fill' : 'contain'; },
    prepare() {
      return new Promise((resolve, reject) => {
        v.addEventListener('loadedmetadata', resolve, { once: true });
        v.addEventListener('error', () => reject(new Error('load failed')), { once: true });
        v.load();
      });
    },
    play() { v.play(); },
    pause() { v.pause(); },
    seek(ms) { v.currentTime = ms / 1000; return Promise.resolve(); },
    time() { return v.currentTime * 1000; },
    duration() { return isFinite(v.duration) ? v.duration * 1000 : 0; },
    tracks() { return { audio: [], text: [] }; },
    described() { return []; },
    selectAudio() { return false; },
    current() { return null; },
    selectText() { return false; },
    setSubtitleDelay() {},
    suspend() {},
    restore() {},
    close() { v.removeAttribute('src'); v.load(); },
    destroy() { v.removeAttribute('src'); if (v.parentNode) v.parentNode.removeChild(v); },
  };
}

export function createPlayer(container, listener) {
  if (typeof webapis !== 'undefined' && webapis.avplay) return avplayBackend(container, listener);
  return videoBackend(container, listener);
}
