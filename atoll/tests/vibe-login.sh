#!/bin/sh
# Vibe stays out of the atoll session's start. gnome-session-service starts
# the autostart entries itself (an app-gnome-*.scope; GNOME pulls in no
# xdg-desktop-autostart.target, so a drop-in on the unit systemd's generator
# makes is never run). It reads ~/.config/autostart, then the autostart
# directory of each XDG_CONFIG_DIRS entry in order, and keeps the first file of
# a name. The test checks the hidden entry, that atoll-data-dirs.sh puts its
# directory first in the atoll session only, and that gnome-session's order
# picks it there and VibeOS's entry in VibeOS's session.
#
# vibe-login.sh [DIR|PKG.deb]  the files in DIR (session/ next to tests/ by
#                              default), or as the .deb installs them (unpacked
#                              with ar and tar, no dpkg needed)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../session}
name=vibeos.Agent-login.desktop

t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT

case $src in
*.deb)
	src=$(cd "$(dirname "$src")" && pwd)/$(basename "$src")
	root=$t/root
	mkdir "$root"
	(cd "$root" && m=$(ar t "$src" | grep '^data\.tar') && case $m in
		*.xz) ar p "$src" "$m" | tar -xJ ;;
		*.zst) ar p "$src" "$m" | zstd -dc | tar -x ;;
		*) ar p "$src" "$m" | tar -x ;;
		esac)
	entry=$root/usr/share/atoll/xdg/autostart/$name
	dirs=$root/etc/profile.d/atoll-data-dirs.sh
	[ ! -e "$root/usr/lib/systemd/user/app-vibeos.Agent\\x2dlogin@autostart.service.d" ] &&
		ok "no drop-in on the generator's unit (GNOME never starts it)" ||
		fail "the old drop-in on app-vibeos.Agent\\x2dlogin@autostart.service is still installed"
	;;
*)
	entry=$src/atoll-autostart/$name
	dirs=$src/atoll-data-dirs.sh
	;;
esac

echo "Vibe at the session's start ($src)"

[ -f "$entry" ] && ok "the hidden entry is there ($name)" || fail "no entry at $entry"
grep -qx 'Hidden=true' "$entry" 2>/dev/null && ok "Hidden=true" || fail "the entry is not Hidden=true"
grep -qx '\[Desktop Entry\]' "$entry" 2>/dev/null && grep -q '^Exec=' "$entry" &&
	ok "a loadable entry (group and Exec)" || fail "the entry lacks [Desktop Entry] or Exec"
! grep -q '^TryExec=' "$entry" 2>/dev/null && ok "no TryExec (a failed load would let VibeOS's entry through)" ||
	fail "TryExec in the entry"

# XDG_CONFIG_DIRS as a login shell leaves it after atoll-data-dirs.sh
cfg() { env -i DESKTOP_SESSION="$1" XDG_SESSION_DESKTOP="$1" sh -c ". '$dirs'; echo \"\${XDG_CONFIG_DIRS:-/etc/xdg}\""; }
# gnome-session's choice for $name (gsm-session-fill.c load_standard_apps; gsm-manager.c append_app keeps the first):
# the system config dirs in order, with /usr/share/atoll/xdg mapped to the entry under test and /etc/xdg to VibeOS's
mkdir -p "$t/etc/xdg/autostart" "$t/atoll/autostart"
cp "$entry" "$t/atoll/autostart/$name" 2>/dev/null || true
printf '[Desktop Entry]\nType=Application\nName=Vibe\nExec=vibeos-vibe --login\nNoDisplay=true\n' > "$t/etc/xdg/autostart/$name"
first() {
	IFS=:
	for d in $1; do
		case $d in
		/usr/share/atoll/xdg) d=$t/atoll ;;
		/etc/xdg) d=$t/etc/xdg ;;
		*) continue ;;
		esac
		[ -f "$d/autostart/$name" ] && { unset IFS; echo "$d/autostart/$name"; return; }
	done
	unset IFS
}
a=$(cfg atoll)
case $a in
/usr/share/atoll/xdg:*) ok "the atoll session's XDG_CONFIG_DIRS starts with /usr/share/atoll/xdg" ;;
*) fail "the atoll session's XDG_CONFIG_DIRS: $a" ;;
esac
f=$(first "$a")
[ "$f" = "$t/atoll/autostart/$name" ] && grep -qx 'Hidden=true' "$f" &&
	ok "gnome-session takes the hidden entry in the atoll session" || fail "the atoll session takes ${f:-nothing}"
v=$(cfg vibeos)
f=$(first "$v")
[ "$f" = "$t/etc/xdg/autostart/$name" ] && ok "VibeOS's session takes Vibe's own entry ($v)" ||
	fail "VibeOS's session takes ${f:-nothing} ($v)"
[ $FAILS = 0 ] || { echo "$FAILS failed"; exit 1; }
