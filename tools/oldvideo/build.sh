#!/bin/bash
# Builds app/oldvideo/ffmpeg.js. Needs Emscripten (emcc on the PATH; 7.0.5 was used)
# and FFmpeg's source (8.1.4 was used): tools/oldvideo/build.sh <ffmpeg source> <empty folder to build in>
# FFmpeg is LGPL 2.1 or later (app/oldvideo/ffmpeg.LICENSE.txt); nothing in it is changed.
# Its source: https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz
set -e
here="$(cd "$(dirname "$0")" && pwd)"; ff="$(cd "$1" && pwd)"; mkdir -p "$2"; cd "$2"
F="-O3 -sUSE_ZLIB=1" # -msimd128 was no faster, and older TVs don't have it
VIDEO=cinepak,indeo2,indeo3,indeo4,indeo5,svq1,svq3,wmv1,wmv2,wmv3,vc1,msmpeg4v1,msmpeg4v2,msmpeg4v3,mpeg4,msvideo1,msrle,rpza,smc,h263
SOUND=mp3float,mp2float,wmav1,wmav2,wmapro,wmavoice,aac,ac3,pcm_u8,pcm_s8,pcm_s16le,pcm_s16be,pcm_mulaw,pcm_alaw,adpcm_ms,adpcm_ima_wav,adpcm_ima_qt,qdm2,qdmc,mace3,mace6
[ -f libavformat/libavformat.a ] || {
"$ff/configure" --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm --target-os=none --arch=wasm32 --enable-cross-compile \
  --disable-everything --disable-programs --disable-doc --disable-autodetect --disable-debug --disable-pthreads --disable-network \
  --disable-avfilter --disable-avdevice --disable-swscale --disable-swresample --disable-stripping --enable-zlib \
  --enable-decoder=$VIDEO,$SOUND --enable-demuxer=avi,mov,asf --enable-parser=mpeg4video,mpegaudio,vc1,h263 --extra-cflags="$F" > configure.log 2>&1
make -j5 libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a > make.log 2>&1
}
emcc $F -I"$ff" -I. "$here/old.c" libavformat/libavformat.a libavcodec/libavcodec.a libavutil/libavutil.a -o ffmpeg.js -sMODULARIZE=1 -sEXPORT_NAME=OldVideo \
  -sENVIRONMENT=worker,node -sSINGLE_FILE=1 -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAPF32,UTF8ToString -sFILESYSTEM=0 -sINITIAL_MEMORY=32MB -sWASM_BIGINT=0
npx --yes esbuild@0.24.0 ffmpeg.js --target=chrome69 --charset=utf8 --log-level=warning --allow-overwrite --outfile=ffmpeg.js # Tizen 5.5's browser
(echo "// FFmpeg 8.1.4 (LGPL 2.1 or later, https://ffmpeg.org), its decoders for old kinds of video only; built by tools/oldvideo/build.sh. Its licence: ffmpeg.LICENSE.txt."; cat ffmpeg.js) > "$here/../../app/oldvideo/ffmpeg.js"
