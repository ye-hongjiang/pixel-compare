#!/usr/bin/env bash
# Run only in a disposable Xvfb display with the repository fixtures in test/.
set -euo pipefail
export LANG=C.UTF-8 XDG_CONFIG_HOME="$(mktemp -d)" HOME="$(mktemp -d)"
profile="$XDG_CONFIG_HOME/Pixel Compare"
cp test/msaa-none.png "$HOME/left.png"
cp test/msaa.png "$HOME/right.png"
openbox >/tmp/openbox.log 2>&1 &
# Wait for the window manager to advertise the desktop before mapping the first window.
timeout 10 bash -c 'until xdotool get_desktop >/dev/null 2>&1; do sleep 0.1; done'
app=(/opt/pixel-compare/pixel-compare)
if [[ ${1:-} == standalone ]]; then
  # Only in the offline, disposable root container. Never pass this flag in the package.
  app=(/opt/pixel-compare-standalone/pixel-compare --no-sandbox)
fi
launch() {
  "${app[@]}" &
  pid=$!
  # On a cold start the window can take several seconds to appear.
  win=$(timeout 30 xdotool search --sync --onlyvisible --limit 1 --name '^(Home - )?Pixel Compare$') ||
    { echo 'Timed out waiting for the Pixel Compare window' >&2; exit 1; }
  sleep 3
  xdotool windowactivate --sync "$win"
}
click() { xdotool mousemove --window "$win" "$1" "$2" click 1 sleep 0.3; }
pick_image() {
  local dialog width height
  click "$1" 370
  dialog=$(timeout 15 xdotool search --sync --onlyvisible --limit 1 --name '^Open (Files|Images)$')
  # Home contains exactly the two sample files. Select a row and press Open.
  xdotool windowactivate --sync "$dialog" key alt+Home sleep 0.8
  xdotool mousemove --window "$dialog" 209 "$2" click 1 sleep 0.3
  read -r width height < <(xdotool getwindowgeometry "$dialog" | awk -F'[ x]+' '/Geometry:/ {print $(NF-1),$NF}')
  xdotool mousemove --window "$dialog" "$((width-55))" "$((height-25))" click 1 sleep 1
  [[ $(xdotool getactivewindow) == "$win" ]]
}
double_click_title() {
  xdotool mousemove --window "$win" 700 20 sleep 0.1 click --repeat 2 --delay 100 1 sleep 0.5
}
window_size() { xdotool getwindowgeometry "$win" | awk '/Geometry:/ {print $2}'; }
window_position() { xdotool getwindowgeometry "$win" | awk '/Position:/ {print $2}'; }
check_corners() {
  # Sample the desktop beneath the window, including the native GTK frame.
  python3 - "$(window_position)" "$(window_size)" "$1" <<'PY'
import sys, gi
gi.require_version('Gdk', '3.0')
from gi.repository import Gdk
x,y = map(int,sys.argv[1].split(','))
w,h = map(int,sys.argv[2].split('x'))
screen = Gdk.get_default_root_window()
def pixel(i,j):
    return Gdk.pixbuf_get_from_window(screen,i,j,1,1).get_pixels()[:3]
for edge in (x+1,x+w-2):
    top = pixel(edge,y+1)
    if sys.argv[3]=='rounded':
        desktop = pixel(x-1,y-1)
        # At 1x, the 6 px arc passes between the centers of (1,1) and (1,2).
        assert top==desktop and pixel(edge,y+2)!=desktop, 'Expected a 6 px top corner'
        assert pixel(edge,y+h-2)!=desktop, 'Bottom corner must stay square'
    else:
        assert top==pixel(x+w//2,y+1), 'Maximized title bar must fill both corners'
PY
}
drag_border() {
  local edge=$1 delta=$2 w h x y dx=0 dy=0 expected actual
  IFS=x read -r w h <<<"$(window_size)"
  x=$((w/2))
  y=$((h/2))
  case "$edge" in
    *E) x=$((w-2)); dx=$delta; w=$((w+delta));;
    *W) x=2; dx=$((-delta)); w=$((w+delta));;
  esac
  case "$edge" in
    N*) y=2; dy=$((-delta)); h=$((h+delta));;
    S*) y=$((h-2)); dy=$delta; h=$((h+delta));;
  esac
  # Start inside the curved top resize handles, clear of the transparent tips.
  case "$edge" in NW) x=12;; NE) x=$((x-10));; esac
  expected=${3:-${w}x$h}
  xdotool mousemove --window "$win" "$x" "$y" sleep 0.1 mousedown 1 sleep 0.2 \
    mousemove_relative -- "$dx" "$dy" sleep 0.2 mouseup 1
  for _ in {1..20}; do
    actual=$(window_size)
    if [[ $actual == "$expected" ]]; then return 0; fi
    sleep 0.1
  done
  echo "Drag $edge by $delta expected $expected, got $actual" >&2
  return 1
}
close() {
  click 1417 16
  timeout 6 tail --pid="$pid" -f /dev/null
  wait "$pid"
}
launch
if [[ ${1:-} != standalone ]]; then check_corners rounded; fi
click 442 130
pick_image 361 83
pick_image 1080 106
sleep 2
click 412 410
xdotool key ctrl+c sleep 0.3
timeout 4 xclip -selection clipboard -o | grep 'Left: RGBA'
xdotool key ctrl+3 sleep 0.4 key ctrl+u sleep 0.6
close
python3 - "$profile/sessions.json" <<'PY'
import json,sys
entry, = json.load(open(sys.argv[1]))['recent']
assert entry['mode']=='Blend' and entry['pin'] is not None,entry
assert entry['refs'][0]['path'].endswith('/right.png'),entry
assert entry['refs'][1]['path'].endswith('/left.png'),entry
PY
launch
click 97 208
sleep 2
xdotool key ctrl+c sleep 0.3
timeout 4 xclip -selection clipboard -o | grep 'Right: RGBA'
if [[ ${1:-} == standalone ]]; then
  click 1370 16
  [[ $(window_size) == 1680x1100 ]]
  click 1610 16
  close
  echo 'Standalone restored a locked comparison and toggled maximization offline.'
  exit 0
fi
normal_size=$(window_size)
click 1370 16
[[ $(window_size) == 1680x1100 ]]
check_corners square
drag_border E -40 1680x1100
click 1610 16
[[ $(window_size) == "$normal_size" ]]
# After restoring, shrink from each edge and grow back from each corner.
for edge in E W S N; do drag_border "$edge" -40; done
for edge in NW NE SW SE; do drag_border "$edge" 20; done
[[ $(window_size) == "$normal_size" ]]
check_corners rounded
position=$(window_position)
xdotool mousemove --window "$win" 700 20 sleep 0.1 mousedown 1 sleep 0.1 \
  mousemove_relative 20 10 sleep 0.2 mousemove_relative 20 10 sleep 0.2 mouseup 1 sleep 0.3
[[ $(window_position) != "$position" && $(window_size) == "$normal_size" ]]
double_click_title
[[ $(window_size) == 1680x1100 ]]
double_click_title
[[ $(window_size) == "$normal_size" ]]
close
echo 'GTK restored a locked comparison after Swap and resized from all edges and corners.'
