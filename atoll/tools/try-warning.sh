#!/bin/sh
# try-warning.sh [CHANNEL [SECONDS]]: a made-up warning of the mobile network on a phone, after SECONDS (10: time to lock
# it). Run it as the phone's user, over ssh too. The real cellbroadcastd gets it from a stand-in for ModemManager on a
# bus of its own, so the real ModemManager, calls and mobile data are not touched; the shell, the settings and the sound
# are the real ones. A real warning that comes while this runs is not shown. Needs python3-dbusmock.
# CHANNEL: 4370 Emergency Alert (default), 4371 Extreme Danger, 4373 Severe Danger, 4396 Safety Information,
# 4379 Child Abduction, 4380 Test Alert (not shown, unless switched on)
set -eu
channel=${1:-4370} seconds=${2:-10}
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
echo "channel $channel in $seconds s"
sleep "$seconds"
gdbus call --address "$bus" --dest org.freedesktop.ModemManager1 --object-path /org/freedesktop/ModemManager1 \
	--method org.freedesktop.DBus.Mock.AddCbm 2 "$channel" "Made-up warning, channel $channel. There is no danger." > /dev/null
echo "sent; the stand-in ends in 15 s, the warning stays"
sleep 15
