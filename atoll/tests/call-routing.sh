#!/bin/sh
# Origin: VibeOS's session/tests/call-routing.sh at 772f20d3 (https://github.com/pulpoff/vibeos), GPL-3.0-or-later.
# Changed: on the packages, with Atoll's headset-output.lua running, and beside VibeOS's own call routing.
#
# An app's call on the car (atoll-phone's call-routing.lua) in this machine's PipeWire and WirePlumber, on a bus and a
# runtime directory of their own, with no hardware: null nodes stand in for the phone's loudspeaker and microphone and
# for a car's sink and loopback source (as create-loopback-node.lua makes it) on a made-up card (headset-output-card.c),
# and silent pw-cat streams for the apps. Checked: which node each app's stream is linked to (a call on the car; the
# ring alone, a recording alone and a role-less app that plays and records stay as WirePlumber links them; Waydroid's
# play-and-record is a call; a call the app keeps on the phone; the car leaving and coming back in a call), that no
# target is written into the default metadata, which WirePlumber would remember, and the journal's lines.
# With atoll-session's headset-output.lua, which makes a headset that connects the default output: a car whose profile
# changes for the call, and the loudspeaker chosen by hand meanwhile.
# Then a web page's volume, and the priority of a Bluetooth microphone, through WirePlumber's own matcher.
# Not here: the profile switch itself (autoswitch), which needs a real device.
#
# call-routing.sh PHONE.deb SESSION.deb [beside]   beside: VibeOS's call routing is installed too, and must not act
set -u
for b in pipewire wireplumber wpexec pw-cli pw-cat pw-dump pw-metadata wpctl spa-json-dump python3 cc dbus-run-session; do
	command -v "$b" > /dev/null || { echo "call-routing.sh: no $b here" >&2; exit 2; }
done
# a session bus of its own (WirePlumber's D-Bus parts want one), the test itself run again inside it
if [ -z "${CALL_ROUTING_BUS:-}" ]; then
	CALL_ROUTING_BUS=1 exec dbus-run-session -- sh "$0" "$@"
fi
here=$(cd "$(dirname "$0")" && pwd)
vibeos=$here/../../session/wireplumber
beside=${3:-}
t=$(mktemp -d)
pids=
cleanup() {
	[ -n "${CALL_ROUTING_KEEP:-}" ] && pw-dump > "$t/pw-dump.json" 2> /dev/null
	for p in $pids; do kill "$p" 2> /dev/null; done
	for p in $pids; do wait "$p" 2> /dev/null; done
	# CALL_ROUTING_KEEP=DIR: the daemons' logs and the last graph kept there
	[ -n "${CALL_ROUTING_KEEP:-}" ] && cp "$t"/*.log "$t/pw-dump.json" "$CALL_ROUTING_KEEP/" 2> /dev/null
	rm -rf "$t"
}
trap cleanup EXIT
fail=0
mkdir -m 700 "$t/run" && mkdir -p "$t/config/wireplumber/wireplumber.conf.d" "$t/home" "$t/state"
dpkg-deb -x "$1" "$t/deb" && dpkg-deb -x "$2" "$t/deb" || exit 2
wp=$t/deb/usr/share/wireplumber
if [ -n "$beside" ]; then
	mkdir -p "$wp/scripts/vibeos"
	cp "$vibeos/"*.conf "$wp/wireplumber.conf.d/"
	cp "$vibeos/scripts/vibeos/"*.lua "$wp/scripts/vibeos/"
fi
# shellcheck disable=SC2046
cc -Wall -o "$t/card" "$here/headset-output-card.c" $(pkg-config --cflags --libs libpipewire-0.3) || exit 2
# no hardware to look for, and nothing stored from an earlier run
cat > "$t/config/wireplumber/wireplumber.conf.d/99-test.conf" << 'EOF'
wireplumber.profiles = {
  main = {
    monitor.alsa = disabled
    monitor.alsa-midi = disabled
    monitor.bluez = disabled
    monitor.bluez-midi = disabled
    monitor.v4l2 = disabled
    monitor.libcamera = disabled
  }
}
EOF
export HOME="$t/home" XDG_RUNTIME_DIR="$t/run" XDG_CONFIG_HOME="$t/config" XDG_DATA_HOME="$t/data" \
	XDG_STATE_HOME="$t/state" PIPEWIRE_RUNTIME_DIR="$t/run" XDG_DATA_DIRS="$t/deb/usr/share:/usr/share"
unset PIPEWIRE_REMOTE DISPLAY WAYLAND_DISPLAY
export WIREPLUMBER_DEBUG=2,s-atoll-headset-output:3
# GIO without gvfs (nothing of it is needed, and its daemon would start on the test's bus)
export GIO_USE_VFS=local

pipewire > "$t/pipewire.log" 2>&1 & pids="$pids $!"
for i in $(seq 50); do [ -S "$t/run/pipewire-0" ] && break; sleep 0.1; done
wireplumber > "$t/wireplumber.log" 2>&1 & pids="$pids $!"
for i in $(seq 100); do grep -q 'call-routing' "$t/wireplumber.log" 2> /dev/null && break
	pw-dump 2> /dev/null | grep -q '"metadata.name": "default"' && break; sleep 0.1; done
sleep 1

node() {	# NAME CLASS PROPS...: a null node that stays after pw-cli
	n=$1 c=$2; shift 2
	pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = $n media.class = $c
		audio.position = [ FL FR ] object.linger = true $* }" > /dev/null
}
gone() {	# NAME: the node away
	id=$(pw-dump 2> /dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    if ((o.get("info") or {}).get("props") or {}).get("node.name") == sys.argv[1]: print(o["id"])' "$1")
	[ -n "$id" ] && pw-cli destroy "$id" > /dev/null
}
node test-speaker Audio/Sink device.api = alsa priority.session = 1000 priority.driver = 1000 node.driver = true
node test-mic Audio/Source device.api = alsa priority.session = 2000 priority.driver = 2000
default() { pw-metadata 0 default.audio.sink 2> /dev/null | sed -n 's/.*"name": *"\([^"]*\)".*/\1/p'; }
by_hand() { pw-metadata 0 default.configured.audio.sink "{ \"name\": \"$1\" }" Spa:String:JSON > /dev/null; }
is_default() {	# NAME WHAT
	d=$(default)
	if [ "$d" = "$1" ]; then echo "ok: $2 (default output $d)"; else echo "FAIL: $2: the default output is $d, not $1"; fail=1; fi
}
# the car's card lives as long as the file descriptor 6; its sink, in the profile for music or for calls, has one name
cars=0
car_sink() {	# PROFILE PRIORITY
	node bluez_output.test.1 Audio/Sink device.api = bluez5 "device.id = $car" "priority.session = $2" "api.bluez5.profile = $1"
}
car_on() {
	cars=$((cars + 1))
	mkfifo "$t/fifo.$cars"
	"$t/card" device.name=bluez_card.test device.api=bluez5 < "$t/fifo.$cars" 2>> "$t/card.log" 6>&- & pids="$pids $!"
	exec 6> "$t/fifo.$cars"
	car=
	for i in $(seq 50); do
		car=$(pw-dump 2> /dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    if ((o.get("info") or {}).get("props") or {}).get("device.name") == "bluez_card.test": print(o["id"])')
		[ -n "$car" ] && break
		sleep 0.1
	done
	[ -n "$car" ] || { echo "FAIL: no card for the car: $(cat "$t/card.log")"; exit 1; }
	node bluez_input.test Audio/Source bluez5.loopback = true "device.id = $car" priority.session = 100
	car_sink a2dp-sink 1010
}
# the apps do not hold the descriptor (6>&- below), or the card would stay
car_off() {
	gone bluez_input.test; gone bluez_output.test.1; exec 6>&-
	for i in $(seq 50); do pw-dump 2> /dev/null | grep -q '"device.name": "bluez_card.test"' || return 0; sleep 0.1; done
	echo "FAIL: the car's card stays"; fail=1
}
sleep 0.5
by_hand test-speaker
car_on
sleep 1
is_default bluez_output.test.1 "the car connects and takes the output, although the loudspeaker was chosen by hand"

# APP PROPS: an app, its client's properties (application.process.id and the like) as its context.properties give
# them, which come after what PipeWire fills in itself (PIPEWIRE_PROPS is a stream's, not a client's): one pw-cat
# each way are then one app, as the two clients of an app that plays over PulseAudio and records over PipeWire
app() {
	for c in client client-rt; do
		mkdir -p "$t/apps/$1/pipewire/$c.conf.d"
		printf 'context.properties = { %s }\n' "$2" > "$t/apps/$1/pipewire/$c.conf.d/50-app.conf"
	done
}
# STREAM APP [STREAM-PROPS]: a silent stream of APP's
play() {
	XDG_CONFIG_HOME="$t/apps/$2" pw-cat --playback --raw --rate 48000 --channels 1 --format s16 \
		--properties "{ node.name = $1 ${3:-} }" /dev/zero > /dev/null 2>&1 6>&- & pids="$pids $!"
	eval "pid_$(echo "$1" | tr - _)=$!"
}
record() {
	XDG_CONFIG_HOME="$t/apps/$2" pw-cat --record --raw --rate 48000 --channels 1 --format s16 \
		--properties "{ node.name = $1 ${3:-} }" /dev/null > /dev/null 2>&1 6>&- & pids="$pids $!"
	eval "pid_$(echo "$1" | tr - _)=$!"
}
stop() { eval "kill \$pid_$(echo "$1" | tr - _)"; }

# the node each stream is linked to: stream -> peer
links() {
	pw-dump 2> /dev/null | python3 -I -c '
import json, sys
objs = json.load(sys.stdin)
name = {o["id"]: ((o.get("info") or {}).get("props") or {}).get("node.name") for o in objs
        if o.get("type") == "PipeWire:Interface:Node"}
for o in objs:
    if o.get("type") == "PipeWire:Interface:Link":
        i = o.get("info") or {}
        a, b = name.get(i.get("output-node-id")), name.get(i.get("input-node-id"))
        print(f"{a} -> {b}")
        print(f"{b} <- {a}")' | sort -u
}
expect() {	# STREAM PEER WHAT
	got=$(links | sed -n "s/^$1 [-<][->] //p" | sort -u | tr '\n' ' ')
	if [ "$got" = "$2 " ]; then
		echo "ok: $3 ($1 with $2)"
	else
		echo "FAIL: $3: $1 is with ${got:-nothing}, not $2"; fail=1
	fi
}
settle() { sleep 1.2; }
journal() {	# TEXT COUNT WHAT
	n=$(grep -c "atoll: call audio: $1" "$t/wireplumber.log")
	if [ "$n" = "$2" ]; then echo "ok: $3 (\"$1\" x$n)"; else echo "FAIL: $3: \"$1\" x$n, not x$2"; fail=1; fi
}

app chat 'application.process.id = 7001 application.name = chat'
app dialer 'application.process.id = 7002 application.name = dialer'
app vibe 'application.process.id = 7003 application.name = vibe'
app waydroid 'application.process.id = 31 application.process.host = waydroid application.name = audioserver'
app recorder 'application.process.id = 7005 application.name = recorder'
app chat2 'application.process.id = 7006 application.name = chat2'
A=chat B=dialer V=vibe W=waydroid R=recorder P=chat2

# the dialer rings (role, nothing recorded) and Dictate listens (a recording alone, no role): no call
play t-ring "$B" 'media.role = Communication'
record t-vibe "$V"
settle
expect t-vibe test-mic "a recording that is no call stays on the phone's microphone"
expect t-ring bluez_output.test.1 "the ringer plays where the default sink is (the car's media sink)"
journal "a call on" 0 "no call yet"
stop t-ring; stop t-vibe

# an app's call: plays with the role and records
play t-call-play "$A" 'media.role = Communication'
record t-call-rec "$A"
settle
expect t-call-rec bluez_input.test "a call's capture on the car's loopback source"
expect t-call-play bluez_output.test.1 "a call's playback on the car's sink"
journal "a call on" 1 "the journal: the call on the car"
targets=$(pw-metadata -n default 2> /dev/null | grep -c 'target\.')
[ "$targets" = 0 ] && echo "ok: no target in the default metadata" ||
	{ echo "FAIL: $targets targets written into the default metadata"; fail=1; }

# the car leaves mid-call, and comes back
car_off
settle
expect t-call-rec test-mic "the car gone: the call's capture on the phone's microphone"
expect t-call-play test-speaker "the car gone: the call's playback on the loudspeaker"
journal "no call on the hands-free device" 1 "the journal: the call off the car"
car_on
settle
expect t-call-rec bluez_input.test "the car back: the call's capture on it again"
expect t-call-play bluez_output.test.1 "the car back: the call's playback on it again"
journal "a call on" 2 "the journal: the call on the car again"

# the call ends: the app stops recording
stop t-call-rec
settle
journal "no call on the hands-free device" 2 "the journal: the call ended"
stop t-call-play

# a car that changes to its profile for calls: a new sink, of the same device
play t-prof-play "$A" 'media.role = Communication'
record t-prof-rec "$A"
settle
gone bluez_output.test.1; car_sink headset-head-unit 1010
settle
expect t-prof-play bluez_output.test.1 "the car in its profile for calls: the call's playback on its new sink"
expect t-prof-rec bluez_input.test "and the call's capture on it"
is_default bluez_output.test.1 "the car is still the output"
by_hand test-speaker
settle
is_default test-speaker "the loudspeaker chosen by hand in the call"
expect t-prof-play bluez_output.test.1 "the call stays on the car"
stop t-prof-rec; stop t-prof-play
gone bluez_output.test.1; car_sink a2dp-sink 1010
settle
is_default test-speaker "after the call the choice by hand stays: a change of profile is no new connection"
car_off; sleep 0.5; car_on
settle
is_default bluez_output.test.1 "the car connects again and takes it"
journal "a call on" 3 "the journal: that call too"

# an app that plays (no role) and records is no call; Waydroid's audio service doing the same is
play t-rec-play "$R"
record t-rec-rec "$R"
settle
expect t-rec-rec test-mic "a role-less app that plays and records stays on the phone's microphone"
stop t-rec-play; stop t-rec-rec
settle
play t-wd-play "$W"
record t-wd-rec "$W"
settle
expect t-wd-rec bluez_input.test "Waydroid playing and recording: its capture on the car"
expect t-wd-play bluez_output.test.1 "Waydroid playing and recording: its playback on the car"
stop t-wd-rec; stop t-wd-play
settle

# a call the app keeps on the phone (the user's Earpiece or Speaker): off the car although it is the default sink
play t-keep-play "$P" 'media.role = Communication vibeos.call.route = phone'
record t-keep-rec "$P"
settle
expect t-keep-play test-speaker "a call kept on the phone: its playback on the loudspeaker"
expect t-keep-rec test-mic "a call kept on the phone: its capture on the phone's microphone"
# another call rings in that app: its role's sink plays on the default output, which is the car
play t-keep-ring "$P" 'media.role = Ringtone'
settle
expect t-keep-ring test-speaker "the same app's ringtone stays on the phone, past the ringtone's sink"
stop t-keep-ring; stop t-keep-play; stop t-keep-rec
journal "a call on" 4 "the journal: Waydroid's call on the car, the kept one not"

# 60-atoll-web-volume.conf: a level set on a stream is there again on the app's next one, and not on a web page's
# (pipewire-pulse puts the client's process.binary on the stream as well)
app web 'application.process.id = 7007 application.name = web'
app player 'application.process.id = 7008 application.name = player'
volume() {	# STREAM [LEVEL]: the stream's level, after it was set
	id=$(pw-dump 2> /dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    if ((o.get("info") or {}).get("props") or {}).get("node.name") == sys.argv[1]: print(o["id"])' "$1")
	[ -z "${2:-}" ] || wpctl set-volume "$id" "$2" 2> /dev/null
	wpctl get-volume "$id" 2> /dev/null | sed 's/Volume: //'
}
play t-web web 'application.process.binary = WebKitWebProcess'; play t-player player
settle
volume t-web 0.25 > /dev/null; volume t-player 0.25 > /dev/null
sleep 2
stop t-web; stop t-player
sleep 0.5
play t-web web 'application.process.binary = WebKitWebProcess'; play t-player player
settle
v="$(volume t-web) $(volume t-player)"
if [ "$v" = "1.00 0.25" ]; then echo "ok: a web page starts at its own volume, a player at its last one ($v)"
else echo "FAIL: the volume of a new web page and a new player: $v, not 1.00 0.25"; fail=1; fi
stop t-web; stop t-player
v=$(spa-json-dump "$wp/wireplumber.conf.d/60-atoll-no-v4l2.conf" | python3 -I -c 'import json, sys; print(json.load(sys.stdin)["wireplumber.profiles"]["main"]["monitor.v4l2"])')
if [ "$v" = disabled ]; then echo "ok: the plain V4L2 monitor is off"; else echo "FAIL: monitor.v4l2 is $v"; fail=1; fi

# exactly one script routes: VibeOS's has the same lines in the journal, under its own name
n=$(grep -c 'vibeos: call audio' "$t/wireplumber.log")
if [ "$n" = 0 ]; then echo "ok: VibeOS's call routing did nothing"; else echo "FAIL: VibeOS's call routing acted $n times"; fail=1; fi
if [ -n "$beside" ]; then
	# control: without Atoll's word it would have
	mv "$wp/wireplumber.conf.d/63-atoll-call-routing.conf" "$t/"
	mkdir -m 700 "$t/run2"
	(
		export XDG_RUNTIME_DIR="$t/run2" PIPEWIRE_RUNTIME_DIR="$t/run2" WIREPLUMBER_DEBUG=4
		pipewire > /dev/null 2>&1 & a=$!
		for i in $(seq 50); do [ -S "$t/run2/pipewire-0" ] && break; sleep 0.1; done
		timeout 3 wireplumber > "$t/control.log" 2>&1
		kill $a
	)
	mv "$t/63-atoll-call-routing.conf" "$wp/wireplumber.conf.d/"
	if grep -q 'vibeos/call-routing.lua' "$t/control.log"; then echo "ok: control: it is loaded without 63-atoll-call-routing.conf"
	else echo "FAIL: control: VibeOS's call routing is not loaded here anyway"; fail=1; fi
fi
if grep -E '^E |lua.*error|(call-routing|headset-output).*fail' "$t/wireplumber.log" | grep -v -E 'dbus|portal|bluez|logind|reserve'; then
	echo "FAIL: WirePlumber complains"; fail=1
fi

# 60-atoll-bluetooth.conf's rule, through WirePlumber's matcher: a Bluetooth microphone below the phone's own
rules=$(spa-json-dump "$wp/wireplumber.conf.d/60-atoll-bluetooth.conf" 2> /dev/null | python3 -I -c '
import json, sys
print(json.dumps(json.load(sys.stdin)["monitor.bluez.rules"]))')
if [ -z "$rules" ]; then
	echo "FAIL: no monitor.bluez.rules in 60-atoll-bluetooth.conf"; fail=1
else
	cat > "$t/rules.lua" << EOF
local rules = Json.Raw ([==[$rules]==])
local function prio (name, class)
  local p = JsonUtils.match_rules_update_properties (rules,
    { ["node.name"] = name, ["media.class"] = class, ["priority.session"] = "2010" })
  return p ["priority.session"]
end
print ("loopback " .. tostring (prio ("bluez_input.12_34", "Audio/Source")))
print ("source " .. tostring (prio ("bluez_input.12_34.0", "Audio/Source")))
print ("sink " .. tostring (prio ("bluez_output.12_34.1", "Audio/Sink")))
Core.quit ()
EOF
	out=$(timeout 10 wpexec "$t/rules.lua" 2>&1 | tr '\n' ' ')
	case "$out" in
	*"loopback 100 source 100 sink 2010 "*)
		echo "ok: the rule puts a Bluetooth microphone at 100 and leaves its sink alone ($out)";;
	*) echo "FAIL: the rule through WirePlumber's matcher: $out"; fail=1;;
	esac
fi
[ "$fail" = 0 ] || { grep -v "spa.bluez\|dbus\|DBus\|RTKit" "$t/wireplumber.log" | tail -n 25; exit 1; }
echo "all passed"
