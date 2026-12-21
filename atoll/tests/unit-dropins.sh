#!/bin/sh
# Atoll's drop-ins for units of other packages, as systemd merges them: vibeos-wakeup.service runs atoll-wakeup and
# nothing else, and the three desktop portals restart after a failure. The units here are stand-ins with the lines the
# drop-ins change. Not checked: a portal restarted in a running session.
#
# unit-dropins.sh SESSION.deb WAKEUP.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
dpkg-deb -x "$1" "$t"
dpkg-deb -x "$2" "$t"

# last DIR UNIT KEY: the key's last value after the merge; a list's values since it was last emptied
last() {
	cat "$t/usr/lib/systemd/$1/$2.service" "$t/usr/lib/systemd/$1/$2.service.d/"*.conf |
		awk -F= -v k="$3" '$1 == k { v = $2 == "" ? "" : v (v == "" ? "" : " ") $2; l = $2 } END { print k == "ExecStart" ? v : l }'
}

echo "drop-ins for other packages' units"
mkdir -p "$t/usr/lib/systemd/system" "$t/usr/lib/systemd/user"
printf '[Service]\nExecStart=/usr/sbin/vibeos-wakeup\n' > "$t/usr/lib/systemd/system/vibeos-wakeup.service"
v=$(last system vibeos-wakeup ExecStart)
if [ "$v" = /usr/libexec/atoll-wakeup ]; then ok "vibeos-wakeup.service runs $v alone"; else fail "vibeos-wakeup.service runs: $v"; fi
if [ -x "$t$v" ]; then ok "$v is in atoll-wakeup"; else fail "no executable $v"; fi
for u in xdg-desktop-portal xdg-desktop-portal-gnome xdg-desktop-portal-gtk; do
	printf '[Service]\nType=dbus\nBusName=x.y\nExecStart=/bin/true\n' > "$t/usr/lib/systemd/user/$u.service"
	v="$(last user $u Restart) $(last user $u TimeoutStartSec)"
	if [ "$v" = "on-failure 20" ]; then ok "$u restarts on failure, a start ends after 20 s"; else fail "$u: $v"; fi
	if m=$(systemd-analyze --user --man=no verify "$t/usr/lib/systemd/user/$u.service" 2>&1 | grep -F "$t"); then fail "$u: $m"; else ok "$u: systemd reads the drop-in without a complaint"; fi
done
# atoll-session is for every architecture; vibeos-daemons, which atoll-wakeup needs, is there for arm64 alone
if dpkg-deb -f "$1" Depends | grep -qw atoll-wakeup; then fail "atoll-session depends on atoll-wakeup: not installable on a computer"; else ok "atoll-session does not depend on atoll-wakeup"; fi
if dpkg-deb -f "$1" Recommends | grep -qw atoll-wakeup; then ok "it recommends atoll-wakeup"; else fail "atoll-session does not recommend atoll-wakeup"; fi
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
