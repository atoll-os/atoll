#!/bin/sh
# texthandle.sh: does the handle of a text cursor stay under the finger that drags it? A headless GNOME Shell drags the
# handle in a GtkTextView of the installed GTK 4: along the line it has to be where the finger is, a finger that goes
# back and forth over the edge of a line must not take the cursor with it, and the handle is at the cursor once it is
# let go. Once with text from left to right, once from right to left.
#   EXPECT=jumps  passes if the handle goes from character to character and the cursor from line to line: run it so
#                 against Debian's package first, or a pass says nothing.
# Needs gnome-shell, gjs, dbus-daemon and gir1.2-gtk-4.0.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0

for text in ltr rtl; do
	d=$t/$text
	mkdir "$d" "$d/home"
	mkdir -m 700 "$d/run"
	: > "$d/out"
	env -i PATH=/usr/bin:/bin HOME="$d/home" XDG_RUNTIME_DIR="$d/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
		NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals \
		${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} \
		TEXTHANDLE_OUT="$d/out" TEXTHANDLE_APP="$here/texthandle-app.js" TEXTHANDLE_TEXT=$text \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
		gnome-shell --headless --wayland --no-x11 --virtual-monitor 400x800 \
		--automation-script "$here/texthandle-shell.js" > "$d/log" 2>&1 || true
	grep -q '^end' "$d/out" || { echo "  FAIL: $text: the drag did not happen:"; cat "$d/out"; tail -n 30 "$d/log"; exit 1; }

	# off: the furthest the handle was from the finger. lines: how often the cursor changed the line at its edge.
	# rest: handle to cursor after the finger is gone
	set -- $(awk '
		function abs(v) { return v < 0 ? -v : v }
		$1 == "cursor" { x = $2; if (edge && $3 != line) lines++; line = $3 }
		$1 == "drag" && abs($2 - $3) > off { off = abs($2 - $3) }
		$1 == "edge" { edge = 1; lines = 0 }
		$1 == "end" { edge = 0; rest = abs($2 - x) }
		END { printf "%d %d %d", off + .5, lines, rest + .5 }' "$d/out")
	echo "  $text: up to $1 px from the finger, $2 changes of the line at its edge, $3 px from the cursor at the end"
	case ${EXPECT:-smooth} in
	jumps) [ "$1" -ge 5 ] && [ "$2" -ge 5 ] || { echo "  FAIL: $text: expected jumps"; FAILS=1; } ;;
	smooth) [ "$1" -le 2 ] && [ "$2" -le 1 ] && [ "$3" -le 1 ] || { echo "  FAIL: $text: the handle jumps"; FAILS=1; } ;;
	*) echo "texthandle.sh: EXPECT is jumps or smooth" >&2; exit 2 ;;
	esac
done
[ $FAILS = 0 ] || exit 1
echo "  ok: as expected (${EXPECT:-smooth})"
