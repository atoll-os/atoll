#!/bin/sh
# textintercept.sh: does GTK tell a text field somebody is in from a search entry that only takes what is typed elsewhere
# in its window (key-capture-widget)? Both have the input method's focus. In a headless GNOME Shell a button has the
# focus, then the entry by a tap, then the app gives it back to the button. The hint INHIBIT_OSK has to be there with the
# button and not with the entry, and the on-screen keyboard goes when the entry loses the focus. A letter typed at the
# button still arrives. Only our shell opens the keyboard at the tap; with GNOME's, the test opens it
# (textintercept-shell.js says why).
#   EXPECT=broken  passes if the hint is never there and the keyboard stays: run it so against Debian's package first, or
#                  a pass says nothing.
#   GNOME_SHELL=/opt/gnome-mobile/bin/gnome-shell  the shell to use
# Needs gnome-shell, gjs, dbus-daemon and gir1.2-gtk-4.0.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
shell=${GNOME_SHELL:-gnome-shell}
data=/usr/local/share:/usr/share
came='up|opened'
case $shell in */gnome-mobile/*) data=${shell%/bin/*}/share:$data came=up ;; esac

mkdir "$t/home"
mkdir -m 700 "$t/run"
: > "$t/out"
env -i PATH=/usr/bin:/bin HOME="$t/home" XDG_RUNTIME_DIR="$t/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
	NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals XDG_DATA_DIRS=$data \
	${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} \
	TEXTINTERCEPT_OUT="$t/out" TEXTINTERCEPT_APP="$here/textintercept-app.js" \
	dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
	"$shell" --headless --wayland --no-x11 --virtual-monitor 400x800 \
	--automation-script "$here/textintercept-shell.js" > "$t/log" 2>&1 || true
grep -q '^done$' "$t/out" || { echo "  FAIL: the taps did not happen:"; cat "$t/out"; tail -n 30 "$t/log"; exit 1; }

got=$(grep -E '^(start|entered|left|text) ' "$t/out" | tr '\n' ',')
echo "  $got"
case ${EXPECT:-fixed} in
broken) want="start not away,entered not ($came),left not up,text a," ;;
fixed) want="start has away,entered not ($came),left has away,text a," ;;
*) echo "textintercept.sh: EXPECT is broken or fixed" >&2; exit 2 ;;
esac
echo "$got" | grep -qxE "$want" || { echo "  FAIL: expected $want"; exit 1; }
echo "  ok: as expected (${EXPECT:-fixed})"
