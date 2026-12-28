#!/bin/sh
# The ringtone's and the alarm's own volume (atoll-phone's 64-atoll-role-volumes.conf) in this machine's PipeWire,
# pipewire-pulse and WirePlumber, on a bus and a runtime directory of their own, with a null sink for the loudspeaker and
# feedbackd as Debian builds it. Checked: which sink each role's stream is linked to, what arrives at the loudspeaker as
# each volume changes, that the volumes are there after WirePlumber's restart, and that neither sink becomes the
# default output or takes a stream without its role, also while the phone has no output at all. And that feedbackd plays
# the mobile network's highest warnings in its Silent mode, with the package's sound. The alarm is never muted or below
# 30 %, whoever says so and whatever was stored, and the highest warnings are at 100 % whatever the alarm's volume is.
# A call kept on the phone is in call-routing.sh. Not here: a phone's sound card.
#
# role-volumes.sh PHONE.deb [beside]   beside: VibeOS's WirePlumber files are installed too
set -u
for b in pipewire pipewire-pulse wireplumber pw-cli pw-cat pw-dump pw-metadata pactl fbcli python3 dbus-run-session; do
	command -v "$b" > /dev/null || { echo "role-volumes.sh: no $b here" >&2; exit 2; }
done
if [ -z "${ROLE_VOLUMES_BUS:-}" ]; then
	ROLE_VOLUMES_BUS=1 exec dbus-run-session -- sh "$0" "$@"
fi
here=$(cd "$(dirname "$0")" && pwd)
vibeos=$here/../../session/wireplumber
t=$(mktemp -d)
pids=
cleanup() {
	for p in $pids; do kill "$p" 2> /dev/null; done
	for p in $pids; do wait "$p" 2> /dev/null; done
	rm -rf "${t:?}"
}
trap cleanup EXIT
fail=0
ok() { echo "ok: $*"; }
bad() { echo "FAIL: $*"; fail=1; }
is() { # GOT WANTED WHAT
	if [ "$1" = "$2" ]; then ok "$3 ($1)"; else bad "$3: '$1', not '$2'"; fi
}

mkdir -m 700 "$t/run" && mkdir -p "$t/config/wireplumber/wireplumber.conf.d" "$t/config/pipewire" "$t/home"
dpkg-deb -x "$1" "$t/deb" || exit 2
wp=$t/deb/usr/share/wireplumber
if [ -n "${2:-}" ]; then
	mkdir -p "$wp/scripts/vibeos"
	cp "$vibeos/"*.conf "$wp/wireplumber.conf.d/"
	cp "$vibeos/scripts/vibeos/"*.lua "$wp/scripts/vibeos/"
fi
# PipeWire has no search path of data directories: the package's file goes where a user's would
cp -r "$t/deb/usr/share/pipewire/pipewire-pulse.conf.d" "$t/config/pipewire/"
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
	XDG_STATE_HOME="$t/state" PIPEWIRE_RUNTIME_DIR="$t/run" XDG_DATA_DIRS="$t/deb/usr/share:/usr/share" \
	GIO_USE_VFS=local GSETTINGS_BACKEND=memory
# feedbackd's settings with the package's defaults over them
mkdir "$t/schemas"
cp /usr/share/glib-2.0/schemas/org.sigxcpu.feedbackd.gschema.xml "$t/deb/usr/share/glib-2.0/schemas/96_atoll-feedbackd.gschema.override" "$t/schemas/"
glib-compile-schemas --strict "$t/schemas"
export GSETTINGS_SCHEMA_DIR="$t/schemas"
unset PIPEWIRE_REMOTE PULSE_SERVER DISPLAY WAYLAND_DISPLAY

# until COMMAND...: up to 5 s
until_() {
	for _ in $(seq 50); do "$@" > /dev/null 2>&1 && return 0; sleep 0.1; done
	return 1
}
ring=input.loopback.sink.role.ringtone
alarm=input.loopback.sink.role.alarm
warning=input.loopback.sink.role.emergency
sinks() { pactl list short sinks 2> /dev/null | cut -f 2 | sort | tr '\n' ' '; }
both_sinks() { case $(sinks) in *$alarm*$ring*) ;; *) false ;; esac; }
start_wireplumber() {
	wireplumber > "$t/wireplumber.$1.log" 2>&1 & wpid=$!
	pids="$pids $wpid"
	until_ both_sinks || bad "no sinks for the roles: $(sinks)"
}
# the loudspeaker; its monitor has the sink's volume in it, as the ear has
speaker() {
	pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = speaker media.class = Audio/Sink
		audio.position = [ FL FR ] object.linger = true priority.session = 1000 monitor.channel-volumes = true }" > /dev/null
}
node_id() {
	pw-dump 2> /dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    if ((o.get("info") or {}).get("props") or {}).get("node.name") == sys.argv[1]: print(o["id"])' "$1"
}
peer() { # STREAM: the node it plays to
	pw-dump 2> /dev/null | python3 -I -c '
import json, sys
o = json.load(sys.stdin)
name = {x["id"]: x["info"]["props"].get("node.name") for x in o if x["type"] == "PipeWire:Interface:Node"}
print(" ".join(sorted({name.get(x["info"]["input-node-id"], "?") for x in o if x["type"] == "PipeWire:Interface:Link"
                       and name.get(x["info"]["output-node-id"]) == sys.argv[1]})) or "nothing")' "$1"
}
# what is said about KEY. The metadata is WirePlumber's, and pw-metadata waits for PipeWire only: while WirePlumber is busy
# it now and then ends before the answer (42 of 1000 calls under load). So nothing at all is asked for again.
meta() {
	for _ in 1 2 3 4 5; do
		m=$(pw-metadata 0 2> /dev/null | grep '^update:') && break
	done
	echo "$m" | grep "key:'$1'"
}
default() { meta default.audio.sink | sed -n 's/.*"name": *"\([^"]*\)".*/\1/p'; }
linked() { [ "$(peer "$1")" = "$2" ]; }
plays_on() { # STREAM SINK WHAT
	until_ linked "$1" "$2"
	is "$(peer "$1")" "$2" "$3"
}
python3 -I -c 'import sys; open(sys.argv[1], "wb").write((16000).to_bytes(2, "little") * 48000 * 90)' "$t/tone"
play() { # NAME ROLE [FILE]
	pw-cat --playback --raw --rate 48000 --channels 1 --format s16 --media-role "$2" -P "{ node.name = $1 }" \
		"${3:-/dev/zero}" > /dev/null 2>&1 &
	pids="$pids $!"
	eval "pid_$1=$!"
}
stop() { eval "kill \$pid_$1; wait \$pid_$1 2> /dev/null"; }
# what arrives at the loudspeaker, of the tone's level (Test: a role that no sink has)
level() {
	timeout 1 pw-cat --record --raw --rate 48000 --channels 1 --format s16 --media-role Test --target speaker \
		-P '{ stream.capture.sink = true node.name = ear }' "$t/ear" > /dev/null 2>&1
	python3 -I -c '
import array, sys
b = open(sys.argv[1], "rb").read()
a = array.array("h", b[:len(b) // 2 * 2])
print("%.2f" % (a[-100] / 16000) if len(a) > 100 else "nothing recorded")' "$t/ear"
}

# the loudest that arrives there in 2 s, of what a sound can be; and whether that is heard
peak() {
	timeout 2 pw-cat --record --raw --rate 48000 --channels 1 --format s16 --media-role Test --target speaker \
		-P '{ stream.capture.sink = true node.name = ear }' "$t/ear" > /dev/null 2>&1
	python3 -I -c '
import array, sys
b = open(sys.argv[1], "rb").read()
a = array.array("h", b[:len(b) // 2 * 2])
print("%.2f" % (max(a, default=0) / 32767))' "$t/ear"
}
is_loud() { # PEAK WHAT
	if python3 -I -c 'import sys; sys.exit(float(sys.argv[1]) < 0.4)' "$1"; then ok "$2 ($1)"; else bad "$2: $1"; fi
}
volume() { # SINK: "50%" or "50% muted"
	v=$(pactl get-sink-volume "$1" | sed -n 's/.*front-left:[^/]*\/ *\([0-9]*%\).*/\1/p')
	case $(pactl get-sink-mute "$1") in *yes) v="$v muted" ;; esac
	echo "$v"
}
volume_is() { [ "$(volume "$1")" = "$2" ]; }
gets() { # SINK VOLUME WHAT
	until_ volume_is "$1" "$2"
	is "$(volume "$1")" "$2" "$3"
}

pipewire > "$t/pipewire.log" 2>&1 & pids="$pids $!"
until_ test -S "$t/run/pipewire-0"
pipewire-pulse > "$t/pulse.log" 2>&1 & pids="$pids $!"
until_ test -S "$t/run/pulse/native"
start_wireplumber 1

echo "# before the phone has an output"
is "$(default)" "" "no default output: a role's sink is none"
speaker
until_ sh -c 'pw-metadata 0 default.audio.sink | grep -q speaker'
is "$(default)" speaker "the loudspeaker is the default output"

echo "# which sink"
play ringtone Ringtone; play alarm Alarm; play music Music; play call Communication; play notice Notification
plays_on ringtone $ring "a ringtone"
plays_on alarm $alarm "an alarm"
plays_on output.loopback.sink.role.ringtone speaker "the ringtone's sink"
plays_on output.loopback.sink.role.alarm speaker "the alarm's sink"
for s in music call notice; do plays_on $s speaker "no sink of its own: $s"; done
stop ringtone; stop alarm; stop notice

echo "# feedbackd, as GNOME Calls rings"
feedbackd=$(find /usr/libexec /usr/lib -name feedbackd -type f 2> /dev/null | head -n 1)
"$feedbackd" > "$t/feedbackd.log" 2>&1 & pids="$pids $!"
sleep 1
sleep 3 | fbcli -t 2 -E phone-incoming-call > "$t/fbcli.log" 2>&1 & fb=$!
plays_on feedbackd $ring "its phone-incoming-call"
# over before the levels are measured
wait "$fb"
until_ linked feedbackd nothing || bad "feedbackd still plays"

echo "# a warning of the mobile network, in the Silent mode"
fbcli -P silent > /dev/null
cellbroadcast() { sleep 3 | fbcli -t 2 -E message-new-cellbroadcast "$@" > "$t/fbcli.log" 2>&1 & fb=$!; }
cellbroadcast -A org.freedesktop.cbd -I
plays_on feedbackd $warning "the highest level has a volume of its own"
wait "$fb"
until_ linked feedbackd nothing || bad "feedbackd still plays"
cellbroadcast -A org.freedesktop.cbd
sleep 1
is "$(peer feedbackd)" nothing "any other level"
wait "$fb"
cellbroadcast -A org.example.Harbour -I
sleep 1
is "$(peer feedbackd)" nothing "an app that is not allowed to"
wait "$fb"

echo "# the alarm muted and at 4 %, as the volume keys leave it"
pactl set-sink-volume $alarm 4%; pactl set-sink-mute $alarm 1
cellbroadcast -A org.freedesktop.cbd -I
until_ sh -c "pactl list short sink-inputs | grep -q ."
is_loud "$(peak)" "the highest warning is heard"
wait "$fb"
until_ linked feedbackd nothing || bad "feedbackd still plays"
fbcli -P full > /dev/null
gets $alarm 30% "the alarm has its least volume"
pactl set-sink-volume $alarm 60%; gets $alarm 60% "more than that is as it was set"
pactl set-sink-mute $alarm 1; sleep 0.3; gets $alarm 60% "muted: not muted"
pactl set-sink-volume $alarm 0%; sleep 0.3; gets $alarm 30% "0 %"
play tone Alarm "$t/tone"; plays_on tone $alarm "a tone as the alarm"
is "$(level)" 0.03 "is heard"
stop tone
pactl set-sink-volume $ring 4%; pactl set-sink-mute $ring 1
sleep 0.5
is "$(volume $ring)" "4% muted" "the ringtone may be as low as anybody wants, and muted"
pactl set-sink-mute $ring 0
pactl set-sink-volume $warning 10%; sleep 0.3; gets $warning 100% "the warnings' volume is always 100 %"
pactl set-sink-mute $warning 1; sleep 0.3; gets $warning 100% "and never muted"

echo "# the volumes"
pactl set-sink-volume $ring 50%; pactl set-sink-volume $alarm 80%
play tone Ringtone "$t/tone"; plays_on tone $ring "a tone as the ringtone"
is "$(level)" 0.12 "at the ringtone's 50 % (cubic: an eighth)"
pactl set-sink-volume $ring 100%
is "$(level)" 1.00 "at 100 %, with the alarm at 80 %"
pactl set-sink-volume $ring 50%
stop tone
play tone Alarm "$t/tone"; plays_on tone $alarm "a tone as the alarm"
is "$(level)" 0.51 "at the alarm's 80 %, with the ringtone at 50 %"
stop tone
play tone Music "$t/tone"; plays_on tone speaker "a tone as music"
is "$(level)" 1.00 "untouched by both"
stop tone

echo "# the output goes, as when the sound card changes its profile, and comes back"
pw-cli destroy "$(node_id speaker)" > /dev/null
sleep 1
is "$(default)" "" "no default output meanwhile"
for s in music call; do is "$(peer $s)" nothing "$s is on no role's sink"; done
speaker
for s in music call; do plays_on $s speaker "back on the loudspeaker: $s"; done
plays_on output.loopback.sink.role.ringtone speaker "and the ringtone's sink"

echo "# a role's sink picked from a list of outputs"
pactl set-default-sink $alarm
sleep 0.7
is "$(default)" speaker "the loudspeaker stays the default output"
plays_on music speaker "and music on it"
stop music; stop call

echo "# WirePlumber starts again"
sleep 1.2       # it writes its state a second after a change
kill "$wpid"; wait "$wpid" 2> /dev/null
start_wireplumber 2
until_ sh -c "pactl get-sink-volume $ring | grep -q ' 50%'"
is "$(volume $ring) $(volume $alarm)" "50% 80%" "both volumes are kept"

echo "# and with an alarm stored as muted, at 4 %, as a version before did"
sleep 1.2
kill "$wpid"; wait "$wpid" 2> /dev/null
stored=$t/state/wireplumber/stream-properties
python3 -I - "$stored" << 'EOF' || bad "no alarm in what WirePlumber stores"
import re, sys
s = open(sys.argv[1]).read()
def low(line):
    line = re.sub(r'"mute": *false', '"mute":true', line)
    return re.sub(r'"channelVolumes": *\[[^]]*\]', '"channelVolumes":[0.000064, 0.000064]', line)
new = "".join((low(x) if "Alarm" in x.split("=")[0] else x) + "\n" for x in s.splitlines())
open(sys.argv[1], "w").write(new)
sys.exit(new == s or '"mute":true' not in new)
EOF
start_wireplumber 3
gets $alarm 30% "it has its least volume"
sleep 1.2
if grep Alarm "$stored" | grep -q '"mute": *true'; then bad "and is stored so: $(grep Alarm "$stored")"; else ok "and is stored so"; fi
play tone Alarm "$t/tone"; plays_on tone $alarm "a tone as the alarm"
is "$(level)" 0.03 "is heard"
stop tone

# wp_properties_get: an output that goes while a stream's target is looked for has no properties any more. WirePlumber's own
# scripts ask for them just as well (find-best-target.lua), get nothing, and the streams are linked anew (checked above)
if grep -hE '^E |lua.*error|role-volumes.*fail|call-routing.*fail' "$t"/wireplumber.*.log |
	grep -v -E "dbus|portal|bluez|logind|reserve|mod\.rt|wp_properties_get: assertion 'self != NULL'"; then
	bad "WirePlumber complains"
fi
[ "$fail" = 0 ] || exit 1
echo "all passed"
