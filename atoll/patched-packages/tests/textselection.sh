#!/bin/sh
# textselection.sh: can a finger adjust a selection? A headless GNOME Shell taps a word in a GtkTextView of the installed
# GTK 4 twice, drags the handle of its end, then the one of its start, taps the one of the end without moving and drags it
# once more. Each time that end has to move, the way the finger went, and the other one has to stay. The four cases are in
# textselection-app.js.
#   EXPECT=broken  passes if every case fails: run it so against Debian's package first, or a pass says nothing.
# Needs gnome-shell, gjs, dbus-daemon and gir1.2-gtk-4.0.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0

for case in doubletap bubble limit reversed; do
	d=$t/$case
	mkdir "$d" "$d/home"
	mkdir -m 700 "$d/run"
	: > "$d/out"
	env -i PATH=/usr/bin:/bin HOME="$d/home" XDG_RUNTIME_DIR="$d/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
		NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals \
		${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} \
		TEXTSELECTION_OUT="$d/out" TEXTSELECTION_APP="$here/textselection-app.js" TEXTSELECTION_CASE=$case \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
		gnome-shell --headless --wayland --no-x11 --virtual-monitor 400x800 \
		--automation-script "$here/textselection-shell.js" > "$d/log" 2>&1 || true
	grep -q ' again$' "$d/out" || { echo "  FAIL: $case: the drags did not happen:"; cat "$d/out"; tail -n 30 "$d/log"; exit 1; }

	# the selection after each step, and the first step that went wrong
	set -- "$(awk '
		function bad(why) { if (wrong == "") wrong = $2 ": " why }
		$1 == "sel" { a = $2; b = $3 }
		$1 == "lost" { bad("no handles") }
		$1 == "did" {
			all = all " " $2 " " a + 0 "-" b + 0
			if ($2 == "word" && a >= b) bad("nothing selected")
			if ($2 == "end" || $2 == "again") { if (a != A) bad("the start moved"); if (b <= B) bad("the end did not follow") }
			if ($2 == "start") { if (b != B) bad("the end moved"); if (a <= A) bad("the start did not follow") }
			if ($2 == "tap" && (a != A || b != B)) bad("the selection changed")
			A = a; B = b
		}
		END { print (wrong == "" ? "ok" : wrong) ";" all }' "$d/out")"
	echo "  $case: $1"
	case ${EXPECT:-works},$1 in
	works,ok\;* | broken,[!o]* | broken,o[!k]*) ;;
	works,* | broken,*) echo "  FAIL: $case: expected ${EXPECT:-works}"; FAILS=1 ;;
	*) echo "textselection.sh: EXPECT is broken or works" >&2; exit 2 ;;
	esac
done
[ $FAILS = 0 ] || exit 1
echo "  ok: as expected (${EXPECT:-works})"
