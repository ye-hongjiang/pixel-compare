#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
mkdir -p .build
for target in scalar simd; do
  flags=()
  if [[ $target == simd ]]; then flags=(-msimd128); fi
  em++ -O3 -std=c++20 -fno-exceptions "${flags[@]}" src/core/*.cpp \
    -I.build/libpng -I.build/libpng-build -I.build/zlib -I.build/zlib-build -I.build/jpeg/src -I.build/jpeg-build \
    .build/lib/libpng16.a .build/lib/libz.a .build/lib/libjpeg.a \
    --no-entry -sMODULARIZE=1 -sEXPORT_NAME=createCore -sENVIRONMENT=worker -sFILESYSTEM=0 \
    -sALLOW_MEMORY_GROWTH=1 -sABORTING_MALLOC=0 -sMAXIMUM_MEMORY=2147483648 \
    -sEXPORTED_RUNTIME_METHODS=UTF8ToString -sEXPORTED_FUNCTIONS=_malloc,_free \
    -o .build/$target.js
done
