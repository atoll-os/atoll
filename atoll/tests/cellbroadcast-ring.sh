#!/bin/sh
# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: The Atoll authors
#
# cellbroadcast-ring.sh [SHELL]: the screen while a warning of the mobile network is heard, in a headless GNOME Shell
# Mobile with the real cellbroadcastd, feedbackd (in its Silent mode), PipeWire and WirePlumber with atoll-phone's sound
# policy. cellbroadcast-ring.js says which cases. Stand-ins: ModemManager (python-dbusmock's), the sound card, and
# gsd-power, which turns the panel off after 15 s. Not checked: a phone.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
pkg=$here/..
shell=${1:-gnome-shell}
feedbackd=$(find /usr/libexec /usr/lib -name feedbackd -type f 2> /dev/null | head -n 1)
[ -n "$feedbackd" ] && command -v fbcli > /dev/null || { echo "cellbroadcast-ring.sh: no feedbackd here" >&2; exit 2; }
FAILS=0
echo "$("$shell" --version), the screen while a warning is heard:"
. "$here/headless-shell.sh"
. "$here/headless-sound.sh"
export CHASSIS=handset SHELL_MONITOR=360x780 SHELL_TIMEOUT=120
shell_setup
sound_setup with
# the sound's role; PipeWire reads it where a user's would be
mkdir -p "$t/config/pipewire/pipewire-pulse.conf.d"
cp "$pkg/phone/60-atoll-sound-roles.conf" "$t/config/pipewire/pipewire-pulse.conf.d/"
mkdir -p "$t/share/applications" "$t/share/sounds/freedesktop/stereo"
cp "$pkg/phone/org.freedesktop.cbd.desktop" "$t/share/applications/"
cp "$pkg/phone/cellbroadcast.oga" "$t/share/sounds/freedesktop/stereo/"
cp /usr/share/glib-2.0/schemas/org.freedesktop.cbd.* /usr/share/glib-2.0/schemas/org.sigxcpu.feedbackd.gschema.xml "$t/schemas/"
for f in "$pkg/phone/"*cell-broadcast.gschema.override "$pkg/phone/"*feedbackd.gschema.override; do cp "$f" "$t/schemas/"; done
glib-compile-schemas --strict "$t/schemas"
DBUS_SYSTEM_BUS_ADDRESS="unix:path=$t/run/system_bus" python3 -m dbusmock --system --template modemmanager \
	> "$t/modem.log" 2>&1 &
mm=$!
i=0
until gdbus call --address "unix:path=$t/run/system_bus" --dest org.freedesktop.ModemManager1 \
	--object-path /org/freedesktop/ModemManager1 --method org.freedesktop.DBus.Mock.AddSimpleModem > /dev/null 2>&1; do
	i=$((i + 1))
	[ $i -lt 100 ] && kill -0 $mm 2> /dev/null || { echo "no stand-in for ModemManager: $(cat "$t/modem.log")" >&2; exit 1; }
	sleep 0.1
done
shell_run "$here/cellbroadcast-ring.js" "$sound_start
$feedbackd > $t/feedbackd.log 2>&1 &
pactl set-sink-volume input.loopback.sink.role.alarm 4%; pactl set-sink-mute input.loopback.sink.role.alarm 1
sleep 1; fbcli -P silent > /dev/null 2>&1
HOME=$t/home /usr/libexec/cellbroadcastd > $t/cbd.log 2>&1 &"
shell_report
kill $mm 2> /dev/null || true
[ $FAILS -eq 0 ] && echo "all ok" || { tail -n 20 "$t/feedbackd.log"; echo "$FAILS failed"; }
exit $FAILS
