#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
root=$PWD/.build
mkdir -p "$root"/{sources,licenses,lib}
cd "$root"
fetch() {
    name=$1
    url=$2
    hash=$3
    archive=sources/$name.tar.gz
    if [ ! -e "$archive" ]; then
        curl --fail --location --retry 3 "$url" -o "$archive.part"
        mv "$archive.part" "$archive"
    fi
    echo "$hash  $archive" | sha256sum -c -
    mkdir -p "$name"
    tar xzf "$archive" -C "$name" --strip-components=1
}

fetch zlib https://codeload.github.com/madler/zlib/tar.gz/refs/tags/v1.3.2 b99a0b86c0ba9360ec7e78c4f1e43b1cbdf1e6936c8fa0f6835c0cd694a495a1
fetch libpng https://codeload.github.com/pnggroup/libpng/tar.gz/refs/tags/v1.6.58 a9d4df463d36a6e5f9c29bd6f4967312d17e996c1854f3511f833924eb1993cf
fetch jpeg https://codeload.github.com/libjpeg-turbo/libjpeg-turbo/tar.gz/refs/tags/3.1.4 3a581ad5a3060cee69487aae0bc71a1f3be94b89f92215e32b43742ec4a5055c
configure() {
    target=$1
    shift
    emcmake cmake -S "$target" -B "$target-build" -G Ninja -DCMAKE_BUILD_TYPE=Release "$@"
}
configure zlib -DZLIB_BUILD_TESTING=OFF -DZLIB_BUILD_SHARED=OFF
cmake --build zlib-build --target zlibstatic -j6
cp zlib-build/libz.a lib/
configure libpng -DPNG_SHARED=OFF -DPNG_TOOLS=OFF -DPNG_TESTS=OFF -DPNG_HARDWARE_OPTIMIZATIONS=OFF \
    -DZLIB_INCLUDE_DIR="$root/zlib" -DZLIB_LIBRARY="$root/lib/libz.a" -DCMAKE_C_FLAGS="-I$root/zlib-build"
cmake --build libpng-build --target png_static -j6
cp libpng-build/libpng16.a lib/
# wasm32: avoid running CMake host size probes through the Node emulator.
configure jpeg -DHAVE_SIZE_T=TRUE -DSIZE_T=4 -DSIZE_T_run_result=4 -DHAVE_UNSIGNED_LONG=TRUE -DUNSIGNED_LONG=4 -DUNSIGNED_LONG_run_result=4 \
    -DENABLE_SHARED=OFF -DWITH_TURBOJPEG=OFF -DWITH_SIMD=OFF -DWITH_TOOLS=OFF -DWITH_TESTS=OFF
cmake --build jpeg-build --target jpeg-static -j6
cp jpeg-build/libjpeg.a lib/
cp zlib/LICENSE licenses/zlib.txt
cp libpng/LICENSE licenses/libpng.txt
cat jpeg/LICENSE.md jpeg/README.ijg > licenses/jpeg.txt
