#!/bin/bash
# Builds app/service/dtsconv.js. Needs Emscripten (emcc on the PATH; 7.0.5 was used)
# and FFmpeg's source (8.1.4 was used): tools/dts/build.sh <ffmpeg source> <empty folder to build in>
# FFmpeg is LGPL 2.1 or later (app/service/dtsconv.LICENSE.txt); nothing in it is changed.
# Its source: https://ffmpeg.org/releases/ffmpeg-8.1.4.tar.xz
set -e
here="$(cd "$(dirname "$0")" && pwd)"; ff="$(cd "$1" && pwd)"; mkdir -p "$2"; cd "$2"
F="-O3 -msimd128"
[ -f libavcodec/libavcodec.a ] || {
"$ff/configure" --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm --target-os=none --arch=wasm32 --enable-cross-compile \
  --disable-everything --disable-programs --disable-doc --disable-autodetect --disable-debug --disable-pthreads --disable-network \
  --disable-avformat --disable-avfilter --disable-avdevice --disable-swscale --disable-swresample --disable-stripping \
  --enable-decoder=dca --enable-encoder=ac3 --extra-cflags="$F" > configure.log 2>&1
make -j8 libavcodec/libavcodec.a libavutil/libavutil.a > make.log 2>&1
}
emcc $F -I"$ff" -I. "$here/conv.c" libavcodec/libavcodec.a libavutil/libavutil.a -o dtsconv.js -sMODULARIZE=1 -sEXPORT_NAME=DtsConv \
  -sENVIRONMENT=node -sSINGLE_FILE=1 -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=HEAPU8 -sFILESYSTEM=0
(echo "// FFmpeg 8.1.4 (LGPL 2.1 or later, https://ffmpeg.org), its DTS decoder and AC-3 encoder only; built by tools/dts/build.sh. Its licence: dtsconv.LICENSE.txt."; cat dtsconv.js) > "$here/../../app/service/dtsconv.js"
