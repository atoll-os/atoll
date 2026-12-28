#!/bin/sh
# cellbroadcast.sh [SHELL]: a warning of the mobile network from ModemManager to the lock screen, with Debian's
# cellbroadcastd and the defaults atoll-phone gives it, shell-atoll/cellbroadcast.js in a headless GNOME Shell, and
# stand-ins for ModemManager (python-dbusmock's) and feedbackd. cellbroadcast.js (here) says what is checked;
# cellbroadcast-long.js reads long warnings, upright and on the side.
# Not checked here: a real modem, the network and the loudspeaker; role-volumes.sh plays the sound through feedbackd.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
FAILS=0
echo "$("$shell" --version), warnings of the mobile network:"
. "$here/headless-shell.sh"
CHASSIS=handset
shell_setup
mkdir -p "$t/share/applications"
cp "$pkg/phone/org.freedesktop.cbd.desktop" "$t/share/applications/"
cp /usr/share/glib-2.0/schemas/org.freedesktop.cbd.* "$pkg/phone/96_atoll-cell-broadcast.gschema.override" "$t/schemas/"
glib-compile-schemas --strict "$t/schemas"
mock() { gdbus call --address "unix:path=$t/run/system_bus" --dest org.freedesktop.ModemManager1 "$@"; }
DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/run/system_bus" python3 -m dbusmock --system --template modemmanager \
	> "$t/modem.log" 2>&1 &
mm=$!
i=0
until mock --object-path /org/freedesktop/ModemManager1 --method org.freedesktop.DBus.Mock.AddSimpleModem > /dev/null 2>&1; do
	i=$((i + 1))
	[ $i -lt 100 ] && kill -0 $mm 2> /dev/null || { echo "no stand-in for ModemManager: $(cat "$t/modem.log")" >&2; exit 1; }
	sleep 0.1
done
# a German network: the channels are the country's
mock --object-path /org/freedesktop/ModemManager1/Modems/8 --method org.freedesktop.DBus.Mock.UpdateProperties \
	org.freedesktop.ModemManager1.Modem.Modem3gpp "{'OperatorCode': <'26201'>}" > /dev/null
daemon="HOME=$t/home G_MESSAGES_DEBUG=all /usr/libexec/cellbroadcastd > $t/cbd.log 2>&1 &"
shell_run "$here/cellbroadcast.js" "$daemon"
shell_report
for SHELL_MONITOR in 360x780 780x360; do
	shell_run "$here/cellbroadcast-long.js" "$daemon"
	shell_report
done
kill $mm 2> /dev/null || true
grep 'SetChannels' "$t/modem.log" | tail -n 1 > "$t/channels"
for c in 919 4370 4371 4396; do
	if grep -q "$c" "$t/channels"; then echo "  PASS channel $c is set in the modem"; else echo "  FAIL channel $c: $(cat "$t/channels")"; FAILS=$((FAILS + 1)); fi
done
[ $FAILS -eq 0 ] || tail -n 30 "$t/cbd.log"
[ $FAILS -eq 0 ] && echo "all ok" || echo "$FAILS failed"
exit $FAILS
