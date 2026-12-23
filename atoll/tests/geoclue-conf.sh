#!/bin/sh
# geoclue-conf.sh LOCATION.deb: where a position may come from, as the real GeoClue reads the files: the package's alone,
# over VibeOS's, under a phone's 90-vibeos-gnss.conf, and with the one line for Wi-Fi turned over. Then the units as
# systemd reads them. Not checked: a position.
#
# Installs geoclue-2.0 and writes to /etc/geoclue: for a throwaway container only (ATOLL_TEST_THROWAWAY=1), as root.
set -eu
[ "${ATOLL_TEST_THROWAWAY:-}" = 1 ] && [ "$(id -u)" = 0 ] || { echo "only in a throwaway container, as root, with ATOLL_TEST_THROWAWAY=1" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
bus=
trap 'kill $bus 2> /dev/null || true; rm -rf "${t:?}"' EXIT
[ -x /usr/libexec/geoclue ] || apt-get install -y -qq --no-install-recommends geoclue-2.0 > /dev/null
dpkg-deb -x "$1" "$t/deb"
ours=$t/deb/etc/geoclue/conf.d/60-atoll-location.conf
vibeos=$here/../../session/geoclue/50-vibeos-location.conf
mkdir -p /etc/geoclue/conf.d
cat > "$t/bus.conf" <<X
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig><type>system</type><listen>unix:path=$t/socket</listen>
<policy context="default"><allow send_destination="*"/><allow receive_sender="*"/><allow own="*"/></policy>
</busconfig>
X
dbus-daemon --config-file="$t/bus.conf" --nofork 2> /dev/null & bus=$!
i=0; while [ ! -S "$t/socket" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i + 1)); done

# sources NAME FILE...: GeoClue's own list of its sources with these files in conf.d, in $t/NAME
sources() {
	name=$1; shift
	for f in 50-vibeos-location 60-atoll-location 90-vibeos-gnss; do rm -f "/etc/geoclue/conf.d/$f.conf"; done
	cp "$@" /etc/geoclue/conf.d/
	DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/socket" G_MESSAGES_DEBUG=all timeout 20 /usr/libexec/geoclue -t 1 > "$t/log" 2>&1 || true
	sed -n 's/^.*DEBUG: [0-9:.]*[[:space:]]*//; /source: /p; /WiFi /p; /NMEA socket/p' "$t/log" | sort -u > "$t/$name"
	[ -s "$t/$name" ] || { echo "GeoClue did not list its sources:" >&2; tail -20 "$t/log" >&2; exit 1; }
}
on() { sed -n 's/^\(.*\) source: enabled$/\1/p' "$t/$1" | paste -sd, -; }

sources alone "$ours"
[ "$(on alone)" = "Modem GPS" ] && ok "the package alone: GPS and nothing else" || fail "the package alone: $(on alone)"
sources vibeos "$vibeos" "$ours"
cmp -s "$t/alone" "$t/vibeos" && ok "over VibeOS's file the same" || fail "over VibeOS's: $(diff "$t/alone" "$t/vibeos")"
printf '[wifi]\nenable=true\n[modem-gps]\nenable=false\n' > "$t/50-vibeos-location.conf"
sources against "$t/50-vibeos-location.conf" "$ours"
cmp -s "$t/alone" "$t/against" && ok "it wins over VibeOS's, whatever that says" || fail "it does not win: $(diff "$t/alone" "$t/against")"
printf '[network-nmea]\nenable=true\nnmea-socket=/run/gnss.sock\n' > "$t/90-vibeos-gnss.conf"
sources gnss "$vibeos" "$ours" "$t/90-vibeos-gnss.conf"
[ "$(on gnss)" = "Modem GPS,Network NMEA" ] && ok "a phone's own GPS service (90-vibeos-gnss.conf) stays on" || fail "with 90-vibeos-gnss.conf: $(on gnss)"

awk '/^\[/ { s = $0 } s == "[wifi]" && $0 == "enable=false" { $0 = "enable=true"; n++ } { print } END { exit n != 1 }' "$ours" > "$t/60-atoll-location.conf" ||
	fail "not exactly one enable=false under [wifi]"
sources wifi "$vibeos" "$t/60-atoll-location.conf"
[ "$(on wifi)" = "Modem GPS,WiFi" ] && ok "one line turns Wi-Fi on, and nothing else" || fail "the line for Wi-Fi: $(on wifi)"
grep -q "WiFi submit data: disabled" "$t/wifi" && ok "nothing is submitted then either" || fail "submitting: $(grep submit "$t/wifi")"
grep -q "WiFi locate URL: https://api.beacondb.net/v1/geolocate" "$t/wifi" && ok "the service is BeaconDB's" || fail "the service: $(grep URL "$t/wifi")"

units=$t/deb/usr/lib/systemd/system
grep -qx "Wants=atoll-gnss-assist.service" "$units/geoclue.service.d/50-atoll.conf" && ok "geoclue.service starts atoll-gnss-assist" || fail "geoclue.service.d"
install -m 755 "$t/deb/usr/libexec/atoll-gnss-assist" /usr/libexec/
cp -r "$units"/* /usr/lib/systemd/system/
m=$(systemd-analyze --man=no verify geoclue.service atoll-gnss-assist.service 2>&1 | grep -F -e atoll -e geoclue || true)
[ -z "$m" ] && ok "systemd reads both units without a complaint" || fail "systemd: $m"
[ "$FAILS" = 0 ] || { echo "$FAILS failed"; exit 1; }
