#!/bin/sh
# portal-width.sh: do the dialogs of xdg-desktop-portal-gnome fit a phone? A headless GNOME Shell with a screen of
# 360x780 opens each of them, at normal and at 150 % text. None may be wider than the screen, nor have contents that are.
#   EXPECT=wide  passes if dialogs are too wide: run it so against Debian's package first, or a pass says nothing.
#   BACKEND=...  another xdg-desktop-portal-gnome than the installed one.
# Needs gnome-shell, gjs, dbus-daemon and xdg-desktop-portal-gnome.
set -eu
ulimit -c 0

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
fails=0

# session TEXT-SCALE: opens the dialogs, "NAME WIDTHxHEIGHT" each in $t/TEXT-SCALE/out
session() {
	s=$t/$1
	mkdir -p "$s/home/.local/share/applications" "$s/home/.config/glib-2.0/settings"
	mkdir -m 700 "$s/run"
	: > "$s/out"
	for n in One Two; do
		printf '[Desktop Entry]\nType=Application\nName=App %s\nExec=true %%u\n' $n > "$s/home/.local/share/applications/org.example.$n.desktop"
	done
	printf '[org/gnome/desktop/interface]\ntext-scaling-factor=%s\n' "$1" > "$s/home/.config/glib-2.0/settings/keyfile"
	# glycin cannot build its sandbox in a container; the only pictures here are the package's and one pixel of the test's
	env -i PATH=/usr/bin:/bin HOME="$s/home" XDG_RUNTIME_DIR="$s/run" LANG=C.UTF-8 GSETTINGS_BACKEND=keyfile \
		NO_AT_BRIDGE=1 GTK_A11Y=none GIO_USE_VFS=local GLYCIN_DISABLE_SANDBOX=i-know-the-risks GSK_RENDERER=cairo XDG_CURRENT_DESKTOP=GNOME XDG_SESSION_TYPE=wayland \
		PORTAL_OUT="$s/out" PORTAL_LOG="$s/backend" PORTAL_CLIENT="$here/portal-width-client.js" \
		PORTAL_BACKEND="${BACKEND:-/usr/libexec/xdg-desktop-portal-gnome}" \
		dbus-run-session -- sh -c 'DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS exec timeout -k 5 100 "$@"' sh \
		gnome-shell --headless --wayland --no-x11 --virtual-monitor 360x780 \
		--automation-script "$here/portal-width-shell.js" > "$s/log" 2>&1 || true
}
session 1.0 & session 1.5 & wait

for x in 1.0 1.5; do
	s=$t/$x
	echo "  text $x: $(paste -sd, "$s/out" | sed 's/,/, /g')"
	[ "$(grep -c 'x' "$s/out")" = 8 ] || { echo "  FAIL: not all 8 dialogs opened"; tail -n 20 "$s/log" "$s/backend"; exit 1; }
	# a dialog with a breakpoint can be narrower than its contents; libadwaita says so in the log
	wide=$(sed 's/x.*//' "$s/out" | awk '$2 > 360 { print $1 }' | paste -sd' ')
	over=$(sed -n 's/.* exceeds \([^ ]*\) width.*/\1/p' "$s/backend" | sort -u | paste -sd' ')
	case ${EXPECT:-fit} in
	wide) case " $wide " in *" open-with "*) echo "  ok: too wide: $wide" ;; *) echo "  FAIL: expected a wide Open With"; fails=1 ;; esac ;;
	fit) [ -z "$wide$over" ] && echo "  ok: all fit" || { echo "  FAIL: too wide: $wide $over"; fails=1; } ;;
	*) echo "portal-width.sh: EXPECT is wide or fit" >&2; exit 2 ;;
	esac
done
exit $fails
