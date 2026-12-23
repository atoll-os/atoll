#!/bin/sh
# The shortest audio block (atoll-phone's 60-atoll-min-quantum.conf) in a PipeWire, pipewire-pulse and WirePlumber of
# this test's own, with a null sink for the loudspeaker. Apps ask for blocks from 32 samples up and pulse apps for
# buffers from 5 ms up. Checked: the block the graph then runs in (pw-top), with the file and, so that the test shows
# what it is for, without it; and that a tone of an app that asked for less has no gap.
# Not here: the 6T's sound card, which hangs on blocks below its period of 480 samples.
#
# min-quantum.sh PHONE.deb
set -u
for b in pipewire pipewire-pulse wireplumber pw-cli pw-cat pw-top pacat python3 dbus-run-session; do
	command -v "$b" > /dev/null || { echo "min-quantum.sh: no $b here" >&2; exit 2; }
done
if [ -z "${MIN_QUANTUM_BUS:-}" ]; then
	MIN_QUANTUM_BUS=1 exec dbus-run-session -- sh "$0" "$@"
fi
t=$(mktemp -d)
pids=
stop() {
	for p in $pids; do kill "$p" 2> /dev/null; done
	for p in $pids; do wait "$p" 2> /dev/null; done
	pids=
}
trap 'stop; rm -rf "${t:?}"' EXIT
fail=0
ok() { echo "ok: $*"; }
bad() { echo "FAIL: $*"; fail=1; }
dpkg-deb -x "$1" "$t/deb" || exit 2
python3 -I -c 'import array, sys; sys.stdout.buffer.write(array.array("h", [1000] * (48000 * 2 * 8)).tobytes())' > "$t/tone"

begin() { # NAME: PipeWire with what is in $t/NAME/config
	d=$t/$1
	mkdir -m 700 "$d/run" && mkdir -p "$d/config/wireplumber/wireplumber.conf.d"
	export HOME="$d" XDG_RUNTIME_DIR="$d/run" PIPEWIRE_RUNTIME_DIR="$d/run" XDG_CONFIG_HOME="$d/config" XDG_STATE_HOME="$d/state"
	# no real devices
	cat > "$d/config/wireplumber/wireplumber.conf.d/99-test.conf" << 'EOF'
wireplumber.profiles = { main = { monitor.alsa = disabled, monitor.alsa-midi = disabled, monitor.bluez = disabled,
  monitor.bluez-midi = disabled, monitor.v4l2 = disabled, monitor.libcamera = disabled } }
EOF
	pipewire > "$d/pipewire.log" 2>&1 &
	pids="$pids $!"
	i=0
	until pw-cli info 0 > /dev/null 2>&1; do
		i=$((i + 1)); [ $i -lt 100 ] || { cat "$d/pipewire.log"; echo "FAIL: PipeWire does not start"; exit 1; }
		sleep 0.1
	done
	wireplumber > "$d/wireplumber.log" 2>&1 &
	pids="$pids $!"
	pipewire-pulse > "$d/pulse.log" 2>&1 &
	pids="$pids $!"
	pw-cli create-node adapter '{ factory.name = support.null-audio-sink node.name = speaker media.class = Audio/Sink
		audio.position = [ FL FR ] object.linger = true priority.session = 1000 }' > /dev/null
	sleep 1.5
}

block() { # WANTED WHAT COMMAND...: the block the loudspeaker runs in while COMMAND plays
	wanted=$1 what=$2
	shift 2
	"$@" > /dev/null 2>&1 &
	player=$!
	got=
	for i in 1 2 3 4 5 6; do
		sleep 0.4
		got=$(pw-top -b -n 2 2> /dev/null | awk '/ speaker$/ && $1 == "R" { q = $3 } END { print q }')
		[ "$got" != "$wanted" ] || break
	done
	kill $player 2> /dev/null
	wait $player 2> /dev/null
	if [ "$got" = "$wanted" ]; then ok "$what: $got"; else bad "$what: '$got', not $wanted"; fi
	sleep 0.3
}
native() { block "$1" "an app that asks for $2" pw-cat --playback --raw --rate 48000 --channels 2 --format s16 --latency "$2" "$t/tone"; }
pulse() { block "$1" "a pulse app with a buffer of $2 ms" pacat -p --raw --rate=48000 --channels=2 --format=s16le "--latency-msec=$2" "$t/tone"; }

gaps() { # WHAT COMMAND...: silence within the tone, as the loudspeaker's monitor hears it
	what=$1
	shift
	pw-cat --record --raw --rate 48000 --channels 1 --format s16 --latency 2048 -P '{ stream.capture.sink = true }' "$t/heard" 2> /dev/null &
	ear=$!
	sleep 0.8
	"$@" > /dev/null 2>&1 &
	player=$!
	sleep 2.5
	kill $player; wait $player 2> /dev/null
	kill $ear; wait $ear 2> /dev/null
	r=$(python3 -I - "$t/heard" << 'EOF'
import array, sys
data = open(sys.argv[1], 'rb').read()
a = array.array('h', data[:len(data) // 2 * 2])
loud = [i for i, v in enumerate(a) if v]
print('no tone' if len(loud) < 48000 else f'{loud[-1] - loud[0] + 1 - len(loud)} samples missing')
EOF
	)
	if [ "$r" = "0 samples missing" ]; then ok "$what plays without a gap"; else bad "$what: $r"; fi
}

echo "PipeWire as it comes: below 480 samples, where the 6T's card hangs"
mkdir "$t/plain"
begin plain
native 256 480
native 256 256
pulse 256 25
stop

echo "with atoll-phone"
mkdir -p "$t/phone/config/pipewire"
cp -r "$t/deb/usr/share/pipewire/pipewire.conf.d" "$t/phone/config/pipewire/"
begin phone
for l in 32 256 480 512; do native 512 $l; done
for l in 5 10 25; do pulse 512 $l; done
native 1024 1024
gaps "an app that asked for 32" pw-cat --playback --raw --rate 48000 --channels 2 --format s16 --latency 32 "$t/tone"
gaps "a pulse app with a buffer of 5 ms" pacat -p --raw --rate=48000 --channels=2 --format=s16le --latency-msec=5 "$t/tone"
exit $fail
