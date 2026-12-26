#!/usr/bin/env bash
# Two clean amd64 containers keep the Linux ABI baseline separate from Emscripten.
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:-all}
case "$target" in web|win32-x64|linux-x64|linux-arm64|standalone|all) ;; *) exit 2;; esac
mkdir -p .build/desktop dist
containers=()
cleanup() {
    for container in "${containers[@]}"; do docker stop -t 1 "$container" >/dev/null; done
}
trap cleanup EXIT
create_builder() {
    id=$(docker run -d --rm --platform linux/amd64 -w /src "$1" sleep infinity)
    containers+=("$id")
    for item in LICENSE scripts src desktop; do docker cp "$item" "$id":/src/; done
    docker exec "$id" mkdir -p assets .build/sources dist
    docker exec "$id" apt-get update -qq
}
install_tools() {
    docker exec -e DEBIAN_FRONTEND=noninteractive "$id" apt-get install -y --no-install-recommends "$@"
}
revision=$(bash scripts/revision.sh)
create_builder ubuntu:24.04
web=$id
docker cp assets/fonts "$web":/src/assets/
for file in .build/sources/{zlib,libpng,jpeg}.tar.gz .build/sources/webview2.zip; do
    if [[ -f "$file" ]]; then docker cp "$file" "$web":/src/.build/sources/; fi
done
install_tools ca-certificates curl emscripten nodejs node-typescript esbuild cmake make ninja-build xz-utils python3
docker exec -e PIXEL_COMPARE_REVISION="$revision" "$web" bash scripts/build.sh
version=$(docker exec "$web" node -p "require('./desktop/package.json').version")
html="dist/PixelCompare-$version.html"
docker exec "$web" cat "$html" >"$html"
if [[ "$target" == standalone || "$target" == all ]]; then
    install_tools nsis binutils
    docker exec "$web" mkdir -p .build/desktop
    for archive in .build/desktop/electron-v*.zip; do
        if [[ -f "$archive" ]]; then docker cp "$archive" "$web":/src/.build/desktop/; fi
    done
    docker exec "$web" python3 -B scripts/standalone.py
    docker cp "$web":/src/dist/. dist/
fi
if [[ "$target" == win32-x64 || "$target" == all ]]; then
    install_tools nsis g++-mingw-w64-x86-64-posix nlohmann-json3-dev
    docker exec "$web" python3 -B scripts/desktop.py win32-x64
    for file in "dist/PixelCompare-$version-windows-x64.exe" .build/desktop/PixelCompare-windows-x64.zip; do
        docker exec "$web" cat "$file" >"$file"
    done
fi
if [[ "$target" == linux-* || "$target" == all ]]; then
    create_builder ubuntu:20.04
    docker cp "$html" "$id":/src/dist/
    install_tools g++ libwebkit2gtk-4.0-dev nlohmann-json3-dev pkg-config python3
    if [[ "$target" != linux-x64 ]]; then
        install_tools g++-aarch64-linux-gnu
        docker exec "$id" bash scripts/arm-libs.sh
    fi
    if [[ "$target" == all ]]; then
        docker exec "$id" python3 -B scripts/desktop.py linux-x64 linux-arm64
        docker exec "$id" tar -C dist -cf - . | docker exec -i "$web" tar -C dist -xf -
        docker exec "$web" python3 -B scripts/release.py checksums
        docker cp "$web":/src/dist/SHA256SUMS dist/
    else
        docker exec "$id" python3 -B scripts/desktop.py "$target"
    fi
    while read -r file; do
        docker exec "$id" cat "dist/$file" >"dist/$file"
    done < <(docker exec "$id" ls -1 dist)
fi
