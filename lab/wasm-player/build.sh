#!/usr/bin/env bash
# Builds the test app into build/lab/app and build/lab/velox-lab.wgt (unsigned).
#   SDK: Samsung's Emscripten 1.39.4.7, unpacked; EM_CONFIG a config that points into it.
# Its emcc is not the one tools/dts uses. It needs a Python that has distutils (before 3.12).
set -euo pipefail
cd "$(dirname "$0")"
SDK="${SDK:-$HOME/tizen-emsdk/emscripten-release-bundle/emsdk/fastcomp/emscripten}"
export EM_CONFIG="${EM_CONFIG:-$HOME/tizen-emsdk/em_config}" EM_CACHE="${EM_CACHE:-$HOME/tizen-emsdk/cache}"
EMPP=("${PYTHON:-/usr/bin/python3}" -W ignore "$SDK/em++.py")
FLAGS=(-std=gnu++14 -O2 -s ENVIRONMENT_MAY_BE_TIZEN -pthread -s USE_PTHREADS=1)
OUT=../../build/lab/app
mkdir -p "$OUT"
cp app/* "$OUT/"
"${EMPP[@]}" "${FLAGS[@]}" src/lab.cc -o "$OUT/lab-player.js" -s PTHREAD_POOL_SIZE=4 -s TOTAL_MEMORY=536870912 \
  -s "EXTRA_EXPORTED_RUNTIME_METHODS=['ccall','cwrap']" -s "EXPORTED_FUNCTIONS=['_main','_malloc','_free']"
# Samsung's own sample as it is (MIT), when a copy of WebAssemblyDemos is there.
SAMPLE="${SAMPLE:-$HOME/tizen-emsdk/ref/WebAssemblyDemos/wasm_player_sample}"
if [ -d "$SAMPLE" ] && [ ! -f "$OUT/sample/wasm_modules/EMSSSampleModule/CurrentBin/EMSSSampleModule.wasm" ]; then
  mkdir -p "$OUT/sample/wasm_modules/EMSSSampleModule/CurrentBin"
  cp "$SAMPLE"/widget/* "$SAMPLE/LICENSE" "$OUT/sample/"
  "${EMPP[@]}" "${FLAGS[@]}" "$SAMPLE"/src/*.cc -o "$OUT/sample/wasm_modules/EMSSSampleModule/CurrentBin/EMSSSampleModule.js" -s PTHREAD_POOL_SIZE=1 -s TOTAL_MEMORY=67108864
fi
[ -d clips/out ] && cp clips/out/* "$OUT/"
[ -z "${DEV_HOST:-}" ] || echo "var LAB_HOST = '$DEV_HOST';" > "$OUT/host.js"
# The HDR comparison by itself, small: build/lab/velox-lab-hdr.wgt. FILES_HOST: where clips/serve.mjs runs.
HDR=../../build/lab/hdr
rm -rf "$HDR" && mkdir -p "$HDR" && cp app/* "$OUT"/lab-player.* clips/out/bars-* "$HDR/"
echo "var LAB_HOST = '${DEV_HOST:-}', LAB_FILES = '${FILES_HOST:-}', LAB_HDR = true;" > "$HDR/host.js"
(cd "$HDR" && rm -f ../velox-lab-hdr.wgt && zip -qr -X ../velox-lab-hdr.wgt . -x '.*')
# A real film by itself: build/lab/velox-lab-film.wgt. FILES_HOST: where films.mjs runs.
FILM=../../build/lab/film
rm -rf "$FILM" && mkdir -p "$FILM" && cp app/* "$OUT"/lab-player.* "$FILM/"
echo "var LAB_HOST = '${DEV_HOST:-}', LAB_FILES = '${FILES_HOST:-}', LAB_FILM = true;" > "$FILM/host.js"
(cd "$FILM" && rm -f ../velox-lab-film.wgt && zip -qr -X ../velox-lab-film.wgt . -x '.*')
(cd "$OUT" && rm -f ../velox-lab.wgt && zip -qr -X ../velox-lab.wgt . -x '.*')
ls -la "$OUT" ../../build/lab/velox-lab.wgt
