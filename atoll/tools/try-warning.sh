#!/bin/sh
# try-warning.sh [CHANNEL [SECONDS [TEXT]]]: a made-up warning of the mobile network on a phone, after SECONDS (10: time to
# lock it). Run it as the phone's user, over ssh too. The real cellbroadcastd gets it from a stand-in for ModemManager on a
# bus of its own, so the real ModemManager, calls and mobile data are not touched; the shell, the settings and the sound
# are the real ones. A real warning that comes while this runs is not shown. Needs python3-dbusmock.
# CHANNEL: 4370 Emergency Alert (default), 4371 Extreme Danger, 4373 Severe Danger, 4396 Safety Information,
# 4379 Child Abduction, 4380 Test Alert (not shown, unless switched on)
set -eu
channel=${1:-4370} seconds=${2:-10} text=${3:-Made-up warning, channel ${1:-4370}. There is no danger.}
python3 -c 'import dbusmock' 2> /dev/null || { echo "needs python3-dbusmock: sudo apt install python3-dbusmock" >&2; exit 1; }
t=$(mktemp -d)
bus=unix:path=$t/bus
daemon='' modem='' cbd=''
cleanup() {
	trap - EXIT INT TERM
	for p in $cbd $modem $daemon; do kill "$p" 2> /dev/null || true; done
	rm -rf "$t"
	systemctl --user start cellbroadcastd.service
}
trap cleanup EXIT
trap 'exit 1' INT TERM
until_() {
	i=0
	until "$@" > /dev/null 2>&1; do
		i=$((i + 1))
		[ $i -lt 100 ] || { echo "timed out: $*" >&2; cat "$t"/*.log >&2; exit 1; }
		sleep 0.1
	done
}
dbus-daemon --session --address="$bus" --nofork --nopidfile > "$t/bus.log" 2>&1 & daemon=$!
until_ test -S "$t/bus"
DBUS_SYSTEM_BUS_ADDRESS=$bus python3 -m dbusmock --system --template modemmanager > "$t/modem.log" 2>&1 & modem=$!
until_ gdbus call --address "$bus" --dest org.freedesktop.ModemManager1 --object-path /org/freedesktop/ModemManager1 \
	--method org.freedesktop.DBus.Mock.AddSimpleModem
gdbus call --address "$bus" --dest org.freedesktop.ModemManager1 --object-path /org/freedesktop/ModemManager1/Modems/8 \
	--method org.freedesktop.DBus.Mock.UpdateProperties org.freedesktop.ModemManager1.Modem.Modem3gpp \
	"{'OperatorCode': <'26201'>}" > /dev/null
systemctl --user stop cellbroadcastd.service
DBUS_SYSTEM_BUS_ADDRESS=$bus G_MESSAGES_DEBUG=all /usr/libexec/cellbroadcastd > "$t/cbd.log" 2>&1 & cbd=$!
until_ grep -q SetChannels "$t/modem.log"
# what would keep it from being heard. atoll-phone's sound policy does not let the alarm be muted or below 30 %
alarm=input.loopback.sink.role.alarm
if command -v pactl > /dev/null && level=$(LC_ALL=C pactl get-sink-volume $alarm 2> /dev/null); then
	level=$(echo "$level" | sed -n 's/^Volume:[^/]*\/ *\([0-9]*\)%.*/\1/p')
	case $(LC_ALL=C pactl get-sink-mute $alarm) in *yes) muted=' and muted' ;; *) muted='' ;; esac
	if [ -n "$muted" ] || [ "${level:-100}" -lt 30 ]; then
		echo "WARNING: the alarm volume is at $level %$muted: alarms and warnings may not be heard" >&2
	fi
	LC_ALL=C pactl get-sink-volume input.loopback.sink.role.emergency > /dev/null 2>&1 ||
		echo "WARNING: no volume of their own for the highest warnings (an older atoll-phone?): they are as loud as an alarm" >&2
fi
echo "channel $channel in $seconds s"
sleep "$seconds"
# python-dbusmock's own AddCbm gives every message the code 0, and cellbroadcastd drops a second one with the same channel,
# code and text as a repetition, also in the next run: it keeps them
python3 - "$bus" "$channel" "$text" << 'EOF'
import sys, time, dbus
MM = 'org.freedesktop.ModemManager1'
BROADCAST = MM + '.Modem.CellBroadcast'
bus = dbus.bus.BusConnection(sys.argv[1])
mock = lambda path: dbus.Interface(bus.get_object(MM, path), 'org.freedesktop.DBus.Mock')
cbm = dbus.ObjectPath('/org/freedesktop/ModemManager1/Cbm/1')
mock('/org/freedesktop/ModemManager1').AddObject(cbm, MM + '.Cbm', dbus.Dictionary({
    'State': dbus.UInt32(2), 'Channel': dbus.UInt32(int(sys.argv[2])), 'Text': sys.argv[3],
    'MessageCode': dbus.UInt32(int(time.time()) % 65536), 'Update': dbus.UInt32(0)}, signature='sv'),
    dbus.Array([], signature='(ssss)'))
modem = mock('/org/freedesktop/ModemManager1/Modems/8')
modem.UpdateProperties(BROADCAST, {'CellBroadcasts': dbus.Array([cbm], signature='o')})
modem.EmitSignal(BROADCAST, 'Added', 'o', [cbm])
EOF
echo "sent; the warning stays"
sleep 3
