#!/usr/bin/env bash
# Run the installed app with a virtual display in a disposable Ubuntu container.
set -eu
cd "$(dirname "$0")/.."
deb=${1:?Pass the DEB matching the Docker host architecture}
shift
test -f "$deb"
if [ "$#" -eq 0 ]; then set -- 20.04 22.04 24.04 26.04; fi

check_release() (
  echo "Testing Ubuntu $1"
  cid=$(docker run -d --rm --shm-size=512m -w /work "ubuntu:$1" sleep infinity)
  trap 'docker stop -t 1 "$cid" >/dev/null' EXIT
  docker cp "$deb" "$cid":/tmp/pixel.deb
  docker exec "$cid" apt-get update -qq
  tools=(xvfb xauth fonts-dejavu-core openbox xdotool xclip dbus-x11 python3 python3-gi gir1.2-gtk-3.0)
  install=(docker exec -e DEBIAN_FRONTEND=noninteractive "$cid" apt-get install -y --no-install-recommends)
  if [[ $(docker exec "$cid" dpkg-deb -f /tmp/pixel.deb Package) == pixel-compare-standalone ]]; then
    # Prepare a minimal graphical desktop, then disconnect before installing the application.
    audio=libasound2
    case "$1" in 24.04|26.04) audio=libasound2t64;; esac
    "${install[@]}" "${tools[@]}" libnss3 libgbm1 "$audio"
    docker network disconnect bridge "$cid"
    docker exec "$cid" dpkg -i /tmp/pixel.deb
    if docker exec "$cid" ldconfig -p | grep -q libwebkit2gtk; then exit 1; fi
    docker exec "$cid" test -u /opt/pixel-compare-standalone/chrome-sandbox
    mode=standalone
  else
    "${install[@]}" "${tools[@]}" /tmp/pixel.deb
    mode=light
  fi
  docker exec "$cid" getconf GNU_LIBC_VERSION
  docker cp assets/test "$cid":/work/
  docker cp tests/gtk.sh "$cid":/work/
  # Only disposable Docker tests lack the nested namespaces required by bubblewrap.
  docker exec -e WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1 -e WEBKIT_DISABLE_COMPOSITING_MODE=1 \
    "$cid" xvfb-run -a -s '-screen 0 1680x1100x24' dbus-run-session bash gtk.sh "$mode"
  echo "Ubuntu $1 desktop tests complete"
)
for release in "$@"; do check_release "$release"; done
