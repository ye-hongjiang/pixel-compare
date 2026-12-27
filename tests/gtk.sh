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
  app+=(--no-sandbox)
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
# The system clipboard must expose a PNG, and Ctrl+V must replace only the left image.
click 545 53
sleep 1
timeout 5 xclip -selection clipboard -o -t image/png > "$HOME/copied.png"
python3 - "$HOME/copied.png" "$HOME/left.png" <<'PY'
import sys, gi
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf
def pixels(file):
    return GdkPixbuf.Pixbuf.new_from_file(file).add_alpha(False,0,0,0).get_pixels()
assert pixels(sys.argv[1]) == pixels(sys.argv[2])  # Right is the original left after Swap.
PY
click 412 410
xdotool key ctrl+v
python3 - "$profile/sessions.json" "$HOME/left.png" <<'PY'
import json, sys, time
for _ in range(80):
    left, right = json.load(open(sys.argv[1]))['recent'][0]['refs']
    if left.get('key')=='clipboard:' and right.get('path')==sys.argv[2]:
        break
    time.sleep(0.1)
else:
    raise AssertionError('Pasting the copied image did not replace only the selected pane')
PY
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

# Use a real GTK source so WebKit cannot silently consume the drop during hover.
export XDG_CONFIG_HOME="$(mktemp -d)"
launch
python3 - <<'PY' &
import gi, os
from pathlib import Path
gi.require_version('Gtk', '3.0')
from gi.repository import Gdk, Gtk

root = Path(os.environ['XDG_CONFIG_HOME'])
window = Gtk.Window(title='Image drag source')
window.set_decorated(False)
window.set_keep_above(True)
window.move(10,80)
source = Gtk.EventBox()
source.set_size_request(90,65)
window.add(source)
source.drag_source_set(Gdk.ModifierType.BUTTON1_MASK, [], Gdk.DragAction.COPY)
source.drag_source_add_uri_targets()

def send_files(widget, context, data, info, time):
    (root/'requested').touch()
    data.set_uris([Path(p).as_uri() for p in (root/'paths').read_text().splitlines()])

source.connect('drag-data-get', send_files)
window.show_all()
Gtk.main()
PY
source_pid=$!
trap 'kill "$source_pid" 2>/dev/null || true' EXIT
timeout 15 xdotool search --sync --onlyvisible --limit 1 --name '^Image drag source$'
drag_images() {
  local x=$1
  shift
  printf '%s\n' "$@" > "$XDG_CONFIG_HOME/paths"
  rm -f "$XDG_CONFIG_HOME/requested"
  xdotool mousemove 43 110 mousedown 1 sleep 0.2 mousemove 83 110 sleep 0.3 \
    mousemove 90 350 sleep 0.2 mousemove 220 350 sleep 0.4 \
    mousemove --window "$win" "$x" 320 sleep 0.5
  test ! -e "$XDG_CONFIG_HOME/requested"
  xdotool mouseup 1 sleep 1 windowactivate --sync "$win"
  test -e "$XDG_CONFIG_HOME/requested"
}
check_pair() {
  python3 - "$XDG_CONFIG_HOME/Pixel Compare/sessions.json" "$1" "$2" <<'PY'
import json, sys, time
from pathlib import Path
for _ in range(50):
    file = Path(sys.argv[1])
    recent = json.loads(file.read_text())['recent'] if file.exists() else []
    if recent and [r['path'] for r in recent[0]['refs']] == sys.argv[2:]:
        break
    time.sleep(0.1)
else:
    raise AssertionError('Dropped files were not loaded on the expected sides')
PY
}
click 442 130
drag_images 360 "$HOME/left.png" "$HOME/right.png"
check_pair "$HOME/left.png" "$HOME/right.png"
xdotool key ctrl+w sleep 0.5 key ctrl+n sleep 0.5
# Reverse the order so the previous history entry cannot satisfy this check.
drag_images 1080 "$HOME/left.png"
drag_images 360 "$HOME/right.png"
check_pair "$HOME/right.png" "$HOME/left.png"
close
echo 'GTK accepted paired and single image drops on the intended sides.'
