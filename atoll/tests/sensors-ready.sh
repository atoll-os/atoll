#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# atoll-sensors-ready: iio-sensor-proxy starts once the DSP's sensors answer, and at once where there is nothing to wait
# for; and a proximity sensor that is not the DSP's is there meanwhile, also through a call. With a made-up libssc.so.2
# that answers from a list, and a made-up systemctl and busctl. Needs cc and python3, no root.
#
# sensors-ready.sh [DIR|PKG.deb]  the files in DIR (system/ next to tests/ by default), or as the .deb installs them
set -eu

here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }

src=${1:-$here/../system}
t=$(mktemp -d)
trap 'rm -rf "${t:?}"' EXIT
mkdir "$t/root" "$t/lib" "$t/bin" "$t/dev" "$t/no-dsp"
case $src in
*.deb) dpkg-deb -x "$src" "$t/root" ;;
*)
	install -D -m 755 "$src/atoll-sensors-ready" "$t/root/usr/libexec/atoll-sensors-ready"
	install -D -m 644 "$src/atoll-iio-sensor-proxy-early.service" "$t/root/usr/lib/systemd/system/atoll-iio-sensor-proxy-early.service"
	install -D -m 644 "$src/iio-sensor-proxy-ready.conf" "$t/root/usr/lib/systemd/system/iio-sensor-proxy.service.d/50-atoll.conf"
	;;
esac
helper=$t/root/usr/libexec/atoll-sensors-ready
dropin=$t/root/usr/lib/systemd/system/iio-sensor-proxy.service.d/50-atoll.conf
: >"$t/dev/fastrpc-adsp"

# libssc: the nth question for a sensor gets the nth line of $STUB/SENSOR, and the last line from then on
cat >"$t/ssc.c" <<'C'
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
static void *answer (const char *kind, void **error)
{
	char path[4096], line[32] = "", last[32] = "";
	int n = 1, c;
	FILE *f;
	snprintf (path, sizeof path, "%s/asked", getenv ("STUB"));
	if ((f = fopen (path, "r"))) {
		while (fgets (line, sizeof line, f))
			if (!strncmp (line, kind, strlen (kind))) n++;
		fclose (f);
	}
	f = fopen (path, "a");
	fprintf (f, "%s\n", kind);
	fclose (f);
	snprintf (path, sizeof path, "%s/%s", getenv ("STUB"), kind);
	f = fopen (path, "r");
	for (c = 0; c < n && fgets (line, sizeof line, f); c++) strcpy (last, line);
	fclose (f);
	if (!strcmp (last, "found\n")) return "a sensor";
	if (!strcmp (last, "silent\n")) for (;;) pause ();
	if (!strcmp (last, "error\n")) *error = "an error";
	return NULL;
}
void *ssc_sensor_accelerometer_new_sync (void *c, void **e) { return answer ("accelerometer", e); }
void *ssc_sensor_proximity_new_sync (void *c, void **e) { return answer ("proximity", e); }
void *ssc_sensor_light_new_sync (void *c, void **e) { return answer ("light", e); }
void *ssc_sensor_magnetometer_new_sync (void *c, void **e) { return answer ("magnetometer", e); }
#ifndef NO_COMPASS
void *ssc_sensor_compass_new_sync (void *c, void **e) { return answer ("compass", e); }
#endif
C
cc -shared -fPIC -o "$t/lib/libssc.so.2" "$t/ssc.c"
# hexagonrpcd runs for as many questions as $STUB/runs says, ModemManager where $STUB/calls is; what is started and stopped
# is noted in $STUB/units
cat >"$t/bin/systemctl" <<'S'
#!/bin/sh
case $* in
"start atoll-iio-sensor-proxy-early.service" | "stop atoll-iio-sensor-proxy-early.service")
	echo "$1" >>"$STUB/units"
	exit 0
	;;
"is-active --quiet ModemManager.service") [ -e "$STUB/calls" ] || exit 3; exit 0 ;;
"is-active --quiet hexagonrpcd.service") ;;
*) exit 9 ;;
esac
n=$(cat "$STUB/runs")
[ "$n" -gt 0 ] || exit 3
echo $((n - 1)) >"$STUB/runs"
S
# the nth look at the one call finds the nth line of $STUB/calls, and the last from then on: its state, "none" for no call,
# "busy" for a ModemManager that does not answer
cat >"$t/bin/busctl" <<'S'
#!/bin/sh
state=$(head -n 1 "$STUB/calls")
case $* in
*GetManagedObjects)
	echo look >>"$STUB/looks"
	[ "$(wc -l <"$STUB/looks")" = 1 ] || [ "$(wc -l <"$STUB/calls")" = 1 ] || sed -i 1d "$STUB/calls"
	state=$(head -n 1 "$STUB/calls")
	[ "$state" != busy ] || exit 1
	call='"/org/freedesktop/ModemManager1/Call/3"'
	[ "$state" != none ] || call=
	echo '{"type":"a{oa{sa{sv}}}","data":[{"/org/freedesktop/ModemManager1/Modem/0":{"org.freedesktop.ModemManager1.Modem.Voice":{"Calls":{"type":"ao","data":['"$call"']}}}}]}'
	;;
*"get-property org.freedesktop.ModemManager1 /org/freedesktop/ModemManager1/Call/3 org.freedesktop.ModemManager1.Call State")
	echo '{"type":"i","data":'"$state"'}'
	;;
*) exit 9 ;;
esac
S
chmod 755 "$t/bin/systemctl" "$t/bin/busctl"

# sensors ACCELEROMETER PROXIMITY LIGHT [MAGNETOMETER COMPASS]  their answers in order, with commas
sensors() {
	STUB=$t/stub
	export STUB
	rm -rf "${t:?}/stub"
	mkdir "$STUB"
	: >"$STUB/asked"
	echo 1000 >"$STUB/runs"
	echo "$1" | tr , '\n' >"$STUB/accelerometer"
	echo "$2" | tr , '\n' >"$STUB/proximity"
	echo "$3" | tr , '\n' >"$STUB/light"
	echo "${4:-none}" | tr , '\n' >"$STUB/magnetometer"
	echo "${5:-none}" | tr , '\n' >"$STUB/compass"
}
dev=$t/dev
lib=$t/lib
iio=$t/iio
mkdir -p "$iio/iio:device0"
calls() { printf '%s\n' "$@" >"$STUB/calls"; }
units() { cat "$STUB/units" 2>/dev/null | tr '\n' ' '; }
run() { # [OPTION...]
	rc=0
	from=$(date +%s%N)
	# 20 s: far over every limit below
	PATH=$t/bin:$PATH LD_LIBRARY_PATH=$lib timeout 20 "$helper" --dev "$dev" --iio "$iio" "$@" >"$t/log" 2>&1 || rc=$?
	ms=$((($(date +%s%N) - from) / 1000000))
}
asked() { grep -c "^$1" "$STUB/asked" || true; }
is() { # WHAT LOG
	if [ $rc = 0 ] && grep -q "$2" "$t/log"; then ok "$1 ($ms ms)"; else fail "$1: rc $rc, $ms ms, $(cat "$t/log")"; fi
}

echo "A: the sensors come late"
sensors found found found
run
is "all there: no waiting" 'answers.*: accelerometer, proximity, light$'
[ "$(asked compass)" = 0 ] || fail "asked for a compass without a magnetometer"
[ "$(wc -l <"$STUB/asked")" = 4 ] || fail "asked more than once each"
sensors error,error,found found found
run
is "no sensor core at first: asked again until there is one" 'answers.*: accelerometer, proximity, light$'
[ "$(asked accelerometer)" = 3 ] || fail "asked $(asked accelerometer) times, not 3"
sensors silent,found found found
run --answer 1
is "a sensor core that never answers a question is asked again" 'answers.*: accelerometer, proximity, light$'
sensors found none,none,found found
run
is "one sensor later than the others is waited for" 'answers.*: accelerometer, proximity, light$'

echo "B: never longer than the limit"
sensors error error error
run --limit 2
is "no sensor core: iio-sensor-proxy starts all the same" 'has not answered.*starts without it'
[ $ms -ge 2000 ] || fail "gave up before the limit"
sensors silent silent silent
run --limit 2
is "a silent one too" 'has not answered.*starts without it'
[ $ms -lt 6000 ] || fail "$ms ms with a limit of 2 s"
sensors none found found
run --grace 1
is "a phone without an accelerometer waits a moment, not to the limit" 'proximity, light; not there: accelerometer$'
[ $ms -lt 6000 ] || fail "$ms ms with a moment of 1 s"

echo "C: the compass"
sensors found found found found none,error,found
run
is "a compass later than its magnetometer is waited for" 'answers.*: accelerometer, proximity, light, compass$'
[ "$(asked compass)" = 3 ] || fail "asked for it $(asked compass) times, not 3"
sensors found found found found none
run --grace 2
is "a magnetometer without a compass waits a moment, not to the limit" 'accelerometer, proximity, light; not there: compass$'
[ $ms -lt 7000 ] || fail "$ms ms with a moment of 2 s"
sensors found found found found silent
run --grace 1 --answer 1
is "nor for a compass that never answers" 'accelerometer, proximity, light; not there: compass$'
[ $ms -lt 6000 ] || fail "$ms ms with a moment of 1 s"
sensors none found found found found
run --grace 1
is "asked for also when another one is missing to the end" 'proximity, light, compass; not there: accelerometer$'
sensors found found found found none
echo 4 >"$STUB/runs"
run
is "hexagonrpcd ends meanwhile: no more waiting" 'not there: compass$'
[ $ms -lt 4000 ] || fail "$ms ms after hexagonrpcd ended"
sensors found found found found found
mkdir "$t/old"
cc -shared -fPIC -DNO_COMPASS -o "$t/old/libssc.so.2" "$t/ssc.c"
lib=$t/old
run
is "a libssc that knows none: at once" 'accelerometer, proximity, light; not there: compass$'
[ $ms -lt 3000 ] || fail "$ms ms"
lib=$t/lib

echo "D: a proximity sensor that is not the DSP's"
sensors found found found
calls 4
run
is "the 6T has none: not even a call is waited for" 'answers.*: accelerometer, proximity, light$'
[ -z "$(units)" ] || fail "started or stopped: $(units)"
[ $ms -lt 3000 ] || fail "$ms ms"
: >"$iio/iio:device0/in_proximity_raw"
sensors error,error,found none found
run
is "the core is not asked for one, nor waited for" 'answers.*: accelerometer, light$'
[ "$(asked proximity)" = 0 ] || fail "asked for it"
[ "$(units)" = "start stop " ] || fail "the early service: $(units)"
[ $ms -lt 4000 ] || fail "$ms ms"
sensors found none found
calls 3 4 5 7
run --pause 0.2
is "a call that rings, is on and held is waited for" 'a call is on'
[ "$(wc -l <"$STUB/looks")" = 4 ] || fail "looked $(wc -l <"$STUB/looks") times, not 4"
[ "$(units)" = "start stop " ] || fail "the early service: $(units)"
sensors found none found
calls busy busy none
run --pause 0.2
is "a ModemManager that does not answer may have one" 'a call is on'
[ "$(wc -l <"$STUB/looks")" = 3 ] || fail "looked $(wc -l <"$STUB/looks") times, not 3"
for state in none 0 7; do
	sensors found none found
	calls $state
	run
	if [ $rc = 0 ] && ! grep -q 'a call is on' "$t/log" && [ $ms -lt 3000 ]; then ok "state $state: no call"; else fail "state $state: $ms ms, $(cat "$t/log")"; fi
done
sensors error,error,error,error,error,error,found none found
run --limit 60
is "a core that comes late" 'answers.*: accelerometer, light$'
sensors error error error
rc=0
PATH=$t/bin:$PATH LD_LIBRARY_PATH=$lib timeout 4 "$helper" --dev "$dev" --iio "$iio" --limit 1 >"$t/log" 2>&1 || rc=$?
if [ $rc = 124 ] && [ "$(asked accelerometer)" -le 4 ]; then ok "no limit then, and asked less often"; else fail "limit: rc $rc, asked $(asked accelerometer) times, $(cat "$t/log")"; fi
sensors error error error
echo 0 >"$STUB/runs"
run
is "without hexagonrpcd at once" 'hexagonrpcd does not run'
[ "$(units)" = "stop " ] || fail "the early service: $(units)"
dev=$t/no-dsp
sensors found found found
run
if [ $rc = 0 ] && [ ! -s "$STUB/asked" ] && [ "$(units)" = "stop " ]; then ok "without the DSP at once"; else fail "no DSP: $(units), $(cat "$t/log")"; fi
dev=$t/dev
# systemd is told that it takes longer
python3 -I - "$t/notify" "$t/told" <<'P' &
import socket, sys
s = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)
s.bind(sys.argv[1])
s.settimeout(20)
open(sys.argv[2], 'wb').write(s.recv(100))
P
told=$!
until [ -S "$t/notify" ]; do sleep 0.1; done
sensors found none found
calls 4 7
NOTIFY_SOCKET=$t/notify
export NOTIFY_SOCKET
run --pause 0.2
unset NOTIFY_SOCKET
wait $told || true
if [ "$(cat "$t/told" 2>/dev/null)" = EXTEND_TIMEOUT_USEC=120000000 ]; then ok "systemd's limit moves while a call is on"; else fail "systemd is told: $(cat "$t/told" 2>/dev/null)"; fi
rm "$iio/iio:device0/in_proximity_raw"

echo "E: nothing to wait for"
sensors silent silent silent
dev=$t/no-dsp
run
if [ $rc = 0 ] && [ ! -s "$t/log" ] && [ ! -s "$STUB/asked" ]; then ok "a computer: at once ($ms ms)"; else fail "a computer: rc $rc, $(cat "$t/log")"; fi
dev=$t/dev
echo 0 >"$STUB/runs"
run
is "a phone without hexagonrpcd: at once" 'hexagonrpcd does not run'
[ ! -s "$STUB/asked" ] || fail "asked without hexagonrpcd"
sensors error error error
echo 2 >"$STUB/runs"
run
is "hexagonrpcd ends meanwhile: no more waiting" 'hexagonrpcd does not run'
sensors found found found
rm "$t/lib/libssc.so.2"
echo broken >"$t/lib/libssc.so.2"
run
is "no libssc that loads: at once" 'no libssc'

echo "F: the units"
has() { if grep -qxF -- "$1" "$dropin"; then ok "$1"; else fail "not in the drop-in: $1"; fi; }
has 'After=hexagonrpcd.service'
has 'ExecStartPre=-/usr/libexec/atoll-sensors-ready'
has 'TimeoutStartSec=2min'
has 'NotifyAccess=exec'
if grep -Eq '^(Requires|Requisite|BindsTo|PartOf|Wants)=' "$dropin"; then fail "more than an order"; else ok "an order, no requirement"; fi
dropin=$t/root/usr/lib/systemd/system/atoll-iio-sensor-proxy-early.service
has 'ExecStart=/usr/libexec/iio-sensor-proxy'
has 'RestrictAddressFamilies=AF_UNIX AF_NETLINK'
has 'PartOf=iio-sensor-proxy.service'
if grep -Eq '^(BusName|WantedBy)=|^Type=dbus' "$dropin"; then fail "the early service: a bus name or a start of its own"; else ok "no bus name in the early one, started by nobody else"; fi

[ "$FAILS" = 0 ] || { echo "sensors-ready.sh: $FAILS failed"; exit 1; }
echo "sensors-ready.sh: ok"
