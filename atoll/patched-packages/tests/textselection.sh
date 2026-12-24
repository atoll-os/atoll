#!/bin/sh
# textselection.sh: can a finger adjust a selection? A headless GNOME Shell taps a word in a GtkTextView of the installed
# GTK 4 twice, drags the handle of its end, then the one of its start, taps the one of the end without moving and drags it
# once more. Each time that end has to move, the way the finger went, and the other one has to stay. The four cases are in
# textselection-app.js.
# Then the same with no room below the text, at the lower edge of the screen: there all of the handles has to be seen, so
# they are above the line. These cases are in textselection-room-app.js, the steps in textselection-room-shell.js.
#   EXPECT=broken  passes if every case fails: run it so against Debian's package first, or a pass says nothing.
#   GNOME_SHELL=/opt/gnome-mobile/bin/gnome-shell  the shell to use. With that of atoll-mobile-shell (+atoll19 or newer)
#                  the text is also right above the on-screen keyboard; Debian's does not tell popups about its keys.
#   CASES="..."    only these cases
#   PICTURES=DIR   screenshots of the cases with no room; DARK=1: with GTK's dark theme
# "the drags did not happen" with nothing printed by the app: GNOME Shell was up before it had loaded the script, and never
# called run(). About one start in 60 did that in a container; init() in the scripts takes care of it.
# Needs gnome-shell, gjs, dbus-daemon and gir1.2-gtk-4.0.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
FAILS=0

shell=${GNOME_SHELL:-gnome-shell}
cases="doubletap bubble limit reversed view view-rtl entry entry-rtl"
data=/usr/local/share:/usr/share
case $shell in
*/gnome-mobile/*) cases="$cases keyboard keyboard-rtl" data=${shell%/bin/*}/share:$data ;;
esac

for case in ${CASES:-$cases}; do
	script=textselection
	case $case in view* | entry* | keyboard*) script=textselection-room ;; esac
	d=$t/$case
	mkdir "$d" "$d/home"
	mkdir -m 700 "$d/run"
	: > "$d/out"
	env -i PATH=/usr/bin:/bin HOME="$d/home" XDG_RUNTIME_DIR="$d/run" LANG=C.UTF-8 GSETTINGS_BACKEND=memory \
		NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GSK_RENDERER=cairo GDK_DEBUG=no-portals \
		${LD_LIBRARY_PATH:+LD_LIBRARY_PATH="$LD_LIBRARY_PATH"} \
		TEXTSELECTION_OUT="$d/out" TEXTSELECTION_APP="$here/$script-app.js" TEXTSELECTION_CASE=$case \
		${PICTURES:+TEXTSELECTION_PICTURES="$PICTURES"} ${DARK:+GTK_THEME=Default:dark} XDG_DATA_DIRS=$data \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 60 "$@"' sh \
		"$shell" --headless --wayland --no-x11 --virtual-monitor 400x800 \
		--automation-script "$here/$script-shell.js" > "$d/log" 2>&1 || true
	grep -q ' again$\|^done$' "$d/out" || { echo "  FAIL: $case: the drags did not happen:"; cat "$d/out"; tail -n 30 "$d/log"; exit 1; }

	# the selection after each step, and the first step that went wrong
	set -- "$(awk '
		function bad(why) { if (wrong == "") wrong = $2 ": " why }
		$1 == "bad" { sub(/^bad /, ""); if (wrong == "") wrong = $0; bads++ }
		$1 == "good" { goods++ }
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
		END { print (wrong == "" ? "ok" : wrong) ";" (goods + bads ? " " goods + 0 " good, " bads + 0 " bad" : all) }' "$d/out")"
	echo "  $case: $1"
	[ "${EXPECT:-works}" = broken ] || sed -n 's/^bad /    /p' "$d/out"
	case ${EXPECT:-works},$1 in
	works,ok\;* | broken,[!o]* | broken,o[!k]*) ;;
	works,* | broken,*) echo "  FAIL: $case: expected ${EXPECT:-works}"; FAILS=1 ;;
	*) echo "textselection.sh: EXPECT is broken or works" >&2; exit 2 ;;
	esac
done
[ $FAILS = 0 ] || exit 1
echo "  ok: as expected (${EXPECT:-works})"
