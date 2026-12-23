#!/bin/sh
# atoll-wakeup.service and Atoll's drop-ins for units of other packages: vibeos-wakeup.service is skipped beside
# atoll-wakeup's and does not take its bus name, and the three desktop portals restart after a failure. The portals'
# units here are stand-ins with the lines the drop-ins change. Not checked: a portal restarted in a running session, and
# the installation, update and removal on a running systemd.
#
# unit-dropins.sh SESSION.deb WAKEUP.deb
set -eu

FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
dpkg-deb -x "$1" "$t"
dpkg-deb -x "$2" "$t"

# last UNIT KEY: a user unit's value of KEY with its drop-ins, the last one
last() {
	cat "$t/usr/lib/systemd/user/$1.service" "$t/usr/lib/systemd/user/$1.service.d/"*.conf |
		awk -F= -v k="$2" '$1 == k { l = $2 } END { print l }'
}

echo "drop-ins for other packages' units"
mkdir -p "$t/usr/lib/systemd/system" "$t/usr/lib/systemd/user"
# atoll-wakeup.service beside vibeos-daemons' service for the same bus name
sys=$t/usr/lib/systemd/system
key() { awk -F= -v k="$2" '$1 == k { print substr($0, length(k) + 2) }' "$1"; }
v=$(key "$sys/atoll-wakeup.service" ExecStart)
if [ "$v" = /usr/libexec/atoll-wakeup ] && [ -x "$t$v" ]; then ok "atoll-wakeup.service runs $v, which is in the package"; else fail "atoll-wakeup.service runs: $v"; fi
v=$(key "$sys/atoll-wakeup.service" BusName)
if [ "$v" = vibeos.Wakeup ]; then ok "it has the bus name the apps call, $v"; else fail "atoll-wakeup.service has the bus name: $v"; fi
if grep -q '<allow own="vibeos.Wakeup"/>' "$t/usr/share/dbus-1/system.d/atoll-wakeup.conf" &&
	grep -q '<allow send_destination="vibeos.Wakeup"/>' "$t/usr/share/dbus-1/system.d/atoll-wakeup.conf"; then
	ok "and a bus policy of its own"; else fail "no bus policy for vibeos.Wakeup in atoll-wakeup"; fi
dpkg-deb -e "$2" "$t/DEBIAN"
if grep -q "deb-systemd-helper enable 'atoll-wakeup.service'" "$t/DEBIAN/postinst"; then ok "it is enabled at the installation"; else fail "the postinst does not enable atoll-wakeup.service"; fi
stop=$(grep -n 'deb-systemd-invoke stop vibeos-wakeup.service' "$t/DEBIAN/postinst" | cut -d: -f1)
start=$(grep -n "deb-systemd-invoke .*'atoll-wakeup.service'" "$t/DEBIAN/postinst" | cut -d: -f1)
if [ -n "$stop" ] && [ -n "$start" ] && [ "$stop" -lt "$start" ]; then ok "after VibeOS's running service was stopped"; else fail "the postinst does not stop vibeos-wakeup.service before it starts ours"; fi
# VibeOS's own unit, as vibeos-daemons installs it
sed 's,/usr/local/sbin/,/usr/sbin/,' "$here/../../session/vibeos-wakeup.service" > "$sys/vibeos-wakeup.service"
v=$(key "$sys/vibeos-wakeup.service.d/50-atoll.conf" ConditionPathExists)
if [ "$v" = '!/usr/libexec/atoll-wakeup' ]; then ok "vibeos-wakeup.service is skipped while that program is there"; else fail "vibeos-wakeup.service has the condition: $v"; fi
# loads both: systemd refuses the second of two units with one BusName=
m=$(SYSTEMD_UNIT_PATH="$sys:/usr/lib/systemd/system" systemd-analyze --man=no verify "$sys/vibeos-wakeup.service" "$sys/atoll-wakeup.service" 2>&1 | grep -E 'same bus name|50-atoll|atoll-wakeup.service:[0-9]' || true)
if [ -z "$m" ]; then ok "systemd loads both units side by side"; else fail "$m"; fi
if dpkg-deb -f "$2" Depends | grep -qw vibeos-daemons; then fail "atoll-wakeup depends on vibeos-daemons"; else ok "atoll-wakeup does not depend on vibeos-daemons"; fi

for u in xdg-desktop-portal xdg-desktop-portal-gnome xdg-desktop-portal-gtk; do
	printf '[Service]\nType=dbus\nBusName=x.y\nExecStart=/bin/true\n' > "$t/usr/lib/systemd/user/$u.service"
	v="$(last $u Restart) $(last $u TimeoutStartSec)"
	if [ "$v" = "on-failure 20" ]; then ok "$u restarts on failure, a start ends after 20 s"; else fail "$u: $v"; fi
	if m=$(systemd-analyze --user --man=no verify "$t/usr/lib/systemd/user/$u.service" 2>&1 | grep -F "$t"); then fail "$u: $m"; else ok "$u: systemd reads the drop-in without a complaint"; fi
done
# a recommendation: the session runs without it, and up to Atoll 0.1.31 atoll-wakeup could be installed on arm64 only
if dpkg-deb -f "$1" Depends | grep -qw atoll-wakeup; then fail "atoll-session depends on atoll-wakeup"; else ok "atoll-session does not depend on atoll-wakeup"; fi
if dpkg-deb -f "$1" Recommends | grep -qw atoll-wakeup; then ok "it recommends atoll-wakeup"; else fail "atoll-session does not recommend atoll-wakeup"; fi
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
