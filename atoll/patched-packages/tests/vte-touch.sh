#!/bin/sh
# vte-touch.sh: does the installed VTE (GTK 4) leave a finger to those it is for? A headless GNOME Shell puts a finger on
# a terminal: a long press has to open the context menu under the finger, a drag has to scroll.
#   EXPECT=deaf  passes if the finger does neither: run it so against Debian's package first, or a pass says nothing.
# Needs gnome-shell, gjs, dbus-daemon and gir1.2-vte-3.91.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -m 700 "$t/run"
mkdir "$t/home"
: > "$t/out"

env -i PATH=/usr/bin:/bin HOME="$t/home" XDG_RUNTIME_DIR="$t/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
	NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals \
	${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} \
	VTE_TOUCH_OUT="$t/out" VTE_TOUCH_APP="$here/vte-touch-app.js" \
	dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
	gnome-shell --headless --wayland --no-x11 --virtual-monitor 400x800 \
	--automation-script "$here/vte-touch-shell.js" > "$t/log" 2>&1 || true

grep -q ready "$t/out" || { echo "  FAIL: the terminal did not start:"; tail -n 30 "$t/log"; exit 1; }
echo "  the terminal says: $(paste -sd, "$t/out")"

case ${EXPECT:-touch} in
deaf)
	! grep -qE 'menu|scrolled' "$t/out" || { echo "  FAIL: expected no answer to a finger"; exit 1; }
	echo "  ok: no menu, no scrolling" ;;
touch)
	grep -q scrolled "$t/out" || { echo "  FAIL: a drag does not scroll"; exit 1; }
	# at the finger (200, 200) and not at the cursor in the last row
	awk '/^menu/ && $2 > 180 && $2 < 220 && $3 > 180 && $3 < 220 { ok = 1 } END { exit !ok }' "$t/out" ||
		{ echo "  FAIL: a long press opens no menu at the finger"; exit 1; }
	echo "  ok: the menu is at the finger, and a drag scrolls" ;;
*) echo "vte-touch.sh: EXPECT is deaf or touch" >&2; exit 2 ;;
esac
