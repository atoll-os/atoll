#!/bin/sh
# Media with a volume of its own, and the built-in loudspeaker at 100 % under it (atoll-phone's media-volume.lua), in this
# machine's PipeWire, pipewire-pulse and WirePlumber, on a bus and a runtime directory of their own. The sound card is made
# up (media-volume-card.c: its routes keep a volume as PipeWire's ALSA card does), its sinks are null sinks. A steady tone
# is the music, and what arrives at the loudspeaker or the headphones is recorded all through a change: its loudest sample
# says whether anything was loud meanwhile. Checked:
#  1 the first start: media takes the loudspeaker's volume and mute before that goes to 100 %; the sink for media gone
#  2 the way back: without the script, and without the shell that sets the media volume
#  3 calls: the modem's (the card's Voice Call profile) and an app's, and whose volume the keys are to change
#  4 headphones with a sink of their own, on the loudspeaker's sink, and Bluetooth, in the middle of a song and back
#  5 media muted, and the ringtone and the alarm still heard
#  6 the mobile network's highest warnings: at 100 % on the loudspeaker whatever is set, at 40 % or more on headphones,
#    whose own volume is back afterwards, unless somebody changed it meanwhile; what was muted is muted afterwards, also
#    when it was muted at the same moment; a call's volume stays
#  7 a filter of the phone's own before its loudspeaker (an equalizer); a stream that stays on the loudspeaker, with that
#    muted: WirePlumber comes to rest
#  and that a loudspeaker of no built-in card stays as it was. Not here: a phone's sound card, a real call.
#
# The parts run side by side, each with a PipeWire of its own.
#
# media-volume.sh PHONE.deb [beside] [PART]   beside: VibeOS's WirePlumber files are installed too ("" : not);
#                                             PART: first, calls, outputs, warning, back or filter alone
set -u
for b in fbcli pipewire pipewire-pulse wireplumber pw-cli pw-cat pw-dump pw-link pw-metadata pactl python3 cc dbus-run-session; do
	command -v "$b" > /dev/null || { echo "media-volume.sh: no $b here" >&2; exit 2; }
done
if [ -z "${3:-}" ]; then
	out=$(mktemp -d)
	trap 'rm -rf "${out:?}"' EXIT
	for part in first calls outputs warning back filter; do
		MEDIA_VOLUME_BUS=1 dbus-run-session -- sh "$0" "$1" "${2:-}" $part > "$out/$part" 2>&1 &
		eval "part_$part=$!"
	done
	failed=
	for part in first calls outputs warning back filter; do
		eval "wait \$part_$part" || failed="$failed $part"
		cat "$out/$part"
	done
	[ -z "$failed" ] || { echo "failed:$failed"; exit 1; }
	echo "all passed"
	exit 0
fi
if [ -z "${MEDIA_VOLUME_BUS:-}" ]; then
	MEDIA_VOLUME_BUS=1 exec dbus-run-session -- sh "$0" "$@"
fi
part=$3
here=$(cd "$(dirname "$0")" && pwd)
vibeos=$here/../../session/wireplumber
t=$(mktemp -d)
pids=
cleanup() {
	for p in $pids; do kill "$p" 2> /dev/null; done
	for p in $pids; do wait "$p" 2> /dev/null; done
	# MEDIA_VOLUME_KEEP=DIR: the logs kept there
	[ -n "${MEDIA_VOLUME_KEEP:-}" ] && { mkdir -p "$MEDIA_VOLUME_KEEP/$part"; cp "$t"/*.log "$MEDIA_VOLUME_KEEP/$part/"; }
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
cp -r "$t/deb/usr/share/pipewire/pipewire-pulse.conf.d" "$t/config/pipewire/"
# shellcheck disable=SC2046
cc -Wall -o "$t/card" "$here/media-volume-card.c" $(pkg-config --cflags --libs libpipewire-0.3) || exit 2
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
unset PIPEWIRE_REMOTE PULSE_SERVER DISPLAY WAYLAND_DISPLAY

# until COMMAND...: up to 5 s
until_() {
	for _ in $(seq 50); do "$@" > /dev/null 2>&1 && return 0; sleep 0.1; done
	return 1
}
media=input.loopback.sink.role.multimedia
ring=input.loopback.sink.role.ringtone
alarm=input.loopback.sink.role.alarm
warning=input.loopback.sink.role.emergency
runs=0
pid_music=
start_wireplumber() {
	runs=$((runs + 1))
	WIREPLUMBER_DEBUG=2,s-atoll-media-volume:3 wireplumber > "$t/wireplumber.$runs.log" 2>&1 & wpid=$!
	pids="$pids $wpid"
	until_ sh -c "pactl list short sinks | grep -q $ring"
}
stop_wireplumber() {
	sleep 1.2       # it writes its state a second after a change
	kill "$wpid"; wait "$wpid" 2> /dev/null
}
id() { # NODE
	pw-dump 2> /dev/null | python3 -I -c '
import json, sys
for o in json.load(sys.stdin):
    p = (o.get("info") or {}).get("props") or {}
    if sys.argv[1] in (p.get("node.name"), p.get("device.name")): print(o["id"]); break' "$1"
}
# a sink; its monitor has the sink's volume in it, as the ear has
sink() { # NAME PRIORITY PROPS...
	n=$1 p=$2; shift 2
	pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = $n media.class = Audio/Sink
		audio.position = [ FL FR ] object.linger = true priority.session = $p monitor.channel-volumes = true $* }" > /dev/null
	until_ sh -c "pactl list short sinks | grep -q '$n'"
}
gone() { pw-cli destroy "$(id "$1")" > /dev/null; }
# the built-in card: the loudspeaker's sink (named by the profile, as ALSA's are) and the headphones'
cards=0
card() {
	cards=$((cards + 1))
	rm -f "$t/fifo"; mkfifo "$t/fifo"
	"$t/card" built-in < "$t/fifo" > "$t/card.$cards.log" 2>&1 5>&- 6>&- & pid_card=$!; pids="$pids $!"
	exec 5> "$t/fifo"
	until_ sh -c "pw-dump | grep -q '\"device.name\": \"built-in\"'"
	card=$(id built-in)
}
card_sink() { # NAME DEVICE PRIORITY
	sink "$1" "$3" device.api = alsa "device.id = $card" "card.profile.device = $2" device.routes = 1
}
# WirePlumber ends, and the card with it: the ALSA cards are WirePlumber's own
end() {
	stop_wireplumber
	gone speaker; exec 5>&-
	until_ sh -c "! pw-dump | grep -q '\"device.name\": \"built-in\"'"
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
by_hand() { pw-metadata 0 default.configured.audio.sink "{ \"name\": \"$1\" }" Spa:String:JSON > /dev/null; }
is_default() { [ "$(default)" = "$1" ]; }
# whose volume the keys are to change, as the shell reads it
keys() {
	k=$(meta current.role-based.volume.control | sed -n "s/.*value:'\(.*\)' type.*/\1/p" |
		sed -n 's/.*"name": *"input.loopback.sink.role.\([^"]*\)".*/\1/p')
	echo "${k:-the output}"
}
keys_are() { [ "$(keys)" = "$1" ]; }
volume() { # SINK: "50%" or "50% muted"
	v=$(pactl get-sink-volume "$1" | sed -n 's/.*front-left:[^/]*\/ *\([0-9]*%\).*/\1/p')
	case $(pactl get-sink-mute "$1") in *yes) v="$v muted" ;; esac
	echo "$v"
}
stored() { # what WirePlumber has stored for the headphones: "muted" or "10%"
	python3 -I -c '
import json, sys
for line in open(sys.argv[1]):
    if ":output:" in line and "Headphones=" in line:
        v = json.loads(line.split("=", 1)[1])
        print("muted" if v.get("mute") else "%.0f%%" % (100 * v["channelVolumes"][0] ** (1 / 3)))' "$t/state/wireplumber/default-routes"
}
volume_is() { [ "$(volume "$1")" = "$2" ]; }
gets() { # SINK VOLUME WHAT
	until_ volume_is "$1" "$2"
	is "$(volume "$1")" "$2" "$3"
}
peer() { # STREAM: the node it plays to
	pw-dump 2> /dev/null | python3 -I -c '
import json, sys
o = json.load(sys.stdin)
name = {x["id"]: x["info"]["props"].get("node.name") for x in o if x["type"] == "PipeWire:Interface:Node"}
print(" ".join(sorted({name.get(x["info"]["input-node-id"], "?") for x in o if x["type"] == "PipeWire:Interface:Link"
                       and name.get(x["info"]["output-node-id"]) == sys.argv[1]})) or "nothing")' "$1"
}
linked() { [ "$(peer "$1")" = "$2" ]; }
plays_on() { # STREAM SINK WHAT
	until_ linked "$1" "$2"
	is "$(peer "$1")" "$2" "$3"
}
python3 -I -c 'import sys; open(sys.argv[1], "wb").write((16000).to_bytes(2, "little") * 48000 * 180)' "$t/tone"
client() { # NAME PROPS: a client's configuration with these properties
	for c in client client-rt; do
		mkdir -p "$t/clients/$1/pipewire/$c.conf.d"
		printf 'context.properties = { %s }\n' "$2" > "$t/clients/$1/pipewire/$c.conf.d/50.conf"
	done
}
play() { # NAME ROLE [FILE] [CLIENT]
	XDG_CONFIG_HOME="$t/clients/${4:-none}" pw-cat --playback --raw --rate 48000 --channels 1 --format s16 \
		${2:+--media-role "$2"} -P "{ node.name = $1 }" "${3:-/dev/zero}" > /dev/null 2>&1 5>&- 6>&- &
	pids="$pids $!"
	eval "pid_$1=$!"
}
record() { # NAME ROLE CLIENT: a microphone's stream
	XDG_CONFIG_HOME="$t/clients/$3" pw-cat --record --raw --rate 48000 --channels 1 --format s16 \
		${2:+--media-role "$2"} -P "{ node.name = $1 }" /dev/null > /dev/null 2>&1 5>&- 6>&- &
	pids="$pids $!"
	eval "pid_$1=$!"
}
stop() { eval "kill \$pid_$1; wait \$pid_$1 2> /dev/null"; }
# the ear: what arrives at a sink from now on, linked by hand, as the policy gives a recording media's sink instead
listen() { # SINK
	pw-cat --record --raw --rate 48000 --channels 1 --format s16 --target 0 -P "{ node.name = ear.$1 }" "$t/ear.$1" \
		> /dev/null 2>&1 5>&- 6>&- &
	pids="$pids $!"
	eval "ear_$1=$!"
	until_ pw-link "$1:monitor_FL" "ear.$1:input_MONO" || bad "nobody listens at $1: $(pw-link -io | tr '\n' ' ')"
	sleep 0.3
}
# "LOUDEST NOW", of the tone's level; what comes before the link is silence
heard() { # SINK
	sleep 0.5
	eval "kill \$ear_$1; wait \$ear_$1 2> /dev/null"
	python3 -I -c '
import array, sys
b = open(sys.argv[1], "rb").read()
a = array.array("h", b[:len(b) // 2 * 2])
print("%.2f %.2f" % (max(a) / 16000, a[-100] / 16000) if len(a) > 100 else "nothing recorded")' "$t/ear.$1"
}
now() { listen "$1"; heard "$1" | cut -d ' ' -f 2; }
# the shell, which sets the media volume: a client that says so
client shell 'atoll.media-volume.control = true'
shell_on() {
	mkfifo "$t/shell" 2> /dev/null
	XDG_CONFIG_HOME="$t/clients/shell" pw-cli < "$t/shell" > /dev/null 2>&1 5>&- & shell=$!
	pids="$pids $shell"
	exec 6> "$t/shell"
}
shell_off() { kill "$shell"; wait "$shell" 2> /dev/null; exec 6>&-; }
# how often a sink changes in two seconds: WirePlumber that answers itself does it hundreds of times
rests() { # WHAT
	timeout 2 pactl subscribe > "$t/changes" 2> /dev/null
	n=$(grep -c "'change' on sink " "$t/changes")
	if [ "$n" -lt 10 ]; then ok "$1"; else bad "$1: the sinks changed $n times in 2 s"; fi
}
at_100() { gets "$1" 100% "the loudspeaker is at 100 %"; until_ keys_are multimedia; }

pipewire > "$t/pipewire.log" 2>&1 & pids="$pids $!"
# an answer, not only the socket: pipewire-pulse ends when nobody listens yet
until_ pw-cli info 0
pipewire-pulse > "$t/pulse.log" 2>&1 & pids="$pids $!"
until_ test -S "$t/run/pulse/native"
start_wireplumber
card
card_sink speaker 0 1000
pw-cli create-node adapter "{ factory.name = support.null-audio-sink node.name = mic media.class = Audio/Source
	audio.position = [ FL FR ] object.linger = true priority.session = 2000 device.api = alsa }" > /dev/null
until_ is_default speaker

# as after some use: the shell runs, the loudspeaker's own volume is 50 %, media is at 30 %, music plays
begin() {
	pactl set-sink-volume speaker 50%
	sleep 1
	shell_on
	play music "" "$t/tone"
	at_100 speaker
	pactl set-sink-volume $media 30%
	gets $media 30% "media"
}

case $part in
first)
echo "# before: nobody controls the media volume (another shell)"
pactl set-sink-volume speaker 50%
sleep 1
play music "" "$t/tone"
plays_on music speaker "music plays on the loudspeaker"
is "$(volume speaker)" 50% "which keeps its volume"
is "$(now speaker)" 0.12 "and is heard at 50 % (cubic: an eighth)"

echo "# 1 the first start"
listen speaker
shell_on
at_100 speaker
gets $media 50% "media has the volume the loudspeaker had"
plays_on music $media "music through the sink for media"
is "$(heard speaker)" "0.12 0.12" "never louder than before, and as loud now"
is "$(keys)" multimedia "the keys change the media volume"
pactl set-sink-volume $media 30%
is "$(now speaker)" 0.03 "media at 30 %"
play tone Ringtone "$t/tone"; plays_on tone $ring "a ringtone"
pactl set-sink-volume $media 0%; pactl set-sink-volume $ring 80%
until_ keys_are ringtone
is "$(now speaker)" 0.51 "the ringtone at 80 % with media at 0"
is "$(keys)" ringtone "the keys change the ringtone's volume while it rings"
stop tone
until_ keys_are multimedia
is "$(keys)" multimedia "and media's after it"
pactl set-sink-volume $media 30%

echo "# somebody sets the loudspeaker itself"
listen speaker
pactl set-sink-volume speaker 50%
gets $media 15% "media is turned down by as much"
at_100 speaker
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "nothing was loud"
pactl set-sink-volume $media 30%

echo "# the sink for media goes away"
listen speaker
gone $media
gets speaker 50% "the loudspeaker has its own volume again"
plays_on music speaker "music plays on it directly"
is "$(heard speaker)" "0.12 0.12" "and never at 100 %"

echo "# WirePlumber starts again"
end; start_wireplumber; card; sleep 0.5; card_sink speaker 0 1000
at_100 speaker
is "$(volume $media)" 30% "media has its volume, not the loudspeaker's"
# there was no output for a moment, which ends pw-cat
kill "$pid_music" 2> /dev/null; play music "" "$t/tone"
plays_on music $media "music"
is "$(now speaker)" 0.03 "is heard at media's volume"

echo "# 5 media muted"
pactl set-sink-mute $media 1
is "$(now speaker)" 0.00 "no music"
play tone Alarm "$t/tone"; plays_on tone $alarm "an alarm"
pactl set-sink-volume $alarm 100%
is "$(now speaker)" 1.00 "the alarm is heard"
stop tone
play tone Ringtone "$t/tone"; plays_on tone $ring "a ringtone"
is "$(now speaker)" 0.51 "the ringtone is heard"
stop tone
echo "# 5 the phone silent, as feedbackd has it"
feedbackd=$(find /usr/libexec /usr/lib -name feedbackd -type f 2> /dev/null | head -n 1)
"$feedbackd" > "$t/feedbackd.log" 2>&1 5>&- 6>&- & pids="$pids $!"
sleep 1
ring() { sleep 3 | fbcli -P "$1" -t 2 -E phone-incoming-call > "$t/fbcli.log" 2>&1 5>&- 6>&- & fb=$!; }
ring full
plays_on feedbackd $ring "not silent: it rings, with media muted"
wait "$fb"
until_ linked feedbackd nothing
ring silent
for _ in 1 2 3 4 5 6 7 8; do sleep 0.2; [ "$(peer feedbackd)" = nothing ] || break; done
is "$(peer feedbackd)" nothing "silent: it does not ring"
wait "$fb"
pactl set-sink-mute $media 0

echo "# a recording of what the phone plays"
pw-cat --record --raw --rate 48000 --channels 1 --format s16 --target speaker \
	-P '{ stream.capture.sink = true node.name = screencast }' "$t/cast" > /dev/null 2>&1 5>&- 6>&- & cast=$!
sleep 1.5
kill $cast; wait $cast 2> /dev/null
is "$(python3 -I -c '
import array, sys
b = open(sys.argv[1], "rb").read()
a = array.array("h", b[:len(b) // 2 * 2])
print("%.2f" % (a[-100] / 16000) if len(a) > 100 else "nothing")' "$t/cast")" 1.00 "has the music as it is, not at the media volume"

echo "# an app that names the loudspeaker"
pw-cat --playback --raw --rate 48000 --channels 1 --format s16 --target speaker -P '{ node.name = named }' /dev/zero \
	> /dev/null 2>&1 5>&- 6>&- & pids="$pids $!"
plays_on named $media "is not on it at 100 % either"

echo "# after all of it"
shell_off
gets speaker 50% "the loudspeaker's own volume is what it was"
;;
calls)
begin
echo "# 3 an app's call"
client chat 'application.process.id = 7001 application.name = chat'
listen speaker
pw-link -l -m > "$t/links" 2>&1 5>&- 6>&- & links=$!
pids="$pids $links"
sleep 0.3
play call Communication /dev/zero chat
plays_on call speaker "the call on the loudspeaker"
kill "$links"
is "$(grep -A1 'call:output' "$t/links" | grep -o 'input.loopback.sink.role.multimedia\|speaker:' | head -n 1)" $media \
	"but not before that is lowered"
gets speaker 50% "which has its own volume for it"
is "$(keys)" "the output" "the keys change the call's volume"
plays_on music $media "music does not get louder for it"
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "nothing was loud"
play tone Alarm "$t/tone"; plays_on tone $alarm "an alarm in the call"
sleep 0.5
is "$(keys)" "the output" "the keys still change the call's volume"
stop tone
pactl set-sink-volume speaker 70%
sleep 0.5
stop call
at_100 speaker
is "$(volume $media)" 30% "media is as before the call"
listen speaker
play call Communication "$t/tone" chat
gets speaker 70% "the next call has the volume of the last"
is "$(heard speaker | cut -d ' ' -f 1)" 0.35 "a call is never heard at 100 %"
stop call
at_100 speaker

echo "# 3 an app's call without a role (Waydroid's)"
client android 'application.process.id = 31 application.process.host = waydroid application.name = audioserver'
play game "" /dev/zero android
plays_on game $media "it plays, and is media"
record hears "" android
# call-routing.lua waits until no client has come for 300 ms, and each look with pactl is one
sleep 1
gets speaker 70% "it records too: a call, the loudspeaker with its own volume"
plays_on game speaker "its stream on the loudspeaker"
stop hears; stop game
at_100 speaker

echo "# 3 the modem's call"
listen speaker
gone speaker; echo "profile 1" >&5; card_sink earpiece 0 1500
until_ is_default earpiece
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "nothing was loud on the loudspeaker"
sleep 2
is "$(volume earpiece)" 40% "the earpiece has its own volume, WirePlumber's first one"
is "$(keys)" "the output" "the keys change it"
pactl set-sink-volume earpiece 60%
gone earpiece; echo "profile 2" >&5; card_sink call_speaker 0 1500
until_ is_default call_speaker
gets call_speaker 70% "the loudspeaker in the call has its volume for calls"
sleep 2
is "$(volume call_speaker)" 70% "and keeps it"
is "$(keys)" "the output" "the keys change it"
pactl set-sink-volume call_speaker 80%
sleep 1
gone call_speaker; echo "profile 0" >&5; card_sink speaker 0 1000
listen speaker
at_100 speaker
is "$(volume $media)" 30% "after the call media is as before"
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "nothing was loud"
;;
outputs)
begin
echo "# 4 headphones with a sink of their own, in the middle of the song"
card_sink headphones 1 900
pactl set-sink-volume headphones 60%
sleep 0.5
listen speaker; listen headphones
by_hand headphones
plays_on music headphones "music plays on them directly"
gets speaker 50% "the loudspeaker is not at 100 % while it is not the output"
is "$(keys)" "the output" "the keys change the headphones' volume"
is "$(heard headphones)" "0.22 0.22" "at their own volume, never louder"
play tone Ringtone "$t/tone"
until_ linked output.loopback.sink.role.ringtone headphones
is "$(volume headphones)" 60% "and that is the limit of a ringtone too"
stop tone
listen headphones
by_hand speaker
plays_on music $media "back: music through the sink for media"
at_100 speaker
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "the loudspeaker was never louder than media"
is "$(heard headphones | cut -d ' ' -f 1)" 0.22 "nor were the headphones"
is "$(volume headphones) $(volume $media)" "60% 30%" "each has its volume"
gone headphones

echo "# 4 a headset on the loudspeaker's own sink"
listen speaker
echo "route 2" >&5
gets speaker 40% "it has a volume of its own, WirePlumber's first one"
plays_on music speaker "music plays on it directly"
is "$(heard speaker)" "0.06 0.06" "at that volume, never louder"
is "$(keys)" "the output" "the keys change the headset's volume"
pactl set-sink-volume speaker 45%
sleep 0.5
listen speaker
echo "route 0" >&5
at_100 speaker
is "$(volume $media)" 30% "back: media as before"
is "$(heard speaker | cut -d ' ' -f 1)" 0.09 "nothing was louder than the headset"
echo "route 2" >&5
gets speaker 45% "again: the headset's volume is kept"
echo "route 0" >&5
at_100 speaker
is "$(volume $media)" 30% "in and out at once: media as before"

echo "# 4 Bluetooth"
sink car 1010 device.api = bluez5
pactl set-sink-volume car 90%
listen speaker; listen car
by_hand car
until_ is_default car
plays_on music car "the car connects: music plays on it directly"
gets speaker 50% "the loudspeaker is not at 100 %"
is "$(keys)" "the output" "the keys change the car's volume"
is "$(volume car)" 90% "which is its own"
gone car
eval "kill \$ear_car"
at_100 speaker
plays_on music $media "it leaves: music through the sink for media"
is "$(heard speaker | cut -d ' ' -f 1)" 0.03 "never louder than media"
;;
warning)
begin
echo "# 6 a warning on the loudspeaker, with everything turned down"
pactl set-sink-volume $media 4%; pactl set-sink-mute $media 1
pactl set-sink-volume $ring 4%; pactl set-sink-mute $ring 1
pactl set-sink-volume $alarm 4%; pactl set-sink-mute $alarm 1
play tone Emergency "$t/tone"; plays_on tone $warning "it has a sink of its own"
until_ keys_are emergency
is "$(now speaker)" 1.00 "it is at 100 %"
is "$(keys)" emergency "and the shell is told"
stop tone
is "$(volume $media) $(volume $ring)" "4% muted 4% muted" "media and the ringtone stay as they were"

echo "# 6 on headphones"
card_sink headphones 1 900
pactl set-sink-volume headphones 10%
by_hand headphones
plays_on output.loopback.sink.role.emergency headphones "the warnings' sink"
sleep 1.5       # WirePlumber stores the 10 %
play tone Emergency "$t/tone"
gets headphones 40% "turned up"
is "$(now headphones)" 0.13 "and heard, with the music (each at 0.06)"
stop tone; sleep 0.4; play tone Emergency "$t/tone"; sleep 1.6
is "$(volume headphones)" 40% "a short silence in it is not its end"
stop tone
gets headphones 10% "afterwards as before"
pactl set-sink-mute headphones 1
play tone Emergency "$t/tone"
gets headphones 40% "muted: heard as well"
stop tone
gets headphones "10% muted" "and muted again"
# The card stands still, so it takes the mute and the warning's volume one right after the other, and WirePlumber hears of
# the mute too late. Without that it takes a slow machine, now and then
pactl set-sink-mute headphones 0; sleep 1.5
kill -STOP "$pid_card"
pactl set-sink-mute headphones 1 & muting=$!
sleep 0.3; play tone Emergency "$t/tone"; sleep 0.7
is "$(grep -c 'the output is turned up' "$t/wireplumber.$runs.log")" 3 "muted and a warning at once: WirePlumber did not know"
kill -CONT "$pid_card"; wait "$muting"
gets headphones 40% "heard as well"
stop tone
gets headphones "10% muted" "and muted afterwards"
sleep 1.5
is "$(stored)" muted "which is what the next start has"
pactl set-sink-mute headphones 0; sleep 0.5
play tone Emergency "$t/tone"
gets headphones 40% "a warning"
pactl set-sink-mute headphones 1
stop tone
gets headphones "10% muted" "muted while it is heard: muted afterwards, with the volume from before"
pactl set-sink-mute headphones 0; sleep 1.5
is "$(stored)" 10% "and unmuted no louder than that, also after the next start"
pactl set-sink-volume headphones 60%; pactl set-sink-mute headphones 0
play tone Emergency "$t/tone"; sleep 1
is "$(volume headphones)" 60% "louder than that already: it stays"
pactl set-sink-volume headphones 5%
stop tone; play tone Emergency "$t/tone"; sleep 1
is "$(volume headphones)" 5% "somebody turns it down meanwhile: it stays down"
stop tone; sleep 2
play tone Emergency "$t/tone"
gets headphones 40% "the next warning"
pactl set-sink-volume headphones 20%
stop tone; sleep 2.2
is "$(volume headphones)" 20% "the volume somebody set is kept afterwards"
play tone Emergency "$t/tone"
gets headphones 40% "a warning"
by_hand speaker
gets headphones 20% "the output changes meanwhile: the headphones have their volume again"
stop tone
by_hand headphones
until_ is_default headphones
play call Communication
sleep 0.5
play tone Emergency "$t/tone"; sleep 1.5
is "$(volume headphones)" 20% "in a call it stays"
stop call
gets headphones 40% "after the call it is turned up"

echo "# 6 WirePlumber ends while it is heard"
kill -9 "$wpid"; wait "$wpid" 2> /dev/null
stop tone
gone headphones; gone speaker; exec 5>&-
until_ sh -c "! pw-dump | grep -q '\"device.name\": \"built-in\"'"
start_wireplumber
card; card_sink speaker 0 1000; card_sink headphones 1 900
gets headphones 20% "the headphones have the volume from before"
;;
back)
begin
echo "# 2 the way back: the shell ends"
listen speaker
shell_off
gets speaker 50% "the loudspeaker has its own volume"
plays_on music speaker "music plays on it directly"
is "$(keys)" "the output" "the keys change the output's volume"
is "$(heard speaker | cut -d ' ' -f 1)" 0.12 "never at 100 %"
# the volume another session leaves is the one media goes on with
pactl set-sink-volume speaker 20%
sleep 0.5
listen speaker
shell_on
at_100 speaker
is "$(volume $media)" 20% "the shell again: media goes on with the volume the loudspeaker was given meanwhile"
is "$(heard speaker | cut -d ' ' -f 1)" 0.01 "not with the louder one from before"

echo "# 1 the first start of a phone that is muted"
for v in 20% 25%; do
	shell_off
	gets speaker 20% "the loudspeaker has its own volume"
	pactl set-sink-volume speaker $v; pactl set-sink-mute speaker 1
	sleep 0.5
	listen speaker
	shell_on
	at_100 speaker
	is "$(volume $media)" "$v muted" "media is muted, the loudspeaker is not"
	is "$(heard speaker)" "0.00 0.00" "and nothing was heard"
	play tone Ringtone "$t/tone"; plays_on tone $ring "a ringtone"
	is "$(now speaker)" 1.00 "is heard"
	stop tone
	pactl set-sink-mute $media 0
done
pactl set-sink-volume $media 20%
shell_off
gets speaker 25% "the loudspeaker has its own volume"
pactl set-sink-volume speaker 20%

for way in "switched off" "the package goes"; do
	echo "# 2 the way back: $way"
	end
	if [ "$way" = "switched off" ]; then
		echo 'wireplumber.profiles = { main = { policy.atoll-media-volume = disabled } }' \
			> "$t/config/wireplumber/wireplumber.conf.d/98-off.conf"
		start_wireplumber
	else
		rm "$wp/wireplumber.conf.d/65-atoll-media-volume.conf" "$wp/wireplumber.conf.d/64-atoll-role-volumes.conf"
		wireplumber > "$t/wireplumber.gone.log" 2>&1 & wpid=$!
		pids="$pids $wpid"
		until_ pw-metadata 0 default.audio.sink
	fi
	sleep 1
	card; sleep 0.5; card_sink speaker 0 1000
	stop music; play music "" "$t/tone"
	plays_on music speaker "music plays on the loudspeaker"
	gets speaker 20% "which has a normal volume, not 100 %"
	is "$(pactl list short sinks | grep -c $media)" 0 "there is no sink for media"
	if grep -q ' 1\.0000 ' "$t/card.$cards.log"; then bad "the loudspeaker was at 100 %"; else ok "from the first moment"; fi
done
;;
filter)
pw-loopback -n equalizer --capture-props '{ node.name = equalizer media.class = Audio/Sink audio.position = [ FL FR ]
	filter.smart = true filter.smart.name = equalizer filter.smart.target = { node.name = speaker } }' \
	--playback-props '{ node.name = equalizer.output audio.position = [ FL FR ] node.passive = true }' \
	> "$t/equalizer.log" 2>&1 5>&- 6>&- & pids="$pids $!"
until_ linked equalizer.output speaker
echo "# 7 an equalizer before the loudspeaker"
begin
plays_on output.loopback.sink.role.multimedia equalizer "media goes through it"
plays_on equalizer.output speaker "and it plays on the loudspeaker"
is "$(now speaker)" 0.03 "media is heard at its volume"
shell_off
gets speaker 50% "the loudspeaker has its own volume"
pactl set-sink-mute speaker 1
sleep 0.5
shell_on
at_100 speaker
is "$(volume $media)" "30% muted" "muted: media is, the loudspeaker is not"
rests "and then nothing changes any more"
pactl set-sink-mute $media 0
is "$(now speaker)" 0.03 "media is heard again"

echo "# 7 a stream that stays on the loudspeaker"
shell_off
gets speaker 50% "the loudspeaker has its own volume"
pw-cat --playback --raw --rate 48000 --channels 1 --format s16 --target 0 -P '{ node.name = stays }' /dev/zero \
	> /dev/null 2>&1 5>&- 6>&- & pids="$pids $!"
until_ pw-link stays:output_MONO speaker:playback_FL
pactl set-sink-mute speaker 1
sleep 0.5
shell_on
sleep 2
is "$(volume speaker)" "50% muted" "the loudspeaker stays as it is"
rests "and nothing changes any more"
pactl set-sink-mute speaker 0
sleep 1
is "$(volume $media)" 30% "not muted any more: nor is media"
;;
esac

# media-volume.lua gives the loudspeaker 1.5 s to say it is at 100 %, then it takes that back, says "it does not take 100 %"
# and begins again. On a machine that stands still for that long it is no fault: the card was only late. Its log tells the
# two apart, as each volume it takes is there with the time. Printed is what is a fault: the card never took the 100 %,
# or had another volume again before media-volume.lua gave up.
not_taken() {
	python3 -I - "$t" << 'EOF'
import glob, re, sys, time
DAY = 86400
offset = time.time() - time.monotonic() + time.localtime().tm_gmtoff
taken = []          # (seconds of the day, volume), in the card's order
for log in sorted(glob.glob(sys.argv[1] + "/card.*.log"), key=lambda f: int(f.split(".")[-2])):
    for line in open(log):
        m = re.match(r"(\d+) 0 \[Out\] Speaker ([\d.]+) ", line)
        if m:
            taken.append(((int(m[1]) / 1000 + offset) % DAY, float(m[2])))
for log in glob.glob(sys.argv[1] + "/wireplumber.*.log"):
    for line in open(log):
        m = re.search(r" (\d+):(\d+):([\d.]+) .*it does not take 100 %", line)
        if not m:
            continue
        gave_up = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
        after = [(t - gave_up + DAY / 2) % DAY - DAY / 2 for t, _ in taken]
        # the card's times are cut to the ms: what it is told in answer to giving up must not count as before it
        before = [v for a, (_, v) in zip(after, taken) if a <= -0.003]
        later = [v for a, (_, v) in zip(after, taken) if a > -0.003]
        if before[-1:] == [1.0] or later[:1] == [1.0]:
            print("(the card was late, which is no fault: %s)" % line.strip(), file=sys.stderr)
        else:
            print("%s\nthe card had %s, then %s" % (line.strip(), before[-3:], later[:3]))
EOF
}
# wp_properties_get: see role-volumes.sh
{
	grep -hE '^E |lua.*error|(media|role)-volume.*fail|does not take' "$t"/wireplumber.*.log | grep -v 'it does not take 100 %'
	not_taken || echo "the logs were not read"
} > "$t/complaints"
if grep -v -E "dbus|portal|bluez|logind|reserve|mod\.rt|wp_properties_get: assertion 'self != NULL'" "$t/complaints"; then
	bad "WirePlumber complains"
fi
exit $fail
