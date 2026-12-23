#!/bin/sh
# headset-output.sh [DEB]: a headset that connects takes the output, with a real PipeWire and WirePlumber of the test's
# own. The cards are made up (headset-output-card.c), their outputs are null sinks with the properties Bluetooth, USB and
# built-in ones have. Without DEB the files come from the tree. Not here: a real headset, a real call.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
FAILS=0
ok() { echo "  ok: $*"; }
fail() { echo "  FAIL: $*"; FAILS=$((FAILS + 1)); }
t=$(mktemp -d)
pids=
trap 'kill $pids 2> /dev/null || true; rm -rf "$t"' EXIT

s=$t/deb/usr/share/wireplumber
if [ $# = 1 ]; then
	dpkg-deb -x "$1" "$t/deb"
else
	mkdir -p "$s/wireplumber.conf.d" "$s/scripts/atoll"
	cp "$here/../session/62-atoll-headset-output.conf" "$s/wireplumber.conf.d/"
	cp "$here/../session/headset-output.lua" "$s/scripts/atoll/"
fi
# shellcheck disable=SC2046
cc -Wall -o "$t/card" "$here/headset-output-card.c" $(pkg-config --cflags --libs libpipewire-0.3)

mkdir -m 700 "$t/run"
export XDG_RUNTIME_DIR="$t/run" XDG_STATE_HOME="$t/state" XDG_CONFIG_HOME="$t/config" HOME="$t"
export XDG_DATA_DIRS="$t/deb/usr/share:/usr/share" WIREPLUMBER_DEBUG=2,s-atoll-headset-output:3
export DBUS_SESSION_BUS_ADDRESS="unix:path=$t/run/bus"
unset PIPEWIRE_REMOTE PULSE_SERVER || true
dbus-daemon --session --nofork --address="$DBUS_SESSION_BUS_ADDRESS" 2> /dev/null & pids="$pids $!"
pipewire > "$t/pipewire.log" 2>&1 & pids="$pids $!"
i=0; while ! pw-cli info 0 > /dev/null 2>&1 && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done

# id KIND NAME: the object with this name, nothing without one
id() { pw-dump | python3 -Ic 'import json, sys
for o in json.load(sys.stdin):
    p = (o.get("info") or {}).get("props") or {}
    if o["type"].endswith(sys.argv[1]) and p.get(sys.argv[1].lower() + ".name") == sys.argv[2]: print(o["id"]); break' "$1" "$2"; }
# card FD NAME PROPERTY...: a card that lives as long as the file descriptor; the jack's state is written into it
cards=0
card() {
	fd=$1 name=$2 cards=$((cards + 1)); shift 2
	mkfifo "$t/fifo.$cards"
	"$t/card" device.name="$name" "$@" < "$t/fifo.$cards" 2>> "$t/card.log" 5>&- 6>&- 7>&- & pids="$pids $!"
	eval "exec $fd> '$t/fifo.$cards'"
	i=0; while [ -z "$(id Device "$name")" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
	[ -n "$(id Device "$name")" ] || fail "no card $name: $(cat "$t/card.log")"
}
# node CARD NAME CLASS [PROPERTY...]: an output or microphone of the card
node() {
	c=$(id Device "$1") n=$2 m=$3; shift 3
	pw-cli create-node adapter "{ factory.name=support.null-audio-sink node.name=$n media.class=$m device.id=$c object.linger=true $* }" > /dev/null
}
gone() { pw-cli destroy "$(id Node "$1")" > /dev/null; }
default() { pw-metadata 0 "default.audio.$1" 2> /dev/null | sed -n 's/.*"name": *"\([^"]*\)".*/\1/p'; }
by_hand() { pw-metadata 0 default.configured.audio.sink "{ \"name\": \"$1\" }" Spa:String:JSON > /dev/null; }
# is WHAT NAME: the output within three seconds, and still after another half
is() {
	i=0; while [ "$(default sink)" != "$2" ] && [ $i -lt 30 ]; do sleep 0.1; i=$((i + 1)); done
	sleep 0.5; o=$(default sink)
	if [ "$o" = "$2" ]; then ok "$1: $o"; else fail "$1: '$o', not '$2'"; fi
}
connect() { card 6 bluez_card.H device.api=bluez5; music; }
music() { node bluez_card.H headset Audio/Sink priority.session=1010 api.bluez5.profile=a2dp-sink; }
speaker() { node phone speaker Audio/Sink priority.session=1000 card.profile.device=0; }

echo "the output of a headset that connects"
card 5 phone device.api=alsa device.bus=platform; speaker
node phone mic Audio/Source/Virtual priority.session=2000
node phone headphones Audio/Sink priority.session=900 card.profile.device=1
echo yes >&5
card 7 usb_there device.api=alsa device.bus=usb
begun=$(date +%s)
wireplumber > "$t/wireplumber.log" 2>&1 & pids="$pids $!"
is "the speaker alone" speaker
by_hand speaker
node usb_there usb_there_out Audio/Sink priority.session=1100
is "a USB device that was there at the start does not take it" speaker
gone usb_there_out; exec 7>&-
echo yes >&5
is "neither do headphones that were in the jack at the start" speaker
gone headphones; echo no >&5

card 6 bluez_card.H device.api=bluez5
node bluez_card.H headset_mic Audio/Source/Virtual priority.session=100; sleep 0.5; music
is "Bluetooth, although the speaker was chosen by hand" headset
if [ "$(default source)" = mic ]; then ok "its microphone is not the default one"; else fail "default source: $(default source)"; fi
gone headset; gone headset_mic; exec 6>&-
is "it leaves: the speaker is back" speaker
connect
is "it connects again" headset

by_hand speaker
is "chosen by hand while it is connected" speaker
gone headset; sleep 0.3; music
is "a change of its profile is no new connection" speaker
gone headset; exec 6>&-; sleep 0.3; connect
is "the next connection takes it again" headset

echo "a call"
gone speaker; node phone voice_earpiece Audio/Sink priority.session=1500 card.profile.device=0
is "the built-in card's new outputs are no headset" headset
# what GNOME Calls does (libcall-ui's WirePlumber handler): the loudspeaker for the call, then the one from before
gone voice_earpiece; node phone voice_Speaker Audio/Sink priority.session=1500 card.profile.device=0; by_hand voice_Speaker
is "the speaker button" voice_Speaker
gone voice_Speaker; speaker; by_hand headset
is "after the call" headset
gone headset; exec 6>&-
is "and without the headset" speaker

echo "USB and the jack"
while [ $(($(date +%s) - begun)) -lt 7 ]; do sleep 0.2; done
card 7 usb device.api=alsa device.bus=usb; node usb usb_out Audio/Sink priority.session=900
is "a USB headset" usb_out
gone usb_out; exec 7>&-
is "it leaves" speaker
node phone headphones Audio/Sink priority.session=900 card.profile.device=1
is "a jack with nothing in it" speaker
echo yes >&5
is "headphones plugged in" headphones
by_hand speaker; echo yes >&5
is "chosen by hand meanwhile" speaker
gone headphones; echo no >&5; sleep 0.3; echo yes >&5; sleep 0.3
node phone headphones Audio/Sink priority.session=900 card.profile.device=1
is "plugged in, and their output comes later" headphones
echo no >&5
is "pulled out" speaker
gone headphones; sleep 0.5; echo yes >&5; sleep 0.3; echo no >&5; sleep 0.3
node phone headphones Audio/Sink priority.session=900 card.profile.device=1
is "pulled out before their output came" speaker

if grep -i "lua.*error\|headset-output.*fail" "$t/wireplumber.log"; then fail "WirePlumber complains"; fi
[ $FAILS = 0 ] || { echo "$FAILS failed"; grep -v "spa.bluez\|dbus" "$t/wireplumber.log" | tail -n 25; exit 1; }
echo "all passed"
